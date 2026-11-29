/**
 * Code export: capability metadata, the export decision, the prepared
 * script with its companions, and the deterministic ZIP package (ticket #4012,
 * RND-CODE-001 to RND-CODE-012; dynamic mode from ticket #4013).
 *
 * A static script is serialization: it holds the reviewed rows as literal
 * data and doesn't replicate the engine, so it never claims MT19937
 * parity. A dynamic script recomputes the rows from the seed; it is offered
 * only for languages whose dynamic script the repository executes, only
 * for supported block plans, and only when the engine reproduces the
 * artifact exactly. Anything else is refused here as well as in the UI.
 */

import type { RandomizationArtifact } from "../../../types";
import { sha256Utf8Hex } from "../../engines/sha256";
import { canonicalizeAuditValue } from "../../integrity/canonical-digest";
import type { RandomizationDisclosureMetadata } from "../../disclosure/policy";
import {
  RANDOMIZATION_EXPORT_USE_STATEMENT,
  computeRandomizationExportIdentities,
  randomizationExportFilename,
  type RandomizationExportIdentities,
  type RandomizationExportStudy,
} from "../export-data";
import {
  MAX_SAS_VALUE_BYTES,
  RANDOMIZATION_CODE_CAPABILITIES,
  decideRandomizationCodeExport,
  type RandomizationCodeCapability,
  type RandomizationCodeInput,
  type RandomizationCodeLanguage,
  type RandomizationCodeMode,
  type RandomizationCodeRefusal,
} from "./capabilities";
import { buildDynamicBlockPlan, type DynamicBlockPlan } from "./dynamic-plan";
import {
  DYNAMIC_PYTHON_COMPANION_FILE,
  DYNAMIC_PYTHON_SCRIPT_FILE,
  RANDOMIZATION_DYNAMIC_GENERATOR_VERSION,
  renderDynamicPython,
} from "./dynamic-python";
import {
  DYNAMIC_R_COMPANION_FILE,
  DYNAMIC_R_SCRIPT_FILE,
  renderDynamicR,
} from "./dynamic-r";
import {
  RANDOMIZATION_CODE_GENERATOR_VERSION,
  renderPython,
  renderR,
  renderSas,
  renderStata,
  type CodeRenderInput,
  type RenderedCode,
} from "./render";
import {
  buildCodeTable,
  buildTestDataCsv,
  checkCodeTableText,
  type CodeFactorMapping,
  type CodeTableColumn,
} from "./table";

/** Internal identifier of the package manifest layout. */
export const RANDOMIZATION_CODE_MANIFEST_FORMAT_ID =
  "deruiter.dev/randomization-code-package" as const;

/** One file of a code package. */
export interface RandomizationCodeFile {
  readonly path: string;
  readonly role:
    | "script"
    | "companion-test"
    | "dynamic-script"
    | "dynamic-companion-test"
    | "test-data"
    | "readme";
  readonly content: string;
}

/** The manifest written into every code package (RND-CODE-007). */
export interface RandomizationCodeManifest {
  readonly internalFormatId: typeof RANDOMIZATION_CODE_MANIFEST_FORMAT_ID;
  readonly generatorVersion: typeof RANDOMIZATION_CODE_GENERATOR_VERSION;
  readonly language: RandomizationCodeLanguage;
  readonly mode: RandomizationCodeMode;
  /** Present when the package holds a static script. */
  readonly staticNote?: string;
  /** Present when the package holds a dynamic script (RND-CODE-009). */
  readonly dynamic?: {
    readonly generatorVersion: typeof RANDOMIZATION_DYNAMIC_GENERATOR_VERSION;
    readonly note: string;
    readonly scope: string;
    readonly sequenceEquivalence: string;
    readonly prngVectors: {
      readonly allocation: readonly number[];
      readonly identifier: readonly number[];
    };
  };
  readonly capability: RandomizationCodeCapability;
  readonly identities: RandomizationExportIdentities;
  readonly plan: {
    readonly id: string;
    readonly name: string;
    readonly method: string;
    readonly seedSource: string;
  };
  readonly study: RandomizationExportStudy &
    RandomizationArtifact["provenance"]["study"];
  readonly disclosure: RandomizationDisclosureMetadata;
  readonly rowCount: number;
  readonly columns: readonly CodeTableColumn[];
  readonly factors: readonly CodeFactorMapping[];
  readonly arms: readonly { readonly code: string; readonly label: string }[];
  readonly sites: readonly { readonly code: string; readonly label: string }[];
  readonly files: readonly {
    readonly path: string;
    readonly role: RandomizationCodeFile["role"];
    readonly sha256: string;
  }[];
  readonly use: string;
}

