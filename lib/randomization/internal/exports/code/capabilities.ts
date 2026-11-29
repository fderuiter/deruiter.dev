/**
 * Capability metadata and the export decision for static code export
 * (ticket #4012, RND-CODE-001, step 5). Kept apart from the renderers so
 * the work area can show what each language and mode supports, and why a
 * choice is unavailable, without loading the generators.
 */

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

/** The generation modes, of which only static is qualified. */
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
    readonly dynamic: { readonly available: false; readonly reason: string };
    readonly both: { readonly available: false; readonly reason: string };
  };
  readonly limitations: readonly string[];
}

const DYNAMIC_REASON =
  "Dynamic scripts that recompute the schedule are not qualified yet: no runtime evidence shows they reproduce the engine.";
const BOTH_REASON =
  "A static and dynamic bundle needs a qualified dynamic script, which doesn't exist yet.";
const STATIC_SCOPE =
  "Every valid generated artifact, block or minimization, as literal rows.";

function capability(
  language: RandomizationCodeLanguage,
  details: Omit<
    RandomizationCodeCapability,
    "language" | "modes" | "scriptFile" | "companionFile"
  > & { readonly evidence: RandomizationCodeEvidence }
): RandomizationCodeCapability {
  const { evidence, ...rest } = details;
  return Object.freeze({
    language,
    ...rest,
    scriptFile: `${CODE_SCRIPT_BASENAME}.${details.extension}`,
    companionFile: `test_randomization.${details.extension}`,
    modes: {
      static: { available: true as const, evidence, scope: STATIC_SCOPE },
      dynamic: { available: false as const, reason: DYNAMIC_REASON },
      both: { available: false as const, reason: BOTH_REASON },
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
  | "UNREPRESENTABLE_TEXT"
  | "VALUE_TOO_LONG_FOR_SAS";

/** Everything one code export is built from. */
export interface RandomizationCodeInput extends RandomizationExportInput {
  readonly language: RandomizationCodeLanguage;
  readonly mode: RandomizationCodeMode;
}

/**
 * The single decision for a code export, before anything is generated: a
 * known language, the static mode, and the export gate for executable
 * code (full disclosure, its acknowledgement and the use notice).
 */
export function decideRandomizationCodeExport(input: {
  readonly language: string;
  readonly mode: string;
  readonly gate: RandomizationExportInput["gate"];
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
    return { allowed: false, code: "CODE_MODE_NOT_QUALIFIED" };
  }
  return decideRandomizationExport({ kind: "executable-code", ...input.gate });
}
