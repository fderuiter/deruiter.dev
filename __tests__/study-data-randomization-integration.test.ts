import { describe, expect, it } from "vitest";
import {
  MT19937_BLOCK_ALGORITHM_ID,
  MT19937_MINIMIZATION_ALGORITHM_ID,
  computePlanDigest,
  type BlockRandomizationRequest,
  type MinimizationRandomizationRequest,
  type RandomizationRequest,
} from "@/lib/randomization";
import {
  describeAllocationSeam,
  prepareStudyHandoff,
  proposeAllocationOptIn,
  runPipeline,
  type Dataset,
  type PipelineOptions,
  type StudyDataAllocationOptIn,
} from "@/lib/study-data";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";

/**
 * Opt-in profile-based allocation in the study data pipeline (#4015). The
 * device study's eligible subjects get their arm from a randomization plan;
 * without the opt-in nothing changes.
 */

const device = prepareStudyHandoff(TAVR_SAVR_USDM).definition;
const seam = describeAllocationSeam(device);
const [LOW, HIGH] = seam.strata[0].levels;

function find(datasets: readonly Dataset[], name: string, layer?: string) {
  const dataset = datasets.find(
    (each) => each.name === name && (!layer || each.layer === layer)
  );
  if (!dataset) throw new Error(`no ${name} dataset`);
  return dataset;
}

function rows(dataset: Dataset): Record<string, string | number | null>[] {
  return Array.from({ length: dataset.rowCount }, (_, index) =>
    Object.fromEntries(
      dataset.variables.map((variable) => [
        variable.name,
        dataset.columns[variable.name][index],
      ])
    )
  );
}

const PROVENANCE = {
  studyId: "study-tavr",
  studyVersionId: "v1",
  studyDesignId: "d1",
  workspaceRevisionId: "R3",
  usdmSha256: "a".repeat(64),
};

const BASE = {
  contractVersion: 1 as const,
  planSchemaVersion: 1 as const,
  id: "plan-pipeline",
  name: "Pipeline plan",
  provenance: PROVENANCE,
  arms: [
    { id: "p-tavr", code: "T", label: "TAVR", allocationRatio: 1 },
    { id: "p-savr", code: "S", label: "SAVR", allocationRatio: 1 },
  ],
  sites: seam.siteIds.map((siteId) => ({
    id: `p-${siteId}`,
    code: siteId,
    label: `Site ${siteId}`,
    recruitmentWeight: 1,
  })),
  factors: [
    {
      id: "p-risk",
      code: "RISK",
      label: "Surgical risk",
      levels: [
        { id: "p-low", code: "LOW", label: LOW },
        { id: "p-high", code: "HIGH", label: HIGH },
      ],
    },
  ],
  seed: { value: "PipelineSeed4015", source: "custom" as const },
  subjectIdMask: { pattern: "{SITE}-{SEQ:4}" },
};

