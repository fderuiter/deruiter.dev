// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  MT19937_BLOCK_ALGORITHM_ID,
  MT19937_MINIMIZATION_ALGORITHM_ID,
  generateBlockSchedule,
  generateMinimizationSchedule,
  type BlockRandomizationRequest,
  type MinimizationRandomizationRequest,
  type StratificationFactorSpec,
} from "@/lib/randomization";

/**
 * The minimization engine and marginal block schedules keep a running list
 * of intersections that still have room instead of asking the ledger about
 * every intersection at every site for every row (#4016 limit
 * measurements). The lists must give exactly the rows the plain filter gave.
 * Each digest below was recorded from the engine before the change, on
 * plans whose small caps close intersections part-way through.
 */

const PROVENANCE = {
  studyId: "study-1",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "r1",
  usdmSha256: "0".repeat(64),
};

const factor = (id: string, levelCount: number): StratificationFactorSpec => ({
  id,
  code: id.toUpperCase(),
  label: id,
  levels: Array.from({ length: levelCount }, (_, i) => ({
    id: `${id}-${i + 1}`,
    code: `L${i + 1}`,
    label: `${id} level ${i + 1}`,
  })),
});

const FACTORS = [factor("age", 3), factor("sex", 2), factor("region", 2)];

const SITES = [
  { id: "site-1", code: "S01", label: "Site 1", recruitmentWeight: 3 },
  { id: "site-2", code: "S02", label: "Site 2", recruitmentWeight: 1 },
  { id: "site-3", code: "S03", label: "Site 3", recruitmentWeight: 0 },
  { id: "site-4", code: "S04", label: "Site 4", recruitmentWeight: 2 },
];

const ARMS = [
  { id: "arm-a", code: "A", label: "Active", allocationRatio: 2 },
  { id: "arm-b", code: "B", label: "Comparator", allocationRatio: 1 },
  { id: "arm-p", code: "P", label: "Placebo", allocationRatio: 1 },
];

/** Small level caps, so cells close while the schedule is drawn. */
const LEVEL_CAPS = [
  { factorId: "age", levelId: "age-1", cap: 7 },
  { factorId: "age", levelId: "age-3", cap: 3 },
  { factorId: "sex", levelId: "sex-1", cap: 9 },
  { factorId: "sex", levelId: "sex-2", cap: 11 },
  { factorId: "region", levelId: "region-1", cap: 5 },
];

function minimization(
  capScope: "study-wide" | "per-site",
  totalEnrollment: number | undefined,
  n: number
): MinimizationRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: `plan-open-${capScope}`,
    name: "Synthetic closing-caps plan",
    provenance: PROVENANCE,
    method: "MINIMIZATION",
    algorithmId: MT19937_MINIMIZATION_ALGORITHM_ID,
    arms: ARMS,
    sites: SITES,
    factors: FACTORS,
    seed: { value: "OpenCells2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
    enrollmentTarget: n,
    caps: {
      strategy: "marginal",
      capScope,
      levelCaps: LEVEL_CAPS,
      ...(totalEnrollment === undefined ? {} : { totalEnrollment }),
    },
    minimizationSettings: { virtualCohortSize: n, biasedCoinProbability: 0.7 },
  };
}

function marginalBlock(
  capScope: "study-wide" | "per-site",
  sitePolicy: "round-robin-v1" | "site-major-v1"
): BlockRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: `plan-open-block-${capScope}`,
    name: "Synthetic closing-caps block plan",
    provenance: PROVENANCE,
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    arms: ARMS,
    sites: SITES,
    factors: FACTORS,
    seed: { value: "OpenBlocks2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
    enrollmentTarget: 200,
    caps: {
      strategy: "marginal",
      capScope,
      sitePolicy,
      levelCaps: LEVEL_CAPS,
      totalEnrollment: 40,
    },
    blockSettings: {
      defaultRule: { mode: "random-pool", sizes: [4, 8] },
      trackingScope: "per-intersection",
      allowPartialFinalBlock: true,
    },
  };
}

function digestOf(
  result:
    | { ok: true; rows: readonly unknown[] }
    | { ok: false; findings: readonly { code: string; fieldPath?: string }[] }
): string {
  if (!result.ok) {
    throw new Error(
      result.findings.map((f) => `${f.code} ${f.fieldPath ?? ""}`).join("; ")
    );
  }
  return `${result.rows.length}:${createHash("sha256")
    .update(JSON.stringify(result.rows))
    .digest("hex")}`;
}

describe("open-intersection lists keep the engine's rows", () => {
  it.each([
    [
      "per-site caps, no total",
      minimization("per-site", undefined, 160),
      "MIN_PER_SITE",
    ],
    [
      "study-wide caps and total",
      minimization("study-wide", 60, 160),
      "MIN_STUDY_WIDE",
    ],
  ] as const)("minimization with %s", (_, request, key) => {
    expect(digestOf(generateMinimizationSchedule(request))).toBe(EXPECTED[key]);
  });

  it.each([
    [
      "per-site caps, round robin",
      marginalBlock("per-site", "round-robin-v1"),
      "BLOCK_PER_SITE",
    ],
    [
      "study-wide caps, site major",
      marginalBlock("study-wide", "site-major-v1"),
      "BLOCK_STUDY_WIDE",
    ],
  ] as const)("marginal block schedule with %s", (_, request, key) => {
    expect(digestOf(generateBlockSchedule(request))).toBe(EXPECTED[key]);
  });
});

const EXPECTED = {
  MIN_PER_SITE:
    "60:9dec43e8db71db28667df4389f5a115225ed8337e93afa509cc47bab3984b587",
  MIN_STUDY_WIDE:
    "20:6a339bbf63bdd96cc9af69ba5387e31af429e027022f60e14fba3d1efd124faf",
  BLOCK_PER_SITE:
    "80:788ec1f238eb8c5e1db413da025e8c21e2385f20881c064d0f8508a9518c872b",
  BLOCK_STUDY_WIDE:
    "20:01413ab42ad946de68697a4767cd85325759fccd73449f33b7921a883eb1ff74",
} as const;
