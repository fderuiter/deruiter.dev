// @vitest-environment node
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  MT19937_BLOCK_ALGORITHM_ID,
  buildImmutableArtifact,
  generateBlockSchedule,
  type BlockRandomizationRequest,
  type RandomizationArtifact,
  type RandomizationExportGate,
} from "@/lib/randomization";
import {
  columnName,
  pdfFooterText,
  prepareRandomizationPdf,
  prepareRandomizationWorkbook,
  toPdfText,
} from "@/lib/randomization/export-documents";

/** Workbook and PDF report exports (#4011). */

const PROVENANCE = {
  studyId: "study-1",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "r1",
  usdmSha256: "0".repeat(64),
};

const STUDY = {
  protocolId: "PROT-0042",
  studyName: "Valve study",
  phase: "Phase III Trial",
};

function plan(
  overrides: Partial<BlockRandomizationRequest> = {}
): BlockRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-docs",
    name: "Document plan",
    provenance: PROVENANCE,
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    arms: [
      {
        id: "arm-a",
        code: "A",
        label: '=HYPERLINK("http://x")',
        allocationRatio: 1,
      },
      { id: "arm-p", code: "P", label: "Placebo", allocationRatio: 1 },
    ],
    sites: [
      { id: "site-1", code: "007", label: "North", recruitmentWeight: 2.5 },
      { id: "site-2", code: "008", label: "South", recruitmentWeight: 1 },
    ],
    factors: [
      {
        id: "risk",
        code: "RISK",
        label:
          "Baseline surgical risk category as assessed by the heart team at screening, with a very long label",
        levels: [
          { id: "low", code: "L", label: "Low 日本" },
          { id: "high", code: "H", label: "High" },
        ],
      },
    ],
    seed: { value: "DocSeed2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
    enrollmentTarget: 240,
    caps: {
      strategy: "manual",
      capScope: "per-site",
      intersectionCaps: [
        { stratumKey: '[["risk","low"]]', cap: 60 },
        { stratumKey: '[["risk","high"]]', cap: 60 },
      ],
    },
    blockSettings: {
      defaultRule: { mode: "random-pool", sizes: [2, 4] },
      trackingScope: "per-intersection",
      allowPartialFinalBlock: true,
    },
    ...overrides,
  };
}

function artifactOf(request: BlockRandomizationRequest): RandomizationArtifact {
  const generated = generateBlockSchedule(request);
  if (!generated.ok) throw new Error(generated.findings[0]?.code);
  return buildImmutableArtifact({
    request,
    reducedRatios: generated.reducedRatios,
    rows: generated.rows,
    now: () => new Date("2026-11-24T00:00:00.000Z"),
  });
}

const FULL: RandomizationExportGate = {
  lifecycle: "promoted",
  disclosure: "full",
  fullDisclosureAcknowledged: true,
  useNoticeAcknowledged: true,
};
const MASKED: RandomizationExportGate = {
  lifecycle: "promoted",
  disclosure: "masked",
  fullDisclosureAcknowledged: false,
  useNoticeAcknowledged: true,
};

async function workbook(
  artifact: RandomizationArtifact,
  gate: RandomizationExportGate
) {
  const prepared = await prepareRandomizationWorkbook({
    artifact,
    study: STUDY,
    gate,
  });
  if (!prepared.allowed) throw new Error(prepared.code);
  const zip = await JSZip.loadAsync(prepared.content);
  const read = (name: string) => zip.file(name)!.async("string");
  return { prepared, zip, read };
}

/** Inline string cells of a sheet, by reference. */
function cells(xml: string): Map<string, { type: string; value: string }> {
  const found = new Map<string, { type: string; value: string }>();
  for (const match of xml.matchAll(
    /<c r="([A-Z]+\d+)"(?: s="\d+")?(?: t="(\w+)")?(?:\/>|>(.*?)<\/c>)/g
  )) {
    const [, ref, type = "n", body = ""] = match;
    const text = /<t[^>]*>(.*?)<\/t>/.exec(body)?.[1];
    const value = /<v>(.*?)<\/v>/.exec(body)?.[1];
    found.set(ref, {
      type,
      value: (text ?? value ?? "")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&"),
    });
  }
  return found;
}

