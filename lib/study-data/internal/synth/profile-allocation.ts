/**
 * Opt-in allocation of eligible synthetic subjects with a Clinical Study
 * Studio randomization plan (epic #3997, ticket #4015).
 *
 * The pipeline still decides who screens, where they enroll and which
 * stratum they are in, with its own keyed draws. This module only maps that
 * actual profile onto the plan and asks the plan's allocation session for an
 * arm, one subject at a time in randomization order. Screen failures never
 * reach it, so they consume no slot. The mapping must be complete before a
 * run starts, so a profile can never be unmapped part way through; a subject
 * the plan has no slot for is recorded as not enrolled, never given an
 * equal-share draw.
 */

import {
  computePlanDigest,
  createBlockAllocationSession,
  createMinimizationSession,
  type ProfileAssignmentOutcome,
} from "@/lib/randomization";
import type {
  StudyDataAllocationEvidence,
  StudyDataAllocationOptIn,
  StudyDataAllocationOutcome,
  StudyDataAllocationProposal,
  StudyDataAllocationSeam,
  StudyDefinition,
} from "../../types";

/**
 * The synthetic sites every study enrolls at, numbered from 101 and
 * alternating between the United States and Canada. The collection
 * generator and the allocation seam share this list.
 */
export const SYNTHETIC_SITES: readonly {
  readonly siteId: string;
  readonly country: string;
}[] = Object.freeze(
  Array.from({ length: 8 }, (_, index) =>
    Object.freeze({
      siteId: String(101 + index),
      country: index % 2 === 0 ? "USA" : "CAN",
    })
  )
);

/**
 * What a caller needs to map a plan onto a study: its synthetic site ids,
 * stratification factors and arms.
 */
export function describeAllocationSeam(
  definition: StudyDefinition
): StudyDataAllocationSeam {
  return {
    siteIds: SYNTHETIC_SITES.map((site) => site.siteId),
    strata: definition.design.randomisation?.strata ?? [],
    arms: definition.design.arms.map((arm) => ({
      id: arm.id,
      armCode: arm.armCode,
      name: arm.name,
    })),
  };
}

/** One subject's answer from the allocator. */
export type SubjectAllocation =
  | { readonly status: "assigned"; readonly armIndex: number }
  | { readonly status: "cap-exhausted" };

/** A per-run allocator, opened once before the first subject. */
export interface ProfileAllocator {
  /** Allocates one eligible subject. Screen failures must not be passed. */
  assign(
    usubjid: string,
    siteId: string,
    stratum: readonly string[]
  ): SubjectAllocation;
  /** Counts one screen failure for the evidence; it consumes no slot. */
  screenFailure(): void;
  /** The evidence of everything allocated so far. */
  evidence(): StudyDataAllocationEvidence;
}

function refuse(message: string): never {
  throw new RangeError(`Allocation opt-in: ${message}`);
}

/**
 * Checks the opt-in against the study and opens the plan's session. Throws
 * a RangeError, before any subject is generated, when the plan is invalid
 * or a site, factor, level or arm is not mapped in full.
 */
export function openProfileAllocator(
  definition: StudyDefinition,
  optIn: StudyDataAllocationOptIn,
  simulationSeed: number
): ProfileAllocator {
  if (optIn.kind !== "profile-allocation" || optIn.version !== 1) {
    refuse("unsupported kind or version.");
  }
  const { plan } = optIn;
  const seam = describeAllocationSeam(definition);

  const planSites = new Set(plan.sites.map((site) => site.id));
  for (const siteId of seam.siteIds) {
    const mapped = optIn.siteMap[siteId];
    if (mapped === undefined || !planSites.has(mapped)) {
      refuse(`site ${siteId} is not mapped to a plan site.`);
    }
  }

  const planFactors = new Map(
    plan.factors.map((factor) => [
      factor.id,
      new Set(factor.levels.map((level) => level.id)),
    ])
  );
  const usedFactors = new Set<string>();
  for (const stratum of seam.strata) {
    const mapping = optIn.strataMap[stratum.adslVariable];
    const levels = mapping ? planFactors.get(mapping.factorId) : undefined;
    if (!mapping || !levels) {
      refuse(`stratum ${stratum.adslVariable} is not mapped to a plan factor.`);
    }
    if (usedFactors.has(mapping.factorId)) {
      refuse(`plan factor ${mapping.factorId} is mapped twice.`);
    }
    usedFactors.add(mapping.factorId);
    for (const level of stratum.levels) {
      const levelId = mapping.levels[level];
      if (levelId === undefined || !levels.has(levelId)) {
        refuse(
          `level "${level}" of ${stratum.adslVariable} is not mapped to a plan level.`
        );
      }
    }
  }
  if (usedFactors.size !== planFactors.size) {
    refuse("the plan has a factor the study does not stratify by.");
  }

  const studyArmIndex = new Map(seam.arms.map((arm, index) => [arm.id, index]));
  const armIndexByPlanArm = new Map<string, number>();
  for (const arm of plan.arms) {
    const index = studyArmIndex.get(optIn.armMap[arm.id] ?? "");
    if (index === undefined) {
      refuse(`plan arm ${arm.id} is not mapped to a study arm.`);
    }
    armIndexByPlanArm.set(arm.id, index);
  }
  if (new Set(armIndexByPlanArm.values()).size !== seam.arms.length) {
    refuse("every study arm needs exactly one plan arm.");
  }

  const opened =
    plan.method === "BLOCK"
      ? createBlockAllocationSession(plan)
      : plan.method === "MINIMIZATION"
        ? createMinimizationSession(plan)
        : refuse("unsupported method.");
  if (!opened.ok) {
    refuse(`the plan is not valid (${opened.findings[0]?.code ?? "unknown"}).`);
  }
  const session = opened.session;
  const outcomes: StudyDataAllocationOutcome[] = [];
  let screenFailures = 0;
  const planDigest = computePlanDigest(plan);

  function profileLevels(stratum: readonly string[]): Record<string, string> {
    const levels: Record<string, string> = {};
    seam.strata.forEach((factor, index) => {
      const mapping = optIn.strataMap[factor.adslVariable];
      levels[mapping.factorId] = mapping.levels[stratum[index]];
    });
    return levels;
  }

  return {
    assign(usubjid, siteId, stratum) {
      const outcome: ProfileAssignmentOutcome = session.assign({
        subjectId: usubjid,
        siteId: optIn.siteMap[siteId],
        stratumLevels: profileLevels(stratum),
      });
      if (outcome.status === "assigned") {
        const armIndex = armIndexByPlanArm.get(outcome.armId);
        if (armIndex === undefined) refuse("the plan assigned an unknown arm.");
        outcomes.push({
          usubjid,
          siteId,
          status: "assigned",
          allocationId: outcome.allocationId,
          slotIndex: outcome.slotIndex,
          armCode: seam.arms[armIndex].armCode,
          stratumKey: outcome.stratumKey,
        });
        return { status: "assigned", armIndex };
      }
      if (outcome.status === "cap-exhausted") {
        outcomes.push({
          usubjid,
          siteId,
          status: "cap-exhausted",
          stratumKey: outcome.stratumKey,
        });
        return { status: "cap-exhausted" };
      }
      // The mapping was checked in full, so this is a plan/engine mismatch.
      return refuse(`subject ${usubjid} came back ${outcome.status}.`);
    },
    screenFailure() {
      screenFailures += 1;
    },
    evidence() {
      return {
        kind: "profile-allocation",
        version: 1,
        planId: plan.id,
        method: plan.method,
        algorithmId: plan.algorithmId,
        planDigest,
        allocationSeed: plan.seed.value,
        simulationSeed,
        provenance: plan.provenance,
        assigned: outcomes.filter((o) => o.status === "assigned").length,
        capExhausted: outcomes.filter((o) => o.status === "cap-exhausted")
          .length,
        screenFailures,
        outcomes: [...outcomes],
      };
    },
  };
}

