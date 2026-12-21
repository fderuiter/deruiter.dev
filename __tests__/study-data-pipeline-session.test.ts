import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { createStudyDataSession } from "@/components/study-data/pipeline-session";
import { CNS_NEURO_PRESET, exportStudyToUsdmObject } from "@/lib/crf";
import type {
  CsvExportResult,
  FindingsWindow,
  PackageFileResult,
  PreparedStudy,
  RowWindow,
  RunSummary,
  StudyDataRequest,
} from "@/components/study-data/protocol";
import {
  describeAllocationSeam,
  prepareStudyHandoff,
  type LineageTrace,
  type ScenarioId,
} from "@/lib/study-data";
import {
  MT19937_BLOCK_ALGORITHM_ID,
  computePlanDigest,
  type BlockRandomizationRequest,
} from "@/lib/randomization";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";

type Session = ReturnType<typeof createStudyDataSession>;
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

let nextId = 1;
function ask(session: Session, request: WithoutId<StudyDataRequest>) {
  return session.handle({ ...request, id: nextId++ });
}

async function startRun(session: Session, seed = 7, nSubjects = 24) {
  return (await ask(session, { type: "run", seed, nSubjects })) as RunSummary;
}

describe("study data pipeline session", () => {
  it("summarises a run without posting dataset values or the ARS model", async () => {
    const session = createStudyDataSession();
    const summary = await startRun(session);
    expect(summary).toMatchObject({ runId: 1, seed: 7, nSubjects: 24 });
    expect(summary.counts.collected.subjects).toBe(24);
    expect(summary.counts.sdtm.records).toBeGreaterThan(0);
    expect(summary.counts.adam.records).toBeGreaterThan(0);
    expect(summary.counts.tlf.tables).toBe(summary.tables.length);
    expect(summary.counts.tlf.figures).toBe(summary.figures.length);
    expect(summary.counts.conformance.checks).toBe(
      summary.conformance.ruleResults.length
    );
    expect(summary.findings.items.length).toBeLessThanOrEqual(200);
    const layers = new Set(summary.datasets.map((dataset) => dataset.layer));
    expect([...layers].sort()).toEqual(["adam", "collected", "sdtm"]);
    for (const dataset of summary.datasets) {
      expect(dataset).not.toHaveProperty("columns");
      expect(dataset).not.toHaveProperty("lineage");
      expect(dataset.key).toBe(`${dataset.layer}:${dataset.name}`);
    }
    expect(summary).not.toHaveProperty("reportingEvent");
    expect(JSON.stringify(summary)).not.toContain('"rowSets"');
  });

  it("gives the same counts for the same seed and subject count", async () => {
    const first = await startRun(createStudyDataSession(), 11, 20);
    const second = await startRun(createStudyDataSession(), 11, 20);
    expect(second.counts).toEqual(first.counts);
  });

  it("serves bounded windows of rows in variable order", async () => {
    const session = createStudyDataSession();
    const summary = await startRun(session);
    const dm = summary.datasets.find((dataset) => dataset.key === "sdtm:DM");
    expect(dm).toBeDefined();
    const window = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 5,
      limit: 10,
    })) as RowWindow;
    expect(window.offset).toBe(5);
    expect(window.rows).toHaveLength(10);
    expect(window.rows[0]).toHaveLength(dm?.variables.length ?? -1);
    const usubjid = dm?.variables.findIndex((v) => v.name === "USUBJID") ?? -1;
    expect(String(window.rows[0][usubjid])).toMatch(/^DEMO-301-/);

    const past = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: (dm?.rowCount ?? 0) - 2,
      limit: 50,
    })) as RowWindow;
    expect(past.rows).toHaveLength(2);

    const capped = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "adam:ADVS",
      offset: 0,
      limit: 1_000_000,
    })) as RowWindow;
    expect(capped.rows.length).toBeLessThanOrEqual(1000);

    await expect(
      ask(session, {
        type: "rows",
        runId: summary.runId,
        key: "sdtm:ZZ",
        offset: 0,
        limit: 1,
      })
    ).rejects.toThrow(/no dataset/);
  });

  it("refuses requests for a run that a newer run replaced", async () => {
    const session = createStudyDataSession();
    const first = await startRun(session);
    const second = await startRun(session, 8, 20);
    expect(second.runId).toBe(first.runId + 1);
    await expect(
      ask(session, {
        type: "rows",
        runId: first.runId,
        key: "sdtm:DM",
        offset: 0,
        limit: 1,
      })
    ).rejects.toThrow(/replaced/);
  });

  it("answers a trace from a displayed cell's result ids", async () => {
    const session = createStudyDataSession();
    const summary = await startRun(session);
    const cell = summary.tables[0].sections[0].rows[0].cells[0];
    const trace = (await ask(session, {
      type: "trace",
      runId: summary.runId,
      origin: { kind: "result", resultIds: cell.resultIds },
      limit: 5,
    })) as LineageTrace;
    expect(trace.originLevel).toBe("result");
    expect(trace.adam.total).toBeGreaterThan(0);
    expect(trace.adam.items.length).toBeLessThanOrEqual(5);
  });

  it("builds the tables-and-figures download reproducibly, with a hashed manifest", async () => {
    const session = createStudyDataSession();
    const summary = await startRun(session);
    const request = {
      type: "package",
      runId: summary.runId,
      kind: "outputs",
    } as const;
    const first = (await ask(session, request)) as PackageFileResult;
    const second = (await ask(session, request)) as PackageFileResult;
    expect(first.fileName).toBe("demo-301-seed-7-n-24-tables-figures.zip");
    expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(
      true
    );
    const zip = await JSZip.loadAsync(first.bytes);
    const names = Object.keys(zip.files);
    expect(names).toHaveLength(first.fileCount);
    expect(names).toContain("README.txt");
    const manifest = JSON.parse(
      (await zip.file("MANIFEST.json")?.async("string")) ?? "{}"
    ) as { notice: string; files: { path: string; sha256: string }[] };
    expect(manifest.notice).toMatch(/synthetic/i);
    expect(manifest.files.length).toBe(first.fileCount - 2);
    expect(names.some((name) => name.endsWith(".svg"))).toBe(true);
  });

  it("builds the datasets download", async () => {
    const session = createStudyDataSession();
    const summary = await startRun(session);
    const result = (await ask(session, {
      type: "package",
      runId: summary.runId,
      kind: "submission",
    })) as PackageFileResult;
    expect(result.fileName).toBe("demo-301-seed-7-n-24-datasets.zip");
    expect(result.fileCount).toBeGreaterThan(0);
    const zip = await JSZip.loadAsync(result.bytes);
    expect(Object.keys(zip.files).length).toBeGreaterThan(0);
  });

  it("filters, sorts, caches row indices, and preserves original sourceRows", async () => {
    const session = createStudyDataSession();
    const summary = await startRun(session, 7, 24);
    const dm = summary.datasets.find((dataset) => dataset.key === "sdtm:DM")!;
    const usubjidIdx = dm.variables.findIndex((v) => v.name === "USUBJID");
    const ageIdx = dm.variables.findIndex((v) => v.name === "AGE");
    const sexIdx = dm.variables.findIndex((v) => v.name === "SEX");

    const allWindow = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 0,
      limit: dm.rowCount,
    })) as RowWindow;
    expect(allWindow.totalRows).toBe(dm.rowCount);
    expect(allWindow.sourceRows).toEqual(
      Array.from({ length: dm.rowCount }, (_, i) => i)
    );

    const targetSex = String(allWindow.rows[0][sexIdx]);
    const sortedFiltered = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 0,
      limit: dm.rowCount,
      query: {
        filters: { SEX: targetSex },
        sort: { column: "AGE", direction: "desc" },
      },
    })) as RowWindow;

    expect(sortedFiltered.totalRows).toBeGreaterThan(0);
    expect(sortedFiltered.totalRows).toBeLessThan(dm.rowCount);
    expect(sortedFiltered.rows).toHaveLength(sortedFiltered.totalRows);
    expect(sortedFiltered.sourceRows).toHaveLength(sortedFiltered.totalRows);

    // Every filtered row matches the SEX filter and maps back to its exact original row.
    for (let i = 0; i < sortedFiltered.rows.length; i += 1) {
      expect(sortedFiltered.rows[i][sexIdx]).toBe(targetSex);
      const sourceRow = sortedFiltered.sourceRows[i];
      expect(sortedFiltered.rows[i][usubjidIdx]).toBe(
        allWindow.rows[sourceRow][usubjidIdx]
      );
      if (i > 0) {
        const prevAge = sortedFiltered.rows[i - 1][ageIdx];
        const currAge = sortedFiltered.rows[i][ageIdx];
        if (typeof prevAge === "number" && typeof currAge === "number") {
          expect(prevAge).toBeGreaterThanOrEqual(currAge);
        }
      }
    }

    // Second page from the same cached query returns the exact continuation.
    const page2 = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 2,
      limit: 3,
      query: {
        filters: { SEX: targetSex },
        sort: { column: "AGE", direction: "desc" },
      },
    })) as RowWindow;
    expect(page2.totalRows).toBe(sortedFiltered.totalRows);
    expect(page2.sourceRows).toEqual(sortedFiltered.sourceRows.slice(2, 5));
    expect(page2.rows).toEqual(sortedFiltered.rows.slice(2, 5));

    // Global search narrows to a specific subject.
    const targetSubject = String(allWindow.rows[3][usubjidIdx]);
    const searched = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 0,
      limit: 10,
      query: { search: targetSubject.toLowerCase() },
    })) as RowWindow;
    expect(searched.totalRows).toBe(1);
    expect(searched.sourceRows).toEqual([3]);
  });

  it("filters and paginates conformance findings in the worker", async () => {
    const session = createStudyDataSession();
    const summary = (await ask(session, {
      type: "run",
      seed: 7,
      nSubjects: 24,
      scenario: "impossible-date",
    })) as RunSummary;
    expect(summary.findings.total).toBeGreaterThan(0);

    const firstFinding = summary.findings.items[0]!;
    const filtered = (await ask(session, {
      type: "findings",
      runId: summary.runId,
      offset: 0,
      limit: 50,
      query: {
        ruleId: firstFinding.ruleId,
        severity: firstFinding.severity,
        ...(firstFinding.dataset ? { dataset: firstFinding.dataset } : {}),
      },
    })) as FindingsWindow;
    expect(filtered.total).toBe(summary.findings.total);
    expect(filtered.totalMatching).toBeGreaterThan(0);
    for (const item of filtered.items) {
      expect(item.ruleId).toBe(firstFinding.ruleId);
      expect(item.severity).toBe(firstFinding.severity);
      if (firstFinding.dataset) {
        expect(item.dataset).toBe(firstFinding.dataset);
      }
    }

    const pageSlice = (await ask(session, {
      type: "findings",
      runId: summary.runId,
      offset: 1,
      limit: 2,
    })) as FindingsWindow;
    expect(pageSlice.offset).toBe(1);
    expect(pageSlice.items).toEqual(summary.findings.items.slice(1, 3));
  });

  it("exports single datasets and findings as RFC 4180 CSV with CRLF and no comment preamble", async () => {
    const session = createStudyDataSession();
    const summary = (await ask(session, {
      type: "run",
      seed: 7,
      nSubjects: 24,
      scenario: "impossible-date",
    })) as RunSummary;
    const dm = summary.datasets.find((dataset) => dataset.key === "sdtm:DM")!;

    const fullCsv = (await ask(session, {
      type: "csvExport",
      runId: summary.runId,
      target: "dataset",
      key: "sdtm:DM",
      scope: "all",
    })) as CsvExportResult;
    expect(fullCsv.fileName).toBe("demo-301-sdtm-dm.csv");
    expect(fullCsv.rowCount).toBe(dm.rowCount);
    const fullText = new TextDecoder().decode(fullCsv.bytes);
    expect(fullText.endsWith("\r\n")).toBe(true);
    const fullLines = fullText.slice(0, -2).split("\r\n");
    expect(fullLines[0]).toBe(dm.variables.map((v) => v.name).join(","));
    expect(fullLines).toHaveLength(dm.rowCount + 1);

    const filteredCsv = (await ask(session, {
      type: "csvExport",
      runId: summary.runId,
      target: "dataset",
      key: "sdtm:DM",
      scope: "filtered",
      query: { filters: { SEX: "F" } },
    })) as CsvExportResult;
    expect(filteredCsv.fileName).toBe("demo-301-sdtm-dm-filtered.csv");
    expect(filteredCsv.rowCount).toBeGreaterThan(0);
    expect(filteredCsv.rowCount).toBeLessThan(dm.rowCount);
    const filteredText = new TextDecoder().decode(filteredCsv.bytes);
    expect(filteredText.slice(0, -2).split("\r\n")).toHaveLength(
      filteredCsv.rowCount + 1
    );

    const findingsCsv = (await ask(session, {
      type: "csvExport",
      runId: summary.runId,
      target: "findings",
      scope: "all",
    })) as CsvExportResult;
    expect(findingsCsv.fileName).toBe("demo-301-conformance-findings.csv");
    expect(findingsCsv.rowCount).toBe(summary.findings.total);
    const findingsText = new TextDecoder().decode(findingsCsv.bytes);
    expect(findingsText.endsWith("\r\n")).toBe(true);
    const findingsLines = findingsText.slice(0, -2).split("\r\n");
    expect(findingsLines[0]).toBe(
      "RULEID,SEVERITY,LAYER,DATASET,VARIABLE,ROW,MESSAGE,CITATION"
    );
    expect(findingsLines).toHaveLength(summary.findings.total + 1);
  });

  it("handles multi-column filters, string and null-last sorting, cache eviction, and findings query variants", async () => {
    const session = createStudyDataSession();
    const summary = (await ask(session, {
      type: "run",
      seed: 301,
      nSubjects: 18,
      scenario: "impossible-date",
    })) as RunSummary;

    // Multi-column filter (triggers filter key sorting) + string sort asc & desc.
    const multiAsc = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 0,
      limit: 50,
      query: {
        filters: { SEX: "F", ARMCD: "A" },
        sort: { column: "USUBJID", direction: "asc" },
      },
    })) as RowWindow;
    const multiDesc = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 0,
      limit: 50,
      query: {
        filters: { SEX: "F", ARMCD: "A" },
        sort: { column: "USUBJID", direction: "desc" },
      },
    })) as RowWindow;
    expect(multiAsc.totalRows).toBe(multiDesc.totalRows);
    if (multiAsc.sourceRows.length > 1) {
      expect(multiAsc.sourceRows[0]).toBe(
        multiDesc.sourceRows[multiDesc.sourceRows.length - 1]
      );
    }

    // Sort on a column with null values (AEENDTC or AEOUT in sdtm:AE) so nulls sort last.
    const ae = summary.datasets.find((d) => d.key === "sdtm:AE");
    if (ae) {
      const colName =
        ae.variables.find((v) => v.name === "AEENDTC")?.name ??
        ae.variables[0].name;
      const colIdx = ae.variables.findIndex((v) => v.name === colName);
      const aeAsc = (await ask(session, {
        type: "rows",
        runId: summary.runId,
        key: "sdtm:AE",
        offset: 0,
        limit: ae.rowCount,
        query: { sort: { column: colName, direction: "asc" } },
      })) as RowWindow;
      const firstNull = aeAsc.rows.findIndex((r) => r[colIdx] === null);
      if (firstNull !== -1) {
        expect(
          aeAsc.rows.slice(firstNull).every((r) => r[colIdx] === null)
        ).toBe(true);
      }
    }

    // Exercise rowIndexCache eviction beyond MAX_ROW_INDEX_CACHE_ENTRIES (24).
    for (let i = 0; i < 26; i += 1) {
      await ask(session, {
        type: "rows",
        runId: summary.runId,
        key: "sdtm:DM",
        offset: 0,
        limit: 5,
        query: { search: `no-match-${i}` },
      });
    }

    // Exercise findings query variants: empty query, ruleId, severity, search, and no-match search.
    const emptyQueryFindings = (await ask(session, {
      type: "findings",
      runId: summary.runId,
      offset: 0,
      limit: 10,
      query: {},
    })) as FindingsWindow;
    expect(emptyQueryFindings.totalMatching).toBe(summary.findings.total);

    const sampleFinding = summary.findings.items[0];
    if (sampleFinding) {
      const byRuleAndSeverity = (await ask(session, {
        type: "findings",
        runId: summary.runId,
        offset: 0,
        limit: 20,
        query: {
          ruleId: sampleFinding.ruleId,
          severity: sampleFinding.severity,
          search: sampleFinding.message.slice(0, 8),
        },
      })) as FindingsWindow;
      expect(byRuleAndSeverity.totalMatching).toBeGreaterThan(0);

      const noMatch = (await ask(session, {
        type: "findings",
        runId: summary.runId,
        offset: 0,
        limit: 20,
        query: { search: "zz-nonexistent-finding-needle-zz" },
      })) as FindingsWindow;
      expect(noMatch.totalMatching).toBe(0);
      expect(noMatch.items).toEqual([]);
    }

    // Filtered findings CSV export.
    const filteredFindingsCsv = (await ask(session, {
      type: "csvExport",
      runId: summary.runId,
      target: "findings",
      scope: "filtered",
      query: { search: "zz-nonexistent-finding-needle-zz" },
    })) as CsvExportResult;
    expect(filteredFindingsCsv.rowCount).toBe(0);
  });
});

