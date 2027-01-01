/**
 * Copy, risk models, safeguard crosswalks and deterministic walkthrough state
 * machines for `/clinical/ai-governance`.
 *
 * Every evaluator in this module is pure TypeScript with zero network calls,
 * zero model invocations and zero database queries (ADR 0036, ADR 0066).
 * Standard versions come from `CLINICAL_STANDARDS_PROFILE` and vendor scores
 * delegate to `scoreVendors` and `sensitivity` in `@/lib/clinical-platform`.
 */

import {
  CLINICAL_STANDARDS_PROFILE,
  controlledTerminologyCitation,
  standardCitation,
} from "@/lib/clinical-standards";
import { scoreVendors, sensitivity } from "@/lib/clinical-platform/strategy";
import type {
  StrategyCriterion,
  StrategyScenario,
  StrategyScore,
  StrategyVendor,
} from "@/lib/clinical-platform/types";

/** External guidance or industry document referenced on `/clinical/ai-governance`. */
export interface AiGovernanceReference {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly summary: string;
  readonly href: string;
}

/** Canonical section metadata on `/clinical/ai-governance`. */
export interface AiGovernanceSection {
  readonly id: string;
  readonly heading: string;
  readonly summary: string;
}

/** Static shell copy for `/clinical/ai-governance`. */
export interface AiGovernancePageCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly intro: string;
  readonly banner: string;
  readonly referencesHeading: string;
  readonly referencesIntro: string;
  readonly references: readonly AiGovernanceReference[];
  readonly sections: readonly AiGovernanceSection[];
}

export const AI_GOVERNANCE_PAGE_COPY: AiGovernancePageCopy = {
  eyebrow: "Clinical AI governance",
  title: "AI governance in clinical data work",
  intro:
    "How AI-assisted steps in clinical data workflows can fail, which external documents govern them, and what deterministic checks and human review gates run against synthetic study data on this site.",
  banner:
    "Demonstration only, not regulatory, legal or compliance advice, and not a validated system. All study data, study identifiers (DEMO-301) and vendor examples on this page are synthetic.",
  referencesHeading: "Guidance and industry references",
  referencesIntro:
    "Status of the primary external documents this page tracks, stated as draft guidance, consultation drafts or industry guides.",
  references: [
    {
      id: "fda-ai-guidance",
      title: "FDA AI guidance",
      status: "Draft guidance (January 2025, docket FDA-2024-D-4689)",
      summary:
        "FDA draft guidance on using artificial intelligence to support regulatory decision-making for drug and biological products, organised around a seven-step Context-of-Use credibility framework.",
      href: "https://www.fda.gov/regulatory-information/search-fda-guidance-documents/considerations-use-artificial-intelligence-support-regulatory-decision-making-drug-and-biological",
    },
    {
      id: "ema-reflection-paper",
      title: "EMA reflection paper on AI",
      status: "Reflection paper (September 2024)",
      summary:
        "European Medicines Agency reflection paper on using artificial intelligence across the medicinal product lifecycle, which asks for oversight and evidence in proportion to the risk an AI-assisted step carries.",
      href: "https://www.ema.europa.eu/en/use-artificial-intelligence-ai-medicinal-product-lifecycle-scientific-guideline",
    },
    {
      id: "eu-gmp-annex-22",
      title: "EU GMP Annex 22",
      status: "2025 consultation draft",
      summary:
        "European Union Good Manufacturing Practice consultation draft covering intended-use bounds, test data separation, explainability, performance monitoring and human review for AI in computerised systems.",
      href: "https://health.ec.europa.eu/consultations/stakeholders-consultation-eudralex-volume-4-good-manufacturing-practice-guidelines-chapter-4-annex_en",
    },
    {
      id: "ispe-gamp-ai",
      title: "ISPE GAMP AI guide",
      status: "Industry guide (July 2025)",
      summary:
        "Industry good practice guide applying risk-based computerised system lifecycle controls, supplier evaluation and versioned configuration management to AI-enabled tools.",
      href: "https://ispe.org/publications/guidance-documents/gamp-guide-artificial-intelligence",
    },
  ],
  sections: [
    {
      id: "failure-modes",
      heading: "Section 1: Failure modes and mitigations",
      summary:
        "Filterable catalogue of ways an unreviewed model output can fail in clinical form design and dataset mapping on DEMO-301, paired with live deterministic checks and remediations.",
    },
    {
      id: "standards-and-guidance",
      heading: "Section 2: Standards and guidance",
      summary:
        "Seven-step Context-of-Use risk evaluator modelled on the FDA AI draft guidance beside a filterable safeguard crosswalk for EU GMP Annex 22, ISPE GAMP AI and Part 11-style audit controls.",
    },
    {
      id: "live-validation-evidence",
      heading: "Section 3: Live validation evidence",
      summary:
        "Pinned CDISC standard versions, recorded CDISC CORE outcomes, local rule counts and SHA-256 package digests across the clean DEMO-301 baseline and injected defect runs.",
    },
    {
      id: "interactive-walkthroughs",
      heading: "Section 4: Interactive walkthroughs",
      summary:
        "Human-reviewed proposal simulator enforcing provenance and diff-preview review gates alongside an interactive scorecard and sensitivity check over fictional AI vendors.",
    },
  ],
};

// ---------------------------------------------------------------------------
// Context-of-use template (FDA AI draft guidance, seven steps)
// ---------------------------------------------------------------------------

/** One step of the fill-in context-of-use template. */
export interface CouTemplateStep {
  /** 1-based position in the draft guidance's order. */
  readonly step: number;
  readonly title: string;
  /** What the reviewer settles at this step, in one sentence. */
  readonly purpose: string;
  /** Fields a reviewer fills in before the step counts as done. */
  readonly reviewerFields: readonly string[];
}

/** The context-of-use template rendered on `/clinical/ai-governance`. */
export interface CouTemplate {
  readonly heading: string;
  readonly intro: string;
  /** Guidance status with the date it was last checked. */
  readonly status: string;
  readonly steps: readonly CouTemplateStep[];
  /** How the template applies once the step is in use and changes. */
  readonly lifecycle: string;
}

/** Date the FDA guidance status in {@link COU_TEMPLATE} was last checked. */
export const COU_GUIDANCE_STATUS_CHECKED_ON = "2026-12-07";

/**
 * Fill-in template for one AI-assisted step, in the order of the seven-step
 * credibility framework in the January 2025 FDA draft guidance (docket
 * FDA-2024-D-4689). Each step lists the fields a reviewer fills in.
 */
export const COU_TEMPLATE: CouTemplate = {
  heading: "Context-of-use template",
  intro:
    "Fill this in once for each AI-assisted step before anyone relies on its output. The steps follow the order of the FDA draft guidance, and each step lists what a reviewer writes down. Examples elsewhere on this page use the synthetic DEMO-301 study.",
  status: `Draft guidance, January 2025, docket FDA-2024-D-4689. Status checked on ${COU_GUIDANCE_STATUS_CHECKED_ON}.`,
  steps: [
    {
      step: 1,
      title: "Define the question of interest",
      purpose: "Say what decision or task the output feeds.",
      reviewerFields: [
        "The decision or task the output informs",
        "Who acts on the output, by function",
        "What happens today without the AI-assisted step",
      ],
    },
    {
      step: 2,
      title: "Define the context of use",
      purpose: "Bound what the model does and what else answers the question.",
      reviewerFields: [
        "What the model produces, and in what form",
        "Inputs it reads, and the data it must not see",
        "Other evidence used alongside the output, such as a deterministic check",
      ],
    },
    {
      step: 3,
      title: "Assess the model risk",
      purpose:
        "Rate model influence and decision consequence, then read off the risk tier.",
      reviewerFields: [
        "Model influence: low, medium or high, with the reason",
        "Consequence if the output is wrong: low, medium or high, with the reason",
        "Resulting risk tier",
      ],
    },
    {
      step: 4,
      title: "Plan the credibility assessment",
      purpose: "Write down, before testing, what evidence will count.",
      reviewerFields: [
        "Reference the output is compared against",
        "Acceptance threshold and how it was chosen",
        "Test data, and how it is kept apart from any tuning data",
      ],
    },
    {
      step: 5,
      title: "Run the plan",
      purpose: "Carry out the plan as written and keep the raw results.",
      reviewerFields: [
        "Model, prompt and configuration versions tested",
        "Date run and where the raw results are stored",
        "Named human reviewer who ran or witnessed the test",
      ],
    },
    {
      step: 6,
      title: "Document results and deviations",
      purpose:
        "Record what happened, including where the plan was not followed.",
      reviewerFields: [
        "Results against each acceptance threshold",
        "Deviations from the plan and why they happened",
        "Open issues and who owns each one",
      ],
    },
    {
      step: 7,
      title: "Decide whether the model is adequate for the context of use",
      purpose:
        "Accept, restrict or reject the step for this context of use, with reasons.",
      reviewerFields: [
        "Decision: adequate, adequate with restrictions, or not adequate",
        "Restrictions or extra human review required",
        "Named reviewer and sign-off date",
      ],
    },
  ],
  lifecycle:
    "After sign-off, a change to the model, prompt, input data or intended use reopens the template at step 2. Set the re-check interval and the drift measures in step 4, so the plan says when the assessment runs again.",
};

