import {
  USDM_RANDOMISATION_EXTENSION_URL,
  usdmContentHash,
} from "@/lib/clinical-standards";
import {
  WORKSPACE_ANALYSIS_SPEC_SCHEMA_VERSION,
  type ResolvedWorkspaceAnalysisSpec,
  type StudyEdit,
  type StudyWorkspace,
  type WorkspaceAnalysisEvidenceBinding,
  type WorkspaceAnalysisEvidenceStatus,
  type WorkspaceAnalysisFinding,
  type WorkspaceAnalysisSpec,
  type WorkspaceAnalysisStaleReason,
  type WorkspaceWinRatioAnalysisSpec,
  type WorkspaceWinRatioComparison,
  type WorkspaceWinRatioComponent,
  type WorkspaceWinRatioExecutionInput,
  type WorkspaceWinRatioMissingOutcomePolicy,
  type WorkspaceWinRatioSided,
  type WorkspaceWinRatioStratumRef,
  type WorkspaceWinRatioVariance,
  type WorkspaceWinRatioWeighting,
} from "../types";
import {
  StudyDesignError,
  recordsOf,
  selectedDesign,
  textOf,
  type JsonRecord,
} from "./design-grid";
import { createStudyPayloadEdit } from "./ops";

/**
 * Workspace-owned analysis specifications (#3423): payload edits, reference
 * validation against the selected USDM design, canonical spec digests, and
 * detached evidence staleness checks. Incomplete drafts are preserved with
 * structured findings and blocked from execution until resolved.
 */

/** Input for adding a new win-ratio analysis specification to a workspace. */
export interface NewWorkspaceWinRatioAnalysisSpec {
  readonly id?: string;
  readonly name?: string;
  readonly studyVersionId?: string;
  readonly studyDesignId?: string;
  readonly objectiveId: string;
  readonly endpointId: string;
  readonly estimandId: string | null;
  readonly analysisSetId: string;
  readonly methodVersion: string;
  readonly comparison: WorkspaceWinRatioComparison;
  readonly components: readonly WorkspaceWinRatioComponent[];
  readonly strata: readonly WorkspaceWinRatioStratumRef[];
  readonly weighting: WorkspaceWinRatioWeighting;
  readonly alpha: number | null;
  readonly sided: WorkspaceWinRatioSided | null;
  readonly winRatioVariance: WorkspaceWinRatioVariance | null;
  readonly missingOutcomePolicy: WorkspaceWinRatioMissingOutcomePolicy | string;
}

/** Mutable fields accepted by `updateWorkspaceAnalysisSpec`. */
export interface WorkspaceWinRatioAnalysisSpecChanges {
  readonly name?: string;
  readonly objectiveId?: string;
  readonly endpointId?: string;
  readonly estimandId?: string | null;
  readonly analysisSetId?: string;
  readonly methodVersion?: string;
  readonly comparison?: WorkspaceWinRatioComparison;
  readonly components?: readonly WorkspaceWinRatioComponent[];
  readonly strata?: readonly WorkspaceWinRatioStratumRef[];
  readonly weighting?: WorkspaceWinRatioWeighting;
  readonly alpha?: number | null;
  readonly sided?: WorkspaceWinRatioSided | null;
  readonly winRatioVariance?: WorkspaceWinRatioVariance | null;
  readonly missingOutcomePolicy?:
    WorkspaceWinRatioMissingOutcomePolicy | string;
}

/** Input for constructing a built-in example win-ratio specification with explicit fixture defaults. */
export interface BuiltInWinRatioSpecInput {
  readonly id?: string;
  readonly name?: string;
  readonly objectiveId: string;
  readonly endpointId: string;
  readonly estimandId: string | null;
  readonly analysisSetId: string;
  readonly methodVersion?: string;
  readonly comparison: WorkspaceWinRatioComparison;
  readonly components: readonly WorkspaceWinRatioComponent[];
  readonly strata?: readonly WorkspaceWinRatioStratumRef[];
  readonly weighting?: WorkspaceWinRatioWeighting;
}