/** A prepared code export, or the reason it was refused. */
export type PreparedRandomizationCode =
  | {
      readonly allowed: true;
      readonly language: RandomizationCodeLanguage;
      readonly mode: RandomizationCodeMode;
      /** The primary script, the dynamic one when there is one. The preview, the clipboard and the ZIP hold these exact characters. */
      readonly script: string;
      readonly scriptFile: string;
      readonly files: readonly RandomizationCodeFile[];
      readonly manifest: RandomizationCodeManifest;
      readonly packageFilename: string;
      readonly disclosure: RandomizationDisclosureMetadata;
    }
  | {
      readonly allowed: false;
      readonly code: RandomizationCodeRefusal;
    };

/** Dynamic renderers, for the languages with a qualified dynamic script. */
const DYNAMIC_RENDERERS: Partial<
  Record<
    RandomizationCodeLanguage,
    {
      readonly scriptFile: string;
      readonly companionFile: string;
      readonly run: string;
      readonly test: string;
      readonly render: typeof renderDynamicPython;
    }
  >
> = {
  python: {
    scriptFile: DYNAMIC_PYTHON_SCRIPT_FILE,
    companionFile: DYNAMIC_PYTHON_COMPANION_FILE,
    run: `python3 ${DYNAMIC_PYTHON_SCRIPT_FILE} output.csv`,
    test: `python3 ${DYNAMIC_PYTHON_COMPANION_FILE}`,
    render: renderDynamicPython,
  },
  r: {
    scriptFile: DYNAMIC_R_SCRIPT_FILE,
    companionFile: DYNAMIC_R_COMPANION_FILE,
    run: `Rscript ${DYNAMIC_R_SCRIPT_FILE} output.csv`,
    test: `Rscript ${DYNAMIC_R_COMPANION_FILE}`,
    render: renderDynamicR,
  },
};

const RENDERERS: Record<
  RandomizationCodeLanguage,
  (input: CodeRenderInput) => RenderedCode
> = {
  python: renderPython,
  r: renderR,
  sas: renderSas,
  stata: renderStata,
};

const DYNAMIC_NOTE =
  "Dynamic mode: the script recomputes the rows from the seed with a fresh implementation of the engine contract and checks 100 values of each MT19937 stream first. The repository's tests run it whenever the runtime is installed and compare its CSV with test_data.csv byte for byte.";

const SEQUENCE_EQUIVALENCE =
  "The CSV the dynamic script writes equals test_data.csv byte for byte, in the same row order. The bytes of the script itself and any time stamps are not part of the comparison.";

const STATIC_NOTE =
  "Static mode: the script holds the reviewed rows of this artifact as literal data. It does not re-implement the randomization engine, so it shows nothing about independent reproduction of the MT19937 sequence.";

const MODE_TITLE: Record<RandomizationCodeMode, string> = {
  static: "static",
  dynamic: "dynamic",
  both: "static and dynamic",
};

