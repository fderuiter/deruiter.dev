"use client";

import { useCallback, useState } from "react";
import type { StudyProtocol } from "@/lib/crf/types";
import { useHistory, type CommitOptions } from "@/hooks/useHistory";

/** Maximum number of earlier study snapshots retained for undo. */
const HISTORY_LIMIT = 50;

/**
 * The study being authored, its undo and redo stacks, and the baseline it is
 * compared against to decide whether the draft has unsaved changes.
 */
export function useStudyHistory(initialStudy: () => StudyProtocol) {
  const history = useHistory<StudyProtocol>(initialStudy, {
    capacity: HISTORY_LIMIT,
  });
  const { commit: commitStep, closeTransaction, reset: resetHistory } = history;
  const [baselineStudy, setBaselineStudy] = useState<StudyProtocol>(
    history.state
  );

  const commit = useCallback(
    (newStudy: StudyProtocol, options?: CommitOptions) => {
      commitStep(newStudy, options);
    },
    [commitStep]
  );

  /** Loads another study as one undoable step and makes it the new baseline. */
  const replace = useCallback(
    (target: StudyProtocol) => {
      setBaselineStudy(target);
      commitStep(target);
    },
    [commitStep]
  );

  /** Starts over from a study: no undo, no redo, and it becomes the baseline. */
  const reset = useCallback(
    (target: StudyProtocol) => {
      resetHistory(target);
      setBaselineStudy(target);
    },
    [resetHistory]
  );

  return {
    study: history.state,
    /** Changes the study without an undo step, for state the author did not edit. */
    setStudy: history.setWithoutUndo,
    baselineStudy,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    commit,
    closeTransaction,
    undo: history.undo,
    redo: history.redo,
    replace,
    reset,
  };
}
