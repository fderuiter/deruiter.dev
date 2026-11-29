/**
 * Capability metadata and the export decision for code export (ticket #4012,
 * RND-CODE-001, step 5; dynamic mode from ticket #4013, RND-CODE-003,
 * RND-CODE-004). Kept apart from the renderers so the work
 * area can show what each language and mode supports, and why a choice is
 * unavailable, without loading the generators.
 */

import type { RandomizationRequest } from "../../../types";
import {
  decideRandomizationExport,
  type RandomizationDisclosureMetadata,
} from "../../disclosure/policy";
import type {
  RandomizationExportInput,
  RandomizationExportRefusal,
} from "../export-data";

/** Base name of every primary script; companions import it by this name. */
export const CODE_SCRIPT_BASENAME = "randomization_schedule";

/** The languages a script can be written in. */
export const RANDOMIZATION_CODE_LANGUAGES = [
  "python",
  "r",
  "sas",
  "stata",
] as const;

/** One script language. */
export type RandomizationCodeLanguage =
  (typeof RANDOMIZATION_CODE_LANGUAGES)[number];

/** The generation modes. Dynamic and both are qualified per language. */
export const RANDOMIZATION_CODE_MODES = ["static", "dynamic", "both"] as const;

/** One generation mode. */
export type RandomizationCodeMode = (typeof RANDOMIZATION_CODE_MODES)[number];

/** Longest text value SAS can hold in one character variable, in bytes. */
export const MAX_SAS_VALUE_BYTES = 32_767;

/**
 * What the repository has checked for a language's static script:
 * `executed-when-runtime-present` means the test harness runs the script
 * and its companion whenever that runtime is installed; `syntax-only`
 * means the structure is tested but the licensed runtime never ran it.
 */
export type RandomizationCodeEvidence =
  "executed-when-runtime-present" | "syntax-only";

/**
 * Whether a dynamic or combined mode is offered for a language. An offered
 * mode still applies only to plans that pass `checkDynamicPlanSupport`, and
 * only when the engine reproduces the artifact exactly.
 */
export type RandomizationCodeModeStatus =
  | {
      readonly available: true;
      readonly evidence: RandomizationCodeEvidence;
      readonly scope: string;
    }
  | { readonly available: false; readonly reason: string };

/** Capability metadata for one language (RND-CODE-001, step 5). */
export interface RandomizationCodeCapability {
  readonly language: RandomizationCodeLanguage;
  readonly label: string;
  readonly extension: string;
  readonly runtime: string;
  readonly dependencies: string;
  readonly scriptFile: string;
  readonly companionFile: string;
  readonly runCommand: string;
  readonly testCommand: string;
  readonly modes: {
    readonly static: {
      readonly available: true;
      readonly evidence: RandomizationCodeEvidence;
      readonly scope: string;
    };
    readonly dynamic: RandomizationCodeModeStatus;
    readonly both: RandomizationCodeModeStatus;
  };
  readonly limitations: readonly string[];
}

const DYNAMIC_REASON =
  "A dynamic script for this language is not qualified: no runtime evidence shows it reproduces the engine.";
const BOTH_REASON =
  "A static and dynamic package needs a qualified dynamic script for this language.";
const STATIC_SCOPE =
  "Every valid generated artifact, block or minimization, as literal rows.";
const DYNAMIC_SCOPE =
  "Permuted-block plans with a random-pool default rule, no site or intersection overrides, no usage limits, and manual or proportional caps, when the engine reproduces the artifact exactly.";
const BOTH_SCOPE = `The static script and the dynamic script together. ${DYNAMIC_SCOPE}`;

