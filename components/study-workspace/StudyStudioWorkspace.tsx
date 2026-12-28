"use client";

import dynamic from "next/dynamic";
import { useRef, useState, type KeyboardEvent } from "react";
import type { StudyWorkspace } from "@/lib/study-workspace";
import { useStudioHashParams } from "@/hooks/useStudioHashParams";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import {
  StudyDesignPanel,
  StudyStudioShell,
  type StudyApplyFn,
} from "./StudyDesignPanel";
import {
  useStudyPipelineLineage,
  type StudyPipelineLineage,
} from "./useStudyPipelineLineage";

/** The five work areas of Clinical Study Studio in protocol build order. */
const STUDY_STUDIO_TABS = [
  {
    id: "design",
    title: "Design",
    summary: "Arms by epochs, the elements in each cell, and interventions.",
  },
  {
    id: "schedule",
    title: "Schedule",
    summary: "Visits ordered by study day and the activities planned at each.",
  },
  {
    id: "narrative",
    title: "Narrative",
    summary: "Objectives, nested endpoints, and eligibility criteria.",
  },
  {
    id: "analysis",
    title: "Analysis intent",
    summary:
      "Estimands, analysis populations, and intercurrent event strategies.",
  },
  {
    id: "randomization",
    title: "Randomization",
    summary: "Allocation schemes, checked by simulation before use.",
  },
] as const;

type StudyStudioTabId = (typeof STUDY_STUDIO_TABS)[number]["id"];
type LazyStudyStudioTabId = Exclude<StudyStudioTabId, "design">;