describe("study data pipeline session: injecting an issue", () => {
  async function inject(
    scenario: ScenarioId,
    session = createStudyDataSession()
  ) {
    const summary = (await ask(session, {
      type: "run",
      seed: 7,
      nSubjects: 24,
      scenario,
    })) as RunSummary;
    return { session, summary };
  }

  it("leaves a run without a scenario as it was, with nothing injected", async () => {
    const summary = await startRun(createStudyDataSession());
    expect(summary).not.toHaveProperty("injected");
  });

  it("reports the changed subject and each finding the gate raised on it", async () => {
    const { session, summary } = await inject("impossible-date");
    const injected = summary.injected!;
    expect(injected.scenario.id).toBe("impossible-date");
    expect(injected.subject).toBeTruthy();
    expect(injected.caught.length).toBeGreaterThan(0);
    expect(injected.missed).toEqual([]);
    for (const finding of injected.caught) {
      expect(injected.scenario.expected.findings).toContain(finding.ruleId);
      const key = `${finding.layer}:${finding.dataset}`;
      const dataset = summary.datasets.find((item) => item.key === key)!;
      const usubjid = dataset.variables.findIndex(
        (variable) => variable.name === "USUBJID"
      );
      const window = (await ask(session, {
        type: "rows",
        runId: summary.runId,
        key,
        offset: finding.row!,
        limit: 1,
      })) as RowWindow;
      expect(window.rows[0]![usubjid]).toBe(injected.subject);
    }
  });

  it("reports a derivation scenario with nothing to catch", async () => {
    const { summary } = await inject("missing-baseline");
    const injected = summary.injected!;
    expect(injected.scenario.expected.findings).toEqual([]);
    expect(injected.subject).toBeTruthy();
    expect(injected.caught).toEqual([]);
    expect(injected.missed).toEqual([]);
  });

  it("refuses a scenario it does not know", async () => {
    await expect(inject("not-a-scenario" as ScenarioId)).rejects.toThrow(
      RangeError
    );
  });
});

