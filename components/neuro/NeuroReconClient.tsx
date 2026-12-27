"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { logger } from "@/lib/logger";
import { ToggleButton, ToggleGroup } from "@/components/ui/ToggleGroup";
import { useClipboard } from "@/hooks/useClipboard";
import { useToast } from "@/hooks/useToast";
import {
  ControlPoint,
  DatasetSource,
  NeuroEditLayer,
  NeuroStrokeHistory,
  OverlayMaskLayer,
  QAMetrics,
  ScenarioId,
  ScenarioConfig,
  DatasetConfig,
  ScoreState,
  SurfaceMode,
  TerminalLog,
  TOOL_MODES,
  ToolMode,
  VoxelCoord,
  VoxelEdit,
  HistogramStats,
  QAAnomalyAlert,
  ROIRegionStats,
  VectorContourPath,
} from "@/lib/neuro/types";
import {
  clearNeuroLocalStorage,
  createEmptyStrokeHistory,
  DEFAULT_ROI_INTENSITY_TOLERANCE,
  deriveDraftFromStrokeStack,
  exportMaskAsNiftiGz,
  exportRoiMetricsCsv,
  hydrateVolumeFromStorage,
  isRoiRequestSupersededError,
  loadNeuroOverlayMaskFromFile,
  loadNeuroVolumeFromFile,
  loadNeuroWorkspaceState,
  pushNeuroStroke,
  requestHistogramAsync,
  requestROISegmentationAsync,
  requestVolumeQAScanAsync,
  revertVoxelEditsOnVolume,
  saveNeuroWorkspaceState,
  SCENARIO_LIST,
  serializeVolumeForStorage,
  stepRedoStrokeHistory,
  stepUndoStrokeHistory,
  type NeuroStorageBackend,
  type NeuroStorageOptions,
} from "@/lib/neuro";
import {
  getNeuroScenarios,
  getNeuroDatasetConfigs,
  getNeuroScenarioList,
  computeSyntheticVolume,
  computeQAMetrics,
  getNeuroScenariosSync,
  getNeuroDatasetConfigsSync,
  getNeuroScenarioListSync,
  computeSyntheticVolumeSync,
  computeQAMetricsSync,
} from "@/lib/neuro/loader";
import {
  NEURO_RUN_RECON_KEY,
  NEURO_TOOL_HOTKEYS,
  applyVoxelEditsToVolume,
  countNeuroDraftEdits,
  getNeuroProvenance,
  isNeuroSelectionValid,
  withNeuroDraft,
  type NeuroDraft,
  type NeuroDraftMap,
  NEURO_TERMINAL_SIMULATION_NOTICE,
  formatScenarioDiagnostics,
  parseReconAllCommand,
  resolveNeuroHotkey,
} from "@/lib/neuro";
import {
  DEFAULT_VOXEL_SPACING,
  getIndex,
  SyntheticVolume,
} from "@/lib/neuro/volume-generator";
import { MultiPlanarSliceViewer } from "./MultiPlanarSliceViewer";
import type { CommittedBrushStroke } from "./useSliceInteraction";
import dynamic from "next/dynamic";
import { NeuroReconSkeleton } from "./NeuroReconSkeleton";

const Brain3DViewerSkeleton: React.FC = () => {
  return (
    <div
      className="relative w-full h-[460px] bg-zinc-950 rounded-2xl border border-zinc-800/80 overflow-hidden flex flex-col justify-between p-4 select-none motion-safe:animate-pulse"
      data-testid="brain-3d-skeleton"
    >
      {/* Skeleton Header */}
      <div className="flex items-center gap-2 bg-zinc-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-zinc-800 text-xs font-mono w-max">
        <div className="w-1.5 h-1.5 rounded-full bg-brand-cyan/60 motion-safe:animate-ping" />
        <span className="font-semibold text-zinc-400 uppercase tracking-wider">
          Initializing 3D Engine...
        </span>
      </div>

      {/* Skeleton Center pulsing graphic */}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
        <div className="relative">
          <div className="absolute -inset-4 rounded-full bg-brand-cyan/5 blur-xl motion-safe:animate-pulse" />
          <Icon3dCubeSphere className="w-16 h-16 text-brand-cyan/40 motion-safe:animate-pulse relative z-10" />
        </div>
        <div className="text-center space-y-1 relative z-10">
          <p className="text-sm font-bold font-mono text-zinc-300">
            NeuroRecon 3D Viewer
          </p>
          <p className="text-[11px] font-mono text-brand-cyan">
            Loading heavy WebGL visualizer and 3D brain mesh...
          </p>
        </div>
      </div>

      {/* Skeleton Footer */}
      <div className="flex items-center justify-between text-xs font-mono text-zinc-400 bg-zinc-900/40 backdrop-blur-md px-3 py-1.5 rounded-xl border border-zinc-800/60 w-full mt-auto">
        <span>PREPARING T1 MESH BUFFER</span>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-brand-cyan/30 motion-safe:animate-pulse" />
          <span className="text-[10px]">STANDBY</span>
        </div>
      </div>
    </div>
  );
};

const Brain3DViewer = dynamic(
  () => import("./Brain3DViewer").then((mod) => mod.Brain3DViewer),
  {
    ssr: false,
    loading: () => <Brain3DViewerSkeleton />,
  }
);
import { NeuroToolbar } from "./NeuroToolbar";
import { NeuroMetricsPanel } from "./NeuroMetricsPanel";
import { ROIAnalyticsPanel } from "./ROIAnalyticsPanel";
import { FreeSurferTerminal } from "./FreeSurferTerminal";
import { NeuroFieldManual } from "./NeuroFieldManual";
import { NeuroSuccessDialog } from "./NeuroSuccessDialog";
import { useAudio } from "@/components/providers/AudioProvider";
import { useTelemetry } from "@/hooks/useTelemetry";
import { useStudioHashParams } from "@/hooks/useStudioHashParams";
import { useHotkeys } from "@/hooks/useHotkeys";
import {
  IconActivity,
  IconBrain,
  IconCheck,
  IconChevronDown,
  IconInfoCircle,
  Icon3dCubeSphere,
  IconLayersSubtract,
  IconLink,
  IconTerminal2,
  IconX,
  IconCompass,
  IconAlertCircle,
} from "@tabler/icons-react";
import { TooltipButton } from "@/components/ui/Tooltip";

type NeuroViewMode = "split" | "3d" | "2d";
type NeuroMobileTab = "canvas" | "qa" | "roi" | "terminal";

const HASH_TOOLS: readonly string[] = TOOL_MODES;
const HASH_VIEWS: readonly string[] = ["split", "3d", "2d"];
const HASH_DATASETS: readonly string[] = ["case_study", "mni152", "oasis"];

/** Whether a raw hash or persisted value names a known studio scenario. */
function isScenarioId(raw: string | undefined): raw is ScenarioId {
  return Boolean(raw && (SCENARIO_LIST as readonly string[]).includes(raw));
}

/** The case a `scenario` hash value opens, or the default case when it names none. */
function scenarioFromHash(raw: string | undefined): ScenarioId {
  return isScenarioId(raw) ? raw : "dura_inclusion";
}

/** The layout a `view` hash value selects; unknown values fall back to split. */
function viewModeFromHash(raw: string | undefined): NeuroViewMode {
  return raw && HASH_VIEWS.includes(raw) ? (raw as NeuroViewMode) : "split";
}

/**
 * The dataset a `dataset` hash value selects. A share link pairing a
 * real-scan dataset with a synthetic case is invalid and falls back to the
 * case study, as does an unknown value.
 */
function datasetFromHash(
  rawDataset: string | undefined,
  rawScenario: string | undefined
): DatasetSource {
  const dataset = rawDataset || "case_study";
  const scenario = (rawScenario || "dura_inclusion") as ScenarioId;
  return HASH_DATASETS.includes(dataset) &&
    isNeuroSelectionValid(dataset as DatasetSource, scenario)
    ? (dataset as DatasetSource)
    : "case_study";
}

/** The tool a `tool` hash value selects, or the case's recommended tool. */
function toolModeFromHash(
  raw: string | undefined,
  recommendedTool: ToolMode
): ToolMode {
  return raw && HASH_TOOLS.includes(raw) ? (raw as ToolMode) : recommendedTool;
}

/**
 * Keys the studio listens for: each tool's digit and letter, R and Space to
 * run recon-all, and M or ? for the Field Manual. Every binding names no
 * modifier, so matchesHotkey accepts it only with Ctrl, Meta and Alt all up;
 * the accepted combinations are the bare key and Shift+key, since Shift is
 * not checked (Shift+V arrives as "V" and ? is typed with Shift).
 * resolveNeuroHotkey still decides which of these act on a given target.
 */
const NEURO_STUDIO_HOTKEYS: readonly string[] = [
  ...Object.values(NEURO_TOOL_HOTKEYS).flatMap((h) => [
    h.digit,
    h.letter.toLowerCase(),
  ]),
  NEURO_RUN_RECON_KEY.toLowerCase(),
  "Space",
  "m",
  "?",
  "Ctrl+z",
  "Meta+z",
  "Ctrl+Shift+z",
  "Meta+Shift+z",
  "Ctrl+y",
];

interface NeuroReconClientProps {
  storageOptions?: NeuroStorageOptions;
}