const VALID_COMPONENT_KINDS = new Set<string>([
  "time-to-event",
  "continuous",
  "binary",
]);
const VALID_DIRECTIONS = new Set<string>(["higher", "lower"]);
const VALID_WEIGHTINGS = new Set<string>([
  "unstratified",
  "mantel-haenszel",
  "equal",
]);
const VALID_SIDED = new Set<string>(["two-sided", "one-sided"]);
const VALID_VARIANCES = new Set<string>(["restricted", "unrestricted"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function analysisIndex(workspace: StudyWorkspace, analysisId: string): number {
  const index = workspace.analyses.findIndex((item) => item.id === analysisId);
  if (index < 0) {
    throw new StudyDesignError(
      `The workspace has no analysis specification ${analysisId}.`
    );
  }
  return index;
}

function nextAnalysisId(workspace: StudyWorkspace): string {
  const used = new Set(workspace.analyses.map((item) => item.id));
  let n = 1;
  while (used.has(`AnalysisSpec_${n}`)) n += 1;
  return `AnalysisSpec_${n}`;
}

function cloneSpec(
  spec: WorkspaceWinRatioAnalysisSpec
): WorkspaceWinRatioAnalysisSpec {
  return structuredClone(spec);
}

/**
 * SHA-256 digest of a workspace analysis specification's canonical JSON.
 * Any change to comparison arms, component order, margins, strata, weighting,
 * inference options, or identity fields produces a new digest.
 */
export function computeWorkspaceAnalysisSpecDigest(
  spec: WorkspaceAnalysisSpec
): string {
  return usdmContentHash(spec);
}

/**
 * Creates a runnable win-ratio specification for built-in example migrations,
 * preserving the explicit fixture policy (`alpha: 0.05`, `sided: "two-sided"`,
 * `winRatioVariance: "restricted"`, `missingOutcomePolicy: "tie-at-component"`).
 * Never invoked automatically when importing external USDM studies.
 */
export function createBuiltInWinRatioSpec(
  workspace: StudyWorkspace,
  input: BuiltInWinRatioSpecInput
): WorkspaceWinRatioAnalysisSpec {
  const strata = input.strata ?? [];
  const weighting =
    input.weighting ?? (strata.length > 0 ? "mantel-haenszel" : "unstratified");
  return cloneSpec({
    id: input.id ?? nextAnalysisId(workspace),
    kind: "win-ratio",
    schemaVersion: WORKSPACE_ANALYSIS_SPEC_SCHEMA_VERSION,
    ...(input.name !== undefined ? { name: input.name } : {}),
    studyVersionId: workspace.selection.studyVersionId,
    studyDesignId: workspace.selection.studyDesignId,
    objectiveId: input.objectiveId,
    endpointId: input.endpointId,
    estimandId: input.estimandId,
    analysisSetId: input.analysisSetId,
    methodVersion: input.methodVersion ?? "1.0",
    comparison: { ...input.comparison },
    components: input.components.map((component) => ({
      ...component,
      ...(component.horizon ? { horizon: { ...component.horizon } } : {}),
    })),
    strata: strata.map((stratum) => ({
      ...stratum,
      ...(stratum.levels ? { levels: [...stratum.levels] } : {}),
    })),
    weighting,
    alpha: 0.05,
    sided: "two-sided",
    winRatioVariance: "restricted",
    missingOutcomePolicy: "tie-at-component",
  });
}

/**
 * Adds a win-ratio analysis specification to `workspace.analyses` as a
 * reversible payload edit. Incomplete drafts are stored verbatim and surfaced
 * with findings when resolved.
 */
export function addWorkspaceAnalysisSpec(
  workspace: StudyWorkspace,
  input: NewWorkspaceWinRatioAnalysisSpec
): StudyEdit {
  const id = input.id?.trim() || nextAnalysisId(workspace);
  if (workspace.analyses.some((existing) => existing.id === id)) {
    throw new StudyDesignError(
      `The workspace already has an analysis specification ${id}.`
    );
  }
  const spec: WorkspaceWinRatioAnalysisSpec = cloneSpec({
    id,
    kind: "win-ratio",
    schemaVersion: WORKSPACE_ANALYSIS_SPEC_SCHEMA_VERSION,
    ...(input.name !== undefined ? { name: input.name } : {}),
    studyVersionId: input.studyVersionId ?? workspace.selection.studyVersionId,
    studyDesignId: input.studyDesignId ?? workspace.selection.studyDesignId,
    objectiveId: input.objectiveId,
    endpointId: input.endpointId,
    estimandId: input.estimandId,
    analysisSetId: input.analysisSetId,
    methodVersion: input.methodVersion,
    comparison: { ...input.comparison },
    components: input.components.map((component) => ({
      ...component,
      ...(component.horizon ? { horizon: { ...component.horizon } } : {}),
    })),
    strata: input.strata.map((stratum) => ({
      ...stratum,
      ...(stratum.levels ? { levels: [...stratum.levels] } : {}),
    })),
    weighting: input.weighting,
    alpha: input.alpha,
    sided: input.sided,
    winRatioVariance: input.winRatioVariance,
    missingOutcomePolicy: input.missingOutcomePolicy,
  });
  return createStudyPayloadEdit(
    workspace,
    [{ op: "add", path: "/analyses/-", value: spec }],
    `Add analysis specification "${spec.name ?? spec.id}"`
  );
}

/** Updates an existing workspace analysis specification as a reversible payload edit. */
export function updateWorkspaceAnalysisSpec(
  workspace: StudyWorkspace,
  analysisId: string,
  changes: WorkspaceWinRatioAnalysisSpecChanges
): StudyEdit {
  const index = analysisIndex(workspace, analysisId);
  const current = workspace.analyses[index];
  const next: WorkspaceWinRatioAnalysisSpec = cloneSpec({
    ...current,
    ...(changes.name !== undefined ? { name: changes.name } : {}),
    ...(changes.objectiveId !== undefined
      ? { objectiveId: changes.objectiveId }
      : {}),
    ...(changes.endpointId !== undefined
      ? { endpointId: changes.endpointId }
      : {}),
    ...(changes.estimandId !== undefined
      ? { estimandId: changes.estimandId }
      : {}),
    ...(changes.analysisSetId !== undefined
      ? { analysisSetId: changes.analysisSetId }
      : {}),
    ...(changes.methodVersion !== undefined
      ? { methodVersion: changes.methodVersion }
      : {}),
    ...(changes.comparison !== undefined
      ? { comparison: { ...changes.comparison } }
      : {}),
    ...(changes.components !== undefined
      ? {
          components: changes.components.map((component) => ({
            ...component,
            ...(component.horizon ? { horizon: { ...component.horizon } } : {}),
          })),
        }
      : {}),
    ...(changes.strata !== undefined
      ? {
          strata: changes.strata.map((stratum) => ({
            ...stratum,
            ...(stratum.levels ? { levels: [...stratum.levels] } : {}),
          })),
        }
      : {}),
    ...(changes.weighting !== undefined
      ? { weighting: changes.weighting }
      : {}),
    ...(changes.alpha !== undefined ? { alpha: changes.alpha } : {}),
    ...(changes.sided !== undefined ? { sided: changes.sided } : {}),
    ...(changes.winRatioVariance !== undefined
      ? { winRatioVariance: changes.winRatioVariance }
      : {}),
    ...(changes.missingOutcomePolicy !== undefined
      ? { missingOutcomePolicy: changes.missingOutcomePolicy }
      : {}),
  });
  return createStudyPayloadEdit(
    workspace,
    [{ op: "replace", path: `/analyses/${index}`, value: next }],
    `Edit analysis specification "${next.name ?? next.id}"`
  );
}

/** Removes an analysis specification from the workspace; detached evidence becomes stale. */
export function removeWorkspaceAnalysisSpec(
  workspace: StudyWorkspace,
  analysisId: string
): StudyEdit {
  const index = analysisIndex(workspace, analysisId);
  const current = workspace.analyses[index];
  return createStudyPayloadEdit(
    workspace,
    [{ op: "remove", path: `/analyses/${index}` }],
    `Remove analysis specification "${current.name ?? current.id}"`
  );
}

function readDesignStrata(
  design: JsonRecord
): Map<
  string,
  { readonly factor: string; readonly levels: readonly string[] }
> {
  const result = new Map<
    string,
    { readonly factor: string; readonly levels: readonly string[] }
  >();
  const extensions = recordsOf(design.extensionAttributes);
  const randomisationExt = extensions.find(
    (ext) => ext.url === USDM_RANDOMISATION_EXTENSION_URL
  );
  if (!randomisationExt || typeof randomisationExt.valueString !== "string") {
    return result;
  }
  try {
    const parsed = JSON.parse(randomisationExt.valueString) as {
      strata?: unknown;
    };
    if (!Array.isArray(parsed.strata)) return result;
    for (const item of parsed.strata) {
      if (!isRecord(item) || !isString(item.adslVariable)) continue;
      const levels = Array.isArray(item.levels)
        ? item.levels.filter(isString)
        : [];
      result.set(item.adslVariable, {
        factor: isString(item.factor) ? item.factor : item.adslVariable,
        levels,
      });
    }
  } catch {
    return result;
  }
  return result;
}

/**
 * Validates and resolves a workspace analysis specification against the
 * selected study version and design. Any missing field, unresolved study id,
 * incompatible option, or unsupported policy is returned as a blocking draft
 * finding so execution cannot proceed until resolved.
 */
export function resolveWorkspaceAnalysisSpec(
  workspace: StudyWorkspace,
  analysisId: string
): ResolvedWorkspaceAnalysisSpec {
  const spec = workspace.analyses.find((item) => item.id === analysisId);
  if (!spec) {
    return {
      status: "draft",
      findings: [
        {
          code: "unknown-analysis",
          message: `There is no analysis specification ${analysisId}.`,
        },
      ],
    };
  }

  const findings: WorkspaceAnalysisFinding[] = [];
  const { studyVersionId, studyDesignId } = workspace.selection;
  if (
    spec.studyVersionId !== studyVersionId ||
    spec.studyDesignId !== studyDesignId
  ) {
    findings.push({
      code: "different-design",
      message: `Analysis ${spec.id} targets design ${spec.studyDesignId} in version ${spec.studyVersionId}, not the selected design (${studyVersionId} / ${studyDesignId}).`,
      path: "studyDesignId",
    });
  }

  const { design } = selectedDesign(workspace);
  const objectives = recordsOf(design.objectives);
  const objectiveById = new Map(objectives.map((obj) => [textOf(obj.id), obj]));
  const allEndpointIds = new Set<string>();
  const endpointsByObjective = new Map<string, Set<string>>();
  for (const obj of objectives) {
    const objId = textOf(obj.id);
    const epIds = new Set<string>();
    for (const ep of recordsOf(obj.endpoints)) {
      const epId = textOf(ep.id);
      if (epId) {
        allEndpointIds.add(epId);
        epIds.add(epId);
      }
    }
    endpointsByObjective.set(objId, epIds);
  }
  const estimandIds = new Set(
    recordsOf(design.estimands).map((est) => textOf(est.id))
  );
  const populationIds = new Set(
    recordsOf(design.analysisPopulations).map((pop) => textOf(pop.id))
  );
  const armIds = new Set(recordsOf(design.arms).map((arm) => textOf(arm.id)));
  const designStrata = readDesignStrata(design);

  if (!spec.objectiveId.trim() || !objectiveById.has(spec.objectiveId)) {
    findings.push({
      code: "unknown-objective",
      message: spec.objectiveId.trim()
        ? `Objective ${spec.objectiveId} is not in the selected study design.`
        : "Analysis specification must reference an objective.",
      path: "objectiveId",
    });
  }

  if (!spec.endpointId.trim() || !allEndpointIds.has(spec.endpointId)) {
    findings.push({
      code: "unknown-endpoint",
      message: spec.endpointId.trim()
        ? `Endpoint ${spec.endpointId} is not in the selected study design.`
        : "Analysis specification must reference an endpoint.",
      path: "endpointId",
    });
  } else if (
    objectiveById.has(spec.objectiveId) &&
    !endpointsByObjective.get(spec.objectiveId)?.has(spec.endpointId)
  ) {
    findings.push({
      code: "unknown-endpoint",
      message: `Endpoint ${spec.endpointId} does not belong to objective ${spec.objectiveId}.`,
      path: "endpointId",
    });
  }

  if (spec.estimandId !== null) {
    if (!spec.estimandId.trim() || !estimandIds.has(spec.estimandId)) {
      findings.push({
        code: "unknown-estimand",
        message: `Estimand ${spec.estimandId} is not in the selected study design.`,
        path: "estimandId",
      });
    }
  }

  if (!spec.analysisSetId.trim() || !populationIds.has(spec.analysisSetId)) {
    findings.push({
      code: "unknown-analysis-set",
      message: spec.analysisSetId.trim()
        ? `Analysis population ${spec.analysisSetId} is not in the selected study design.`
        : "Analysis specification must reference an analysis population.",
      path: "analysisSetId",
    });
  }

  if (!spec.methodVersion.trim()) {
    findings.push({
      code: "missing-method-version",
      message: "Analysis specification must declare a methodVersion.",
      path: "methodVersion",
    });
  }

  // Comparison validation
  if (!spec.comparison.groupingId.trim()) {
    findings.push({
      code: "missing-comparison",
      message: "Comparison must specify a treatment groupingId.",
      path: "comparison.groupingId",
    });
  }
  if (
    !spec.comparison.treatmentGroupId.trim() ||
    !armIds.has(spec.comparison.treatmentGroupId)
  ) {
    findings.push({
      code: "unknown-arm",
      message: spec.comparison.treatmentGroupId.trim()
        ? `Treatment group ${spec.comparison.treatmentGroupId} is not an arm in the selected design.`
        : "Comparison must specify a treatmentGroupId.",
      path: "comparison.treatmentGroupId",
    });
  }
  if (
    !spec.comparison.controlGroupId.trim() ||
    !armIds.has(spec.comparison.controlGroupId)
  ) {
    findings.push({
      code: "unknown-arm",
      message: spec.comparison.controlGroupId.trim()
        ? `Control group ${spec.comparison.controlGroupId} is not an arm in the selected design.`
        : "Comparison must specify a controlGroupId.",
      path: "comparison.controlGroupId",
    });
  }
  if (
    spec.comparison.treatmentGroupId.trim() &&
    spec.comparison.treatmentGroupId === spec.comparison.controlGroupId
  ) {
    findings.push({
      code: "identical-comparison-groups",
      message: "Treatment and control groups must be distinct arms.",
      path: "comparison",
    });
  }

  // Components validation
  if (spec.components.length === 0) {
    findings.push({
      code: "empty-components",
      message:
        "Win-ratio specification requires at least one hierarchy component.",
      path: "components",
    });
  }
  const seenComponentIds = new Set<string>();
  const seenParamcds = new Set<string>();
  spec.components.forEach((component, idx) => {
    const basePath = `components[${idx}]`;
    if (!component.id.trim()) {
      findings.push({
        code: "invalid-component",
        message: `Component at position ${idx + 1} needs a stable id.`,
        path: `${basePath}.id`,
      });
    } else if (seenComponentIds.has(component.id)) {
      findings.push({
        code: "duplicate-component-id",
        message: `Component id ${component.id} appears more than once.`,
        path: `${basePath}.id`,
      });
    } else {
      seenComponentIds.add(component.id);
    }

    if (
      !component.endpointId.trim() ||
      !allEndpointIds.has(component.endpointId)
    ) {
      findings.push({
        code: "unknown-component-endpoint",
        message: component.endpointId.trim()
          ? `Component ${component.id || idx + 1} references unknown endpoint ${component.endpointId}.`
          : `Component ${component.id || idx + 1} must reference a study endpoint.`,
        path: `${basePath}.endpointId`,
      });
    }

    if (!component.paramcd.trim()) {
      findings.push({
        code: "invalid-component",
        message: `Component ${component.id || idx + 1} must declare an ADHCE paramcd.`,
        path: `${basePath}.paramcd`,
      });
    } else if (seenParamcds.has(component.paramcd)) {
      findings.push({
        code: "duplicate-component-paramcd",
        message: `Component paramcd ${component.paramcd} appears more than once.`,
        path: `${basePath}.paramcd`,
      });
    } else {
      seenParamcds.add(component.paramcd);
    }

    if (!component.label.trim()) {
      findings.push({
        code: "invalid-component",
        message: `Component ${component.id || idx + 1} must have a non-empty label.`,
        path: `${basePath}.label`,
      });
    }
    if (!VALID_COMPONENT_KINDS.has(component.kind)) {
      findings.push({
        code: "invalid-component",
        message: `Component ${component.id || idx + 1} has unsupported kind "${component.kind}".`,
        path: `${basePath}.kind`,
      });
    }
    if (!VALID_DIRECTIONS.has(component.better)) {
      findings.push({
        code: "invalid-component",
        message: `Component ${component.id || idx + 1} has invalid direction "${component.better}".`,
        path: `${basePath}.better`,
      });
    }
    if (!Number.isFinite(component.margin) || component.margin < 0) {
      findings.push({
        code: "invalid-margin",
        message: `Component ${component.id || idx + 1} margin must be finite and non-negative.`,
        path: `${basePath}.margin`,
      });
    }
    if (!component.unit.trim()) {
      findings.push({
        code: "missing-unit",
        message: `Component ${component.id || idx + 1} must state its measurement unit.`,
        path: `${basePath}.unit`,
      });
    }
    if (component.horizon !== undefined) {
      if (
        !Number.isFinite(component.horizon.value) ||
        component.horizon.value <= 0 ||
        !component.horizon.unit.trim()
      ) {
        findings.push({
          code: "invalid-horizon",
          message: `Component ${component.id || idx + 1} horizon must specify a positive finite value and non-empty unit.`,
          path: `${basePath}.horizon`,
        });
      }
    }
  });

  // Strata and weighting compatibility
  if (!VALID_WEIGHTINGS.has(spec.weighting)) {
    findings.push({
      code: "invalid-weighting",
      message: `Weighting mode "${spec.weighting}" is not supported.`,
      path: "weighting",
    });
  } else {
    if (spec.weighting === "unstratified" && spec.strata.length > 0) {
      findings.push({
        code: "incompatible-strata-weighting",
        message:
          'An "unstratified" analysis cannot declare stratification factors.',
        path: "strata",
      });
    }
    if (spec.weighting !== "unstratified" && spec.strata.length === 0) {
      findings.push({
        code: "incompatible-strata-weighting",
        message: `Weighting mode "${spec.weighting}" requires at least one stratification factor.`,
        path: "strata",
      });
    }
  }

  const seenStrata = new Set<string>();
  spec.strata.forEach((stratum, idx) => {
    const basePath = `strata[${idx}]`;
    if (!stratum.factor.trim() || !stratum.adslVariable.trim()) {
      findings.push({
        code: "invalid-stratum",
        message: `Stratum at position ${idx + 1} needs both factor and adslVariable.`,
        path: basePath,
      });
      return;
    }
    if (seenStrata.has(stratum.adslVariable)) {
      findings.push({
        code: "duplicate-stratum",
        message: `Stratification variable ${stratum.adslVariable} is listed more than once.`,
        path: `${basePath}.adslVariable`,
      });
      return;
    }
    seenStrata.add(stratum.adslVariable);
    if (!designStrata.has(stratum.adslVariable)) {
      findings.push({
        code: "unknown-stratum",
        message: `Stratification variable ${stratum.adslVariable} is not defined on the selected study design.`,
        path: `${basePath}.adslVariable`,
      });
    }
  });

  // Inference options: must be explicit on every runnable spec
  if (spec.alpha === null) {
    findings.push({
      code: "missing-inference-option",
      message: "Runnable specification requires an explicit alpha in (0, 1).",
      path: "alpha",
    });
  } else if (
    !Number.isFinite(spec.alpha) ||
    !(spec.alpha > 0 && spec.alpha < 1)
  ) {
    findings.push({
      code: "invalid-inference-option",
      message: `Alpha must be finite and strictly between 0 and 1, got ${spec.alpha}.`,
      path: "alpha",
    });
  }

  if (spec.sided === null) {
    findings.push({
      code: "missing-inference-option",
      message:
        'Runnable specification requires explicit sided ("two-sided" or "one-sided").',
      path: "sided",
    });
  } else if (!VALID_SIDED.has(spec.sided)) {
    findings.push({
      code: "invalid-inference-option",
      message: `Sidedness "${spec.sided}" is not supported.`,
      path: "sided",
    });
  }

  if (spec.winRatioVariance === null) {
    findings.push({
      code: "missing-inference-option",
      message:
        'Runnable specification requires explicit winRatioVariance ("restricted" or "unrestricted").',
      path: "winRatioVariance",
    });
  } else if (!VALID_VARIANCES.has(spec.winRatioVariance)) {
    findings.push({
      code: "invalid-inference-option",
      message: `Win-ratio variance "${spec.winRatioVariance}" is not supported.`,
      path: "winRatioVariance",
    });
  } else if (
    spec.winRatioVariance === "unrestricted" &&
    spec.weighting !== "unstratified"
  ) {
    findings.push({
      code: "unsupported-option",
      message: `Unrestricted win-ratio variance is only defined for unstratified analyses, not "${spec.weighting}".`,
      path: "winRatioVariance",
    });
  }

  // Missing outcome policy
  if (spec.missingOutcomePolicy !== "tie-at-component") {
    findings.push({
      code: "unsupported-missing-outcome-policy",
      message: `Missing outcome policy "${spec.missingOutcomePolicy}" is not supported; only "tie-at-component" is allowed.`,
      path: "missingOutcomePolicy",
    });
  }

  if (findings.length > 0) {
    return { status: "draft", findings };
  }

  const specSha256 = computeWorkspaceAnalysisSpecDigest(spec);
  const executionInput: WorkspaceWinRatioExecutionInput = {
    ...cloneSpec(spec),
    alpha: spec.alpha as number,
    sided: spec.sided as WorkspaceWinRatioSided,
    winRatioVariance: spec.winRatioVariance as WorkspaceWinRatioVariance,
    missingOutcomePolicy: "tie-at-component",
  };
  return {
    status: "ready",
    spec: cloneSpec(spec),
    executionInput,
    specSha256,
    provenance: {
      analysisId: spec.id,
      sourceSha256: workspace.source.sha256,
      studyVersionId,
      studyDesignId,
      workspaceRevisionId: workspace.revision.id,
      usdmSha256: workspace.revision.sha256,
      payloadSha256: workspace.revision.payloadSha256,
      specSha256,
    },
  };
}

/**
 * Creates a detached evidence binding for a runnable analysis specification.
 * Returns `null` when the specification is still a draft or has findings.
 */
export function bindWorkspaceAnalysisEvidence(
  workspace: StudyWorkspace,
  analysisId: string
): WorkspaceAnalysisEvidenceBinding | null {
  const resolved = resolveWorkspaceAnalysisSpec(workspace, analysisId);
  if (resolved.status !== "ready") return null;
  return {
    analysisId: resolved.spec.id,
    kind: resolved.spec.kind,
    schemaVersion: resolved.spec.schemaVersion,
    methodVersion: resolved.spec.methodVersion,
    sourceSha256: workspace.source.sha256,
    studyVersionId: workspace.selection.studyVersionId,
    studyDesignId: workspace.selection.studyDesignId,
    workspaceRevisionId: workspace.revision.id,
    usdmSha256: workspace.revision.sha256,
    payloadSha256: workspace.revision.payloadSha256,
    specSha256: resolved.specSha256,
  };
}

/**
 * Checks whether detached analysis evidence still matches the current
 * workspace revision. Any change to the study USDM (such as editing an
 * endpoint), the specification itself, the selected design, or the source
 * document marks the evidence as `stale`.
 */
export function checkWorkspaceAnalysisEvidence(
  workspace: StudyWorkspace,
  binding: WorkspaceAnalysisEvidenceBinding
): WorkspaceAnalysisEvidenceStatus {
  const reasons: WorkspaceAnalysisStaleReason[] = [];
  if (binding.sourceSha256 !== workspace.source.sha256) {
    reasons.push("different-source");
  }
  if (
    binding.studyVersionId !== workspace.selection.studyVersionId ||
    binding.studyDesignId !== workspace.selection.studyDesignId
  ) {
    reasons.push("different-design");
  }
  if (binding.usdmSha256 !== workspace.revision.sha256) {
    reasons.push("study-changed");
  }
  const spec = workspace.analyses.find(
    (item) => item.id === binding.analysisId
  );
  if (!spec) {
    reasons.push("analysis-removed");
  } else if (!reasons.includes("different-design")) {
    const resolved = resolveWorkspaceAnalysisSpec(
      workspace,
      binding.analysisId
    );
    if (resolved.status !== "ready") {
      reasons.push("analysis-not-ready");
    } else if (
      resolved.specSha256 !== binding.specSha256 ||
      resolved.spec.kind !== binding.kind ||
      resolved.spec.schemaVersion !== binding.schemaVersion ||
      resolved.spec.methodVersion !== binding.methodVersion
    ) {
      reasons.push("spec-changed");
    }
  }
  if (reasons.length > 0) {
    return { status: "stale", reasons };
  }
  return binding.workspaceRevisionId === workspace.revision.id &&
    binding.payloadSha256 === workspace.revision.payloadSha256
    ? { status: "current" }
    : { status: "provenance-changed" };
}
