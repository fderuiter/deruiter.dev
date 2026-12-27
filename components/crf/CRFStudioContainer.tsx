"use client";

import "./studio-theme.css";
import React, {
  useState,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useClipboard } from "@/hooks/useClipboard";
import { buildRovingTabpanelProps } from "@/hooks/useRovingTablist";
import { useToast } from "@/hooks/useToast";
import { DialogScrim } from "@/components/ui/DialogScrim";
import {
  getStudyBranding,
  buildFormCatalog,
  catalogBlockCommand,
  instantiateCatalogForm,
  DEFAULT_TEST_SCOPE,
  type ConditionalFieldValues,
  type OmnibarAction,
  type SlashCommandItem,
} from "@/lib/crf/core";
import { exportStudyToUsdmObject, importStudyFromUsdm } from "@/lib/crf/usdm";
import {
  DeviceViewport,
  type CRFField,
  type StudyProtocol,
} from "@/lib/crf/types";
import {
  reconcileUsdmStudyRevision,
  type StudyRepositoryRecord,
  type StudyWorkspace,
} from "@/lib/study-workspace";
import {
  StudyConflictModal,
  StudyRepositoryBar,
  type StudyConflictPromptState,
} from "@/components/clinical/StudyRepositoryBar";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { useStudyRepository } from "@/components/clinical/useStudyRepository";
import {
  loadInitialStudy,
  loadRecoveredDraftSavedAt,
  resolveInsertionTarget,
  scenarioStaleness,
} from "./study-edit-ops";
import { useStudyHistory } from "./useStudyHistory";
import { useStudioNavigation } from "./useStudioNavigation";
import { useStudyEditor } from "./useStudyEditor";
import { useStudyAutosave } from "@/hooks/useStudyAutosave";
import { useFocusTrap, isAnyFocusTrapActive } from "@/hooks/useFocusTrap";
import { useIsMobileViewport } from "@/hooks/useIsMobileViewport";
import { useWorkspaceAction } from "@/hooks/useWorkspaceAction";
import { StudioHeader } from "./StudioHeader";
import { MODE_BY_KEY } from "./studio-stages";
import { StudySpine } from "./LeftSidebar/StudySpine";
import { WidgetPalette } from "./LeftSidebar/WidgetPalette";
import { FormCatalogModal } from "./FormCatalogModal";
import { useSavedFormTemplates } from "./useSavedFormTemplates";
import { FormCanvas } from "./CenterCanvas/FormCanvas";
import { InspectorPanel } from "./RightInspector/InspectorPanel";
import dynamic from "next/dynamic";

import { ActiveFormGrid } from "./Modes/ActiveFormGrid";

const AcrfOverlayViewer = dynamic(
  () =>
    import("./Modes/AcrfOverlayViewer").then((mod) => mod.AcrfOverlayViewer),
  { ssr: false }
);

const ExportImportModal = dynamic(
  () =>
    import("./Modes/ExportImportModal").then((mod) => mod.ExportImportModal),
  { ssr: false }
);

const ExportDocumentModal = dynamic(
  () =>
    import("./Modes/ExportDocumentModal").then((mod) => ({
      default: mod.ExportDocumentModal,
    })),
  { ssr: false }
);

const ReviewPackageModal = dynamic(
  () => import("./ReviewPackageModal").then((mod) => mod.ReviewPackageModal),
  { ssr: false }
);

const BrandingConfigModal = dynamic(
  () =>
    import("./Branding/BrandingConfigModal").then(
      (mod) => mod.BrandingConfigModal
    ),
  { ssr: false }
);

const DiagnosticsDrawer = dynamic(
  () => import("./DiagnosticsDrawer").then((mod) => mod.DiagnosticsDrawer),
  { ssr: false }
);

const SpotlightTourOverlay = dynamic(
  () =>
    import("./Wizard/SpotlightTourOverlay").then(
      (mod) => mod.SpotlightTourOverlay
    ),
  { ssr: false }
);

const StudioTerminal = dynamic(
  () => import("./Terminal/StudioTerminal").then((mod) => mod.StudioTerminal),
  { ssr: false }
);
import { FormTestDock } from "./Modes/FormTestDock";
import { ScenarioImpactPanel } from "./Modes/ScenarioImpactPanel";
import { SlashPaletteModal } from "./SlashPaletteModal";
import { StudyOmnibar } from "./StudyOmnibar";
const BaselineManagerModal = dynamic(
  () =>
    import("./BaselineManagerModal").then((mod) => mod.BaselineManagerModal),
  { ssr: false }
);
const BaselineCompareModal = dynamic(
  () =>
    import("./BaselineCompareModal").then((mod) => mod.BaselineCompareModal),
  { ssr: false }
);
import type { BaselineCompareNavigationTarget } from "./BaselineCompareModal";
import { LibraryUpgradeModal } from "./LibraryUpgradeModal";
import {
  VisitMatrixEditorSkeleton,
  RuleGraphStudioSkeleton,
  LiveEdcSimulatorSkeleton,
  WorkflowWizardModalSkeleton,
  CRFStudioSkeleton,
} from "./Skeletons";

const VisitMatrixEditor = dynamic(
  () =>
    import("./Modes/VisitMatrixEditor").then((mod) => mod.VisitMatrixEditor),
  {
    ssr: false,
    loading: () => <VisitMatrixEditorSkeleton />,
  }
);

const RuleGraphStudio = dynamic(
  () => import("./Modes/RuleGraphStudio").then((mod) => mod.RuleGraphStudio),
  {
    ssr: false,
    loading: () => <RuleGraphStudioSkeleton />,
  }
);

const LiveEdcSimulator = dynamic(
  () => import("./Modes/LiveEdcSimulator").then((mod) => mod.LiveEdcSimulator),
  {
    ssr: false,
    loading: () => <LiveEdcSimulatorSkeleton />,
  }
);

const WorkflowWizardModal = dynamic(
  () =>
    import("./Wizard/WorkflowWizardModal").then(
      (mod) => mod.WorkflowWizardModal
    ),
  {
    ssr: false,
    loading: () => <WorkflowWizardModalSkeleton />,
  }
);
import { useHotkeys, isEditableElement } from "@/hooks/useHotkeys";
import { useAudio } from "@/components/providers/AudioProvider";
import { useTouchDragAndDrop } from "@/hooks/useTouchDragAndDrop";
import {
  IconFileSpreadsheet,
  IconLayoutGrid,
  IconAdjustments,
  IconSparkles,
  IconX,
} from "@tabler/icons-react";

// Every Ctrl/Meta/Alt combination, so a binding fires regardless of held
// modifiers exactly as the raw listener did. Shift is matched leniently.
const ANY_MODIFIER_PREFIXES: readonly string[] = [
  "",
  "Ctrl+",
  "Meta+",
  "Alt+",
  "Ctrl+Meta+",
  "Ctrl+Alt+",
  "Meta+Alt+",
  "Ctrl+Meta+Alt+",
];

// Ctrl or Meta (either, or both), with or without Alt.
const CTRL_OR_META_PREFIXES: readonly string[] = [
  "Ctrl+",
  "Meta+",
  "Ctrl+Meta+",
  "Ctrl+Alt+",
  "Meta+Alt+",
  "Ctrl+Meta+Alt+",
];

const ESCAPE_HOTKEYS: readonly string[] = ANY_MODIFIER_PREFIXES.map(
  (prefix) => `${prefix}Escape`
);

const STUDIO_HOTKEYS: readonly string[] = [
  "/",
  ...["z", "b", "i", "j", "\\"].flatMap((key) =>
    CTRL_OR_META_PREFIXES.map((prefix) => `${prefix}${key}`)
  ),
  ...["`", "F1"].flatMap((key) =>
    ANY_MODIFIER_PREFIXES.map((prefix) => `${prefix}${key}`)
  ),
  ...Object.keys(MODE_BY_KEY),
];

interface CRFStudioContainerProps {
  readonly repository?: StudyRepositoryClient;
}

const REPO_RECONCILE_DEBOUNCE_MS = 250;