export const NeuroReconClient: React.FC<NeuroReconClientProps> = ({
  storageOptions,
} = {}) => {
  const { playNote, playSuccess } = useAudio();
  const { recordEvent } = useTelemetry();
  const { params, setParam, setParams } = useStudioHashParams();
  const toast = useToast();

  // The loaded case stays in state because switching it parks drafts and
  // recomputes the volume asynchronously. It starts from the hash snapshot,
  // which is empty during SSR and hydration, and the sync effect below
  // follows later hash changes.
  const [activeScenarioId, setActiveScenarioId] = useState<ScenarioId>(() =>
    scenarioFromHash(params.scenario)
  );

  const [scenarios, setScenarios] = useState<
    Record<ScenarioId, ScenarioConfig>
  >(() => getNeuroScenariosSync());
  const [datasetConfigs, setDatasetConfigs] = useState<
    Record<DatasetSource, DatasetConfig>
  >(() => getNeuroDatasetConfigsSync());
  const [scenarioList, setScenarioList] = useState<ScenarioId[]>(() =>
    getNeuroScenarioListSync()
  );
  const [volume, setVolume] = useState<SyntheticVolume>(() =>
    computeSyntheticVolumeSync(activeScenarioId)
  );
  const [qaMetrics, setQaMetrics] = useState<QAMetrics>(() => {
    const scs = getNeuroScenariosSync();
    const vol = computeSyntheticVolumeSync(activeScenarioId);
    return computeQAMetricsSync(scs[activeScenarioId], vol, [], []);
  });

  // The case whose edits are on screen, which is the one a switch parks.
  // It changes only when a load commits, so a second switch during a load
  // parks the shown case's edits under that case (#3802).
  const committedScenarioRef = React.useRef<ScenarioId>(activeScenarioId);
  // Each case load takes a number; only the newest one may commit, and none
  // after unmount.
  const scenarioLoadRef = React.useRef(0);
  const volumeUploadRef = useRef(0);
  const overlayImportRef = useRef(0);
  const mountedRef = React.useRef(false);

  useEffect(() => {
    let isMounted = true;
    mountedRef.current = true;
    const firstLoad = scenarioLoadRef.current;
    Promise.all([
      getNeuroScenarios(),
      getNeuroDatasetConfigs(),
      getNeuroScenarioList(),
      computeSyntheticVolume(activeScenarioId),
    ]).then(([scs, dCfgs, scList, vol]) => {
      if (!isMounted) return;
      setScenarios(scs);
      setDatasetConfigs(dCfgs);
      setScenarioList(scList);
      // A case picked before this first load landed owns the volume.
      if (scenarioLoadRef.current !== firstLoad) return;
      setVolume(vol);
      const sc = scs[activeScenarioId];
      if (sc) {
        computeQAMetrics(sc, vol, [], []).then((metrics) => {
          if (isMounted && scenarioLoadRef.current === firstLoad) {
            setQaMetrics(metrics);
          }
        });
      }
    });
    return () => {
      isMounted = false;
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentScenario = scenarios ? scenarios[activeScenarioId] : null;

  const [crosshair, setCrosshair] = useState<VoxelCoord>(() =>
    params.scenario
      ? (getNeuroScenariosSync()[activeScenarioId]?.targetCoords ?? {
          x: 42,
          y: 58,
          z: 28,
        })
      : {
          x: 42,
          y: 58,
          z: 28,
        }
  );
  // View, dataset and tool are derived from the hash rather than mirrored
  // into state, so deep links, in-app changes and Back/Forward all flow
  // through useStudioHashParams, and the server snapshot keeps the first
  // client render identical to the SSR markup.
  const toolMode = useMemo(
    () =>
      toolModeFromHash(
        params.tool,
        currentScenario?.recommendedTool || "inspect"
      ),
    [params.tool, currentScenario]
  );

  useEffect(() => {
    if (currentScenario) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCrosshair((prev) =>
        prev.x === 42 && prev.y === 58 && prev.z === 28
          ? currentScenario.targetCoords
          : prev
      );
    }
  }, [currentScenario]);

  const [brushRadius, setBrushRadius] = useState<number>(2);
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>("pial");
  const [showPialContour, setShowPialContour] = useState(true);
  const [showWmContour, setShowWmContour] = useState(true);
  const [uploadedVolume, setUploadedVolume] = useState<SyntheticVolume | null>(
    null
  );
  const [overlayLayer, setOverlayLayer] = useState<OverlayMaskLayer | null>(
    null
  );
  const [showOverlayMask, setShowOverlayMask] = useState(true);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.55);
  const [activeEditLayer, setActiveEditLayer] =
    useState<NeuroEditLayer>("brainmask");
  const [isosurfaceThreshold, setIsosurfaceThreshold] = useState<number>(65);
  const [editRevision, setEditRevision] = useState<number>(0);
  const [meshRevision, setMeshRevision] = useState<number>(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [storageBytes, setStorageBytes] = useState<number>(0);
  const [storageBackend, setStorageBackend] =
    useState<NeuroStorageBackend | null>(null);
  const [isStorageHydrated, setIsStorageHydrated] = useState<boolean>(
    () => storageOptions === undefined && typeof indexedDB === "undefined"
  );
  const [mobileTab, setMobileTab] = useState<NeuroMobileTab>("canvas");
  const [isGuideExpanded, setIsGuideExpanded] = useState(false);
  const [isLoreExpanded, setIsLoreExpanded] = useState(false);
  const hasHydratedStorageRef = useRef(isStorageHydrated);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const viewMode = useMemo(() => viewModeFromHash(params.view), [params.view]);
  const activeDataset = useMemo(
    () => datasetFromHash(params.dataset, params.scenario),
    [params.dataset, params.scenario]
  );

  const [controlPoints, setControlPoints] = useState<ControlPoint[]>([]);
  const [voxelEdits, setVoxelEdits] = useState<VoxelEdit[]>([]);
  const [strokeHistory, setStrokeHistory] = useState<NeuroStrokeHistory>(() =>
    createEmptyStrokeHistory()
  );
  const strokeHistoryRef = useRef<NeuroStrokeHistory>(strokeHistory);
  // Session-only per-case drafts so switching cases never discards edits.
  const [drafts, setDrafts] = useState<NeuroDraftMap>({});
  const draftsRef = React.useRef<NeuroDraftMap>({});
  const editsRef = React.useRef<NeuroDraft>({
    controlPoints: [],
    voxelEdits: [],
  });
  const activeScenarioRef = React.useRef<ScenarioId>(activeScenarioId);
  const [resetUndo, setResetUndo] = useState<NeuroDraft | null>(null);
  useEffect(() => {
    strokeHistoryRef.current = strokeHistory;
    editsRef.current = { controlPoints, voxelEdits, strokeHistory };
    activeScenarioRef.current = activeScenarioId;
  }, [controlPoints, voxelEdits, strokeHistory, activeScenarioId]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isFieldManualOpen, setIsFieldManualOpen] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const reconTimerRef = React.useRef<NodeJS.Timeout | null>(null);

  const [scoreState, setScoreState] = useState<ScoreState>({
    score: 1200,
    multiplier: 1,
    streak: 0,
    resolvedScenarios: [],
  });

  const scoreStateRef = React.useRef<ScoreState>(scoreState);
  const [lastReward, setLastReward] = useState(500);

  const [logs, setLogs] = useState<TerminalLog[]>(() => {
    const initialScenario = getNeuroScenariosSync()[activeScenarioId];
    return [
      {
        id: "log-init-1",
        type: "info",
        text: "FreeSurfer v7.4.1 (Linux x86_64) environment loaded.",
        timestamp: "00:00:01",
      },
      {
        id: "log-init-sim",
        type: "info",
        text: NEURO_TERMINAL_SIMULATION_NOTICE,
        timestamp: "00:00:01",
      },
      {
        id: "log-init-2",
        type: "output",
        text: initialScenario
          ? `Loaded subject sub-01 [${initialScenario.title}]\n${formatScenarioDiagnostics(initialScenario, qaMetrics)}`
          : "Loaded subject sub-01.",
        timestamp: "00:00:02",
      },
    ];
  });

  // ROI Analytics & Continuous QA Worker State
  const [vectorContours, setVectorContours] = useState<VectorContourPath[]>([]);
  const [histogram, setHistogram] = useState<HistogramStats | null>(null);
  const [roiStats, setRoiStats] = useState<ROIRegionStats | null>(null);
  const [qaAlerts, setQaAlerts] = useState<QAAnomalyAlert[]>([]);
  const [qaScanDurationMs, setQaScanDurationMs] = useState<number>(0);
  const histogramSeqRef = useRef(0);
  const qaScanSeqRef = useRef(0);
  const roiSeedSeqRef = useRef(0);

  // Trigger worker offloaded histogram and continuous full-volume QA scan
  useEffect(() => {
    if (!volume) return;
    let isMounted = true;
    const histSeq = ++histogramSeqRef.current;
    const qaSeq = ++qaScanSeqRef.current;

    requestHistogramAsync(volume.rawT1, volume.brainmask, volume.spacing)
      .then((hist) => {
        if (isMounted && histSeq === histogramSeqRef.current) {
          setHistogram(hist);
        }
      })
      .catch((err) => {
        if (isRoiRequestSupersededError(err)) return;
        logger.warn("ROI histogram request failed:", err);
      });

    requestVolumeQAScanAsync(volume)
      .then((res) => {
        if (isMounted && qaSeq === qaScanSeqRef.current) {
          setQaAlerts(res.alerts);
          setQaScanDurationMs(res.scanDurationMs);
        }
      })
      .catch((err) => {
        if (isRoiRequestSupersededError(err)) return;
        logger.warn("ROI QA scan request failed:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [volume, activeScenarioId, voxelEdits, editRevision]);

  // Automated 3D Region-Growing ROI Seed Handler
  const handleSelectROISeed = useCallback(
    async (seed: VoxelCoord) => {
      if (!volume) return;
      const seedSeq = ++roiSeedSeqRef.current;
      try {
        const res = await requestROISegmentationAsync(
          volume.rawT1,
          volume.brainmask,
          volume.dimensions,
          seed,
          DEFAULT_ROI_INTENSITY_TOLERANCE,
          volume.spacing
        );
        if (seedSeq !== roiSeedSeqRef.current) return;
        setRoiStats(res.stats);
        setVectorContours(res.contours);
        playNote(580, 0.1);

        setLogs((prev) => [
          ...prev,
          {
            id: `log-roi-${Date.now()}`,
            type: "info",
            text: `Automated Region Growing at (${seed.x}, ${seed.y}, ${seed.z}) -> Volume: ${res.stats.volumeMm3} mm³, Mean Intensity: ${res.stats.meanIntensity}. Vector contours generated by Marching Squares.`,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
      } catch (err) {
        if (isRoiRequestSupersededError(err)) return;
        logger.warn("ROI segmentation request failed:", err);
      }
    },
    [volume, playNote]
  );

  // Apply Scenario State locally without pushing history
  const applyScenarioState = useCallback(
    async (scenarioId: ScenarioId) => {
      if (reconTimerRef.current !== null) {
        clearTimeout(reconTimerRef.current);
        reconTimerRef.current = null;
        setIsProcessing(false);
      }

      const load = ++scenarioLoadRef.current;
      // Park the shown case's edits as a draft before leaving it.
      const leavingId = committedScenarioRef.current;
      const savedDrafts = withNeuroDraft(
        draftsRef.current,
        leavingId,
        editsRef.current
      );
      draftsRef.current = savedDrafts;
      setDrafts(savedDrafts);
      setResetUndo(null);

      setActiveScenarioId(scenarioId);
      activeScenarioRef.current = scenarioId;
      const scs = scenarios || (await getNeuroScenarios());
      const newConfig = scs[scenarioId];
      const newVol = await computeSyntheticVolume(scenarioId);
      // A newer switch or an unmount has taken over: drop this load.
      if (load !== scenarioLoadRef.current || !mountedRef.current) return;
      const restored = draftsRef.current[scenarioId];
      if (restored) applyVoxelEditsToVolume(newVol, restored.voxelEdits);
      const newMetrics = newConfig
        ? await computeQAMetrics(newConfig, newVol, [], [])
        : null;
      if (load !== scenarioLoadRef.current || !mountedRef.current) return;
      committedScenarioRef.current = scenarioId;
      overlayImportRef.current += 1;
      setUploadedVolume(null);
      setOverlayLayer(null);
      setActiveEditLayer("brainmask");
      setVolume(newVol);
      if (newConfig) {
        setCrosshair(newConfig.targetCoords);
      }
      setControlPoints(restored ? restored.controlPoints : []);
      setVoxelEdits(restored ? restored.voxelEdits : []);
      const restoredHistory =
        restored?.strokeHistory ?? createEmptyStrokeHistory();
      strokeHistoryRef.current = restoredHistory;
      setStrokeHistory(restoredHistory);
      setEditRevision((r) => r + 1);
      setMeshRevision((r) => r + 1);
      setShowSuccessModal(false);

      setLogs((prev) => [
        ...prev,
        {
          id: `log-sw-${Date.now()}`,
          type: "command",
          text: `switch-scenario --case=${scenarioId}`,
          timestamp: new Date().toLocaleTimeString(),
        },
        {
          id: `log-sw-out-${Date.now()}`,
          type: "info",
          text:
            newConfig && newMetrics
              ? `Loaded ${newConfig.title}. ${newConfig.defectDescription}\n${formatScenarioDiagnostics(newConfig, newMetrics)} (earlier lines above describe the previous case)${restored ? `\nRestored your ${countNeuroDraftEdits(restored)} unsaved edit(s) for this case from this session.` : ""}`
              : `Loaded ${scenarioId}`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    },
    [scenarios]
  );

  // Switch Scenario Handler (User Click)
  const handleSelectScenario = useCallback(
    (scenarioId: ScenarioId) => {
      applyScenarioState(scenarioId);

      // Defect cases are synthetic: leave a real-scan dataset when one is picked.
      const leaveDataset = !isNeuroSelectionValid(activeDataset, scenarioId);

      setParams(
        {
          scenario: scenarioId === "dura_inclusion" ? null : scenarioId,
          tool: null,
          ...(leaveDataset ? { dataset: null } : {}),
        },
        { replace: false }
      );

      recordEvent("neuro", "project_click");
    },
    [applyScenarioState, setParams, recordEvent, activeDataset]
  );

  // Load the hash's case on mount, after hydration, and on browser
  // Back/Forward navigation.
  useEffect(() => {
    const rawSc =
      (params.scenario as ScenarioId | undefined) || "dura_inclusion";
    if (scenarios && scenarios[rawSc] && rawSc !== activeScenarioId) {
      applyScenarioState(rawSc);
    }
  }, [params.scenario, scenarios, activeScenarioId, applyScenarioState]);

  const setViewMode = (mode: NeuroViewMode) => {
    setParam("view", mode === "split" ? null : mode, { replace: true });
  };

  const setActiveDataset = (dataset: DatasetSource) => {
    setParam("dataset", dataset === "case_study" ? null : dataset, {
      replace: true,
    });
  };

  const setToolMode = useCallback(
    (tool: ToolMode) => {
      setParam(
        "tool",
        tool === (currentScenario?.recommendedTool || "inspect") ? null : tool,
        { replace: true }
      );
    },
    [currentScenario, setParam]
  );

  const { copy: copyShareLink } = useClipboard({
    successMessage:
      "Link copied: case, view and tool only. Your edits are not included.",
    onSuccess: () => {
      try {
        playSuccess();
      } catch {}
      // useClipboard already announced successMessage; show it without speaking it twice.
      toast.success(
        "Link copied: case, view and tool only. Your edits are not included.",
        { duration: 3500, announce: false }
      );
    },
  });

  const handleCopyShareLink = () => {
    if (typeof window !== "undefined") {
      copyShareLink(window.location.href);
    }
  };

  useEffect(() => {
    return () => {
      if (reconTimerRef.current !== null) {
        clearTimeout(reconTimerRef.current);
        reconTimerRef.current = null;
      }
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  // Hydrate persisted workspace from IndexedDB on mount
  useEffect(() => {
    if (storageOptions === undefined && typeof indexedDB === "undefined") {
      hasHydratedStorageRef.current = true;
      return;
    }
    let isMounted = true;
    const hydrationBaselineLoad = scenarioLoadRef.current;
    loadNeuroWorkspaceState(storageOptions)
      .then((res) => {
        if (!isMounted) return;
        setStorageBackend(res.backend);
        setStorageBytes(res.bytes);
        const ws = res.workspace;
        if (!ws) {
          hasHydratedStorageRef.current = true;
          setIsStorageHydrated(true);
          return;
        }

        // Merge the saved active scenario's edits into per-case drafts so no
        // case's edits leak onto Case 01 or get lost when opening another case.
        const mergedDrafts = withNeuroDraft(ws.drafts, ws.activeScenarioId, {
          controlPoints: ws.controlPoints,
          voxelEdits: ws.voxelEdits,
          strokeHistory: ws.strokeHistory,
        });

        // If a user interaction switched cases or uploaded a volume before IDB
        // resolved, preserve the newer active state and merge older case drafts.
        if (scenarioLoadRef.current !== hydrationBaselineLoad) {
          const combinedDrafts: NeuroDraftMap = {
            ...mergedDrafts,
            ...draftsRef.current,
          };
          draftsRef.current = combinedDrafts;
          setDrafts(combinedDrafts);
          hasHydratedStorageRef.current = true;
          setIsStorageHydrated(true);
          return;
        }

        const liveHashParams =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.hash.replace(/^#/, ""))
            : new URLSearchParams();
        const rawHashScenario = liveHashParams.get("scenario") ?? undefined;
        const rawHashDataset = liveHashParams.get("dataset") ?? undefined;
        const hasExplicitScenarioHash = isScenarioId(rawHashScenario);

        const targetScenario: ScenarioId = isScenarioId(rawHashScenario)
          ? rawHashScenario
          : isScenarioId(ws.activeScenarioId)
            ? ws.activeScenarioId
            : "dura_inclusion";

        const candidateDataset: DatasetSource =
          rawHashDataset && HASH_DATASETS.includes(rawHashDataset)
            ? (rawHashDataset as DatasetSource)
            : !hasExplicitScenarioHash &&
                HASH_DATASETS.includes(ws.activeDataset)
              ? ws.activeDataset
              : "case_study";
        const targetDataset: DatasetSource = isNeuroSelectionValid(
          candidateDataset,
          targetScenario
        )
          ? candidateDataset
          : "case_study";

        draftsRef.current = mergedDrafts;
        setDrafts(mergedDrafts);
        setIsosurfaceThreshold(ws.isosurfaceThreshold);
        setActiveEditLayer(ws.activeEditLayer);

        if (ws.overlayLayer && targetScenario === ws.activeScenarioId) {
          setOverlayLayer(ws.overlayLayer);
          setOverlayOpacity(ws.overlayLayer.opacity);
          setShowOverlayMask(ws.overlayLayer.visible);
        }

        scenarioLoadRef.current += 1;
        committedScenarioRef.current = targetScenario;
        activeScenarioRef.current = targetScenario;
        setActiveScenarioId(targetScenario);

        if (!hasExplicitScenarioHash) {
          setParams(
            {
              scenario:
                targetScenario === "dura_inclusion" ? null : targetScenario,
              dataset: targetDataset === "case_study" ? null : targetDataset,
            },
            { replace: true }
          );
        }

        if (ws.uploadedVolume && targetScenario === ws.activeScenarioId) {
          const hydratedVol = hydrateVolumeFromStorage(
            ws.uploadedVolume,
            ws.overlayLayer
          );
          setUploadedVolume(hydratedVol);
          setVolume(hydratedVol);
          setCrosshair({
            x: Math.floor(hydratedVol.dimensions.width / 2),
            y: Math.floor(hydratedVol.dimensions.height / 2),
            z: Math.floor(hydratedVol.dimensions.depth / 2),
          });
          setControlPoints(ws.controlPoints);
          setVoxelEdits(ws.voxelEdits);
          strokeHistoryRef.current = ws.strokeHistory;
          setStrokeHistory(ws.strokeHistory);
          setEditRevision((r) => r + 1);
          setMeshRevision((r) => r + 1);
        } else {
          const targetDraft = mergedDrafts[targetScenario];
          const scs = getNeuroScenariosSync();
          const targetConfig = scs[targetScenario];
          const baseVol = computeSyntheticVolumeSync(targetScenario);
          if (ws.overlayLayer && targetScenario === ws.activeScenarioId) {
            baseVol.overlayMask = ws.overlayLayer.data.slice();
          }
          if (targetDraft && targetDraft.voxelEdits.length > 0) {
            applyVoxelEditsToVolume(baseVol, targetDraft.voxelEdits);
          }
          const nextControlPoints = targetDraft
            ? targetDraft.controlPoints
            : [];
          const nextVoxelEdits = targetDraft ? targetDraft.voxelEdits : [];
          const nextHistory =
            targetDraft?.strokeHistory ?? createEmptyStrokeHistory();
          const nextMetrics = targetConfig
            ? computeQAMetricsSync(
                targetConfig,
                baseVol,
                nextControlPoints,
                nextVoxelEdits
              )
            : null;

          setVolume(baseVol);
          if (targetConfig) {
            setCrosshair(targetConfig.targetCoords);
          }
          if (nextMetrics) {
            setQaMetrics(nextMetrics);
          }
          setControlPoints(nextControlPoints);
          setVoxelEdits(nextVoxelEdits);
          strokeHistoryRef.current = nextHistory;
          setStrokeHistory(nextHistory);
          setEditRevision((r) => r + 1);
          setMeshRevision((r) => r + 1);

          if (!hasExplicitScenarioHash && targetConfig && nextMetrics) {
            setLogs([
              {
                id: "log-init-1",
                type: "info",
                text: "FreeSurfer v7.4.1 (Linux x86_64) environment loaded.",
                timestamp: "00:00:01",
              },
              {
                id: "log-init-sim",
                type: "info",
                text: NEURO_TERMINAL_SIMULATION_NOTICE,
                timestamp: "00:00:01",
              },
              {
                id: "log-init-2",
                type: "output",
                text: `Loaded subject sub-01 [${targetConfig.title}]\n${formatScenarioDiagnostics(targetConfig, nextMetrics)}`,
                timestamp: "00:00:02",
              },
            ]);
          }
        }

        hasHydratedStorageRef.current = true;
        setIsStorageHydrated(true);
      })
      .catch((err) => {
        if (!isMounted) return;
        hasHydratedStorageRef.current = true;
        setIsStorageHydrated(true);
        logger.warn("Failed to hydrate NeuroRecon IndexedDB workspace:", err);
      });
    return () => {
      isMounted = false;
    };
  }, [storageOptions, setParams]);

  // Persist workspace snapshot to IndexedDB (capped at 250 MB) with in-memory fallback
  useEffect(() => {
    if (!isStorageHydrated || !hasHydratedStorageRef.current) return;
    if (storageOptions === undefined && typeof indexedDB === "undefined") {
      return;
    }

    const hasPersistedData =
      uploadedVolume !== null ||
      overlayLayer !== null ||
      controlPoints.length > 0 ||
      voxelEdits.length > 0 ||
      strokeHistory.undoStack.length > 0 ||
      strokeHistory.redoStack.length > 0 ||
      Object.keys(drafts).length > 0 ||
      activeScenarioId !== "dura_inclusion" ||
      activeDataset !== "case_study" ||
      storageBytes > 0;
    if (!hasPersistedData) return;

    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }

    let isMounted = true;
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      const syncedOverlay: OverlayMaskLayer | null = overlayLayer
        ? {
            ...overlayLayer,
            data: volume.overlayMask
              ? volume.overlayMask.slice()
              : overlayLayer.data.slice(),
            opacity: overlayOpacity,
            visible: showOverlayMask,
          }
        : null;

      saveNeuroWorkspaceState(
        {
          updatedAt: Date.now(),
          activeScenarioId,
          activeDataset,
          activeEditLayer,
          isosurfaceThreshold,
          uploadedVolume: uploadedVolume
            ? serializeVolumeForStorage(uploadedVolume)
            : null,
          overlayLayer: syncedOverlay,
          controlPoints,
          voxelEdits,
          strokeHistory,
          drafts,
        },
        storageOptions
      )
        .then((res) => {
          if (!isMounted) return;
          if (res.ok) {
            setStorageBackend(res.backend);
            setStorageBytes(res.bytes);
          } else {
            toast.error(res.message);
            setLogs((prev) => [
              ...prev,
              {
                id: `log-quota-${Date.now()}`,
                type: "error",
                text: res.message,
                timestamp: new Date().toLocaleTimeString(),
              },
            ]);
          }
        })
        .catch((err) => {
          logger.warn("Failed to persist NeuroRecon workspace:", err);
        });
    }, 100);

    return () => {
      isMounted = false;
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [
    uploadedVolume,
    overlayLayer,
    overlayOpacity,
    showOverlayMask,
    controlPoints,
    voxelEdits,
    strokeHistory,
    drafts,
    activeScenarioId,
    activeDataset,
    activeEditLayer,
    isosurfaceThreshold,
    isStorageHydrated,
    storageBytes,
    editRevision,
    volume,
    storageOptions,
    toast,
  ]);

  // Re-evaluate QA metrics on state changes
  useEffect(() => {
    if (!currentScenario || !volume) return;
    let isMounted = true;
    computeQAMetrics(currentScenario, volume, controlPoints, voxelEdits).then(
      (metrics) => {
        if (isMounted) setQaMetrics(metrics);
      }
    );
    return () => {
      isMounted = false;
    };
  }, [currentScenario, volume, controlPoints, voxelEdits]);

  // Add Control Point Handler
  const handleAddControlPoint = (
    point: Omit<ControlPoint, "id" | "timestamp">
  ) => {
    const now = Date.now();
    const newCP: ControlPoint = {
      ...point,
      id: `cp-${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
    };
    const nextHistory = pushNeuroStroke(strokeHistoryRef.current, {
      id: `stroke-${newCP.id}`,
      kind: "control_point",
      voxelEdits: [],
      controlPoint: newCP,
      timestamp: now,
    });
    strokeHistoryRef.current = nextHistory;
    setStrokeHistory(nextHistory);
    setControlPoints((prev) => [...prev, newCP]);
    setMeshRevision((r) => r + 1);
    playNote(620, 0.08); // Pleasant high tick

    setLogs((prev) => [
      ...prev,
      {
        id: `log-cp-${now}`,
        type: "info",
        text: `Added Control Point at (${point.x}, ${point.y}, ${point.z}) with target intensity 110.`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  };

  // Apply Voxel Edits Handler
  const handleApplyVoxelEdits = (edits: VoxelEdit[]) => {
    const { width, height, depth } = volume.dimensions;
    const appliedEdits: VoxelEdit[] = [];
    edits.forEach((e) => {
      if (
        e.x < 0 ||
        e.x >= width ||
        e.y < 0 ||
        e.y >= height ||
        e.z < 0 ||
        e.z >= depth
      ) {
        return;
      }
      const idx = getIndex(e.x, e.y, e.z, width, height);
      if (e.layer === "overlay") {
        const ovMask = volume.overlayMask;
        if (!ovMask) return;
        const originalValue = ovMask[idx];
        if (originalValue === e.newValue) return;
        appliedEdits.push({ ...e, originalValue });
        ovMask[idx] = e.newValue;
        return;
      }
      const mask = e.layer === "brainmask" ? volume.brainmask : volume.wmMask;
      const originalValue = mask[idx];
      if (originalValue === e.newValue) return;
      appliedEdits.push({ ...e, originalValue });
      if (e.layer === "brainmask") {
        volume.brainmask[idx] = e.newValue;
      } else if (e.layer === "wm") {
        volume.wmMask[idx] = e.newValue;
        if (volume.sourceFormat !== "nifti" && volume.sourceFormat !== "mgz") {
          volume.rawT1[idx] = e.newValue === 1 ? 110 : 70;
        }
      }
    });

    if (appliedEdits.length === 0) return;
    setVoxelEdits((prev) => [...prev, ...appliedEdits]);
    setEditRevision((r) => r + 1);

    playNote(toolMode === "paint" ? 480 : 340, 0.05);
  };

  // Record a completed brush/erase pointer stroke onto the Undo/Redo stack
  const handleCommitStroke = useCallback((stroke: CommittedBrushStroke) => {
    const nextHistory = pushNeuroStroke(strokeHistoryRef.current, {
      id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: stroke.kind,
      layer: stroke.layer,
      voxelEdits: stroke.voxelEdits,
      timestamp: Date.now(),
    });
    strokeHistoryRef.current = nextHistory;
    setStrokeHistory(nextHistory);
    setMeshRevision((r) => r + 1);
  }, []);

  // Per-Stroke Undo Handler (Ctrl+Z / Cmd+Z)
  const handleUndoStroke = useCallback(() => {
    const { stroke, history: nextHistory } = stepUndoStrokeHistory(
      strokeHistoryRef.current
    );
    if (!stroke) return;
    strokeHistoryRef.current = nextHistory;
    setStrokeHistory(nextHistory);
    if (stroke.voxelEdits.length > 0) {
      revertVoxelEditsOnVolume(volume, stroke.voxelEdits);
    }
    const derived = deriveDraftFromStrokeStack(nextHistory.undoStack);
    setControlPoints(derived.controlPoints);
    setVoxelEdits(derived.voxelEdits);
    setEditRevision((r) => r + 1);
    setMeshRevision((r) => r + 1);
    playNote(360, 0.06);
    setLogs((prev) => [
      ...prev,
      {
        id: `log-undo-${Date.now()}`,
        type: "info",
        text: `Undid ${stroke.kind} stroke (${stroke.voxelEdits.length > 0 ? `${stroke.voxelEdits.length} voxel(s)` : stroke.controlPoint?.label || "control point"}).`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }, [volume, playNote]);

  // Per-Stroke Redo Handler (Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y)
  const handleRedoStroke = useCallback(() => {
    const { stroke, history: nextHistory } = stepRedoStrokeHistory(
      strokeHistoryRef.current
    );
    if (!stroke) return;
    strokeHistoryRef.current = nextHistory;
    setStrokeHistory(nextHistory);
    if (stroke.voxelEdits.length > 0) {
      applyVoxelEditsToVolume(volume, stroke.voxelEdits);
    }
    const derived = deriveDraftFromStrokeStack(nextHistory.undoStack);
    setControlPoints(derived.controlPoints);
    setVoxelEdits(derived.voxelEdits);
    setEditRevision((r) => r + 1);
    setMeshRevision((r) => r + 1);
    playNote(500, 0.06);
    setLogs((prev) => [
      ...prev,
      {
        id: `log-redo-${Date.now()}`,
        type: "info",
        text: `Redid ${stroke.kind} stroke (${stroke.voxelEdits.length > 0 ? `${stroke.voxelEdits.length} voxel(s)` : stroke.controlPoint?.label || "control point"}).`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }, [volume, playNote]);

  // Native NIfTI (.nii / .nii.gz) & FreeSurfer (.mgz) Upload Handler
  const handleUploadVolumeFile = useCallback(
    async (file: File) => {
      const request = ++volumeUploadRef.current;
      const scenarioLoad = scenarioLoadRef.current;
      const result = await loadNeuroVolumeFromFile(file);
      if (
        !mountedRef.current ||
        request !== volumeUploadRef.current ||
        scenarioLoad !== scenarioLoadRef.current
      ) {
        return;
      }
      if (!result.ok) {
        toast.error(result.message);
        setLogs((prev) => [
          ...prev,
          {
            id: `log-upload-err-${Date.now()}`,
            type: "error",
            text: `Volume import failed (${file.name}): ${result.message}`,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
        return;
      }

      const loadedVol = result.data;
      scenarioLoadRef.current += 1;
      overlayImportRef.current += 1;
      setUploadedVolume(loadedVol);
      setVolume(loadedVol);
      setOverlayLayer(null);
      setActiveEditLayer("brainmask");
      setControlPoints([]);
      setVoxelEdits([]);
      const emptyHistory = createEmptyStrokeHistory();
      strokeHistoryRef.current = emptyHistory;
      setStrokeHistory(emptyHistory);
      setVectorContours([]);
      setRoiStats(null);
      setCrosshair({
        x: Math.floor(loadedVol.dimensions.width / 2),
        y: Math.floor(loadedVol.dimensions.height / 2),
        z: Math.floor(loadedVol.dimensions.depth / 2),
      });
      setEditRevision((r) => r + 1);
      setMeshRevision((r) => r + 1);
      playSuccess();

      const sp = loadedVol.spacing ?? DEFAULT_VOXEL_SPACING;
      const summary = `Loaded ${file.name} (${loadedVol.dimensions.width}×${loadedVol.dimensions.height}×${loadedVol.dimensions.depth}, ${Number(sp.x.toFixed(2))}×${Number(sp.y.toFixed(2))}×${Number(sp.z.toFixed(2))} mm)`;
      toast.success(summary);
      setLogs((prev) => [
        ...prev,
        {
          id: `log-upload-${Date.now()}`,
          type: "success",
          text: `${summary}. Live 3D marching-cubes surface reconstructed directly from uploaded volume.`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    },
    [toast, playSuccess]
  );

  // External Segmentation Overlay Mask (.nii / .nii.gz) Import Handler
  const handleImportOverlayFile = useCallback(
    async (file: File) => {
      const request = ++overlayImportRef.current;
      const scenarioLoad = scenarioLoadRef.current;
      const result = await loadNeuroOverlayMaskFromFile(
        file,
        volume,
        overlayOpacity
      );
      if (
        !mountedRef.current ||
        request !== overlayImportRef.current ||
        scenarioLoad !== scenarioLoadRef.current
      ) {
        return;
      }
      if (!result.ok) {
        toast.error(result.message);
        setLogs((prev) => [
          ...prev,
          {
            id: `log-ovl-err-${Date.now()}`,
            type: "error",
            text: `Overlay alignment rejected (${file.name}): ${result.message}`,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
        return;
      }

      const layer = result.data;
      const nextVol: SyntheticVolume = {
        ...volume,
        overlayMask: layer.data.slice(),
      };
      setVolume(nextVol);
      if (uploadedVolume) {
        setUploadedVolume(nextVol);
      }
      setOverlayLayer(layer);
      setShowOverlayMask(true);
      setActiveEditLayer("overlay");
      setEditRevision((r) => r + 1);
      setMeshRevision((r) => r + 1);
      playSuccess();
      toast.success(`Imported aligned overlay mask: ${layer.name}`);
      setLogs((prev) => [
        ...prev,
        {
          id: `log-ovl-${Date.now()}`,
          type: "success",
          text: `Imported aligned overlay mask '${layer.name}' (${layer.dimensions.width}×${layer.dimensions.height}×${layer.dimensions.depth}).`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    },
    [volume, uploadedVolume, overlayOpacity, toast, playSuccess]
  );

  // Export Active Mask Layer as Native-Resolution .nii.gz with Source Affine
  const handleExportMask = useCallback(async () => {
    const mask =
      activeEditLayer === "overlay" && volume.overlayMask
        ? volume.overlayMask
        : activeEditLayer === "wm"
          ? volume.wmMask
          : volume.brainmask;
    const baseName = (uploadedVolume?.fileName ?? activeScenarioId).replace(
      /\.(nii(\.gz)?|mgz|mgh)$/i,
      ""
    );
    const outName = `${baseName}-${activeEditLayer}.nii.gz`;
    await exportMaskAsNiftiGz(
      mask,
      {
        dimensions: volume.dimensions,
        spacing: volume.spacing,
        affine: volume.affine,
        description: `NeuroRecon ${activeEditLayer} mask`,
      },
      outName
    );
    toast.success(`Exported ${outName}`);
    setLogs((prev) => [
      ...prev,
      {
        id: `log-exp-nii-${Date.now()}`,
        type: "success",
        text: `Exported native-resolution NIfTI mask '${outName}' preserving source affine matrix.`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }, [activeEditLayer, volume, uploadedVolume, activeScenarioId, toast]);

  // Export ROI & Histogram Metrics as CSV
  const handleExportCsv = useCallback(() => {
    const baseName = (uploadedVolume?.fileName ?? activeScenarioId).replace(
      /\.(nii(\.gz)?|mgz|mgh)$/i,
      ""
    );
    const outName = `${baseName}-roi-metrics.csv`;
    exportRoiMetricsCsv(
      {
        sourceName: uploadedVolume?.fileName ?? activeScenarioId,
        dimensions: volume.dimensions,
        spacing: volume.spacing,
        roiStats,
        histogram,
      },
      outName
    );
    toast.success(`Exported ${outName}`);
    setLogs((prev) => [
      ...prev,
      {
        id: `log-exp-csv-${Date.now()}`,
        type: "success",
        text: `Exported ROI and 256-bin histogram metrics to '${outName}'.`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }, [uploadedVolume, activeScenarioId, volume, roiStats, histogram, toast]);

  // Purge IndexedDB & In-Memory Local Storage
  const handleClearLocalStorage = useCallback(async () => {
    volumeUploadRef.current += 1;
    overlayImportRef.current += 1;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await clearNeuroLocalStorage(storageOptions);
    draftsRef.current = {};
    setDrafts({});
    setUploadedVolume(null);
    setOverlayLayer(null);
    setActiveEditLayer("brainmask");
    setControlPoints([]);
    setVoxelEdits([]);
    const emptyHistory = createEmptyStrokeHistory();
    strokeHistoryRef.current = emptyHistory;
    setStrokeHistory(emptyHistory);
    setResetUndo(null);
    setStorageBytes(0);
    const freshVol = await computeSyntheticVolume(activeScenarioId);
    setVolume(freshVol);
    if (currentScenario) {
      setCrosshair(currentScenario.targetCoords);
    }
    setEditRevision((r) => r + 1);
    setMeshRevision((r) => r + 1);
    toast.success("Cleared local NeuroRecon storage.");
    setLogs((prev) => [
      ...prev,
      {
        id: `log-clr-idb-${Date.now()}`,
        type: "info",
        text: "Cleared locally cached volumes, overlay masks, control points, and stroke history.",
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }, [storageOptions, activeScenarioId, currentScenario, toast]);

  // Reset Scenario Edits
  const handleReset = async () => {
    if (reconTimerRef.current !== null) {
      clearTimeout(reconTimerRef.current);
      reconTimerRef.current = null;
      setIsProcessing(false);
    }

    const previous: NeuroDraft = {
      controlPoints,
      voxelEdits,
      strokeHistory: strokeHistoryRef.current,
    };
    setResetUndo(countNeuroDraftEdits(previous) > 0 ? previous : null);
    if (uploadedVolume) {
      const resetVol: SyntheticVolume = {
        ...uploadedVolume,
        brainmask: uploadedVolume.initialBrainmask.slice(),
        wmMask: uploadedVolume.initialWmMask.slice(),
        overlayMask: overlayLayer ? overlayLayer.data.slice() : undefined,
      };
      setUploadedVolume(resetVol);
      setVolume(resetVol);
    } else {
      const freshVol = await computeSyntheticVolume(activeScenarioId);
      setVolume(freshVol);
      if (currentScenario) {
        setCrosshair(currentScenario.targetCoords);
      }
    }
    const cleanedDrafts = withNeuroDraft(draftsRef.current, activeScenarioId, {
      controlPoints: [],
      voxelEdits: [],
    });
    draftsRef.current = cleanedDrafts;
    setDrafts(cleanedDrafts);
    setControlPoints([]);
    setVoxelEdits([]);
    const emptyHistory = createEmptyStrokeHistory();
    strokeHistoryRef.current = emptyHistory;
    setStrokeHistory(emptyHistory);
    setEditRevision((r) => r + 1);
    setMeshRevision((r) => r + 1);
    playNote(300, 0.1);

    setLogs((prev) => [
      ...prev,
      {
        id: `log-rst-${Date.now()}`,
        type: "command",
        text: "mri_restore_checkpoint --reset",
        timestamp: new Date().toLocaleTimeString(),
      },
      {
        id: `log-rst-out-${Date.now()}`,
        type: "info",
        text: "Reset all manual voxel edits and control points to baseline.",
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  };

  // Undo the last Reset by replaying its edits onto a fresh volume
  const handleUndoReset = async () => {
    if (!resetUndo) return;
    const restoredEdits = resetUndo;
    if (uploadedVolume) {
      const restoredVol: SyntheticVolume = {
        ...uploadedVolume,
        brainmask: uploadedVolume.initialBrainmask.slice(),
        wmMask: uploadedVolume.initialWmMask.slice(),
        overlayMask: overlayLayer ? overlayLayer.data.slice() : undefined,
      };
      applyVoxelEditsToVolume(restoredVol, restoredEdits.voxelEdits);
      setUploadedVolume(restoredVol);
      setVolume(restoredVol);
    } else {
      const freshVol = await computeSyntheticVolume(activeScenarioId);
      applyVoxelEditsToVolume(freshVol, restoredEdits.voxelEdits);
      setVolume(freshVol);
    }
    setControlPoints(restoredEdits.controlPoints);
    setVoxelEdits(restoredEdits.voxelEdits);
    const restoredHistory =
      restoredEdits.strokeHistory ?? createEmptyStrokeHistory();
    strokeHistoryRef.current = restoredHistory;
    setStrokeHistory(restoredHistory);
    setEditRevision((r) => r + 1);
    setMeshRevision((r) => r + 1);
    setResetUndo(null);
    setLogs((prev) => [
      ...prev,
      {
        id: `log-rst-undo-${Date.now()}`,
        type: "info",
        text: `Restored ${countNeuroDraftEdits(restoredEdits)} edit(s) cleared by Reset.`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  };

  // Run recon-all Pipeline Execution
  const handleRunRecon = useCallback(async () => {
    if (!currentScenario || !volume) return;
    if (reconTimerRef.current !== null) {
      clearTimeout(reconTimerRef.current);
    }

    setIsProcessing(true);
    playNote(520, 0.15);

    const cmdStr =
      toolMode === "control_point"
        ? "recon-all -s sub-01 -autorecon2-cp"
        : activeScenarioId === "topological_handle"
          ? "recon-all -s sub-01 -autorecon2-wm -fix-topology"
          : "recon-all -s sub-01 -autorecon2 -autorecon3";

    setLogs((prev) => [
      ...prev,
      {
        id: `log-run-${Date.now()}`,
        type: "command",
        text: cmdStr,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);

    const metrics = await computeQAMetrics(
      currentScenario,
      volume,
      controlPoints,
      voxelEdits
    );

    reconTimerRef.current = setTimeout(() => {
      reconTimerRef.current = null;
      setIsProcessing(false);

      if (metrics.isResolved) {
        const prev = scoreStateRef.current;
        const alreadyEarned = prev.resolvedScenarios.includes(activeScenarioId);
        const isSandbox = activeScenarioId === "sandbox";
        // Reward policy (#1218): each repair scenario pays out once per
        // session; Sandbox is inspection-only and never pays out.
        if (isSandbox || alreadyEarned) {
          playNote(440, 0.1);
          setLogs((logs) => [
            ...logs,
            {
              id: `log-res-insp-${Date.now()}`,
              type: "info",
              text: isSandbox
                ? `[INSPECTION PASS] Sandbox volume verified with no defects to correct. Estimated Euler χ = ${metrics.eulerCharacteristic}, estimated Dice = ${(metrics.diceScore * 100).toFixed(1)}%. No points awarded.`
                : `[SIMULATION PASSED] Case already completed; re-verified. Estimated Euler χ = ${metrics.eulerCharacteristic}, estimated Dice = ${(metrics.diceScore * 100).toFixed(1)}%. No additional points.`,
              timestamp: new Date().toLocaleTimeString(),
            },
          ]);
          return;
        }
        const reward = 500 * prev.multiplier;
        const next: ScoreState = {
          score: prev.score + reward,
          multiplier: Math.min(4, prev.multiplier + 1),
          streak: prev.streak + 1,
          resolvedScenarios: [...prev.resolvedScenarios, activeScenarioId],
        };
        scoreStateRef.current = next;
        setScoreState(next);
        setLastReward(reward);
        playSuccess();
        setShowSuccessModal(true);

        setLogs((logs) => [
          ...logs,
          {
            id: `log-res-succ-${Date.now()}`,
            type: "success",
            text: `[SIMULATION PASSED] ${currentScenario.successMessage} Estimated Euler χ = ${metrics.eulerCharacteristic}, estimated Dice = ${(metrics.diceScore * 100).toFixed(1)}%. +${reward} PTS`,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);

        recordEvent("neuro", "project_click");
      } else {
        playNote(380, 0.1);
        setLogs((prev) => [
          ...prev,
          {
            id: `log-res-prog-${Date.now()}`,
            type: "info",
            text: `[INCOMPLETE] Simulated recon executed. Estimated remaining defect units: ${metrics.defectCount}. Estimated Euler χ = ${metrics.eulerCharacteristic}. Continue manual correction.`,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
      }
    }, 850);
  }, [
    toolMode,
    activeScenarioId,
    currentScenario,
    volume,
    controlPoints,
    voxelEdits,
    playNote,
    playSuccess,
    recordEvent,
    setLogs,
  ]);

  // CLI Command Execution Router
  const handleExecuteCliCommand = async (cmd: string) => {
    const trimmed = cmd.trim().toLowerCase();
    const timestamp = new Date().toLocaleTimeString();

    setLogs((prev) => [
      ...prev,
      { id: `cmd-${Date.now()}`, type: "command", text: cmd, timestamp },
    ]);

    if (trimmed.startsWith("recon-all")) {
      const parsed = parseReconAllCommand(trimmed);
      if (parsed.ok) {
        handleRunRecon();
      } else {
        setLogs((prev) => [
          ...prev,
          {
            id: `out-recon-err-${Date.now()}`,
            type: "error",
            text: parsed.error,
            timestamp,
          },
        ]);
      }
    } else if (trimmed === "help") {
      setLogs((prev) => [
        ...prev,
        {
          id: `out-help-${Date.now()}`,
          type: "output",
          text: `Constrained simulation; only these commands are modeled:\n  recon-all [-s <subject>] [-autorecon2 | -autorecon2-cp | -autorecon2-wm | -autorecon3 | -all]\n                            : Run the simulated repair check (all stages behave the same)\n  freeview -f <mesh>        : Inspect surface meshes\n  stats                     : Print cortical & subcortical volume metrics\n  euler                     : Display Euler characteristic diagnostics\n  cp list                   : List active control point anchors\n  dataset [cases|mni152|oasis] : Switch 3D reference dataset\n  clear                     : Clear terminal log buffer`,
          timestamp,
        },
      ]);
    } else if (trimmed === "stats") {
      if (qaMetrics) {
        setLogs((prev) => [
          ...prev,
          {
            id: `out-stats-${Date.now()}`,
            type: "output",
            text: `Morphometric Stats (simulated; not aseg.stats / aparc.stats):\n  Example Intracranial Volume (eTIV): 1,482,910 mm³\n  Example Gray Matter Volume: 712,450 mm³\n  Example White Matter Volume: 489,120 mm³\n  Estimated Mean Cortical Thickness: ${qaMetrics.meanCorticalThicknessMm} mm\n  Estimated Dice Trend (no reference mask): ${(qaMetrics.diceScore * 100).toFixed(1)}%\n  Estimated Defect Units: ${qaMetrics.defectCount}`,
            timestamp,
          },
        ]);
      }
    } else if (trimmed === "euler") {
      if (qaMetrics && currentScenario) {
        setLogs((prev) => [
          ...prev,
          {
            id: `out-euler-${Date.now()}`,
            type: "output",
            text: `Estimated Euler Characteristic: χ = ${qaMetrics.eulerCharacteristic} (Scenario target = ${currentScenario.targetEuler})\nThis value is interpolated from simulated repair progress, not measured from a surface mesh.\nStatus: ${
              qaMetrics.eulerCharacteristic === currentScenario.targetEuler
                ? "Scenario target reached"
                : "Scenario repair in progress"
            }`,
            timestamp,
          },
        ]);
      }
    } else if (trimmed === "cp list") {
      if (controlPoints.length === 0) {
        setLogs((prev) => [
          ...prev,
          {
            id: `out-cp-empty-${Date.now()}`,
            type: "info",
            text: "No control points placed yet. Use tool [2] or 'C' key.",
            timestamp,
          },
        ]);
      } else {
        const cpListStr = controlPoints
          .map(
            (cp, idx) =>
              `  ${idx + 1}. [${cp.label || "CP"}] (${cp.x}, ${cp.y}, ${cp.z}) -> Target Int: ${cp.intensity}`
          )
          .join("\n");
        setLogs((prev) => [
          ...prev,
          {
            id: `out-cp-list-${Date.now()}`,
            type: "output",
            text: `Active Control Points (${controlPoints.length}):\n${cpListStr}`,
            timestamp,
          },
        ]);
      }
    } else if (trimmed.startsWith("dataset")) {
      const parts = trimmed.split(" ");
      const target = parts[1];
      if (
        target === "mni152" ||
        target === "oasis" ||
        target === "cases" ||
        target === "case_study"
      ) {
        const dId =
          target === "cases" ? "case_study" : (target as DatasetSource);
        setActiveDataset(dId);
        if (dId !== "case_study") {
          handleSelectScenario("sandbox");
        }
        const dCfgs = datasetConfigs || (await getNeuroDatasetConfigs());
        const dCfg = dCfgs[dId];
        setLogs((prev) => [
          ...prev,
          {
            id: `out-ds-${Date.now()}`,
            type: "success",
            text: `Active dataset set to: ${dCfg ? dCfg.name : dId} (${dCfg ? dCfg.sourceRepo : ""})`,
            timestamp,
          },
        ]);
      } else {
        setLogs((prev) => [
          ...prev,
          {
            id: `out-ds-list-${Date.now()}`,
            type: "info",
            text: `Available datasets (all bundled meshes are procedural synthetic geometry; see /models/ATTRIBUTION.md):\n  dataset cases   : FreeSurfer Clinical QA Cases 01-04 (synthetic)\n  dataset mni152  : MNI152-style procedural synthetic cortical preset\n  dataset oasis   : OASIS-style procedural synthetic cortical preset`,
            timestamp,
          },
        ]);
      }
    } else if (trimmed === "clear") {
      setLogs([]);
    } else {
      setLogs((prev) => [
        ...prev,
        {
          id: `out-err-${Date.now()}`,
          type: "error",
          text: `Command not recognized: '${cmd}'. Type 'help' for FreeSurfer syntax guide.`,
          timestamp,
        },
      ]);
    }
  };

  const isDialogOpen = isFieldManualOpen || showSuccessModal;

  // Keyboard shortcuts. The studio root is a keyboard boundary so global
  // shortcuts yield to it; its own hotkeys opt back in. They are suspended
  // while a modal dialog owns the keyboard.
  useHotkeys(
    NEURO_STUDIO_HOTKEYS,
    (e) => {
      // Ignore text entry, dialogs and Space on natively activating
      // controls. preventDefault stays per action so Space still presses a
      // focused button.
      const action = resolveNeuroHotkey(e);
      if (!action) return;
      if (action.type === "tool") {
        setToolMode(action.tool);
      } else if (action.type === "run") {
        e.preventDefault();
        if (!isProcessing) handleRunRecon();
      } else if (action.type === "undo") {
        e.preventDefault();
        handleUndoStroke();
      } else if (action.type === "redo") {
        e.preventDefault();
        handleRedoStroke();
      } else {
        setIsFieldManualOpen((prev) => !prev);
      }
    },
    { enabled: !isDialogOpen, allowInKeyboardBoundary: true }
  );

  // Next Scenario Advancer
  const handleAdvanceNextScenario = async () => {
    setShowSuccessModal(false);
    const scList =
      scenarioList.length > 0 ? scenarioList : await getNeuroScenarioList();
    const currIdx = scList.indexOf(activeScenarioId);
    if (currIdx < scList.length - 1) {
      handleSelectScenario(scList[currIdx + 1]);
    } else {
      handleSelectScenario("sandbox");
    }
  };

  if (
    !scenarios ||
    !datasetConfigs ||
    !volume ||
    !qaMetrics ||
    !currentScenario
  ) {
    return <NeuroReconSkeleton />;
  }

  const activeDatasetConfig = datasetConfigs[activeDataset];
  const viewer3DVolume =
    uploadedVolume ??
    (!activeDatasetConfig?.modelUrl && activeScenarioId !== "sandbox"
      ? volume
      : null);
  const provenance = getNeuroProvenance(
    activeDataset,
    activeDatasetConfig?.name,
    uploadedVolume
      ? {
          fileName: uploadedVolume.fileName ?? "uploaded.nii.gz",
          dimensions: uploadedVolume.dimensions,
          spacing: uploadedVolume.spacing ?? DEFAULT_VOXEL_SPACING,
          format: uploadedVolume.sourceFormat === "mgz" ? "mgz" : "nifti",
        }
      : null
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
          void handleUploadVolumeFile(file);
        }
      }}
      className={`w-full max-w-7xl mx-auto py-1.5 space-y-2 transition-colors ${
        isDragOver
          ? "ring-2 ring-brand-cyan/60 rounded-3xl bg-brand-cyan/5"
          : ""
      }`}
      data-keyboard-boundary="true"
      inert={isDialogOpen}
    >
      {/* Interactive First Action Guide & Onboarding Disclosure Banner */}
      {showOnboarding && (
        <div
          data-testid="neuro-onboarding-banner"
          className={`${
            mobileTab === "qa" ? "block" : "hidden md:block"
          } bg-zinc-900/90 border border-brand-cyan/30 rounded-2xl px-3.5 py-1.5 backdrop-blur-xl relative overflow-hidden`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={isGuideExpanded}
              aria-controls="neuro-onboarding-body"
              onClick={() => setIsGuideExpanded((prev) => !prev)}
              className="flex items-center gap-2 text-left min-h-[44px] py-1 pr-2 rounded-xl hover:bg-zinc-800/60 transition-colors min-w-0 flex-1"
            >
              <IconCompass className="w-4 h-4 shrink-0 text-brand-cyan" />
              <span className="text-xs font-bold font-mono uppercase tracking-wider text-white truncate">
                First Action Guide · How to Repair Cortical Surfaces
              </span>
              <span className="hidden lg:inline text-[11px] font-mono text-amber-400/90 truncate">
                · Educational Simulation Notice: Not for clinical diagnosis
              </span>
              <IconChevronDown
                className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                  isGuideExpanded ? "rotate-180" : ""
                }`}
              />
            </button>
            <TooltipButton
              onClick={() => setShowOnboarding(false)}
              tooltip="Dismiss Guide"
              aria-label="Dismiss First Action Guide"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
            >
              <IconX className="w-4 h-4" />
            </TooltipButton>
          </div>

          <div
            id="neuro-onboarding-body"
            className={
              isGuideExpanded
                ? "space-y-3 pt-2.5 pb-1.5 border-t border-zinc-800/70"
                : "hidden"
            }
          >
            <p className="text-xs text-zinc-300 leading-relaxed font-sans">
              Welcome to <strong>NeuroRecon Studio</strong>, an interactive CAD
              simulator for FreeSurfer cortical surface reconstruction and
              topological defect repair.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
              <div className="bg-zinc-950/80 p-3 rounded-2xl border border-zinc-800 space-y-1">
                <div className="text-brand-cyan font-bold">1. SELECT CASE</div>
                <p className="text-[11px] text-zinc-400 leading-snug">
                  Choose a defect scenario (e.g. Dura Over-Inclusion or
                  Hypointensity) or switch between procedural synthetic presets.
                  Bundled 3D meshes, 2D slices and QA metrics are synthetic (see{" "}
                  <a
                    href="/models/ATTRIBUTION.md"
                    className="underline decoration-zinc-500 hover:text-white"
                  >
                    mesh attribution
                  </a>
                  ).
                </p>
              </div>
              <div className="bg-zinc-950/80 p-3 rounded-2xl border border-zinc-800 space-y-1">
                <div className="text-emerald-400 font-bold">2. EDIT VOXELS</div>
                <p className="text-[11px] text-zinc-400 leading-snug">
                  Use Control Points <kbd className="text-brand-cyan">[2]</kbd>{" "}
                  or Paint/Erase Brushes{" "}
                  <kbd className="text-emerald-400">[3/4]</kbd> on 2D slices.
                </p>
              </div>
              <div className="bg-zinc-950/80 p-3 rounded-2xl border border-zinc-800 space-y-1">
                <div className="text-amber-400 font-bold">3. RUN RECON-ALL</div>
                <p className="text-[11px] text-zinc-400 leading-snug">
                  Click{" "}
                  <strong className="text-brand-cyan">[RUN RECON-ALL]</strong>{" "}
                  or press <kbd>[{NEURO_RUN_RECON_KEY}]</kbd> to check the
                  simulated Euler target χ = 2.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-zinc-800/60 text-xs font-mono">
              <div className="flex items-center gap-1.5 text-amber-400/90 text-[11px]">
                <IconAlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>
                  <strong>Educational Simulation Notice:</strong> Illustrative
                  visualization for software &amp; neuroimaging engineering. Not
                  for clinical diagnosis or medical decision-making.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsFieldManualOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-brand-cyan font-bold transition-all min-h-[44px] flex items-center justify-center"
                >
                  Field Manual [M]
                </button>
                <button
                  onClick={() => setShowOnboarding(false)}
                  className="px-3 py-1.5 rounded-xl bg-brand-cyan text-zinc-950 font-bold hover:bg-brand-cyan/90 transition-all min-h-[44px] flex items-center justify-center"
                >
                  Start Editing
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top Banner / Scenario Selector Header */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2 bg-zinc-900/90 border border-zinc-800 p-2 sm:p-2.5 rounded-2xl backdrop-blur-xl">
        <div className="flex items-center gap-2.5 min-w-0 md:flex-1">
          <div className="w-9 h-9 rounded-xl bg-brand-cyan/10 border border-brand-cyan/20 flex items-center justify-center text-brand-cyan shadow-inner shrink-0">
            <IconBrain className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-brand-cyan truncate">
                {currentScenario.badge}
              </span>
              <span className="text-xs font-mono text-zinc-400">·</span>
              <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                Difficulty: {currentScenario.difficulty}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-white font-mono truncate">
              {currentScenario.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 self-stretch md:self-auto shrink-0 max-w-full">
          {/* Dataset Source Selector (QA Tab on Mobile, Always on Desktop) */}
          <ToggleGroup
            aria-label="Dataset source"
            className={`${
              mobileTab === "qa" ? "flex" : "hidden md:flex"
            } items-center gap-0.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-mono shrink-0 overflow-x-auto max-w-full`}
          >
            {(["case_study", "mni152", "oasis"] as DatasetSource[]).map(
              (dId) => {
                const dCfg = datasetConfigs[dId];
                const isSelected = activeDataset === dId;
                return (
                  <ToggleButton
                    key={dId}
                    pressed={isSelected}
                    onClick={() => {
                      setActiveDataset(dId);
                      playNote(440, 0.08);
                    }}
                    tooltip={dCfg ? dCfg.subtitle : dId}
                    className={`px-2 py-1.5 min-h-[44px] flex items-center justify-center rounded-lg transition-all whitespace-nowrap ${
                      isSelected
                        ? "bg-zinc-800 text-white font-bold border border-zinc-700 shadow-sm"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    <span>
                      {dId === "case_study"
                        ? "QA Scenarios"
                        : dId === "mni152"
                          ? "MNI152 (Synthetic)"
                          : "OASIS (Synthetic)"}
                    </span>
                  </ToggleButton>
                );
              }
            )}
          </ToggleGroup>

          <div className="flex items-center gap-1.5 min-w-0 max-w-full">
            {/* Share Link Button */}
            <TooltipButton
              onClick={handleCopyShareLink}
              className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[44px] min-w-[44px] bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-mono text-zinc-300 hover:text-white transition-all shadow-sm shrink-0"
              tooltip="Copy a link to this case, view and tool. Edits are not included in the link."
            >
              <IconLink className="w-3.5 h-3.5 text-brand-cyan" />
              <span className="sr-only sm:not-sr-only sm:inline">Share</span>
            </TooltipButton>

            {/* Scenario Carousel Tabs */}
            <ToggleGroup
              aria-label="Defect scenarios"
              className="flex flex-nowrap items-center gap-0.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800 overflow-x-auto max-w-full min-w-0"
            >
              {scenarioList.map((scId, idx) => {
                const isResolved = scoreState.resolvedScenarios.includes(scId);
                const isActive = activeScenarioId === scId;
                return (
                  <ToggleButton
                    key={scId}
                    pressed={isActive}
                    onClick={() => handleSelectScenario(scId)}
                    disabled={!isNeuroSelectionValid(activeDataset, scId)}
                    tooltip={
                      isNeuroSelectionValid(activeDataset, scId)
                        ? undefined
                        : "Defect cases use synthetic slices and QA; switch to QA Scenarios to open them."
                    }
                    className={`disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 px-2 py-1.5 min-h-[44px] rounded-lg text-xs font-mono transition-all whitespace-nowrap shrink-0 ${
                      isActive
                        ? "bg-brand-cyan text-zinc-950 font-bold shadow-md"
                        : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                    }`}
                  >
                    <span>
                      {scId === "sandbox" ? "Sandbox" : `Case 0${idx + 1}`}
                    </span>
                    {isResolved && (
                      <IconCheck className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    {(isActive
                      ? controlPoints.length + voxelEdits.length
                      : countNeuroDraftEdits(drafts[scId])) > 0 && (
                      <>
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full bg-amber-400"
                        />
                        <span className="sr-only">has unsaved edits</span>
                      </>
                    )}
                  </ToggleButton>
                );
              })}
            </ToggleGroup>
          </div>
        </div>
      </div>

      {resetUndo && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-zinc-900/80 px-3 py-2 text-xs font-mono text-amber-300"
        >
          <span className="min-w-0 break-words">
            Reset cleared {countNeuroDraftEdits(resetUndo)} edit(s) on this
            case.
          </span>
          <button
            type="button"
            onClick={handleUndoReset}
            className="min-h-[44px] px-3 rounded-lg border border-amber-500/40 text-amber-300 hover:bg-zinc-800"
          >
            Undo reset
          </button>
        </div>
      )}

      {/* Freeview Tool Palette Toolbar (Canvas Tab on Mobile, Always on Desktop) */}
      <div className={mobileTab === "canvas" ? "block" : "hidden md:block"}>
        <NeuroToolbar
          toolMode={toolMode}
          brushRadius={brushRadius}
          activeLayer={activeEditLayer}
          hasOverlayMask={Boolean(overlayLayer)}
          overlayMaskName={overlayLayer?.name}
          showPialContour={showPialContour}
          showWmContour={showWmContour}
          showOverlayMask={showOverlayMask}
          overlayOpacity={overlayOpacity}
          uploadedFileName={uploadedVolume?.fileName}
          canUndo={strokeHistory.undoStack.length > 0}
          canRedo={strokeHistory.redoStack.length > 0}
          storageBytes={storageBytes}
          storageBackend={storageBackend}
          isProcessing={isProcessing}
          onToolModeChange={setToolMode}
          onBrushRadiusChange={setBrushRadius}
          onActiveLayerChange={setActiveEditLayer}
          onTogglePialContour={() => setShowPialContour((prev) => !prev)}
          onToggleWmContour={() => setShowWmContour((prev) => !prev)}
          onToggleOverlayMask={() => setShowOverlayMask((prev) => !prev)}
          onOverlayOpacityChange={setOverlayOpacity}
          onUploadVolumeFile={handleUploadVolumeFile}
          onImportOverlayFile={handleImportOverlayFile}
          onExportMask={handleExportMask}
          onUndo={handleUndoStroke}
          onRedo={handleRedoStroke}
          onClearLocalStorage={handleClearLocalStorage}
          onRunRecon={handleRunRecon}
          onReset={handleReset}
          onOpenFieldManual={() => setIsFieldManualOpen(true)}
        />
      </div>

      {/* Explanatory Lore & Provenance Disclosure + View Mode Splitter */}
      <div
        className={`${
          mobileTab === "canvas" || mobileTab === "qa"
            ? "block"
            : "hidden md:block"
        } ${
          mobileTab === "canvas"
            ? "md:bg-zinc-900/60 md:border md:border-zinc-800/80 md:px-2.5 md:py-1.5"
            : "bg-zinc-900/60 border border-zinc-800/80 px-2.5 py-1.5"
        } rounded-2xl space-y-2`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={isLoreExpanded || mobileTab === "qa"}
            aria-controls="neuro-lore-disclosure-body"
            onClick={() => setIsLoreExpanded((prev) => !prev)}
            className={`${
              mobileTab === "qa" ? "flex" : "hidden md:flex"
            } items-center gap-2 min-h-[44px] py-1 pr-2 rounded-xl hover:bg-zinc-800/60 text-left text-xs min-w-0 flex-1 transition-colors`}
          >
            <IconInfoCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="font-mono font-bold uppercase tracking-wider text-amber-400 shrink-0">
              Case Brief &amp; Provenance
            </span>
            <span className="hidden sm:inline text-zinc-400 truncate font-sans">
              · {currentScenario.defectDescription}
            </span>
            <IconChevronDown
              className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                isLoreExpanded || mobileTab === "qa" ? "rotate-180" : ""
              }`}
            />
          </button>

          {/* View Mode Splitter */}
          <ToggleGroup
            aria-label="Viewport layout"
            className={`${
              mobileTab === "canvas" ? "flex" : "hidden md:flex"
            } items-center justify-between sm:justify-start w-full md:w-auto gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs font-mono shrink-0`}
          >
            <ToggleButton
              pressed={viewMode === "split"}
              onClick={() => setViewMode("split")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 pointer-coarse:min-h-11 rounded-lg transition-all ${
                viewMode === "split"
                  ? "bg-zinc-800 text-white font-bold"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <span>Split 3D/2D</span>
            </ToggleButton>
            <ToggleButton
              pressed={viewMode === "3d"}
              onClick={() => setViewMode("3d")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 pointer-coarse:min-h-11 rounded-lg transition-all ${
                viewMode === "3d"
                  ? "bg-zinc-800 text-white font-bold"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <Icon3dCubeSphere className="w-3.5 h-3.5" />
              <span>3D Only</span>
            </ToggleButton>
            <ToggleButton
              pressed={viewMode === "2d"}
              onClick={() => setViewMode("2d")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 pointer-coarse:min-h-11 rounded-lg transition-all ${
                viewMode === "2d"
                  ? "bg-zinc-800 text-white font-bold"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <IconLayersSubtract className="w-3.5 h-3.5" />
              <span>2D Only</span>
            </ToggleButton>
          </ToggleGroup>
        </div>

        <div
          id="neuro-lore-disclosure-body"
          className={
            isLoreExpanded || mobileTab === "qa"
              ? "space-y-2.5 pt-2 pb-1 border-t border-zinc-800/70"
              : "hidden"
          }
        >
          <div className="text-xs space-y-1">
            <p className="text-zinc-200 leading-relaxed font-sans">
              <strong className="text-amber-400 font-mono uppercase tracking-wider">
                Defect Diagnosis:{" "}
              </strong>
              {currentScenario.defectDescription}
            </p>
            <p className="text-zinc-400 leading-relaxed">
              <strong className="text-brand-cyan font-mono uppercase tracking-wider">
                Remediation Protocol:{" "}
              </strong>
              {currentScenario.lore.remediationProtocol}
            </p>
          </div>

          <p
            className="text-[11px] font-mono text-zinc-400"
            data-testid="neuro-draft-note"
          >
            Edits are kept per case and persisted locally in IndexedDB up to 250
            MB (amber dot marks unsaved edits). Share links never include them;
            use Clear Local Storage to purge cached volumes and edits, or Reset
            to clear only the current case.
          </p>

          {/* Data provenance for each view and metric */}
          <dl
            aria-label="Data provenance"
            className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono text-zinc-400"
            data-testid="neuro-provenance"
          >
            {(
              [
                ["3D mesh", provenance.mesh],
                ["2D slices", provenance.volume],
                ["QA metrics", provenance.qa],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="min-w-0 break-words rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2"
              >
                <dt className="text-zinc-400 uppercase tracking-wider">
                  {label}
                </dt>
                <dd className="text-zinc-300">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Contextual 2D Slice Seeding Hint when ROI Region Grow is active in 3D-only view */}
      {toolMode === "roi_select" && viewMode === "3d" && (
        <div
          role="status"
          data-testid="neuro-roi-3d-slice-hint"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-zinc-900/80 px-4 py-3 text-xs font-mono text-amber-300"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <IconLayersSubtract className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="min-w-0 break-words">
              ROI Region Grow seeds from 2D orthogonal slices, which are hidden
              in 3D Only view. Open Split 3D/2D to click a seed voxel.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewMode("split")}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-amber-500/40 bg-zinc-950 text-amber-300 font-bold hover:bg-zinc-800 transition-all flex items-center gap-1.5 shrink-0"
          >
            <IconLayersSubtract className="w-3.5 h-3.5" />
            <span>Open Split 3D/2D Slices</span>
          </button>
        </div>
      )}

      {/* Main Viewport Canvas Workspace */}
      <div
        className={`${
          mobileTab === "canvas" ? "grid" : "hidden md:grid"
        } grid-cols-1 lg:grid-cols-12 gap-4`}
      >
        {/* 3D Brain Surface Canvas (Span 5 or 12 or 0) */}
        {(viewMode === "split" || viewMode === "3d") && (
          <div
            className={`min-h-[460px] flex flex-col ${
              viewMode === "3d" ? "lg:col-span-12" : "lg:col-span-5"
            }`}
          >
            <Brain3DViewer
              surfaceMode={surfaceMode}
              crosshair={crosshair}
              modelUrl={activeDatasetConfig?.modelUrl}
              uploadedVolume={viewer3DVolume}
              volumeRevision={meshRevision}
              isosurfaceThreshold={isosurfaceThreshold}
              onIsosurfaceThresholdChange={setIsosurfaceThreshold}
              onSurfaceChange={setSurfaceMode}
              onCrosshairChange={setCrosshair}
            />
          </div>
        )}

        {/* 2D Multi-Planar Orthoview Slices (Span 7 or 12 or 0) */}
        {(viewMode === "split" || viewMode === "2d") && (
          <div
            className={`min-h-[460px] flex flex-col ${
              viewMode === "2d" ? "lg:col-span-12" : "lg:col-span-7"
            }`}
          >
            <MultiPlanarSliceViewer
              volume={volume}
              crosshair={crosshair}
              targetPlane={currentScenario.targetPlane}
              toolMode={toolMode}
              brushRadius={brushRadius}
              activeLayer={activeEditLayer}
              showPialContour={showPialContour}
              showWmContour={showWmContour}
              showOverlayMask={showOverlayMask}
              overlayOpacity={overlayOpacity}
              editRevision={editRevision}
              controlPoints={controlPoints}
              vectorContours={vectorContours}
              onCrosshairChange={setCrosshair}
              onAddControlPoint={handleAddControlPoint}
              onApplyVoxelEdits={handleApplyVoxelEdits}
              onCommitStroke={handleCommitStroke}
              onSelectROISeed={handleSelectROISeed}
            />
          </div>
        )}
      </div>

      {/* Live FreeSurfer QA HUD Metrics (QA Tab on Mobile, Always on Desktop) */}
      <div className={mobileTab === "qa" ? "block" : "hidden md:block"}>
        <NeuroMetricsPanel
          scenario={currentScenario}
          metrics={qaMetrics}
          scoreState={scoreState}
        />
      </div>

      {/* Web Worker ROI Analytics Disclosure Panel (ROI Tab on Mobile, Collapsible on Desktop) */}
      <div className={mobileTab === "roi" ? "block" : "hidden md:block"}>
        <ROIAnalyticsPanel
          histogram={histogram}
          roiStats={roiStats}
          qaAlerts={qaAlerts}
          scanDurationMs={qaScanDurationMs}
          collapsible
          forceExpanded={toolMode === "roi_select" || mobileTab === "roi"}
          onJumpToCoord={(coord) => setCrosshair(coord)}
          onExportCsv={handleExportCsv}
        />
      </div>

      {/* FreeSurfer Interactive CLI Terminal (Terminal Tab on Mobile, Always on Desktop) */}
      <div className={mobileTab === "terminal" ? "block" : "hidden md:block"}>
        <FreeSurferTerminal
          logs={logs}
          onExecuteCommand={handleExecuteCliCommand}
          onClearLogs={() => setLogs([])}
        />
      </div>

      {/* Mobile Bottom Workspace Tabs (< 768px) */}
      <nav
        aria-label="NeuroRecon mobile workspace tabs"
        data-testid="neuro-mobile-tabs"
        className="md:hidden fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-zinc-800 bg-zinc-950 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {(
          [
            {
              id: "canvas" as const,
              label: "Canvas",
              icon: <Icon3dCubeSphere className="w-4 h-4" />,
            },
            {
              id: "qa" as const,
              label: "QA",
              icon: <IconBrain className="w-4 h-4" />,
            },
            {
              id: "roi" as const,
              label: "ROI",
              icon: <IconActivity className="w-4 h-4" />,
            },
            {
              id: "terminal" as const,
              label: "Terminal",
              icon: <IconTerminal2 className="w-4 h-4" />,
            },
          ] as const
        ).map((tab) => {
          const isActive = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setMobileTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[64px] px-3 py-1 rounded-xl font-mono text-[11px] active:scale-[0.98] transition-all ${
                isActive
                  ? "bg-brand-cyan/15 text-brand-cyan font-bold border border-brand-cyan/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Field Manual Modal */}
      <NeuroFieldManual
        isOpen={isFieldManualOpen}
        onClose={() => setIsFieldManualOpen(false)}
      />

      {/* Case Resolution Celebration Modal */}
      <NeuroSuccessDialog
        isOpen={showSuccessModal}
        message={currentScenario.successMessage}
        eulerCharacteristic={qaMetrics.eulerCharacteristic}
        diceScore={qaMetrics.diceScore}
        reward={lastReward}
        onStay={() => setShowSuccessModal(false)}
        onAdvance={handleAdvanceNextScenario}
        onSchedule={() => recordEvent("neuro", "project_click")}
      />
    </div>
  );
};
