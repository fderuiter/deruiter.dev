// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MAX_EXPORT_FILENAME_STEM,
  MT19937_BLOCK_ALGORITHM_ID,
  MT19937_MINIMIZATION_ALGORITHM_ID,
  RANDOMIZATION_INTERCHANGE_FORMAT_ID,
  buildImmutableArtifact,
  computePlanDigest,
  decideRandomizationDataExport,
  describeRandomizationMethodology,
  generateBlockSchedule,
  generateMinimizationSchedule,
  prepareRandomizationExport,
  protectSpreadsheetText,
  verifyArtifact,
  type BlockRandomizationRequest,
  type MinimizationRandomizationRequest,
  type RandomizationArtifact,
  type RandomizationExportGate,
  type RandomizationRequest,
} from "@/lib/randomization";

/** Canonical JSON, CSV and validation manifest exports (#4010). */

const PROVENANCE = {
  studyId: "study-1",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "r1",
  usdmSha256: "0".repeat(64),
};

const STUDY = {
  protocolId: "=cmd|' /C calc'!A0",
  studyName: 'Valve "Study"\nline two',
  phase: "Phase III Trial",
};

function blockPlan(): BlockRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-block",
    name: "../../etc/passwd\u0000 plan",
    provenance: PROVENANCE,
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    arms: [
      {
        id: "arm-a",
        code: "A",
        label: '=HYPERLINK("http://x")',
        allocationRatio: 2,
      },
      { id: "arm-p", code: "P", label: "Placebo, matched", allocationRatio: 1 },
    ],
    sites: [
      { id: "site-1", code: "007", label: "North", recruitmentWeight: 3 },
      { id: "site-2", code: "008", label: "South", recruitmentWeight: 1 },
    ],
    factors: [
      {
        id: "sex",
        code: "SEX",
        label: "+Sex",
        levels: [
          { id: "sex-f", code: "F", label: "Fémina" },
          { id: "sex-m", code: "M", label: "@Male" },
        ],
      },
    ],
    seed: { value: "ExportSeed2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
    enrollmentTarget: 40,
    caps: {
      strategy: "manual",
      capScope: "per-site",
      intersectionCaps: [
        { stratumKey: '[["sex","sex-f"]]', cap: 10 },
        { stratumKey: '[["sex","sex-m"]]', cap: 10 },
      ],
    },
    blockSettings: {
      defaultRule: { mode: "random-pool", sizes: [3, 6] },
      trackingScope: "per-intersection",
      allowPartialFinalBlock: true,
    },
  };
}

function minimizationPlan(): MinimizationRandomizationRequest {
  const block = blockPlan();
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-min",
    name: "Minimization plan",
    provenance: PROVENANCE,
    method: "MINIMIZATION",
    algorithmId: MT19937_MINIMIZATION_ALGORITHM_ID,
    arms: block.arms,
    sites: [block.sites[0]],
    factors: block.factors,
    seed: { value: "ExportMin2026", source: "generated" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:5}" },
    enrollmentTarget: 24,
    caps: {
      strategy: "marginal",
      capScope: "study-wide",
      levelCaps: [],
      totalEnrollment: 24,
    },
    minimizationSettings: { virtualCohortSize: 24, biasedCoinProbability: 0.8 },
  };
}

