"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  STUDY_ARM_TYPES,
  STUDY_BLINDING_SCHEMAS,
  STUDY_EPOCH_TYPES,
  STUDY_INTENT_TYPES,
  STUDY_PHASE_TYPES,
  StudyDesignError,
  addStudyArm,
  addStudyElement,
  addStudyEpoch,
  moveStudyArm,
  moveStudyElement,
  moveStudyEpoch,
  projectStudyDesignGrid,
  projectStudyMetadata,
  removeStudyArm,
  removeStudyElement,
  removeStudyEpoch,
  renameStudyArm,
  renameStudyElement,
  renameStudyEpoch,
  updateStudyMetadata,
} from "@/lib/study-workspace/design";
import { importUsdmStudy } from "@/lib/study-workspace/io";
import {
  applyStudyEdit,
  emptyStudyEditHistory,
  redoStudyEdit,
  undoStudyEdit,
} from "@/lib/study-workspace/ops";
import type {
  StudyDesignCellRef,
  StudyDesignGrid as Grid,
  StudyEdit,
  StudyEditHistory,
  StudyRepositoryRecord,
  StudyWorkspace,
} from "@/lib/study-workspace/types";
import { DEMO_STUDY_ID } from "@/lib/clinical-study-context";
import { downloadFile } from "@/lib/download";
import { DEMO_301_USDM } from "@/lib/study-data/presets";
import {
  StudyConflictModal,
  StudyRepositoryBar,
  type StudyConflictPromptState,
} from "@/components/clinical/StudyRepositoryBar";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { useStudyRepository } from "@/components/clinical/useStudyRepository";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import {
  STUDY_WORKSPACE_DRAFT_KEY,
  discardStudyWorkspaceDraft,
  dismissQuarantinedStudyWorkspaceDraft,
  loadStudyWorkspaceDraft,
  type QuarantinedStudyWorkspaceDraft,
  type StudyWorkspaceDraftRecord,
} from "./randomization-draft-storage";
import { InterventionsPanel } from "./InterventionsPanel";
import { useStudyWorkspaceDraft } from "./useStudyWorkspaceDraft";
import { TrialSchemaFigure } from "./TrialSchemaFigure";

async function openBuiltinFallback(): Promise<StudyWorkspace> {
  const result = await importUsdmStudy({
    document: DEMO_301_USDM,
  });
  if (result.status !== "ok") {
    throw new Error(`The reference study did not open: ${result.status}.`);
  }
  return result.workspace;
}

/** What the inspector is showing. */
type Selection =
  | { readonly kind: "arm"; readonly id: string }
  | { readonly kind: "epoch"; readonly id: string }
  | { readonly kind: "cell"; readonly ref: StudyDesignCellRef }
  | {
      readonly kind: "element";
      readonly id: string;
      readonly ref: StudyDesignCellRef;
    };

interface Session {
  readonly studyId: string;
  readonly baseRevisionId: string;
  readonly workspace: StudyWorkspace;
  readonly history: StudyEditHistory;
}

type PendingFailedSave =
  | {
      readonly kind: "revision";
      readonly studyId: string;
      readonly workspace: StudyWorkspace;
      readonly expectedRevisionId: string;
    }
  | {
      readonly kind: "force";
      readonly studyId: string;
      readonly workspace: StudyWorkspace;
    }
  | {
      readonly kind: "branch";
      readonly studyId: string;
      readonly workspace: StudyWorkspace;
      readonly expectedRevisionId: string;
    };

const STUDIO_SKELETON_TABS = [0, 1, 2, 3, 4] as const;

function isQuotaExceededError(caught: unknown): boolean {
  if (!caught || typeof caught !== "object") return false;
  const record = caught as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (
    record.name === "QuotaExceededError" ||
    record.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    record.code === "QUOTA_EXCEEDED"
  ) {
    return true;
  }
  if (record.code === 22 || record.code === 1014) {
    return true;
  }
  if (
    typeof record.message === "string" &&
    /quota\s*exceeded|storage\s*quota|not enough space/i.test(record.message)
  ) {
    return true;
  }
  return false;
}

function formatRepositorySaveError(caught: unknown): string {
  if (isQuotaExceededError(caught)) {
    return "Browser storage is full, so your latest edit could not be saved. Free up browser storage or remove unused studies, then select Retry save.";
  }
  return formatWorkbenchError(caught, {
    fallback:
      "Your latest edit could not be saved in this browser. Select Retry save to try again.",
  });
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (target.isContentEditable) return true;
  const attr = target.getAttribute("contenteditable");
  if (attr === "" || attr === "true" || attr === "plaintext-only") {
    return true;
  }
  return Boolean(
    target.closest(
      '[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'
    )
  );
}

const BUTTON =
  "min-h-12 rounded border border-white/[0.08] bg-[#0d0e11] px-3 py-1.5 text-sm text-[#f4f4f6] hover:border-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";
