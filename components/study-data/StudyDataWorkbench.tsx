"use client";

import {
  CLINICAL_STANDARDS_PROFILE,
  type UsdmStudySelection,
} from "@/lib/clinical-standards";
import {
  resolveStudyRandomizationPlan,
  type StudyRepositoryRecord,
} from "@/lib/study-workspace";
import { StudyRepositoryBar } from "@/components/clinical/StudyRepositoryBar";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { useStudyRepository } from "@/components/clinical/useStudyRepository";
import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { isEmptyRunDiff, type RunDiff } from "@/lib/study-data/diff";
import {
  CONFORMANCE_RULES_VERSION,
  MESSY_DATA_SCENARIOS,
  PACKAGE_FORMAT_VERSION,
} from "@/lib/study-data/metadata";
import { SYNTHETIC_DATA_NOTICE } from "@/lib/study-data/presets";
import {
  coreViewReport,
  loadRecordedCoreFindings,
  type RecordedFindings,
} from "@/lib/study-data/review";
import type {
  DataLayer,
  ScenarioId,
  StudyDesignDefinition,
} from "@/lib/study-data/types";
import type {
  LineageOrigin,
  LineageRecord,
  LineageResult,
  LineageTrace,
} from "@/lib/study-data";
import { useAnnouncer } from "@/components/providers/A11yProvider";
import {
  AllocationPlanField,
  type AllocationChoice,
  type AllocationPlanOption,
} from "./AllocationPlanField";
import type { RailStageId } from "./copy";
import type { RowReveal } from "./DatasetViewer";
import {
  STUDY_DATA_HANDOFF_SOURCE,
  takeStudyHandoff,
  type TakenHandoff,
} from "./handoff-storage";
import {
  createPipelineClient,
  PipelineCancelledError,
  type PipelineClient,
} from "./pipeline-client";
import {
  ROW_PAGE_SIZE,
  TRACE_LIMIT,
  type AllocationRequest,
  type DatasetQuery,
  type FindingsQuery,
  type InjectedIssue,
  type PackageKind,
  type PreparedStudy,
  type RunSummary,
} from "./protocol";
import type { ScheduleDesign } from "./ScheduleViewer";
import { StageRail, type DefinitionCounts } from "./StageRail";
import { StudySummaryCard, coreSummaryStatus } from "./StudySummaryCard";
import { TlfPanel } from "./TlfPanel";
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  EYEBROW,
  FIELD,
  HEADING,
  PANEL,
} from "./ui";

function TabPanelSkeleton({ label }: { readonly label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={`${PANEL} flex min-h-[20rem] items-center justify-center p-6 text-sm text-slate-300`}
    >
      Loading {label}…
    </div>
  );
}

function SecondaryPanelSkeleton({ label }: { readonly label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={`${PANEL} mt-6 p-4 text-xs text-slate-300 sm:p-5`}
    >
      Loading {label}…
    </div>
  );
}

function LineageExplorerSkeleton() {
  return (
    <section
      aria-label="Lineage explorer"
      aria-busy="true"
      className="border-t border-white/[0.08] py-12 sm:py-16"
    >
      <p className={EYEBROW}>Lineage / 04</p>
      <div role="status" className="mt-4 min-h-6 text-sm text-slate-300">
        Loading lineage explorer…
      </div>
    </section>
  );
}

const ConformancePanel = dynamic(
  () => import("./ConformancePanel").then((mod) => mod.ConformancePanel),
  {
    ssr: false,
    loading: () => <TabPanelSkeleton label="conformance checks" />,
  }
);

const DatasetViewer = dynamic(
  () => import("./DatasetViewer").then((mod) => mod.DatasetViewer),
  {
    ssr: false,
    loading: () => <TabPanelSkeleton label="dataset viewer" />,
  }
);

const DefineViewer = dynamic(
  () => import("./DefineViewer").then((mod) => mod.DefineViewer),
  {
    ssr: false,
    loading: () => <TabPanelSkeleton label="Define-XML viewer" />,
  }
);

const ReviewerGuidePanel = dynamic(
  () => import("./ReviewerGuidePanel").then((mod) => mod.ReviewerGuidePanel),
  {
    ssr: false,
    loading: () => <TabPanelSkeleton label="reviewer guides" />,
  }
);

const ScheduleViewer = dynamic(
  () => import("./ScheduleViewer").then((mod) => mod.ScheduleViewer),
  {
    ssr: false,
    loading: () => <TabPanelSkeleton label="study definition" />,
  }
);

const TraceNumberPath = dynamic(
  () => import("./TraceNumberPath").then((mod) => mod.TraceNumberPath),
  {
    ssr: false,
    loading: () => <TabPanelSkeleton label="number trace" />,
  }
);

const HandoffPanel = dynamic(
  () => import("./HandoffPanel").then((mod) => mod.HandoffPanel),
  {
    ssr: false,
    loading: () => <SecondaryPanelSkeleton label="study handoff summary" />,
  }
);

const InjectedIssuePanel = dynamic(
  () => import("./InjectedIssuePanel").then((mod) => mod.InjectedIssuePanel),
  {
    ssr: false,
    loading: () => <SecondaryPanelSkeleton label="injected issue summary" />,
  }
);

const RunDiffPanel = dynamic(
  () => import("./RunDiffPanel").then((mod) => mod.RunDiffPanel),
  {
    ssr: false,
    loading: () => <SecondaryPanelSkeleton label="run comparison" />,
  }
);

const SandboxEditPanel = dynamic(
  () => import("./SandboxEditPanel").then((mod) => mod.SandboxEditPanel),
  {
    ssr: false,
    loading: () => <SecondaryPanelSkeleton label="visit window editor" />,
  }
);

const LineageExplorer = dynamic(
  () => import("./LineageExplorer").then((mod) => mod.LineageExplorer),
  {
    ssr: false,
    loading: () => <LineageExplorerSkeleton />,
  }
);

type TabId =
  | "datasets"
  | "conformance"
  | "define"
  | "guides"
  | "tlf"
  | "trace"
  | "schedule";

const TABS: readonly { id: TabId; label: string }[] = [
  { id: "tlf", label: "Tables and figures" },
  { id: "trace", label: "Trace a number" },
  { id: "datasets", label: "Datasets" },
  { id: "conformance", label: "Conformance" },
  { id: "define", label: "Define-XML" },
  { id: "guides", label: "Reviewer guides" },
  { id: "schedule", label: "Study definition" },
];