function capability(
  language: RandomizationCodeLanguage,
  details: Omit<
    RandomizationCodeCapability,
    "language" | "modes" | "scriptFile" | "companionFile"
  > & {
    readonly evidence: RandomizationCodeEvidence;
    /** Set when the repository executes this language's dynamic script. */
    readonly dynamicEvidence?: RandomizationCodeEvidence;
  }
): RandomizationCodeCapability {
  const { evidence, dynamicEvidence, ...rest } = details;
  return Object.freeze({
    language,
    ...rest,
    scriptFile: `${CODE_SCRIPT_BASENAME}.${details.extension}`,
    companionFile: `test_randomization.${details.extension}`,
    modes: {
      static: { available: true as const, evidence, scope: STATIC_SCOPE },
      dynamic: dynamicEvidence
        ? {
            available: true as const,
            evidence: dynamicEvidence,
            scope: DYNAMIC_SCOPE,
          }
        : { available: false as const, reason: DYNAMIC_REASON },
      both: dynamicEvidence
        ? {
            available: true as const,
            evidence: dynamicEvidence,
            scope: BOTH_SCOPE,
          }
        : { available: false as const, reason: BOTH_REASON },
    },
  });
}

/** Capability metadata for every language, in display order. */
export const RANDOMIZATION_CODE_CAPABILITIES: Readonly<
  Record<RandomizationCodeLanguage, RandomizationCodeCapability>
> = Object.freeze({
  python: capability("python", {
    label: "Python",
    extension: "py",
    runtime: "Python 3.8 or later",
    dependencies: "Standard library only",
    runCommand: "python3 randomization_schedule.py output.csv",
    testCommand: "python3 test_randomization.py",
    evidence: "executed-when-runtime-present",
    dynamicEvidence: "executed-when-runtime-present",
    limitations: [],
  }),
  r: capability("r", {
    label: "R",
    extension: "R",
    runtime: "R 4.0 or later",
    dependencies: "Base R only",
    runCommand:
      'Rscript -e \'source("randomization_schedule.R", encoding = "UTF-8")\'',
    testCommand: "Rscript test_randomization.R",
    evidence: "executed-when-runtime-present",
    dynamicEvidence: "executed-when-runtime-present",
    limitations: [],
  }),
  sas: capability("sas", {
    label: "SAS",
    extension: "sas",
    runtime: "SAS 9.4 with a UTF-8 session encoding",
    dependencies: "Base SAS",
    runCommand: "sas -encoding utf8 -sysin randomization_schedule.sas",
    testCommand: "sas -encoding utf8 -sysin test_randomization.sas",
    evidence: "syntax-only",
    limitations: [
      "SAS was not run on this script; only its structure is tested.",
      "SAS ignores trailing blanks, so a value that ends in spaces compares without them.",
      "The companion's DSD reader can't read a value that holds a line break.",
    ],
  }),
  stata: capability("stata", {
    label: "Stata",
    extension: "do",
    runtime: "Stata 16 or later",
    dependencies: "None",
    runCommand: 'do "randomization_schedule.do"',
    testCommand: 'do "test_randomization.do"',
    evidence: "syntax-only",
    limitations: [
      "Stata was not run on this script; only its structure is tested.",
      "The factor, level, arm and site code lists are in manifest.json, not in the do-file.",
    ],
  }),
});

/** Why a code export was refused. */
export type RandomizationCodeRefusal =
  | RandomizationExportRefusal
  | "UNKNOWN_CODE_LANGUAGE"
  | "CODE_MODE_NOT_QUALIFIED"
  | "DYNAMIC_PLAN_UNSUPPORTED"
  | "ARTIFACT_NOT_REPRODUCIBLE"
  | "UNREPRESENTABLE_TEXT"
  | "VALUE_TOO_LONG_FOR_SAS";

/** Everything one code export is built from. */
export interface RandomizationCodeInput extends RandomizationExportInput {
  readonly language: RandomizationCodeLanguage;
  readonly mode: RandomizationCodeMode;
}

/** Why a plan can't have a dynamic script (RND-CODE-003, RND-CODE-004). */
export type RandomizationDynamicPlanIssue =
  | "METHOD_NOT_BLOCK"
  | "MARGINAL_CAPS"
  | "FIXED_SEQUENCE_RULE"
  | "SOFT_USAGE_LIMITS"
  | "SITE_OVERRIDES"
  | "INTERSECTION_OVERRIDES";

