"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  IconBookmark,
  IconPlus,
  IconHistory,
  IconX,
  IconCheck,
  IconAlertTriangle,
  IconDownload,
  IconTrash,
  IconShieldLock,
  IconArrowBackUp,
  IconUpload,
  IconDatabase,
  IconLoader2,
  IconFileExport,
} from "@tabler/icons-react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { DialogScrim } from "@/components/ui/DialogScrim";
import type { RawStorage } from "@/lib/safe-storage";
import { StudyProtocol, StudyBaseline } from "@/lib/crf/types";
import {
  STUDY_BASELINES_MAX_COUNT,
  saveStudyBaseline,
  saveStudyBaselineAsync,
  listStudyBaselines,
  listStudyBaselinesAsync,
  restoreBaselineAsDraft,
  deleteStudyBaseline,
  deleteStudyBaselineAsync,
  exportBaselinesBundle,
  exportBaselinesBundleAsync,
  importBaselinesBundle,
  importBaselinesBundleAsync,
  getBaselinesStorageSummary,
  getBaselinesStorageSummaryAsync,
  hasIndexedDBSupport,
  type BaselinesStorageSummary,
  type ImportBaselinesBundleResult,
  type SaveStudyBaselineResult,
  type StudyBaselinesStoreOptions,
} from "@/lib/crf/baselines";

import { TooltipButton } from "@/components/ui/Tooltip";

interface BaselineManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  study: StudyProtocol;
  onRestoreBaselineAsDraft: (
    restoredStudy: StudyProtocol,
    baseline: StudyBaseline
  ) => void;
  storage?: RawStorage;
  indexedDB?: IDBFactory;
  dbName?: string;
}

interface FeedbackState {
  type: "success" | "warning" | "error";
  message: string;
  quotaRecovery?: boolean;
}

function formatStorageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${Math.round(kib)} KiB`;
  const mib = kib / 1024;
  return `${mib.toFixed(1)} MiB`;
}

function formatBackendLabel(
  backend: BaselinesStorageSummary["backend"]
): string {
  if (backend === "indexeddb") return "IndexedDB";
  if (backend === "localstorage") return "localStorage (fallback)";
  return "Unavailable";
}

function triggerJsonDownload(content: string, filename: string): void {
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(content);
  const downloadAnchor = document.createElement("a");
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", filename);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

function buildImportFeedback(
  result: ImportBaselinesBundleResult
): FeedbackState {
  switch (result.status) {
    case "imported":
      return {
        type: "success",
        message: `Import complete: ${result.imported} baseline(s) imported, ${result.skipped} skipped, ${result.failed} failed.`,
      };
    case "partial_quota":
      return {
        type: "warning",
        quotaRecovery: true,
        message: `Partial import (storage quota reached): ${result.imported} imported, ${result.skipped} skipped, ${result.failed} failed.`,
      };
    case "quota_exceeded":
      return {
        type: "error",
        quotaRecovery: true,
        message: `Storage quota exceeded: ${result.imported} imported, ${result.skipped} skipped, ${result.failed} failed.`,
      };
    case "invalid_json":
      return {
        type: "error",
        message: `Invalid JSON bundle: ${result.message} (${result.imported} imported, ${result.skipped} skipped, ${result.failed} failed.)`,
      };
    case "unavailable":
    case "error":
      return {
        type: "error",
        message: `${result.message} (${result.imported} imported, ${result.skipped} skipped, ${result.failed} failed.)`,
      };
  }
}

function buildSaveErrorFeedback(
  result: Exclude<SaveStudyBaselineResult, { status: "saved" }>
): FeedbackState {
  if (result.status === "quota_exceeded") {
    return {
      type: "error",
      quotaRecovery: true,
      message: result.message,
    };
  }
  if (result.status === "unavailable") {
    return {
      type: "error",
      message:
        result.message || "Local storage is unavailable in this environment.",
    };
  }
  return {
    type: "error",
    message: result.message,
  };
}

export const BaselineManagerModal: React.FC<BaselineManagerModalProps> = ({
  isOpen,
  onClose,
  study,
  onRestoreBaselineAsDraft,
  storage,
  indexedDB,
  dbName,
}) => {
  const useAsyncIdb = hasIndexedDBSupport(indexedDB);
  const storeOptions = useMemo<StudyBaselinesStoreOptions>(
    () => ({ indexedDB, dbName, storage }),
    [indexedDB, dbName, storage]
  );

  const [activeTab, setActiveTab] = useState<"list" | "create">("list");
  const [baselines, setBaselines] = useState<StudyBaseline[]>(() =>
    useAsyncIdb ? [] : listStudyBaselines(storage)
  );
  const [storageSummary, setStorageSummary] = useState<BaselinesStorageSummary>(
    () =>
      useAsyncIdb
        ? {
            backend: "indexeddb",
            count: 0,
            maxCount: STUDY_BASELINES_MAX_COUNT,
            estimatedBytes: 0,
            quotaBytes: null,
          }
        : getBaselinesStorageSummary(storage)
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => isOpen && useAsyncIdb
  );
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Form State for creating a new baseline
  const [versionTag, setVersionTag] = useState(
    () => `v${study.version || "1.0"}`
  );
  const [label, setLabel] = useState(
    () => `Baseline Snapshot: ${study.protocolNumber || "Study"}`
  );
  const [description, setDescription] = useState("");
  const [actorName, setActorName] = useState("Clinical Data Manager");
  const [actorRole, setActorRole] = useState("Lead Data Manager");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Restoration Confirmation State
  const [baselinePendingRestore, setBaselinePendingRestore] =
    useState<StudyBaseline | null>(null);
  const [incrementOnRestore, setIncrementOnRestore] = useState(true);

  // Focus trap for accessibility
  const containerRef = useFocusTrap<HTMLDivElement>(isOpen, {
    onEscape: onClose,
  });

  const reloadBaselinesSync = useCallback(() => {
    setBaselines(listStudyBaselines(storage));
    setStorageSummary(getBaselinesStorageSummary(storage));
  }, [storage]);

  const reloadBaselinesAsync = useCallback(async () => {
    const [list, summary] = await Promise.all([
      listStudyBaselinesAsync(storeOptions),
      getBaselinesStorageSummaryAsync(storeOptions),
    ]);
    setBaselines(list);
    setStorageSummary(summary);
  }, [storeOptions]);

  // Adjust state during render without cascading useEffect
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen && !prevIsOpen) {
    setPrevIsOpen(isOpen);
    setFeedback(null);
    setBaselinePendingRestore(null);
    setActiveTab("list");
    const currentVer = study.version || "1.0";
    setVersionTag(`v${currentVer}`);
    setLabel(`Baseline Snapshot: ${study.protocolNumber || "Study"}`);
    if (useAsyncIdb) {
      setIsLoading(true);
    } else {
      setBaselines(listStudyBaselines(storage));
      setStorageSummary(getBaselinesStorageSummary(storage));
      setIsLoading(false);
    }
  } else if (!isOpen && prevIsOpen) {
    setPrevIsOpen(isOpen);
  }

  useEffect(() => {
    if (!isOpen || !useAsyncIdb) return;
    let cancelled = false;
    void (async () => {
      try {
        const [list, summary] = await Promise.all([
          listStudyBaselinesAsync(storeOptions),
          getBaselinesStorageSummaryAsync(storeOptions),
        ]);
        if (!cancelled) {
          setBaselines(list);
          setStorageSummary(summary);
          setIsLoading(false);
        }
      } catch {
        if (!cancelled) {
          setBaselines(listStudyBaselines(storage));
          setStorageSummary(getBaselinesStorageSummary(storage));
          setIsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, useAsyncIdb, storeOptions, storage]);

  // Derived counts for current study
  const studyStats = useMemo(() => {
    const formsCount = study.forms.length;
    const visitsCount = study.visits.length;
    const fieldsCount = study.forms.reduce(
      (acc, f) =>
        acc +
        f.sections.reduce((sAcc, sec) => sAcc + (sec.fields?.length || 0), 0),
      0
    );
    const rulesCount =
      (study.rules?.length || 0) +
      study.forms.reduce((acc, f) => acc + (f.rules?.length || 0), 0);
    return { formsCount, visitsCount, fieldsCount, rulesCount };
  }, [study]);

  const handleCreateBaseline = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFeedback(null);

    const savePayload = {
      versionTag: versionTag.trim(),
      label: label.trim(),
      description: description.trim() || undefined,
      actor: {
        name: actorName.trim(),
        role: actorRole.trim(),
      },
    };

    if (!useAsyncIdb) {
      const result = saveStudyBaseline(study, savePayload, storage);
      setIsSubmitting(false);
      if (result.status === "saved") {
        setFeedback({
          type: "success",
          message: `Immutable baseline '${result.baseline.versionTag}' created successfully.`,
        });
        reloadBaselinesSync();
        setActiveTab("list");
      } else {
        setFeedback(buildSaveErrorFeedback(result));
      }
      return;
    }

    void (async () => {
      const result = await saveStudyBaselineAsync(
        study,
        savePayload,
        storeOptions
      );
      setIsSubmitting(false);
      if (result.status === "saved") {
        setFeedback({
          type: "success",
          message: `Immutable baseline '${result.baseline.versionTag}' created successfully.`,
        });
        await reloadBaselinesAsync();
        setActiveTab("list");
      } else {
        setFeedback(buildSaveErrorFeedback(result));
      }
    })();
  };

  const handleConfirmRestore = () => {
    if (!baselinePendingRestore) return;

    const result = restoreBaselineAsDraft(
      baselinePendingRestore,
      {
        actorName,
        incrementVersion: incrementOnRestore,
      },
      storage
    );

    if (result.status === "restored") {
      onRestoreBaselineAsDraft(result.study, result.baseline);
      setBaselinePendingRestore(null);
      onClose();
    } else {
      setFeedback({
        type: "error",
        message: result.message,
      });
    }
  };

  const handleDeleteBaseline = (id: string, tag: string) => {
    if (
      !window.confirm(
        `Are you sure you want to delete immutable baseline '${tag}'? This cannot be undone.`
      )
    ) {
      return;
    }

    if (!useAsyncIdb) {
      deleteStudyBaseline(id, storage);
      reloadBaselinesSync();
      setFeedback({
        type: "success",
        message: `Baseline '${tag}' removed from storage.`,
      });
      return;
    }

    void (async () => {
      await deleteStudyBaselineAsync(id, storeOptions);
      await reloadBaselinesAsync();
      setFeedback({
        type: "success",
        message: `Baseline '${tag}' removed from storage.`,
      });
    })();
  };

  const handleRemoveOldestBaseline = () => {
    if (baselines.length === 0) return;
    const oldest = baselines[baselines.length - 1];
    if (!oldest) return;

    if (!useAsyncIdb) {
      deleteStudyBaseline(oldest.id, storage);
      reloadBaselinesSync();
      setFeedback({
        type: "success",
        message: `Removed oldest baseline '${oldest.versionTag}' to free storage space.`,
      });
      return;
    }

    void (async () => {
      await deleteStudyBaselineAsync(oldest.id, storeOptions);
      await reloadBaselinesAsync();
      setFeedback({
        type: "success",
        message: `Removed oldest baseline '${oldest.versionTag}' to free storage space.`,
      });
    })();
  };

  const handleDownloadSingle = (baseline: StudyBaseline) => {
    triggerJsonDownload(
      JSON.stringify(baseline.study, null, 2),
      `${study.protocolNumber || "study"}_${baseline.versionTag}.crf.json`
    );
  };

  const handleDownloadCurrentStudy = () => {
    triggerJsonDownload(
      JSON.stringify(study, null, 2),
      `${study.protocolNumber || "study"}_current_draft.crf.json`
    );
  };

  const handleExportAll = () => {
    const filename = `${study.protocolNumber || "study"}_baselines_bundle.json`;
    if (!useAsyncIdb) {
      triggerJsonDownload(exportBaselinesBundle(storage), filename);
      return;
    }
    void (async () => {
      const bundleStr = await exportBaselinesBundleAsync(storeOptions);
      triggerJsonDownload(bundleStr, filename);
    })();
  };

  const handleImportBundle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const processContent = (content: string) => {
      if (!useAsyncIdb) {
        const result = importBaselinesBundle(content, storage);
        reloadBaselinesSync();
        setFeedback(buildImportFeedback(result));
        return;
      }

      void (async () => {
        const result = await importBaselinesBundleAsync(content, storeOptions);
        await reloadBaselinesAsync();
        setFeedback(buildImportFeedback(result));
      })();
    };

    const handleReadFailure = () => {
      setFeedback({
        type: "error",
        message:
          "Could not read the selected file (0 imported, 0 skipped, 0 failed).",
      });
    };

    if (typeof file.text === "function") {
      file.text().then(processContent).catch(handleReadFailure);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content !== "string") {
        handleReadFailure();
        return;
      }
      processContent(content);
    };
    reader.onerror = handleReadFailure;
    reader.readAsText(file);
  };

  if (!isOpen) return null;

  const feedbackBannerClasses =
    feedback?.type === "success"
      ? "studio-accent-emerald-strong"
      : feedback?.type === "warning"
        ? "studio-accent-amber-strong"
        : "studio-accent-red-strong";

  const feedbackIcon =
    feedback?.type === "success" ? (
      <IconCheck
        className="w-4 h-4 shrink-0 studio-fg-emerald"
        aria-hidden="true"
      />
    ) : feedback?.type === "warning" ? (
      <IconAlertTriangle
        className="w-4 h-4 shrink-0 studio-fg-amber"
        aria-hidden="true"
      />
    ) : (
      <IconAlertTriangle
        className="w-4 h-4 shrink-0 studio-fg-red"
        aria-hidden="true"
      />
    );

  return (
    <DialogScrim
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 studio-surface-scrim backdrop-blur-sm animate-in fade-in duration-150"
      onDismiss={onClose}
      dismissLabel="Close baseline manager"
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="baseline-modal-title"
        className="w-full max-w-2xl studio-surface-elevated border studio-border-default rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] studio-border-cyan studio-fg-primary"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b studio-border-default studio-surface-subtle flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-1.5 rounded-lg studio-bg-cyan studio-fg-cyan shrink-0">
              <IconShieldLock className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="baseline-modal-title"
                className="text-sm font-mono font-bold studio-fg-primary uppercase tracking-wider flex items-center gap-2"
              >
                Study Baselines &amp; Version History
              </h2>
              <p className="text-xs studio-fg-muted mt-0.5">
                Save immutable snapshots and restore into new drafts without
                rewriting history.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Baselines Dialog"
            className="p-1 studio-fg-muted studio-hover-fg-primary rounded-lg studio-hover-surface transition-colors shrink-0"
          >
            <IconX className="w-5 h-5" />
          </button>
        </div>

        {/* Capacity Summary Bar */}
        <div
          data-testid="baseline-capacity-bar"
          className="px-4 sm:px-5 py-2 border-b studio-border-default studio-surface-card flex items-center justify-between gap-2 flex-wrap text-[11px] font-mono studio-fg-muted"
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <IconDatabase
              className="w-3.5 h-3.5 shrink-0 studio-fg-cyan"
              aria-hidden="true"
            />
            <span className="studio-fg-secondary font-semibold">
              Storage: {formatBackendLabel(storageSummary.backend)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {storageSummary.count} / {storageSummary.maxCount} baselines
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span>
              Est. usage: {formatStorageBytes(storageSummary.estimatedBytes)}
              {storageSummary.backend === "localstorage" &&
              storageSummary.quotaBytes
                ? ` / ${formatStorageBytes(storageSummary.quotaBytes)}`
                : ""}
            </span>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-4 pt-3 border-b studio-border-default studio-surface-subtle">
          <button
            type="button"
            onClick={() => {
              setActiveTab("list");
              setFeedback(null);
            }}
            className={`flex items-center gap-2 px-3 py-2 text-xs font-mono font-semibold rounded-t-lg transition-all border-b-2 ${
              activeTab === "list"
                ? "studio-border-cyan studio-fg-cyan studio-surface-subtle"
                : "border-transparent studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconHistory className="w-3.5 h-3.5" />
            <span>Saved Baselines</span>
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] studio-surface-muted studio-fg-secondary">
              {baselines.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("create");
              setFeedback(null);
            }}
            className={`flex items-center gap-2 px-3 py-2 text-xs font-mono font-semibold rounded-t-lg transition-all border-b-2 ${
              activeTab === "create"
                ? "studio-border-cyan studio-fg-cyan studio-surface-subtle"
                : "border-transparent studio-fg-muted studio-hover-fg-primary"
            }`}
          >
            <IconPlus className="w-3.5 h-3.5" />
            <span>Save New Baseline</span>
          </button>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            role={feedback.type === "success" ? "status" : "alert"}
            data-feedback-type={feedback.type}
            className={`px-4 py-2.5 text-xs font-mono border-b space-y-2 ${feedbackBannerClasses}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <span className="mt-0.5">{feedbackIcon}</span>
              <span className="min-w-0 flex-1 break-words">
                {feedback.message}
              </span>
            </div>

            {feedback.quotaRecovery && (
              <div
                data-testid="quota-recovery-actions"
                className="flex items-center gap-2 flex-wrap pt-1"
              >
                <button
                  type="button"
                  onClick={handleExportAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-surface-card border studio-border-strong studio-fg-primary hover:opacity-90 text-[11px] font-mono font-semibold transition-opacity"
                >
                  <IconDownload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export All Baselines</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCurrentStudy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-surface-card border studio-border-strong studio-fg-primary hover:opacity-90 text-[11px] font-mono font-semibold transition-opacity"
                >
                  <IconFileExport className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download Current Study JSON</span>
                </button>
                {baselines.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRemoveOldestBaseline}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-surface-card border studio-border-strong studio-fg-red hover:opacity-90 text-[11px] font-mono font-semibold transition-opacity"
                  >
                    <IconTrash className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Remove Oldest Baseline</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {activeTab === "list" ? (
            <div className="space-y-4">
              {/* Summary toolbar */}
              <div className="flex items-center justify-between text-xs font-mono studio-fg-muted pb-2 border-b studio-border-default gap-2 flex-wrap">
                <span>
                  {isLoading
                    ? "Loading saved baselines..."
                    : baselines.length === 0
                      ? "No saved baselines in browser storage."
                      : `${baselines.length} baseline snapshot(s) archived.`}
                </span>
                <div className="flex items-center gap-2">
                  {baselines.length > 0 && (
                    <TooltipButton
                      type="button"
                      onClick={handleExportAll}
                      className="flex items-center gap-1 px-2 py-1 studio-surface-muted studio-hover-active studio-fg-primary rounded text-[11px] transition-colors"
                      tooltip="Export all baselines as JSON bundle"
                    >
                      <IconDownload className="w-3 h-3 studio-fg-cyan" />
                      <span>Export All</span>
                    </TooltipButton>
                  )}
                  <label className="flex items-center gap-1 px-2 py-1 studio-surface-muted studio-hover-active studio-fg-primary rounded text-[11px] cursor-pointer transition-colors">
                    <IconUpload className="w-3 h-3 studio-fg-cyan" />
                    <span>Import</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleImportBundle}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Baseline List */}
              {isLoading ? (
                <div className="py-12 text-center flex flex-col items-center gap-2 studio-fg-muted text-xs font-mono">
                  <IconLoader2
                    className="w-5 h-5 motion-safe:animate-spin studio-fg-cyan"
                    aria-hidden="true"
                  />
                  <span>
                    Loading baselines from{" "}
                    {formatBackendLabel(storageSummary.backend)}...
                  </span>
                </div>
              ) : baselines.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="inline-flex p-3 rounded-2xl studio-surface-card border studio-border-default studio-fg-muted mb-3">
                    <IconBookmark className="w-8 h-8" />
                  </div>
                  <h3 className="text-sm font-mono font-bold studio-fg-secondary">
                    No Baselines Recorded
                  </h3>
                  <p className="text-xs studio-fg-muted mt-1 max-w-sm mx-auto">
                    Create an immutable baseline snapshot to lock protocol
                    amendments, interim reviews, or regulatory submission
                    milestones.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("create")}
                    className="mt-4 px-3.5 py-1.5 rounded-xl studio-btn-cyan font-mono text-xs font-bold transition-all shadow-sm"
                  >
                    + Save Current Study as Baseline
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {baselines.map((base) => (
                    <div
                      key={base.id}
                      className="p-3.5 rounded-xl studio-surface-subtle border studio-border-default studio-hover-border-strong transition-all space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded text-xs font-mono font-bold studio-accent-cyan-strong border">
                              {base.versionTag}
                            </span>
                            <span className="text-xs font-bold studio-fg-primary break-words">
                              {base.label}
                            </span>
                          </div>
                          {base.description && (
                            <p className="text-xs studio-fg-muted mt-1 font-sans line-clamp-2">
                              {base.description}
                            </p>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <TooltipButton
                            type="button"
                            onClick={() => setBaselinePendingRestore(base)}
                            className="px-2.5 py-1 studio-accent-cyan-strong studio-hover-bg-cyan-strong border rounded-lg text-xs font-mono font-semibold transition-all flex items-center gap-1"
                            tooltip="Restore baseline into a new draft"
                          >
                            <IconArrowBackUp className="w-3.5 h-3.5" />
                            <span>Restore Draft</span>
                          </TooltipButton>

                          <TooltipButton
                            type="button"
                            onClick={() => handleDownloadSingle(base)}
                            className="p-1 studio-fg-muted studio-hover-fg-primary rounded-lg studio-hover-surface transition-colors"
                            tooltip="Download study JSON"
                            aria-label={`Download ${base.versionTag} JSON`}
                          >
                            <IconDownload className="w-4 h-4" />
                          </TooltipButton>

                          <TooltipButton
                            type="button"
                            onClick={() =>
                              handleDeleteBaseline(base.id, base.versionTag)
                            }
                            className="p-1 studio-fg-muted studio-hover-fg-red rounded-lg studio-hover-surface transition-colors"
                            tooltip="Delete baseline"
                            aria-label={`Delete ${base.versionTag}`}
                          >
                            <IconTrash className="w-4 h-4" />
                          </TooltipButton>
                        </div>
                      </div>

                      {/* Metadata row */}
                      <div className="flex items-center justify-between text-[11px] font-mono studio-fg-muted pt-2 border-t studio-border-default flex-wrap gap-2">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span>
                            Created:{" "}
                            {new Date(base.createdAt).toLocaleString(
                              undefined,
                              {
                                dateStyle: "short",
                                timeStyle: "short",
                              }
                            )}
                          </span>
                          <span>•</span>
                          <span>
                            Actor:{" "}
                            <span className="studio-fg-secondary">
                              {base.actor.name}
                            </span>
                            {base.actor.role ? ` (${base.actor.role})` : ""}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded studio-surface-muted studio-fg-muted">
                            {base.provenance?.totalForms ??
                              base.study.forms.length}{" "}
                            forms
                          </span>
                          <span className="px-1.5 py-0.5 rounded studio-surface-muted studio-fg-muted">
                            {base.provenance?.totalVisits ??
                              base.study.visits.length}{" "}
                            visits
                          </span>
                          <span className="px-1.5 py-0.5 rounded studio-surface-muted studio-fg-muted">
                            {base.provenance?.totalFields ?? "—"} fields
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Create New Baseline Form */
            <form onSubmit={handleCreateBaseline} className="space-y-4">
              {/* Snapshot Scope Summary */}
              <div className="p-3 rounded-xl studio-surface-card border studio-border-default space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono font-bold studio-fg-primary">
                  <span>Current Study Snapshot Scope</span>
                  <span className="studio-fg-cyan">
                    {study.protocolNumber || "UNASSIGNED"}
                  </span>
                </div>
                <div className="text-xs studio-fg-muted">
                  {study.studyName || "Untitled Study Protocol"}
                </div>
                <div className="flex items-center gap-2 pt-1 flex-wrap text-[11px] font-mono studio-fg-muted">
                  <span className="px-1.5 py-0.5 rounded studio-surface-muted">
                    {studyStats.formsCount} Forms
                  </span>
                  <span className="px-1.5 py-0.5 rounded studio-surface-muted">
                    {studyStats.visitsCount} Visits
                  </span>
                  <span className="px-1.5 py-0.5 rounded studio-surface-muted">
                    {studyStats.fieldsCount} Fields
                  </span>
                  <span className="px-1.5 py-0.5 rounded studio-surface-muted">
                    {studyStats.rulesCount} Rules
                  </span>
                </div>
              </div>

              {/* Version Tag & Label */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="baseline-version-tag"
                    className="block text-xs font-mono font-semibold studio-fg-secondary mb-1"
                  >
                    Version Tag *
                  </label>
                  <input
                    id="baseline-version-tag"
                    type="text"
                    required
                    value={versionTag}
                    onChange={(e) => setVersionTag(e.target.value)}
                    placeholder="e.g. v1.0.0"
                    className="w-full px-3 py-2 studio-surface-card border studio-border-strong rounded-xl text-xs font-mono studio-fg-primary focus:outline-none studio-focus-input focus:ring-1"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="baseline-label"
                    className="block text-xs font-mono font-semibold studio-fg-secondary mb-1"
                  >
                    Baseline Label / Title *
                  </label>
                  <input
                    id="baseline-label"
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Protocol Amendment 1 Interim Lock"
                    className="w-full px-3 py-2 studio-surface-card border studio-border-strong rounded-xl text-xs font-mono studio-fg-primary focus:outline-none studio-focus-input focus:ring-1"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label
                  htmlFor="baseline-description"
                  className="block text-xs font-mono font-semibold studio-fg-secondary mb-1"
                >
                  Clinical Context &amp; Amendment Notes
                </label>
                <textarea
                  id="baseline-description"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Formal protocol amendment freeze prior to Cohort 2 expansion."
                  className="w-full px-3 py-2 studio-surface-card border studio-border-strong rounded-xl text-xs font-sans studio-fg-primary focus:outline-none studio-focus-input focus:ring-1"
                />
              </div>

              {/* Actor Information */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="baseline-actor-name"
                    className="block text-xs font-mono font-semibold studio-fg-secondary mb-1"
                  >
                    Author / Actor Name *
                  </label>
                  <input
                    id="baseline-actor-name"
                    type="text"
                    required
                    value={actorName}
                    onChange={(e) => setActorName(e.target.value)}
                    className="w-full px-3 py-2 studio-surface-card border studio-border-strong rounded-xl text-xs font-mono studio-fg-primary focus:outline-none studio-focus-input focus:ring-1"
                  />
                </div>

                <div>
                  <label
                    htmlFor="baseline-actor-role"
                    className="block text-xs font-mono font-semibold studio-fg-secondary mb-1"
                  >
                    Role / Title
                  </label>
                  <input
                    id="baseline-actor-role"
                    type="text"
                    value={actorRole}
                    onChange={(e) => setActorRole(e.target.value)}
                    className="w-full px-3 py-2 studio-surface-card border studio-border-strong rounded-xl text-xs font-mono studio-fg-primary focus:outline-none studio-focus-input focus:ring-1"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t studio-border-default">
                <button
                  type="button"
                  onClick={() => setActiveTab("list")}
                  className="px-3.5 py-1.5 rounded-xl studio-surface-muted studio-hover-active studio-fg-secondary font-mono text-xs transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 rounded-xl studio-btn-cyan font-mono text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                >
                  <IconShieldLock className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? "Locking Baseline..."
                      : "Create Immutable Baseline"}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Confirmation Modal for Restoring Baseline into Draft */}
        {baselinePendingRestore && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-confirm-title"
            className="p-4 sm:p-5 border-t studio-border-cyan studio-surface-card space-y-3 animate-in slide-in-from-bottom-2 duration-150"
          >
            <div className="flex items-start gap-3">
              <span className="p-2 rounded-xl studio-bg-cyan studio-fg-cyan shrink-0 mt-0.5">
                <IconArrowBackUp className="w-5 h-5" />
              </span>
              <div className="space-y-1">
                <h4
                  id="restore-confirm-title"
                  className="text-xs font-mono font-bold studio-fg-primary uppercase tracking-wider"
                >
                  Restore Baseline &apos;{baselinePendingRestore.versionTag}
                  &apos; as New Draft?
                </h4>
                <p className="text-xs studio-fg-secondary">
                  This creates a brand new working draft derived from baseline{" "}
                  <strong>&quot;{baselinePendingRestore.label}&quot;</strong>{" "}
                  with fresh provenance metadata. The original baseline remains
                  100% immutable and untouched in history.
                </p>
                <label className="flex items-center gap-2 pt-1.5 cursor-pointer text-xs font-mono studio-fg-secondary">
                  <input
                    type="checkbox"
                    checked={incrementOnRestore}
                    onChange={(e) => setIncrementOnRestore(e.target.checked)}
                    className="rounded studio-border-strong studio-surface-muted studio-fg-cyan studio-focus-input"
                  />
                  <span>
                    Increment version to next draft iteration (e.g.{" "}
                    {incrementOnRestore
                      ? baselinePendingRestore.versionTag + " -> new draft"
                      : "keep version"}
                    )
                  </span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBaselinePendingRestore(null)}
                className="px-3.5 py-1.5 rounded-xl studio-surface-muted studio-hover-active studio-fg-secondary font-mono text-xs transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="px-4 py-1.5 rounded-xl studio-btn-cyan font-mono text-xs font-bold transition-all shadow-sm"
              >
                Confirm &amp; Begin New Draft
              </button>
            </div>
          </div>
        )}
      </div>
    </DialogScrim>
  );
};