function sameText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Builds the opt-in for a plan by matching it to the study, so a caller
 * only has to choose what can't be matched (#4015). Arms match by USDM id,
 * which is how Clinical Study Studio plans name them. A stratum matches the
 * plan factor whose label or code is the factor's name or ADSL variable,
 * and each level matches by label or code, ignoring case. A synthetic site
 * takes the plan site the caller chose in `chosenSites`, or else the plan
 * site whose code is the SITEID. Nothing is guessed beyond that: whatever
 * stays unmatched is listed in `problems`, and `optIn` is null until the
 * list is empty.
 */
export function proposeAllocationOptIn(
  definition: StudyDefinition,
  plan: StudyDataAllocationOptIn["plan"],
  chosenSites: Readonly<Record<string, string>> = {}
): StudyDataAllocationProposal {
  const seam = describeAllocationSeam(definition);
  const problems: string[] = [];

  const planSiteIds = new Set(plan.sites.map((site) => site.id));
  const siteMap: Record<string, string> = {};
  for (const siteId of seam.siteIds) {
    const chosen = chosenSites[siteId];
    const byCode = plan.sites.find((site) => site.code === siteId)?.id;
    const mapped =
      chosen !== undefined && planSiteIds.has(chosen) ? chosen : byCode;
    if (mapped === undefined) {
      problems.push(`Choose a plan site for synthetic site ${siteId}.`);
    } else {
      siteMap[siteId] = mapped;
    }
  }

  const strataMap: Record<
    string,
    StudyDataAllocationOptIn["strataMap"][string]
  > = {};
  for (const stratum of seam.strata) {
    const factor = plan.factors.find((candidate) =>
      [candidate.label, candidate.code].some(
        (text) =>
          sameText(text, stratum.factor) || sameText(text, stratum.adslVariable)
      )
    );
    if (!factor) {
      problems.push(
        `The plan has no factor named "${stratum.factor}" (${stratum.adslVariable}).`
      );
      continue;
    }
    const levels: Record<string, string> = {};
    for (const level of stratum.levels) {
      const match = factor.levels.find(
        (candidate) =>
          sameText(candidate.label, level) || sameText(candidate.code, level)
      );
      if (match) levels[level] = match.id;
      else
        problems.push(
          `Plan factor "${factor.label}" has no level named "${level}".`
        );
    }
    strataMap[stratum.adslVariable] = { factorId: factor.id, levels };
  }
  const studyFactorCount = seam.strata.length;
  if (plan.factors.length > studyFactorCount) {
    problems.push(
      `The plan stratifies by ${plan.factors.length} factors and the study by ${studyFactorCount}.`
    );
  }

  const studyArmIds = new Set(seam.arms.map((arm) => arm.id));
  const armMap: Record<string, string> = {};
  for (const arm of plan.arms) {
    if (studyArmIds.has(arm.id)) armMap[arm.id] = arm.id;
    else problems.push(`Plan arm "${arm.label}" is not an arm of this study.`);
  }
  for (const arm of seam.arms) {
    if (!plan.arms.some((planArm) => planArm.id === arm.id)) {
      problems.push(`Study arm "${arm.name}" has no plan arm.`);
    }
  }

  const optIn: StudyDataAllocationOptIn = {
    kind: "profile-allocation",
    version: 1,
    plan,
    siteMap,
    strataMap,
    armMap,
  };
  if (problems.length === 0) {
    try {
      openProfileAllocator(definition, optIn, 0);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  return {
    optIn: problems.length === 0 ? optIn : null,
    siteMap,
    problems,
  };
}
