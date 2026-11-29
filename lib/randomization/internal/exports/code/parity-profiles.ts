/**
 * Synthetic reference plans that code export is qualified on (tickets #4013
 * and #4014, RND-CODE-010, RND-CODE-011). The repository's tests and
 * `scripts/randomization-code-parity.ts` run every language against the
 * same plans, so one list says what "qualified" covers. Every plan is a
 * standard random-pool BLOCK plan the dynamic scripts support; together
 * they exercise unequal ratios, one and many sites, no and many factors,
 * partial tails, study-wide, per-site and proportional caps, a hex seed,
 * random and checksum ID masks, more than 624 draws on both streams, and
 * text that needs escaping in every language.
 *
 * The plans are synthetic. No participant, site or study data is in them.
 */

import {
  MT19937_BLOCK_ALGORITHM_ID,
  type BlockRandomizationRequest,
} from "../../../types";

/** One named reference plan. */
export interface RandomizationParityProfile {
  readonly id: string;
  readonly description: string;
  readonly plan: () => BlockRandomizationRequest;
}

const PROVENANCE = {
  studyId: "parity-study",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "r1",
  usdmSha256: "0".repeat(64),
};

function basePlan(
  overrides: Partial<BlockRandomizationRequest> = {}
): BlockRandomizationRequest {
  return {
    contractVersion: 1,
    planSchemaVersion: 1,
    id: "plan-parity",
    name: 'Parity "plan"\n$x',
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
    seed: { value: "ParitySeed2026", source: "custom" },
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

function oneFactor(
  overrides: Partial<BlockRandomizationRequest> = {}
): BlockRandomizationRequest {
  const base = basePlan();
  return basePlan({
    factors: [base.factors[0]],
    caps: {
      strategy: "manual",
      capScope: "study-wide",
      intersectionCaps: [
        { stratumKey: '[["risk","low"]]', cap: 7 },
        { stratumKey: '[["risk","high"]]', cap: 5 },
      ],
    },
    ...overrides,
  });
}

/** The reference plans, in a fixed order. */
export const RANDOMIZATION_PARITY_PROFILES: readonly RandomizationParityProfile[] =
  Object.freeze([
    {
      id: "two-sites-two-factors",
      description: "Two sites, two factors, block sizes 2 and 4",
      plan: () => basePlan(),
    },
    {
      id: "unequal-ratio-long-stream",
      description:
        "4:2 ratio (2:1 reduced), one site, no factors, 700 rows with {RND:6}{CHECKSUM} IDs, past 624 draws on both streams",
      plan: () =>
        basePlan({
          arms: [
            { id: "arm-a", code: "A", label: "Active", allocationRatio: 4 },
            { id: "arm-p", code: "P", label: "Placebo", allocationRatio: 2 },
          ],
          sites: [
            { id: "site-1", code: "S1", label: "One", recruitmentWeight: 1 },
          ],
          factors: [],
          subjectIdMask: { pattern: "{SITE}-{RND:6}{CHECKSUM}" },
          enrollmentTarget: 700,
          caps: {
            strategy: "manual",
            capScope: "study-wide",
            intersectionCaps: [{ stratumKey: "[]", cap: 700 }],
          },
          blockSettings: {
            defaultRule: { mode: "random-pool", sizes: [3, 6, 9] },
            trackingScope: "global",
            allowPartialFinalBlock: true,
          },
        }),
    },
    {
      id: "partial-tails-shared-caps",
      description: "Partial tails under study-wide caps shared by two sites",
      plan: () => oneFactor(),
    },
    {
      id: "per-site-caps",
      description: "Per-site caps, including a zero cap",
      plan: () =>
        oneFactor({
          caps: {
            strategy: "manual",
            capScope: "per-site",
            intersectionCaps: [
              { stratumKey: '[["risk","low"]]', siteId: "site-1", cap: 3 },
              { stratumKey: '[["risk","low"]]', siteId: "site-2", cap: 6 },
              { stratumKey: '[["risk","high"]]', siteId: "site-1", cap: 0 },
              { stratumKey: '[["risk","high"]]', siteId: "site-2", cap: 5 },
            ],
          },
        }),
    },
    {
      id: "proportional-caps",
      description: "Proportional caps resolved from a total of 22",
      plan: () =>
        basePlan({
          enrollmentTarget: 22,
          caps: {
            strategy: "proportional",
            capScope: "study-wide",
            totalEnrollment: 22,
            factorLevelPercentages: {
              risk: { low: 60, high: 40 },
              "risk-2": { y: 50, n: 50 },
            },
          },
        }),
    },
    {
      id: "hex-seed-escaped-text",
      description:
        "32-character hex seed, quotes, commas, a backslash, a line break and non-ASCII text in codes and a {STRATUM} mask",
      plan: () =>
        oneFactor({
          seed: {
            value: "0123456789ABCDEFabcdef0123456789",
            source: "generated",
          },
          arms: [
            { id: "arm-a", code: 'A"1', label: "x", allocationRatio: 1 },
            { id: "arm-b", code: "B,\\2", label: "y", allocationRatio: 1 },
          ],
          sites: [
            { id: "site-1", code: "S'1", label: "North", recruitmentWeight: 1 },
            {
              id: "site-2",
              code: "日本",
              label: "South",
              recruitmentWeight: 1,
            },
          ],
          factors: [
            {
              id: "risk",
              code: "RISK",
              label: "Risk",
              levels: [
                { id: "low", code: "L", label: ' lo"w\n$x' },
                { id: "high", code: "H", label: "<5 years" },
              ],
            },
          ],
          subjectIdMask: { pattern: "R-{SITE}/{STRATUM}-{SEQ:3}{CHECKSUM}" },
        }),
    },
  ]);