function StudyTabPanelSkeleton({ label }: { readonly label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex min-h-[16rem] items-center justify-center rounded-lg border border-white/[0.08] bg-[#13151a] p-6 text-sm text-slate-300"
    >
      Loading {label}…
    </div>
  );
}

const loadSchedulePanel = () =>
  import("./StudySchedulePanel").then((mod) => mod.StudySchedulePanel);

const loadNarrativePanel = () =>
  import("./StudyNarrativePanel").then((mod) => mod.StudyNarrativePanel);

const loadAnalysisPanel = () =>
  import("./StudyAnalysisPanel").then((mod) => mod.StudyAnalysisPanel);

const loadRandomizationWorkspace = () =>
  import("@/components/randomization/RandomizationWorkspace").then(
    (mod) => mod.RandomizationWorkspace
  );

const LAZY_TAB_LOADERS: Readonly<
  Record<LazyStudyStudioTabId, () => Promise<unknown>>
> = {
  schedule: loadSchedulePanel,
  narrative: loadNarrativePanel,
  analysis: loadAnalysisPanel,
  randomization: loadRandomizationWorkspace,
};

const prefetchedTabPanels = new Set<LazyStudyStudioTabId>();

function prefetchTabPanel(tabId: StudyStudioTabId): void {
  if (tabId === "design" || prefetchedTabPanels.has(tabId)) {
    return;
  }
  prefetchedTabPanels.add(tabId);
  void LAZY_TAB_LOADERS[tabId]().catch(() => {
    prefetchedTabPanels.delete(tabId);
  });
}

const StudySchedulePanel = dynamic(loadSchedulePanel, {
  ssr: false,
  loading: () => <StudyTabPanelSkeleton label="schedule of activities" />,
});

const StudyNarrativePanel = dynamic(loadNarrativePanel, {
  ssr: false,
  loading: () => <StudyTabPanelSkeleton label="study narrative" />,
});

const StudyAnalysisPanel = dynamic(loadAnalysisPanel, {
  ssr: false,
  loading: () => <StudyTabPanelSkeleton label="analysis intent" />,
});

const RandomizationWorkspace = dynamic(loadRandomizationWorkspace, {
  ssr: false,
  loading: () => <StudyTabPanelSkeleton label="randomization workspace" />,
});

/** The hash parameter that names the open work area, as `#view=randomization`. */
const VIEW_PARAM = "view";

function isTabId(value: string): value is StudyStudioTabId {
  return STUDY_STUDIO_TABS.some((tab) => tab.id === value);
}

const MONO = "font-[family-name:var(--font-geist-mono)] tabular-nums";

/**
 * Tabbed Clinical Study Studio workspace: connects Design, Schedule,
 * Narrative, Analysis intent, and Randomization over one open study, revision
 * bar, undo/redo history, and browser draft repository.
 */
export function StudyStudioWorkspace({
  repository,
  pipelineLineage,
}: {
  readonly repository?: StudyRepositoryClient;
  readonly pipelineLineage?: StudyPipelineLineage | null;
} = {}) {
  // The open work area lives in the URL hash, so `#view=randomization`
  // links straight to it and Back returns to the previous area (#4016).
  const { getParam, setParam } = useStudioHashParams();
  const requested = getParam(VIEW_PARAM);
  const activeTab: StudyStudioTabId = isTabId(requested) ? requested : "design";
  const setActiveTab = (id: StudyStudioTabId) =>
    setParam(VIEW_PARAM, id === "design" ? null : id);

  return (
    <StudyStudioShell repository={repository}>
      {({ studyId, workspace, apply, resetKey, clearError }) => (
        <StudyStudioWorkspaceBody
          studyId={studyId}
          workspace={workspace}
          apply={apply}
          resetKey={resetKey}
          clearError={clearError}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          pipelineLineage={pipelineLineage}
        />
      )}
    </StudyStudioShell>
  );
}

function StudyStudioWorkspaceBody({
  studyId,
  workspace,
  apply,
  resetKey,
  clearError,
  activeTab,
  setActiveTab,
  pipelineLineage,
}: {
  readonly studyId: string;
  readonly workspace: StudyWorkspace;
  readonly apply: StudyApplyFn;
  readonly resetKey: number;
  readonly clearError: () => void;
  readonly activeTab: StudyStudioTabId;
  readonly setActiveTab: (id: StudyStudioTabId) => void;
  readonly pipelineLineage?: StudyPipelineLineage | null;
}) {
  const [metadataFocusTick, setMetadataFocusTick] = useState(0);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const {
    lineage: resolvedLineage,
    loading: lineageLoading,
    error: lineageError,
    retry: retryLineage,
  } = useStudyPipelineLineage({
    studyId,
    workspace,
    enabled: activeTab === "narrative" || activeTab === "analysis",
    explicitLineage: pipelineLineage,
  });

  const selectTab = (id: StudyStudioTabId, focus = false) => {
    setActiveTab(id);
    clearError();
    if (focus) {
      tabRefs.current[id]?.focus();
    }
  };

  const openMetadataInspector = () => {
    setActiveTab("design");
    clearError();
    setMetadataFocusTick((n) => n + 1);
    requestAnimationFrame(() => {
      document.getElementById("study-metadata-protocol-id")?.focus();
    });
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % STUDY_STUDIO_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (index - 1 + STUDY_STUDIO_TABS.length) % STUDY_STUDIO_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STUDY_STUDIO_TABS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectTab(STUDY_STUDIO_TABS[nextIndex].id, true);
    }
  };

  const currentTabMeta =
    STUDY_STUDIO_TABS.find((t) => t.id === activeTab) ?? STUDY_STUDIO_TABS[0];

  return (
    <div className="space-y-3.5">
      <div
        role="tablist"
        aria-label="Study work areas"
        className="flex flex-nowrap gap-1.5 overflow-x-auto sm:grid sm:grid-cols-5 sm:gap-2 sm:overflow-visible"
      >
        {STUDY_STUDIO_TABS.map((tab, index) => {
          const selected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              id={`study-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={selected ? `study-panel-${tab.id}` : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onMouseEnter={() => {
                if (!selected) prefetchTabPanel(tab.id);
              }}
              onFocus={() => {
                if (!selected) prefetchTabPanel(tab.id);
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3 py-2 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.99] sm:min-w-0 ${
                selected
                  ? "border-amber-400 bg-[#1a1d23] text-white"
                  : "border-white/[0.08] bg-[#13151a] text-slate-300 hover:border-slate-500 hover:bg-[#1a1d23]/70"
              }`}
            >
              <span
                className={`${MONO} text-xs font-semibold ${
                  selected ? "text-amber-300" : "text-slate-400"
                }`}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="truncate text-xs font-semibold tracking-[-0.01em] sm:text-sm">
                {tab.title}
              </span>
            </button>
          );
        })}
      </div>

      <div
        id={`study-panel-${currentTabMeta.id}`}
        role="tabpanel"
        aria-labelledby={`study-tab-${currentTabMeta.id}`}
        tabIndex={0}
        className="min-w-0 space-y-5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
      >
        <div className="border-b border-white/[0.08] pb-3">
          <h2 className="text-lg font-semibold tracking-[-0.025em] sm:text-xl">
            {currentTabMeta.title}
          </h2>
          <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-slate-300 sm:text-sm">
            {currentTabMeta.summary}
          </p>
        </div>

        {activeTab === "design" && (
          <StudyDesignPanel
            key={`design:${studyId}:${resetKey}:${metadataFocusTick}`}
            workspace={workspace}
            apply={apply}
          />
        )}
        {activeTab === "schedule" && (
          <StudySchedulePanel
            key={`schedule:${studyId}:${resetKey}`}
            workspace={workspace}
            apply={apply}
          />
        )}
        {activeTab === "narrative" && (
          <StudyNarrativePanel
            key={`narrative:${studyId}:${resetKey}`}
            studyId={studyId}
            workspace={workspace}
            apply={apply}
            pipelineLineage={resolvedLineage}
            pipelineLineageLoading={lineageLoading}
            pipelineLineageError={lineageError}
            onRetryPipelineLineage={retryLineage}
          />
        )}
        {activeTab === "analysis" && (
          <StudyAnalysisPanel
            key={`analysis:${studyId}:${resetKey}`}
            studyId={studyId}
            workspace={workspace}
            apply={apply}
            pipelineLineage={resolvedLineage}
            pipelineLineageLoading={lineageLoading}
            pipelineLineageError={lineageError}
            onRetryPipelineLineage={retryLineage}
          />
        )}
        {activeTab === "randomization" && (
          <RandomizationWorkspace
            workspace={workspace}
            apply={apply}
            onEditMetadata={openMetadataInspector}
          />
        )}
      </div>
    </div>
  );
}
