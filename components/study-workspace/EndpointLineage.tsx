"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { IntentLink } from "@/components/ui/IntentLink";
import {
  buildUnlinkedEndpointChain,
  createEndpointLineageContext,
  resolveEndpointLineageChain,
  type EndpointLineageChain,
  type EndpointLineageContext,
  type EndpointLineageTarget,
  type ResolvedStudyLineage,
} from "./lineage-host";
import type { StudyPipelineLineage } from "./useStudyPipelineLineage";

export {
  createEndpointLineageContext,
  resolveEndpointLineageChain,
  type EndpointLineageContext,
};

const MONO = "font-[family-name:var(--font-geist-mono)] tabular-nums";
const PIPELINE_LINK_CLASS =
  "inline-flex min-h-11 shrink-0 items-center rounded px-2.5 py-2 text-xs text-amber-300 underline underline-offset-4 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400";
const SKELETON_STAGES = [0, 1, 2, 3, 4, 5] as const;

function isResolvedStudyLineage(
  value: StudyPipelineLineage
): value is ResolvedStudyLineage {
  return "chains" in value;
}

function buildStudyDataHandoffHref(
  studyId?: string,
  endpointId?: string
): string {
  const params = new URLSearchParams();
  const trimmedStudy = studyId?.trim();
  const trimmedEndpoint = endpointId?.trim();
  if (trimmedStudy) {
    params.set("study", trimmedStudy);
  }
  if (trimmedEndpoint) {
    params.set("endpoint", trimmedEndpoint);
  }
  const query = params.toString();
  return query ? `/study-data?${query}` : "/study-data";
}

function resolveDisplayChain(
  endpoint: EndpointLineageTarget,
  lineage: StudyPipelineLineage | null | undefined
): EndpointLineageChain {
  if (!lineage) {
    return resolveEndpointLineageChain(endpoint, null);
  }
  if (isResolvedStudyLineage(lineage)) {
    if (lineage.status === "no-run") {
      return resolveEndpointLineageChain(endpoint, null);
    }
    return lineage.chains[endpoint.id] ?? buildUnlinkedEndpointChain(endpoint);
  }
  return resolveEndpointLineageChain(endpoint, lineage);
}

/**
 * Read-only, keyboard-navigable pipeline lineage strip for one study endpoint.
 * Displays the six-stage chain from endpoint through schedule activity, CRF
 * field, SDTM variable, ADaM parameter, and ARS output derived via public
 * `@/lib/study-data` exports without mutating the study workspace.
 */
export function EndpointLineage({
  endpoint,
  lineage,
  studyId,
  loading = false,
  error = null,
  onRetry,
}: {
  readonly endpoint: EndpointLineageTarget;
  readonly lineage?: StudyPipelineLineage | null;
  readonly studyId?: string;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly onRetry?: () => void;
}) {
  const chain = useMemo(
    () => resolveDisplayChain(endpoint, lineage),
    [endpoint, lineage]
  );
  const [selectedIndex, setSelectedIndex] = useState(0);
  const stageRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const safeIndex = selectedIndex < chain.stages.length ? selectedIndex : 0;
  const activeStage = chain.stages[safeIndex];
  const handoffHref = buildStudyDataHandoffHref(
    studyId ?? lineage?.studyId,
    endpoint.id
  );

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

  if (loading && !lineage) {
    return (
      <section
        aria-label={`Pipeline lineage for ${endpoint.name || endpoint.id}`}
        aria-busy="true"
        className="@container min-w-0 space-y-2.5 rounded border border-white/[0.08] bg-[#13151a]/90 p-3"
      >
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span
              className={`${MONO} text-[11px] uppercase tracking-wider text-slate-300`}
            >
              Pipeline lineage
            </span>
            <span
              className={`${MONO} rounded border border-white/[0.08] bg-[#0d0e11] px-1.5 py-0.5 text-[10px] uppercase text-slate-300`}
            >
              Deriving lineage…
            </span>
          </div>
          <span
            aria-hidden="true"
            className="inline-flex min-h-11 w-40 rounded bg-white/[0.04] motion-safe:animate-pulse"
          />
        </div>

        <div
          aria-hidden="true"
          className="grid gap-1.5 @md:grid-cols-2 @2xl:grid-cols-6"
        >
          {SKELETON_STAGES.map((slot) => (
            <div
              key={slot}
              className="flex min-h-12 flex-col justify-between gap-1.5 rounded border border-white/[0.08] bg-[#0d0e11] px-2.5 py-2 motion-safe:animate-pulse"
            >
              <span className="block h-2.5 w-16 rounded bg-white/[0.08]" />
              <span className="block h-3 w-24 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>

        <p className="min-h-4 text-xs text-slate-400">
          Deriving six-stage pipeline lineage…
        </p>
      </section>
    );
  }

  if (error && !lineage) {
    return (
      <section
        aria-label={`Pipeline lineage for ${endpoint.name || endpoint.id}`}
        className="min-w-0 rounded border border-white/[0.08] bg-[#13151a]/80 px-3 py-2"
      >
        <WorkbenchErrorBanner
          prefix="Pipeline lineage failed: "
          message={error}
          onRetry={onRetry}
          retryLabel="Retry"
          className="mb-0"
        />
      </section>
    );
  }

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
          <IntentLink href={handoffHref} className={PIPELINE_LINK_CLASS}>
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
        <IntentLink href={handoffHref} className={PIPELINE_LINK_CLASS}>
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
