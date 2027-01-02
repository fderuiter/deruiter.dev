/**
 * Pure leaf message protocol and six-stage chain resolver for Clinical Study
 * Studio endpoint lineage. Uses only type-only imports from `@/lib/study-data`
 * and `@/lib/clinical-standards` so client components and hooks never pull
 * worker-only pipeline code into the main bundle.
 */
import type { UsdmStudySelection } from "@/lib/clinical-standards";
import type {
  ArsAnalysis,
  ArsCondition,
  ArsDataSubset,
  ArsWhereClause,
  Dataset,
  LineageIndex,
  LineageTrace,
  PipelineRun,
  StudyDefinition,
  TlfOutputs,
} from "@/lib/study-data";

/** Version of the lineage worker message protocol. */
export const STUDY_LINEAGE_PROTOCOL_VERSION = 1 as const;

/** Read-only pipeline run artifacts and lineage index for one study. */
export interface EndpointLineageContext {
  readonly studyId: string;
  readonly definition: StudyDefinition;
  readonly run: PipelineRun;
  readonly outputs: TlfOutputs;
  readonly lineageIndex: LineageIndex;
}

/** Minimal endpoint descriptor accepted by `EndpointLineage`. */
export interface EndpointLineageTarget {
  readonly id: string;
  readonly name: string;
  readonly text?: string;
  readonly levelDecode?: string;
  readonly purpose?: string;
}

/** Identifier for each stage in the six-stage endpoint lineage chain. */
type EndpointLineageStageId =
  "endpoint" | "activity" | "crf" | "sdtm" | "adam" | "ars";

/** One resolved stage in the six-stage endpoint-to-ARS lineage chain. */
interface EndpointLineageStage {
  readonly id: EndpointLineageStageId;
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly status: "linked" | "missing";
}

/** Resolved six-stage chain for one endpoint against a pipeline run. */
export interface EndpointLineageChain {
  readonly status: "no-run" | "complete" | "partial";
  readonly stages: readonly EndpointLineageStage[];
}

/** Serializable worker result containing resolved chains keyed by endpoint id. */
export interface ResolvedStudyLineage {
  readonly studyId: string;
  readonly revisionId: string;
  readonly status: "ready" | "no-run";
  readonly chains: Readonly<Record<string, EndpointLineageChain>>;
}

/** Commands sent from the studio client to the lineage host or worker. */
export type StudyLineageCommand =
  | {
      readonly protocolVersion: typeof STUDY_LINEAGE_PROTOCOL_VERSION;
      readonly kind: "resolve";
      readonly sequenceId: number;
      readonly studyId: string;
      readonly revisionId: string;
      readonly usdm: unknown;
      readonly selection?: UsdmStudySelection;
      readonly endpoints: readonly EndpointLineageTarget[];
    }
  | {
      readonly protocolVersion: typeof STUDY_LINEAGE_PROTOCOL_VERSION;
      readonly kind: "cancel";
      readonly sequenceId?: number;
    };

/** Responses posted from the lineage host or worker back to the client. */
export type StudyLineageResponse =
  | {
      readonly protocolVersion: typeof STUDY_LINEAGE_PROTOCOL_VERSION;
      readonly kind: "result";
      readonly sequenceId: number;
      readonly lineage: ResolvedStudyLineage;
    }
  | {
      readonly protocolVersion: typeof STUDY_LINEAGE_PROTOCOL_VERSION;
      readonly kind: "canceled";
      readonly sequenceId: number;
    }
  | {
      readonly protocolVersion: typeof STUDY_LINEAGE_PROTOCOL_VERSION;
      readonly kind: "error";
      readonly sequenceId: number;
      readonly message: string;
    };

/** A host that receives lineage commands and posts serializable responses. */
export interface StudyLineageHost {
  receive(data: unknown): void;
  /** Cancels any active derivation and silences further output. */
  dispose(): void;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || STOP_WORDS.has(raw)) continue;
    tokens.add(raw);
  }
  return tokens;
}

function collectConditions(clause: ArsWhereClause): ArsCondition[] {
  if ("condition" in clause) {
    return [clause.condition];
  }
  return clause.compoundExpression.whereClauses.flatMap((nested) =>
    collectConditions(nested)
  );
}

function isOutcomeAnalysis(analysis: ArsAnalysis): boolean {
  if (analysis.dataset === "ADSL" && analysis.variable === "USUBJID") {
    return false;
  }
  return "controlledTerm" in analysis.purpose;
}

