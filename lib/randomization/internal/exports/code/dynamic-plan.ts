/**
 * The canonical intermediate form a dynamic script is rendered from
 * (ticket #4013, RND-CODE-003, RND-CODE-009). Everything the engine
 * resolves before drawing (reduced ratios, the cap matrix, intersections in
 * Cartesian order, stratum labels, the parsed ID mask) is resolved here
 * once, so a script only has to repeat the drawing itself: MT19937, the
 * seed derivation, block-size choice, the shuffle, the traversal and the
 * subject ID stream.
 *
 * A plan is built only when the engine, run again on the artifact's own
 * request, gives exactly the artifact's rows. An edited or foreign artifact
 * therefore never gets a script that would disagree with it.
 */

import {
  SUBJECT_ID_TOKEN_BOUNDS,
  type BlockRandomizationRequest,
  type RandomizationArtifact,
  type SubjectIdMaskSegment,
} from "../../../types";
import { generateBlockSchedule } from "../../engines/block";
import { enumerateStratumIntersections } from "../../engines/caps";
import { createRandomizationStreams } from "../../engines/seed";
import { formatStratumHumanCode } from "../../identity/stratum-identity";
import { parseSubjectIdMask } from "../../identity/subject-id";
import { checkDynamicPlanSupport } from "./capabilities";
import {
  buildCodeTable,
  buildTestDataCsv,
  isRepresentableCodeText,
} from "./table";

/** Number of leading uint32 values of each stream a script checks. */
export const DYNAMIC_PRNG_VECTOR_LENGTH = 100;

/** Everything a dynamic block script embeds. */
export interface DynamicBlockPlan {
  readonly seed: string;
  /** Arm codes in arm order, which is also block-building order. */
  readonly armCodes: readonly string[];
  readonly reducedRatios: readonly number[];
  /** The default random-pool sizes, in declared order. */
  readonly blockSizes: readonly number[];
  readonly allowPartialFinalBlock: boolean;
  readonly perSiteCaps: boolean;
  /** Resolved caps; `siteId` is empty for study-wide caps. */
  readonly caps: readonly {
    readonly siteId: string;
    readonly stratumKey: string;
    readonly cap: number;
  }[];
  readonly sites: readonly { readonly id: string; readonly code: string }[];
  /** Intersections in Cartesian order, with level IDs in factor order. */
  readonly intersections: readonly {
    readonly stratumKey: string;
    readonly stratumLabel: string;
    readonly levelIds: readonly string[];
  }[];
  readonly maskSegments: readonly SubjectIdMaskSegment[];
  readonly hasRandomToken: boolean;
  readonly maxCollisionRetries: number;
  /** First values of the allocation and identifier streams (RND-CODE-009). */
  readonly allocationVector: readonly number[];
  readonly identifierVector: readonly number[];
  /** The CSV the script must write, byte for byte. */
  readonly expectedCsv: string;
  readonly rowCount: number;
}

/** A dynamic plan, or why the artifact can't have one. */
export type DynamicBlockPlanResult =
  | { readonly ok: true; readonly plan: DynamicBlockPlan }
  | {
      readonly ok: false;
      readonly code:
        | "DYNAMIC_PLAN_UNSUPPORTED"
        | "ARTIFACT_NOT_REPRODUCIBLE"
        | "UNREPRESENTABLE_TEXT";
    };

function vector(next: () => number): number[] {
  return Array.from({ length: DYNAMIC_PRNG_VECTOR_LENGTH }, next);
}

/**
 * Builds the dynamic plan for an artifact, after the plan-shape check and
 * an exact regeneration check.
 */
export function buildDynamicBlockPlan(
  artifact: RandomizationArtifact
): DynamicBlockPlanResult {
  const request = artifact.request;
  if (request.method !== "BLOCK" || checkDynamicPlanSupport(request).length) {
    return { ok: false, code: "DYNAMIC_PLAN_UNSUPPORTED" };
  }
  const block: BlockRandomizationRequest = request;
  const generated = generateBlockSchedule(block);
  if (!generated.ok || generated.capacities.strategy === "marginal") {
    return { ok: false, code: "ARTIFACT_NOT_REPRODUCIBLE" };
  }
  const expectedCsv = buildTestDataCsv(buildCodeTable(artifact));
  const regenerated = buildTestDataCsv(
    buildCodeTable({ ...artifact, rows: generated.rows })
  );
  if (regenerated !== expectedCsv) {
    return { ok: false, code: "ARTIFACT_NOT_REPRODUCIBLE" };
  }
  const mask = parseSubjectIdMask(block.subjectIdMask.pattern);
  if (!mask.ok) return { ok: false, code: "DYNAMIC_PLAN_UNSUPPORTED" };

  const streams = createRandomizationStreams(block.seed.value);
  const plan: DynamicBlockPlan = {
    seed: block.seed.value,
    armCodes: block.arms.map((arm) => arm.code),
    reducedRatios: generated.reducedRatios,
    blockSizes: block.blockSettings.defaultRule.sizes,
    allowPartialFinalBlock: block.blockSettings.allowPartialFinalBlock,
    perSiteCaps: generated.capacities.capScope === "per-site",
    caps: generated.capacities.caps.map((cap) => ({
      siteId: cap.siteId ?? "",
      stratumKey: cap.stratumKey,
      cap: cap.cap,
    })),
    sites: block.sites.map((site) => ({ id: site.id, code: site.code })),
    intersections: enumerateStratumIntersections(block.factors).map(
      (intersection) => ({
        stratumKey: intersection.stratumKey,
        stratumLabel: formatStratumHumanCode(intersection.labels),
        levelIds: block.factors.map(
          (factor) => intersection.levels[factor.id] ?? ""
        ),
      })
    ),
    maskSegments: mask.mask.segments,
    hasRandomToken: mask.mask.hasRandomToken,
    maxCollisionRetries: SUBJECT_ID_TOKEN_BOUNDS.maxCollisionRetries,
    allocationVector: vector(streams.allocation.nextUint32),
    identifierVector: vector(streams.identifier.nextUint32),
    expectedCsv,
    rowCount: artifact.rows.length,
  };
  const text = [
    plan.seed,
    ...plan.armCodes,
    ...plan.caps.flatMap((cap) => [cap.siteId, cap.stratumKey]),
    ...plan.sites.flatMap((site) => [site.id, site.code]),
    ...plan.intersections.flatMap((i) => [
      i.stratumKey,
      i.stratumLabel,
      ...i.levelIds,
    ]),
    ...plan.maskSegments.flatMap((s) =>
      s.kind === "literal" ? [s.value] : []
    ),
  ];
  if (!text.every(isRepresentableCodeText)) {
    return { ok: false, code: "UNREPRESENTABLE_TEXT" };
  }
  return { ok: true, plan };
}