export const CRFStudioContainer: React.FC<CRFStudioContainerProps> = ({
  repository: customRepository,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const modeTablistIdPrefix = useId();
  const { snapshot: repoSnapshot, repository } =
    useStudyRepository(customRepository);

  // Polyfill touch drag-and-drop support across CRF Studio
  useTouchDragAndDrop();

  const [recoveredDraftSavedAt] = useState(loadRecoveredDraftSavedAt);

  // Study State & History
  const studyHistory = useStudyHistory(loadInitialStudy);
  const {
    study,
    canUndo,
    canRedo,
    undo,
    redo,
    commit,
    closeTransaction,
    reset: resetStudy,
  } = studyHistory;

  const legacyDraftFallbackEnabled =
    typeof indexedDB === "undefined" ||
    (repoSnapshot.isHydrated && repoSnapshot.persistence === "memory");
  const {
    status: draftSaveStatus,
    errorMessage: draftSaveError,
    downloadDraft,
  } = useStudyAutosave(study, { enabled: legacyDraftFallbackEnabled });

  const navigation = useStudioNavigation(study);
  const {
    activeMode,
    setActiveMode,
    activeFormId,
    setActiveFormId,
    activeVisitId,
    setActiveVisitId,
    selectedFieldId,
    setSelectedFieldId,
    leftTab,
    setLeftTab,
    theme,
    toggleTheme,
    compareBaselineId,
    setCompareBaselineId,
    isCompareModalOpen,
    setIsCompareModalOpen,
  } = navigation;
  const { playSuccess } = useAudio();
  const toast = useToast();

  const [repoBinding, setRepoBinding] = useState<{
    readonly studyId: string;
    readonly baseRevisionId: string;
  } | null>(null);
  const [conflictPrompt, setConflictPrompt] =
    useState<StudyConflictPromptState | null>(null);
  const repoBindingRef = useRef<{
    studyId: string;
    baseRevisionId: string;
  } | null>(null);
  const lastSyncedStudyRef = useRef<StudyProtocol>(study);
  const latestStudyRef = useRef<StudyProtocol>(study);
  const repoHydratedOnceRef = useRef(false);
  const isMountedRef = useRef(true);
  const reconcileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    latestStudyRef.current = study;
  }, [study]);

  const openRepositoryRecord = useCallback(
    (record: StudyRepositoryRecord) => {
      if (reconcileTimerRef.current !== null) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
      try {
        const imported = importStudyFromUsdm(record.workspace.usdm, {
          selection: record.workspace.selection,
        });
        lastSyncedStudyRef.current = imported;
        latestStudyRef.current = imported;
        const binding = {
          studyId: record.studyId,
          baseRevisionId: record.workspace.revision.id,
        };
        repoBindingRef.current = binding;
        setRepoBinding(binding);
        setConflictPrompt(null);
        resetStudy(imported);
        setActiveFormId(imported.forms[0]?.id ?? "");
        setActiveVisitId(imported.visits[0]?.id ?? "");
        setSelectedFieldId(null);
      } catch (caught) {
        toast.error(
          caught instanceof Error
            ? `Could not open USDM study in CRF Studio: ${caught.message}`
            : "Could not open USDM study in CRF Studio."
        );
      }
    },
    [resetStudy, setActiveFormId, setActiveVisitId, setSelectedFieldId, toast]
  );

  const flushStudyToRepository = useCallback(
    async (options: { readonly force?: boolean } = {}) => {
      if (reconcileTimerRef.current !== null) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
      const currentStudy = latestStudyRef.current;
      const currentBinding = repoBindingRef.current;
      const exported = exportStudyToUsdmObject(currentStudy);

      if (
        !options.force &&
        currentStudy === lastSyncedStudyRef.current &&
        currentBinding !== null
      ) {
        return {
          ok: true as const,
          usdm: exported,
          persistedToIndexedDb:
            repository.getSnapshot().persistence === "indexeddb",
        };
      }

      const targetStudyId =
        currentBinding?.studyId ??
        (currentStudy.protocolNumber || currentStudy.id || "crf-study");
      const expectedRevisionId = currentBinding?.baseRevisionId ?? "R1";

      const outcome = await repository.reconcileAndSaveUsdm(
        targetStudyId,
        exported,
        {
          expectedRevisionId,
          note: "Updated forms and schedule in CRF Studio",
          force: options.force,
          skipIfUnchanged: true,
          requireExisting: currentBinding !== null,
        }
      );

      if (outcome.status === "conflict") {
        if (isMountedRef.current) {
          let localWorkspace: StudyWorkspace | undefined;
          if (outcome.latestRecord) {
            try {
              localWorkspace = reconcileUsdmStudyRevision(
                outcome.latestRecord.workspace,
                exported,
                {
                  expectedRevisionId:
                    outcome.latestRecord.workspace.revision.id,
                  note: "Unsaved local CRF Studio snapshot",
                }
              );
            } catch {
              localWorkspace = undefined;
            }
          }
          setConflictPrompt({
            studyId: targetStudyId,
            expectedRevisionId: outcome.expectedRevisionId,
            currentRevisionId: outcome.currentRevisionId,
            latestRecord: outcome.latestRecord,
            localWorkspace,
          });
        }
        return { ok: false as const };
      }

      lastSyncedStudyRef.current = currentStudy;
      const nextBinding = {
        studyId: outcome.record.studyId,
        baseRevisionId: outcome.record.workspace.revision.id,
      };
      repoBindingRef.current = nextBinding;
      if (isMountedRef.current) {
        setRepoBinding(nextBinding);
        setConflictPrompt(null);
      }
      return {
        ok: true as const,
        usdm: outcome.record.workspace.usdm,
        persistedToIndexedDb:
          repository.getSnapshot().persistence === "indexeddb",
      };
    },
    [repository]
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (reconcileTimerRef.current !== null) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
      if (latestStudyRef.current !== lastSyncedStudyRef.current) {
        void flushStudyToRepository();
      }
    };
  }, [flushStudyToRepository]);

  useEffect(() => {
    let live = true;
    void repository
      .initialize()
      .then(() => repository.whenIdle())
      .then(() => {
        if (!live) return;
        const ready = repository.getSnapshot();
        const activeRecord = ready.activeRecord;
        if (!repoHydratedOnceRef.current) {
          repoHydratedOnceRef.current = true;
          if (
            activeRecord &&
            ready.persistence === "indexeddb" &&
            recoveredDraftSavedAt === null &&
            latestStudyRef.current === lastSyncedStudyRef.current
          ) {
            openRepositoryRecord(activeRecord);
          }
          return;
        }
        if (
          activeRecord &&
          ready.lastRemoteEvent &&
          (ready.lastRemoteEvent.type === "active-study-changed" ||
            ready.lastRemoteEvent.type === "study-imported" ||
            ready.lastRemoteEvent.type === "study-deleted") &&
          repoBindingRef.current?.studyId !== activeRecord.studyId &&
          latestStudyRef.current === lastSyncedStudyRef.current
        ) {
          openRepositoryRecord(activeRecord);
        }
      });
    return () => {
      live = false;
    };
  }, [
    openRepositoryRecord,
    recoveredDraftSavedAt,
    repository,
    repoSnapshot.activeStudyId,
    repoSnapshot.isHydrated,
    repoSnapshot.remoteEventSeq,
  ]);

  useEffect(() => {
    if (study === lastSyncedStudyRef.current) return;
    if (conflictPrompt !== null) return;
    if (reconcileTimerRef.current !== null) {
      clearTimeout(reconcileTimerRef.current);
    }
    reconcileTimerRef.current = setTimeout(() => {
      reconcileTimerRef.current = null;
      void flushStudyToRepository();
    }, REPO_RECONCILE_DEBOUNCE_MS);
    return () => {
      if (reconcileTimerRef.current !== null) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
    };
  }, [conflictPrompt, flushStudyToRepository, study]);

  const [viewport, setViewport] = useState<DeviceViewport>("desktop");

  // Sidebar Visibility / Collapse States for Desktop & Laptop
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [isRightInspectorOpen, setIsRightInspectorOpen] = useState(true);

  // Mobile Stack Navigation View: "forms" | "canvas" | "inspector"
  const [mobileActiveView, setMobileActiveView] = useState<
    "forms" | "canvas" | "inspector"
  >("canvas");
  const [isMobileWidgetDrawerOpen, setIsMobileWidgetDrawerOpen] =
    useState(false);
  // Section an in-flight "Add Field" palette open should insert into; null
  // means "no explicit target", so addField falls back to the selected
  // field's section or the form's first section.
  const [addFieldTargetSectionId, setAddFieldTargetSectionId] = useState<
    string | null
  >(null);
  // Escape dismissal is already handled by the global keyboard-shortcuts
  // effect below; this trap only owns initial focus, Tab containment, and
  // returning focus to the trigger button on close.
  const mobileWidgetSheetRef = useFocusTrap<HTMLDivElement>(
    isMobileWidgetDrawerOpen
  );

  const showCanvas = useCallback(() => setMobileActiveView("canvas"), []);
  const closeWidgetDrawer = useCallback(
    () => setIsMobileWidgetDrawerOpen(false),
    []
  );
  const handleStudyReplaced = useCallback(
    (nextStudy: StudyProtocol) => {
      if (reconcileTimerRef.current !== null) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
      lastSyncedStudyRef.current = nextStudy;
      latestStudyRef.current = nextStudy;
      repoBindingRef.current = null;
      setRepoBinding(null);
      setConflictPrompt(null);
      const preferredId =
        nextStudy.protocolNumber || nextStudy.id || "crf-study";
      const exported = exportStudyToUsdmObject(nextStudy);
      void repository
        .activateOrImportUsdm(preferredId, exported, {
          note: `Selected ${preferredId} in CRF Studio`,
          kind: "authored",
        })
        .then((record) => {
          const nextBinding = {
            studyId: record.studyId,
            baseRevisionId: record.workspace.revision.id,
          };
          repoBindingRef.current = nextBinding;
          if (isMountedRef.current) {
            setRepoBinding(nextBinding);
          }
        });
    },
    [repository]
  );

  const editor = useStudyEditor({
    history: studyHistory,
    navigation,
    showCanvas,
    closeWidgetDrawer,
    playSuccess,
    toast,
    onStudyReplaced: handleStudyReplaced,
  });
  const {
    activeForm,
    reviewAuthor,
    pendingStudyReplacement,
    impactPendingDeletion,
  } = editor;

  const replaceStudyModalRef = useFocusTrap<HTMLDivElement>(
    !!pendingStudyReplacement,
    {
      onEscape: editor.cancelStudyReplacement,
    }
  );
  const impactDeletionModalRef = useFocusTrap<HTMLDivElement>(
    impactPendingDeletion !== null,
    {
      onEscape: editor.cancelImpactDeletion,
    }
  );

  // Modals & Panels State
  const isMobileViewport = useIsMobileViewport();
  const [isFormCatalogOpen, setIsFormCatalogOpen] = useState(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [isBrandingOpen, setIsBrandingOpen] = useState(false);
  const [isExportDocModalOpen, setIsExportDocModalOpen] = useState(false);
  const [isReviewPackageOpen, setIsReviewPackageOpen] = useState(false);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [isSpotlightTourOpen, setIsSpotlightTourOpen] = useState(false);
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [isTestDockOpen, setIsTestDockOpen] = useState(false);
  // Held here rather than inside the dock so edit -> test -> close -> reopen
  // returns the author to the record they were working on (#541).
  const [testDockValues, setTestDockValues] = useState<ConditionalFieldValues>(
    {}
  );
  const [isSlashPaletteOpen, setIsSlashPaletteOpen] = useState(false);
  const [isOmnibarOpen, setIsOmnibarOpen] = useState(false);
  const [isBaselinesModalOpen, setIsBaselinesModalOpen] = useState(false);
  const [isLibraryUpgradesOpen, setIsLibraryUpgradesOpen] = useState(false);
  const [slashTargetSectionId, setSlashTargetSectionId] = useState<
    string | undefined
  >();
  const [slashTargetIndex, setSlashTargetIndex] = useState<
    number | undefined
  >();

  useWorkspaceAction({
    id: "crf-studio:validate-cdash",
    title: "CRF Studio: Validate CDASH Rules",
    description:
      "Run automated CDASH rule verification and compliance diagnostics",
    subToolId: "crf-studio",
    subToolName: "CRF Studio",
    badge: "Validation",
    tags: ["cdash", "validation", "compliance", "crf"],
    shortcut: "Alt+V",
    handler: () => setIsDiagnosticsOpen(true),
  });

  useWorkspaceAction({
    id: "crf-studio:export-odm",
    title: "CRF Studio: Export ODM-XML Schema",
    description:
      "Export ODM-XML protocol definitions and case report form schemas",
    subToolId: "crf-studio",
    subToolName: "CRF Studio",
    badge: "Export",
    tags: ["odm", "export", "xml", "crf"],
    shortcut: "Alt+E",
    handler: () => setIsExportDocModalOpen(true),
  });

  useWorkspaceAction({
    id: "crf-studio:toggle-theme",
    title: "CRF Studio: Toggle Studio Theme",
    description: "Switch CRF Studio between dark and light themes",
    subToolId: "crf-studio",
    subToolName: "CRF Studio",
    badge: "Theme",
    tags: ["theme", "dark", "light"],
    shortcut: "Alt+T",
    handler: toggleTheme,
  });

  const { copy: copyShareLink } = useClipboard({
    successMessage:
      "View link copied. It opens this navigation state, not the authored study; recipients need their own copy of the study data.",
    onSuccess: () => {
      try {
        playSuccess();
      } catch {}
      // useClipboard already announced successMessage; show it without speaking it twice.
      toast.success(
        "View link copied. It opens this navigation state, not the authored study; recipients need their own copy of the study data.",
        { announce: false }
      );
    },
  });

  const handleCopyShareLink = useCallback(() => {
    if (typeof window !== "undefined") {
      copyShareLink(window.location.href);
    }
  }, [copyShareLink]);

  // Global Keyboard Shortcuts (Undo, Redo, Sidebar Toggles, Mode Switching, Hotkeys)
  // The tour points at the designer's panes, so show them before it starts.
  const startSpotlightTour = () => {
    setActiveMode("designer");
    setIsLeftSidebarOpen(true);
    setIsRightInspectorOpen(true);
    setIsSpotlightTourOpen(true);
  };

  // Escape closes mobile drawers, the slash palette and the test dock, and
  // clears the selection. It runs regardless of focus, inside inputs and the
  // studio's own keyboard boundary, so it can still dismiss a drawer while a
  // field inside it is focused.
  useHotkeys(
    ESCAPE_HOTKEYS,
    () => {
      setIsMobileWidgetDrawerOpen(false);
      setIsSlashPaletteOpen(false);
      setIsTestDockOpen(false);
      if (selectedFieldId) {
        setSelectedFieldId(null);
      }
    },
    { allowInInputs: true, allowInKeyboardBoundary: true }
  );

  // Checked when a key is pressed, not during render: the focus-trap registry
  // and the open-dialog query read live DOM state.
  const isAnyStudioModalOpen = () =>
    isAnyFocusTrapActive() ||
    isSlashPaletteOpen ||
    isBaselinesModalOpen ||
    isCompareModalOpen ||
    isWizardOpen ||
    isExportDocModalOpen ||
    isFormCatalogOpen ||
    isDiagnosticsOpen ||
    isBrandingOpen ||
    isReviewPackageOpen ||
    isSpotlightTourOpen ||
    isMobileWidgetDrawerOpen ||
    isOmnibarOpen ||
    isLibraryUpgradesOpen ||
    Boolean(pendingStudyReplacement) ||
    conflictPrompt !== null ||
    impactPendingDeletion !== null ||
    document.querySelector(
      "dialog[open], [role='dialog'], [aria-modal='true']"
    ) !== null;

  const handleStudioShortcut = useCallback(
    (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      switch (key) {
        // Slash Command Palette (/)
        case "/":
          e.preventDefault();
          setSlashTargetSectionId(undefined);
          setSlashTargetIndex(undefined);
          setIsSlashPaletteOpen(true);
          return;
        // Undo / Redo (⌘Z / Ctrl+Z, with Shift to redo)
        case "z":
          e.preventDefault();
          if (e.shiftKey) {
            redo();
          } else {
            undo();
          }
          return;
        // ⌘K / Ctrl+K stays with the site-wide search palette so the shortcut
        // means the same thing on every page (#1208); the form catalog has its
        // own "+ Add form" button in the studio header.
        // Toggle Left Sidebar (⌘B / Ctrl+B)
        case "b":
          e.preventDefault();
          setIsLeftSidebarOpen((prev) => !prev);
          return;
        // Toggle Right Inspector (⌘I / Ctrl+I)
        case "i":
          e.preventDefault();
          setIsRightInspectorOpen((prev) => !prev);
          return;
        case "j":
        case "`":
          e.preventDefault();
          setIsTerminalOpen((prev) => !prev);
          return;
        // Form Test Dock (⌘\ / Ctrl+\). Chosen because it is unclaimed by the
        // browser and by the studio's existing bindings.
        case "\\":
          e.preventDefault();
          setIsTestDockOpen((prev) => !prev);
          return;
        // "?" belongs to the page's Studio Guide (FieldManualButton), which
        // listens site-wide; F1 alone opens the protocol wizard (#1208).
        case "f1":
          e.preventDefault();
          setIsWizardOpen((prev) => !prev);
          return;
        default: {
          // Same order and numbers as the mode bar's shortcut badges.
          const mode = MODE_BY_KEY[key];
          if (mode) setActiveMode(mode);
        }
      }
    },
    [redo, undo, setActiveMode]
  );

  // Studio-level shortcuts must never fire while a text editor (or a
  // dialog/select) owns focus: Ctrl/Cmd+Z is native undo, Ctrl/Cmd+B and
  // Ctrl/Cmd+I are native bold/italic in rich-text fields, and none of the
  // others should hijack keystrokes meant for whatever the author is typing.
  // They also stay out of every [data-keyboard-boundary] region, the studio
  // root included, as the raw listener they replace did, so they fire only
  // while focus sits outside the studio.
  useHotkeys(STUDIO_HOTKEYS, handleStudioShortcut, {
    ignoreWhenModalOpen: true,
  });

  // When keystrokes originate on the form canvas itself, scoped canvas
  // shortcuts run without dropping boundary isolation:
  // - Keystrokes are limited to the studio root.
  // - Nested keyboard boundaries (such as FormTestDock) retain complete isolation.
  // - Keystrokes are suppressed behind open dialogs and inside editable elements.
  // - Plain digit keys (mode switching) remain off unless the canvas itself has focus
  //   (preventing buttons with focus from switching modes).
  useHotkeys(
    STUDIO_HOTKEYS,
    (e) => {
      // Suppress behind open dialogs/modals
      if (isAnyStudioModalOpen()) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const root = containerRef.current;
      // Must originate inside the studio root
      if (
        !root ||
        !target ||
        !(target instanceof Node) ||
        !root.contains(target)
      ) {
        return;
      }

      // Skip nested boundaries (e.g. FormTestDock)
      const boundary = target.closest?.("[data-keyboard-boundary]");
      if (boundary && boundary !== root) {
        return;
      }

      // Suppress inside editable form inputs
      if (isEditableElement(target)) {
        return;
      }

      // Must originate on the canvas area
      const isCanvasTarget = Boolean(
        target.closest?.('[data-studio-canvas="true"], .crf-canvas-area')
      );
      if (!isCanvasTarget) {
        return;
      }

      // Keep plain digit keys off unless the canvas itself has focus
      const key = e.key.toLowerCase();
      if (MODE_BY_KEY[key]) {
        const isCanvasItself =
          target.getAttribute?.("data-studio-canvas") === "true" ||
          target.classList?.contains("crf-canvas-area") ||
          target.getAttribute?.("data-tour") === "canvas";
        const isButtonOrInteractive =
          target.tagName === "BUTTON" ||
          target.tagName === "A" ||
          Boolean(
            target.closest?.(
              "button, a, [role='button'], [role='tab'], [role='menuitem'], [role='checkbox'], [role='switch']"
            )
          );

        if (!isCanvasItself || isButtonOrInteractive) {
          return;
        }
      }

      handleStudioShortcut(e);
    },
    { allowInKeyboardBoundary: true, ignoreWhenModalOpen: true }
  );

  const allFields = activeForm
    ? activeForm.sections.flatMap((s) => s.fields)
    : [];
  const selectedField = allFields.find((f) => f.id === selectedFieldId) || null;

  // Select Field on Mobile automatically slides in Inspector or updates tab
  const handleSelectField = (fieldId: string | null) => {
    closeTransaction();
    setSelectedFieldId(fieldId);
    if (
      fieldId &&
      (isMobileViewport ||
        (typeof window !== "undefined" && window.innerWidth < 768))
    ) {
      setMobileActiveView("inspector");
    }
  };

  const handleOpenSlashPalette = useCallback(
    (targetSectionId?: string, targetIndex?: number) => {
      const target = activeForm
        ? resolveInsertionTarget(activeForm, selectedFieldId, {
            sectionId: targetSectionId,
            index: targetIndex,
          })
        : { sectionId: targetSectionId, index: targetIndex };
      setSlashTargetSectionId(target.sectionId);
      setSlashTargetIndex(target.index);
      setIsSlashPaletteOpen(true);
    },
    [activeForm, selectedFieldId]
  );

  const handleSelectSlashCommand = (item: SlashCommandItem) => {
    editor.insertSlashCommand(item, {
      sectionId: slashTargetSectionId,
      index: slashTargetIndex,
    });
  };

  // One form catalog (#2927 item 11): forms go to a visit as a new form,
  // blocks go into the open form where the slash palette would put them.
  const savedTemplates = useSavedFormTemplates();
  const catalogEntries = useMemo(
    () => buildFormCatalog(savedTemplates),
    [savedTemplates]
  );

  // Keep StudySpine callback props referentially stable across keystrokes so
  // React.memo on StudySpine prevents sidebar re-renders during field typing.
  const spineHandlersRef = useRef({
    study,
    savedTemplates,
    addFieldTargetSectionId,
    editor,
  });
  useLayoutEffect(() => {
    spineHandlersRef.current = {
      study,
      savedTemplates,
      addFieldTargetSectionId,
      editor,
    };
  }, [study, savedTemplates, addFieldTargetSectionId, editor]);

  const handleAddCatalogEntry = useCallback(
    (entryId: string, targetVisitId?: string) => {
      const {
        study: currentStudy,
        savedTemplates: currentTemplates,
        editor: currentEditor,
      } = spineHandlersRef.current;
      const command = catalogBlockCommand(entryId);
      if (command) {
        currentEditor.insertSlashCommand(command);
        return;
      }
      const added = instantiateCatalogForm(
        entryId,
        currentStudy,
        currentTemplates
      );
      if (added) {
        currentEditor.injectCdashForm(
          added.form,
          targetVisitId,
          added.codelists
        );
      }
    },
    []
  );

  const handleSpineSelectVisit = useCallback(
    (id: string) => {
      setActiveVisitId(id);
    },
    [setActiveVisitId]
  );

  const handleSpineSelectFormDesktop = useCallback(
    (id: string) => {
      setActiveFormId(id);
      setSelectedFieldId(null);
    },
    [setActiveFormId, setSelectedFieldId]
  );

  const handleSpineSelectFormMobile = useCallback(
    (id: string) => {
      setActiveFormId(id);
      setSelectedFieldId(null);
      setMobileActiveView("canvas");
    },
    [setActiveFormId, setSelectedFieldId]
  );

  const handleSpineOpenFormCatalog = useCallback(() => {
    setIsFormCatalogOpen(true);
  }, []);

  const handleSpineAddVisit = useCallback(() => {
    spineHandlersRef.current.editor.addVisit();
  }, []);

  const handleSpineDeleteVisit = useCallback((visitId: string) => {
    spineHandlersRef.current.editor.deleteVisit(visitId);
  }, []);

  const handleSpineAddForm = useCallback(() => {
    spineHandlersRef.current.editor.addForm();
  }, []);

  const handleSpineDuplicateForm = useCallback((formId: string) => {
    spineHandlersRef.current.editor.duplicateForm(formId);
  }, []);

  const handleSpineDeleteForm = useCallback((formId: string) => {
    spineHandlersRef.current.editor.deleteForm(formId);
  }, []);

  const handleSpineAddFieldDesktop = useCallback((field: CRFField) => {
    const { editor: currentEditor, addFieldTargetSectionId: targetSection } =
      spineHandlersRef.current;
    currentEditor.addField(field, {
      sectionId: targetSection ?? undefined,
    });
    setAddFieldTargetSectionId(null);
  }, []);

  const handleSpineAddFieldMobile = useCallback((field: CRFField) => {
    const { editor: currentEditor, addFieldTargetSectionId: targetSection } =
      spineHandlersRef.current;
    currentEditor.addField(field, {
      sectionId: targetSection ?? undefined,
    });
    setAddFieldTargetSectionId(null);
    setMobileActiveView("canvas");
  }, []);

  const handleSpineAssignFormToVisit = useCallback(
    (visitId: string, formId: string) => {
      spineHandlersRef.current.editor.assignFormToVisit(visitId, formId);
    },
    []
  );

  const handleSpineUnassignFormFromVisit = useCallback(
    (visitId: string, formId: string) => {
      spineHandlersRef.current.editor.unassignFormFromVisit(visitId, formId);
    },
    []
  );

  const handleSpineCommitFormVariant = useCallback(
    (nextStudy: StudyProtocol, variantFormId: string) => {
      spineHandlersRef.current.editor.commitFormVariant(
        nextStudy,
        variantFormId
      );
    },
    []
  );
  const activeVisitName =
    study.visits.find((visit) => visit.id === activeVisitId)?.name ??
    "the study";

  // Study Omnibar (#544). Insertions clear any stale slash target so they
  // resolve exactly as the slash palette does (after the selected field, else
  // the form's first section) and run through handleSelectSlashCommand.
  const handleOpenOmnibar = () => {
    setSlashTargetSectionId(undefined);
    setSlashTargetIndex(undefined);
    setIsSlashPaletteOpen(false);
    setIsOmnibarOpen(true);
  };

  const handleRunOmnibarAction = (action: OmnibarAction) => {
    const showDesigner = () => {
      if (activeMode !== "designer") setActiveMode("designer");
    };
    switch (action.kind) {
      case "open_form":
        showDesigner();
        setActiveFormId(action.formId);
        setSelectedFieldId(null);
        setMobileActiveView("canvas");
        return;
      case "open_field":
        showDesigner();
        if (action.formId !== activeForm?.id) setActiveFormId(action.formId);
        handleSelectField(action.fieldId);
        return;
      case "open_visit":
        showDesigner();
        setIsLeftSidebarOpen(true);
        setLeftTab("spine");
        setActiveVisitId(action.visitId);
        setMobileActiveView("forms");
        return;
      case "insert":
        showDesigner();
        handleSelectSlashCommand(action.command);
        return;
      case "switch_mode":
        setActiveMode(action.mode);
        return;
      case "open_export_document":
        setIsExportDocModalOpen(true);
        return;
      case "open_review_package":
        setIsReviewPackageOpen(true);
        return;
    }
  };

  const handleCloseCompareModal = () => {
    setIsCompareModalOpen(false);
    setCompareBaselineId(null);
  };

  const handleNavigateFromCompare = (
    target: BaselineCompareNavigationTarget
  ) => {
    setActiveMode(target.mode);
    if (target.formId) setActiveFormId(target.formId);
    if (target.visitId) setActiveVisitId(target.visitId);
    setSelectedFieldId(target.fieldId || null);
  };

  const reviewThreadProps = useMemo(
    () => ({
      reviewThreads: study.reviewThreads || [],
      reviewAuthor,
      onReviewAuthorChange: editor.setReviewAuthor,
      onAddReviewComment: editor.addReviewComment,
      onSetReviewThreadStatus: editor.setReviewThreadStatus,
      onCommitReviewTargetChange: editor.commitReviewTargetChange,
    }),
    [
      editor.addReviewComment,
      editor.commitReviewTargetChange,
      editor.setReviewThreadStatus,
      editor.setReviewAuthor,
      reviewAuthor,
      study.reviewThreads,
    ]
  );

  if (!study || !study.forms) {
    return <CRFStudioSkeleton />;
  }

  const activeBranding = getStudyBranding(study);

  return (
    <div
      ref={containerRef}
      data-studio-theme={theme}
      data-keyboard-boundary="true"
      style={
        {
          "--brand-primary": activeBranding.primaryColor || "#0284c7",
          "--brand-accent": activeBranding.accentColor || "#0ea5e9",
        } as React.CSSProperties
      }
      className={`flex flex-col min-h-dvh md:min-h-0 md:h-[var(--layout-studio-budget,calc(100dvh-var(--header-height,80px)))] md:max-h-[var(--layout-studio-budget,calc(100dvh-var(--header-height,80px)))] studio-surface-root studio-fg-primary overflow-visible md:overflow-hidden relative`}
    >
      {/* Studio Header Bar */}
      <StudioHeader
        study={study}
        activeMode={activeMode}
        canUndo={canUndo}
        canRedo={canRedo}
        theme={theme}
        onToggleTheme={toggleTheme}
        isLeftSidebarOpen={isLeftSidebarOpen}
        isRightInspectorOpen={isRightInspectorOpen}
        isTerminalOpen={isTerminalOpen}
        isTestDockOpen={isTestDockOpen}
        onToggleLeftSidebar={() => setIsLeftSidebarOpen((prev) => !prev)}
        onToggleRightInspector={() => setIsRightInspectorOpen((prev) => !prev)}
        onToggleTerminal={() => setIsTerminalOpen((prev) => !prev)}
        onToggleTestDock={() => setIsTestDockOpen((prev) => !prev)}
        onUndo={undo}
        onRedo={redo}
        onChangeMode={setActiveMode}
        modeTablistIdPrefix={modeTablistIdPrefix}
        onSelectPreset={editor.selectPreset}
        onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
        onOpenFormCatalog={() => setIsFormCatalogOpen(true)}
        onOpenBranding={() => setIsBrandingOpen(true)}
        onOpenExportDocument={() => setIsExportDocModalOpen(true)}
        onOpenBaselines={() => setIsBaselinesModalOpen(true)}
        onOpenCompareBaseline={() => setIsCompareModalOpen(true)}
        onOpenLibraryUpgrades={() => setIsLibraryUpgradesOpen(true)}
        onOpenWizard={() => setIsWizardOpen(true)}
        onOpenOmnibar={handleOpenOmnibar}
        onStartSpotlightTour={startSpotlightTour}
        onCopyShareLink={handleCopyShareLink}
        onCommitToRepository={() => flushStudyToRepository()}
      />

      <div className="border-b studio-border-default studio-surface-rail px-3 py-1.5 sm:px-4">
        <StudyRepositoryBar
          repository={repository}
          currentStudyId={repoBinding?.studyId ?? study.id}
          currentRevisionId={repoBinding?.baseRevisionId ?? "R1"}
          onSelectStudy={openRepositoryRecord}
          onReloadLatest={openRepositoryRecord}
          compact
        />
      </div>

      {/* Local Draft Save Status */}
      <div
        data-testid="draft-save-status"
        role="status"
        aria-live="polite"
        className={`absolute bottom-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 text-[10px] font-mono px-2.5 py-1 rounded-lg border backdrop-blur-md whitespace-nowrap ${
          draftSaveStatus === "error"
            ? "studio-accent-red-strong"
            : "studio-surface-card studio-border-default studio-fg-muted pointer-events-none"
        }`}
      >
        {recoveredDraftSavedAt && draftSaveStatus !== "error" && (
          <span>Recovered local draft · </span>
        )}
        {draftSaveStatus === "saving" && <span>Saving…</span>}
        {draftSaveStatus === "saved" && <span>Saved locally</span>}
        {draftSaveStatus === "error" && (
          <>
            <span>
              Local save failed{draftSaveError ? `: ${draftSaveError}` : ""}
            </span>
            <button
              type="button"
              onClick={downloadDraft}
              className="underline studio-hover-fg-red cursor-pointer"
            >
              Download draft
            </button>
          </>
        )}
      </div>

      {/* Main Workspace Body based on Mode */}
      <div
        {...buildRovingTabpanelProps(modeTablistIdPrefix, activeMode)}
        className="flex-1 flex min-h-0 overflow-visible md:overflow-hidden relative"
      >
        {activeMode === "designer" && !activeForm && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="max-w-md space-y-2 rounded-xl border studio-border-default studio-surface-subtle p-6">
              <p className="font-mono text-xs uppercase tracking-[0.14em] studio-fg-cyan">
                Empty CRF Form Set
              </p>
              <h3 className="text-base font-semibold studio-fg-primary">
                {study.title || study.protocolNumber} has no forms yet
              </h3>
              <p className="text-xs leading-relaxed studio-fg-secondary">
                Add a CDASH domain form from the catalog or start a blank form
                to author case report fields for this USDM study.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormCatalogOpen(true)}
                  className="min-h-11 rounded-lg studio-btn-cyan px-3.5 py-2 font-mono text-xs font-bold transition-colors"
                >
                  Add Form from Catalog
                </button>
                <button
                  type="button"
                  onClick={() => editor.addForm()}
                  className="min-h-11 rounded-lg border studio-border-strong studio-surface-subtle px-3.5 py-2 font-mono text-xs studio-fg-primary transition-colors studio-hover-border"
                >
                  New Blank Form
                </button>
              </div>
            </div>
          </div>
        )}

        {activeMode === "designer" && activeForm && (
          <>
            {/* Desktop / Tablet Left Sidebar: Study Spine, Forms & Global Library */}
            {!isMobileViewport && isLeftSidebarOpen && (
              <aside
                aria-label="Study navigator"
                data-tour="navigator"
                className="hidden md:flex w-60 lg:w-64 2xl:w-72 studio-surface-subtle border-r studio-border-default flex-col shrink-0 transition-all"
              >
                <StudySpine
                  study={study}
                  activeVisitId={activeVisitId}
                  activeFormId={activeForm.id}
                  activeTab={leftTab}
                  onChangeTab={setLeftTab}
                  onSelectVisit={handleSpineSelectVisit}
                  onSelectForm={handleSpineSelectFormDesktop}
                  onAddVisit={handleSpineAddVisit}
                  onDeleteVisit={handleSpineDeleteVisit}
                  onAddForm={handleSpineAddForm}
                  onDuplicateForm={handleSpineDuplicateForm}
                  onDeleteForm={handleSpineDeleteForm}
                  onOpenFormCatalog={handleSpineOpenFormCatalog}
                  onAddField={handleSpineAddFieldDesktop}
                  onAssignFormToVisit={handleSpineAssignFormToVisit}
                  onUnassignFormFromVisit={handleSpineUnassignFormFromVisit}
                  catalogEntries={catalogEntries}
                  onAddCatalogEntry={handleAddCatalogEntry}
                  onCommitFormVariant={handleSpineCommitFormVariant}
                />
              </aside>
            )}

            {/* Mobile Stack Views (Visible only on < md screens) */}
            {isMobileViewport && (
              <div className="md:hidden flex-1 flex flex-col min-w-0">
                {mobileActiveView === "forms" && (
                  <div className="flex-1 overflow-y-auto studio-surface-subtle">
                    <StudySpine
                      study={study}
                      activeVisitId={activeVisitId}
                      activeFormId={activeForm.id}
                      activeTab={leftTab}
                      onChangeTab={setLeftTab}
                      onSelectVisit={handleSpineSelectVisit}
                      onSelectForm={handleSpineSelectFormMobile}
                      onAddVisit={handleSpineAddVisit}
                      onDeleteVisit={handleSpineDeleteVisit}
                      onAddForm={handleSpineAddForm}
                      onDuplicateForm={handleSpineDuplicateForm}
                      onDeleteForm={handleSpineDeleteForm}
                      onOpenFormCatalog={handleSpineOpenFormCatalog}
                      onAddField={handleSpineAddFieldMobile}
                      onAssignFormToVisit={handleSpineAssignFormToVisit}
                      onUnassignFormFromVisit={handleSpineUnassignFormFromVisit}
                      catalogEntries={catalogEntries}
                      onAddCatalogEntry={handleAddCatalogEntry}
                      onCommitFormVariant={handleSpineCommitFormVariant}
                    />
                  </div>
                )}

                {mobileActiveView === "canvas" && (
                  <div
                    data-studio-canvas="true"
                    className="flex-1 flex flex-col min-w-0"
                  >
                    <FormCanvas
                      form={activeForm}
                      selectedFieldId={selectedFieldId}
                      viewport={viewport}
                      codelists={study.codelists}
                      onChangeViewport={setViewport}
                      onSelectField={handleSelectField}
                      onUpdateFormMeta={editor.updateFormMeta}
                      onAddSection={editor.addSection}
                      onDeleteSection={editor.deleteSection}
                      onUpdateSectionTitle={editor.updateSectionTitle}
                      onDuplicateField={editor.duplicateField}
                      onDeleteField={editor.deleteField}
                      onUpdateField={editor.updateField}
                      onCommitReviewTargetChange={
                        editor.commitReviewTargetChange
                      }
                      onOpenPalette={(sectionId) => {
                        setAddFieldTargetSectionId(sectionId ?? null);
                        setIsMobileWidgetDrawerOpen(true);
                      }}
                      onSaveAsTemplate={editor.saveFormAsTemplate}
                      onDuplicateForm={editor.duplicateForm}
                      onOpenSlashPalette={handleOpenSlashPalette}
                    />
                  </div>
                )}

                {mobileActiveView === "inspector" && (
                  <div className="flex-1 overflow-y-auto studio-surface-subtle">
                    <InspectorPanel
                      form={activeForm}
                      selectedField={selectedField}
                      codelists={study.codelists}
                      {...reviewThreadProps}
                      onClose={() => {
                        setSelectedFieldId(null);
                        setMobileActiveView("canvas");
                      }}
                      onUpdateField={editor.updateField}
                      onUpdateFormMeta={editor.updateFormMeta}
                      onUpdateRules={editor.updateRules}
                      onSaveCodelist={editor.saveCodelist}
                      onDuplicateField={editor.duplicateFieldById}
                      onDuplicateForm={(fId) => editor.duplicateForm(fId)}
                      onRenameEverywhere={
                        selectedField
                          ? (newVar) =>
                              editor.renameFieldEverywhere(
                                selectedField.id,
                                newVar
                              )
                          : undefined
                      }
                      onFlushHistoryTransaction={closeTransaction}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Center Canvas for Desktop/Tablet (Visible on md+ screens) */}
            {!isMobileViewport && (
              <div
                data-tour="canvas"
                data-studio-canvas="true"
                className="hidden md:flex flex-1 flex-col overflow-hidden"
              >
                <FormCanvas
                  form={activeForm}
                  selectedFieldId={selectedFieldId}
                  viewport={viewport}
                  codelists={study.codelists}
                  onChangeViewport={setViewport}
                  onSelectField={handleSelectField}
                  onUpdateFormMeta={editor.updateFormMeta}
                  onAddSection={editor.addSection}
                  onDeleteSection={editor.deleteSection}
                  onUpdateSectionTitle={editor.updateSectionTitle}
                  onDuplicateField={editor.duplicateField}
                  onDeleteField={editor.deleteField}
                  onUpdateField={editor.updateField}
                  onCommitReviewTargetChange={editor.commitReviewTargetChange}
                  onOpenPalette={(sectionId) => {
                    setAddFieldTargetSectionId(sectionId ?? null);
                    setIsLeftSidebarOpen(true);
                    setLeftTab("palette");
                  }}
                  onSaveAsTemplate={editor.saveFormAsTemplate}
                  onDuplicateForm={editor.duplicateForm}
                  onOpenSlashPalette={handleOpenSlashPalette}
                  onSwitchMode={setActiveMode}
                />
              </div>
            )}

            {/* Desktop / Tablet Right Inspector Panel */}
            {!isMobileViewport && isRightInspectorOpen && (
              <aside
                aria-label="Field inspector"
                data-tour="inspector"
                className="hidden md:flex w-72 lg:w-80 xl:w-96 studio-surface-subtle shrink-0 flex-col transition-all"
              >
                <InspectorPanel
                  form={activeForm}
                  selectedField={selectedField}
                  codelists={study.codelists}
                  {...reviewThreadProps}
                  onClose={() => setSelectedFieldId(null)}
                  onUpdateField={editor.updateField}
                  onUpdateFormMeta={editor.updateFormMeta}
                  onUpdateRules={editor.updateRules}
                  onSaveCodelist={editor.saveCodelist}
                  onDuplicateField={editor.duplicateFieldById}
                  onDuplicateForm={(fId) => editor.duplicateForm(fId)}
                  onRenameEverywhere={
                    selectedField
                      ? (newVar) =>
                          editor.renameFieldEverywhere(selectedField.id, newVar)
                      : undefined
                  }
                  onFlushHistoryTransaction={closeTransaction}
                />
              </aside>
            )}
          </>
        )}

        {activeMode === "grid" && activeForm && (
          <div className="flex-1 flex overflow-hidden w-full h-full">
            <ActiveFormGrid
              form={activeForm}
              study={study}
              selectedFieldId={selectedFieldId}
              onSelectField={handleSelectField}
              onUpdateField={editor.updateField}
              onCommitReviewTargetChange={editor.commitReviewTargetChange}
              onRenameEverywhere={(fId, newVar) =>
                editor.renameFieldEverywhere(fId, newVar)
              }
              onUpdateStudy={commit}
              onSwitchMode={setActiveMode}
              onAddField={(secId) => {
                setAddFieldTargetSectionId(secId ?? null);
                setIsLeftSidebarOpen(true);
                setLeftTab("palette");
              }}
              reviewAuthor={reviewAuthor}
            />
            {isRightInspectorOpen && (
              <aside
                aria-label="Field inspector"
                className="hidden lg:flex w-80 studio-surface-subtle shrink-0 flex-col transition-all border-l studio-border-default"
              >
                <InspectorPanel
                  form={activeForm}
                  selectedField={selectedField}
                  codelists={study.codelists}
                  {...reviewThreadProps}
                  onClose={() => setSelectedFieldId(null)}
                  onUpdateField={editor.updateField}
                  onUpdateFormMeta={editor.updateFormMeta}
                  onUpdateRules={editor.updateRules}
                  onSaveCodelist={editor.saveCodelist}
                  onDuplicateField={editor.duplicateFieldById}
                  onDuplicateForm={(fId) => editor.duplicateForm(fId)}
                  onRenameEverywhere={
                    selectedField
                      ? (newVar) =>
                          editor.renameFieldEverywhere(selectedField.id, newVar)
                      : undefined
                  }
                  onFlushHistoryTransaction={closeTransaction}
                />
              </aside>
            )}
          </div>
        )}

        {activeMode === "matrix" && (
          <VisitMatrixEditor
            study={study}
            onUpdateVisits={editor.updateVisits}
          />
        )}

        {activeMode === "rules" && <RuleGraphStudio study={study} />}

        {activeMode === "edc" && (
          <LiveEdcSimulator
            key={study.id}
            study={study}
            simulationState={study.simulationState}
            onDispatchSimulationAction={editor.dispatchSimulationAction}
            onUpdateSimulationState={editor.updateSimulationState}
            onReplaceStudy={(nextStudy) => {
              editor.requestStudyReplacement(nextStudy, "Imported ODM Study");
            }}
          />
        )}

        {activeMode === "acrf" && (
          <AcrfOverlayViewer
            study={study}
            activeFormId={activeFormId}
            onOpenExportModal={() => setIsExportDocModalOpen(true)}
            onOpenBranding={() => setIsBrandingOpen(true)}
          />
        )}

        {activeMode === "export" && (
          <ExportImportModal
            study={study}
            onImportStudy={(imported) => {
              editor.requestStudyReplacement(imported, "Imported Study");
            }}
            onUpdateSimulationState={editor.updateSimulationState}
            onOpenExportDocument={() => setIsExportDocModalOpen(true)}
            onOpenBranding={() => setIsBrandingOpen(true)}
            onOpenReviewPackage={() => setIsReviewPackageOpen(true)}
          />
        )}
      </div>

      {/* In-Builder Form Test Dock (#541) */}
      {isTestDockOpen && (
        <FormTestDock
          isOpen={isTestDockOpen}
          form={activeForm || null}
          values={testDockValues}
          scope={DEFAULT_TEST_SCOPE}
          codelists={study?.codelists}
          onChangeValues={setTestDockValues}
          onClose={() => setIsTestDockOpen(false)}
        />
      )}

      {/* Saved test impact of amendments (#679) */}
      {isTestDockOpen && (
        <ScenarioImpactPanel
          study={study}
          form={activeForm || null}
          values={testDockValues}
          scope={DEFAULT_TEST_SCOPE}
          activeVisitId={activeVisitId}
          onUpdateStudy={commit}
          onNavigate={handleNavigateFromCompare}
        />
      )}

      {/* In-Studio Interactive Terminal Drawer */}
      {isTerminalOpen && (
        <StudioTerminal
          isOpen={isTerminalOpen}
          study={study}
          onClose={() => setIsTerminalOpen(false)}
          onOpenWizard={() => setIsWizardOpen(true)}
          onSwitchMode={setActiveMode}
          onOpenModal={(modal) => {
            if (modal === "wizard") setIsWizardOpen(true);
            else if (modal === "branding") setIsBrandingOpen(true);
            else if (modal === "diagnostics") setIsDiagnosticsOpen(true);
            else if (modal === "export") setIsExportDocModalOpen(true);
          }}
          onUpdateStudy={editor.applyStudyUpdate}
        />
      )}

      {/* Mobile Stack Bottom Navigation Bar (Visible only in Designer mode on mobile < md) */}
      {activeMode === "designer" && (
        <nav
          aria-label="Mobile View Navigation"
          className="md:hidden flex items-center justify-around border-t studio-border-default studio-surface-subtle backdrop-blur-lg px-2 py-1.5 z-20"
        >
          <button
            onClick={() => setMobileActiveView("forms")}
            className={`flex flex-col items-center gap-0.5 py-1 px-3 rounded-xl transition-all ${
              mobileActiveView === "forms"
                ? "studio-fg-cyan font-bold studio-bg-cyan"
                : "studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconFileSpreadsheet className="w-4 h-4" />
            <span className="text-[10px] font-mono">
              Forms ({study.forms.length})
            </span>
          </button>

          <button
            onClick={() => setMobileActiveView("canvas")}
            className={`flex flex-col items-center gap-0.5 py-1 px-3 rounded-xl transition-all ${
              mobileActiveView === "canvas"
                ? "studio-fg-cyan font-bold studio-bg-cyan"
                : "studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconLayoutGrid className="w-4 h-4" />
            <span className="text-[10px] font-mono">Canvas</span>
          </button>

          <button
            onClick={() => setMobileActiveView("inspector")}
            className={`flex flex-col items-center gap-0.5 py-1 px-3 rounded-xl transition-all ${
              mobileActiveView === "inspector"
                ? "studio-fg-cyan font-bold studio-bg-cyan"
                : "studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconAdjustments className="w-4 h-4" />
            <span className="text-[10px] font-mono truncate max-w-[80px]">
              {selectedField ? selectedField.variableName : "Inspector"}
            </span>
          </button>
        </nav>
      )}

      {/* Mobile Widget Palette Slide-Up Bottom Sheet */}
      {isMobileWidgetDrawerOpen && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close widget palette"
            className="fixed inset-0 z-40 studio-surface-scrim backdrop-blur-xs md:hidden cursor-default border-0 p-0"
            onClick={() => setIsMobileWidgetDrawerOpen(false)}
          />
          <div
            ref={mobileWidgetSheetRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-widget-sheet-title"
            tabIndex={-1}
            className="fixed bottom-0 inset-x-0 z-50 max-h-[75vh] studio-surface-subtle border-t studio-border-default rounded-t-3xl p-4 overflow-y-auto md:hidden shadow-2xl space-y-3 animate-in slide-in-from-bottom duration-200"
          >
            <div className="flex items-center justify-between pb-2 border-b studio-border-default">
              <div className="flex items-center gap-2">
                <IconSparkles className="w-4 h-4 studio-fg-cyan" />
                <span
                  id="mobile-widget-sheet-title"
                  className="text-xs font-mono font-bold studio-fg-primary uppercase"
                >
                  Add Clinical Widget
                </span>
              </div>
              <button
                onClick={() => setIsMobileWidgetDrawerOpen(false)}
                className="p-1 rounded-full studio-surface-card studio-fg-muted studio-hover-fg-primary"
                aria-label="Close Widget Palette"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>
            <WidgetPalette
              onAddField={(field) => {
                editor.addField(field, {
                  sectionId: addFieldTargetSectionId ?? undefined,
                });
                setAddFieldTargetSectionId(null);
              }}
            />
          </div>
        </>
      )}

      {/* Modals & Drawers */}
      <FormCatalogModal
        isOpen={isFormCatalogOpen}
        onClose={() => setIsFormCatalogOpen(false)}
        entries={catalogEntries}
        canInsertBlocks={!!activeForm}
        targetLabel={activeVisitName}
        onAdd={(entry) => handleAddCatalogEntry(entry.id, activeVisitId)}
      />

      <DiagnosticsDrawer
        isOpen={isDiagnosticsOpen}
        study={study}
        onClose={() => setIsDiagnosticsOpen(false)}
        onSelectForm={(fId) => {
          setActiveFormId(fId);
          setActiveMode("designer");
          setMobileActiveView("canvas");
        }}
        onUpdateStudy={commit}
      />

      {isBrandingOpen && (
        <BrandingConfigModal
          initialBranding={getStudyBranding(study)}
          onSave={editor.updateBranding}
          onClose={() => setIsBrandingOpen(false)}
        />
      )}

      {isExportDocModalOpen && (
        <ExportDocumentModal
          study={study}
          activeFormId={activeFormId}
          onClose={() => setIsExportDocModalOpen(false)}
          onOpenBranding={() => {
            setIsExportDocModalOpen(false);
            setIsBrandingOpen(true);
          }}
        />
      )}

      {isReviewPackageOpen && (
        <ReviewPackageModal
          study={study}
          isScenarioStale={(scenario) => scenarioStaleness(scenario, study)}
          onClose={() => setIsReviewPackageOpen(false)}
        />
      )}

      {/* 5-Stage Interactive Clinical Authoring Wizard */}
      <WorkflowWizardModal
        isOpen={isWizardOpen}
        study={study}
        onClose={() => setIsWizardOpen(false)}
        onSwitchMode={setActiveMode}
        onLoadPreset={editor.selectPreset}
        onApplyStudy={(updated) => {
          editor.requestStudyReplacement(updated, "Wizard Protocol");
          playSuccess();
        }}
        onStartSpotlightTour={startSpotlightTour}
      />

      {/* Interactive UI Spotlight Tour */}
      <SpotlightTourOverlay
        isOpen={isSpotlightTourOpen}
        onClose={() => setIsSpotlightTourOpen(false)}
      />

      {/* Study Replacement Unsaved Changes Confirmation Modal */}
      {pendingStudyReplacement && (
        <DialogScrim
          className="fixed inset-0 z-50 flex items-center justify-center p-4 studio-surface-scrim backdrop-blur-xs animate-in fade-in duration-150"
          onDismiss={() => editor.cancelStudyReplacement()}
          dismissLabel="Cancel study replacement"
        >
          <div
            ref={replaceStudyModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="replace-study-modal-title"
            className="w-full max-w-md studio-surface-elevated border studio-border-default rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3
                  id="replace-study-modal-title"
                  className="text-sm font-bold font-mono studio-fg-primary"
                >
                  Unsaved Changes in Current Draft
                </h3>
                <p className="text-xs studio-fg-muted font-sans">
                  You have unsaved changes in your current study draft. Loading{" "}
                  <span className="font-mono studio-fg-cyan font-bold">
                    {pendingStudyReplacement.label}
                  </span>{" "}
                  will replace your active workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => editor.cancelStudyReplacement()}
                className="p-1 rounded studio-fg-muted studio-hover-fg-primary studio-hover-surface transition-colors"
                aria-label="Cancel study replacement"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[11px] studio-fg-muted font-sans leading-relaxed">
              Choose &quot;Save Snapshot &amp; Replace&quot; to preserve your
              current work in local snapshots before replacing, or &quot;Discard
              &amp; Replace&quot; to switch without saving.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => editor.cancelStudyReplacement()}
                className="px-3 py-1.5 rounded-lg studio-surface-muted studio-hover-active text-xs font-mono studio-fg-secondary transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  editor.confirmStudyReplacement({ saveSnapshot: false })
                }
                className="px-3 py-1.5 rounded-lg studio-surface-muted studio-hover-bg-red text-xs font-mono studio-fg-muted studio-hover-fg-red border studio-border-strong transition-colors"
              >
                Discard &amp; Replace
              </button>
              <button
                type="button"
                onClick={() =>
                  editor.confirmStudyReplacement({ saveSnapshot: true })
                }
                className="px-3.5 py-1.5 rounded-lg studio-btn-cyan text-xs font-mono font-bold transition-colors shadow-sm"
              >
                Save Snapshot &amp; Replace
              </button>
            </div>
          </div>
        </DialogScrim>
      )}

      {/* Dependency Web Sentinel Impact Warning & Deletion Confirmation Modal (#542) */}
      {impactPendingDeletion && (
        <DialogScrim
          className="fixed inset-0 z-50 flex items-center justify-center p-4 studio-surface-scrim backdrop-blur-xs animate-in fade-in duration-150"
          onDismiss={() => editor.cancelImpactDeletion()}
          dismissLabel="Cancel deletion"
        >
          <div
            ref={impactDeletionModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="impact-deletion-modal-title"
            className="w-full max-w-lg studio-surface-elevated border studio-border-default rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full studio-dot-amber shrink-0" />
                  <h3
                    id="impact-deletion-modal-title"
                    className="text-sm font-bold font-mono studio-fg-primary"
                  >
                    Dependency Sentinel: Blast Radius Preview
                  </h3>
                </div>
                <p className="text-xs studio-fg-muted font-sans">
                  {impactPendingDeletion.type === "field" ? (
                    <>
                      Field{" "}
                      <span className="font-mono studio-fg-cyan font-bold">
                        {impactPendingDeletion.field.variableName}
                      </span>{" "}
                      (&quot;{impactPendingDeletion.field.label}&quot;) is
                      actively referenced in your study protocol.
                    </>
                  ) : (
                    <>
                      Section{" "}
                      <span className="font-mono studio-fg-cyan font-bold">
                        {impactPendingDeletion.section.title}
                      </span>{" "}
                      contains fields with active dependencies in your study
                      protocol.
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => editor.cancelImpactDeletion()}
                className="p-1 rounded studio-fg-muted studio-hover-fg-primary studio-hover-surface transition-colors"
                aria-label="Cancel deletion"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>

            {/* References Blast Radius Details */}
            <div className="studio-surface-subtle rounded-xl p-3 border studio-border-default space-y-2 max-h-52 overflow-y-auto">
              <div className="text-[11px] font-mono studio-fg-muted uppercase tracking-wider font-semibold flex items-center justify-between">
                <span>
                  Active References (
                  {impactPendingDeletion.type === "field"
                    ? impactPendingDeletion.preview.references.length
                    : impactPendingDeletion.preview.totalReferencesCount}
                  )
                </span>
                <span className="studio-fg-amber text-[10px]">
                  Cascading Cleanup
                </span>
              </div>
              <ul className="space-y-1.5">
                {(impactPendingDeletion.type === "field"
                  ? impactPendingDeletion.preview.references
                  : impactPendingDeletion.preview.allReferences
                ).map((ref, idx) => (
                  <li
                    key={`ref_${idx}`}
                    className="text-xs font-mono studio-fg-secondary p-2 rounded studio-surface-subtle border studio-border-default space-y-0.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-bold studio-fg-cyan">
                        {ref.type.replace(/_/g, " ")}
                      </span>
                      <span className="text-[10px] studio-fg-muted">
                        {ref.formName}
                      </span>
                    </div>
                    <p className="text-[11px] studio-fg-secondary font-sans">
                      {ref.description}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-[11px] studio-fg-muted font-sans leading-relaxed">
              Confirming deletion will cleanly prune all referencing rules,
              triggers, and conditions across the protocol in a single commit,
              preserving 1-operation undo.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => editor.cancelImpactDeletion()}
                className="px-3 py-1.5 rounded-lg studio-surface-muted studio-hover-active text-xs font-mono studio-fg-secondary transition-colors"
              >
                Cancel (Keep Field)
              </button>
              <button
                type="button"
                onClick={editor.confirmImpactDeletion}
                className="px-3.5 py-1.5 rounded-lg studio-btn-red text-xs font-mono font-bold transition-colors shadow-sm"
              >
                Delete &amp; Cascade Prune
              </button>
            </div>
          </div>
        </DialogScrim>
      )}

      {/* Keyboard-Accessible Slash Command Palette (#538) */}
      <SlashPaletteModal
        isOpen={isSlashPaletteOpen}
        onClose={() => setIsSlashPaletteOpen(false)}
        onSelectCommand={handleSelectSlashCommand}
        targetSectionTitle={
          activeForm?.sections.find((s) => s.id === slashTargetSectionId)?.title
        }
        targetIndex={slashTargetIndex}
      />

      <StudyOmnibar
        isOpen={isOmnibarOpen}
        onOpen={handleOpenOmnibar}
        onClose={() => setIsOmnibarOpen(false)}
        study={study}
        activeFormId={activeForm?.id}
        selectedFieldId={selectedFieldId}
        onRunAction={handleRunOmnibarAction}
      />

      {/* Study Baselines & Version History Manager (#672) */}
      {isBaselinesModalOpen && (
        <BaselineManagerModal
          isOpen={isBaselinesModalOpen}
          onClose={() => setIsBaselinesModalOpen(false)}
          study={study}
          onRestoreBaselineAsDraft={editor.restoreBaselineAsDraft}
        />
      )}

      {isCompareModalOpen && (
        <BaselineCompareModal
          isOpen={isCompareModalOpen}
          onClose={handleCloseCompareModal}
          study={study}
          initialBaselineId={compareBaselineId}
          onSelectBaseline={setCompareBaselineId}
          onNavigate={handleNavigateFromCompare}
        />
      )}

      {/* Personal-library block upgrades: preview, resolve, apply, undo (#681) */}
      <LibraryUpgradeModal
        isOpen={isLibraryUpgradesOpen}
        onClose={() => setIsLibraryUpgradesOpen(false)}
        study={study}
        onApplyUpgrade={commit}
        onUndoUpgrade={undo}
      />

      <StudyConflictModal
        conflict={conflictPrompt}
        onLoadLatest={(latest) => {
          if (latest) {
            openRepositoryRecord(latest);
          } else {
            setConflictPrompt(null);
          }
        }}
        onForceKeepLocal={() => {
          void flushStudyToRepository({ force: true });
        }}
        onSaveAsBranch={() => {
          if (!conflictPrompt?.localWorkspace) return;
          void repository
            .branchConflictToNewStudy(
              conflictPrompt.studyId,
              conflictPrompt.localWorkspace,
              {
                note: `Branched in CRF Studio from ${conflictPrompt.expectedRevisionId}`,
              }
            )
            .then((branchedRecord) => {
              openRepositoryRecord(branchedRecord);
            });
        }}
        onClose={() => setConflictPrompt(null)}
      />
    </div>
  );
};
