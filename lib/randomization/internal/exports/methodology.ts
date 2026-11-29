/**
 * Methodology specification and narrative for randomization exports
 * (ticket #4010, RND-EXPOR-007). The text is generated from the request,
 * so it describes the mechanics the engine actually ran: cap strategy and
 * scope, block-size rules and their precedence, soft usage limits, partial
 * final blocks, minimization scoring, and the seed procedure. Every export
 * format uses this one function, so their wording can't drift apart.
 */

import type { RandomizationRequest } from "../../types";

/** Version of the methodology wording. */
export const RANDOMIZATION_METHODOLOGY_VERSION = 1 as const;

/** Structured facts the narrative is written from. */
export interface RandomizationMethodologySpecification {
  readonly methodologyVersion: typeof RANDOMIZATION_METHODOLOGY_VERSION;
  readonly method: RandomizationRequest["method"];
  readonly algorithmId: RandomizationRequest["algorithmId"];
  readonly capStrategy: RandomizationRequest["caps"]["strategy"];
  readonly capScope: RandomizationRequest["caps"]["capScope"];
  readonly stratificationFactors: readonly string[];
  readonly seedProcedure: string;
  readonly subjectIdPattern: string;
}

/** The methodology every export carries. */
export interface RandomizationMethodology {
  readonly specification: RandomizationMethodologySpecification;
  readonly narrative: readonly string[];
  readonly limitations: readonly string[];
  /** Capabilities this export does not provide, with the reason. */
  readonly unsupportedCapabilities: readonly {
    readonly capability: string;
    readonly reason: string;
  }[];
}

/** Options for `describeRandomizationMethodology`. */
export interface MethodologyOptions {
  /**
   * True for a full-disclosure export. A masked export describes the method
   * without block sizes or anything else that helps predict assignments.
   */
  readonly includeReconstructionInputs: boolean;
}

const SEED_PROCEDURE =
  'The seed is 1 to 128 ASCII letters or digits. A 32-character hex seed is used as it is; any other seed is hashed with SHA-256 and the first 32 hex characters are kept. FNV-1a reduces that to a 31-bit number that seeds an MT19937 allocation stream. Subject IDs use a separate stream seeded the same way from the seed followed by "-id".';

function scopeText(scope: RandomizationRequest["caps"]["capScope"]): string {
  return scope === "per-site"
    ? "Caps apply separately at each site."
    : "Caps apply across the whole study, all sites together.";
}

function capsParagraph(request: RandomizationRequest): string {
  const caps = request.caps;
  if (caps.strategy === "manual") {
    return `Enrollment is capped per stratum intersection from a manual matrix of ${caps.intersectionCaps.length} entries. ${scopeText(caps.capScope)} The schedule stops at the enrollment target of ${request.enrollmentTarget} or when the caps run out, whichever comes first.`;
  }
  if (caps.strategy === "proportional") {
    return `Enrollment caps per stratum intersection are computed from a total of ${caps.totalEnrollment} and the expected percentage of each factor level. The joint share of an intersection is the product of its levels' shares, which assumes the factors are independent, and whole seats are handed out by largest remainder. ${scopeText(caps.capScope)} The schedule stops at the enrollment target of ${request.enrollmentTarget} or when the caps run out.`;
  }
  const policy =
    request.method === "BLOCK"
      ? caps.sitePolicy === "site-major-v1"
        ? " Sites are filled one at a time, in declared order (site-major-v1). On each turn the site draws one intersection at random from those that still fit every capped level. Recruitment weights are not applied."
        : " Sites take one subject per turn, in declared order (round-robin-v1). On each turn the site draws one intersection at random from those that still fit every capped level. Recruitment weights are not applied."
      : "";
  return `Enrollment is capped per factor level (marginal caps), whatever the subject's other levels, with ${caps.levelCaps.length} level caps${caps.totalEnrollment !== undefined ? ` and a hard total of ${caps.totalEnrollment}` : ""}. ${scopeText(caps.capScope)}${policy} The schedule stops at the enrollment target of ${request.enrollmentTarget} or when a cap would be exceeded.`;
}