describe("workbook", () => {
  it("has the two sheets and a valid package structure", async () => {
    const { zip, read } = await workbook(artifactOf(plan()), FULL);
    expect(Object.keys(zip.files).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ]);
    const book = await read("xl/workbook.xml");
    expect(book).toContain('name="Schema"');
    expect(book).toContain('name="Audit &amp; Configuration"');
  });

  it("writes every allocation as text cells with a frozen, filtered header", async () => {
    const artifact = artifactOf(plan());
    const { read } = await workbook(artifact, FULL);
    const xml = await read("xl/worksheets/sheet1.xml");
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('ySplit="1"');
    expect(xml).toMatch(/<autoFilter ref="A1:F\d+"\/>/);
    expect(xml).not.toContain("<f>");
    const grid = cells(xml);
    expect(grid.get("A1")).toEqual({ type: "inlineStr", value: "Subject ID" });
    expect(grid.get("F1")?.value).toBe("Treatment Arm");
    expect(grid.get("A2")).toEqual({
      type: "inlineStr",
      value: artifact.rows[0].subjectId,
    });
    expect(grid.get("B2")?.value).toMatch(/^00[78]$/);
    expect(grid.get("B2")?.type).toBe("inlineStr");
    // Block numbers are numbers; everything else is a string.
    expect(grid.get("D2")?.type).toBe("n");
    const last = artifact.rows.length + 1;
    expect(grid.get(`A${last}`)?.value).toBe(artifact.rows.at(-1)!.subjectId);
    expect(grid.has(`A${last + 1}`)).toBe(false);
    // A formula-looking label stays a plain string.
    const arms = [...grid.values()].map((c) => c.value);
    expect(arms).toContain('A - =HYPERLINK("http://x")');
  });

  it("keeps every input in the audit sheet", async () => {
    const artifact = artifactOf(plan());
    const { read } = await workbook(artifact, FULL);
    const audit = [...cells(await read("xl/worksheets/sheet2.xml")).values()]
      .map((c) => c.value)
      .join("\n");
    expect(audit).toContain(artifact.digest.hex);
    expect(audit).toContain("recruitment weight 2.5");
    expect(audit).toContain("Seed");
    expect(audit).toContain("DocSeed2026");
    expect(audit).toContain('"recruitmentWeight":2.5');
    expect(audit).toContain("PROT-0042");
  });

  it("leaves out the seed, treatment and request when masked", async () => {
    const { read, prepared } = await workbook(artifactOf(plan()), MASKED);
    expect(prepared.allowed && prepared.filename).toMatch(
      /-masked-schedule\.xlsx$/
    );
    const schema = [...cells(await read("xl/worksheets/sheet1.xml")).entries()];
    expect(
      schema.filter(([ref]) => ref.startsWith("F") && ref !== "F1")
    ).not.toHaveLength(0);
    for (const [ref, cell] of schema) {
      if (ref.startsWith("F") && ref !== "F1")
        expect(cell.value).toBe("Blinded");
    }
    const audit = await read("xl/worksheets/sheet2.xml");
    expect(audit).not.toContain("DocSeed2026");
    expect(audit).toContain("Not included in a masked presentation");
  });

  it("is deterministic and refuses an exploration", async () => {
    const artifact = artifactOf(plan());
    const a = await workbook(artifact, FULL);
    const b = await workbook(artifact, FULL);
    expect(Buffer.from(a.prepared.allowed ? a.prepared.content : [])).toEqual(
      Buffer.from(b.prepared.allowed ? b.prepared.content : [])
    );
    expect(
      await prepareRandomizationWorkbook({
        artifact,
        study: STUDY,
        gate: { ...FULL, lifecycle: "exploration" },
      })
    ).toMatchObject({ allowed: false, code: "EXPLORATION_EXPORT_BLOCKED" });
  });

  it("names columns past Z", () => {
    expect([0, 25, 26, 51, 701, 702].map(columnName)).toEqual([
      "A",
      "Z",
      "AA",
      "AZ",
      "ZZ",
      "AAA",
    ]);
  });
});

async function pdf(
  artifact: RandomizationArtifact,
  gate: RandomizationExportGate
) {
  const prepared = await prepareRandomizationPdf({
    artifact,
    study: STUDY,
    gate,
  });
  if (!prepared.allowed) throw new Error(prepared.code);
  return {
    prepared,
    text: Buffer.from(prepared.content).toString("latin1"),
  };
}

describe("PDF report", () => {
  it("is an A4 report with a footer on every page", async () => {
    const artifact = artifactOf(plan());
    const { text, prepared } = await pdf(artifact, FULL);
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(prepared.allowed && prepared.mimeType).toBe("application/pdf");
    const pages = text.match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;
    expect(pages).toBeGreaterThan(2);
    expect(text).toMatch(/\/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/);
    for (let page = 1; page <= pages; page += 1) {
      expect(text).toContain(
        `(${pdfFooterText(STUDY.protocolId, page, pages, artifact)})`
      );
    }
  });

  it("reads in order: title, use notice, metadata, methodology, allocations", async () => {
    const artifact = artifactOf(plan());
    const { text } = await pdf(artifact, FULL);
    const order = [
      "(Randomization schedule)",
      "(Study and provenance)",
      "(Methodology)",
      "(Limitations)",
      `(Allocations \\(${artifact.rows.length}\\))`,
    ].map((needle) => text.indexOf(needle));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain(`(${artifact.rows[0].subjectId})`);
    expect(text).toContain(artifact.digest.hex.slice(0, 40));
  });

  it("replaces characters the font can't draw, and says so", async () => {
    const { text } = await pdf(artifactOf(plan()), FULL);
    expect(text).toContain("(Low ??)");
    expect(text).toMatch(/shown as \?/);
    expect(toPdfText("Fémina – “ok” 日")).toEqual({
      text: "Fémina – “ok” ?",
      replaced: true,
    });
  });

  it("handles an empty schedule and the masked presentation", async () => {
    const empty = buildImmutableArtifact({
      request: plan(),
      reducedRatios: [1, 1],
      rows: [],
      now: () => new Date("2026-11-24T00:00:00.000Z"),
    });
    const { text: emptyText } = await pdf(empty, FULL);
    expect(emptyText).toContain("(No allocations were generated.)");
    const { text: masked, prepared } = await pdf(artifactOf(plan()), MASKED);
    expect(masked).not.toContain("DocSeed2026");
    expect(masked).toContain("(Blinded)");
    expect(prepared.allowed && prepared.filename).toMatch(
      /-masked-report\.pdf$/
    );
  });

  it("is deterministic and makes no compliance claim", async () => {
    const artifact = artifactOf(plan());
    const a = await pdf(artifact, FULL);
    const b = await pdf(artifact, FULL);
    expect(a.text).toBe(b.text);
    expect(a.text).not.toMatch(/PDF\/UA|21 CFR|is validated|compliant/);
  });
});