const COMPACT_TOOLBAR_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded border border-[var(--studio-border-default,rgba(255,255,255,0.12))] bg-[var(--studio-surface-card,#0d0e11)] px-2 text-xs font-medium text-[var(--studio-fg-primary,#f4f4f6)] transition-colors hover:border-[var(--studio-border-hover,#94a3b8)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring,#fbbf24)] disabled:cursor-not-allowed disabled:opacity-50 sm:px-3";
const FIELD =
  "min-h-12 min-w-0 max-w-full rounded border border-white/[0.08] bg-[#0d0e11] px-2 py-1.5 text-sm text-[#f4f4f6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400";
const MONO = "font-[family-name:var(--font-geist-mono)]";

const sameCell = (a: StudyDesignCellRef, b: StudyDesignCellRef) =>
  a.armId === b.armId && a.epochId === b.epochId;

/** Applies a reversible `StudyEdit` to the active workspace session. */
export type StudyApplyFn = (
  make: (workspace: StudyWorkspace) => StudyEdit
) => boolean;

/** Context passed from `StudyStudioShell` to active Studio view panels. */
interface StudyStudioShellContext {
  readonly studyId: string;
  readonly workspace: StudyWorkspace;
  readonly apply: StudyApplyFn;
  readonly resetKey: number;
  readonly clearError: () => void;
}

/**
 * Shared study workspace session shell: manages the browser repository, study
 * selector, Undo/Redo history, Revision indicator, draft recovery, and
 * cross-tab conflict modal for all views in Clinical Study Studio.
 */
export function StudyStudioShell({
  repository: customRepository,
  children,
}: {
  readonly repository?: StudyRepositoryClient;
  readonly children: (ctx: StudyStudioShellContext) => ReactNode;
}) {
  const { snapshot, repository } = useStudyRepository(customRepository);
  const [source, setSource] = useState<string>(DEMO_STUDY_ID);
  const [session, setSession] = useState<Session | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // A stored localStorage draft waiting for the person to restore or discard
  // when IndexedDB is unavailable.
  const [offer, setOffer] = useState<StudyWorkspaceDraftRecord | null>(null);
  const [quarantined, setQuarantined] =
    useState<QuarantinedStudyWorkspaceDraft | null>(null);
  const [baseWriteId, setBaseWriteId] = useState<string | null>(null);
  const [repoSaveNote, setRepoSaveNote] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingFailedSave, setPendingFailedSave] =
    useState<PendingFailedSave | null>(null);
  const [conflictPrompt, setConflictPrompt] =
    useState<StudyConflictPromptState | null>(null);
  const handledRemoteSeq = useRef(0);

  const loadRecordIntoSession = useCallback(
    (record: StudyRepositoryRecord, announceNote?: string) => {
      setSource(record.studyId);
      setSession({
        studyId: record.studyId,
        baseRevisionId: record.workspace.revision.id,
        workspace: record.workspace,
        history: emptyStudyEditHistory(),
      });
      setResetKey((n) => n + 1);
      setError(null);
      setSaveError(null);
      setPendingFailedSave(null);
      setConflictPrompt(null);
      setRepoSaveNote(null);
      setStatus(announceNote ?? `Opened ${record.workspace.usdm.study.name}.`);
    },
    []
  );

  const persistWorkspaceRevision = useCallback(
    (
      studyId: string,
      nextWorkspace: StudyWorkspace,
      expectedRevisionId: string
    ) => {
      void repository
        .saveWorkspace(studyId, nextWorkspace, {
          expectedRevisionId,
          draftBackedKey: STUDY_WORKSPACE_DRAFT_KEY,
        })
        .then((outcome) => {
          setPendingFailedSave(null);
          setSaveError(null);
          if (outcome.status === "conflict") {
            setConflictPrompt({
              studyId,
              expectedRevisionId: outcome.expectedRevisionId,
              currentRevisionId: outcome.currentRevisionId,
              latestRecord: outcome.latestRecord,
              localWorkspace: nextWorkspace,
            });
            setRepoSaveNote(null);
            return;
          }
          setSession((prev) =>
            prev && prev.studyId === studyId
              ? {
                  ...prev,
                  baseRevisionId: outcome.record.workspace.revision.id,
                }
              : prev
          );
          if (repository.getSnapshot().persistence === "indexeddb") {
            setRepoSaveNote("Draft saved in this browser.");
          }
        })
        .catch((caught: unknown) => {
          setPendingFailedSave({
            kind: "revision",
            studyId,
            workspace: nextWorkspace,
            expectedRevisionId,
          });
          setSaveError(formatRepositorySaveError(caught));
          setRepoSaveNote(null);
        });
    },
    [repository]
  );

  const runForceKeepLocal = useCallback(
    (studyId: string, localWorkspace: StudyWorkspace) => {
      void repository
        .saveWorkspace(studyId, localWorkspace, { force: true })
        .then((outcome) => {
          if (outcome.status === "saved") {
            setPendingFailedSave(null);
            setSaveError(null);
            setSession((prev) =>
              prev && prev.studyId === studyId
                ? {
                    ...prev,
                    baseRevisionId: outcome.record.workspace.revision.id,
                  }
                : prev
            );
            setConflictPrompt(null);
            setRepoSaveNote("Draft saved in this browser.");
          }
        })
        .catch((caught: unknown) => {
          setPendingFailedSave({
            kind: "force",
            studyId,
            workspace: localWorkspace,
          });
          setConflictPrompt(null);
          setSaveError(formatRepositorySaveError(caught));
          setRepoSaveNote(null);
        });
    },
    [repository]
  );

  const runSaveAsBranch = useCallback(
    (
      studyId: string,
      localWorkspace: StudyWorkspace,
      expectedRevisionId: string
    ) => {
      void repository
        .branchConflictToNewStudy(studyId, localWorkspace, {
          note: `Branched in Study Studio from ${expectedRevisionId}`,
        })
        .then((branchedRecord) => {
          setPendingFailedSave(null);
          setSaveError(null);
          loadRecordIntoSession(
            branchedRecord,
            `Saved edits as branch ${branchedRecord.protocolCode} (${branchedRecord.workspace.revision.id}).`
          );
          if (repository.getSnapshot().persistence === "indexeddb") {
            setRepoSaveNote(
              `Branched to ${branchedRecord.protocolCode} (${branchedRecord.workspace.revision.id}).`
            );
          }
        })
        .catch((caught: unknown) => {
          setPendingFailedSave({
            kind: "branch",
            studyId,
            workspace: localWorkspace,
            expectedRevisionId,
          });
          setConflictPrompt(null);
          setSaveError(formatRepositorySaveError(caught));
          setRepoSaveNote(null);
        });
    },
    [loadRecordIntoSession, repository]
  );

  const retrySave = useCallback(() => {
    if (!pendingFailedSave) {
      if (session) {
        persistWorkspaceRevision(
          session.studyId,
          session.workspace,
          session.baseRevisionId
        );
      }
      return;
    }
    if (pendingFailedSave.kind === "revision") {
      persistWorkspaceRevision(
        pendingFailedSave.studyId,
        pendingFailedSave.workspace,
        pendingFailedSave.expectedRevisionId
      );
      return;
    }
    if (pendingFailedSave.kind === "force") {
      runForceKeepLocal(pendingFailedSave.studyId, pendingFailedSave.workspace);
      return;
    }
    runSaveAsBranch(
      pendingFailedSave.studyId,
      pendingFailedSave.workspace,
      pendingFailedSave.expectedRevisionId
    );
  }, [
    pendingFailedSave,
    persistWorkspaceRevision,
    runForceKeepLocal,
    runSaveAsBranch,
    session,
  ]);

  useEffect(() => {
    let live = true;
    void repository.initialize().then(async (readySnap) => {
      if (!live) return;

      // In volatile mode (e.g. environments without IndexedDB), inspect any
      // localStorage draft or quarantine record.
      const localDraft =
        readySnap.persistence === "memory" ? loadStudyWorkspaceDraft() : null;

      if (readySnap.quarantinedWorkspaceDraft) {
        setQuarantined(readySnap.quarantinedWorkspaceDraft);
      } else if (localDraft?.status === "quarantined") {
        setQuarantined(localDraft.entry);
      } else {
        // Also surface any still-quarantined legacy draft when IndexedDB is active.
        const postMigrationDraft = loadStudyWorkspaceDraft();
        if (postMigrationDraft.status === "quarantined") {
          setQuarantined(postMigrationDraft.entry);
        }
      }

      // If an unacknowledged localStorage draft is waiting in volatile mode,
      // keep the clean reference open until the user chooses Restore or Discard.
      if (localDraft?.status === "recovered") {
        const cleanRef = await openBuiltinFallback();
        if (!live) return;
        setSource(DEMO_STUDY_ID);
        setSession({
          studyId: DEMO_STUDY_ID,
          baseRevisionId: cleanRef.revision.id,
          workspace: cleanRef,
          history: emptyStudyEditHistory(),
        });
        setStatus(`Opened ${cleanRef.usdm.study.name}.`);
        setOffer(localDraft.record);
        return;
      }

      const targetId = readySnap.activeStudyId ?? DEMO_STUDY_ID;
      const record =
        readySnap.activeStudyId === null
          ? ((await repository.selectStudy(targetId)) ??
            (await repository.getRecord(targetId)))
          : await repository.getRecord(targetId);
      if (!live) return;
      if (record) {
        loadRecordIntoSession(record);
        return;
      }
      const fallback = await openBuiltinFallback();
      if (!live) return;
      setSource(DEMO_STUDY_ID);
      setSession({
        studyId: DEMO_STUDY_ID,
        baseRevisionId: fallback.revision.id,
        workspace: fallback,
        history: emptyStudyEditHistory(),
      });
      setStatus(`Opened ${fallback.usdm.study.name}.`);
    });
    return () => {
      live = false;
    };
  }, [loadRecordIntoSession, repository]);

  // Follow active-study switches made in other open tabs when this tab has no
  // unsaved local conflict.
  useEffect(() => {
    if (snapshot.remoteEventSeq === handledRemoteSeq.current) return;
    handledRemoteSeq.current = snapshot.remoteEventSeq;
    const remote = snapshot.lastRemoteEvent;
    if (!remote) return;
    if (
      (remote.type === "active-study-changed" ||
        remote.type === "study-imported" ||
        remote.type === "study-deleted") &&
      session &&
      session.history.undo.length === 0
    ) {
      const targetId =
        remote.type === "study-deleted"
          ? (remote.nextActiveStudyId ?? snapshot.activeStudyId)
          : remote.studyId;
      if (targetId && targetId !== session.studyId) {
        void repository.getRecord(targetId).then((record) => {
          if (record) {
            loadRecordIntoSession(
              record,
              `Switched to ${record.workspace.usdm.study.name} from another tab.`
            );
          }
        });
      }
    }
  }, [
    loadRecordIntoSession,
    repository,
    session,
    snapshot.activeStudyId,
    snapshot.lastRemoteEvent,
    snapshot.remoteEventSeq,
  ]);

  const ui = useMemo(() => ({ source }), [source]);

  const undo = useCallback(() => {
    if (!session || session.history.undo.length === 0) return;
    const note = session.history.undo.at(-1)?.note;
    const updated = undoStudyEdit(session.workspace, session.history);
    const expectedRevisionId = session.baseRevisionId;
    setSession({
      ...session,
      workspace: updated.workspace,
      history: updated.history,
    });
    persistWorkspaceRevision(
      session.studyId,
      updated.workspace,
      expectedRevisionId
    );
    setResetKey((n) => n + 1);
    setError(null);
    setStatus(`Undid: ${note}.`);
  }, [persistWorkspaceRevision, session]);

  const redo = useCallback(() => {
    if (!session || session.history.redo.length === 0) return;
    const note = session.history.redo.at(-1)?.note;
    const updated = redoStudyEdit(session.workspace, session.history);
    const expectedRevisionId = session.baseRevisionId;
    setSession({
      ...session,
      workspace: updated.workspace,
      history: updated.history,
    });
    persistWorkspaceRevision(
      session.studyId,
      updated.workspace,
      expectedRevisionId
    );
    setResetKey((n) => n + 1);
    setError(null);
    setStatus(`Redid: ${note}.`);
  }, [persistWorkspaceRevision, session]);

  useEffect(() => {
    if (!session || conflictPrompt) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      const hasPrimaryModifier = event.metaKey || event.ctrlKey;
      if (!hasPrimaryModifier) return;
      if (
        isEditableKeyboardTarget(event.target) ||
        isEditableKeyboardTarget(document.activeElement)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        if (session.history.undo.length === 0) return;
        event.preventDefault();
        undo();
        return;
      }
      if (
        (key === "z" && event.shiftKey) ||
        (event.ctrlKey && !event.metaKey && !event.shiftKey && key === "y")
      ) {
        if (session.history.redo.length === 0) return;
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [conflictPrompt, redo, session, undo]);

  if (!session) {
    return (
      <div role="status" aria-busy="true" className="@container space-y-3.5">
        <span className="sr-only">Opening the study…</span>
        <div
          aria-hidden="true"
          className="flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#13151a] px-3 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="block h-10 w-52 rounded bg-white/[0.06] motion-safe:animate-pulse" />
            <span className="block h-10 w-28 rounded bg-white/[0.04] motion-safe:animate-pulse" />
          </div>
          <div className="flex items-center gap-2">
            <span className="block h-10 w-16 rounded bg-white/[0.06] motion-safe:animate-pulse" />
            <span className="block h-10 w-16 rounded bg-white/[0.06] motion-safe:animate-pulse" />
          </div>
        </div>
        <div
          aria-hidden="true"
          className="grid grid-cols-2 gap-2 sm:grid-cols-5"
        >
          {STUDIO_SKELETON_TABS.map((slot) => (
            <div
              key={slot}
              className="min-h-11 rounded-md border border-white/[0.08] bg-[#13151a] px-3 py-2 motion-safe:animate-pulse"
            >
              <span className="block h-3.5 w-20 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
        <div
          aria-hidden="true"
          className="min-h-[28rem] space-y-4 rounded-lg border border-white/[0.08] bg-[#13151a]/80 p-4"
        >
          <div className="space-y-2 border-b border-white/[0.08] pb-3">
            <span className="block h-5 w-36 rounded bg-white/[0.08] motion-safe:animate-pulse" />
            <span className="block h-3.5 w-80 max-w-full rounded bg-white/[0.05] motion-safe:animate-pulse" />
          </div>
          <div className="grid gap-6 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="min-h-[18rem] rounded-lg border border-white/[0.08] bg-[#0d0e11] p-4 motion-safe:animate-pulse" />
            <div className="min-h-[18rem] rounded-lg border border-white/[0.08] bg-[#0d0e11] p-4 motion-safe:animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  const restore = (record: StudyWorkspaceDraftRecord) => {
    const restoredSource =
      typeof record.ui.source === "string" ? record.ui.source : DEMO_STUDY_ID;
    const targetStudyId =
      restoredSource === "blank" ? "blank-study" : restoredSource;
    setSession({
      studyId: targetStudyId,
      baseRevisionId: record.workspace.revision.id,
      workspace: record.workspace,
      history: emptyStudyEditHistory(),
    });
    setSource(restoredSource);
    setBaseWriteId(record.writeId);
    setResetKey((n) => n + 1);
    setSaveError(null);
    setPendingFailedSave(null);
    setOffer(null);
    setStatus(
      `Restored the draft of ${record.workspace.usdm.study.name} at ${record.workspace.revision.id}.`
    );
  };
  const discard = () => {
    discardStudyWorkspaceDraft();
    setBaseWriteId(null);
    setOffer(null);
    setStatus("Discarded the saved draft.");
  };

  const apply = (make: (workspace: StudyWorkspace) => StudyEdit) => {
    try {
      const edit = make(session.workspace);
      const updated = applyStudyEdit(session.workspace, session.history, edit);
      const expectedRevisionId = session.baseRevisionId;
      setSession({
        ...session,
        workspace: updated.workspace,
        history: updated.history,
      });
      persistWorkspaceRevision(
        session.studyId,
        updated.workspace,
        expectedRevisionId
      );
      setError(null);
      setStatus(`${edit.note}.`);
      return true;
    } catch (caught) {
      if (!(caught instanceof StudyDesignError)) throw caught;
      setError(caught.message);
      return false;
    }
  };

  return (
    <div className="@container space-y-2.5">
      <StudyRepositoryBar
        repository={repository}
        currentStudyId={session.studyId}
        currentRevisionId={session.workspace.revision.id}
        compact
        showStudySelect
        showStudioLinks={false}
        onSelectStudy={(record) => loadRecordIntoSession(record)}
        onReloadLatest={(record) =>
          loadRecordIntoSession(
            record,
            `Reloaded ${record.workspace.usdm.study.name} at ${record.workspace.revision.id}.`
          )
        }
        trailingActions={
          <>
            <button
              type="button"
              className={COMPACT_TOOLBAR_BUTTON}
              onClick={undo}
              disabled={session.history.undo.length === 0}
              aria-keyshortcuts="Control+Z Meta+Z"
            >
              Undo
            </button>
            <button
              type="button"
              className={COMPACT_TOOLBAR_BUTTON}
              onClick={redo}
              disabled={session.history.redo.length === 0}
              aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
            >
              Redo
            </button>
            <span className="sr-only">
              Revision {session.workspace.revision.id}
            </span>
          </>
        }
      />

      {offer && (
        <DraftOffer record={offer} onRestore={restore} onDiscard={discard} />
      )}
      {quarantined && (
        <QuarantineNotice
          entry={quarantined}
          onDone={() => {
            repository.dismissQuarantinedDraft();
            setQuarantined(null);
          }}
        />
      )}
      {snapshot.persistence === "indexeddb" ? (
        <p className="min-w-0 text-xs text-slate-400">
          {repoSaveNote ?? "Edits are saved in this browser as you work."}
        </p>
      ) : (
        <DraftAutosave
          workspace={session.workspace}
          ui={ui}
          baseWriteId={baseWriteId}
          // Only the person's edits are saved, and never over an offered draft.
          enabled={
            !offer &&
            session.history.undo.length + session.history.redo.length > 0
          }
        />
      )}

      <StudyConflictModal
        conflict={conflictPrompt}
        onLoadLatest={(latest) => {
          if (latest) {
            loadRecordIntoSession(
              latest,
              `Loaded ${latest.workspace.revision.id} from shared repository.`
            );
          } else {
            setConflictPrompt(null);
          }
        }}
        onForceKeepLocal={() => {
          if (!conflictPrompt?.localWorkspace) return;
          runForceKeepLocal(
            conflictPrompt.studyId,
            conflictPrompt.localWorkspace
          );
        }}
        onSaveAsBranch={() => {
          if (!conflictPrompt?.localWorkspace) return;
          runSaveAsBranch(
            conflictPrompt.studyId,
            conflictPrompt.localWorkspace,
            conflictPrompt.expectedRevisionId
          );
        }}
        onClose={() => setConflictPrompt(null)}
      />

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {saveError && (
        <WorkbenchErrorBanner
          message={saveError}
          onRetry={retrySave}
          retryLabel="Retry save"
          className="my-1"
        />
      )}
      {error && (
        <p
          role="alert"
          className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200"
        >
          {error}
        </p>
      )}

      {children({
        studyId: session.studyId,
        workspace: session.workspace,
        apply,
        resetKey,
        clearError: () => {
          setError(null);
        },
      })}
    </div>
  );
}

/**
 * The Design view panel: arms-by-epochs grid, keyboard inspector, arm/epoch
 * creation forms, findings, interventions, and trial schema figure.
 */
export function StudyDesignPanel({
  workspace,
  apply,
}: {
  readonly workspace: StudyWorkspace;
  readonly apply: StudyApplyFn;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const grid = projectStudyDesignGrid(workspace);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
        <GridTable grid={grid} selection={selection} onSelect={setSelection} />
        <Inspector
          key={`${workspace.revision.id}:${JSON.stringify(selection)}`}
          workspace={workspace}
          grid={grid}
          selection={selection}
          onSelect={setSelection}
          apply={apply}
        />
      </div>

      <AddForms apply={apply} />
      <Findings grid={grid} />
      <InterventionsPanel workspace={workspace} grid={grid} apply={apply} />
      <section aria-labelledby="trial-schema" className="min-w-0">
        <h3 id="trial-schema" className="mb-3 font-semibold">
          Trial schema
        </h3>
        <TrialSchemaFigure grid={grid} />
      </section>
    </div>
  );
}

function DraftOffer({
  record,
  onRestore,
  onDiscard,
}: {
  readonly record: StudyWorkspaceDraftRecord;
  readonly onRestore: (record: StudyWorkspaceDraftRecord) => void;
  readonly onDiscard: () => void;
}) {
  const plans = record.workspace.randomizationPlans.length;
  return (
    <section
      aria-labelledby="draft-offer"
      className="space-y-3 rounded border border-white/[0.08] bg-[#13151a] px-4 py-3 text-sm"
    >
      <h3 id="draft-offer" className="font-semibold text-[#f4f4f6]">
        A saved draft is in this browser
      </h3>
      <p className="text-slate-300">
        {record.workspace.usdm.study.name} at revision{" "}
        <span className={MONO}>{record.workspace.revision.id}</span>
        {plans > 0 &&
          `, with ${plans} randomization plan${plans === 1 ? "" : "s"}`}
        {record.savedAt && (
          <>
            , saved{" "}
            <time dateTime={record.savedAt}>
              {new Date(record.savedAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
          </>
        )}
        . It is not changed until you choose.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={BUTTON}
          onClick={() => onRestore(record)}
        >
          Restore draft
        </button>
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          onClick={onDiscard}
        >
          Discard draft
        </button>
      </div>
    </section>
  );
}

function QuarantineNotice({
  entry,
  onDone,
}: {
  readonly entry: QuarantinedStudyWorkspaceDraft;
  readonly onDone: () => void;
}) {
  const download = () => {
    downloadFile(entry.raw, `study-draft-${entry.id}.json`, {
      mimeType: "application/json",
    });
  };
  const dismiss = () => {
    dismissQuarantinedStudyWorkspaceDraft(entry.id);
    onDone();
  };
  return (
    <section
      role="alert"
      className="space-y-3 rounded border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
    >
      <p>
        A saved draft could not be opened (
        <span className={MONO}>{entry.problem}</span>). Its original text was
        set aside; download it before you dismiss it.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          onClick={download}
        >
          Download unreadable draft
        </button>
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          onClick={dismiss}
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}

function DraftAutosave({
  workspace,
  ui,
  baseWriteId,
  enabled,
}: {
  readonly workspace: StudyWorkspace;
  readonly ui: Readonly<Record<string, unknown>>;
  readonly baseWriteId: string | null;
  readonly enabled: boolean;
}) {
  const draft = useStudyWorkspaceDraft(workspace, ui, {
    baseWriteId,
    enabled,
  });
  const text = {
    idle: "Edits are saved in this browser as you work.",
    saving: "Saving draft…",
    saved: "Draft saved in this browser.",
    unavailable: draft.errorMessage,
    error: draft.errorMessage,
    conflict: "Another tab saved a different draft, so this one was not saved.",
  }[draft.status];
  const problem =
    draft.status === "error" ||
    draft.status === "unavailable" ||
    draft.status === "conflict";
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <p
        className={`min-w-0 ${problem ? "text-amber-200" : "text-slate-400"}`}
        role={problem ? "alert" : undefined}
      >
        {text}
      </p>
      {draft.status === "conflict" && (
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          onClick={draft.keepMine}
        >
          Keep this tab&apos;s draft
        </button>
      )}
      {problem && (
        <button
          type="button"
          className={`${BUTTON} min-w-12`}
          onClick={draft.downloadDraft}
        >
          Download workspace
        </button>
      )}
    </div>
  );
}

function isSelected(selection: Selection | null, target: Selection): boolean {
  if (!selection || selection.kind !== target.kind) return false;
  if (selection.kind === "cell" && target.kind === "cell") {
    return sameCell(selection.ref, target.ref);
  }
  return "id" in selection && "id" in target && selection.id === target.id;
}

function GridTable({
  grid,
  selection,
  onSelect,
}: {
  readonly grid: Grid;
  readonly selection: Selection | null;
  readonly onSelect: (selection: Selection) => void;
}) {
  const pick = (target: Selection) => ({
    "aria-pressed": isSelected(selection, target),
    onClick: () => onSelect(target),
  });
  if (grid.arms.length === 0 && grid.epochs.length === 0) {
    return (
      <p className="min-w-0 text-sm text-slate-400">
        This design has no arms or epochs yet. Add them below.
      </p>
    );
  }
  return (
    <div className="min-w-0 overflow-x-auto rounded-lg border border-white/[0.08]">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">
          Study design: arms by epochs. Select an arm, epoch or cell to edit it.
        </caption>
        <thead>
          <tr>
            <td className="border-b border-white/[0.08] p-2" />
            {grid.epochs.map((epoch) => (
              <th
                key={epoch.id}
                scope="col"
                className="border-b border-white/[0.08] p-2 align-bottom"
              >
                <button
                  type="button"
                  className={`${BUTTON} w-full text-left aria-pressed:border-amber-400`}
                  {...pick({ kind: "epoch", id: epoch.id })}
                >
                  <span className="block font-semibold">{epoch.name}</span>
                  <span className={`${MONO} block text-xs text-slate-400`}>
                    {epoch.type?.decode ?? "No type"}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((row) => (
            <tr key={row.arm.id}>
              <th scope="row" className="border-t border-white/[0.08] p-2">
                <button
                  type="button"
                  className={`${BUTTON} w-full text-left aria-pressed:border-amber-400`}
                  {...pick({ kind: "arm", id: row.arm.id })}
                >
                  <span className="block font-semibold">{row.arm.name}</span>
                  <span className={`${MONO} block text-xs text-slate-400`}>
                    {row.arm.type?.decode ?? "No type"}
                  </span>
                </button>
              </th>
              {row.cells.map((cell, index) => {
                const epoch = grid.epochs[index];
                const label = `${row.arm.name}, ${epoch.name}: ${
                  cell.cellId === null
                    ? "no cell"
                    : cell.elements.length === 0
                      ? "no elements"
                      : cell.elements.map((element) => element.name).join(", ")
                }`;
                return (
                  <td
                    key={cell.epochId}
                    className="border-t border-white/[0.08] p-2 align-top"
                  >
                    <button
                      type="button"
                      aria-label={label}
                      className={`${BUTTON} w-full text-left aria-pressed:border-amber-400`}
                      {...pick({
                        kind: "cell",
                        ref: { armId: cell.armId, epochId: cell.epochId },
                      })}
                    >
                      {cell.cellId === null ? (
                        <span className="text-amber-300">No cell</span>
                      ) : cell.elements.length === 0 ? (
                        <span className="text-slate-400">Empty</span>
                      ) : (
                        <span className="flex flex-col gap-1">
                          {cell.elements.map((element) => (
                            <span key={element.id} className="break-words">
                              {element.name}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Apply = (make: (workspace: StudyWorkspace) => StudyEdit) => boolean;

function NameForm({
  label,
  initial,
  submitLabel,
  onSubmit,
}: {
  readonly label: string;
  readonly initial: string;
  readonly submitLabel: string;
  /** Returns true when the edit applied; an empty start clears the field then. */
  readonly onSubmit: (name: string) => boolean;
}) {
  const [name, setName] = useState(initial);
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (onSubmit(name) && initial === "") setName("");
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label
        htmlFor={id}
        className="flex min-w-0 flex-1 flex-col gap-1 text-sm"
      >
        {label}
        <input
          id={id}
          className={FIELD}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button type="submit" className={`${BUTTON} min-w-12`}>
        {submitLabel}
      </button>
    </form>
  );
}

function StudyMetadataInspector({
  workspace,
  apply,
  className,
}: {
  readonly workspace: StudyWorkspace;
  readonly apply: Apply;
  readonly className: string;
}) {
  const meta = projectStudyMetadata(workspace);
  const [protocolId, setProtocolId] = useState(meta.protocolId);
  const [studyName, setStudyName] = useState(meta.studyName);
  const [phaseCode, setPhaseCode] = useState(meta.phase?.code ?? "");
  const [blindingCode, setBlindingCode] = useState(meta.blinding?.code ?? "");
  const [intentCodes, setIntentCodes] = useState<readonly string[]>(
    meta.intents.map((term) => term.code)
  );
  const nameFieldId = useId();
  const phaseFieldId = useId();
  const blindingFieldId = useId();
  const intentLegendId = useId();

  const blindingOptions = useMemo(() => {
    if (
      meta.blinding &&
      !STUDY_BLINDING_SCHEMAS.some((term) => term.code === meta.blinding?.code)
    ) {
      return [meta.blinding, ...STUDY_BLINDING_SCHEMAS];
    }
    return STUDY_BLINDING_SCHEMAS;
  }, [meta.blinding]);

  const intentOptions = useMemo(
    () => [
      ...meta.intents.filter(
        (term) => !STUDY_INTENT_TYPES.some((known) => known.code === term.code)
      ),
      ...STUDY_INTENT_TYPES,
    ],
    [meta.intents]
  );

  const toggleIntent = (code: string, checked: boolean) => {
    setIntentCodes((current) =>
      checked
        ? intentOptions
            .map((term) => term.code)
            .filter((known) => known === code || current.includes(known))
        : current.filter((known) => known !== code)
    );
  };

  const phaseOptions = useMemo(() => {
    if (
      meta.phase &&
      !STUDY_PHASE_TYPES.some((term) => term.code === meta.phase?.code)
    ) {
      return [meta.phase, ...STUDY_PHASE_TYPES];
    }
    return STUDY_PHASE_TYPES;
  }, [meta.phase]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    apply((w) =>
      updateStudyMetadata(w, {
        protocolId,
        studyName,
        phaseCode: phaseCode || null,
        ...(meta.interventional
          ? { blindingCode: blindingCode || null, intentCodes }
          : {}),
      })
    );
  };

  return (
    <section aria-label="Study metadata" className={className}>
      <div className="space-y-1">
        <h3 className="font-semibold">Study metadata</h3>
        <p className="text-xs text-slate-400">
          Select an arm, an epoch, or a cell to inspect it, or edit protocol
          metadata here.
        </p>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <label
          htmlFor="study-metadata-protocol-id"
          className="flex min-w-0 flex-col gap-1 text-sm text-slate-300"
        >
          Protocol ID
          <input
            id="study-metadata-protocol-id"
            className={FIELD}
            value={protocolId}
            onChange={(event) => setProtocolId(event.target.value)}
          />
        </label>
        <label
          htmlFor={nameFieldId}
          className="flex min-w-0 flex-col gap-1 text-sm text-slate-300"
        >
          Study name
          <input
            id={nameFieldId}
            className={FIELD}
            value={studyName}
            onChange={(event) => setStudyName(event.target.value)}
          />
        </label>
        <label
          htmlFor={phaseFieldId}
          className="flex min-w-0 flex-col gap-1 text-sm text-slate-300"
        >
          Phase
          <select
            id={phaseFieldId}
            className={FIELD}
            value={phaseCode}
            onChange={(event) => setPhaseCode(event.target.value)}
          >
            <option value="">Not specified</option>
            {phaseOptions.map((term) => (
              <option key={term.code} value={term.code}>
                {term.decode} ({term.code})
              </option>
            ))}
          </select>
        </label>
        {meta.interventional ? (
          <>
            <label
              htmlFor={blindingFieldId}
              className="flex min-w-0 flex-col gap-1 text-sm text-slate-300"
            >
              Masking
              <select
                id={blindingFieldId}
                className={FIELD}
                value={blindingCode}
                onChange={(event) => setBlindingCode(event.target.value)}
              >
                <option value="">Not specified</option>
                {blindingOptions.map((term) => (
                  <option key={term.code} value={term.code}>
                    {term.decode} ({term.code})
                  </option>
                ))}
              </select>
            </label>
            <fieldset
              aria-labelledby={intentLegendId}
              className="min-w-0 space-y-1 text-sm text-slate-300"
            >
              <legend id={intentLegendId}>Trial intent</legend>
              <div className="grid min-w-0 gap-2 @sm:grid-cols-2">
                {intentOptions.map((term) => (
                  <label
                    key={term.code}
                    className="flex min-h-6 min-w-0 items-center gap-2 text-xs text-slate-300"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0"
                      checked={intentCodes.includes(term.code)}
                      onChange={(event) =>
                        toggleIntent(term.code, event.target.checked)
                      }
                    />
                    <span className="min-w-0">
                      {term.decode}{" "}
                      <span className="font-mono text-slate-400">
                        ({term.code})
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        ) : null}
        <button type="submit" className={`${BUTTON} min-w-12`}>
          Save metadata
        </button>
      </form>
    </section>
  );
}

function Inspector({
  workspace,
  grid,
  selection,
  onSelect,
  apply,
}: {
  readonly workspace: StudyWorkspace;
  readonly grid: Grid;
  readonly selection: Selection | null;
  readonly onSelect: (selection: Selection | null) => void;
  readonly apply: Apply;
}) {
  const panel =
    "min-w-0 space-y-4 rounded-lg border border-white/[0.08] bg-[#13151a] p-4";
  if (!selection) {
    return (
      <StudyMetadataInspector
        workspace={workspace}
        apply={apply}
        className={panel}
      />
    );
  }

  if (selection.kind === "arm") {
    const index = grid.arms.findIndex((arm) => arm.id === selection.id);
    const arm = grid.arms[index];
    if (!arm) return null;
    return (
      <section aria-label={`Edit arm ${arm.name}`} className={panel}>
        <h3 className="font-semibold">Arm: {arm.name}</h3>
        <dl className={`${MONO} space-y-1 text-xs text-slate-400`}>
          <div>
            <dt className="inline">Type: </dt>
            <dd className="inline">
              {arm.type ? `${arm.type.decode} (${arm.type.code})` : "None"}
            </dd>
          </div>
          <div>
            <dt className="inline">Data origin: </dt>
            <dd className="inline">
              {arm.dataOrigin
                ? `${arm.dataOrigin.decode} (${arm.dataOrigin.code})`
                : "None"}
            </dd>
          </div>
        </dl>
        <NameForm
          label="Arm name"
          initial={arm.name}
          submitLabel="Rename"
          onSubmit={(name) => apply((w) => renameStudyArm(w, arm.id, name))}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={index === 0}
            onClick={() => apply((w) => moveStudyArm(w, arm.id, index - 1))}
          >
            Move up
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={index === grid.arms.length - 1}
            onClick={() => apply((w) => moveStudyArm(w, arm.id, index + 1))}
          >
            Move down
          </button>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              if (apply((w) => removeStudyArm(w, arm.id))) onSelect(null);
            }}
          >
            Remove arm
          </button>
          <button
            type="button"
            className={`${BUTTON} min-w-12`}
            onClick={() => onSelect(null)}
          >
            Study metadata
          </button>
        </div>
      </section>
    );
  }

  if (selection.kind === "epoch") {
    const index = grid.epochs.findIndex((epoch) => epoch.id === selection.id);
    const epoch = grid.epochs[index];
    if (!epoch) return null;
    return (
      <section aria-label={`Edit epoch ${epoch.name}`} className={panel}>
        <h3 className="font-semibold">Epoch: {epoch.name}</h3>
        <p className={`${MONO} text-xs text-slate-400`}>
          Type:{" "}
          {epoch.type ? `${epoch.type.decode} (${epoch.type.code})` : "None"}
        </p>
        <NameForm
          label="Epoch name"
          initial={epoch.name}
          submitLabel="Rename"
          onSubmit={(name) => apply((w) => renameStudyEpoch(w, epoch.id, name))}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={index === 0}
            onClick={() => apply((w) => moveStudyEpoch(w, epoch.id, index - 1))}
          >
            Move earlier
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={index === grid.epochs.length - 1}
            onClick={() => apply((w) => moveStudyEpoch(w, epoch.id, index + 1))}
          >
            Move later
          </button>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              if (apply((w) => removeStudyEpoch(w, epoch.id))) onSelect(null);
            }}
          >
            Remove epoch
          </button>
          <button
            type="button"
            className={`${BUTTON} min-w-12`}
            onClick={() => onSelect(null)}
          >
            Study metadata
          </button>
        </div>
      </section>
    );
  }

  const ref = selection.ref;
  const row = grid.rows.find((r) => r.arm.id === ref.armId);
  const epochIndex = grid.epochs.findIndex((e) => e.id === ref.epochId);
  const cell = row?.cells[epochIndex];
  if (!row || !cell) return null;
  const where = `${row.arm.name}, ${grid.epochs[epochIndex].name}`;

  if (selection.kind === "element") {
    const position = cell.elements.findIndex((e) => e.id === selection.id);
    const element = cell.elements[position];
    if (!element) return null;
    return (
      <ElementInspector
        grid={grid}
        where={where}
        refCell={ref}
        element={element}
        position={position}
        count={cell.elements.length}
        onSelect={onSelect}
        apply={apply}
        className={panel}
      />
    );
  }

  return (
    <section aria-label={`Edit cell ${where}`} className={panel}>
      <h3 className="font-semibold">Cell: {where}</h3>
      {cell.cellId === null && (
        <p className="text-sm text-amber-300">
          The design has no cell here. Adding an element creates one.
        </p>
      )}
      {cell.elements.length > 0 && (
        <ul className="space-y-2">
          {cell.elements.map((element) => (
            <li key={element.id}>
              <button
                type="button"
                className={`${BUTTON} w-full text-left`}
                onClick={() =>
                  onSelect({ kind: "element", id: element.id, ref })
                }
              >
                Edit element {element.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <NameForm
        label="New element name"
        initial=""
        submitLabel="Add element"
        onSubmit={(name) => apply((w) => addStudyElement(w, { ...ref, name }))}
      />
      <button
        type="button"
        className={`${BUTTON} min-w-12`}
        onClick={() => onSelect(null)}
      >
        Study metadata
      </button>
    </section>
  );
}

function ElementInspector({
  grid,
  where,
  refCell,
  element,
  position,
  count,
  onSelect,
  apply,
  className,
}: {
  readonly grid: Grid;
  readonly where: string;
  readonly refCell: StudyDesignCellRef;
  readonly element: { readonly id: string; readonly name: string };
  readonly position: number;
  readonly count: number;
  readonly onSelect: (selection: Selection | null) => void;
  readonly apply: Apply;
  readonly className: string;
}) {
  const targets = grid.rows.flatMap((row) =>
    row.cells
      .map((cell, index) => ({
        armId: cell.armId,
        epochId: cell.epochId,
        label: `${row.arm.name}, ${grid.epochs[index].name}`,
      }))
      .filter((target) => !sameCell(target, refCell))
  );
  const [target, setTarget] = useState(0);
  const moveId = useId();
  const reorder = (index: number) =>
    apply((w) =>
      moveStudyElement(w, {
        elementId: element.id,
        from: refCell,
        to: refCell,
        index,
      })
    );
  const moveTo = (event: FormEvent) => {
    event.preventDefault();
    const to = targets[target];
    if (!to) return;
    const ref = { armId: to.armId, epochId: to.epochId };
    if (
      apply((w) =>
        moveStudyElement(w, { elementId: element.id, from: refCell, to: ref })
      )
    ) {
      onSelect({ kind: "element", id: element.id, ref });
    }
  };
  return (
    <section aria-label={`Edit element ${element.name}`} className={className}>
      <h3 className="font-semibold">Element: {element.name}</h3>
      <p className="text-sm text-slate-400">In {where}</p>
      <NameForm
        label="Element name"
        initial={element.name}
        submitLabel="Rename"
        onSubmit={(name) =>
          apply((w) => renameStudyElement(w, element.id, name))
        }
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON}
          disabled={position === 0}
          onClick={() => reorder(position - 1)}
        >
          Move up
        </button>
        <button
          type="button"
          className={BUTTON}
          disabled={position === count - 1}
          onClick={() => reorder(position + 1)}
        >
          Move down
        </button>
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            if (
              apply((w) =>
                removeStudyElement(w, { ...refCell, elementId: element.id })
              )
            ) {
              onSelect({ kind: "cell", ref: refCell });
            }
          }}
        >
          Remove from cell
        </button>
      </div>
      {targets.length > 0 && (
        <form onSubmit={moveTo} className="flex flex-wrap items-end gap-2">
          <label
            htmlFor={moveId}
            className="flex min-w-0 flex-1 flex-col gap-1 text-sm"
          >
            Move to cell
            <select
              id={moveId}
              className={FIELD}
              value={target}
              onChange={(event) => setTarget(Number(event.target.value))}
            >
              {targets.map((option, index) => (
                <option key={`${option.armId}:${option.epochId}`} value={index}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={`${BUTTON} min-w-12`}>
            Move
          </button>
        </form>
      )}
      <button
        type="button"
        className={BUTTON}
        onClick={() => onSelect({ kind: "cell", ref: refCell })}
      >
        Back to cell
      </button>
    </section>
  );
}

function AddForm({
  legend,
  nameLabel,
  typeLabel,
  types,
  onAdd,
}: {
  readonly legend: string;
  readonly nameLabel: string;
  readonly typeLabel: string;
  readonly types: readonly { readonly code: string; readonly decode: string }[];
  readonly onAdd: (name: string, typeCode: string) => boolean;
}) {
  const [name, setName] = useState("");
  const [typeCode, setTypeCode] = useState(types[0]?.code ?? "");
  const nameId = useId();
  const typeId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (onAdd(name, typeCode)) setName("");
  };
  return (
    <form
      onSubmit={submit}
      className="min-w-0 rounded-lg border border-white/[0.08] bg-[#13151a] p-4"
    >
      <fieldset className="flex min-w-0 flex-wrap items-end gap-2">
        <legend className="mb-2 font-semibold">{legend}</legend>
        <label
          htmlFor={nameId}
          className="flex min-w-0 flex-1 flex-col gap-1 text-sm"
        >
          {nameLabel}
          <input
            id={nameId}
            className={FIELD}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label
          htmlFor={typeId}
          className="flex min-w-0 flex-1 flex-col gap-1 text-sm"
        >
          {typeLabel}
          <select
            id={typeId}
            className={FIELD}
            value={typeCode}
            onChange={(event) => setTypeCode(event.target.value)}
          >
            {types.map((type) => (
              <option key={type.code} value={type.code}>
                {type.decode} ({type.code})
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={`${BUTTON} min-w-12`}>
          Add
        </button>
      </fieldset>
    </form>
  );
}

function AddForms({ apply }: { readonly apply: Apply }) {
  return (
    <div className="grid gap-4 @2xl:grid-cols-2">
      <AddForm
        legend="Add an arm"
        nameLabel="Arm name"
        typeLabel="Arm type"
        types={STUDY_ARM_TYPES}
        onAdd={(name, typeCode) =>
          apply((w) => addStudyArm(w, { name, typeCode }))
        }
      />
      <AddForm
        legend="Add an epoch"
        nameLabel="Epoch name"
        typeLabel="Epoch type"
        types={STUDY_EPOCH_TYPES}
        onAdd={(name, typeCode) =>
          apply((w) => addStudyEpoch(w, { name, typeCode }))
        }
      />
    </div>
  );
}

function Findings({ grid }: { readonly grid: Grid }) {
  return (
    <section aria-labelledby="design-findings" className="min-w-0">
      <h3 id="design-findings" className="font-semibold">
        Findings
      </h3>
      {grid.findings.length === 0 ? (
        <p className="mt-2 text-sm text-emerald-300">
          Every arm and epoch pair has a cell.
        </p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-200">
          {grid.findings.map((finding, index) => (
            <li key={`${finding.kind}:${finding.ids.join(":")}:${index}`}>
              {finding.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