// ---------------------------------------------------------------------------
// Risk tiers, acceptance criteria, human review and drift rules
// ---------------------------------------------------------------------------

/** One of the three review tiers an AI-assisted step is placed in. */
export interface ReviewTier {
  readonly id: "low" | "moderate" | "high";
  readonly label: string;
  /** When a step belongs in this tier. */
  readonly when: string;
  /** A synthetic DEMO-301 step that sits in this tier. */
  readonly exampleStep: string;
  /** Review required before the output is used. */
  readonly reviewBeforeUse: string;
  /** Evidence a reader should ask for. */
  readonly evidence: readonly string[];
}

/** A dated external source the governance rules cite. */
export interface GovernanceRuleSource {
  readonly title: string;
  readonly published: string;
  readonly checkedOn: string;
  readonly href: string;
}

/** A titled list of rules on `/clinical/ai-governance`. */
export interface GovernanceRuleList {
  readonly id: string;
  readonly heading: string;
  readonly rules: readonly string[];
}

/** The risk-tier and review-rule copy for `/clinical/ai-governance`. */
export interface ReviewRulesCopy {
  readonly heading: string;
  readonly intro: string;
  readonly tiers: readonly ReviewTier[];
  readonly ruleLists: readonly GovernanceRuleList[];
  readonly sources: readonly GovernanceRuleSource[];
}

/** Date the sources in {@link REVIEW_RULES} were last checked. */
export const REVIEW_RULES_CHECKED_ON = "2026-12-07";

/**
 * Three review tiers with example steps, review and evidence, plus the
 * acceptance, human-review and drift rules that apply across them. Examples
 * are synthetic and use DEMO-301.
 */
export const REVIEW_RULES: ReviewRulesCopy = {
  heading: "Risk tiers and review rules",
  intro:
    "Place each AI-assisted step in one tier from its model risk in step 3 of the template. The tier sets the review before use and the evidence to ask for. Proportionate oversight follows the EMA reflection paper: the more an output can affect a patient or a regulatory decision, the more review and evidence it needs.",
  tiers: [
    {
      id: "low",
      label: "Low",
      when: "A person checks every output before it goes anywhere, and a wrong output costs a few minutes of rework.",
      exampleStep:
        "Suggesting plain-language help text for a DEMO-301 CRF field, which the form designer edits before release.",
      reviewBeforeUse:
        "The author reviews each suggestion as part of normal work. No separate sign-off.",
      evidence: [
        "Model and prompt version in the change record",
        "Who accepted or edited each suggestion",
      ],
    },
    {
      id: "moderate",
      label: "Moderate",
      when: "The output shapes study data or a specification, and a deterministic check or second reviewer would catch most errors.",
      exampleStep:
        "Proposing the SDTM origin for DEMO-301 variables, which the Define-XML build and CDISC CORE rules then check.",
      reviewBeforeUse:
        "A named reviewer accepts or rejects each proposal, and the deterministic checks pass before the change merges.",
      evidence: [
        "Acceptance test against a reference set, with the pass threshold",
        "Deterministic check results for the same change",
        "Review log entries for every accepted proposal",
      ],
    },
    {
      id: "high",
      label: "High",
      when: "The output feeds a safety, efficacy or regulatory decision directly, or no independent check would catch an error.",
      exampleStep:
        "Flagging DEMO-301 adverse events as serious without a second reader.",
      reviewBeforeUse:
        "Two reviewers from different functions sign off before use, or the step stays manual. Automation without review is not used at this tier.",
      evidence: [
        "Credibility plan written and approved before testing",
        "Independent test data, kept apart from any tuning data",
        "Error analysis with the failures read case by case",
        "Drift monitoring results since the last assessment",
      ],
    },
  ],
  ruleLists: [
    {
      id: "acceptance-criteria",
      heading: "Acceptance criteria",
      rules: [
        "Name the reference the output is compared against, such as a double-programmed dataset or a reviewed term list.",
        "Set the pass threshold before the test runs, and record who set it.",
        "Say what happens on a failure: fix and retest, restrict the context of use, or stop using the step.",
      ],
    },
    {
      id: "human-review",
      heading: "Human review",
      rules: [
        "The tier says who signs off. At the high tier that is two reviewers from different functions.",
        "Each review logs the reviewer's role, the decision, the reason, the time and the value before the change.",
        "A reviewer overrides the output whenever it conflicts with source data, a deterministic check or the protocol, and the log says which.",
      ],
    },
    {
      id: "drift-monitoring",
      heading: "Drift monitoring",
      rules: [
        "Re-measure the acceptance test on fresh data at the interval set in the credibility plan, and at least once a year.",
        "Track the reviewer override rate. A rising rate is a reason to re-assess before the interval is up.",
        "A new model or prompt version, a new data source or a new intended use reopens the template at step 2.",
      ],
    },
  ],
  sources: [
    {
      title:
        "EMA reflection paper on the use of artificial intelligence in the medicinal product lifecycle",
      published: "September 2024",
      checkedOn: "2026-12-07",
      href: "https://www.ema.europa.eu/en/use-artificial-intelligence-ai-medicinal-product-lifecycle-scientific-guideline",
    },
    {
      title: "ISPE GAMP Guide: Artificial Intelligence",
      published: "July 2025",
      checkedOn: "2026-12-07",
      href: "https://ispe.org/publications/guidance-documents/gamp-guide-artificial-intelligence",
    },
  ],
};

// ---------------------------------------------------------------------------
// AI vendor-evaluation rubric (seven GAMP AI themes, yes / no / unknown)
// ---------------------------------------------------------------------------

/** An answer to one rubric question. */
export type RubricAnswer = "yes" | "no" | "unknown";

/** A review tier from {@link REVIEW_RULES}. */
export type RubricTier = ReviewTier["id"];

/** One question of the AI vendor-evaluation rubric. */
export interface RubricQuestion {
  readonly id: string;
  /** The GAMP AI theme the question covers. */
  readonly theme: string;
  readonly question: string;
  /** Evidence to request from the vendor when the answer is not yes. */
  readonly evidence: string;
}

/** The rubric's seven questions, one per GAMP AI theme. */
export const RUBRIC_QUESTIONS: readonly RubricQuestion[] = [
  {
    id: "intended-use",
    theme: "Intended use",
    question:
      "Does the vendor state what the AI feature is for, and what it must not be used for?",
    evidence: "Intended-use statement with the uses it excludes",
  },
  {
    id: "risk-based-effort",
    theme: "Risk-based effort",
    question:
      "Does the vendor scale its testing to the risk of each feature, and show how?",
    evidence: "Risk assessment that links each feature to its test depth",
  },
  {
    id: "responsibilities",
    theme: "Supplier and user responsibilities",
    question:
      "Is it written down which checks the vendor runs and which ones the sponsor must run?",
    evidence: "Responsibility matrix for supplier and user activities",
  },
  {
    id: "data-provenance",
    theme: "Data provenance",
    question:
      "Can the vendor say what data trained and tested the model, and keep the two apart?",
    evidence: "Training and test data description with the separation method",
  },
  {
    id: "audit-trail",
    theme: "Audit trail",
    question:
      "Does every output record the model version, the input and who accepted it?",
    evidence: "Sample audit trail export for one accepted output",
  },
  {
    id: "human-oversight",
    theme: "Human oversight",
    question:
      "Can a person review, override and reject every output before it is used?",
    evidence: "Description of the review and override workflow",
  },
  {
    id: "monitoring",
    theme: "Ongoing monitoring",
    question:
      "Does the vendor monitor performance after release and tell customers about changes?",
    evidence: "Monitoring plan and change notification procedure",
  },
];