const STAGE_TARGETS: Readonly<
  Record<RailStageId, { tab: TabId; dataset?: string }>
> = {
  usdm: { tab: "schedule" },
  collected: { tab: "datasets", dataset: "collected:DM" },
  sdtm: { tab: "datasets", dataset: "sdtm:DM" },
  conformance: { tab: "conformance" },
  adam: { tab: "datasets", dataset: "adam:ADSL" },
  define: { tab: "define" },
  tlf: { tab: "tlf" },
};

/** Inputs shown before any run, from the server page. */
interface StudyDataWorkbenchProps {
  readonly design: ScheduleDesign;
  readonly definitionCounts: DefinitionCounts;
  readonly limits: { readonly min: number; readonly max: number };
  readonly defaults: { readonly seed: number; readonly nSubjects: number };
  readonly repository?: StudyRepositoryClient;
}

type RunStatus = "running" | "ready" | "error" | "restoring" | "waiting";

/** A study handed over from CRF Studio or loaded from the shared repository, once checked. */
interface Handoff {
  readonly study: unknown;
  readonly selection?: UsdmStudySelection;
  readonly prepared: Extract<PreparedStudy, { ok: true }>;
  /** Ready randomization plans in the study's workspace (#4015). */
  readonly plans?: readonly AllocationPlanOption[];
}

/** The ready randomization plans of a repository study's workspace. */
function readyPlans(
  record: StudyRepositoryRecord
): readonly AllocationPlanOption[] {
  return record.workspace.randomizationPlans.flatMap((plan) => {
    const resolved = resolveStudyRandomizationPlan(record.workspace, plan.id);
    return resolved.status === "ready"
      ? [{ id: plan.id, name: plan.name, request: resolved.request }]
      : [];
  });
}

function handoffNotice(taken: TakenHandoff, prepared?: PreparedStudy): string {
  if (taken.status === "missing") {
    return "No study was handed over from CRF Studio in this tab, so the page runs DEMO-301. In CRF Studio, open a study and press Run the pipeline in the Verify and ship stage.";
  }
  if (taken.status === "unreadable") {
    return "The study handed over from CRF Studio could not be read from this tab's storage, so the page runs DEMO-301.";
  }
  if (prepared && !prepared.ok) {
    const what =
      prepared.problem === "schema"
        ? `fails the USDM v${CLINICAL_STANDARDS_PROFILE.USDM} schema (${prepared.total.toLocaleString("en-US")} ${prepared.total === 1 ? "issue" : "issues"}, first: ${prepared.issues[0]})`
        : `cannot be read as a study: ${prepared.issues[0]}`;
    return `The study handed over from CRF Studio ${what}, so the page runs DEMO-301.`;
  }
  return "";
}

const MAX_SEED = 4294967295;

/** One sentence on where the gate caught an injected scenario. */
function injectedAnnouncement(injected: InjectedIssue): string {
  const { scenario, subject, caught } = injected;
  if (subject === null) {
    return `${scenario.title}: no subject was eligible, so nothing was changed.`;
  }
  if (scenario.expected.findings.length === 0) {
    return `${scenario.title} injected into ${subject}; the gate raises no finding for it by design.`;
  }
  return caught.length > 0
    ? `${scenario.title} injected into ${subject}; the gate caught it with ${caught.length} ${caught.length === 1 ? "finding" : "findings"}.`
    : `${scenario.title} injected into ${subject}; the gate did not catch it.`;
}

function parseWhole(text: string): number | null {
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : null;
}

