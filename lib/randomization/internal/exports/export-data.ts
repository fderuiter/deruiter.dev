/**
 * Canonical JSON, CSV and validation-manifest exports of one immutable
 * randomization artifact (epic #3997, ticket #4010, RND-EXPOR-001 and
 * RND-EXPOR-005 to RND-EXPOR-009).
 *
 * Every export is serialized from the artifact as it was reviewed. Nothing
 * is regenerated, and display filters or sorting never narrow it. Each file
 * names the same content digest, plan digest, request and versions, and
 * every one passes the single export gate, `decideRandomizationExport`,
 * here as well as in the UI. A masked presentation carries no seed, block
 * sizes or full request, and says so. The package timestamp is the
 * artifact's own generation time, so exporting the same artifact twice
 * gives the same bytes.
 */

import type {
  AllocationRow,
  RandomizationArtifact,
  RandomizationRequest,
} from "../../types";
import { describeAlgorithmCompatibility } from "../contracts";
import {
  canonicalizeAuditValue,
  computeEventProvenanceDigest,
  computePlanDigest,
} from "../integrity/canonical-digest";
import {
  BLINDED_TREATMENT_MARKER,
  RANDOMIZATION_USE_POLICY_VERSION,
  decideRandomizationExport,
  sanitizeDisplayLabel,
  type DisclosureDenialCode,
  type DisclosureMode,
  type RandomizationDisclosureMetadata,
  type RandomizationLifecycle,
} from "../disclosure/policy";
import {
  describeRandomizationMethodology,
  type RandomizationMethodology,
} from "./methodology";

/** Version of the JSON, CSV and manifest layouts written by this module. */
export const RANDOMIZATION_EXPORT_FORMAT_VERSION = 1 as const;

/**
 * Identifier of the interchange layout. It is an internal format
 * identifier: no JSON Schema is published at this name.
 */
export const RANDOMIZATION_INTERCHANGE_FORMAT_ID =
  "deruiter.dev/randomization-interchange" as const;

/** Identifier of the validation manifest layout, also internal. */
export const RANDOMIZATION_MANIFEST_FORMAT_ID =
  "deruiter.dev/randomization-validation-manifest" as const;

/** Longest file name stem an export uses, before its suffix. */
export const MAX_EXPORT_FILENAME_STEM = 64;

/** The export kinds this module writes. */
export const RANDOMIZATION_DATA_EXPORT_KINDS = [
  "allocation-json",
  "csv",
  "validation-manifest",
] as const;

/** One export kind this module writes. */
export type RandomizationDataExportKind =
  (typeof RANDOMIZATION_DATA_EXPORT_KINDS)[number];

/** Study metadata written into every export (RND-WORKS-001). */
export interface RandomizationExportStudy {
  readonly protocolId: string;
  readonly studyName: string;
  readonly phase: string;
}

/** The inputs to the export gate, apart from the kind. */
export interface RandomizationExportGate {
  readonly lifecycle: RandomizationLifecycle;
  readonly disclosure: DisclosureMode;
  readonly fullDisclosureAcknowledged: boolean;
  readonly useNoticeAcknowledged: boolean;
}

/** Everything one export is built from. */
export interface RandomizationExportInput {
  readonly artifact: RandomizationArtifact;
  readonly study: RandomizationExportStudy;
  readonly gate: RandomizationExportGate;
}

/** Why an export could not be prepared. */
export type RandomizationExportRefusal =
  DisclosureDenialCode | "UNSUPPORTED_EXPORT_KIND";

/** A prepared export, or the reason it was refused. */
export type PreparedRandomizationExport =
  | {
      readonly allowed: true;
      readonly kind: RandomizationDataExportKind;
      readonly filename: string;
      readonly mimeType: string;
      readonly content: string;
      readonly disclosure: RandomizationDisclosureMetadata;
    }
  | {
      readonly allowed: false;
      readonly kind: string;
      readonly code: RandomizationExportRefusal;
    };

/** Identities every export of one artifact shares (RND-EXPOR-009). */
export interface RandomizationExportIdentities {
  readonly contentDigest: string;
  readonly planDigest: string;
  readonly eventProvenanceDigest: string;
  readonly algorithmId: string;
  readonly contractVersion: number;
  readonly planSchemaVersion: number;
  readonly artifactSchemaVersion: number;
  readonly canonicalPayloadVersion: number;
  readonly exportFormatVersion: typeof RANDOMIZATION_EXPORT_FORMAT_VERSION;
  readonly generatedAtIso: string;
}

