"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  DEFAULT_LINEAGE_LIMIT,
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  DEMO_301_STUDY,
  buildTlfOutputs,
  createLineageIndex,
  runPipeline,
  type ArsAnalysis,
  type ArsCondition,
  type ArsDataSubset,
  type ArsWhereClause,
  type Dataset,
  type LineageIndex,
  type LineageTrace,
  type PipelineRun,
  type StudyDefinition,
  type TlfOutputs,
} from "@/lib/study-data";
import type { StudyWorkspace } from "@/lib/study-workspace";
import { IntentLink } from "@/components/ui/IntentLink";

const MONO = "font-[family-name:var(--font-geist-mono)] tabular-nums";

/** Read-only pipeline run artifacts and lineage index for one study. */
export interface EndpointLineageContext {
  readonly studyId: string;
  readonly definition: StudyDefinition;
  readonly run: PipelineRun;
  readonly outputs: TlfOutputs;
  readonly lineageIndex: LineageIndex;
}

/** Minimal endpoint descriptor accepted by `EndpointLineage`. */
interface EndpointLineageTarget {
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
interface EndpointLineageChain {
  readonly status: "no-run" | "complete" | "partial";
  readonly stages: readonly EndpointLineageStage[];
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

let cachedDemo301Lineage: EndpointLineageContext | null = null;

/**
 * Builds a read-only `EndpointLineageContext` from public `@/lib/study-data`
 * pipeline artifacts using `createLineageIndex`.
 */
export function createEndpointLineageContext(
  definition: StudyDefinition,
  run: PipelineRun,
  outputs: TlfOutputs
): EndpointLineageContext {
  return {
    studyId: definition.studyId,
    definition,
    run,
    outputs,
    lineageIndex: createLineageIndex(definition, run, outputs),
  };
}

/**
 * Resolves a read-only pipeline lineage context for a workspace study when a
 * pipeline run is available for it (currently `DEMO-301`). Returns `null` for
 * studies that have not been run through the pipeline (such as blank studies
 * or TAVR references). Never mutates `workspace`.
 */
export function resolveStudyPipelineLineage(
  studyId: string,
  workspace: StudyWorkspace
): EndpointLineageContext | null {
  const studyName = workspace.usdm.study.name;
  const isDemo301 =
    studyId === DEMO_301_STUDY.studyId || studyName === DEMO_301_STUDY.studyId;
  if (!isDemo301) {
    return null;
  }
  if (!cachedDemo301Lineage) {
    const run = runPipeline(DEMO_301_STUDY, {
      seed: DEFAULT_SEED,
      nSubjects: DEFAULT_SUBJECT_COUNT,
    });
    const outputs = buildTlfOutputs(DEMO_301_STUDY, run);
    cachedDemo301Lineage = createEndpointLineageContext(
      DEMO_301_STUDY,
      run,
      outputs
    );
  }
  return cachedDemo301Lineage;
}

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
    return lineageIndex.trace(origin, { limit: DEFAULT_LINEAGE_LIMIT });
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

/**
 * Read-only, keyboard-navigable pipeline lineage strip for one study endpoint.
 * Displays the six-stage chain from endpoint through schedule activity, CRF
 * field, SDTM variable, ADaM parameter, and ARS output without mutating the
 * study workspace.
 */
export function EndpointLineage({
  endpoint,
  lineage,
}: {
  readonly endpoint: EndpointLineageTarget;
  readonly lineage?: EndpointLineageContext | null;
}) {
  const chain = useMemo(
    () => resolveEndpointLineageChain(endpoint, lineage),
    [endpoint, lineage]
  );
  const [selectedIndex, setSelectedIndex] = useState(0);
  const stageRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const safeIndex = selectedIndex < chain.stages.length ? selectedIndex : 0;
  const activeStage = chain.stages[safeIndex];

  const handleStageKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    const count = chain.stages.length;
    if (count === 0) return;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = count - 1;
    }
    if (next !== null) {
      event.preventDefault();
      setSelectedIndex(next);
      stageRefs.current[next]?.focus();
    }
  };

  if (chain.status === "no-run") {
    return (
      <section
        aria-label={`Pipeline lineage for ${endpoint.name || endpoint.id}`}
        className="min-w-0 rounded border border-white/[0.08] bg-[#13151a]/80 px-3 py-2 text-xs text-slate-400"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words">
            <span className={`${MONO} uppercase tracking-wider text-slate-300`}>
              Pipeline lineage
            </span>
            {" · "}
            No pipeline run recorded for this study yet.
          </p>
          <IntentLink
            href="/study-data"
            className="shrink-0 text-amber-300 underline underline-offset-4 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Run in Study Data Pipeline
          </IntentLink>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={`Pipeline lineage for ${endpoint.name || endpoint.id}`}
      className="@container min-w-0 space-y-2.5 rounded border border-white/[0.08] bg-[#13151a]/90 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`${MONO} text-[11px] uppercase tracking-wider text-slate-300`}
          >
            Pipeline lineage
          </span>
          <span
            className={`${MONO} rounded border px-1.5 py-0.5 text-[10px] uppercase ${
              chain.status === "complete"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/40 bg-amber-500/10 text-amber-200"
            }`}
          >
            {chain.status === "complete"
              ? "Complete 6-stage chain"
              : "Partial lineage"}
          </span>
        </div>
        <IntentLink
          href="/study-data"
          className="text-xs text-amber-300 underline underline-offset-4 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          Inspect in Study Data Pipeline
        </IntentLink>
      </div>

      <ol
        aria-label={`Six-stage lineage chain for ${endpoint.name || endpoint.id}`}
        className="grid gap-1.5 @md:grid-cols-2 @2xl:grid-cols-6"
      >
        {chain.stages.map((stage, index) => {
          const isSelected = index === safeIndex;
          const isLinked = stage.status === "linked";
          return (
            <li key={stage.id} className="min-w-0">
              <button
                ref={(node) => {
                  stageRefs.current[index] = node;
                }}
                type="button"
                aria-pressed={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setSelectedIndex(index)}
                onKeyDown={(event) => handleStageKeyDown(event, index)}
                className={`flex min-h-12 w-full min-w-0 flex-col justify-between gap-1 rounded border px-2.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.98] ${
                  isSelected
                    ? "border-amber-400 bg-[#1a1d23] text-[#f4f4f6]"
                    : isLinked
                      ? "border-white/[0.08] bg-[#0d0e11] text-slate-200 hover:border-slate-500"
                      : "border-amber-500/30 bg-[#0d0e11]/70 text-amber-200 hover:border-amber-400/60"
                }`}
              >
                <span className="flex w-full items-center justify-between gap-1">
                  <span
                    className={`${MONO} text-[10px] uppercase tracking-wider text-slate-400`}
                  >
                    {String(index + 1).padStart(2, "0")} {stage.label}
                  </span>
                  <span
                    className={`${MONO} shrink-0 text-[10px] ${
                      isLinked ? "text-emerald-300" : "text-amber-300"
                    }`}
                  >
                    {isLinked ? "Linked" : "Missing"}
                  </span>
                </span>
                <span className="block w-full break-words text-xs font-medium text-[#f4f4f6]">
                  {stage.value}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {activeStage && (
        <p className="break-words text-xs text-slate-300">
          <span className={`${MONO} text-slate-400`}>
            {activeStage.label}:{" "}
          </span>
          {activeStage.detail}
        </p>
      )}
    </section>
  );
}