/** Result of scoring a set of rubric answers. */
export interface RubricResult {
  /** Tier from the "no" answers alone. */
  readonly baseTier: RubricTier;
  /** Tier after each unknown answer raises it one step. */
  readonly tier: RubricTier;
  /** Number of unknown answers. */
  readonly unknownCount: number;
  /** Evidence to request for every question not answered yes. */
  readonly evidenceToRequest: readonly string[];
  /** Evidence still missing because a question was answered unknown. */
  readonly missingEvidence: readonly string[];
}

const RUBRIC_TIERS: readonly RubricTier[] = ["low", "moderate", "high"];

/**
 * Scores the AI vendor-evaluation rubric.
 *
 * The base tier comes from the "no" answers: none is low, one or two is
 * moderate, and three or more, or a "no" on human oversight, is high. Each
 * "unknown" then raises the tier one step and never lowers it; at the high
 * tier it stays high and its evidence is listed as missing. Questions left
 * unanswered count as unknown.
 *
 * @param answers - Answers keyed by {@link RubricQuestion.id}.
 * @returns The base and final tier, and the evidence to request.
 */
export function scoreVendorRubric(
  answers: Readonly<Record<string, RubricAnswer | undefined>>
): RubricResult {
  const answerOf = (question: RubricQuestion): RubricAnswer =>
    answers[question.id] ?? "unknown";
  const noes = RUBRIC_QUESTIONS.filter((q) => answerOf(q) === "no");
  const unknowns = RUBRIC_QUESTIONS.filter((q) => answerOf(q) === "unknown");
  const oversightNo = noes.some((q) => q.id === "human-oversight");
  const baseIndex =
    noes.length === 0 ? 0 : noes.length <= 2 && !oversightNo ? 1 : 2;
  const tierIndex = Math.min(
    RUBRIC_TIERS.length - 1,
    baseIndex + unknowns.length
  );
  return {
    baseTier: RUBRIC_TIERS[baseIndex]!,
    tier: RUBRIC_TIERS[tierIndex]!,
    unknownCount: unknowns.length,
    evidenceToRequest: RUBRIC_QUESTIONS.filter(
      (q) => answerOf(q) !== "yes"
    ).map((q) => q.evidence),
    missingEvidence: unknowns.map((q) => q.evidence),
  };
}

// ---------------------------------------------------------------------------
// Worked example: one recorded SDTM origin suggestion, start to finish
// ---------------------------------------------------------------------------

/** Freshness of a recorded CDISC CORE result. Never a pass on its own. */
export type CoreFreshnessStatus = "fresh" | "stale" | "unknown";

/** The identities a recorded CORE result is checked against. */
export interface CoreFreshnessIdentities {
  /** SHA-256 of the SDTM Dataset-JSON files and Define-XML CORE reads. */
  readonly inputSha256?: string | null;
  readonly coreTag?: string | null;
  readonly coreCommit?: string | null;
  /** Date of the CT release CORE validated against. */
  readonly ctValidated?: string | null;
}

/** Result of comparing a recorded CORE result with the current build. */
export interface CoreFreshnessCheck {
  readonly status: CoreFreshnessStatus;
  /** Identities whose recorded and current values differ. */
  readonly differs: readonly string[];
  /** Identities with no value on one side or the other. */
  readonly missing: readonly string[];
}

const FRESHNESS_LABELS: Readonly<
  Record<keyof CoreFreshnessIdentities, string>
> = {
  inputSha256: "input SHA-256",
  coreTag: "CORE tag",
  coreCommit: "CORE commit",
  ctValidated: "CT release CORE checked against",
};

/**
 * Compares a recorded CORE result with what the current build would hand
 * CORE. Missing metadata on either side is `unknown`, any differing identity
 * is `stale`, and only a full match is `fresh`. No status is a pass: a fresh
 * result still has to be read.
 *
 * @param recorded - Identities stored with the recorded CORE result.
 * @param current - The same identities for the current build and pins.
 * @returns The status with the identities that differ or are missing.
 */
export function assessCoreFreshness(
  recorded: CoreFreshnessIdentities,
  current: CoreFreshnessIdentities
): CoreFreshnessCheck {
  const keys = Object.keys(
    FRESHNESS_LABELS
  ) as (keyof CoreFreshnessIdentities)[];
  const missing = keys
    .filter((key) => !recorded[key] || !current[key])
    .map((key) => FRESHNESS_LABELS[key]);
  const differs = keys
    .filter(
      (key) => recorded[key] && current[key] && recorded[key] !== current[key]
    )
    .map((key) => FRESHNESS_LABELS[key]);
  return {
    status:
      missing.length > 0 ? "unknown" : differs.length > 0 ? "stale" : "fresh",
    differs,
    missing,
  };
}

/** One evidence line of the worked example. */
export interface WorkedExampleEvidence {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  /** A stable published artifact, or null when none is published. */
  readonly href: string | null;
  /** What the page says instead of a link when `href` is null. */
  readonly unpublishedNote: string | null;
}

/** The worked example rendered on `/clinical/ai-governance`. */
export interface WorkedExample {
  readonly heading: string;
  readonly intro: string;
  readonly suggestionLine: string;
  /** One entry per context-of-use template step, in order. */
  readonly steps: readonly {
    readonly step: number;
    readonly title: string;
    readonly entry: string;
  }[];
  readonly core: CoreFreshnessCheck & { readonly label: string };
  readonly evidence: readonly WorkedExampleEvidence[];
}

/** Inputs the worked example is built from, computed at build time. */
export interface WorkedExampleInput {
  readonly studyId: string;
  readonly seed: number;
  readonly subjectCount: number;
  readonly suggestion: {
    readonly rawColumn: string;
    readonly domain: string;
    readonly suggestedVariable: string;
    readonly suggestedOrigin: string;
    readonly rationale: string;
    readonly method: string;
    readonly suggesterVersion: string;
  };
  /** Origin the deterministic pipeline gives the same variable. */
  readonly pipelineOrigin: string | null;
  readonly freshness: CoreFreshnessCheck;
  /** Recorded CORE counts for the default view. */
  readonly coreRuleCount: number;
  readonly coreIssuesReported: number;
  /** Stable link to the recorded CORE result, or null. */
  readonly coreReportHref: string | null;
  readonly coreTag: string;
}

/** Plain wording for a CORE freshness check. Never says pass. */
export function coreFreshnessLabel(check: CoreFreshnessCheck): string {
  if (check.status === "unknown") {
    return `Unknown: missing ${check.missing.join(", ")}`;
  }
  if (check.status === "stale") {
    return `Stale: ${check.differs.join(", ")} changed since CORE ran`;
  }
  return "Current: recorded from this build's input";
}

/**
 * Builds the worked example: one recorded SDTM origin suggestion for the
 * synthetic DEMO-301 study, taken through the seven context-of-use steps,
 * with an evidence line for the CORE result and the Define-XML origin.
 *
 * @param input - The suggestion, pipeline origin and CORE freshness.
 * @returns Copy and evidence lines for the page.
 */