/** The statement written into every export about what it is and is not. */
export const RANDOMIZATION_EXPORT_USE_STATEMENT =
  "Synthetic reference output from an anonymous, local demonstration workspace. It is not a clinical randomization service, it is not validated for clinical use, and it does not show regulatory compliance or grant access to treatment assignments.";

function isDataExportKind(kind: unknown): kind is RandomizationDataExportKind {
  return (
    typeof kind === "string" &&
    (RANDOMIZATION_DATA_EXPORT_KINDS as readonly string[]).includes(kind)
  );
}

/**
 * The single eligibility check for this module's exports. The UI calls it to
 * enable a button and `prepareRandomizationExport` calls it again before
 * writing anything, so the two can't disagree.
 */
export function decideRandomizationDataExport(
  kind: string,
  gate: RandomizationExportGate
):
  | {
      readonly allowed: true;
      readonly metadata: RandomizationDisclosureMetadata;
    }
  | { readonly allowed: false; readonly code: RandomizationExportRefusal } {
  if (!isDataExportKind(kind)) {
    return { allowed: false, code: "UNSUPPORTED_EXPORT_KIND" };
  }
  return decideRandomizationExport({ kind, ...gate });
}

/** The digests and versions every export of the artifact names. */
export function computeRandomizationExportIdentities(
  artifact: RandomizationArtifact
): RandomizationExportIdentities {
  return Object.freeze({
    contentDigest: artifact.digest.hex,
    planDigest: computePlanDigest(artifact.request),
    eventProvenanceDigest: computeEventProvenanceDigest(
      artifact.digest.hex,
      artifact.provenance.generatedAtIso,
      artifact.provenance.study
    ),
    algorithmId: artifact.provenance.algorithmId,
    contractVersion: artifact.provenance.contractVersion,
    planSchemaVersion: artifact.provenance.planSchemaVersion,
    artifactSchemaVersion: artifact.provenance.artifactSchemaVersion,
    canonicalPayloadVersion: artifact.digest.canonicalPayloadVersion,
    exportFormatVersion: RANDOMIZATION_EXPORT_FORMAT_VERSION,
    generatedAtIso: artifact.provenance.generatedAtIso,
  });
}

/**
 * Letters, digits, dot, dash and underscore only, with runs of anything
 * else collapsed to one underscore and no leading or trailing separator.
 * Same rule as `sanitizeFilename` in `lib/download`, kept here so the
 * engine has no browser-facing import.
 */
function safeFilenameStem(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
}

// C0/C1 controls, bidi overrides and isolates, and path separators.
// eslint-disable-next-line no-control-regex
const UNSAFE_FILENAME_CHARACTERS = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩/\\]/g;

/**
 * A bounded, safe download name: the plan name (or ID) cut to
 * {@link MAX_EXPORT_FILENAME_STEM}, the first 12 digest characters, the
 * disclosure label and the extension. No path separator, control character
 * or leading dot survives (RND-EXPOR-008).
 */
export function randomizationExportFilename(
  artifact: RandomizationArtifact,
  kind:
    | RandomizationDataExportKind
    | "xlsx"
    | "pdf"
    | "code-python"
    | "code-r"
    | "code-sas"
    | "code-stata"
    | "code-python-dynamic"
    | "code-python-both"
    | "code-r-dynamic"
    | "code-r-both"
    | "bundle",
  disclosure: RandomizationDisclosureMetadata
): string {
  const raw = `${artifact.request.name || artifact.request.id}`.replace(
    UNSAFE_FILENAME_CHARACTERS,
    " "
  );
  const stem = Array.from(safeFilenameStem(raw))
    .slice(0, MAX_EXPORT_FILENAME_STEM)
    .join("")
    .replace(/[._-]+$/g, "");
  const digest = artifact.digest.hex.slice(0, 12);
  const label = disclosure.disclosure === "full" ? "full" : "masked";
  const suffix = {
    csv: "schedule.csv",
    "allocation-json": "interchange.json",
    "validation-manifest": "validation-manifest.json",
    xlsx: "schedule.xlsx",
    pdf: "report.pdf",
    "code-python": "python-static-code.zip",
    "code-r": "r-static-code.zip",
    "code-sas": "sas-static-code.zip",
    "code-stata": "stata-static-code.zip",
    "code-python-dynamic": "python-dynamic-code.zip",
    "code-python-both": "python-static-dynamic-code.zip",
    "code-r-dynamic": "r-dynamic-code.zip",
    "code-r-both": "r-static-dynamic-code.zip",
    bundle: "export-bundle.zip",
  }[kind];
  return `${stem || "randomization"}-${digest}-${label}-${suffix}`;
}