describe("study data pipeline session with a CRF Studio study", () => {
  const usdm = exportStudyToUsdmObject(CNS_NEURO_PRESET);

  it("checks and narrows a handed-over study before any run", async () => {
    const session = createStudyDataSession();
    const prepared = (await ask(session, {
      type: "prepare",
      study: usdm,
    })) as PreparedStudy;
    if (!prepared.ok) throw new Error(prepared.issues.join("; "));
    expect(prepared.report.studyId).toBe("NEURO-2026-401");
    expect(prepared.report.notTabulatedDomains).toEqual([]);
    expect(prepared.report.tabulatedDomains).toEqual([
      "DM",
      "EX",
      "CM",
      "VS",
      "AE",
      "QS",
    ]);
    expect(prepared.design.studyId).toBe("NEURO-2026-401");
    expect(prepared.design.arms.map((arm) => arm.name)).toEqual([
      "CBX-210 10 mg/kg",
      "Placebo",
    ]);
    expect(prepared.counts).toEqual({
      arms: 2,
      visits: prepared.design.visits.length,
      activities: prepared.design.activities.length,
      scheduled: prepared.design.schedule.length,
    });
  });

  it("reports schema issues for a document that is not USDM v4", async () => {
    const session = createStudyDataSession();
    const prepared = (await ask(session, {
      type: "prepare",
      study: { usdmVersion: "4.0.0" },
    })) as PreparedStudy;
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.problem).toBe("schema");
    expect(prepared.issues.length).toBeGreaterThan(0);
    expect(prepared.issues.length).toBeLessThanOrEqual(prepared.total);
  });

  it("runs, traces and packages the handed-over study", async () => {
    const session = createStudyDataSession();
    const summary = (await ask(session, {
      type: "run",
      seed: 2595,
      nSubjects: 12,
      study: usdm,
    })) as RunSummary;
    const dm = summary.datasets.find((dataset) => dataset.key === "sdtm:DM");
    expect(dm?.rowCount).toBe(12);
    const window = (await ask(session, {
      type: "rows",
      runId: summary.runId,
      key: "sdtm:DM",
      offset: 0,
      limit: 1,
    })) as RowWindow;
    expect(String(window.rows[0][0])).toBe("NEURO-2026-401");
    const trace = (await ask(session, {
      type: "trace",
      runId: summary.runId,
      origin: { kind: "record", layer: "sdtm", dataset: "DM", row: 0 },
      limit: 5,
    })) as LineageTrace;
    expect(trace.title).toBeTruthy();
    const file = (await ask(session, {
      type: "package",
      runId: summary.runId,
      kind: "submission",
    })) as PackageFileResult;
    expect(file.fileName).toBe("neuro-2026-401-seed-2595-n-12-datasets.zip");
  });
});