function artifactOf(plan: RandomizationRequest): RandomizationArtifact {
  const generated =
    plan.method === "BLOCK"
      ? generateBlockSchedule(plan)
      : generateMinimizationSchedule(plan);
  if (!generated.ok) throw new Error(generated.findings[0]?.code);
  return buildImmutableArtifact({
    request: plan,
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

function prepared(
  kind: string,
  artifact: RandomizationArtifact,
  gate: RandomizationExportGate
) {
  const result = prepareRandomizationExport(kind, {
    artifact,
    study: STUDY,
    gate,
  });
  if (!result.allowed) throw new Error(result.code);
  return result;
}

/** Minimal RFC 4180 parser, enough to read our own output back. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const body = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && body[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

describe("JSON interchange", () => {
  it.each([
    ["block", blockPlan()],
    ["minimization", minimizationPlan()],
  ])("round-trips a %s artifact through full verification", (_, plan) => {
    const artifact = artifactOf(plan);
    const file = prepared("allocation-json", artifact, FULL);
    const report = verifyArtifact(file.content);
    expect(report.outcome).toBe("verified");
    expect(report.regeneration.diffCount).toBe(0);
    const parsed = JSON.parse(file.content);
    expect(parsed.rows).toEqual(JSON.parse(JSON.stringify(artifact.rows)));
    expect(parsed.request).toEqual(JSON.parse(JSON.stringify(plan)));
    expect(
      parsed.request.sites.map(
        (s: { recruitmentWeight: number }) => s.recruitmentWeight
      )
    ).toEqual(plan.sites.map((s) => s.recruitmentWeight));
    expect(parsed.interchange.internalFormatId).toBe(
      RANDOMIZATION_INTERCHANGE_FORMAT_ID
    );
    expect(parsed.interchange.formatNote).toMatch(/Internal format identifier/);
  });

  it("is deterministic for the same artifact", () => {
    const artifact = artifactOf(blockPlan());
    const a = prepared("allocation-json", artifact, FULL);
    const b = prepared("allocation-json", artifact, FULL);
    expect(a.content).toBe(b.content);
    expect(a.filename).toBe(b.filename);
  });

  it("is never available as a masked presentation", () => {
    const artifact = artifactOf(blockPlan());
    expect(
      prepareRandomizationExport("allocation-json", {
        artifact,
        study: STUDY,
        gate: MASKED,
      })
    ).toMatchObject({ allowed: false, code: "FULL_DISCLOSURE_REQUIRED" });
  });
});

describe("shared identities", () => {
  it("names the same digests, request and versions in every export", () => {
    const artifact = artifactOf(blockPlan());
    const json = JSON.parse(
      prepared("allocation-json", artifact, FULL).content
    );
    const manifest = JSON.parse(
      prepared("validation-manifest", artifact, FULL).content
    );
    const csv = prepared("csv", artifact, FULL).content;
    const ids = json.interchange.identities;
    expect(ids.contentDigest).toBe(artifact.digest.hex);
    expect(ids.planDigest).toBe(computePlanDigest(artifact.request));
    expect(manifest.identities).toEqual(ids);
    expect(csv).toContain(ids.contentDigest);
    expect(csv).toContain(ids.planDigest);
    expect(csv).toContain(ids.eventProvenanceDigest);
    expect(manifest.plan.id).toBe(artifact.request.id);
    expect(
      manifest.arms.map((a: { reducedRatio: number }) => a.reducedRatio)
    ).toEqual([...artifact.reducedRatios]);
  });
});

describe("CSV schedule", () => {
  it("writes the documented columns, safe values and every row", () => {
    const artifact = artifactOf(blockPlan());
    const file = prepared("csv", artifact, FULL);
    expect(file.content.startsWith("\uFEFF")).toBe(true);
    const rows = parseCsv(file.content);
    const preamble = rows.filter((r) => r[0].startsWith("# "));
    const headerIndex = rows.findIndex((r) => r[0] === "Subject ID");
    expect(rows[headerIndex]).toEqual([
      "Subject ID",
      "Site",
      "'+Sex",
      "Block Number",
      "Block Size",
      "Treatment Arm",
    ]);
    const body = rows.slice(headerIndex + 1);
    expect(body).toHaveLength(artifact.rows.length);
    expect(body[0][0]).toBe(artifact.rows[0].subjectId);
    // Leading zeros are kept as text.
    expect(body.some((r) => r[0].startsWith("007-"))).toBe(true);
    expect(body.some((r) => r[1] === "007")).toBe(true);
    // Formula-leading labels are protected; non-ASCII survives.
    expect(body.some((r) => r[2] === "'@Male")).toBe(true);
    expect(body.some((r) => r[2] === "Fémina")).toBe(true);
    expect(body.some((r) => r[5] === 'A - =HYPERLINK("http://x")')).toBe(true);
    expect(body.every((r) => !/^[=+\-@]/.test(r[5]))).toBe(true);
    expect(body.some((r) => r[5] === "P - Placebo, matched")).toBe(true);
    // Metadata: one line each, protected, newline flattened, quotes escaped.
    const protocol = preamble.find((r) => r[0].startsWith("# Protocol ID:"));
    expect(protocol?.[0]).toBe("# Protocol ID: '=cmd|' /C calc'!A0");
    const name = preamble.find((r) => r[0].startsWith("# Study name:"));
    expect(name?.[0]).toBe('# Study name: Valve "Study" line two');
    expect(
      preamble.some((r) => r[0].startsWith("# Seed: ExportSeed2026"))
    ).toBe(true);
    for (const line of file.content.replace(/^\uFEFF/, "").split("\r\n")) {
      expect(line).not.toMatch(/^[=+\-@\t]/);
    }
  });

  it("protects every formula-leading character", () => {
    for (const lead of ["=", "+", "-", "@", "\t", "\r"]) {
      expect(protectSpreadsheetText(`${lead}x`)).toBe(`'${lead}x`);
    }
    expect(protectSpreadsheetText("0042")).toBe("0042");
  });

  it("masks treatment, blocks and the seed in a masked presentation", () => {
    const artifact = artifactOf(blockPlan());
    const file = prepared("csv", artifact, MASKED);
    expect(file.disclosure.label).toBe("masked-presentation");
    const rows = parseCsv(file.content);
    const headerIndex = rows.findIndex((r) => r[0] === "Subject ID");
    const body = rows.slice(headerIndex + 1);
    expect(body).toHaveLength(artifact.rows.length);
    expect(body.every((r) => r[5] === "Blinded")).toBe(true);
    expect(body.every((r) => r[3] === "" && r[4] === "")).toBe(true);
    expect(file.content).not.toContain("ExportSeed2026");
    expect(file.content).toMatch(/Masked presentation/);
    expect(file.filename).toMatch(/-masked-schedule\.csv$/);
  });
});

describe("validation manifest and methodology", () => {
  it("summarizes the design and leaves reconstruction inputs out when masked", () => {
    const artifact = artifactOf(blockPlan());
    const full = JSON.parse(
      prepared("validation-manifest", artifact, FULL).content
    );
    expect(full.plan.seedValue).toBe("ExportSeed2026");
    expect(full.blockRules.defaultSizes).toEqual([3, 6]);
    expect(full.caps).toEqual({
      strategy: "manual",
      scope: "per-site",
      entryCount: 2,
    });
    const masked = JSON.parse(
      prepared("validation-manifest", artifact, MASKED).content
    );
    expect(masked.plan.seedValue).toBeUndefined();
    expect(masked.blockRules.defaultSizes).toBeUndefined();
    expect(JSON.stringify(masked)).not.toContain("ExportSeed2026");
  });

  it("describes the scope and rules the plan actually uses", () => {
    const perSite = describeRandomizationMethodology(blockPlan(), {
      includeReconstructionInputs: true,
    }).narrative.join(" ");
    expect(perSite).toMatch(/separately at each site/);
    expect(perSite).toMatch(/cut short/);
    const studyWide = describeRandomizationMethodology(
      {
        ...blockPlan(),
        caps: { ...blockPlan().caps, capScope: "study-wide" },
        blockSettings: {
          ...blockPlan().blockSettings,
          allowPartialFinalBlock: false,
          defaultRule: {
            mode: "random-pool",
            sizes: [3, 6],
            softUsageLimits: [
              {
                blockSize: 6,
                maxUses: 1,
                exhaustionPolicy: "fallback-to-original-pool",
              },
            ],
          },
        },
      } as BlockRandomizationRequest,
      { includeReconstructionInputs: false }
    );
    const text = studyWide.narrative.join(" ");
    expect(text).toMatch(/across the whole study/);
    expect(text).toMatch(/soft/);
    expect(text).toMatch(/run is refused/);
    expect(text).not.toMatch(/3, 6/);
    const minimization = describeRandomizationMethodology(minimizationPlan(), {
      includeReconstructionInputs: true,
    }).narrative.join(" ");
    expect(minimization).toMatch(/biased coin with probability 0\.8/);
  });

  it("makes no validation, compliance or authorization claims", () => {
    const artifact = artifactOf(blockPlan());
    for (const kind of ["allocation-json", "csv", "validation-manifest"]) {
      const text = prepared(kind, artifact, FULL).content;
      expect(text).not.toMatch(
        /\b(is|are) (validated|compliant|certified)\b|21 CFR|CRO authori[sz]ation|guarantee(s|d)? balance/i
      );
      expect(text).toMatch(/not validated for clinical use|makes no claim/);
    }
  });
});

describe("export gate and file names", () => {
  it("refuses exploration, unknown kinds and missing acknowledgements", () => {
    const artifact = artifactOf(blockPlan());
    const refuse = (kind: string, gate: RandomizationExportGate) =>
      prepareRandomizationExport(kind, { artifact, study: STUDY, gate });
    expect(refuse("csv", { ...FULL, lifecycle: "exploration" })).toMatchObject({
      allowed: false,
      code: "EXPLORATION_EXPORT_BLOCKED",
    });
    expect(refuse("pdf", FULL)).toMatchObject({
      allowed: false,
      code: "UNSUPPORTED_EXPORT_KIND",
    });
    expect(
      refuse("csv", { ...FULL, fullDisclosureAcknowledged: false })
    ).toMatchObject({
      allowed: false,
      code: "FULL_DISCLOSURE_NOT_ACKNOWLEDGED",
    });
    expect(
      refuse("allocation-json", { ...FULL, useNoticeAcknowledged: false })
    ).toMatchObject({ allowed: false, code: "USE_NOTICE_REQUIRED" });
    expect(decideRandomizationDataExport("csv", MASKED).allowed).toBe(true);
  });

  it("keeps file names bounded and free of paths and control characters", () => {
    const long = {
      ...blockPlan(),
      name: `${"/..\\".repeat(10)}‮${"x".repeat(200)}`,
    };
    for (const plan of [blockPlan(), long]) {
      const artifact = artifactOf(plan);
      for (const kind of ["allocation-json", "csv", "validation-manifest"]) {
        const { filename } = prepared(kind, artifact, FULL);
        expect(filename).not.toMatch(/[/\\\u0000-\u001f‮]/);
        expect(filename).not.toMatch(/^\./);
        expect(filename).toMatch(/^[\w.-]+$/);
        expect(filename.length).toBeLessThanOrEqual(
          MAX_EXPORT_FILENAME_STEM + 50
        );
        expect(filename).toContain(artifact.digest.hex.slice(0, 12));
        expect(filename).toMatch(/-full-/);
      }
    }
  });
});
