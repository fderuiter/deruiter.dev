/**
 * Keeps a half-finished week of shifts in the browser between days (#2086),
 * so a visitor can stop after Tuesday and come back for Wednesday. Only the
 * finished days are saved; a day stopped part way is worked again from the
 * start. Storage goes through the registered Arcade progress slices so saves
 * gain schema validation, `<key>:corrupt` quarantine, and cross-tab sync.
 */

import { useEffect, useMemo } from "react";
import {
  ARCADE_PROGRESS_CHANGED_EVENT,
  pattyDriveThruWeekBestSlice,
  pattyDriveThruWeekSaveSlice,
  read,
  useProgress,
  write,
} from "@/lib/arcade";
import { emitAppEvent } from "@/lib/event-bus";
import { parseWeekSave, type WeekState } from "@/lib/patty-drive-thru";
import { safeRemoveItem } from "@/lib/safe-storage";

/** Saves the week as it stands; a week with no days worked clears the save. */
export function saveWeek(week: WeekState): void {
  if (week.days.length === 0) {
    clearWeekSave();
    return;
  }
  write(
    pattyDriveThruWeekSaveSlice,
    week as unknown as Record<string, unknown>
  );
}

/** Forgets the saved week, once it is finished or the player starts over. */
export function clearWeekSave(): void {
  safeRemoveItem(pattyDriveThruWeekSaveSlice.key);
  emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
    key: pattyDriveThruWeekSaveSlice.key,
  });
}

/** The saved week, kept current as it is saved, cleared, or synced across tabs. */
export function useWeekSave(): WeekState | null {
  const raw = useProgress(pattyDriveThruWeekSaveSlice);
  useEffect(() => {
    read(pattyDriveThruWeekSaveSlice);
  }, []);
  return useMemo(() => (raw ? parseWeekSave(raw) : null), [raw]);
}

/**
 * Records a finished week's total as the best week if it beats the old one,
 * and returns the best from before this week, or null if there was none.
 */
export function recordWeekBest(total: number): number | null {
  const previous = read(pattyDriveThruWeekBestSlice);
  if (Number.isFinite(total) && total > (previous ?? -1)) {
    write(pattyDriveThruWeekBestSlice, Math.round(total));
  }
  return previous;
}
