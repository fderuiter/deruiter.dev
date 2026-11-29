import {
  MT19937_BLOCK_ALGORITHM_ID,
  MT19937_MINIMIZATION_ALGORITHM_ID,
  buildImmutableArtifact,
  generateBlockSchedule,
  generateMinimizationSchedule,
  type AllocationRow,
  type BlockRandomizationRequest,
  type MinimizationRandomizationRequest,
  type RandomizationArtifact,
  type RandomizationExportGate,
  type RandomizationRequest,
} from "@/lib/randomization";

/** Shared plans and artifacts for the static code export tests (#4012). */

const PROVENANCE = {
  studyId: "study-1",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "r1",
  usdmSha256: "0".repeat(64),
};

export const STUDY = {
  protocolId: "PROT-1",
  studyName: "Code",
  phase: "Phase II",
};

export const HOSTILE = [
  'a"b',
  "c,d",
  "line\nbreak\r\nthere",
  "$HOME `whoami` ${x}",
  "back\\slash \\u0041",
  "'); DROP TABLE x; --",
  '"""',
  "*/ run; /*",
  "日本 Fémina 🧪",
  "   padded",
];

export function blockPlan(
  overrides: Partial<BlockRandomizationRequest> = {}
): BlockRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-code",
    name: 'Code "plan"\n$x',
    provenance: PROVENANCE,
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    arms: [
      { id: "arm-a", code: "A", label: 'Active "10 mg"', allocationRatio: 1 },
      { id: "arm-p", code: "P", label: "Placebo, matched", allocationRatio: 1 },
    ],
    sites: [
      { id: "site-1", code: "007", label: "North", recruitmentWeight: 2.5 },
      { id: "site-2", code: "008", label: "South", recruitmentWeight: 1 },
    ],
    factors: [
      {
        id: "risk",
        code: "RISK",
        label: "Risk!",
        levels: [
          { id: "low", code: "L", label: "Low 日本" },
          { id: "high", code: "H", label: "High" },
        ],
      },
      {
        id: "risk-2",
        code: "RISK2",
        label: "Risk?",
        levels: [
          { id: "y", code: "Y", label: "Yes" },
          { id: "n", code: "N", label: "No" },
        ],
      },
    ],
    seed: { value: "CodeSeed2026", source: "custom" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
    enrollmentTarget: 32,
    caps: {
      strategy: "manual",
      capScope: "study-wide",
      intersectionCaps: [
        { stratumKey: '[["risk","low"],["risk-2","y"]]', cap: 8 },
        { stratumKey: '[["risk","low"],["risk-2","n"]]', cap: 8 },
        { stratumKey: '[["risk","high"],["risk-2","y"]]', cap: 8 },
        { stratumKey: '[["risk","high"],["risk-2","n"]]', cap: 8 },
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

export function minimizationPlan(): MinimizationRandomizationRequest {
  const block = blockPlan();
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-min",
    name: "Weighted minimization",
    provenance: PROVENANCE,
    method: "MINIMIZATION",
    algorithmId: MT19937_MINIMIZATION_ALGORITHM_ID,
    arms: block.arms,
    sites: block.sites,
    factors: block.factors,
    seed: { value: "CodeMin2026", source: "generated" },
    subjectIdMask: { pattern: "{SITE}-{SEQ:5}" },
    enrollmentTarget: 20,
    caps: {
      strategy: "marginal",
      capScope: "study-wide",
      levelCaps: [],
      totalEnrollment: 20,
    },
    minimizationSettings: { virtualCohortSize: 20, biasedCoinProbability: 0.8 },
  };
}

export function artifactOf(
  plan: RandomizationRequest,
  edit: (rows: AllocationRow[]) => AllocationRow[] = (rows) => rows
): RandomizationArtifact {
  const generated =
    plan.method === "BLOCK"
      ? generateBlockSchedule(plan)
      : generateMinimizationSchedule(plan);
  if (!generated.ok) throw new Error(generated.findings[0]?.code);
  return buildImmutableArtifact({
    request: plan,
    reducedRatios: generated.reducedRatios,
    rows: edit([...generated.rows]),
    now: () => new Date("2026-11-24T00:00:00.000Z"),
  });
}

/** Rows whose IDs and stratum keys carry the hostile strings. */
export function hostileArtifact(): RandomizationArtifact {
  return artifactOf(blockPlan(), (rows) =>
    rows.map((row, index) =>
      index < HOSTILE.length
        ? {
            ...row,
            subjectId: HOSTILE[index],
            stratumKey: HOSTILE.at(-1 - index)!,
          }
        : row
    )
  );
}

export const GATE: RandomizationExportGate = {
  lifecycle: "promoted",
  disclosure: "full",
  fullDisclosureAcknowledged: true,
  useNoticeAcknowledged: true,
};