describe("study data pipeline session with a randomization plan (#4015)", () => {
  const device = prepareStudyHandoff(TAVR_SAVR_USDM).definition;
  const seam = describeAllocationSeam(device);
  const [low, high] = seam.strata[0].levels;
  const plan: BlockRandomizationRequest = {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-session",
    name: "Session plan",
    provenance: {
      studyId: "study-tavr",
      studyVersionId: "v1",
      studyDesignId: "d1",
      workspaceRevisionId: "R2",
      usdmSha256: "b".repeat(64),
    },
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    arms: seam.arms.map((arm, index) => ({
      id: arm.id,
      code: index === 0 ? "T" : "S",
      label: arm.name,
      allocationRatio: 1,
    })),
    sites: [
      { id: "north", code: "N", label: "North", recruitmentWeight: 1 },
      { id: "south", code: "S", label: "South", recruitmentWeight: 1 },
    ],
    factors: [
      {
        id: "risk",
        code: seam.strata[0].adslVariable,
        label: "Risk",
        levels: [
          { id: "low", code: "L", label: low },
          { id: "high", code: "H", label: high },
        ],
      },
    ],
    seed: { value: "SessionSeed", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
    enrollmentTarget: 200,
    caps: {
      strategy: "manual",
      capScope: "study-wide",
      intersectionCaps: [
        { stratumKey: '[["risk","low"]]', cap: 100 },
        { stratumKey: '[["risk","high"]]', cap: 100 },
      ],
    },
    blockSettings: {
      defaultRule: { mode: "random-pool", sizes: [2, 4] },
      trackingScope: "per-intersection",
      allowPartialFinalBlock: true,
    },
  };
  const sites = Object.fromEntries(
    seam.siteIds.map((id, index) => [id, index % 2 ? "south" : "north"])
  );

  it("offers the synthetic sites a plan maps onto", async () => {
    const prepared = (await ask(createStudyDataSession(), {
      type: "prepare",
      study: TAVR_SAVR_USDM,
    })) as PreparedStudy;
    expect(prepared.ok && prepared.allocationSiteIds).toEqual(seam.siteIds);
  });

  it("allocates with the plan and summarises it, and keeps it on rerun", async () => {
    const session = createStudyDataSession();
    const summary = (await ask(session, {
      type: "run",
      seed: 9,
      nSubjects: 40,
      study: TAVR_SAVR_USDM,
      allocation: { plan, sites },
    })) as RunSummary;
    expect(summary.allocation).toMatchObject({
      planName: "Session plan",
      planDigest: computePlanDigest(plan),
      capExhausted: 0,
    });
    expect(
      summary.allocation!.assigned + summary.allocation!.screenFailures
    ).toBe(40);
    const rerun = (await ask(session, {
      type: "rerun",
      design: summary.design,
    })) as { summary: RunSummary };
    expect(rerun.summary.allocation).toEqual(summary.allocation);
  });

  it("leaves a run without a plan as it was", async () => {
    const summary = (await ask(createStudyDataSession(), {
      type: "run",
      seed: 9,
      nSubjects: 40,
      study: TAVR_SAVR_USDM,
    })) as RunSummary;
    expect(summary).not.toHaveProperty("allocation");
  });

  it("refuses the run, saying why, when a site has no plan site", async () => {
    await expect(
      ask(createStudyDataSession(), {
        type: "run",
        seed: 9,
        nSubjects: 40,
        study: TAVR_SAVR_USDM,
        allocation: { plan, sites: { ...sites, "101": "" } },
      })
    ).rejects.toThrow(
      'Plan "Session plan" can\'t allocate this study. Choose a plan site for synthetic site 101.'
    );
  });
});