function blockPlan(
  overrides: Partial<BlockRandomizationRequest> = {}
): BlockRandomizationRequest {
  return {
    ...BASE,
    method: "BLOCK",
    algorithmId: MT19937_BLOCK_ALGORITHM_ID,
    enrollmentTarget: 400,
    caps: {
      strategy: "manual",
      capScope: "study-wide",
      intersectionCaps: [
        { stratumKey: '[["p-risk","p-low"]]', cap: 200 },
        { stratumKey: '[["p-risk","p-high"]]', cap: 200 },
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

function minimizationPlan(): MinimizationRandomizationRequest {
  return {
    ...BASE,
    arms: [
      { id: "p-tavr", code: "T", label: "TAVR", allocationRatio: 2 },
      { id: "p-savr", code: "S", label: "SAVR", allocationRatio: 1 },
    ],
    method: "MINIMIZATION",
    algorithmId: MT19937_MINIMIZATION_ALGORITHM_ID,
    enrollmentTarget: 400,
    caps: {
      strategy: "marginal",
      capScope: "study-wide",
      levelCaps: [],
      totalEnrollment: 400,
    },
    minimizationSettings: {
      virtualCohortSize: 400,
      biasedCoinProbability: 0.8,
    },
  };
}

function optIn(
  plan: RandomizationRequest,
  overrides: Partial<StudyDataAllocationOptIn> = {}
): StudyDataAllocationOptIn {
  return {
    kind: "profile-allocation",
    version: 1,
    plan,
    siteMap: Object.fromEntries(seam.siteIds.map((id) => [id, `p-${id}`])),
    strataMap: {
      [seam.strata[0].adslVariable]: {
        factorId: "p-risk",
        levels: { [LOW]: "p-low", [HIGH]: "p-high" },
      },
    },
    armMap: { "p-tavr": seam.arms[0].id, "p-savr": seam.arms[1].id },
    ...overrides,
  };
}

function run(options: PipelineOptions) {
  return runPipeline(device, options);
}

describe("without the opt-in", () => {
  it("leaves the run exactly as it was", () => {
    const legacy = run({ seed: 4015, nSubjects: 60 });
    const explicit = run({ seed: 4015, nSubjects: 60, allocation: undefined });
    expect(JSON.stringify(explicit.datasets)).toBe(
      JSON.stringify(legacy.datasets)
    );
    expect(legacy.manifest.allocation).toBeUndefined();
  });

  it("describes the seam a caller maps onto", () => {
    expect(seam.siteIds).toEqual([
      "101",
      "102",
      "103",
      "104",
      "105",
      "106",
      "107",
      "108",
    ]);
    expect(seam.arms.map((arm) => arm.id)).toEqual([
      "arm_rct_tavr",
      "arm_rct_savr",
    ]);
    expect(seam.strata[0].adslVariable).toBe("STRAT1R");
  });
});

describe("with a block plan", () => {
  const plan = blockPlan();
  const result = run({ seed: 4015, nSubjects: 120, allocation: optIn(plan) });
  const evidence = result.manifest.allocation!;
  const dm = rows(find(result.datasets, "DM", "collected"));
  const rand = rows(find(result.datasets, "RAND", "collected"));

  it("records RAND once per assigned subject, from the plan", () => {
    expect(evidence.planDigest).toBe(computePlanDigest(plan));
    expect(evidence.allocationSeed).toBe("PipelineSeed4015");
    expect(evidence.simulationSeed).toBe(4015);
    expect(evidence.provenance).toEqual(PROVENANCE);
    const assigned = evidence.outcomes.filter((o) => o.status === "assigned");
    expect(rand.map((r) => r.USUBJID)).toEqual(assigned.map((o) => o.usubjid));
    expect(rand.map((r) => r.ARMCD)).toEqual(assigned.map((o) => o.armCode));
    expect(new Set(assigned.map((o) => o.allocationId)).size).toBe(
      assigned.length
    );
    expect(assigned.every((o) => Number.isInteger(o.slotIndex))).toBe(true);
  });

  it("counts screened people and gives screen failures no slot", () => {
    expect(dm).toHaveLength(120);
    const failures = dm.filter((r) => r.SCREENFL === "FAIL");
    expect(evidence.screenFailures).toBe(failures.length);
    expect(failures.length).toBeGreaterThan(0);
    expect(evidence.outcomes).toHaveLength(120 - failures.length);
    const failed = new Set(failures.map((r) => r.USUBJID));
    expect(evidence.outcomes.some((o) => failed.has(o.usubjid))).toBe(false);
  });

  it("keeps USUBJID, SITEID and stratum consistent across RAND, DM and ADSL", () => {
    const siteOf = new Map(dm.map((r) => [r.USUBJID, r.SITEID]));
    for (const outcome of evidence.outcomes) {
      expect(outcome.siteId).toBe(siteOf.get(outcome.usubjid));
    }
    const levelId = { [LOW]: "p-low", [HIGH]: "p-high" };
    for (const row of rand) {
      const outcome = evidence.outcomes.find((o) => o.usubjid === row.USUBJID)!;
      expect(outcome.stratumKey).toBe(
        JSON.stringify([["p-risk", levelId[row.STRAT1R as string]]])
      );
    }
    const adsl = rows(find(result.datasets, "ADSL"));
    const randArm = new Map(rand.map((r) => [r.USUBJID, r.ARMCD]));
    for (const row of adsl) {
      if (randArm.has(row.USUBJID)) {
        expect(row.ARMCD ?? row.TRT01PN ?? row.ARM).toBeTruthy();
      }
    }
    const sdtmDm = rows(find(result.datasets, "DM", "sdtm"));
    for (const row of sdtmDm) {
      expect(row.ARMCD ?? null).toBe(randArm.get(row.USUBJID) ?? null);
    }
  });

  it("balances each site and stratum cell within one open block", () => {
    const siteOf = new Map(dm.map((r) => [r.USUBJID, r.SITEID]));
    const cells = new Map<string, number[]>();
    for (const row of rand) {
      const key = `${siteOf.get(row.USUBJID)}|${row.STRAT1R}`;
      const cell = cells.get(key) ?? [0, 0];
      cell[row.ARMCD === seam.arms[0].armCode ? 0 : 1] += 1;
      cells.set(key, cell);
    }
    expect(cells.size).toBeGreaterThan(8);
    for (const [tavr, savr] of cells.values()) {
      expect(Math.abs(tavr - savr)).toBeLessThanOrEqual(2);
    }
  });

  it("keeps earlier subjects' arms when the run is extended", () => {
    const shorter = run({
      seed: 4015,
      nSubjects: 60,
      allocation: optIn(plan),
    }).manifest.allocation!;
    expect(evidence.outcomes.slice(0, shorter.outcomes.length)).toEqual(
      shorter.outcomes
    );
  });

  it("keeps the allocation seed separate from the simulation seed", () => {
    const reseeded = run({
      seed: 4015,
      nSubjects: 120,
      allocation: optIn(
        blockPlan({ seed: { value: "OtherSeed9", source: "custom" } })
      ),
    });
    // Same people: demographics don't depend on the allocation seed.
    const people = (datasets: readonly Dataset[]) =>
      rows(find(datasets, "DM", "collected")).map((r) => [
        r.USUBJID,
        r.SITEID,
        r.AGE,
        r.SEX,
        r.SCREENFL,
      ]);
    expect(people(reseeded.datasets)).toEqual(people(result.datasets));
    expect(
      rows(find(reseeded.datasets, "RAND", "collected")).map((r) => r.ARMCD)
    ).not.toEqual(rand.map((r) => r.ARMCD));
  });

  it("adds no conformance errors", () => {
    const legacy = run({ seed: 4015, nSubjects: 120 });
    const errors = (findings: typeof result.findings) =>
      findings.filter((f) => f.severity === "error").map((f) => f.ruleId);
    expect(errors(result.findings)).toEqual(errors(legacy.findings));
  });
});

describe("when the plan runs out of slots", () => {
  const plan = blockPlan({
    caps: {
      strategy: "manual",
      capScope: "study-wide",
      intersectionCaps: [
        { stratumKey: '[["p-risk","p-low"]]', cap: 6 },
        { stratumKey: '[["p-risk","p-high"]]', cap: 6 },
      ],
    },
  });
  const result = run({ seed: 4015, nSubjects: 60, allocation: optIn(plan) });
  const evidence = result.manifest.allocation!;

  it("records eligible subjects with no slot as not enrolled", () => {
    expect(evidence.assigned).toBe(12);
    expect(evidence.capExhausted).toBe(
      60 - evidence.screenFailures - evidence.assigned
    );
    expect(evidence.capExhausted).toBeGreaterThan(0);
    const dm = rows(find(result.datasets, "DM", "collected"));
    const ds = rows(find(result.datasets, "DS", "collected"));
    const randIds = new Set(
      rows(find(result.datasets, "RAND", "collected")).map((r) => r.USUBJID)
    );
    const exIds = new Set(
      rows(find(result.datasets, "EX", "collected")).map((r) => r.USUBJID)
    );
    const sdtmDm = rows(find(result.datasets, "DM", "sdtm"));
    for (const outcome of evidence.outcomes.filter(
      (o) => o.status === "cap-exhausted"
    )) {
      const person = dm.find((r) => r.USUBJID === outcome.usubjid)!;
      expect(person.SCREENFL).toBe("PASS");
      expect(person.RANDFL).toBe("N");
      expect(randIds.has(outcome.usubjid)).toBe(false);
      expect(exIds.has(outcome.usubjid)).toBe(false);
      expect(
        ds.find(
          (r) =>
            r.USUBJID === outcome.usubjid && r.DSSCAT === "DISPOSITION EVENT"
        )?.DSDECOD
      ).toBe("MET ELIGIBILITY CRITERIA BUT NOT ENROLLED");
      expect(sdtmDm.find((r) => r.USUBJID === outcome.usubjid)?.ARMNRS).toBe(
        "NOT ASSIGNED"
      );
    }
  });
});

describe("with a minimization plan and unequal ratios", () => {
  it("allocates every eligible subject about 2:1", () => {
    const result = run({
      seed: 4015,
      nSubjects: 150,
      allocation: optIn(minimizationPlan()),
    });
    const evidence = result.manifest.allocation!;
    expect(evidence.method).toBe("MINIMIZATION");
    expect(evidence.capExhausted).toBe(0);
    const rand = rows(find(result.datasets, "RAND", "collected"));
    const tavr = rand.filter((r) => r.ARMCD === seam.arms[0].armCode).length;
    const savr = rand.length - tavr;
    expect(tavr / savr).toBeGreaterThan(1.6);
    expect(tavr / savr).toBeLessThan(2.4);
  });
});

describe("refusing an incomplete opt-in", () => {
  const plan = blockPlan();
  const base = optIn(plan);
  it.each([
    [
      "a missing site",
      { siteMap: { ...base.siteMap, "108": undefined as unknown as string } },
      /site 108 is not mapped/,
    ],
    [
      "a site mapped to no plan site",
      { siteMap: { ...base.siteMap, "101": "p-nowhere" } },
      /site 101 is not mapped/,
    ],
    ["a missing stratum", { strataMap: {} }, /stratum STRAT1R is not mapped/],
    [
      "a missing level",
      {
        strataMap: {
          STRAT1R: { factorId: "p-risk", levels: { [LOW]: "p-low" } },
        },
      },
      /is not mapped to a plan level/,
    ],
    [
      "a missing arm",
      { armMap: { "p-tavr": seam.arms[0].id } },
      /plan arm p-savr is not mapped/,
    ],
    [
      "two plan arms on one study arm",
      { armMap: { "p-tavr": seam.arms[0].id, "p-savr": seam.arms[0].id } },
      /exactly one plan arm/,
    ],
  ])("refuses %s", (_, overrides, message) => {
    expect(() =>
      run({ seed: 1, nSubjects: 20, allocation: { ...base, ...overrides } })
    ).toThrow(message);
  });

  it("refuses a plan factor the study doesn't stratify by", () => {
    const extra = blockPlan({
      factors: [
        ...BASE.factors,
        {
          id: "p-sex",
          code: "SEX",
          label: "Sex",
          levels: [
            { id: "p-f", code: "F", label: "F" },
            { id: "p-m", code: "M", label: "M" },
          ],
        },
      ],
    });
    expect(() =>
      run({ seed: 1, nSubjects: 20, allocation: optIn(extra) })
    ).toThrow(/plan has a factor the study does not stratify by/);
  });

  it("refuses an invalid plan", () => {
    expect(() =>
      run({
        seed: 1,
        nSubjects: 20,
        allocation: optIn(blockPlan({ enrollmentTarget: 0 })),
      })
    ).toThrow(/plan is not valid/);
  });
});

describe("proposing an opt-in from a Studio plan", () => {
  // A Study Studio plan names arms by USDM id and uses its own site ids.
  const studio = blockPlan({
    arms: [
      { id: seam.arms[0].id, code: "T", label: "TAVR", allocationRatio: 1 },
      { id: seam.arms[1].id, code: "S", label: "SAVR", allocationRatio: 1 },
    ],
    factors: [
      {
        id: "p-risk",
        code: "STRAT1R",
        label: "Risk",
        levels: [
          { id: "p-low", code: "L", label: LOW.toUpperCase() },
          { id: "p-high", code: "H", label: HIGH.toLowerCase() },
        ],
      },
    ],
  });

  it("matches arms, strata and sites coded as SITEIDs", () => {
    const proposal = proposeAllocationOptIn(device, studio);
    expect(proposal.problems).toEqual([]);
    expect(proposal.optIn?.armMap).toEqual({
      [seam.arms[0].id]: seam.arms[0].id,
      [seam.arms[1].id]: seam.arms[1].id,
    });
    expect(proposal.optIn?.strataMap.STRAT1R).toEqual({
      factorId: "p-risk",
      levels: { [LOW]: "p-low", [HIGH]: "p-high" },
    });
    expect(proposal.optIn?.siteMap["101"]).toBe("p-101");
    const result = run({
      seed: 4015,
      nSubjects: 40,
      allocation: proposal.optIn!,
    });
    expect(result.manifest.allocation?.assigned).toBeGreaterThan(0);
  });

  it("lists unmatched sites until the caller chooses them", () => {
    const twoSites = blockPlan({
      ...studio,
      sites: [
        { id: "north", code: "N", label: "North", recruitmentWeight: 1 },
        { id: "south", code: "S", label: "South", recruitmentWeight: 1 },
      ],
    });
    const open = proposeAllocationOptIn(device, twoSites);
    expect(open.optIn).toBeNull();
    expect(open.problems).toHaveLength(seam.siteIds.length);
    expect(open.problems[0]).toBe("Choose a plan site for synthetic site 101.");
    const chosen = Object.fromEntries(
      seam.siteIds.map((id, index) => [id, index % 2 ? "south" : "north"])
    );
    const done = proposeAllocationOptIn(device, twoSites, chosen);
    expect(done.problems).toEqual([]);
    expect(done.optIn?.siteMap).toEqual(chosen);
  });

  it("ignores a choice that names no plan site", () => {
    const proposal = proposeAllocationOptIn(device, studio, { "101": "nope" });
    expect(proposal.siteMap["101"]).toBe("p-101");
  });

  it("names arms, factors and levels it can't match, and builds nothing", () => {
    const proposal = proposeAllocationOptIn(device, blockPlan());
    expect(proposal.optIn).toBeNull();
    expect(proposal.problems).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^The plan has no factor named/),
        'Plan arm "TAVR" is not an arm of this study.',
        `Study arm "${seam.arms[0].name}" has no plan arm.`,
      ])
    );
  });

  it("refuses a level the plan doesn't have", () => {
    const missingLevel = blockPlan({
      ...studio,
      factors: [
        { ...studio.factors[0], levels: [studio.factors[0].levels[0]] },
      ],
      caps: {
        strategy: "manual",
        capScope: "study-wide",
        intersectionCaps: [{ stratumKey: '[["p-risk","p-low"]]', cap: 400 }],
      },
    });
    const proposal = proposeAllocationOptIn(device, missingLevel);
    expect(proposal.optIn).toBeNull();
    expect(proposal.problems).toContain(
      `Plan factor "Risk" has no level named "${HIGH}".`
    );
  });
});