function saveFile(
  bytes: Uint8Array,
  fileName: string,
  type = "application/zip"
) {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy.buffer], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function subscribeLocationSearch(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

function getLocationSearchSnapshot(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

function getServerSearchSnapshot(): string {
  return "";
}

/**
 * The interactive part of /study-data: run controls, the stage rail, the
 * viewers and the lineage explorer. The pipeline itself runs in a Web
 * Worker that loads on the first run (see `pipeline-client.ts`).
 */
export function StudyDataWorkbench({
  design,
  definitionCounts,
  limits,
  defaults,
  repository: customRepository,
}: StudyDataWorkbenchProps) {
  const { announce } = useAnnouncer();
  const { snapshot: repoSnapshot, repository } =
    useStudyRepository(customRepository);
  const locationSearch = useSyncExternalStore(
    subscribeLocationSearch,
    getLocationSearchSnapshot,
    getServerSearchSnapshot
  );
  const arrivalParams = useMemo(() => {
    const params = new URLSearchParams(locationSearch);
    const study = params.get("study")?.trim() || null;
    const endpoint = params.get("endpoint")?.trim() || null;
    return { study, endpoint };
  }, [locationSearch]);
  const clientRef = useRef<PipelineClient | null>(null);
  const runToken = useRef(0);
  const repoPrepToken = useRef(0);
  const loadedRepoRef = useRef<{
    studyId: string;
    revisionId: string;
  } | null>(null);
  const explicitHandoffRef = useRef(false);
  const lineageHeading = useRef<HTMLHeadingElement>(null);
  const lineageFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const workspaceRef = useRef<HTMLDivElement>(null);
  const pendingCellFocus = useRef<string | null>(null);
  const seedId = useId();
  const subjectsId = useId();
  const seedHelpId = useId();
  const subjectsHelpId = useId();
  const scenarioId = useId();
  const scenarioHelpId = useId();

  const [seedText, setSeedText] = useState(String(defaults.seed));
  const [subjectsText, setSubjectsText] = useState(String(defaults.nSubjects));
  const [scenario, setScenario] = useState<ScenarioId | "">("");
  const [loadedRepoBinding, setLoadedRepoBinding] = useState<{
    readonly studyId: string;
    readonly revisionId: string;
  } | null>(null);
  const [inputError, setInputError] = useState<{
    seed?: string;
    subjects?: string;
  }>({});
  const [status, setStatus] = useState<RunStatus>("running");
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [allocationChoice, setAllocationChoice] =
    useState<AllocationChoice | null>(null);
  // The plan the last started run used, so Cancel restores it as it was.
  const runAllocation = useRef<AllocationRequest | undefined>(undefined);
  const [handoffMessage, setHandoffMessage] = useState("");
  const handoffTaken = useRef<TakenHandoff | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [runDiff, setRunDiff] = useState<RunDiff | null>(null);
  const [mode, setMode] = useState<"worker" | "main-thread" | "idle">("idle");
  const [tab, setTab] = useState<TabId>("tlf");
  const [datasetKey, setDatasetKey] = useState("adam:ADSL");
  const [reveal, setReveal] = useState<RowReveal | null>(null);
  const [tlfOutput, setTlfOutput] = useState<string | null>(null);
  const [trace, setTrace] = useState<LineageTrace | null>(null);
  const [traceBusy, setTraceBusy] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [download, setDownload] = useState<{
    busy: PackageKind | null;
    message: string;
  }>({ busy: null, message: "" });

  const [recorded, setRecorded] = useState<{
    findings: RecordedFindings | null;
    failed: boolean;
  }>({ findings: null, failed: false });

  // CORE's recorded findings load as their own chunk, and only once the
  // conformance tab is opened or a run CORE has recorded findings for ends,
  // so the summary card can say whether CORE passed it (#3159).
  const hasCoreView = summary?.coreView != null;
  useEffect(() => {
    if (tab !== "conformance" && !hasCoreView) return;
    if (recorded.findings || recorded.failed) return;
    let live = true;
    loadRecordedCoreFindings().then(
      (findings) => {
        if (live) setRecorded({ findings, failed: false });
      },
      () => {
        if (live) setRecorded({ findings: null, failed: true });
      }
    );
    return () => {
      live = false;
    };
  }, [tab, hasCoreView, recorded.findings, recorded.failed]);

  const retryCoreFindings = useCallback(() => {
    setRecorded({ findings: null, failed: false });
  }, []);

  const coreView = summary?.coreView ?? null;
  const coreReport = useMemo(
    () =>
      recorded.findings && coreView
        ? coreViewReport(recorded.findings, coreView)
        : null,
    [recorded.findings, coreView]
  );
  const coreStatus = coreSummaryStatus(
    coreView !== null,
    coreReport === null ? null : (coreReport.outcomes["ISSUE REPORTED"] ?? 0),
    recorded.failed
  );

  const client = useCallback((): PipelineClient => {
    clientRef.current ??= createPipelineClient();
    return clientRef.current;
  }, []);

  const startRun = useCallback(
    (
      seed: number,
      nSubjects: number,
      study: unknown,
      restoring = false,
      injected?: ScenarioId,
      selection?: UsdmStudySelection,
      allocation?: AllocationRequest
    ) => {
      const token = ++runToken.current;
      runAllocation.current = allocation;
      const pipeline = client();
      pipeline
        .request<"run">({
          type: "run",
          seed,
          nSubjects,
          ...(study === undefined ? {} : { study }),
          ...(selection === undefined ? {} : { selection }),
          ...(injected === undefined ? {} : { scenario: injected }),
          ...(allocation === undefined ? {} : { allocation }),
        })
        .then((result) => {
          if (token !== runToken.current) return;
          setSummary(result);
          setRunDiff(null);
          setMode(pipeline.mode());
          setStatus("ready");
          setRunError(null);
          setTrace(null);
          setTraceError(null);
          if (!restoring) {
            announce(
              `Pipeline run complete: ${nSubjects.toLocaleString("en-US")} subjects, seed ${seed}.${result.injected ? ` ${injectedAnnouncement(result.injected)}` : ""}`
            );
          }
        })
        .catch((error: unknown) => {
          if (token !== runToken.current) return;
          if (error instanceof PipelineCancelledError) return;
          setStatus("error");
          setRunError(
            formatWorkbenchError(error, {
              fallback:
                "The study data pipeline could not finish. Select Retry to run it again.",
            })
          );
        });
    },
    [announce, client]
  );

  /**
   * Reruns the current run with a design, edited or not, and keeps the diff
   * against the run it replaces (#3160). The pipeline stays in the worker.
   */
  const rerunWith = useCallback(
    (design: StudyDesignDefinition) => {
      const token = ++runToken.current;
      const pipeline = client();
      setStatus("running");
      pipeline
        .request<"rerun">({ type: "rerun", design })
        .then((result) => {
          if (token !== runToken.current) return;
          setSummary(result.summary);
          setRunDiff(result.diff);
          setMode(pipeline.mode());
          setStatus("ready");
          setRunError(null);
          setTrace(null);
          setTraceError(null);
          announce(
            isEmptyRunDiff(result.diff)
              ? "Rerun complete. No change from the last run."
              : `Rerun complete: ${result.diff.findings.length} findings, ${result.diff.rowCounts.length} row counts and ${result.diff.tlfValues.length} table values changed.`
          );
        })
        .catch((error: unknown) => {
          if (token !== runToken.current) return;
          if (error instanceof PipelineCancelledError) return;
          setStatus("error");
          setRunError(
            formatWorkbenchError(error, {
              fallback:
                "The study data pipeline could not finish. Select Retry to run it again.",
            })
          );
        });
    },
    [announce, client]
  );

  const loadRepositoryStudy = useCallback(
    (record: StudyRepositoryRecord, shouldAnnounce = false) => {
      const nextBinding = {
        studyId: record.studyId,
        revisionId: record.workspace.revision.id,
      };
      loadedRepoRef.current = nextBinding;
      setLoadedRepoBinding(nextBinding);

      const parsedSeed = parseWhole(seedText);
      const runSeed =
        parsedSeed !== null && parsedSeed <= MAX_SEED
          ? parsedSeed
          : defaults.seed;
      const parsedSubjects = parseWhole(subjectsText);
      const runSubjects =
        parsedSubjects !== null &&
        parsedSubjects >= limits.min &&
        parsedSubjects <= limits.max
          ? parsedSubjects
          : defaults.nSubjects;
      const activeScenario = scenario || undefined;

      if (
        record.studyId === "DEMO-301" &&
        record.workspace.revision.id === "R1"
      ) {
        repoPrepToken.current += 1;
        client().cancel();
        setHandoff(null);
        setHandoffMessage("");
        setRunError(null);
        setStatus("running");
        if (shouldAnnounce) {
          announce("Switched to the DEMO-301 study.");
        }
        startRun(runSeed, runSubjects, undefined, false, activeScenario);
        return;
      }

      const prepId = ++repoPrepToken.current;
      client().cancel();
      setStatus("running");
      setRunError(null);
      setHandoffMessage("");
      client()
        .request<"prepare">({
          type: "prepare",
          study: record.workspace.usdm,
          selection: record.workspace.selection,
        })
        .then((prepared) => {
          if (prepId !== repoPrepToken.current) return;
          if (!prepared.ok) {
            const detail =
              prepared.problem === "schema"
                ? `fails the USDM v${CLINICAL_STANDARDS_PROFILE.USDM} schema (${prepared.total.toLocaleString("en-US")} ${prepared.total === 1 ? "issue" : "issues"}, first: ${prepared.issues[0]})`
                : `cannot be read as a study: ${prepared.issues[0]}`;
            setHandoff(null);
            setHandoffMessage(
              `Study ${record.protocolCode} (${record.workspace.revision.id}) ${detail}, so the page runs DEMO-301.`
            );
            startRun(runSeed, runSubjects, undefined, false, activeScenario);
            return;
          }
          setAllocationChoice(null);
          setHandoff({
            study: record.workspace.usdm,
            selection: record.workspace.selection,
            prepared,
            plans: readyPlans(record),
          });
          if (shouldAnnounce) {
            announce(
              `Loaded study ${prepared.report.studyId} (${record.workspace.revision.id}) from the shared study repository.`
            );
          }
          startRun(
            runSeed,
            runSubjects,
            record.workspace.usdm,
            false,
            activeScenario,
            record.workspace.selection
          );
        })
        .catch((error: unknown) => {
          if (
            prepId !== repoPrepToken.current ||
            error instanceof PipelineCancelledError
          ) {
            return;
          }
          setHandoff(null);
          setHandoffMessage(
            `Study ${record.protocolCode} could not be checked (${error instanceof Error ? error.message : String(error)}), so the page runs DEMO-301.`
          );
          startRun(runSeed, runSubjects, undefined, false, activeScenario);
        });
    },
    [
      announce,
      client,
      defaults.nSubjects,
      defaults.seed,
      limits.max,
      limits.min,
      scenario,
      seedText,
      startRun,
      subjectsText,
    ]
  );

  useEffect(() => {
    const source = new URLSearchParams(window.location.search).get("source");
    if (source !== STUDY_DATA_HANDOFF_SOURCE) {
      explicitHandoffRef.current = false;
      startRun(defaults.seed, defaults.nSubjects, undefined);
      return () => {
        repoPrepToken.current += 1;
        clientRef.current?.dispose();
      };
    }
    explicitHandoffRef.current = true;
    // Taking the study removes it, so keep what was taken across the
    // development double mount.
    const taken = (handoffTaken.current ??= takeStudyHandoff());
    let live = true;
    const fallBack = (message: string) => {
      if (!live) return;
      setHandoffMessage(message);
      startRun(defaults.seed, defaults.nSubjects, undefined);
    };
    if (taken.status !== "found") {
      fallBack(handoffNotice(taken));
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatus("waiting");
      client()
        .request<"prepare">({ type: "prepare", study: taken.usdm })
        .then((prepared) => {
          if (!live) return;
          if (!prepared.ok) {
            setStatus("running");
            fallBack(handoffNotice(taken, prepared));
            return;
          }
          setHandoff({ study: taken.usdm, prepared });
          announce(
            `Study ${prepared.report.studyId} handed over from CRF Studio. Review what the pipeline will tabulate, then run it.`
          );
        })
        .catch((error: unknown) => {
          // A torn-down effect shows nothing, and cleanup's dispose rejects
          // this request with PipelineDisposedError, which is expected.
          if (!live || error instanceof PipelineCancelledError) return;
          setStatus("running");
          const detail = formatWorkbenchError(error, {
            fallback: "the study handoff could not be processed",
          });
          fallBack(
            `The study handed over from CRF Studio could not be checked (${detail}), so the page runs DEMO-301.`
          );
        });
    }
    return () => {
      live = false;
      repoPrepToken.current += 1;
      clientRef.current?.dispose();
    };
  }, [announce, client, defaults.seed, defaults.nSubjects, startRun]);

  useEffect(() => {
    if (explicitHandoffRef.current) return;
    let live = true;
    void repository
      .initialize()
      .then(() => repository.whenIdle())
      .then(async () => {
        if (!live || explicitHandoffRef.current) return;
        let ready = repository.getSnapshot();
        const prev = loadedRepoRef.current;
        if (prev === null && arrivalParams.study) {
          const targetLower = arrivalParams.study.toLowerCase();
          const matched = ready.studies.find(
            (item) =>
              item.studyId === arrivalParams.study ||
              item.protocolCode === arrivalParams.study ||
              item.studyId.toLowerCase() === targetLower ||
              item.protocolCode.toLowerCase() === targetLower
          );
          if (matched && matched.studyId !== ready.activeStudyId) {
            await repository.selectStudy(matched.studyId);
            if (!live || explicitHandoffRef.current) return;
            ready = repository.getSnapshot();
          }
        }
        const activeRecord = ready.activeRecord;
        if (!activeRecord) return;
        if (prev === null) {
          const initialBinding = {
            studyId: activeRecord.studyId,
            revisionId: activeRecord.workspace.revision.id,
          };
          loadedRepoRef.current = initialBinding;
          setLoadedRepoBinding(initialBinding);
          if (!(
            activeRecord.studyId === "DEMO-301" &&
            activeRecord.workspace.revision.id === "R1"
          )) {
            loadRepositoryStudy(activeRecord, false);
          }
          return;
        }
        if (
          prev.studyId !== activeRecord.studyId ||
          prev.revisionId !== activeRecord.workspace.revision.id
        ) {
          loadRepositoryStudy(activeRecord, true);
        }
      });
    return () => {
      live = false;
    };
  }, [
    arrivalParams.study,
    loadRepositoryStudy,
    repository,
    repoSnapshot.activeStudyId,
    repoSnapshot.isHydrated,
    repoSnapshot.remoteEventSeq,
  ]);

  const allocationPlans = handoff?.plans ?? [];
  const chosenPlan = allocationPlans.find(
    (plan) => plan.id === allocationChoice?.planId
  );
  const allocationRequest: AllocationRequest | undefined =
    chosenPlan && allocationChoice
      ? { plan: chosenPlan.request, sites: allocationChoice.sites }
      : undefined;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const seed = parseWhole(seedText);
    const nSubjects = parseWhole(subjectsText);
    const errors: { seed?: string; subjects?: string } = {};
    if (seed === null || seed > MAX_SEED) {
      errors.seed = `Enter a whole number from 0 to ${MAX_SEED.toLocaleString("en-US")}.`;
    }
    if (
      nSubjects === null ||
      nSubjects < limits.min ||
      nSubjects > limits.max
    ) {
      errors.subjects = `Enter a whole number from ${limits.min} to ${limits.max.toLocaleString("en-US")}.`;
    }
    setInputError(errors);
    if (seed === null || nSubjects === null || errors.seed || errors.subjects) {
      return;
    }
    if (status === "running" || status === "restoring") client().cancel();
    setStatus("running");
    setRunError(null);
    announce(
      `Running the pipeline for ${nSubjects.toLocaleString("en-US")} subjects.`
    );
    startRun(
      seed,
      nSubjects,
      handoff?.study,
      false,
      scenario || undefined,
      handoff?.selection,
      allocationRequest
    );
  };

  const handleRetryRun = () => {
    const parsedSeed = parseWhole(seedText);
    const parsedSubjects = parseWhole(subjectsText);
    const seed =
      parsedSeed !== null && parsedSeed <= MAX_SEED
        ? parsedSeed
        : defaults.seed;
    const nSubjects =
      parsedSubjects !== null &&
      parsedSubjects >= limits.min &&
      parsedSubjects <= limits.max
        ? parsedSubjects
        : defaults.nSubjects;
    setStatus("running");
    setRunError(null);
    announce(
      `Retrying the pipeline for ${nSubjects.toLocaleString("en-US")} subjects.`
    );
    startRun(
      seed,
      nSubjects,
      handoff?.study,
      false,
      scenario || undefined,
      handoff?.selection,
      allocationRequest
    );
  };

  const onUseDemo = () => {
    if (status === "running" || status === "restoring") client().cancel();
    explicitHandoffRef.current = false;
    loadedRepoRef.current = { studyId: "DEMO-301", revisionId: "R1" };
    setLoadedRepoBinding({ studyId: "DEMO-301", revisionId: "R1" });
    if (repoSnapshot.isHydrated) {
      void repository.selectStudy("DEMO-301");
    }
    setHandoff(null);
    setAllocationChoice(null);
    setHandoffMessage(
      "Showing DEMO-301. Select another study from the repository bar or hand one over from CRF Studio to run it again."
    );
    setSummary(null);
    setTrace(null);
    setStatus("running");
    announce("Switched to the DEMO-301 study.");
    startRun(defaults.seed, defaults.nSubjects, undefined);
  };

  const onDownloadHandoff = () => {
    if (!handoff) return;
    saveFile(
      new TextEncoder().encode(`${JSON.stringify(handoff.study, null, 2)}\n`),
      `${handoff.prepared.report.studyId.toLowerCase()}.usdm.json`,
      "application/json"
    );
  };

  const onCancel = () => {
    client().cancel();
    runToken.current += 1;
    if (summary) {
      setStatus("restoring");
      announce("Run cancelled. Restoring the previous run.");
      startRun(
        summary.seed,
        summary.nSubjects,
        handoff?.study,
        true,
        summary.injected?.scenario.id,
        handoff?.selection,
        runAllocation.current
      );
    } else {
      setStatus("error");
      setRunError("The run was cancelled. Run the pipeline to start again.");
    }
  };

  const clearLineageFocusTimer = useCallback(() => {
    if (lineageFocusTimerRef.current !== null) {
      clearTimeout(lineageFocusTimerRef.current);
      lineageFocusTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearLineageFocusTimer, [clearLineageFocusTimer]);

  const focusLineageHeading = useCallback(() => {
    clearLineageFocusTimer();
    const attempt = (remaining: number) => {
      const heading = lineageHeading.current;
      if (heading) {
        heading.focus({ preventScroll: true });
        const reduced = window.matchMedia?.(
          "(prefers-reduced-motion: reduce)"
        ).matches;
        heading.scrollIntoView?.({
          behavior: reduced ? "auto" : "smooth",
          block: "start",
        });
        return;
      }
      if (remaining <= 0) return;
      lineageFocusTimerRef.current = setTimeout(() => {
        lineageFocusTimerRef.current = null;
        attempt(remaining - 1);
      }, 50);
    };
    attempt(40);
  }, [clearLineageFocusTimer]);

  const traceFrom = useCallback(
    (origin: LineageOrigin, reveal = true) => {
      if (!summary) return;
      setTraceBusy(true);
      setTraceError(null);
      client()
        .request<"trace">({
          type: "trace",
          runId: summary.runId,
          origin,
          limit: TRACE_LIMIT,
        })
        .then((result) => {
          setTrace(result);
          setTraceBusy(false);
          announce(
            `Traced ${result.title}: ${result.adam.total} ADaM rows, ${result.sdtm.total} SDTM records, ${result.collected.total} collected records, ${result.results.total} results.`
          );
          if (reveal) {
            focusLineageHeading();
          } else {
            clearLineageFocusTimer();
          }
        })
        .catch((error: unknown) => {
          setTraceBusy(false);
          if (error instanceof PipelineCancelledError) return;
          setTraceError(error instanceof Error ? error.message : String(error));
        });
    },
    [announce, clearLineageFocusTimer, client, focusLineageHeading, summary]
  );

  const loadRows = useCallback(
    (key: string, offset: number, limit: number, query?: DatasetQuery) => {
      if (!summary) return Promise.reject(new Error("No run yet."));
      return client().request<"rows">({
        type: "rows",
        runId: summary.runId,
        key,
        offset,
        limit: Math.min(limit, ROW_PAGE_SIZE),
        ...(query ? { query } : {}),
      });
    },
    [client, summary]
  );

  const loadFindings = useCallback(
    (offset: number, limit: number, query?: FindingsQuery) => {
      if (!summary) return Promise.reject(new Error("No run yet."));
      return client().request<"findings">({
        type: "findings",
        runId: summary.runId,
        offset,
        limit,
        ...(query ? { query } : {}),
      });
    },
    [client, summary]
  );

  const exportDatasetCsv = useCallback(
    async (key: string, scope: "all" | "filtered", query?: DatasetQuery) => {
      if (!summary) throw new Error("No run yet.");
      const file = await client().request<"csvExport">({
        type: "csvExport",
        runId: summary.runId,
        target: "dataset",
        key,
        scope,
        ...(query ? { query } : {}),
      });
      saveFile(file.bytes, file.fileName, "text/csv;charset=utf-8");
      announce(
        `Saved ${file.fileName} (${file.rowCount.toLocaleString("en-US")} rows).`
      );
    },
    [announce, client, summary]
  );

  const exportFindingsCsv = useCallback(
    async (scope: "all" | "filtered", query?: FindingsQuery) => {
      if (!summary) throw new Error("No run yet.");
      const file = await client().request<"csvExport">({
        type: "csvExport",
        runId: summary.runId,
        target: "findings",
        scope,
        ...(query ? { query } : {}),
      });
      saveFile(file.bytes, file.fileName, "text/csv;charset=utf-8");
      announce(
        `Saved ${file.fileName} (${file.rowCount.toLocaleString("en-US")} findings).`
      );
    },
    [announce, client, summary]
  );

  const onDownload = (kind: PackageKind) => {
    if (!summary) return;
    setDownload({ busy: kind, message: "Building the archive…" });
    client()
      .request<"package">({ type: "package", runId: summary.runId, kind })
      .then((file) => {
        saveFile(file.bytes, file.fileName);
        setDownload({
          busy: null,
          message: `Saved ${file.fileName}: ${file.fileCount} files, ${(file.bytes.length / 1024).toFixed(0)} KB.`,
        });
      })
      .catch((error: unknown) => {
        if (error instanceof PipelineCancelledError) {
          setDownload({ busy: null, message: "" });
          return;
        }
        setDownload({
          busy: null,
          message:
            error instanceof Error
              ? `The download failed: ${error.message}`
              : "The download failed.",
        });
      });
  };

  const openStage = (stage: RailStageId) => {
    const target = STAGE_TARGETS[stage];
    setTab(target.tab);
    if (target.dataset) setDatasetKey(target.dataset);
    workspaceRef.current?.scrollIntoView({ block: "start" });
    document.getElementById(`study-data-tab-${target.tab}`)?.focus();
  };

  const onTabKey = (event: KeyboardEvent<HTMLElement>) => {
    const index = TABS.findIndex((item) => item.id === tab);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    else return;
    event.preventDefault();
    setTab(TABS[next].id);
    document.getElementById(`study-data-tab-${TABS[next].id}`)?.focus();
  };

  const revealRow = (layer: DataLayer, dataset: string, row: number) => {
    const key = `${layer}:${dataset}`;
    setTab("datasets");
    setDatasetKey(key);
    setReveal({ key, row, nonce: Date.now() });
  };

  const viewRecord = (record: LineageRecord) =>
    revealRow(record.layer, record.dataset, record.row);

  const showFindingRow = (layer: DataLayer, dataset: string, row: number) => {
    revealRow(layer, dataset, row);
    workspaceRef.current?.scrollIntoView({ block: "start" });
    document.getElementById("study-data-tab-datasets")?.focus();
  };

  const showResult = (result: LineageResult) => {
    if (!result.display) return;
    setTab("tlf");
    setTlfOutput(result.display.outputId);
    pendingCellFocus.current = result.display.resultIds.join(" ");
  };

  useEffect(() => {
    const ids = pendingCellFocus.current;
    if (!ids || tab !== "tlf") return;
    pendingCellFocus.current = null;
    workspaceRef.current
      ?.querySelector<HTMLElement>(`[data-ars-results="${CSS.escape(ids)}"]`)
      ?.focus();
  }, [tab, tlfOutput, trace]);

  const traceExample = () => {
    const table = summary?.tables.find((item) => item.number === "14.2.1");
    const section = table?.sections.find((item) =>
      item.label.startsWith("Week 12, observed")
    );
    const cell = section?.rows.find((row) => row.label === "Mean")?.cells[0];
    if (cell) traceFrom({ kind: "result", resultIds: cell.resultIds });
  };

  const origin = trace?.origin;
  const tracedResults = origin?.kind === "result" ? origin.resultIds : null;
  const tracedRow =
    origin?.kind === "record" &&
    `${origin.layer}:${origin.dataset}` === datasetKey
      ? origin.row
      : null;
  const tracedActivity =
    origin?.kind === "activity"
      ? { activityId: origin.activityId, visitId: origin.visitId }
      : null;
  const running = status === "running" || status === "restoring";
  const statusText =
    status === "waiting"
      ? handoff
        ? `Study ${handoff.prepared.report.studyId} is ready. Run the pipeline to generate its data.`
        : "Checking the study handed over from CRF Studio…"
      : status === "restoring"
        ? "Run cancelled. Restoring the previous run…"
        : status === "running"
          ? "Running the pipeline…"
          : status === "error"
            ? runError
            : summary
              ? `Run ${summary.runId}: ${summary.nSubjects.toLocaleString("en-US")} subjects, seed ${summary.seed}, ${(summary.elapsedMs / 1000).toFixed(1)} s ${mode === "worker" ? "in a Web Worker" : "on the main thread"}.`
              : "";

  const activeWorkspaceCode =
    handoff?.prepared.report.studyId ??
    repoSnapshot.activeRecord?.protocolCode ??
    loadedRepoBinding?.studyId ??
    design.studyId;
  const activeWorkspaceTitle =
    handoff?.prepared.report.title ??
    repoSnapshot.activeRecord?.title ??
    design.title;
  const activeWorkspaceRevision = repoSnapshot.activeRecord
    ? `${repoSnapshot.activeRecord.workspace.revision.id} · ${repoSnapshot.activeRecord.workspace.revision.sha256.slice(0, 8)}`
    : (loadedRepoBinding?.revisionId ?? "R1");

  return (
    <>
      <section
        aria-labelledby="run-title"
        className="border-b border-white/[0.08] py-12 sm:py-16"
      >
        <p className={EYEBROW}>Run / 01</p>
        <h2 id="run-title" className={`mt-2 ${HEADING}`}>
          Run the pipeline
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">
          The engine runs in your browser, in a Web Worker, so nothing is sent
          to a server. The same seed and subject count always give the same
          datasets, tables and figures.
        </p>
        <StudyRepositoryBar
          repository={repository}
          currentStudyId={
            loadedRepoBinding?.studyId ??
            repoSnapshot.activeStudyId ??
            handoff?.prepared.report.studyId ??
            design.studyId
          }
          currentRevisionId={
            loadedRepoBinding?.revisionId ??
            repoSnapshot.activeRecord?.workspace.revision.id ??
            "R1"
          }
          onSelectStudy={(record) => {
            explicitHandoffRef.current = false;
            loadRepositoryStudy(record, true);
          }}
          onReloadLatest={(record) => {
            explicitHandoffRef.current = false;
            loadRepositoryStudy(record, true);
          }}
          allowCreateBlank={false}
          compact
          className="mt-6"
        />
        <p
          data-testid="study-data-workspace-notice"
          className="mt-4 max-w-3xl break-words border-l-2 border-amber-500 pl-4 text-xs leading-relaxed text-amber-100"
        >
          {SYNTHETIC_DATA_NOTICE} Active workspace:{" "}
          <span className="font-mono font-semibold">{activeWorkspaceCode}</span>{" "}
          (<span className="font-mono">{activeWorkspaceRevision}</span>) —{" "}
          {activeWorkspaceTitle}. Every subject is generated deterministically
          from a seed.
        </p>
        {arrivalParams.study || arrivalParams.endpoint ? (
          <p
            data-testid="study-data-arrival-context"
            className="mt-3 max-w-3xl break-words border-l-2 border-emerald-500/70 pl-4 text-xs leading-relaxed text-slate-200"
          >
            Linked from Clinical Study Studio
            {arrivalParams.study ? (
              <>
                {" · Study "}
                <span className="font-mono font-semibold text-white">
                  {arrivalParams.study}
                </span>
              </>
            ) : null}
            {arrivalParams.endpoint ? (
              <>
                {" · Endpoint "}
                <span className="font-mono font-semibold text-white">
                  {arrivalParams.endpoint}
                </span>
              </>
            ) : null}
            .
          </p>
        ) : null}
        {handoffMessage ? (
          <p className="mt-4 max-w-3xl break-words border-l-2 border-amber-500 pl-4 text-xs leading-relaxed text-amber-100">
            {handoffMessage}
          </p>
        ) : null}
        {handoff ? (
          <HandoffPanel
            report={handoff.prepared.report}
            onUseDemo={onUseDemo}
            onDownload={onDownloadHandoff}
          />
        ) : null}
        <form
          onSubmit={onSubmit}
          noValidate
          className="mt-6 grid min-w-0 gap-4 sm:grid-cols-[minmax(0,12rem)_minmax(0,12rem)_minmax(0,26rem)] sm:items-start"
        >
          <div className="min-w-0">
            <label
              htmlFor={seedId}
              className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
            >
              Seed
            </label>
            <input
              id={seedId}
              inputMode="numeric"
              autoComplete="off"
              value={seedText}
              onChange={(event) => setSeedText(event.target.value)}
              aria-invalid={inputError.seed ? true : undefined}
              aria-describedby={seedHelpId}
              className={FIELD}
            />
            <p
              id={seedHelpId}
              className={`mt-1 text-xs ${inputError.seed ? "text-rose-300" : "text-slate-400"}`}
            >
              {inputError.seed ?? "Any whole number."}
            </p>
          </div>
          <div className="min-w-0">
            <label
              htmlFor={subjectsId}
              className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
            >
              Subjects
            </label>
            <input
              id={subjectsId}
              inputMode="numeric"
              autoComplete="off"
              value={subjectsText}
              onChange={(event) => setSubjectsText(event.target.value)}
              aria-invalid={inputError.subjects ? true : undefined}
              aria-describedby={subjectsHelpId}
              className={FIELD}
            />
            <p
              id={subjectsHelpId}
              className={`mt-1 text-xs ${inputError.subjects ? "text-rose-300" : "text-slate-400"}`}
            >
              {inputError.subjects ??
                `${limits.min} to ${limits.max.toLocaleString("en-US")} screened subjects.`}
            </p>
          </div>
          <div className="min-w-0">
            <label
              htmlFor={scenarioId}
              className="mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-slate-300"
            >
              Inject an issue
            </label>
            <select
              id={scenarioId}
              value={scenario}
              onChange={(event) =>
                setScenario(event.target.value as ScenarioId | "")
              }
              aria-describedby={scenarioHelpId}
              className={`${FIELD} font-sans`}
            >
              <option value="">None: the study as generated</option>
              {MESSY_DATA_SCENARIOS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <p
              id={scenarioHelpId}
              className="mt-1 break-words text-xs text-slate-400"
            >
              {scenario
                ? MESSY_DATA_SCENARIOS.find((item) => item.id === scenario)
                    ?.description
                : "Change one subject's records, then see whether the gate catches it."}
            </p>
          </div>
          {handoff && allocationPlans.length > 0 ? (
            <AllocationPlanField
              plans={allocationPlans}
              siteIds={handoff.prepared.allocationSiteIds}
              choice={allocationChoice}
              onChange={setAllocationChoice}
            />
          ) : null}
          <div className="flex flex-wrap gap-2 sm:col-span-3">
            <button type="submit" className={`${BUTTON_PRIMARY} min-h-12`}>
              Run pipeline
            </button>
            <button
              type="button"
              disabled={!summary || running}
              onClick={() => {
                if (summary) rerunWith(summary.design);
              }}
              className={`${BUTTON_SECONDARY} min-h-12`}
            >
              Rerun and compare
            </button>
            {running ? (
              <button
                type="button"
                onClick={onCancel}
                className={`${BUTTON_SECONDARY} min-h-12`}
              >
                Cancel
              </button>
            ) : null}
          </div>
        </form>
        {status === "error" && runError ? (
          <WorkbenchErrorBanner
            className="mt-4"
            message={runError}
            onRetry={handleRetryRun}
          />
        ) : (
          <p
            role="status"
            className="mt-4 min-h-6 font-mono text-xs text-slate-300"
          >
            {statusText}
          </p>
        )}
        {summary?.allocation && !running ? (
          <p className="mt-1 break-words text-xs text-slate-300">
            Allocated by Study Studio plan &ldquo;{summary.allocation.planName}
            &rdquo;: {summary.allocation.assigned.toLocaleString("en-US")}{" "}
            assigned, {summary.allocation.capExhausted.toLocaleString("en-US")}{" "}
            eligible with no slot left (not enrolled),{" "}
            {summary.allocation.screenFailures.toLocaleString("en-US")} screen
            failures, which take no slot. Plan digest{" "}
            <span className="font-mono">
              {summary.allocation.planDigest.slice(0, 12)}
            </span>
            .
          </p>
        ) : null}
        {summary ? (
          <SandboxEditPanel
            design={summary.design}
            disabled={running}
            onRerun={rerunWith}
          />
        ) : null}
        {runDiff && !running ? <RunDiffPanel diff={runDiff} /> : null}
        {summary?.injected && !running ? (
          <InjectedIssuePanel
            injected={summary.injected}
            onShowRow={showFindingRow}
          />
        ) : null}
        <div className={`${PANEL} mt-6 p-4 sm:p-5`}>
          <h3 className="text-sm font-semibold text-white">Download the run</h3>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-300">
            The datasets archive holds every SDTM and ADaM dataset as
            Dataset-JSON, CSV and XPT, a define.xml per layer, a README and a
            manifest of SHA-256 hashes. The outputs archive holds the tables as
            HTML and RTF, the figure as SVG and HTML, and the ARS reporting
            event as JSON.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!summary || running || download.busy !== null}
              onClick={() => onDownload("submission")}
              className={`${BUTTON_SECONDARY} min-h-12`}
            >
              {download.busy === "submission" ? "Building…" : "Datasets (.zip)"}
            </button>
            <button
              type="button"
              disabled={!summary || running || download.busy !== null}
              onClick={() => onDownload("outputs")}
              className={`${BUTTON_SECONDARY} min-h-12`}
            >
              {download.busy === "outputs"
                ? "Building…"
                : "Tables and figures (.zip)"}
            </button>
          </div>
          <p role="status" className="mt-3 min-h-5 text-xs text-slate-300">
            {download.message}
          </p>
        </div>
      </section>

      <section aria-labelledby="stages-title" className="py-12 sm:py-16">
        <p className={EYEBROW}>Stages / 02</p>
        <h2 id="stages-title" className={`mt-2 ${HEADING}`}>
          From protocol to tables
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">
          One study definition flows through seven stages. Counts are for the
          current run.
        </p>
        <div className="mt-8">
          <StudySummaryCard
            studyId={handoff?.prepared.report.studyId ?? "DEMO-301"}
            counts={summary?.counts ?? null}
            versions={{
              package: PACKAGE_FORMAT_VERSION,
              rules: CONFORMANCE_RULES_VERSION,
            }}
            core={coreStatus}
          />
        </div>
        <div className="mt-4">
          <StageRail
            definition={handoff?.prepared.counts ?? definitionCounts}
            counts={summary?.counts ?? null}
            onOpen={openStage}
          />
        </div>
      </section>

      <section
        aria-labelledby="workspace-title"
        className="border-t border-white/[0.08] py-12 sm:py-16"
      >
        <div ref={workspaceRef} className="scroll-mt-28">
          <p className={EYEBROW}>Outputs / 03</p>
          <h2 id="workspace-title" className={`mt-2 ${HEADING}`}>
            Inspect the run
          </h2>
        </div>
        <div
          role="tablist"
          aria-label="Run viewers"
          className="mt-6 flex min-w-0 flex-wrap gap-1 border-b border-white/[0.08]"
        >
          {TABS.map((item) => (
            <button
              key={item.id}
              id={`study-data-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls="study-data-panel"
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              onKeyDown={onTabKey}
              className={`-mb-px min-h-12 border-b-2 px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-400 ${tab === item.id ? "border-amber-400 text-white" : "border-transparent text-slate-300 hover:text-white"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div
          id="study-data-panel"
          role="tabpanel"
          aria-labelledby={`study-data-tab-${tab}`}
          className="mt-6 min-h-[36rem] min-w-0"
        >
          {tab === "schedule" ? (
            <ScheduleViewer
              design={handoff?.prepared.design ?? design}
              selected={tracedActivity}
              onTrace={(activityId, visitId) =>
                traceFrom({
                  kind: "activity",
                  activityId,
                  ...(visitId ? { visitId } : {}),
                })
              }
            />
          ) : !summary ? (
            <div
              className={`${PANEL} flex min-h-[20rem] items-center justify-center p-6 text-sm text-slate-300`}
            >
              {status === "error" ? (
                <WorkbenchErrorBanner
                  className="max-w-xl"
                  message={
                    runError ??
                    "The study data pipeline could not finish. Select Retry to run it again."
                  }
                  onRetry={handleRetryRun}
                />
              ) : status === "waiting" ? (
                "Run the pipeline to see the outputs for the handed-over study."
              ) : (
                "Generating synthetic subjects and building the datasets…"
              )}
            </div>
          ) : tab === "datasets" ? (
            <DatasetViewer
              runId={summary.runId}
              datasets={summary.datasets}
              selectedKey={datasetKey}
              onSelectKey={setDatasetKey}
              loadRows={loadRows}
              onExportCsv={exportDatasetCsv}
              onTrace={(layer: DataLayer, dataset: string, row: number) =>
                traceFrom({ kind: "record", layer, dataset, row })
              }
              tracedRow={tracedRow}
              reveal={reveal}
            />
          ) : tab === "conformance" ? (
            <ConformancePanel
              runId={summary.runId}
              report={summary.conformance}
              findings={summary.findings}
              loadFindings={loadFindings}
              onExportFindingsCsv={exportFindingsCsv}
              onTrace={(layer, dataset, row) =>
                traceFrom({ kind: "record", layer, dataset, row })
              }
              core={{
                report: coreReport,
                loading: recorded.findings === null && !recorded.failed,
                failed: recorded.failed,
                onRetry: retryCoreFindings,
                defaults,
                twins: recorded.findings?.twins ?? {},
              }}
            />
          ) : tab === "define" ? (
            <DefineViewer define={summary.define} />
          ) : tab === "guides" ? (
            <ReviewerGuidePanel guides={summary.guides} />
          ) : tab === "trace" ? (
            <TraceNumberPath
              key={summary.runId}
              tables={summary.tables}
              trace={trace}
              busy={traceBusy}
              error={traceError}
              onTrace={(resultIds) =>
                traceFrom({ kind: "result", resultIds }, false)
              }
              onViewRecord={(record) => {
                viewRecord(record);
                document.getElementById("study-data-tab-datasets")?.focus();
              }}
            />
          ) : (
            <TlfPanel
              tables={summary.tables}
              figures={summary.figures}
              current={tlfOutput ?? summary.tables[0]?.outputId ?? ""}
              onCurrent={setTlfOutput}
              selected={tracedResults}
              onTrace={(resultIds) => traceFrom({ kind: "result", resultIds })}
            />
          )}
        </div>
      </section>

      <LineageExplorer
        trace={trace}
        busy={traceBusy}
        error={traceError}
        headingRef={lineageHeading}
        onTraceRecord={(record) =>
          traceFrom({
            kind: "record",
            layer: record.layer,
            dataset: record.dataset,
            row: record.row,
          })
        }
        onViewRecord={viewRecord}
        onTraceResult={(resultIds) => traceFrom({ kind: "result", resultIds })}
        onShowResult={showResult}
        onTraceActivity={(activityId, visitId) =>
          traceFrom({
            kind: "activity",
            activityId,
            ...(visitId ? { visitId } : {}),
          })
        }
        onExample={summary ? traceExample : null}
      />
    </>
  );
}