function outputForAnalysis(
  outputs: TlfOutputs,
  analysisId: string
): {
  readonly outputId: string;
  readonly name: string;
  readonly title: string;
} | null {
  const listItems =
    outputs.reportingEvent.mainListOfContents.contentsList.listItems;
  for (const item of listItems) {
    const hasAnalysis = item.sublist?.listItems.some(
      (sub) => sub.analysisId === analysisId
    );
    if (hasAnalysis && item.outputId) {
      const output = outputs.reportingEvent.outputs.find(
        (candidate) => candidate.id === item.outputId
      );
      if (output) {
        return {
          outputId: output.id,
          name: output.name,
          title: output.displays[0]?.display.displayTitle ?? item.name,
        };
      }
    }
  }
  return null;
}

function matchAnalysisForEndpoint(
  endpoint: EndpointLineageTarget,
  context: EndpointLineageContext
): ArsAnalysis | null {
  const defEndpoint = context.definition.design.objectives
    .flatMap((objective) => objective.endpoints)
    .find((candidate) => candidate.id === endpoint.id);

  const combinedEndpointText = [
    endpoint.id,
    endpoint.name,
    endpoint.text ?? defEndpoint?.text ?? "",
  ].join(" ");
  const endpointTokens = tokenize(combinedEndpointText);
  if (endpointTokens.size === 0) return null;

  const levelText = (
    endpoint.levelDecode ??
    defEndpoint?.level.decode ??
    ""
  ).toLowerCase();
  const subsetsById = new Map(
    context.outputs.reportingEvent.dataSubsets.map((subset) => [
      subset.id,
      subset,
    ])
  );

  let best: { analysis: ArsAnalysis; score: number } | null = null;
  for (const analysis of context.outputs.reportingEvent.analyses) {
    if (!isOutcomeAnalysis(analysis)) continue;
    const subset = analysis.dataSubsetId
      ? subsetsById.get(analysis.dataSubsetId)
      : undefined;
    const output = outputForAnalysis(context.outputs, analysis.id);
    const conditions = subset ? collectConditions(subset) : [];
    const conditionText = conditions
      .flatMap((cond) => [cond.dataset, cond.variable, ...cond.value])
      .join(" ");

    const candidateText = [
      analysis.name,
      analysis.dataset,
      analysis.variable,
      subset?.name ?? "",
      subset?.label ?? "",
      conditionText,
      output?.title ?? "",
    ].join(" ");
    const candidateTokens = tokenize(candidateText);

    let overlap = 0;
    for (const token of endpointTokens) {
      if (candidateTokens.has(token)) {
        overlap += 2;
      }
    }
    if (overlap === 0) continue;

    // Bonus for exact parameter or variable code overlap (e.g. SYSBP, CHG, TTADISC, TEAE).
    let bonus = 0;
    for (const cond of conditions) {
      for (const value of cond.value) {
        if (endpointTokens.has(value.toLowerCase())) {
          bonus += 4;
        }
      }
    }
    if (endpointTokens.has(analysis.variable.toLowerCase())) {
      bonus += 3;
    }
    if (
      "controlledTerm" in analysis.purpose &&
      ((levelText.includes("primary") &&
        analysis.purpose.controlledTerm === "PRIMARY OUTCOME MEASURE") ||
        (levelText.includes("secondary") &&
          analysis.purpose.controlledTerm === "SECONDARY OUTCOME MEASURE"))
    ) {
      bonus += 1;
    }

    const totalScore = overlap + bonus;
    if (totalScore >= 4 && (!best || totalScore > best.score)) {
      best = { analysis, score: totalScore };
    }
  }

  return best?.analysis ?? null;
}

function safeTrace(
  lineageIndex: LineageIndex,
  origin: Parameters<LineageIndex["trace"]>[0]
): LineageTrace | null {
  try {
    return lineageIndex.trace(origin);
  } catch {
    return null;
  }
}

function pickDataset(
  run: PipelineRun,
  layer: Dataset["layer"],
  name: string
): Dataset | undefined {
  return run.datasets.find(
    (dataset) => dataset.layer === layer && dataset.name === name
  );
}

