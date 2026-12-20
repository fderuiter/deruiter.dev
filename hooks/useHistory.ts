"use client";

import { useCallback, useReducer } from "react";

/** Default idle window (in milliseconds) for coalescing consecutive commits with the same merge key. */
export const DEFAULT_MERGE_WINDOW_MS = 500;

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export interface CommitOptions {
  /**
   * Optional merge key for coalescing consecutive commits (for example, typing
   * into a text field). Repeated commits with the same key within the idle
   * window update `present` in place without pushing another snapshot to `past`.
   */
  mergeKey?: string;
  /** Idle window in milliseconds during which matching merge keys coalesce (default: 500). */
  mergeWindowMs?: number;
}

export interface UseHistoryOptions<T> {
  /** Maximum number of previous states to retain in the past stack (default: 50). */
  capacity?: number;
  /**
   * Decides when a change is a no-op that records nothing. Defaults to
   * `Object.is`, so an updater that returns the same value adds no undo step.
   */
  isEqual?: (a: T, b: T) => boolean;
}

export type HistoryUpdater<T> = T | ((prev: T) => T);

interface InternalHistoryState<T> extends HistoryState<T> {
  activeMergeKey: string | null;
  lastMergeAt: number | null;
}

type HistoryAction<T> =
  | {
      type: "COMMIT";
      updater: HistoryUpdater<T>;
      capacity: number;
      isEqual: (a: T, b: T) => boolean;
      mergeKey?: string;
      mergeWindowMs: number;
      now: number;
    }
  | {
      type: "SET_PRESENT";
      updater: HistoryUpdater<T>;
      isEqual: (a: T, b: T) => boolean;
    }
  | { type: "CLOSE_TRANSACTION" }
  | { type: "UNDO"; capacity: number }
  | { type: "REDO"; capacity: number }
  | { type: "RESET"; newPresent: T };

function historyReducer<T>(
  state: InternalHistoryState<T>,
  action: HistoryAction<T>
): InternalHistoryState<T> {
  switch (action.type) {
    case "COMMIT": {
      const nextPresent =
        typeof action.updater === "function"
          ? (action.updater as (prev: T) => T)(state.present)
          : action.updater;
      if (action.isEqual(state.present, nextPresent)) return state;

      const canCoalesce =
        Boolean(action.mergeKey) &&
        state.activeMergeKey === action.mergeKey &&
        state.lastMergeAt !== null &&
        action.now - state.lastMergeAt <= action.mergeWindowMs;

      if (canCoalesce) {
        return {
          past: state.past,
          present: nextPresent,
          future: [],
          activeMergeKey: action.mergeKey ?? null,
          lastMergeAt: action.now,
        };
      }

      return {
        past: [...state.past.slice(-(action.capacity - 1)), state.present],
        present: nextPresent,
        future: [],
        activeMergeKey: action.mergeKey ?? null,
        lastMergeAt: action.mergeKey ? action.now : null,
      };
    }
    case "SET_PRESENT": {
      const nextPresent =
        typeof action.updater === "function"
          ? (action.updater as (prev: T) => T)(state.present)
          : action.updater;
      if (
        Object.is(state.present, nextPresent) ||
        action.isEqual(state.present, nextPresent)
      ) {
        return state;
      }
      return {
        ...state,
        present: nextPresent,
      };
    }
    case "CLOSE_TRANSACTION": {
      if (state.activeMergeKey === null && state.lastMergeAt === null) {
        return state;
      }
      return {
        ...state,
        activeMergeKey: null,
        lastMergeAt: null,
      };
    }
    case "UNDO": {
      if (state.past.length === 0) {
        if (state.activeMergeKey === null && state.lastMergeAt === null) {
          return state;
        }
        return { ...state, activeMergeKey: null, lastMergeAt: null };
      }
      const previous = state.past[state.past.length - 1];
      const newPast = state.past.slice(0, state.past.length - 1);
      return {
        past: newPast,
        present: previous,
        future: [state.present, ...state.future].slice(0, action.capacity),
        activeMergeKey: null,
        lastMergeAt: null,
      };
    }
    case "REDO": {
      if (state.future.length === 0) {
        if (state.activeMergeKey === null && state.lastMergeAt === null) {
          return state;
        }
        return { ...state, activeMergeKey: null, lastMergeAt: null };
      }
      const next = state.future[0];
      const newFuture = state.future.slice(1);
      return {
        past: [...state.past.slice(-(action.capacity - 1)), state.present],
        present: next,
        future: newFuture,
        activeMergeKey: null,
        lastMergeAt: null,
      };
    }
    case "RESET": {
      return {
        past: [],
        present: action.newPresent,
        future: [],
        activeMergeKey: null,
        lastMergeAt: null,
      };
    }
  }
}

/**
 * Shared history primitive providing atomic undo and redo stacks with functional updates
 * and optional merge-keyed coalesced transactions.
 */
export function useHistory<T>(
  initialPresent: T | (() => T),
  options?: UseHistoryOptions<T>
) {
  const capacity = options?.capacity ?? 50;
  const isEqual = options?.isEqual ?? Object.is;

  const [state, dispatch] = useReducer(
    historyReducer<T>,
    undefined,
    (): InternalHistoryState<T> => {
      const initial =
        typeof initialPresent === "function"
          ? (initialPresent as () => T)()
          : initialPresent;
      return {
        past: [],
        present: initial,
        future: [],
        activeMergeKey: null,
        lastMergeAt: null,
      };
    }
  );

  const commit = useCallback(
    (updater: HistoryUpdater<T>, commitOptions?: CommitOptions) => {
      dispatch({
        type: "COMMIT",
        updater,
        capacity,
        isEqual,
        mergeKey: commitOptions?.mergeKey,
        mergeWindowMs: commitOptions?.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS,
        now: Date.now(),
      });
    },
    [capacity, isEqual]
  );

  const closeTransaction = useCallback(() => {
    dispatch({ type: "CLOSE_TRANSACTION" });
  }, []);

  const setWithoutUndo = useCallback(
    (updater: HistoryUpdater<T>) => {
      dispatch({ type: "SET_PRESENT", updater, isEqual });
    },
    [isEqual]
  );

  const undo = useCallback(() => {
    dispatch({ type: "UNDO", capacity });
  }, [capacity]);

  const redo = useCallback(() => {
    dispatch({ type: "REDO", capacity });
  }, [capacity]);

  const reset = useCallback((newPresent: T) => {
    dispatch({ type: "RESET", newPresent });
  }, []);

  return {
    state: state.present,
    present: state.present,
    past: state.past,
    future: state.future,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    set: commit,
    commit,
    closeTransaction,
    setWithoutUndo,
    undo,
    redo,
    reset,
  };
}