function readme(
  cap: RandomizationCodeCapability,
  mode: RandomizationCodeMode,
  files: readonly RandomizationCodeFile[],
  rows: number
): string {
  const hasStatic = mode !== "dynamic";
  const hasDynamic = mode !== "static";
  const names = [
    ...files.map((file) => file.path),
    "README.txt",
    "manifest.json",
  ];
  return [
    `Randomization schedule, ${MODE_TITLE[mode]} ${cap.label} package`,
    "",
    `Files: ${names.join(", ")}`,
    `Runtime: ${cap.runtime}. Dependencies: ${cap.dependencies}.`,
    ...(hasStatic
      ? [`Run: ${cap.runCommand}`, `Test: ${cap.testCommand}`]
      : []),
    ...(hasDynamic
      ? [
          `Run: ${DYNAMIC_RENDERERS[cap.language]?.run ?? ""}`,
          `Test: ${DYNAMIC_RENDERERS[cap.language]?.test ?? ""}`,
        ]
      : []),
    "",
    `test_data.csv holds the ${rows} reviewed rows exactly, in generated order.`,
    ...(hasStatic
      ? [
          "The static companion test checks the row count and every column of every row.",
          cap.modes.static.evidence === "syntax-only"
            ? `${cap.label} was not run on this package; only its structure is tested.`
            : `The repository's tests run this package whenever ${cap.label} is installed.`,
          "",
          STATIC_NOTE,
        ]
      : []),
    ...(hasDynamic ? ["", DYNAMIC_NOTE, "", SEQUENCE_EQUIVALENCE] : []),
    "",
    RANDOMIZATION_EXPORT_USE_STATEMENT,
    "",
  ].join("\r\n");
}

/**
 * Builds the script, its companion test, the exact fixture and the
 * manifest for one language, after the export decision. Nothing is
 * regenerated: every row comes from the artifact.
 */
