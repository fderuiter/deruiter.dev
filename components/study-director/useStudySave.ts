import {
  ARCADE_PROGRESS_CHANGED_EVENT,
  read,
  studyDirectorSaveSlice,
  write,
} from "@/lib/arcade";
import { emitAppEvent } from "@/lib/event-bus";
import { safeRemoveItem } from "@/lib/safe-storage";
import { readDeck, type StudyState } from "@/lib/study-director";

/** Reads a saved run, or null when there is none or it is unreadable. */
export function loadStudySave(): StudyState | null {
  try {
    const raw = read(studyDirectorSaveSlice);
    if (!raw) return null;
    const parsed = raw as unknown as StudyState;
    // A save from before the event deck (#2093), or one whose deck is
    // unreadable, plays its events on their fixed days.
    const { deck, ...study } = parsed;
    const dealtDeck = readDeck(deck);
    return dealtDeck ? { ...parsed, deck: dealtDeck } : study;
  } catch {
    return null;
  }
}

/** Saves the run; failures (private mode, quota) are ignored. */
export function saveStudy(state: StudyState): void {
  try {
    write(studyDirectorSaveSlice, state as unknown as Record<string, unknown>);
  } catch {
    // Saving is a convenience; the run continues without it.
  }
}

export function clearStudySave(): void {
  try {
    safeRemoveItem(studyDirectorSaveSlice.key);
    emitAppEvent(ARCADE_PROGRESS_CHANGED_EVENT, {
      key: studyDirectorSaveSlice.key,
    });
  } catch {
    // Nothing to clear.
  }
}
