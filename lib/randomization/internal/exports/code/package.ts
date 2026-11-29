/**
 * Static code export: capability metadata, the export decision, the
 * prepared script with its companions, and the deterministic ZIP package
 * (ticket #4012, RND-CODE-001 to RND-CODE-012).
 *
 * Only STATIC mode is offered. A static script is serialization: it holds
 * the reviewed rows as literal data and doesn't replicate the engine, so
 * it never claims MT19937 parity. DYNAMIC and BOTH stay unavailable until a
 * dynamic qualification ticket supplies runtime evidence, and asking for
 * them is refused here as well as in the UI.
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
  type RandomizationCodeRefusal,
} from "./capabilities";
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
  readonly role: "script" | "companion-test" | "test-data" | "readme";
  readonly content: string;
}

/** The manifest written into every code package (RND-CODE-007). */
export interface RandomizationCodeManifest {
  readonly internalFormatId: typeof RANDOMIZATION_CODE_MANIFEST_FORMAT_ID;
  readonly generatorVersion: typeof RANDOMIZATION_CODE_GENERATOR_VERSION;
  readonly language: RandomizationCodeLanguage;
  readonly mode: "static";
  readonly staticNote: string;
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
      readonly mode: "static";
      /** The primary script: the preview, the clipboard and the ZIP hold these exact characters. */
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

const RENDERERS: Record<
  RandomizationCodeLanguage,
  (input: CodeRenderInput) => RenderedCode
> = {
  python: renderPython,
  r: renderR,
  sas: renderSas,
  stata: renderStata,
};

const STATIC_NOTE =
  "Static mode: the script holds the reviewed rows of this artifact as literal data. It does not re-implement the randomization engine, so it shows nothing about independent reproduction of the MT19937 sequence.";

function readme(cap: RandomizationCodeCapability, rows: number): string {
  return [
    `Randomization schedule, static ${cap.label} package`,
    "",
    `Files: ${cap.scriptFile}, ${cap.companionFile}, test_data.csv, manifest.json`,
    `Runtime: ${cap.runtime}. Dependencies: ${cap.dependencies}.`,
    `Run: ${cap.runCommand}`,
    `Test: ${cap.testCommand}`,
    "",
    `test_data.csv holds the ${rows} reviewed rows exactly, in generated order. The`,
    "companion test checks the row count and every column of every row.",
    cap.modes.static.evidence === "syntax-only"
      ? `${cap.label} was not run on this package; only its structure is tested.`
      : `The repository's tests run this package whenever ${cap.label} is installed.`,
    "",
    STATIC_NOTE,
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
  const decision = decideRandomizationCodeExport(input);
  if (!decision.allowed) return { allowed: false, code: decision.code };
  const { artifact, study, language } = input;
  const table = buildCodeTable(artifact);
  const text = checkCodeTableText(table);
  if (!text.representable) {
    return { allowed: false, code: "UNREPRESENTABLE_TEXT" };
  }
  if (language === "sas" && text.longestUtf8Bytes > MAX_SAS_VALUE_BYTES) {
    return { allowed: false, code: "VALUE_TOO_LONG_FOR_SAS" };
  }
  const identities = computeRandomizationExportIdentities(artifact);
  const rendered = RENDERERS[language]({
    artifact,
    table,
    planDigest: identities.planDigest,
    longestUtf8Bytes: text.longestUtf8Bytes,
  });
  const cap = RANDOMIZATION_CODE_CAPABILITIES[language];
  const files: RandomizationCodeFile[] = [
    { path: cap.scriptFile, role: "script", content: rendered.script },
    {
      path: cap.companionFile,
      role: "companion-test",
      content: rendered.companion,
    },
    {
      path: "test_data.csv",
      role: "test-data",
      content: buildTestDataCsv(table),
    },
    {
      path: "README.txt",
      role: "readme",
      content: readme(cap, table.rows.length),
    },
  ];
  const manifest: RandomizationCodeManifest = {
    internalFormatId: RANDOMIZATION_CODE_MANIFEST_FORMAT_ID,
    generatorVersion: RANDOMIZATION_CODE_GENERATOR_VERSION,
    language,
    mode: "static",
    staticNote: STATIC_NOTE,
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
    mode: "static",
    script: rendered.script,
    scriptFile: cap.scriptFile,
    files,
    manifest,
    packageFilename: randomizationExportFilename(
      artifact,
      `code-${language}`,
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