function blockParagraphs(
  request: Extract<RandomizationRequest, { method: "BLOCK" }>,
  options: MethodologyOptions
): string[] {
  const settings = request.blockSettings;
  const sizes = options.includeReconstructionInputs
    ? ` from the sizes ${settings.defaultRule.sizes.join(", ")}`
    : "";
  const selection =
    settings.defaultRule.mode === "fixed-sequence"
      ? `Block sizes follow a fixed sequence${sizes}.`
      : `Each block's size is drawn at random${sizes}.`;
  const tracking =
    settings.trackingScope === "global"
      ? "across the whole study"
      : settings.trackingScope === "per-site"
        ? "separately at each site"
        : "separately in each site and stratum intersection";
  const overrides =
    (settings.siteOverrides?.length ?? 0) +
      (settings.intersectionOverrides?.length ?? 0) >
    0
      ? ` The plan has ${settings.siteOverrides?.length ?? 0} site and ${settings.intersectionOverrides?.length ?? 0} intersection rule overrides. A rule for the subject's intersection at their site wins, then one for the intersection at any site, then one for the site, then the default rule.`
      : " Every block uses the default rule; the plan has no site or intersection overrides.";
  const soft = [
    settings.defaultRule,
    ...(settings.siteOverrides ?? []).map((o) => o.rule),
    ...(settings.intersectionOverrides ?? []).map((o) => o.rule),
  ].some((rule) => (rule.softUsageLimits?.length ?? 0) > 0)
    ? " Some block sizes have soft usage limits. They are soft: once every size in a pool reaches its limit, selection goes back to the full pool, so a limit can be passed."
    : "";
  return [
    `Permuted-block randomization. Each block holds every arm in the reduced allocation ratio, and a Fisher-Yates shuffle on the allocation stream orders it. ${selection} Block counters and sequences are tracked ${tracking}.${overrides}${soft}`,
    settings.allowPartialFinalBlock
      ? "When a cap or the target ends a block early, that block is shuffled in full and then cut short, so the ratio within it can differ from the planned ratio."
      : "Partial final blocks are not allowed: if a cap or the target would cut a block short, the run is refused instead.",
  ];
}

function minimizationParagraphs(
  request: Extract<RandomizationRequest, { method: "MINIMIZATION" }>
): string[] {
  const settings = request.minimizationSettings;
  return [
    `Ratio-normalized minimization. For each subject, every arm is scored at the subject's own site: for each of the subject's factor levels, the arm counts with the subject added to the candidate arm are scaled by the least common multiple of the reduced ratios divided by each arm's ratio, and the range (largest minus smallest) is added up. The arms with the lowest score are preferred. A biased coin with probability ${settings.biasedCoinProbability} picks the preferred group, and an arm inside the chosen group is drawn by ratio. When every arm ties, one arm is drawn by ratio. There is no global running-balance term and no blocks.`,
    `The planned schedule is a virtual cohort of up to ${settings.virtualCohortSize} subjects. Their sites and levels are sampled from a separate stream seeded from the seed followed by "-cohort", so the same profiles replayed one at a time get the same arms.`,
  ];
}

/** The methodology for one request. Pure; the request is not changed. */
export function describeRandomizationMethodology(
  request: RandomizationRequest,
  options: MethodologyOptions
): RandomizationMethodology {
  const factors = request.factors.map((factor) => factor.label);
  const stratification =
    factors.length === 0
      ? "The design is not stratified."
      : `Randomization is stratified by ${factors.join(", ")}, within ${request.sites.length} site${request.sites.length === 1 ? "" : "s"}.`;
  const arms = `${request.arms.length} arms with allocation ratio ${request.arms.map((arm) => arm.allocationRatio).join(":")}, reduced by their greatest common divisor before use.`;
  const methodParagraphs =
    request.method === "BLOCK"
      ? blockParagraphs(request, options)
      : minimizationParagraphs(request);
  const narrative = [
    `${stratification} ${arms}`,
    ...methodParagraphs,
    capsParagraph(request),
    options.includeReconstructionInputs
      ? `${SEED_PROCEDURE} The seed was ${request.seed.source === "custom" ? "entered by hand" : "generated by the work area"}. With the seed and the full plan, the schedule can be rebuilt exactly.`
      : `The schedule is reproducible from its seed and full plan, which this masked export leaves out. The seed was ${request.seed.source === "custom" ? "entered by hand" : "generated by the work area"}.`,
  ];
  const limitations = [
    "This is a synthetic, anonymous demonstration. It is not a clinical randomization service and makes no claim of clinical validation, regulatory compliance or statistical guarantee.",
    "Balance is descriptive. No hypothesis test of balance is run, and Monte Carlo QA, when run, is reported separately.",
    "The digests show the file has not changed since it was generated. A short hand-entered seed can be guessed by trying seeds against the content digest, so treat a masked export of such a plan as masked for display only.",
  ];
  if (!options.includeReconstructionInputs) {
    limitations.push(
      "Masked presentation: treatment, block numbers, block sizes and the seed are left out, so this file can't be used to verify or rebuild assignments."
    );
  }
  return {
    specification: {
      methodologyVersion: RANDOMIZATION_METHODOLOGY_VERSION,
      method: request.method,
      algorithmId: request.algorithmId,
      capStrategy: request.caps.strategy,
      capScope: request.caps.capScope,
      stratificationFactors: factors,
      seedProcedure: options.includeReconstructionInputs
        ? SEED_PROCEDURE
        : "Not included in a masked export.",
      subjectIdPattern: request.subjectIdMask.pattern,
    },
    narrative,
    limitations,
    unsupportedCapabilities: [
      {
        capability: "Live enrollment",
        reason:
          "The work area generates a planned schedule locally; it does not allocate real participants.",
      },
      {
        capability: "Access control",
        reason:
          "Display persona and organization are preferences, not authorization. Anyone holding a full-disclosure file can read every assignment.",
      },
    ],
  };
}
