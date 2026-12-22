"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconDatabase,
  IconDownload,
  IconShieldCheck,
  IconTrash,
  IconUpload,
  IconX,
} from "@tabler/icons-react";
import {
  ARCADE_PROGRESS_CATALOG,
  ARCADE_REGISTRY,
  ARCADE_TROPHIES,
  arcadeCoreSlice,
  arcadeDailySlice,
  useProgress,
} from "@/lib/arcade";
import {
  applyArcadeBackupRestore,
  exportArcadeBackup,
  parseArcadeBackup,
  previewArcadeBackupRestore,
  resetAllArcadeProgress,
  resetArcadeGameProgress,
  serializeArcadeBackup,
  type ArcadeBackupFile,
  type ArcadeRestorePreview,
  type ProtocolDriftBackupAdapter,
  type SaveConflictResolution,
} from "@/lib/arcade/backup";
import {
  clearAutosave,
  readAutosave,
  writeAutosave,
} from "@/components/protocol-drift/persistence";
import { ModalContainer } from "@/components/ui/ModalContainer";
import { useToast } from "@/hooks/useToast";

const PROTOCOL_DRIFT_ADAPTER: ProtocolDriftBackupAdapter = {
  readAutosave,
  writeAutosave,
  clearAutosave,
};

function formatGameName(slug: string): string {
  const entry = ARCADE_REGISTRY.find((item) => item.slug === slug);
  return entry ? entry.name : slug;
}

function formatTrophyTitle(trophyId: string): string {
  const trophy = ARCADE_TROPHIES.find((item) => item.id === trophyId);
  return trophy ? trophy.title : trophyId;
}

function formatIsoDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function triggerJsonDownload(filename: string, contents: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([contents], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const ArcadeDataPanel: React.FC = () => {
  const toast = useToast();
  const coreProgress = useProgress(arcadeCoreSlice);
  const dailyProgress = useProgress(arcadeDailySlice);

  const headingId = useId();
  const ghostsCheckboxId = useId();
  const resetSelectId = useId();
  const restoreModalTitleId = useId();
  const restoreModalDescId = useId();
  const resetModalTitleId = useId();
  const resetModalDescId = useId();
  const resetConfirmInputId = useId();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resetConfirmInputRef = useRef<HTMLInputElement | null>(null);

  const [includeGarminGhosts, setIncludeGarminGhosts] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  // Restore modal state
  const [pendingBackup, setPendingBackup] = useState<ArcadeBackupFile | null>(
    null
  );
  const [restorePreview, setRestorePreview] =
    useState<ArcadeRestorePreview | null>(null);
  const [conflictChoices, setConflictChoices] = useState<
    Record<string, SaveConflictResolution>
  >({});
  const [isRestoring, setIsRestoring] = useState(false);

  // Reset modal state
  const [resetScope, setResetScope] = useState<string>("all");
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  const catalogGames = useMemo(
    () =>
      ARCADE_PROGRESS_CATALOG.map((entry) => ({
        slug: entry.slug,
        name: formatGameName(entry.slug),
      })),
    []
  );

  const trackedScoresCount = Object.values(coreProgress.highScores).filter(
    (score) => score > 0
  ).length;
  const unlockedTrophiesCount = Object.keys(
    coreProgress.unlockedTrophies
  ).length;
  const dailyDaysCount = dailyProgress.played.length;

  const expectedResetPhrase = resetScope === "all" ? "RESET ALL" : "RESET";
  const resetTargetLabel =
    resetScope === "all" ? "all arcade data" : formatGameName(resetScope);
  const isResetConfirmed =
    resetConfirmText.trim() === expectedResetPhrase && !isResetting;

  const handleDownloadBackup = async () => {
    setIsExporting(true);
    setRestoreError(null);
    try {
      const backup = await exportArcadeBackup({
        adapter: PROTOCOL_DRIFT_ADAPTER,
        includeGarminGhosts,
      });
      const json = serializeArcadeBackup(backup);
      const dateStamp = backup.exportedAt.slice(0, 10);
      const filename = `arcade-backup-${dateStamp}.json`;
      triggerJsonDownload(filename, json);
      const msg = includeGarminGhosts
        ? `Downloaded ${filename} (including Garmin ghosts).`
        : `Downloaded ${filename}.`;
      setStatusMessage(msg);
      setAnnouncement(msg);
      toast.success("Backup downloaded", { description: msg });
    } catch {
      const msg = "Could not build the backup file in this browser.";
      setRestoreError(msg);
      setAnnouncement(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    // Reset input value so selecting the same file again still triggers onChange.
    event.target.value = "";
    if (!file) return;

    setRestoreError(null);
    setStatusMessage(null);

    try {
      const text = await file.text();
      const parsed = parseArcadeBackup(text);
      if (!parsed.ok) {
        setRestoreError(parsed.error);
        setAnnouncement(parsed.error);
        return;
      }

      const preview = await previewArcadeBackupRestore(
        parsed.backup,
        PROTOCOL_DRIFT_ADAPTER
      );
      const defaults: Record<string, SaveConflictResolution> = {};
      for (const conflict of preview.saveConflicts) {
        defaults[conflict.slotId] = "keep-local";
      }
      setPendingBackup(parsed.backup);
      setRestorePreview(preview);
      setConflictChoices(defaults);
      setAnnouncement(
        `Backup validated. ${preview.scoreGains.length} score improvements, ${preview.newTrophies.length} new trophies, and ${preview.profileSliceChanges.length} game profile updates ready to review.`
      );
    } catch {
      const msg = "Could not read the selected file.";
      setRestoreError(msg);
      setAnnouncement(msg);
    }
  };

  const closeRestoreModal = () => {
    if (isRestoring) return;
    setPendingBackup(null);
    setRestorePreview(null);
    setConflictChoices({});
  };

  const handleApplyRestore = async () => {
    if (!pendingBackup) return;
    setIsRestoring(true);
    try {
      const result = await applyArcadeBackupRestore(pendingBackup, {
        adapter: PROTOCOL_DRIFT_ADAPTER,
        conflictResolutions: conflictChoices,
      });
      const summary = `Restored ${result.appliedScoreGains} score upgrade${result.appliedScoreGains === 1 ? "" : "s"}, ${result.appliedTrophies} troph${result.appliedTrophies === 1 ? "y" : "ies"}, ${result.appliedProfileSlices} game profile${result.appliedProfileSlices === 1 ? "" : "s"}, and ${result.appliedSaves} save slot${result.appliedSaves === 1 ? "" : "s"}.`;
      setStatusMessage(summary);
      setAnnouncement(summary);
      setPendingBackup(null);
      setRestorePreview(null);
      setConflictChoices({});
      toast.success("Backup restored", { description: summary });
    } catch {
      const msg = "Could not apply the backup to browser storage.";
      setRestoreError(msg);
      setAnnouncement(msg);
    } finally {
      setIsRestoring(false);
    }
  };

  const openResetModal = () => {
    setResetConfirmText("");
    setRestoreError(null);
    setIsResetModalOpen(true);
  };

  const closeResetModal = () => {
    if (isResetting) return;
    setIsResetModalOpen(false);
    setResetConfirmText("");
  };

  const handleConfirmReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isResetConfirmed) return;
    setIsResetting(true);
    try {
      if (resetScope === "all") {
        await resetAllArcadeProgress(PROTOCOL_DRIFT_ADAPTER);
      } else {
        const gameTrophyIds = ARCADE_TROPHIES.filter(
          (trophy) => trophy.gameId === resetScope
        ).map((trophy) => trophy.id);
        await resetArcadeGameProgress(resetScope, {
          adapter: PROTOCOL_DRIFT_ADAPTER,
          trophyIds: gameTrophyIds,
        });
      }
      const msg =
        resetScope === "all"
          ? "All browser arcade progress has been reset."
          : `Saved progress for ${resetTargetLabel} has been reset.`;
      setStatusMessage(msg);
      setAnnouncement(msg);
      setIsResetModalOpen(false);
      setResetConfirmText("");
      toast.info("Progress reset", { description: msg });
    } catch {
      const msg = "Could not reset browser arcade progress.";
      setRestoreError(msg);
      setAnnouncement(msg);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-testid="arcade-data-panel"
      className="w-full my-12 rounded-3xl border border-zinc-800 bg-[#0d0e11] p-5 sm:p-8 shadow-2xl"
    >
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      {/* Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-zinc-800 pb-6">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-slate-300 text-xs font-mono font-semibold mb-3">
            <IconDatabase className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>LOCAL BROWSER STORAGE</span>
          </div>
          <h2
            id={headingId}
            className="text-2xl sm:text-3xl font-bold tracking-[-0.035em] text-[#f4f4f6]"
          >
            Your arcade data
          </h2>
          <p className="mt-2 text-sm text-zinc-400 leading-relaxed max-w-2xl">
            Export a local JSON backup, merge a backup without losing higher
            scores or unlocked trophies, or reset a single game or the full
            arcade. Everything stays in your browser with zero network calls.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs font-mono text-zinc-300 shrink-0">
          <span className="px-3 py-1.5 rounded-lg bg-[#13151a] border border-zinc-800">
            {trackedScoresCount} best{trackedScoresCount === 1 ? "" : "s"}
          </span>
          <span className="px-3 py-1.5 rounded-lg bg-[#13151a] border border-zinc-800">
            {unlockedTrophiesCount} troph
            {unlockedTrophiesCount === 1 ? "y" : "ies"}
          </span>
          <span className="px-3 py-1.5 rounded-lg bg-[#13151a] border border-zinc-800">
            {dailyDaysCount} daily day{dailyDaysCount === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      {/* Inline alerts */}
      {restoreError && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200"
        >
          <IconAlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <p className="min-w-0 break-words flex-1">{restoreError}</p>
          <button
            type="button"
            onClick={() => setRestoreError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded-md text-rose-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusMessage && !restoreError && (
        <div
          role="status"
          className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 text-sm text-emerald-200"
        >
          <IconCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <p className="min-w-0 break-words flex-1">{statusMessage}</p>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss status message"
            className="p-1 rounded-md text-emerald-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Three action cards */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Download backup */}
        <div className="min-w-0 flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-[#13151a] p-5">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#f4f4f6] flex items-center gap-2">
              <IconDownload className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Download backup</span>
            </h3>
            <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
              Exports a checksum-verified JSON file with high scores, trophies,
              daily streaks, game save slots, and Protocol Drift autosave.
              Device layout settings are excluded.
            </p>
            <label
              htmlFor={ghostsCheckboxId}
              className="mt-4 flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer min-h-11 py-1.5"
            >
              <input
                id={ghostsCheckboxId}
                type="checkbox"
                checked={includeGarminGhosts}
                onChange={(event) =>
                  setIncludeGarminGhosts(event.target.checked)
                }
                className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-900 text-emerald-500 focus:ring-2 focus:ring-emerald-400 shrink-0"
              />
              <span className="min-w-0 leading-snug">
                Include Garmin Virtual Partner ghosts
              </span>
            </label>
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            disabled={isExporting}
            className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-2.5 text-sm font-mono font-semibold text-emerald-200 hover:bg-emerald-500/25 active:scale-[0.98] transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <IconDownload className="w-4 h-4 shrink-0" />
            <span>{isExporting ? "Exporting..." : "Download backup"}</span>
          </button>
        </div>

        {/* 2. Restore backup */}
        <div className="min-w-0 flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-[#13151a] p-5">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#f4f4f6] flex items-center gap-2">
              <IconUpload className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Restore backup</span>
            </h3>
            <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
              Validates the JSON schema and checksum before changing anything.
              Shows exact score gains and new trophies, and lets you resolve any
              conflicting save slot.
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) => void handleFileSelected(event)}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="arcade-backup-file-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500/15 border border-amber-500/40 px-4 py-2.5 text-sm font-mono font-semibold text-amber-200 hover:bg-amber-500/25 active:scale-[0.98] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <IconUpload className="w-4 h-4 shrink-0" />
              <span>Restore from file</span>
            </button>
          </div>
        </div>

        {/* 3. Reset progress */}
        <div className="min-w-0 flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-[#13151a] p-5">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#f4f4f6] flex items-center gap-2">
              <IconTrash className="w-4 h-4 text-rose-400 shrink-0" />
              <span>Reset progress</span>
            </h3>
            <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
              Clear one game or wipe all browser arcade data. Requires typing a
              confirmation phrase before anything is deleted.
            </p>
            <div className="mt-3">
              <label
                htmlFor={resetSelectId}
                className="block text-xs font-mono text-zinc-400 mb-1.5"
              >
                Reset scope
              </label>
              <select
                id={resetSelectId}
                value={resetScope}
                onChange={(event) => setResetScope(event.target.value)}
                className="w-full min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
              >
                <option value="all">All arcade data (12 games)</option>
                {catalogGames.map((game) => (
                  <option key={game.slug} value={game.slug}>
                    {game.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            onClick={openResetModal}
            className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500/10 border border-rose-500/40 px-4 py-2.5 text-sm font-mono font-semibold text-rose-200 hover:bg-rose-500/20 active:scale-[0.98] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            <IconTrash className="w-4 h-4 shrink-0" />
            <span>Reset progress</span>
          </button>
        </div>
      </div>

      {/* Restore Preview Modal */}
      <ModalContainer
        isOpen={Boolean(pendingBackup && restorePreview)}
        onClose={closeRestoreModal}
        titleId={restoreModalTitleId}
        ariaDescribedBy={restoreModalDescId}
        maxWidth="max-w-xl"
      >
        {pendingBackup && restorePreview && (
          <div className="p-5 sm:p-6 flex flex-col gap-5 min-w-0">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-300 mb-1">
                  <IconShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Schema &amp; checksum verified</span>
                </div>
                <h3
                  id={restoreModalTitleId}
                  className="text-lg font-bold text-[#f4f4f6]"
                >
                  Review backup restore
                </h3>
                <p
                  id={restoreModalDescId}
                  className="mt-1 text-xs font-mono text-zinc-400 break-words"
                >
                  Exported {formatIsoDate(restorePreview.exportedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeRestoreModal}
                aria-label="Close restore preview"
                className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 shrink-0"
              >
                <IconX className="w-5 h-5" />
              </button>
            </div>

            {/* Summary counts */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="rounded-xl border border-zinc-800 bg-[#13151a] p-3 min-w-0">
                <div className="text-zinc-400">Score gains</div>
                <div className="mt-1 text-lg font-bold text-emerald-300">
                  {restorePreview.scoreGains.length}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#13151a] p-3 min-w-0">
                <div className="text-zinc-400">New trophies</div>
                <div className="mt-1 text-lg font-bold text-amber-300">
                  {restorePreview.newTrophies.length}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#13151a] p-3 min-w-0">
                <div className="text-zinc-400">Daily days</div>
                <div className="mt-1 text-lg font-bold text-slate-200">
                  +{restorePreview.dailyGains.newDaysCount}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#13151a] p-3 min-w-0">
                <div className="text-zinc-400">Game profiles</div>
                <div className="mt-1 text-lg font-bold text-sky-300">
                  {restorePreview.profileSliceChanges.length}
                </div>
              </div>
            </div>

            {/* Score gains list */}
            {restorePreview.scoreGains.length > 0 && (
              <div className="min-w-0">
                <h4 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-2">
                  High score upgrades
                </h4>
                <ul className="space-y-1.5 text-xs">
                  {restorePreview.scoreGains.map((gain) => (
                    <li
                      key={gain.gameId}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#13151a] border border-zinc-800 px-3 py-2"
                    >
                      <span className="text-zinc-200 truncate">
                        {formatGameName(gain.gameId)}
                      </span>
                      <span className="font-mono text-emerald-300 shrink-0">
                        {gain.localScore.toLocaleString()} -&gt;{" "}
                        {gain.mergedScore.toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {restorePreview.localHigherScoresCount > 0 && (
              <p className="text-xs text-zinc-400">
                {restorePreview.localHigherScoresCount} local best score
                {restorePreview.localHigherScoresCount === 1 ? "" : "s"} higher
                than the backup will be kept unchanged.
              </p>
            )}

            {/* New trophies list */}
            {restorePreview.newTrophies.length > 0 && (
              <div className="min-w-0">
                <h4 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-2">
                  New trophies
                </h4>
                <ul className="flex flex-wrap gap-2 text-xs">
                  {restorePreview.newTrophies.map((trophy) => (
                    <li
                      key={trophy.trophyId}
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-200"
                    >
                      {formatTrophyTitle(trophy.trophyId)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Per-game profile progress updates */}
            {restorePreview.profileSliceChanges.length > 0 && (
              <div className="min-w-0">
                <h4 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-2">
                  Game profile progress updates
                </h4>
                <ul className="space-y-1.5 text-xs">
                  {Array.from(
                    restorePreview.profileSliceChanges.reduce(
                      (grouped, change) => {
                        const existing = grouped.get(change.gameSlug) ?? [];
                        existing.push(change.label);
                        grouped.set(change.gameSlug, existing);
                        return grouped;
                      },
                      new Map<string, string[]>()
                    )
                  ).map(([gameSlug, labels]) => (
                    <li
                      key={gameSlug}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg border border-zinc-800 bg-[#13151a] px-3 py-2 text-zinc-300"
                    >
                      <span className="font-semibold text-zinc-100">
                        {formatGameName(gameSlug)}
                      </span>
                      <span className="font-mono text-sky-300 sm:text-right">
                        {labels.join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* New save slots */}
            {restorePreview.newSaves.length > 0 && (
              <div className="min-w-0">
                <h4 className="text-xs font-mono uppercase tracking-wider text-zinc-400 mb-2">
                  Saves to add
                </h4>
                <ul className="space-y-1.5 text-xs">
                  {restorePreview.newSaves.map((slot) => (
                    <li
                      key={slot.slotId}
                      className="rounded-lg border border-zinc-800 bg-[#13151a] px-3 py-2 text-zinc-300"
                    >
                      <span className="font-semibold text-zinc-100">
                        {slot.label}:
                      </span>{" "}
                      <span className="font-mono">{slot.backupSummary}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Save slot conflicts */}
            {restorePreview.saveConflicts.length > 0 && (
              <div className="min-w-0 space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-amber-300">
                  Conflicting save slots ({restorePreview.saveConflicts.length})
                </h4>
                {restorePreview.saveConflicts.map((conflict) => {
                  const selected =
                    conflictChoices[conflict.slotId] ?? "keep-local";
                  return (
                    <fieldset
                      key={conflict.slotId}
                      className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-3.5 min-w-0"
                    >
                      <legend className="px-1 text-xs font-semibold text-amber-200">
                        {conflict.label}
                      </legend>
                      <div className="mt-2 space-y-2 text-xs">
                        <label className="flex items-start gap-2.5 cursor-pointer min-h-10 py-1">
                          <input
                            type="radio"
                            name={`conflict-${conflict.slotId}`}
                            value="keep-local"
                            checked={selected === "keep-local"}
                            onChange={() =>
                              setConflictChoices((prev) => ({
                                ...prev,
                                [conflict.slotId]: "keep-local",
                              }))
                            }
                            className="mt-0.5 h-4 w-4 shrink-0"
                          />
                          <span className="min-w-0 text-zinc-200">
                            <strong className="font-semibold">
                              Keep local copy
                            </strong>{" "}
                            <span className="font-mono text-zinc-400">
                              ({conflict.localSummary})
                            </span>
                          </span>
                        </label>
                        <label className="flex items-start gap-2.5 cursor-pointer min-h-10 py-1">
                          <input
                            type="radio"
                            name={`conflict-${conflict.slotId}`}
                            value="use-backup"
                            checked={selected === "use-backup"}
                            onChange={() =>
                              setConflictChoices((prev) => ({
                                ...prev,
                                [conflict.slotId]: "use-backup",
                              }))
                            }
                            className="mt-0.5 h-4 w-4 shrink-0"
                          />
                          <span className="min-w-0 text-zinc-200">
                            <strong className="font-semibold">
                              Use backup copy
                            </strong>{" "}
                            <span className="font-mono text-zinc-400">
                              ({conflict.backupSummary})
                            </span>
                          </span>
                        </label>
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            )}

            {/* Garmin ghosts summary */}
            {restorePreview.garminGhosts.includedInBackup && (
              <p className="text-xs font-mono text-zinc-400">
                Garmin ghosts in backup:{" "}
                {restorePreview.garminGhosts.backupCount} (
                {restorePreview.garminGhosts.newOrFasterCount} new or faster).
              </p>
            )}

            {!restorePreview.hasChanges && (
              <p className="text-xs text-zinc-400 rounded-xl border border-zinc-800 bg-[#13151a] p-3">
                This browser already has all scores, trophies, profile progress,
                and saves from this backup.
              </p>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 border-t border-zinc-800 pt-4">
              <button
                type="button"
                onClick={closeRestoreModal}
                disabled={isRestoring}
                className="w-full sm:w-auto min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-mono text-zinc-200 hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleApplyRestore()}
                disabled={isRestoring}
                className="w-full sm:w-auto min-h-11 rounded-xl bg-emerald-500/20 border border-emerald-500/50 px-4 py-2 text-sm font-mono font-semibold text-emerald-100 hover:bg-emerald-500/30 active:scale-[0.98] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {isRestoring ? "Restoring..." : "Apply restore"}
              </button>
            </div>
          </div>
        )}
      </ModalContainer>

      {/* Reset Confirmation Modal */}
      <ModalContainer
        isOpen={isResetModalOpen}
        onClose={closeResetModal}
        titleId={resetModalTitleId}
        ariaDescribedBy={resetModalDescId}
        initialFocusRef={resetConfirmInputRef}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(event) => void handleConfirmReset(event)}
          className="p-5 sm:p-6 flex flex-col gap-4 min-w-0"
        >
          <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-mono text-rose-300 mb-1">
                <IconAlertTriangle className="w-4 h-4 shrink-0" />
                <span>Permanent browser reset</span>
              </div>
              <h3
                id={resetModalTitleId}
                className="text-lg font-bold text-[#f4f4f6]"
              >
                Reset {resetTargetLabel}?
              </h3>
            </div>
            <button
              type="button"
              onClick={closeResetModal}
              aria-label="Close reset dialog"
              className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 shrink-0"
            >
              <IconX className="w-5 h-5" />
            </button>
          </div>

          <p
            id={resetModalDescId}
            className="text-sm text-zinc-300 leading-relaxed"
          >
            {resetScope === "all"
              ? "This clears all browser high scores, unlocked trophies, Arcade Daily records, game save slots, Garmin ghosts, and any Protocol Drift autosave. Device settings stay untouched."
              : `This clears the saved best score, game-specific trophies, daily bests, and save slot for ${resetTargetLabel} in this browser.`}
          </p>

          <div>
            <label
              htmlFor={resetConfirmInputId}
              className="block text-xs font-mono text-zinc-300 mb-1.5"
            >
              Type{" "}
              <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-rose-300 font-bold">
                {expectedResetPhrase}
              </span>{" "}
              to confirm
            </label>
            <input
              ref={resetConfirmInputRef}
              id={resetConfirmInputId}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={resetConfirmText}
              onChange={(event) => setResetConfirmText(event.target.value)}
              placeholder={expectedResetPhrase}
              className="w-full min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 border-t border-zinc-800 pt-4">
            <button
              type="button"
              onClick={closeResetModal}
              disabled={isResetting}
              className="w-full sm:w-auto min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-mono text-zinc-200 hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isResetConfirmed}
              className="w-full sm:w-auto min-h-11 rounded-xl bg-rose-600/80 border border-rose-500 px-4 py-2 text-sm font-mono font-semibold text-white hover:bg-rose-600 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              {isResetting ? "Resetting..." : "Delete progress"}
            </button>
          </div>
        </form>
      </ModalContainer>
    </section>
  );
};
