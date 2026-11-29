/**
 * One ZIP with every export format the gate allows for an artifact
 * (ticket #4176): the CSV schedule, the interchange JSON, the validation manifest,
 * the workbook, the PDF report and the static Python code package.
 *
 * Each file is built by its own exporter after its own gate check, so the
 * bundle can't hold anything a single download couldn't. A masked
 * presentation gets the masked files only; the allocation-sensitive ones
 * are listed in `bundle-index.json` as left out, with the refusal code.
 * Scripts come from the structured table in `./code`, never from free
 * text, so no plan, algorithm or disclosure field reaches code or a
 * comment. The ZIP entry dates are the artifact's generation time, so the
 * same artifact and gate pack to the same bytes.
 */

import { sha256BytesHex, sha256Utf8Hex } from "../engines/sha256";
import type { RandomizationDisclosureMetadata } from "../disclosure/policy";
import { prepareRandomizationCode } from "./code/package";
import {
  RANDOMIZATION_EXPORT_FORMAT_VERSION,
  RANDOMIZATION_EXPORT_USE_STATEMENT,
  computeRandomizationExportIdentities,
  decideRandomizationDataExport,
  prepareRandomizationExport,
  randomizationExportFilename,
  type RandomizationExportIdentities,
  type RandomizationExportInput,
} from "./export-data";
import { prepareRandomizationPdf } from "./pdf";
import { prepareRandomizationWorkbook } from "./xlsx";

/** Internal identifier of the bundle index layout. */
export const RANDOMIZATION_BUNDLE_FORMAT_ID =
  "deruiter.dev/randomization-export-bundle" as const;

/** The formats a bundle can hold, in the order they are packed. */
export const RANDOMIZATION_BUNDLE_FORMATS = [
  "csv",
  "allocation-json",
  "validation-manifest",
  "xlsx",
  "pdf",
  "code-python",
] as const;

/** One format a bundle can hold. */
export type RandomizationBundleFormat =
  (typeof RANDOMIZATION_BUNDLE_FORMATS)[number];

/** The index written into every bundle. */
export interface RandomizationBundleIndex {
  readonly internalFormatId: typeof RANDOMIZATION_BUNDLE_FORMAT_ID;
  readonly formatVersion: typeof RANDOMIZATION_EXPORT_FORMAT_VERSION;
  readonly identities: RandomizationExportIdentities;
  readonly disclosure: RandomizationDisclosureMetadata;
  readonly included: readonly {
    readonly format: RandomizationBundleFormat;
    readonly path: string;
    readonly sha256: string;
  }[];
  readonly omitted: readonly {
    readonly format: RandomizationBundleFormat;
    readonly code: string;
  }[];
  readonly use: string;
}

/** A prepared bundle, or the reason none could be built. */
export type PreparedRandomizationBundle =
  | {
      readonly allowed: true;
      readonly filename: string;
      readonly mimeType: "application/zip";
      readonly content: Uint8Array<ArrayBuffer>;
      readonly index: RandomizationBundleIndex;
    }
  | { readonly allowed: false; readonly code: string };

type Entry = { readonly path: string; readonly content: string | Uint8Array };

/**
 * Builds the bundle. It is refused only when the CSV itself is refused
 * (an exploration, or a missing acknowledgement), because then no format
 * is allowed.
 */
export async function prepareRandomizationExportBundle(
  input: RandomizationExportInput
): Promise<PreparedRandomizationBundle> {
  const base = decideRandomizationDataExport("csv", input.gate);
  if (!base.allowed) return { allowed: false, code: base.code };
  const { artifact } = input;
  const entries: Entry[] = [];
  const included: RandomizationBundleIndex["included"][number][] = [];
  const omitted: RandomizationBundleIndex["omitted"][number][] = [];
  const add = (format: RandomizationBundleFormat, entry: Entry) => {
    entries.push(entry);
    included.push({
      format,
      path: entry.path,
      sha256:
        typeof entry.content === "string"
          ? sha256Utf8Hex(entry.content)
          : sha256BytesHex(entry.content),
    });
  };

  for (const format of RANDOMIZATION_BUNDLE_FORMATS) {
    if (
      format === "csv" ||
      format === "allocation-json" ||
      format === "validation-manifest"
    ) {
      const prepared = prepareRandomizationExport(format, input);
      if (prepared.allowed) {
        add(format, { path: prepared.filename, content: prepared.content });
      } else {
        omitted.push({ format, code: prepared.code });
      }
    } else if (format === "xlsx" || format === "pdf") {
      const prepared =
        format === "xlsx"
          ? await prepareRandomizationWorkbook(input)
          : await prepareRandomizationPdf(input);
      if (prepared.allowed) {
        add(format, { path: prepared.filename, content: prepared.content });
      } else {
        omitted.push({ format, code: prepared.code });
      }
    } else {
      const prepared = prepareRandomizationCode({
        ...input,
        language: "python",
        mode: "static",
      });
      if (prepared.allowed) {
        for (const file of prepared.files) {
          add(format, {
            path: `code/python/${file.path}`,
            content: file.content,
          });
        }
        add(format, {
          path: "code/python/manifest.json",
          content: `${JSON.stringify(prepared.manifest, null, 2)}\n`,
        });
      } else {
        omitted.push({ format, code: prepared.code });
      }
    }
  }

  const index: RandomizationBundleIndex = {
    internalFormatId: RANDOMIZATION_BUNDLE_FORMAT_ID,
    formatVersion: RANDOMIZATION_EXPORT_FORMAT_VERSION,
    identities: computeRandomizationExportIdentities(artifact),
    disclosure: base.metadata,
    included,
    omitted,
    use: RANDOMIZATION_EXPORT_USE_STATEMENT,
  };
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const options = {
    date: new Date(artifact.provenance.generatedAtIso),
    createFolders: false,
  };
  for (const entry of entries) zip.file(entry.path, entry.content, options);
  zip.file("bundle-index.json", `${JSON.stringify(index, null, 2)}\n`, options);
  const generated = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    mimeType: "application/zip",
  });
  return {
    allowed: true,
    filename: randomizationExportFilename(artifact, "bundle", base.metadata),
    mimeType: "application/zip",
    content: new Uint8Array(generated),
    index,
  };
}