function extractParameterLabel(
  analysis: ArsAnalysis,
  subset: ArsDataSubset | undefined,
  trace: LineageTrace | null
): string {
  const conditions = subset ? collectConditions(subset) : [];
  const paramCond = conditions.find((cond) => cond.variable === "PARAMCD");
  if (paramCond && paramCond.value.length > 0) {
    return `${analysis.dataset} · PARAMCD=${paramCond.value.join("/")} (${analysis.variable})`;
  }
  const flagCond = conditions.find((cond) => cond.value.length > 0);
  if (flagCond) {
    return `${analysis.dataset} · ${flagCond.variable}=${flagCond.value.join("/")} (${analysis.variable})`;
  }
  const sample = trace?.adam.items.find(
    (item) => item.dataset === analysis.dataset
  );
  if (sample?.summary) {
    return `${analysis.dataset} · ${analysis.variable}`;
  }
  return `${analysis.dataset}.${analysis.variable}`;
}

function resolveFieldLabel(
  dataset: Dataset | undefined,
  domain: string,
  layer: "collected" | "sdtm",
  endpointTokens: ReadonlySet<string>,
  testCode: string | null
): { readonly value: string; readonly detail: string } {
  if (!dataset) {
    return {
      value: domain,
      detail: `Traced ${layer.toUpperCase()} domain ${domain}.`,
    };
  }
  const varNames = new Set(dataset.variables.map((v) => v.name));
  if (domain === "VS") {
    const primaryVar =
      layer === "collected"
        ? varNames.has("VSORRES")
          ? "VSORRES"
          : (dataset.variables[0]?.name ?? "VSORRES")
        : varNames.has("VSSTRESN")
          ? "VSSTRESN"
          : "VSORRES";
    const qualifier = testCode ? ` [VSTESTCD=${testCode}]` : "";
    const meta = dataset.variables.find((v) => v.name === primaryVar);
    return {
      value: `${domain}.${primaryVar}${qualifier}`,
      detail: `${meta?.label ?? primaryVar} (${dataset.rowCount.toLocaleString("en-US")} rows)`,
    };
  }
  if (domain === "AE") {
    const isTte =
      endpointTokens.has("time") || endpointTokens.has("discontinuation");
    const preferred = isTte
      ? ["AESTDTC", "AEACN"]
      : ["AEDECOD", "AEBODSYS", "AETERM"];
    const present = preferred.filter((name) => varNames.has(name));
    const chosen =
      present.length > 0
        ? present.slice(0, 2)
        : [dataset.variables[0]?.name ?? "AETERM"];
    const labels = chosen
      .map(
        (name) => dataset.variables.find((v) => v.name === name)?.label ?? name
      )
      .join(", ");
    return {
      value: `${domain}.${chosen.join(" / ")}`,
      detail: `${labels} (${dataset.rowCount.toLocaleString("en-US")} rows)`,
    };
  }
  const topicVar =
    dataset.variables.find(
      (v) => v.role === "Result Qualifier" || v.role === "Topic"
    ) ?? dataset.variables[0];
  const varName = topicVar?.name ?? domain;
  return {
    value: `${domain}.${varName}`,
    detail: `${topicVar?.label ?? domain} (${dataset.rowCount.toLocaleString("en-US")} rows)`,
  };
}

/**
 * Builds the unlinked partial six-stage chain for an endpoint when a pipeline
 * run exists but no ARS outcome analysis matched the endpoint.
 */
export function buildUnlinkedEndpointChain(
  endpoint: EndpointLineageTarget
): EndpointLineageChain {
  const endpointStage: EndpointLineageStage = {
    id: "endpoint",
    label: "Endpoint",
    value: endpoint.name || endpoint.id,
    detail: endpoint.levelDecode
      ? `${endpoint.levelDecode} (${endpoint.id})`
      : endpoint.id,
    status: endpoint.id ? "linked" : "missing",
  };
  return {
    status: "partial",
    stages: [
      endpointStage,
      {
        id: "activity",
        label: "Activity",
        value: "Unlinked",
        detail: "No scheduled pipeline activity traced for this endpoint.",
        status: "missing",
      },
      {
        id: "crf",
        label: "CRF field",
        value: "Unlinked",
        detail: "No collected source field traced for this endpoint.",
        status: "missing",
      },
      {
        id: "sdtm",
        label: "SDTM variable",
        value: "Unlinked",
        detail: "No SDTM tabulation variable traced for this endpoint.",
        status: "missing",
      },
      {
        id: "adam",
        label: "ADaM parameter",
        value: "Unlinked",
        detail: "No ADaM analysis parameter traced for this endpoint.",
        status: "missing",
      },
      {
        id: "ars",
        label: "ARS output",
        value: "Unlinked",
        detail: "No ARS reporting output matched this endpoint.",
        status: "missing",
      },
    ],
  };
}