/** Plain-language reasons for each dynamic plan issue. */
export const RANDOMIZATION_DYNAMIC_PLAN_ISSUE_TEXT: Readonly<
  Record<RandomizationDynamicPlanIssue, string>
> = Object.freeze({
  METHOD_NOT_BLOCK: "Minimization plans are exported as static scripts only.",
  MARGINAL_CAPS:
    "Marginal (factor-level) caps have no dynamic script; use manual or proportional caps.",
  FIXED_SEQUENCE_RULE:
    "A fixed block-size sequence has no dynamic script; use a random pool.",
  SOFT_USAGE_LIMITS: "Block-size usage limits have no dynamic script.",
  SITE_OVERRIDES: "Site block-size overrides have no dynamic script.",
  INTERSECTION_OVERRIDES:
    "Stratum block-size overrides have no dynamic script.",
});

/**
 * The plan shapes a dynamic script supports (RND-CODE-003): a BLOCK plan
 * with manual or proportional caps whose default rule is a random pool,
 * with no usage limits and no site or intersection overrides. Returns
 * every issue, in a fixed order, or an empty list when supported.
 * Minimization is never supported (RND-CODE-004).
 */
export function checkDynamicPlanSupport(
  request: RandomizationRequest
): readonly RandomizationDynamicPlanIssue[] {
  if (request.method !== "BLOCK") return ["METHOD_NOT_BLOCK"];
  const issues: RandomizationDynamicPlanIssue[] = [];
  const settings = request.blockSettings;
  if (request.caps.strategy === "marginal") issues.push("MARGINAL_CAPS");
  if (settings.defaultRule.mode !== "random-pool") {
    issues.push("FIXED_SEQUENCE_RULE");
  }
  if ((settings.defaultRule.softUsageLimits ?? []).length > 0) {
    issues.push("SOFT_USAGE_LIMITS");
  }
  if ((settings.siteOverrides ?? []).length > 0) issues.push("SITE_OVERRIDES");
  if ((settings.intersectionOverrides ?? []).length > 0) {
    issues.push("INTERSECTION_OVERRIDES");
  }
  return issues;
}

/**
 * The single decision for a code export, before anything is generated: a
 * known language, a mode qualified for it, for a dynamic or combined mode
 * a supported plan, and the export gate for executable code (full
 * disclosure, its acknowledgement and the use notice). A dynamic or
 * combined mode is refused when no plan is given, so no caller can skip
 * the plan check.
 */
export function decideRandomizationCodeExport(input: {
  readonly language: string;
  readonly mode: string;
  readonly gate: RandomizationExportInput["gate"];
  readonly request?: RandomizationRequest;
}):
  | {
      readonly allowed: true;
      readonly metadata: RandomizationDisclosureMetadata;
    }
  | { readonly allowed: false; readonly code: RandomizationCodeRefusal } {
  if (
    !(RANDOMIZATION_CODE_LANGUAGES as readonly string[]).includes(
      input.language
    )
  ) {
    return { allowed: false, code: "UNKNOWN_CODE_LANGUAGE" };
  }
  if (input.mode !== "static") {
    if (input.mode !== "dynamic" && input.mode !== "both") {
      return { allowed: false, code: "CODE_MODE_NOT_QUALIFIED" };
    }
    const cap =
      RANDOMIZATION_CODE_CAPABILITIES[
        input.language as RandomizationCodeLanguage
      ];
    if (!cap.modes[input.mode].available) {
      return { allowed: false, code: "CODE_MODE_NOT_QUALIFIED" };
    }
    if (!input.request || checkDynamicPlanSupport(input.request).length > 0) {
      return { allowed: false, code: "DYNAMIC_PLAN_UNSUPPORTED" };
    }
  }
  return decideRandomizationExport({ kind: "executable-code", ...input.gate });
}