export function prepareRandomizationCode(
  input: RandomizationCodeInput
): PreparedRandomizationCode {
  const decision = decideRandomizationCodeExport({
    language: input.language,
    mode: input.mode,
    gate: input.gate,
    request: input.artifact.request,
  });
  if (!decision.allowed) return { allowed: false, code: decision.code };
  const { artifact, study, language, mode } = input;
  const table = buildCodeTable(artifact);
  const text = checkCodeTableText(table);
  if (!text.representable) {
    return { allowed: false, code: "UNREPRESENTABLE_TEXT" };
  }
  if (language === "sas" && text.longestUtf8Bytes > MAX_SAS_VALUE_BYTES) {
    return { allowed: false, code: "VALUE_TOO_LONG_FOR_SAS" };
  }
  let dynamicPlan: DynamicBlockPlan | null = null;
  if (mode !== "static") {
    const built = buildDynamicBlockPlan(artifact);
    if (!built.ok) return { allowed: false, code: built.code };
    dynamicPlan = built.plan;
  }
  const identities = computeRandomizationExportIdentities(artifact);
  const cap = RANDOMIZATION_CODE_CAPABILITIES[language];
  const files: RandomizationCodeFile[] = [];
  if (mode !== "dynamic") {
    const rendered = RENDERERS[language]({
      artifact,
      table,
      planDigest: identities.planDigest,
      longestUtf8Bytes: text.longestUtf8Bytes,
    });
    files.push(
      { path: cap.scriptFile, role: "script", content: rendered.script },
      {
        path: cap.companionFile,
        role: "companion-test",
        content: rendered.companion,
      }
    );
  }
  if (dynamicPlan) {
    const dynamic = DYNAMIC_RENDERERS[language];
    if (!dynamic) return { allowed: false, code: "CODE_MODE_NOT_QUALIFIED" };
    const rendered = dynamic.render({
      artifact,
      table,
      planDigest: identities.planDigest,
      plan: dynamicPlan,
    });
    files.push(
      {
        path: dynamic.scriptFile,
        role: "dynamic-script",
        content: rendered.script,
      },
      {
        path: dynamic.companionFile,
        role: "dynamic-companion-test",
        content: rendered.companion,
      }
    );
  }
  files.push({
    path: "test_data.csv",
    role: "test-data",
    content: buildTestDataCsv(table),
  });
  files.push({
    path: "README.txt",
    role: "readme",
    content: readme(cap, mode, files, table.rows.length),
  });
  const primary =
    files.find((file) => file.role === "dynamic-script") ?? files[0];
  const manifest: RandomizationCodeManifest = {
    internalFormatId: RANDOMIZATION_CODE_MANIFEST_FORMAT_ID,
    generatorVersion: RANDOMIZATION_CODE_GENERATOR_VERSION,
    language,
    mode,
    ...(mode !== "dynamic" ? { staticNote: STATIC_NOTE } : {}),
    ...(dynamicPlan
      ? {
          dynamic: {
            generatorVersion: RANDOMIZATION_DYNAMIC_GENERATOR_VERSION,
            note: DYNAMIC_NOTE,
            scope: cap.modes.dynamic.available ? cap.modes.dynamic.scope : "",
            sequenceEquivalence: SEQUENCE_EQUIVALENCE,
            prngVectors: {
              allocation: dynamicPlan.allocationVector,
              identifier: dynamicPlan.identifierVector,
            },
          },
        }
      : {}),
    capability: cap,
    identities,
    plan: {
      id: artifact.request.id,
      name: artifact.request.name,
      method: artifact.request.method,
      seedSource: artifact.request.seed.source,
    },
    study: {
      protocolId: study.protocolId,
      studyName: study.studyName,
      phase: study.phase,
      ...artifact.provenance.study,
    },
    disclosure: decision.metadata,
    rowCount: table.rows.length,
    columns: table.columns,
    factors: table.factors,
    arms: table.arms,
    sites: table.sites,
    files: files.map((file) => ({
      path: file.path,
      role: file.role,
      sha256: sha256Utf8Hex(file.content),
    })),
    use: RANDOMIZATION_EXPORT_USE_STATEMENT,
  };
  return {
    allowed: true,
    language,
    mode,
    script: primary.content,
    scriptFile: primary.path,
    files,
    manifest,
    packageFilename: randomizationExportFilename(
      artifact,
      mode === "static"
        ? `code-${language}`
        : `code-${language as "python" | "r"}-${mode}`,
      decision.metadata
    ),
    disclosure: decision.metadata,
  };
}

/** The ZIP package, or the reason it was refused. */
export type PreparedRandomizationCodePackage =
  | {
      readonly allowed: true;
      readonly filename: string;
      readonly mimeType: "application/zip";
      readonly content: Uint8Array<ArrayBuffer>;
      readonly prepared: Extract<PreparedRandomizationCode, { allowed: true }>;
    }
  | { readonly allowed: false; readonly code: RandomizationCodeRefusal };

/**
 * The companion ZIP (RND-CODE-007): the script, its companion test,
 * test_data.csv, README.txt and manifest.json, with exact file names and
 * entry dates set to the artifact's generation time, so the same artifact
 * always packs to the same bytes. JSZip is imported on demand.
 */
export async function prepareRandomizationCodePackage(
  input: RandomizationCodeInput
): Promise<PreparedRandomizationCodePackage> {
  const prepared = prepareRandomizationCode(input);
  if (!prepared.allowed) return prepared;
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const options = {
    date: new Date(input.artifact.provenance.generatedAtIso),
    createFolders: false,
  };
  for (const file of prepared.files) zip.file(file.path, file.content, options);
  zip.file(
    "manifest.json",
    `${JSON.stringify(JSON.parse(canonicalizeAuditValue(prepared.manifest)), null, 2)}\n`,
    options
  );
  const generated = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    mimeType: "application/zip",
  });
  return {
    allowed: true,
    filename: prepared.packageFilename,
    mimeType: "application/zip",
    content: new Uint8Array(generated),
    prepared,
  };
}