/**
 * Resolves the six-stage pipeline lineage chain for a single endpoint using
 * `LineageIndex.trace` from `@/lib/study-data`. Never mutates study data and
 * never throws `RangeError`.
 */
export function resolveEndpointLineageChain(
  endpoint: EndpointLineageTarget,
  context: EndpointLineageContext | null | undefined
): EndpointLineageChain {
  const endpointStage: EndpointLineageStage = {
    id: "endpoint",
    label: "Endpoint",
    value: endpoint.name || endpoint.id,
    detail: endpoint.levelDecode
      ? `${endpoint.levelDecode} (${endpoint.id})`
      : endpoint.id,
    status: endpoint.id ? "linked" : "missing",
  };

  if (!context) {
    return {
      status: "no-run",
      stages: [endpointStage],
    };
  }

  const matchedAnalysis = matchAnalysisForEndpoint(endpoint, context);
  const defEndpoint = context.definition.design.objectives
    .flatMap((objective) => objective.endpoints)
    .find((candidate) => candidate.id === endpoint.id);
  const endpointTokens = tokenize(
    [endpoint.id, endpoint.name, endpoint.text ?? defEndpoint?.text ?? ""].join(
      " "
    )
  );

  if (!matchedAnalysis) {
    return buildUnlinkedEndpointChain(endpoint);
  }

  const rowSetDataset = new Map(
    context.outputs.reportingEvent.rowSets.map((rs) => [rs.id, rs.dataset])
  );
  const datasetResultIds = matchedAnalysis.results
    .filter((result) =>
      result.rowReferences.some(
        (ref) =>
          ref.role === "analysis" &&
          rowSetDataset.get(ref.rowSetId) === matchedAnalysis.dataset
      )
    )
    .map((result) => result.id);
  const resultIds =
    datasetResultIds.length > 0
      ? datasetResultIds
      : matchedAnalysis.results.map((result) => result.id);

  const resultTrace =
    resultIds.length > 0
      ? safeTrace(context.lineageIndex, { kind: "result", resultIds })
      : null;

  const primarySchedule =
    resultTrace?.schedule.items.find(
      (entry) => entry.relation === "primary" && entry.activityId !== null
    ) ??
    resultTrace?.schedule.items.find((entry) => entry.activityId !== null) ??
    null;

  const activityTrace =
    primarySchedule?.activityId !== null &&
    primarySchedule?.activityId !== undefined
      ? safeTrace(context.lineageIndex, {
          kind: "activity",
          activityId: primarySchedule.activityId,
        })
      : null;

  const subset = matchedAnalysis.dataSubsetId
    ? context.outputs.reportingEvent.dataSubsets.find(
        (item) => item.id === matchedAnalysis.dataSubsetId
      )
    : undefined;
  const subsetConditions = subset ? collectConditions(subset) : [];
  const paramCode =
    subsetConditions.find((cond) => cond.variable === "PARAMCD")?.value[0] ??
    null;

  const activityDomain = primarySchedule?.domain ?? null;
  const activityStage: EndpointLineageStage = primarySchedule
    ? {
        id: "activity",
        label: "Activity",
        value:
          primarySchedule.activityName ??
          primarySchedule.activityId ??
          "Activity",
        detail: `${primarySchedule.activityId ?? ""}${activityDomain ? ` · ${activityDomain} domain` : ""} (${primarySchedule.visits.length} ${primarySchedule.visits.length === 1 ? "visit" : "visits"})`,
        status: "linked",
      }
    : {
        id: "activity",
        label: "Activity",
        value: "Unlinked",
        detail: "No schedule activity traced upstream of this analysis.",
        status: "missing",
      };

  const collectedHasRows =
    (activityTrace?.collected.total ?? 0) > 0 ||
    (resultTrace?.collected.total ?? 0) > 0;
  const collectedDomain =
    activityDomain ??
    activityTrace?.collected.items[0]?.dataset ??
    resultTrace?.collected.items[0]?.dataset ??
    null;
  const crfDataset = collectedDomain
    ? pickDataset(context.run, "collected", collectedDomain)
    : undefined;
  const crfField = collectedDomain
    ? resolveFieldLabel(
        crfDataset,
        collectedDomain,
        "collected",
        endpointTokens,
        paramCode
      )
    : null;
  const crfStage: EndpointLineageStage =
    collectedHasRows && crfField
      ? {
          id: "crf",
          label: "CRF field",
          value: crfField.value,
          detail: crfField.detail,
          status: "linked",
        }
      : {
          id: "crf",
          label: "CRF field",
          value: "Unlinked",
          detail: "No collected source records traced for this endpoint.",
          status: "missing",
        };

  const sdtmHasRows =
    (activityTrace?.sdtm.total ?? 0) > 0 || (resultTrace?.sdtm.total ?? 0) > 0;
  const sdtmDomain =
    activityDomain ??
    activityTrace?.sdtm.items[0]?.dataset ??
    resultTrace?.sdtm.items[0]?.dataset ??
    null;
  const sdtmDataset = sdtmDomain
    ? pickDataset(context.run, "sdtm", sdtmDomain)
    : undefined;
  const sdtmField = sdtmDomain
    ? resolveFieldLabel(
        sdtmDataset,
        sdtmDomain,
        "sdtm",
        endpointTokens,
        paramCode
      )
    : null;
  const sdtmStage: EndpointLineageStage =
    sdtmHasRows && sdtmField
      ? {
          id: "sdtm",
          label: "SDTM variable",
          value: sdtmField.value,
          detail: sdtmField.detail,
          status: "linked",
        }
      : {
          id: "sdtm",
          label: "SDTM variable",
          value: "Unlinked",
          detail: "No SDTM tabulation records traced for this endpoint.",
          status: "missing",
        };

  const adamHasRows = (resultTrace?.adam.total ?? 0) > 0;
  const adamStage: EndpointLineageStage = adamHasRows
    ? {
        id: "adam",
        label: "ADaM parameter",
        value: extractParameterLabel(matchedAnalysis, subset, resultTrace),
        detail: `${resultTrace?.adam.total.toLocaleString("en-US") ?? 0} analysis rows · ${matchedAnalysis.name}`,
        status: "linked",
      }
    : {
        id: "adam",
        label: "ADaM parameter",
        value: "Unlinked",
        detail: "No ADaM analysis rows traced for this endpoint.",
        status: "missing",
      };

  const displayOutput =
    resultTrace?.results.items.find((item) => item.display)?.display ?? null;
  const fallbackOutput = outputForAnalysis(context.outputs, matchedAnalysis.id);
  const arsOutputName =
    displayOutput?.outputName ?? fallbackOutput?.name ?? null;
  const arsOutputId =
    displayOutput?.outputId ?? fallbackOutput?.outputId ?? null;
  const arsStage: EndpointLineageStage =
    arsOutputName && arsOutputId
      ? {
          id: "ars",
          label: "ARS output",
          value: `${arsOutputName} (${arsOutputId})`,
          detail: `${matchedAnalysis.id} · ${resultTrace?.results.total ?? matchedAnalysis.results.length} results`,
          status: "linked",
        }
      : {
          id: "ars",
          label: "ARS output",
          value: "Unlinked",
          detail: "No ARS output display linked to this analysis.",
          status: "missing",
        };

  const stages: readonly EndpointLineageStage[] = [
    endpointStage,
    activityStage,
    crfStage,
    sdtmStage,
    adamStage,
    arsStage,
  ];
  const complete = stages.every((stage) => stage.status === "linked");

  return {
    status: complete ? "complete" : "partial",
    stages,
  };
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isEndpointTarget(value: unknown): value is EndpointLineageTarget {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.name === "string";
}

/**
 * Validates an untrusted message payload arriving at the lineage host.
 * Returns `null` when the payload does not conform to the protocol.
 */
export function parseStudyLineageCommand(
  data: unknown
): StudyLineageCommand | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (record.protocolVersion !== STUDY_LINEAGE_PROTOCOL_VERSION) {
    return null;
  }

  if (record.kind === "resolve") {
    if (!isNonNegativeSafeInteger(record.sequenceId)) return null;
    if (
      typeof record.studyId !== "string" ||
      typeof record.revisionId !== "string"
    ) {
      return null;
    }
    if (
      !Array.isArray(record.endpoints) ||
      !record.endpoints.every(isEndpointTarget)
    ) {
      return null;
    }
    return {
      protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
      kind: "resolve",
      sequenceId: record.sequenceId,
      studyId: record.studyId,
      revisionId: record.revisionId,
      usdm: record.usdm,
      selection: record.selection as UsdmStudySelection | undefined,
      endpoints: record.endpoints,
    };
  }

  if (record.kind === "cancel") {
    if (
      record.sequenceId !== undefined &&
      !isNonNegativeSafeInteger(record.sequenceId)
    ) {
      return null;
    }
    return {
      protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
      kind: "cancel",
      ...(record.sequenceId !== undefined
        ? { sequenceId: record.sequenceId }
        : {}),
    };
  }

  return null;
}