const FORMULA_LEADING = /^[=+\-@\t\r]/;

/**
 * Makes a text value safe for a spreadsheet: a value that starts with `=`,
 * `+`, `-`, `@`, a tab or a carriage return gets a leading apostrophe, so
 * it is read as text rather than a formula. Other text, leading zeros
 * included, is kept as it is.
 */
export function protectSpreadsheetText(value: string): string {
  return FORMULA_LEADING.test(value) ? `'${value}` : value;
}

/** One RFC 4180 field: quoted when it holds a comma, quote or line break. */
function csvField(value: string | number | null): string {
  if (value === null) return "";
  const text =
    typeof value === "number" ? String(value) : protectSpreadsheetText(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

function plainText(value: string): string {
  return sanitizeDisplayLabel(value);
}

function notStated(value: string): string {
  return value.trim() === "" ? "not stated" : value;
}

/** Labels for a row's site and levels, read from the request. */
function rowLabels(request: RandomizationRequest) {
  const sites = new Map(request.sites.map((site) => [site.id, site]));
  const arms = new Map(request.arms.map((arm) => [arm.id, arm]));
  const levels = new Map(
    request.factors.map((factor) => [
      factor.id,
      new Map(factor.levels.map((level) => [level.id, level])),
    ])
  );
  return { sites, arms, levels };
}

function shortfallOf(artifact: RandomizationArtifact): number {
  return Math.max(0, artifact.request.enrollmentTarget - artifact.rows.length);
}

/** One labelled metadata entry shared by the CSV preamble, workbook and PDF. */
export interface RandomizationExportMetadataEntry {
  readonly section:
    "Study" | "Provenance" | "Methodology" | "Limitations" | "Use";
  readonly key: string;
  readonly value: string;
}

/**
 * The study, provenance, methodology, limitation and use entries every
 * human-readable export carries, in order. A masked presentation leaves the
 * seed out.
 */
export function describeExportMetadata(
  artifact: RandomizationArtifact,
  study: RandomizationExportStudy,
  disclosure: RandomizationDisclosureMetadata
): readonly RandomizationExportMetadataEntry[] {
  const request = artifact.request;
  const full = disclosure.disclosure === "full";
  const ids = computeRandomizationExportIdentities(artifact);
  const methodology = describeRandomizationMethodology(request, {
    includeReconstructionInputs: full,
  });
  const entries: RandomizationExportMetadataEntry[] = [
    {
      section: "Study",
      key: "Protocol ID",
      value: notStated(study.protocolId),
    },
    { section: "Study", key: "Study name", value: notStated(study.studyName) },
    { section: "Study", key: "Phase", value: notStated(study.phase) },
    { section: "Study", key: "Plan", value: `${request.name} (${request.id})` },
    {
      section: "Study",
      key: "Method",
      value: `${request.method}, engine ${ids.algorithmId}`,
    },
    {
      section: "Provenance",
      key: "Study design",
      value: request.provenance.studyDesignId,
    },
    {
      section: "Provenance",
      key: "Workspace revision",
      value: request.provenance.workspaceRevisionId,
    },
    { section: "Provenance", key: "Generated at", value: ids.generatedAtIso },
    {
      section: "Provenance",
      key: "Content digest (SHA-256)",
      value: ids.contentDigest,
    },
    {
      section: "Provenance",
      key: "Plan digest (SHA-256)",
      value: ids.planDigest,
    },
    {
      section: "Provenance",
      key: "Event provenance digest (SHA-256)",
      value: ids.eventProvenanceDigest,
    },
    {
      section: "Provenance",
      key: "Versions",
      value: `contract ${ids.contractVersion}, plan ${ids.planSchemaVersion}, artifact ${ids.artifactSchemaVersion}, canonical payload ${ids.canonicalPayloadVersion}, export ${ids.exportFormatVersion}`,
    },
    {
      section: "Provenance",
      key: "Disclosure",
      value: `${disclosure.label}, disclosure policy ${disclosure.disclosurePolicyVersion}, use policy ${disclosure.usePolicyVersion}`,
    },
    {
      section: "Provenance",
      key: "Rows",
      value: `${artifact.rows.length} of ${request.enrollmentTarget}`,
    },
  ];
  if (full) {
    entries.push({
      section: "Provenance",
      key: "Seed",
      value: `${request.seed.value} (${request.seed.source})`,
    });
  }
  methodology.narrative.forEach((paragraph, index) => {
    entries.push({
      section: "Methodology",
      key: `Methodology ${index + 1}`,
      value: paragraph,
    });
  });
  methodology.limitations.forEach((limitation, index) => {
    entries.push({
      section: "Limitations",
      key: `Limitation ${index + 1}`,
      value: limitation,
    });
  });
  entries.push({
    section: "Use",
    key: "Use",
    value: RANDOMIZATION_EXPORT_USE_STATEMENT,
  });
  return entries;
}

/** The allocation table every tabular export shares. */
export interface RandomizationScheduleTable {
  /** Subject ID, Site, one column per factor, Block Number, Block Size, Treatment Arm. */
  readonly header: readonly string[];
  /** Strings stay strings, leading zeros included; numbers are block fields. */
  readonly rows: readonly (readonly (string | number | null)[])[];
}

/**
 * The allocation table in generated order. A masked presentation shows the
 * blinded marker for the arm and leaves block number and size empty.
 */
export function buildScheduleTable(
  artifact: RandomizationArtifact,
  disclosure: RandomizationDisclosureMetadata
): RandomizationScheduleTable {
  const request = artifact.request;
  const full = disclosure.disclosure === "full";
  const { sites, levels, arms } = rowLabels(request);
  return {
    header: [
      "Subject ID",
      "Site",
      ...request.factors.map((factor) => plainText(factor.label)),
      "Block Number",
      "Block Size",
      "Treatment Arm",
    ],
    rows: artifact.rows.map((row: AllocationRow) => {
      const site = sites.get(row.siteId);
      const arm = arms.get(row.armId);
      return [
        row.subjectId,
        site ? plainText(site.code) : row.siteId,
        ...request.factors.map((factor) => {
          const level = levels
            .get(factor.id)
            ?.get(row.stratumLevels[factor.id]);
          return level
            ? plainText(level.label)
            : (row.stratumLevels[factor.id] ?? "");
        }),
        full ? row.blockIndex : null,
        full ? row.blockSize : null,
        full
          ? arm
            ? `${plainText(arm.code)} - ${plainText(arm.label)}`
            : row.armCode
          : BLINDED_TREATMENT_MARKER,
      ];
    }),
  };
}

/**
 * The CSV schedule (RND-EXPOR-001): a `#` comment preamble with study,
 * provenance and methodology, then the columns Subject ID, Site, one column
 * per factor, Block Number, Block Size and Treatment Arm, one row per
 * allocation in generated order. A masked presentation shows the blinded
 * marker for the arm, leaves block number and size empty, and leaves the
 * seed out.
 */
export function buildRandomizationCsv(
  artifact: RandomizationArtifact,
  study: RandomizationExportStudy,
  disclosure: RandomizationDisclosureMetadata
): string {
  const preamble = describeExportMetadata(artifact, study, disclosure).map(
    (entry): [string, string] => [entry.key, entry.value]
  );
  const table = buildScheduleTable(artifact, disclosure);
  const header = table.header;
  const body = table.rows.map((cells) => cells.map(csvField).join(","));

  const lines = [
    ...preamble.map(([key, value]) =>
      csvField(`# ${key}: ${protectSpreadsheetText(singleLine(value))}`)
    ),
    header.map(csvField).join(","),
    ...body,
  ];
  // A byte order mark lets spreadsheet tools read the file as UTF-8.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** The interchange document `buildRandomizationInterchange` returns. */
export interface RandomizationInterchange extends RandomizationArtifact {
  readonly disclosure: RandomizationDisclosureMetadata;
  readonly interchange: {
    readonly internalFormatId: typeof RANDOMIZATION_INTERCHANGE_FORMAT_ID;
    readonly formatVersion: typeof RANDOMIZATION_EXPORT_FORMAT_VERSION;
    readonly formatNote: string;
    readonly packagedAtIso: string;
    readonly identities: RandomizationExportIdentities;
    readonly engine: {
      readonly algorithmId: string;
      readonly method: RandomizationRequest["method"];
      readonly seedParityWithLegacy: boolean;
      readonly summary: string;
    };
    readonly study: RandomizationExportStudy &
      RandomizationArtifact["provenance"]["study"];
    readonly use: {
      readonly usePolicyVersion: typeof RANDOMIZATION_USE_POLICY_VERSION;
      readonly statement: string;
    };
  };
  readonly methodology: RandomizationMethodology;
}

/**
 * The full JSON interchange (RND-EXPOR-005): the artifact exactly as
 * reviewed (request with every input, recruitment weights included, reduced
 * ratios, rows and digest), its disclosure metadata, the shared identities,
 * study selection and the methodology specification. `verifyArtifact`
 * reads it as it is, so the file round-trips through full verification.
 */
export function buildRandomizationInterchange(
  artifact: RandomizationArtifact,
  study: RandomizationExportStudy,
  disclosure: RandomizationDisclosureMetadata
): RandomizationInterchange {
  const ids = computeRandomizationExportIdentities(artifact);
  const compatibility = describeAlgorithmCompatibility(
    artifact.provenance.algorithmId
  );
  // Detach from the frozen artifact through canonical JSON, so the document
  // is a plain copy of exactly what the digest covers.
  const copy = JSON.parse(
    canonicalizeAuditValue({
      provenance: artifact.provenance,
      request: artifact.request,
      reducedRatios: artifact.reducedRatios,
      rows: artifact.rows,
      digest: artifact.digest,
    })
  ) as RandomizationArtifact;
  return {
    ...copy,
    disclosure,
    interchange: {
      internalFormatId: RANDOMIZATION_INTERCHANGE_FORMAT_ID,
      formatVersion: RANDOMIZATION_EXPORT_FORMAT_VERSION,
      formatNote:
        "Internal format identifier. No JSON Schema is published for it; the TypeScript types in lib/randomization define the layout.",
      packagedAtIso: ids.generatedAtIso,
      identities: ids,
      engine: {
        algorithmId: compatibility.id,
        method: compatibility.method,
        seedParityWithLegacy: compatibility.seedParityWithLegacy,
        summary: compatibility.summary,
      },
      study: {
        protocolId: study.protocolId,
        studyName: study.studyName,
        phase: study.phase,
        ...artifact.provenance.study,
      },
      use: {
        usePolicyVersion: RANDOMIZATION_USE_POLICY_VERSION,
        statement: RANDOMIZATION_EXPORT_USE_STATEMENT,
      },
    },
    methodology: describeRandomizationMethodology(artifact.request, {
      includeReconstructionInputs: true,
    }),
  };
}

/** The validation manifest `buildRandomizationValidationManifest` returns. */
export interface RandomizationValidationManifest {
  readonly internalFormatId: typeof RANDOMIZATION_MANIFEST_FORMAT_ID;
  readonly formatVersion: typeof RANDOMIZATION_EXPORT_FORMAT_VERSION;
  readonly formatNote: string;
  readonly disclosure: RandomizationDisclosureMetadata;
  readonly identities: RandomizationExportIdentities;
  readonly study: RandomizationExportStudy &
    RandomizationArtifact["provenance"]["study"];
  readonly plan: {
    readonly id: string;
    readonly name: string;
    readonly method: RandomizationRequest["method"];
    readonly enrollmentTarget: number;
    readonly rowCount: number;
    readonly shortfall: number;
    readonly seedSource: RandomizationRequest["seed"]["source"];
    /** Present only in a full-disclosure manifest. */
    readonly seedValue?: string;
  };
  readonly arms: readonly {
    readonly id: string;
    readonly code: string;
    readonly label: string;
    readonly allocationRatio: number;
    readonly reducedRatio: number;
  }[];
  readonly sites: readonly {
    readonly id: string;
    readonly code: string;
    readonly label: string;
    readonly recruitmentWeight: number;
  }[];
  readonly factors: readonly {
    readonly id: string;
    readonly code: string;
    readonly label: string;
    readonly levels: readonly {
      readonly id: string;
      readonly code: string;
      readonly label: string;
    }[];
  }[];
  readonly caps: {
    readonly strategy: RandomizationRequest["caps"]["strategy"];
    readonly scope: RandomizationRequest["caps"]["capScope"];
    readonly entryCount: number;
  };
  readonly blockRules?: {
    readonly trackingScope: string;
    readonly allowPartialFinalBlock: boolean;
    readonly siteOverrideCount: number;
    readonly intersectionOverrideCount: number;
    /** Present only in a full-disclosure manifest. */
    readonly defaultSizes?: readonly number[];
  };
  readonly minimization?: {
    readonly virtualCohortSize: number;
    readonly biasedCoinProbability: number;
  };
  readonly methodology: RandomizationMethodology;
  readonly use: { readonly statement: string };
}

/**
 * The validation manifest (RND-EXPOR-006): a machine-readable summary of
 * the design rules and the identities the other exports carry. A masked
 * manifest leaves the seed value and block sizes out.
 */
export function buildRandomizationValidationManifest(
  artifact: RandomizationArtifact,
  study: RandomizationExportStudy,
  disclosure: RandomizationDisclosureMetadata
): RandomizationValidationManifest {
  const request = artifact.request;
  const full = disclosure.disclosure === "full";
  const caps = request.caps;
  const entryCount =
    caps.strategy === "manual"
      ? caps.intersectionCaps.length
      : caps.strategy === "marginal"
        ? caps.levelCaps.length
        : Object.values(caps.factorLevelPercentages).reduce(
            (sum, levels) => sum + Object.keys(levels).length,
            0
          );
  return {
    internalFormatId: RANDOMIZATION_MANIFEST_FORMAT_ID,
    formatVersion: RANDOMIZATION_EXPORT_FORMAT_VERSION,
    formatNote:
      "Internal format identifier. No JSON Schema is published for it. This manifest summarizes a synthetic plan; it is not a certificate.",
    disclosure,
    identities: computeRandomizationExportIdentities(artifact),
    study: {
      protocolId: study.protocolId,
      studyName: study.studyName,
      phase: study.phase,
      ...artifact.provenance.study,
    },
    plan: {
      id: request.id,
      name: request.name,
      method: request.method,
      enrollmentTarget: request.enrollmentTarget,
      rowCount: artifact.rows.length,
      shortfall: shortfallOf(artifact),
      seedSource: request.seed.source,
      ...(full ? { seedValue: request.seed.value } : {}),
    },
    arms: request.arms.map((arm, index) => ({
      id: arm.id,
      code: arm.code,
      label: arm.label,
      allocationRatio: arm.allocationRatio,
      reducedRatio: artifact.reducedRatios[index],
    })),
    sites: request.sites.map((site) => ({
      id: site.id,
      code: site.code,
      label: site.label,
      recruitmentWeight: site.recruitmentWeight,
    })),
    factors: request.factors.map((factor) => ({
      id: factor.id,
      code: factor.code,
      label: factor.label,
      levels: factor.levels.map((level) => ({
        id: level.id,
        code: level.code,
        label: level.label,
      })),
    })),
    caps: { strategy: caps.strategy, scope: caps.capScope, entryCount },
    ...(request.method === "BLOCK"
      ? {
          blockRules: {
            trackingScope: request.blockSettings.trackingScope,
            allowPartialFinalBlock:
              request.blockSettings.allowPartialFinalBlock,
            siteOverrideCount: request.blockSettings.siteOverrides?.length ?? 0,
            intersectionOverrideCount:
              request.blockSettings.intersectionOverrides?.length ?? 0,
            ...(full
              ? { defaultSizes: [...request.blockSettings.defaultRule.sizes] }
              : {}),
          },
        }
      : {
          minimization: {
            virtualCohortSize: request.minimizationSettings.virtualCohortSize,
            biasedCoinProbability:
              request.minimizationSettings.biasedCoinProbability,
          },
        }),
    methodology: describeRandomizationMethodology(request, {
      includeReconstructionInputs: full,
    }),
    use: { statement: RANDOMIZATION_EXPORT_USE_STATEMENT },
  };
}

/**
 * Builds one export after checking it against the export gate. A refused
 * export writes nothing. The same artifact, study and gate always give the
 * same file name and bytes.
 */
export function prepareRandomizationExport(
  kind: string,
  input: RandomizationExportInput
): PreparedRandomizationExport {
  const decision = decideRandomizationDataExport(kind, input.gate);
  if (!decision.allowed) {
    return { allowed: false, kind, code: decision.code };
  }
  const exportKind = kind as RandomizationDataExportKind;
  const { artifact, study } = input;
  const disclosure = decision.metadata;
  const filename = randomizationExportFilename(
    artifact,
    exportKind,
    disclosure
  );
  if (exportKind === "csv") {
    return {
      allowed: true,
      kind: exportKind,
      filename,
      mimeType: "text/csv;charset=utf-8",
      content: buildRandomizationCsv(artifact, study, disclosure),
      disclosure,
    };
  }
  const document =
    exportKind === "allocation-json"
      ? buildRandomizationInterchange(artifact, study, disclosure)
      : buildRandomizationValidationManifest(artifact, study, disclosure);
  return {
    allowed: true,
    kind: exportKind,
    filename,
    mimeType: "application/json",
    content: `${JSON.stringify(document, null, 2)}\n`,
    disclosure,
  };
}