export function buildWorkedExample(input: WorkedExampleInput): WorkedExample {
  const { suggestion } = input;
  const target = `${suggestion.domain}.${suggestion.suggestedVariable}`;
  const matches = input.pipelineOrigin === suggestion.suggestedOrigin;
  const coreLabel = coreFreshnessLabel(input.freshness);
  const coreResult =
    input.freshness.status === "fresh"
      ? `${input.coreRuleCount} rules run, ${input.coreIssuesReported} reported issues to read`
      : "Counts withheld until CORE runs again on the current input";
  return {
    heading: "Worked example",
    intro: `One recorded suggestion for the synthetic ${input.studyId} study, taken through the template. There is no model call: the suggestion comes from a committed fixture, and the checks run when the page is built.`,
    suggestionLine: `${suggestion.rawColumn} to ${target}, origin ${suggestion.suggestedOrigin}. Rationale on record: ${suggestion.rationale}`,
    steps: [
      {
        step: 1,
        title: "Question of interest",
        entry: `Which SDTM variable and origin should the collected column ${suggestion.rawColumn} feed?`,
      },
      {
        step: 2,
        title: "Context of use",
        entry: `The suggester proposes the target and origin only. The SDTM derivation and Define-XML stay deterministic, and a data manager accepts or rejects the proposal.`,
      },
      {
        step: 3,
        title: "Model risk",
        entry: `Moderate tier. A wrong origin misdescribes ${target} in Define-XML, and CDISC CORE plus the reviewer would catch most errors.`,
      },
      {
        step: 4,
        title: "Credibility plan",
        entry: `Pass if the suggested origin matches the pipeline's own origin for ${target}, and the recorded CORE result is current for this build.`,
      },
      {
        step: 5,
        title: "Run",
        entry: `${suggestion.method}, version ${suggestion.suggesterVersion}, against seed ${input.seed} with ${input.subjectCount} synthetic subjects.`,
      },
      {
        step: 6,
        title: "Results and deviations",
        entry: matches
          ? `Origin matches the pipeline (${suggestion.suggestedOrigin}). CORE: ${coreLabel}.`
          : `Origin differs: suggested ${suggestion.suggestedOrigin}, pipeline ${input.pipelineOrigin ?? "none"}. CORE: ${coreLabel}.`,
      },
      {
        step: 7,
        title: "Adequacy",
        entry:
          matches && input.freshness.status === "fresh"
            ? "Adequate with review: the data manager still signs off each accepted suggestion."
            : "Not decided: the plan's checks are not all met, so the suggestion waits for review.",
      },
    ],
    core: { ...input.freshness, label: coreLabel },
    evidence: [
      {
        id: "core-report",
        label: `CDISC CORE ${input.coreTag} result for ${input.studyId} (${standardCitation("SDTMIG")})`,
        detail: `${coreLabel}. ${coreResult}.`,
        href: input.coreReportHref,
        unpublishedNote: input.coreReportHref
          ? null
          : "No published CORE report for this run.",
      },
      {
        id: "define-xml-origin",
        label: `Define-XML origin for ${target}`,
        detail: `The pipeline's Define-XML gives ${target} the origin ${input.pipelineOrigin ?? "none"}.`,
        href: null,
        unpublishedNote:
          "No published Define-XML file: the site builds define.xml inside the study data package, but no stable copy is published to link to.",
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Section 1: Failure modes and deterministic mitigations
// ---------------------------------------------------------------------------

/** Filter categories for Section 1 failure-mode cards. */
export type FailureModeCategory =
  "all" | "schema-naming" | "terminology-dates" | "lineage-schedule";

/** Labelled category option for Section 1 filter controls. */
export interface FailureModeCategoryOption {
  readonly id: FailureModeCategory;
  readonly label: string;
}

export const FAILURE_MODE_CATEGORIES: readonly FailureModeCategoryOption[] = [
  { id: "all", label: "All categories" },
  { id: "schema-naming", label: "Schema and naming" },
  { id: "terminology-dates", label: "Terminology and dates" },
  { id: "lineage-schedule", label: "Lineage and schedule" },
];

/** Deterministic CRF Studio check evidence attached to a failure mode. */
export interface FailureModeCrfCheck {
  readonly ruleId: string;
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly suggestedFix: string;
}

/** Deterministic Study Data Pipeline rule attached to a failure mode. */
export interface FailureModePipelineCheck {
  readonly ruleId: string;
  readonly severity: "error" | "warning";
  readonly layer: "sdtm" | "adam";
  readonly domain: string;
  readonly citation: string;
}

/** One clinical AI failure mode paired with deterministic checks and human review gates. */
export interface AiFailureModeCard {
  readonly id: string;
  readonly category: Exclude<FailureModeCategory, "all">;
  readonly title: string;
  readonly aiFailureSummary: string;
  readonly demoExample: string;
  readonly crfCheck: FailureModeCrfCheck;
  readonly pipelineCheck: FailureModePipelineCheck;
  readonly humanReviewGate: string;
}

/**
 * Filters failure-mode cards by category.
 *
 * @param cards - Full list of failure-mode cards.
 * @param category - Active category filter.
 * @returns Matching failure-mode cards in declaration order.
 */
export function filterFailureModes(
  cards: readonly AiFailureModeCard[],
  category: FailureModeCategory
): readonly AiFailureModeCard[] {
  if (category === "all") return cards;
  return cards.filter((card) => card.category === category);
}

// ---------------------------------------------------------------------------
// Section 2: FDA AI Draft Guidance 7-step evaluator & Annex 22 / GAMP crosswalk
// ---------------------------------------------------------------------------

/** Qualitative level for Context-of-Use model influence or decision consequence. */
export type CouDimensionLevel = "low" | "medium" | "high";

/** Computed model risk tier from the 3x3 Context-of-Use matrix. */
export type CouRiskTier = "low" | "moderate" | "high" | "critical";

/** Synthetic clinical workflow preset for Context-of-Use evaluation. */
export interface CouWorkflowPreset {
  readonly id: string;
  readonly label: string;
  readonly questionOfInterest: string;
  readonly contextOfUse: string;
  readonly defaultInfluence: CouDimensionLevel;
  readonly defaultConsequence: CouDimensionLevel;
  readonly deterministicCompanion: string;
}

export const COU_WORKFLOW_PRESETS: readonly CouWorkflowPreset[] = [
  {
    id: "crf-field-draft",
    label: "Drafting CRF fields from DEMO-301 schedule",
    questionOfInterest:
      "Can a coding agent draft candidate CDASH form fields from a structured synthetic visit schedule without mutating study state directly?",
    contextOfUse:
      "Authoring aid inside local CRF Studio drafts on DEMO-301; all candidate patches pass structural schema and linter checks and require human diff acceptance.",
    defaultInfluence: "low",
    defaultConsequence: "medium",
    deterministicCompanion: `${standardCitation("CDASHIG")} linter rules SD0001 to SD0005 and schema validation.`,
  },
  {
    id: "terminology-mapping",
    label: "Suggesting controlled terminology bindings",
    questionOfInterest:
      "Can an assistant suggest NCI codelist bindings for categorical CRF fields before SDTM tabulation?",
    contextOfUse:
      "Advisory mapping suggestion over DEMO-301 form metadata; local codelist subset checks verify every code and submission value before export.",
    defaultInfluence: "medium",
    defaultConsequence: "medium",
    deterministicCompanion: `Local subset checked against ${controlledTerminologyCitation()} and non-extensible codelist rules.`,
  },
  {
    id: "central-monitoring-triage",
    label: "Ranking site query signals for central monitoring",
    questionOfInterest:
      "Can a model summarise site anomaly explanations beside statistical central monitoring tests?",
    contextOfUse:
      "Read-only triage narrative alongside deterministic key risk indicators and Benjamini-Hochberg false-discovery thresholds on synthetic portfolio feeds.",
    defaultInfluence: "medium",
    defaultConsequence: "high",
    deterministicCompanion:
      "Deterministic RBQM central statistical monitoring and explicit risk-signal log.",
  },
  {
    id: "autonomous-submission-derivation",
    label: "Unreviewed generation of SDTM or ADaM derivations",
    questionOfInterest:
      "Should a generative model directly write submission dataset rows or impute missing dates for DEMO-301?",
    contextOfUse:
      "Direct transformation of clinical trial endpoints and tabulation rows without deterministic derivation specs or human sign-off.",
    defaultInfluence: "high",
    defaultConsequence: "high",
    deterministicCompanion: `Disallowed on this site: ${standardCitation("SDTMIG")} and ${standardCitation("ADaMIG")} derivations remain deterministic and LLM-free by clinical governance policy.`,
  },
];

/** One step of the seven-step credibility assessment output. */
export interface CredibilityStepOutput {
  readonly step: number;
  readonly title: string;
  readonly detail: string;
  readonly artifactOrControl: string;
}

/** Complete output of the seven-step Context-of-Use evaluator. */
export interface CouEvaluationResult {
  readonly workflow: CouWorkflowPreset;
  readonly modelInfluence: CouDimensionLevel;
  readonly decisionConsequence: CouDimensionLevel;
  readonly riskTier: CouRiskTier;
  readonly riskLabel: string;
  readonly oversightStringency: string;
  readonly humanReviewGate: string;
  readonly withinIntendedUse: boolean;
  readonly steps: readonly CredibilityStepOutput[];
}

const LEVEL_RANK: Readonly<Record<CouDimensionLevel, number>> = {
  low: 1,
  medium: 2,
  high: 3,
};

/**
 * Computes the Context-of-Use risk tier and seven-step credibility plan
 * modelled on the January 2025 FDA AI draft guidance (docket FDA-2024-D-4689).
 *
 * @param input - Selected workflow preset, model influence and decision consequence.
 * @returns Risk tier, oversight stringency and all seven credibility steps.
 */
export function evaluateContextOfUseRisk(input: {
  readonly workflowId: string;
  readonly modelInfluence: CouDimensionLevel;
  readonly decisionConsequence: CouDimensionLevel;
}): CouEvaluationResult {
  const workflow =
    COU_WORKFLOW_PRESETS.find((item) => item.id === input.workflowId) ??
    COU_WORKFLOW_PRESETS[0]!;
  const inf = LEVEL_RANK[input.modelInfluence];
  const con = LEVEL_RANK[input.decisionConsequence];
  const score = inf + con;

  const riskTier: CouRiskTier =
    inf === 3 && con === 3
      ? "critical"
      : score >= 5 || (inf === 3 && con >= 1) || (con === 3 && inf >= 1)
        ? "high"
        : score >= 3
          ? "moderate"
          : "low";

  const riskMeta: Readonly<
    Record<
      CouRiskTier,
      {
        readonly label: string;
        readonly stringency: string;
        readonly gate: string;
        readonly credibilityPlan: string;
        readonly executionCheck: string;
        readonly adequacy: string;
      }
    >
  > = {
    low: {
      label: "Low model risk",
      stringency:
        "Baseline deterministic lint, pinned standards check and single-author diff review.",
      gate: "Clinical Data Manager inspects semantic diff before accepting local edit.",
      credibilityPlan:
        "Verify structural schema, variable naming bounds and local codelist membership against synthetic positive and negative fixtures.",
      executionCheck:
        "Run CRF conformance linter and confirm zero silent mutations outside explicit user accept actions.",
      adequacy:
        "Adequate for bounded local authoring support when deterministic rules pass and diff preview is recorded.",
    },
    moderate: {
      label: "Moderate model risk",
      stringency:
        "Version-pinned terminology verification, assumption disclosure, stale-revision blocking and named CDM review.",
      gate: "Clinical Data Manager and Standards Reviewer inspect cited sources, diff preview and open warnings before acceptance.",
      credibilityPlan:
        "Pair every candidate suggestion with provenance tiering, seeded regression scenarios and local subset verification against pinned CDISC standards.",
      executionCheck:
        "Execute local conformance rules plus recorded CDISC CORE comparison on DEMO-301 baseline and fault scenarios.",
      adequacy:
        "Adequate as a review-gated proposal source; model hypotheses remain visibly flagged Needs review until human confirmation.",
    },
    high: {
      label: "High model risk",
      stringency:
        "Dual-discipline human sign-off, independent seeded test scenarios, drift locks and strict read-only boundary on study records.",
      gate: "Clinical Data Manager, Medical Reviewer and Biostatistician verify source traceability before any downstream change.",
      credibilityPlan:
        "Require independent synthetic fault injection, sensitivity checks across assumptions, full provenance logging and zero automated writes.",
      executionCheck:
        "Lock input and package SHA-256 digests in CI; fail closed on provider error, missing citation or stale study revision.",
      adequacy:
        "Permitted only as a read-only or dual-reviewed advisory aid; never accepted as standalone conformance evidence.",
    },
    critical: {
      label: "Critical risk (outside intended use)",
      stringency:
        "Disallowed for generative model execution; enforce deterministic code-only pipeline.",
      gate: "Disallowed for generative AI: keep this step deterministic and LLM-free under clinical governance controls.",
      credibilityPlan:
        "Do not delegate high-influence, high-consequence submission transformations to probabilistic text generation.",
      executionCheck:
        "Execute pure deterministic TypeScript transformations from USDM metadata with row-level lineage and SHA-256 manifest hashes.",
      adequacy:
        "Inadequate for AI execution under current Context of Use; retain deterministic engine and human specification ownership.",
    },
  };

  const meta = riskMeta[riskTier];

  const steps: readonly CredibilityStepOutput[] = [
    {
      step: 1,
      title: "Define question of interest",
      detail: workflow.questionOfInterest,
      artifactOrControl: `DEMO-301 workflow scope (${workflow.id})`,
    },
    {
      step: 2,
      title: "Define Context of Use (CoU)",
      detail: workflow.contextOfUse,
      artifactOrControl: workflow.deterministicCompanion,
    },
    {
      step: 3,
      title: "Assess AI model risk",
      detail: `Model influence is ${input.modelInfluence} and decision consequence is ${input.decisionConsequence}, yielding ${meta.label.toLowerCase()}.`,
      artifactOrControl: `3x3 CoU risk matrix (${input.modelInfluence} influence x ${input.decisionConsequence} consequence)`,
    },
    {
      step: 4,
      title: "Develop credibility assessment plan",
      detail: meta.credibilityPlan,
      artifactOrControl: `Pinned profile: ${standardCitation("USDM")}, ${standardCitation("CDASHIG")}, ${standardCitation("SDTMIG")}, ${standardCitation("ADaMIG")}`,
    },
    {
      step: 5,
      title: "Execute credibility plan on synthetic corpus",
      detail: meta.executionCheck,
      artifactOrControl:
        "Seeded DEMO-301 baseline and 18 fault-injection scenarios",
    },
    {
      step: 6,
      title: "Document results, provenance and deviations",
      detail:
        "Attach provenance tier, explicit assumptions, SHA-256 manifest digests and reviewer disposition to the review record.",
      artifactOrControl:
        "MANIFEST.json digests, recorded-findings.json lock and review log",
    },
    {
      step: 7,
      title: "Determine adequacy for Context of Use",
      detail: meta.adequacy,
      artifactOrControl: meta.gate,
    },
  ];

  return {
    workflow,
    modelInfluence: input.modelInfluence,
    decisionConsequence: input.decisionConsequence,
    riskTier,
    riskLabel: meta.label,
    oversightStringency: meta.stringency,
    humanReviewGate: meta.gate,
    withinIntendedUse: riskTier !== "critical",
    steps,
  };
}

/** Filter options for the Section 2 regulatory and industry safeguard crosswalk. */
export type CrosswalkSourceFilter =
  | "all"
  | "eu-gmp-annex-22"
  | "fda-ai-guidance"
  | "ispe-gamp-ai"
  | "audit-trail";

/** Labelled source filter option for Section 2 crosswalk controls. */
export interface CrosswalkFilterOption {
  readonly id: CrosswalkSourceFilter;
  readonly label: string;
}

export const CROSSWALK_SOURCE_FILTERS: readonly CrosswalkFilterOption[] = [
  { id: "all", label: "All sources" },
  { id: "eu-gmp-annex-22", label: "EU GMP Annex 22 draft" },
  { id: "fda-ai-guidance", label: "FDA AI draft guidance" },
  { id: "ispe-gamp-ai", label: "ISPE GAMP AI guide" },
  { id: "audit-trail", label: "Audit-trail controls" },
];

/** One row linking external guidance or audit expectations to site safeguards. */
export interface GovernanceCrosswalkRow {
  readonly id: string;
  readonly source: Exclude<CrosswalkSourceFilter, "all">;
  readonly sourceBadge: string;
  readonly externalExpectation: string;
  readonly platformSafeguard: string;
  readonly verificationMechanism: string;
  readonly enforcementKind: "Code gate" | "Human review gate";
  readonly minimumRiskTier: CouRiskTier;
}

export const GOVERNANCE_CROSSWALK: readonly GovernanceCrosswalkRow[] = [
  {
    id: "annex22-intended-use",
    source: "eu-gmp-annex-22",
    sourceBadge: "EU GMP Annex 22 (consultation draft)",
    externalExpectation:
      "Define strict intended-use boundaries and exclude generative models from unreviewed critical record writes.",
    platformSafeguard:
      "Clinical governance controls keep SDTM, ADaM and Define-XML generation deterministic and restrict authoring suggestions to reviewable draft changes.",
    verificationMechanism:
      "Dependency boundaries and typed operation allowlists.",
    enforcementKind: "Code gate",
    minimumRiskTier: "low",
  },
  {
    id: "annex22-test-data",
    source: "eu-gmp-annex-22",
    sourceBadge: "EU GMP Annex 22 (consultation draft)",
    externalExpectation:
      "Maintain independent, reproducible test data sets and fault cases separate from ad-hoc prompts.",
    platformSafeguard:
      "DEMO-301 runs from a fixed seed (301) with 18 deterministic fault-injection scenarios that mutate one subject at a time.",
    verificationMechanism:
      "Input SHA-256 locks and deterministic package manifest digests.",
    enforcementKind: "Code gate",
    minimumRiskTier: "moderate",
  },
  {
    id: "annex22-explainability",
    source: "eu-gmp-annex-22",
    sourceBadge: "EU GMP Annex 22 (consultation draft)",
    externalExpectation:
      "Surface provenance, assumptions and uncertainty instead of uncalibrated numeric confidence scores.",
    platformSafeguard:
      "Provenance controls classify every item as Deterministic finding, Source-backed fact or Model hypothesis (Needs review).",
    verificationMechanism:
      "Provenance badge rendering and regulatory wording policy scan.",
    enforcementKind: "Code gate",
    minimumRiskTier: "low",
  },
  {
    id: "annex22-human-review",
    source: "eu-gmp-annex-22",
    sourceBadge: "EU GMP Annex 22 (consultation draft)",
    externalExpectation:
      "Require qualified human review before an AI-assisted output alters controlled system state.",
    platformSafeguard:
      "Accept requires rendering the before-and-after semantic diff and assumptions first; no accept-all shortcut exists.",
    verificationMechanism:
      "Proposal state machine preview gate and stale-revision check.",
    enforcementKind: "Human review gate",
    minimumRiskTier: "low",
  },
  {
    id: "fda-cou-credibility",
    source: "fda-ai-guidance",
    sourceBadge: "FDA AI draft guidance (FDA-2024-D-4689)",
    externalExpectation:
      "Scale credibility evidence to model influence and decision consequence for each Context of Use.",
    platformSafeguard:
      "Seven-step Context-of-Use evaluator maps influence and consequence to review gates and blocks critical unreviewed automation.",
    verificationMechanism:
      "Deterministic 3x3 risk matrix and documented clinical capability boundaries.",
    enforcementKind: "Human review gate",
    minimumRiskTier: "moderate",
  },
  {
    id: "ispe-gamp-config",
    source: "ispe-gamp-ai",
    sourceBadge: "ISPE GAMP AI guide (July 2025)",
    externalExpectation:
      "Pin standards, schemas and rule engines under configuration control so upgrades require impact review.",
    platformSafeguard: `CLINICAL_STANDARDS_PROFILE pins ${standardCitation("USDM")}, ${standardCitation("CDASHIG")}, ${standardCitation("SDTMIG")} and ${controlledTerminologyCitation()} in one frozen module.`,
    verificationMechanism:
      "Standards profile test and CI drift check on recorded CORE outputs.",
    enforcementKind: "Code gate",
    minimumRiskTier: "low",
  },
  {
    id: "ispe-gamp-supplier",
    source: "ispe-gamp-ai",
    sourceBadge: "ISPE GAMP AI guide (July 2025)",
    externalExpectation:
      "Evaluate external AI tooling on assurance, tenant privacy, exit portability and sensitivity to weight shifts.",
    platformSafeguard:
      "Deterministic vendor scorecard normalises criterion weights and tests +-25% single-weight perturbations.",
    verificationMechanism:
      "Deterministic vendor scoring and weight-sensitivity analysis engine.",
    enforcementKind: "Human review gate",
    minimumRiskTier: "high",
  },
  {
    id: "audit-trail-simulation",
    source: "audit-trail",
    sourceBadge: "Part 11-style audit controls (simulation)",
    externalExpectation:
      "Record chronological attribution, before-and-after values, declined suggestions and single-step rollback.",
    platformSafeguard:
      "Designed to these controls: accepted edits, rejected proposals, stale-state blocks and single-step undo append to the simulation review log.",
    verificationMechanism:
      "Deterministic review workflow state transitions and SHA-256 package manifest entries.",
    enforcementKind: "Code gate",
    minimumRiskTier: "low",
  },
];

const RISK_ORDER: Readonly<Record<CouRiskTier, number>> = {
  low: 1,
  moderate: 2,
  high: 3,
  critical: 4,
};

/**
 * Filters safeguard crosswalk rows by external document source and optionally
 * restricts to controls active up to a chosen risk tier.
 *
 * @param source - Selected framework source filter.
 * @param onlyActiveTier - When true, returns rows whose minimumRiskTier is at or below `riskTier`.
 * @param riskTier - Current Context-of-Use risk tier.
 * @returns Matching crosswalk rows.
 */
export function filterGovernanceCrosswalk(
  source: CrosswalkSourceFilter,
  onlyActiveTier = false,
  riskTier: CouRiskTier = "critical"
): readonly GovernanceCrosswalkRow[] {
  return GOVERNANCE_CROSSWALK.filter((row) => {
    const matchesSource = source === "all" || row.source === source;
    const matchesTier =
      !onlyActiveTier ||
      RISK_ORDER[row.minimumRiskTier] <= RISK_ORDER[riskTier];
    return matchesSource && matchesTier;
  });
}

// ---------------------------------------------------------------------------
// Section 3: Live validation evidence data contracts
// ---------------------------------------------------------------------------

/** Pinned standard entry surfaced in Section 3. */
export interface GovernanceStandardPin {
  readonly code: string;
  readonly citation: string;
  readonly scopeNote: string;
}

/** One hashed artifact inside the reproducible DEMO-301 study data package. */
export interface GovernanceDigestEntry {
  readonly path: string;
  readonly mediaType: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly changedFromBaseline: boolean;
}

/** Top recorded CDISC CORE finding surfaced for a scenario view. */
export interface GovernanceCoreFindingSummary {
  readonly coreId: string;
  readonly dataset: string;
  readonly count: number;
  readonly addedByScenario: number;
  readonly message: string;
}

/** Precomputed deterministic evidence for the clean baseline or an injected defect run. */
export interface GovernanceScenarioEvidence {
  readonly id: string;
  readonly label: string;
  readonly isBaseline: boolean;
  readonly description: string;
  readonly expectedBehavior: string;
  readonly inputSha256: string;
  readonly manifestSha256: string;
  readonly totalFiles: number;
  readonly localErrors: number;
  readonly localWarnings: number;
  readonly packageFindings: number;
  readonly localDeltaSummary: string;
  readonly coreRuleCount: number;
  readonly corePassed: number;
  readonly coreIssuesReported: number;
  readonly coreSkipped: number;
  readonly coreExecutionErrors: number;
  readonly coreAddedFindings: number;
  readonly topCoreFindings: readonly GovernanceCoreFindingSummary[];
  readonly digests: readonly GovernanceDigestEntry[];
}

/** Complete server-derived evidence payload passed to `/clinical/ai-governance`. */
export interface AiGovernanceWorkspaceEvidence {
  readonly studyId: string;
  readonly seed: number;
  readonly subjectCount: number;
  readonly fixedTimestamp: string;
  readonly localRulesVersion: string;
  readonly localRuleCount: number;
  readonly coreEngineName: string;
  readonly coreEngineTag: string;
  readonly coreEngineCommit: string;
  readonly terminologyChecked: string;
  readonly terminologyCited: string;
  readonly pinnedStandards: readonly GovernanceStandardPin[];
  readonly failureModes: readonly AiFailureModeCard[];
  readonly scenarios: readonly GovernanceScenarioEvidence[];
}

// ---------------------------------------------------------------------------
// Section 4A: ADR 0067 & ADR 0035 Human-Reviewed Proposal Simulator
// ---------------------------------------------------------------------------

/** Provenance tiers defined in ADR 0067. */
export type ProposalProvenanceTier =
  "Deterministic finding" | "Source-backed fact" | "Model hypothesis";

/** Lifecycle disposition of a simulated CRF authoring proposal. */
export type GovernanceProposalStatus = "pending" | "accepted" | "rejected";

/** One field slot in the simulated DEMO-301 local CRF draft. */
export interface SimulatedCrfField {
  readonly fieldKey: string;
  readonly formName: string;
  readonly label: string;
  readonly value: string;
  readonly updatedByProposalId: string | null;
}

/** One reviewable authoring proposal governed by ADR 0035 and ADR 0067. */
export interface GovernanceProposal {
  readonly id: string;
  readonly title: string;
  readonly tier: ProposalProvenanceTier;
  readonly needsReview: boolean;
  readonly baseStudyRevision: number;
  readonly targetFieldKey: string;
  readonly formName: string;
  readonly beforeValue: string;
  readonly proposedValue: string;
  readonly sourceCitation: string;
  readonly rationale: string;
  readonly assumptions: readonly string[];
  readonly reviewerRole: string;
  readonly diffPreviewed: boolean;
  readonly status: GovernanceProposalStatus;
}

/** Entry in the simulation's chronological Part 11-style review log. */
export interface GovernanceReviewLogEntry {
  readonly step: number;
  readonly action:
    | "preview"
    | "accept"
    | "reject"
    | "undo"
    | "manual-edit"
    | "stale-blocked"
    | "rebase";
  readonly proposalId: string | null;
  readonly revision: number;
  readonly detail: string;
}

/** Snapshot saved on Accept so single-step Undo restores exact prior state. */
export interface ProposalUndoSnapshot {
  readonly acceptedProposalId: string;
  readonly priorRevision: number;
  readonly priorFields: readonly SimulatedCrfField[];
  readonly priorProposals: readonly GovernanceProposal[];
}

/** Full immutable state of the Section 4 proposal review simulator. */
export interface ReviewSimulatorState {
  readonly studyId: string;
  readonly studyRevision: number;
  readonly fields: readonly SimulatedCrfField[];
  readonly proposals: readonly GovernanceProposal[];
  readonly reviewLog: readonly GovernanceReviewLogEntry[];
  readonly undoSnapshot: ProposalUndoSnapshot | null;
  readonly lastBlockedReason: string | null;
}

const INITIAL_SIMULATOR_FIELDS: readonly SimulatedCrfField[] = [
  {
    fieldKey: "AE.AESER.codelist",
    formName: "Adverse Events (AE)",
    label: "Serious event codelist binding",
    value: "Unbound choice options",
    updatedByProposalId: null,
  },
  {
    fieldKey: "VS.PULSE_WK4.schedule",
    formName: "Vital Signs (VS)",
    label: "Week 4 supine pulse item",
    value: "Not assigned at Visit 4 (Week 4)",
    updatedByProposalId: null,
  },
  {
    fieldKey: "AE.AETOXGR.prompt",
    formName: "Adverse Events (AE)",
    label: "Symptom grading prompt",
    value: "Not collected on DEMO-301 AE form",
    updatedByProposalId: null,
  },
];

function createInitialProposals(): readonly GovernanceProposal[] {
  return [
    {
      id: "prop-det-sd0003",
      title: "Bind AE.AESER to standard No/Yes codelist (C66742)",
      tier: "Deterministic finding",
      needsReview: false,
      baseStudyRevision: 1,
      targetFieldKey: "AE.AESER.codelist",
      formName: "Adverse Events (AE)",
      beforeValue: "Unbound choice options",
      proposedValue: `C66742 (NY, local subset ${CLINICAL_STANDARDS_PROFILE.CT.package})`,
      sourceCitation: `CRF conformance rule SD0003 (${standardCitation("CDASHIG")})`,
      rationale:
        "Choice field AESER has no NCI codelist reference; deterministic linter SD0003 emits a reproducible remediation.",
      assumptions: [
        "AESER collects binary No/Yes serious adverse event status.",
        `Term codes come from the repository's local subset checked against ${controlledTerminologyCitation()}.`,
      ],
      reviewerRole: "Clinical Data Manager",
      diffPreviewed: false,
      status: "pending",
    },
    {
      id: "prop-fact-usdm-vs",
      title: "Schedule supine pulse (PULSE) on Vital Signs at Week 4",
      tier: "Source-backed fact",
      needsReview: false,
      baseStudyRevision: 1,
      targetFieldKey: "VS.PULSE_WK4.schedule",
      formName: "Vital Signs (VS)",
      beforeValue: "Not assigned at Visit 4 (Week 4)",
      proposedValue: `PULSE (beats/min) assigned at Visit 4 per DEMO-301 ${standardCitation("USDM")} schedule`,
      sourceCitation: `DEMO-301 synthetic ${standardCitation("USDM")} activity SOA-V4-VS and ${standardCitation("SDTMIG")} VS domain`,
      rationale:
        "Synthetic DEMO-301 protocol schedule lists Vital Signs at Visit 4 (Week 4), including supine pulse rate in beats/min.",
      assumptions: [
        "Visit 4 corresponds to Week 4 in the DEMO-301 schedule of activities.",
        "Medical and CDM reviewers confirm supine position matches study-specific assessment wording.",
      ],
      reviewerRole: "Clinical Data Manager and Medical Reviewer",
      diffPreviewed: false,
      status: "pending",
    },
    {
      id: "prop-hyp-ae-grade",
      title: "Add 5-point toxicity grade prompt (AETOXGR) to AE form",
      tier: "Model hypothesis",
      needsReview: true,
      baseStudyRevision: 1,
      targetFieldKey: "AE.AETOXGR.prompt",
      formName: "Adverse Events (AE)",
      beforeValue: "Not collected on DEMO-301 AE form",
      proposedValue:
        "Collect 5-point numeric toxicity scale (unverified model suggestion)",
      sourceCitation:
        "No source citation: inferred by model without protocol excerpt or linter rule",
      rationale:
        "Model suggested adding a 5-point toxicity scale alongside standard 3-level severity (AESEV), without a protocol requirement.",
      assumptions: [
        "Hypothesis only: DEMO-301 protocol collects 3-level AESEV (MILD, MODERATE, SEVERE), not a 5-grade scale.",
        "Under provenance controls, an unsourced suggestion is always labelled Model hypothesis / Needs review, never given an invented citation.",
      ],
      reviewerRole: "Medical Reviewer and Standards Lead",
      diffPreviewed: false,
      status: "pending",
    },
  ];
}

/**
 * Builds the initial state for the ADR 0035 and ADR 0067 review simulator.
 *
 * @returns Initial simulator state on `DEMO-301` at revision 1.
 */
export function createInitialReviewSimulatorState(): ReviewSimulatorState {
  return {
    studyId: "DEMO-301",
    studyRevision: 1,
    fields: INITIAL_SIMULATOR_FIELDS,
    proposals: createInitialProposals(),
    reviewLog: [
      {
        step: 1,
        action: "preview",
        proposalId: null,
        revision: 1,
        detail:
          "Loaded DEMO-301 draft at revision r1 with 3 inert proposals. Diff preview is required before any Accept action.",
      },
    ],
    undoSnapshot: null,
    lastBlockedReason: null,
  };
}

/**
 * Opens or toggles the diff and assumptions preview for a proposal, satisfying
 * the ADR 0035 impact-preview gate once rendered.
 */
export function inspectProposalDiff(
  state: ReviewSimulatorState,
  proposalId: string
): ReviewSimulatorState {
  const target = state.proposals.find((item) => item.id === proposalId);
  if (!target) return state;
  const alreadyPreviewed = target.diffPreviewed;
  const nextStep = state.reviewLog.length + 1;
  return {
    ...state,
    lastBlockedReason: null,
    proposals: state.proposals.map((item) =>
      item.id === proposalId ? { ...item, diffPreviewed: true } : item
    ),
    reviewLog: alreadyPreviewed
      ? state.reviewLog
      : [
          ...state.reviewLog,
          {
            step: nextStep,
            action: "preview",
            proposalId,
            revision: state.studyRevision,
            detail: `Rendered semantic diff and assumptions for ${proposalId} (${target.tier}) at revision r${state.studyRevision}.`,
          },
        ],
  };
}

/**
 * Applies a proposal to the simulated DEMO-301 draft only when its diff has
 * been previewed and its `baseStudyRevision` matches the current study revision.
 */
export function acceptGovernanceProposal(
  state: ReviewSimulatorState,
  proposalId: string
): ReviewSimulatorState {
  const target = state.proposals.find((item) => item.id === proposalId);
  if (!target || target.status !== "pending") return state;

  const nextStep = state.reviewLog.length + 1;
  if (!target.diffPreviewed) {
    const reason = `Accept blocked for ${proposalId}: inspect the semantic diff and assumptions preview before accepting.`;
    return {
      ...state,
      lastBlockedReason: reason,
      reviewLog: [
        ...state.reviewLog,
        {
          step: nextStep,
          action: "stale-blocked",
          proposalId,
          revision: state.studyRevision,
          detail: reason,
        },
      ],
    };
  }

  if (target.baseStudyRevision !== state.studyRevision) {
    const reason = `Stale revision blocked for ${proposalId}: proposal was computed on r${target.baseStudyRevision}, but DEMO-301 is at r${state.studyRevision}. Rebase before accepting.`;
    return {
      ...state,
      lastBlockedReason: reason,
      reviewLog: [
        ...state.reviewLog,
        {
          step: nextStep,
          action: "stale-blocked",
          proposalId,
          revision: state.studyRevision,
          detail: reason,
        },
      ],
    };
  }

  const nextRevision = state.studyRevision + 1;
  const snapshot: ProposalUndoSnapshot = {
    acceptedProposalId: proposalId,
    priorRevision: state.studyRevision,
    priorFields: state.fields,
    priorProposals: state.proposals,
  };

  return {
    ...state,
    studyRevision: nextRevision,
    lastBlockedReason: null,
    undoSnapshot: snapshot,
    fields: state.fields.map((field) =>
      field.fieldKey === target.targetFieldKey
        ? {
            ...field,
            value: target.proposedValue,
            updatedByProposalId: proposalId,
          }
        : field
    ),
    proposals: state.proposals.map((item) =>
      item.id === proposalId ? { ...item, status: "accepted" } : item
    ),
    reviewLog: [
      ...state.reviewLog,
      {
        step: nextStep,
        action: "accept",
        proposalId,
        revision: nextRevision,
        detail: `Accepted ${proposalId} (${target.tier}) via ${target.reviewerRole}; DEMO-301 advanced r${state.studyRevision} -> r${nextRevision}.`,
      },
    ],
  };
}

/**
 * Declines a proposal without mutating study fields or revision, recording the
 * rejection in the review log per ADR 0035.
 */
export function rejectGovernanceProposal(
  state: ReviewSimulatorState,
  proposalId: string
): ReviewSimulatorState {
  const target = state.proposals.find((item) => item.id === proposalId);
  if (!target || target.status !== "pending") return state;

  const nextStep = state.reviewLog.length + 1;
  return {
    ...state,
    lastBlockedReason: null,
    proposals: state.proposals.map((item) =>
      item.id === proposalId ? { ...item, status: "rejected" } : item
    ),
    reviewLog: [
      ...state.reviewLog,
      {
        step: nextStep,
        action: "reject",
        proposalId,
        revision: state.studyRevision,
        detail: `Rejected ${proposalId} (${target.tier}); DEMO-301 remains untouched at revision r${state.studyRevision}.`,
      },
    ],
  };
}

/**
 * Reverts the most recently accepted proposal in a single step, restoring the
 * prior study fields and revision counter while preserving unrelated review
 * decisions (ADR 0035, ADR 0067).
 */
export function undoGovernanceProposal(
  state: ReviewSimulatorState
): ReviewSimulatorState {
  if (!state.undoSnapshot) return state;
  const { acceptedProposalId, priorRevision, priorFields, priorProposals } =
    state.undoSnapshot;
  const nextStep = state.reviewLog.length + 1;
  const priorById = new Map(
    priorProposals.map((proposal) => [proposal.id, proposal])
  );

  return {
    ...state,
    studyRevision: priorRevision,
    fields: priorFields,
    proposals: state.proposals.map((proposal) => {
      const prior = priorById.get(proposal.id);
      if (!prior) return proposal;
      if (proposal.id === acceptedProposalId) return prior;

      // A pending proposal rebased after the accept used the reverted fields.
      if (
        proposal.status === "pending" &&
        proposal.baseStudyRevision > priorRevision
      ) {
        return {
          ...proposal,
          baseStudyRevision: prior.baseStudyRevision,
          diffPreviewed: false,
        };
      }
      return proposal;
    }),
    undoSnapshot: null,
    lastBlockedReason: null,
    reviewLog: [
      ...state.reviewLog,
      {
        step: nextStep,
        action: "undo",
        proposalId: acceptedProposalId,
        revision: priorRevision,
        detail: `Reverted ${acceptedProposalId} via single-step undo; restored DEMO-301 revision r${priorRevision}.`,
      },
    ],
  };
}

/**
 * Simulates an out-of-band manual authoring edit on DEMO-301, advancing the
 * study revision so older unaccepted proposals become stale.
 */
export function advanceSimulatedStudyRevision(
  state: ReviewSimulatorState
): ReviewSimulatorState {
  const nextRevision = state.studyRevision + 1;
  const nextStep = state.reviewLog.length + 1;
  return {
    ...state,
    studyRevision: nextRevision,
    undoSnapshot: null,
    lastBlockedReason: `Manual edit saved on DEMO-301 (r${state.studyRevision} -> r${nextRevision}). Pending proposals from earlier revisions are now stale and blocked until rebased.`,
    reviewLog: [
      ...state.reviewLog,
      {
        step: nextStep,
        action: "manual-edit",
        proposalId: null,
        revision: nextRevision,
        detail: `Manual author edit advanced DEMO-301 to revision r${nextRevision}; proposals targeting older revisions require rebase.`,
      },
    ],
  };
}

/**
 * Recomputes a stale pending proposal against the current study revision and
 * resets its diff-preview requirement so the author inspects the fresh diff.
 */
export function rebaseGovernanceProposal(
  state: ReviewSimulatorState,
  proposalId: string
): ReviewSimulatorState {
  const target = state.proposals.find((item) => item.id === proposalId);
  if (
    !target ||
    target.status !== "pending" ||
    target.baseStudyRevision === state.studyRevision
  ) {
    return state;
  }
  const nextStep = state.reviewLog.length + 1;
  return {
    ...state,
    lastBlockedReason: null,
    proposals: state.proposals.map((item) =>
      item.id === proposalId
        ? {
            ...item,
            baseStudyRevision: state.studyRevision,
            diffPreviewed: false,
          }
        : item
    ),
    reviewLog: [
      ...state.reviewLog,
      {
        step: nextStep,
        action: "rebase",
        proposalId,
        revision: state.studyRevision,
        detail: `Rebased ${proposalId} onto revision r${state.studyRevision}; inspect the refreshed diff preview before accepting.`,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Section 4B: Fictional AI Vendor Scorecard (wrapping @/lib/clinical-platform)
// ---------------------------------------------------------------------------

export type {
  StrategyCriterion,
  StrategyScenario,
  StrategyScore,
  StrategyVendor,
};

/** One sensitivity perturbation row returned by `evaluateAiVendorScorecard`. */
export interface VendorSensitivityItem {
  readonly label: string;
  readonly winner: string | null;
  readonly changed: boolean;
}

/** Combined ranking and sensitivity result for fictional AI vendors. */
export interface AiVendorScorecardResult {
  readonly rankings: readonly StrategyScore[];
  readonly sensitivity: readonly VendorSensitivityItem[];
}

export const DEFAULT_AI_VENDOR_CRITERIA: readonly StrategyCriterion[] = [
  {
    id: "humanReview",
    label: "Human review and diff gate",
    group: "Oversight",
    weight: 4,
  },
  {
    id: "provenance",
    label: "Source provenance and citations",
    group: "Assurance",
    weight: 4,
  },
  {
    id: "cdiscLint",
    label: "Deterministic CDISC rule parity",
    group: "Standards",
    weight: 4,
  },
  {
    id: "privacy",
    label: "Tenant and retention boundary",
    group: "Privacy",
    weight: 3,
  },
  {
    id: "auditTrail",
    label: "Part 11-style audit log support",
    group: "Assurance",
    weight: 3,
  },
  {
    id: "portability",
    label: "Exit portability and cost cap",
    group: "Continuity",
    weight: 4,
  },
];

export const FICTIONAL_AI_VENDORS: readonly StrategyVendor[] = [
  {
    id: "fictional-alder",
    name: "Fictional Alder Clinical",
    ratings: {
      humanReview: 5,
      provenance: 5,
      cdiscLint: 4,
      privacy: 5,
      auditTrail: 4,
      portability: 3,
    },
  },
  {
    id: "fictional-beacon",
    name: "Fictional Beacon Studio",
    ratings: {
      humanReview: 4,
      provenance: 4,
      cdiscLint: 5,
      privacy: 4,
      auditTrail: 4,
      portability: 5,
    },
  },
  {
    id: "fictional-juniper",
    name: "Fictional Juniper Mapping",
    ratings: {
      humanReview: 4,
      provenance: 3,
      cdiscLint: 4,
      privacy: 3,
      auditTrail: 5,
      portability: 3,
    },
  },
  {
    id: "fictional-cobalt",
    name: "Fictional Cobalt Assist",
    ratings: {
      humanReview: 2,
      provenance: 2,
      cdiscLint: 3,
      privacy: 2,
      auditTrail: 2,
      portability: 4,
    },
  },
];

export const DEFAULT_AI_VENDOR_SCENARIO: StrategyScenario = {
  criteria: DEFAULT_AI_VENDOR_CRITERIA.map((criterion) => ({ ...criterion })),
  vendors: FICTIONAL_AI_VENDORS.map((vendor) => ({
    ...vendor,
    ratings: { ...vendor.ratings },
  })),
};

/**
 * Evaluates fictional clinical AI vendors and +-25% single-criterion weight
 * perturbations through `@/lib/clinical-platform`.
 *
 * @param weights - Criterion weights keyed by criterion id.
 * @returns Ranked fictional vendor scores and sensitivity table.
 */
export function evaluateAiVendorScorecard(
  weights: Readonly<Record<string, number>>
): AiVendorScorecardResult {
  const scenario: StrategyScenario = {
    criteria: DEFAULT_AI_VENDOR_CRITERIA.map((criterion) => ({
      ...criterion,
      weight: weights[criterion.id] ?? criterion.weight,
    })),
    vendors: FICTIONAL_AI_VENDORS.map((vendor) => ({
      ...vendor,
      ratings: { ...vendor.ratings },
    })),
  };

  return {
    rankings: scoreVendors(scenario),
    sensitivity: sensitivity(scenario, 0.25),
  };
}
