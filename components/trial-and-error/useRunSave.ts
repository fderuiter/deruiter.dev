"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  ARCADE_PROGRESS_CHANGED_EVENT,
  getTrialAndErrorRunSaveSlice,
  read,
  subscribe,
  write,
} from "@/lib/arcade";
import { emitAppEvent } from "@/lib/event-bus";
import {
  parseRunSave,
  serializeRun,
  type RestoredRun,
  type RunLog,
  type RunPlan,
} from "@/lib/trial-and-error";
import { safeIsAvailable, safeRemoveItem } from "@/lib/safe-storage";

/**
 * Browser storage for a resumable run (#1079), backed by registered Arcade
 * progress slices so saves gain schema validation, `<key>:corrupt` quarantine,
 * and cross-tab sync. Every access is guarded and wrapped, so a private window,
 * blocked site data or a full quota leaves the game working without saves.
 */

/**
 * Saves a run log. A log the save format refuses (it outgrew the move cap)
 * clears the save instead, so a stale save is never left behind.
 */
export function writeRunSave(
  log: RunLog,
  now: Date = new Date(),
  storageKey: string = log.actId
): void {
  if (!safeIsAvailable()) return;
  const slice = getTrialAndErrorRunSaveSlice(storageKey);
  let saved = false;
  try {
    const parsed = JSON.parse(serializeRun(log, now)) as Record<
      string,
      unknown
    >;
    saved = write(slice, parsed);
  } catch {
    // serializeRun refused the log.
  }
  if (!saved) {
    clearRunSave(storageKey);
  }
}

/** Removes an act's saved run, if any. */
export function clearRunSave(actId: string): void {
  if (!safeIsAvailable()) return;
  const slice = getTrialAndErrorRunSaveSlice(actId);
  // safeRemoveItem swallows storage errors, so there is nothing to catch.
  safeRemoveItem(slice.key);
  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, { key: slice.key });
}

const noRunSave = () => null;

/**
 * The plan's resumable saved run, or null: none saved, storage unavailable,
 * or a save that no longer rebuilds. Hydration-safe (`useSyncExternalStore`,
 * with no save on the server), per AGENTS.md §4.
 */
export function useSavedRun(
  act: RunPlan,
  enabled: boolean
): RestoredRun | null {
  const slice = getTrialAndErrorRunSaveSlice(act.id);
  const subscribeSlice = useCallback(
    (callback: () => void) => subscribe(slice, callback),
    [slice]
  );
  const record = useSyncExternalStore(
    subscribeSlice,
    () => (enabled ? slice.store.get() : null),
    noRunSave
  );
  useEffect(() => {
    if (enabled) read(slice);
  }, [enabled, slice]);
  return useMemo(
    () => parseRunSave(record ? JSON.stringify(record) : null, [act]),
    [record, act]
  );
}
