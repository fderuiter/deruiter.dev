import type {
  StudyScheduleGrid,
  StudyScheduledActivityCellUpdate,
} from "@/lib/study-workspace";
import { clamp } from "@/lib/utils";

/** Zero-based `(row, col)` coordinate in the schedule of activities matrix. */
export interface GridCoord {
  readonly row: number;
  readonly col: number;
}

/** Inclusive rectangular cell range in the schedule matrix. */
interface GridRange {
  readonly startRow: number;
  readonly endRow: number;
  readonly startCol: number;
  readonly endCol: number;
}

/** Rectangular boolean snapshot copied from a schedule cell block. */
export interface ScheduleClipboard {
  readonly rows: number;
  readonly cols: number;
  readonly values: readonly (readonly boolean[])[];
}

/** Keyboard roving focus and optional Shift-selection anchor. */
export interface ScheduleGridState {
  readonly focus: GridCoord;
  readonly anchor: GridCoord | null;
}

/** Minimal keyboard event shape consumed by the pure schedule key reducer. */
interface ScheduleKeyInput {
  readonly key: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
}

/** Command produced by handling a keyboard event on a schedule grid cell. */
type ScheduleKeyAction =
  | { readonly type: "none" }
  | {
      readonly type: "move";
      readonly state: ScheduleGridState;
      readonly range: GridRange | null;
    }
  | { readonly type: "toggle"; readonly coord: GridCoord }
  | { readonly type: "copy"; readonly range: GridRange }
  | { readonly type: "paste"; readonly origin: GridCoord }
  | { readonly type: "clear-selection"; readonly state: ScheduleGridState };

/** Clamps a grid coordinate into valid `[0, count - 1]` bounds. */
export function clampGridCoord(
  coord: GridCoord,
  rowCount: number,
  colCount: number
): GridCoord {
  const maxRow = Math.max(0, rowCount - 1);
  const maxCol = Math.max(0, colCount - 1);
  return {
    row: clamp(coord.row, 0, maxRow),
    col: clamp(coord.col, 0, maxCol),
  };
}

function normalizeGridRange(a: GridCoord, b: GridCoord): GridRange {
  return {
    startRow: Math.min(a.row, b.row),
    endRow: Math.max(a.row, b.row),
    startCol: Math.min(a.col, b.col),
    endCol: Math.max(a.col, b.col),
  };
}

/** Returns the active rectangular selection range, or null when only focused. */
export function getSelectedRange(state: ScheduleGridState): GridRange | null {
  if (!state.anchor) return null;
  return normalizeGridRange(state.anchor, state.focus);
}

/** Returns true when `coord` falls inside `range`. */
export function isCoordInRange(
  coord: GridCoord,
  range: GridRange | null
): boolean {
  if (!range) return false;
  return (
    coord.row >= range.startRow &&
    coord.row <= range.endRow &&
    coord.col >= range.startCol &&
    coord.col <= range.endCol
  );
}

/**
 * Pure keyboard reducer for the schedule of activities grid: handles arrow
 * movement, Home/End, Shift+Arrow rectangular selection, Space/Enter toggle,
 * Escape selection clearing, and Ctrl/Cmd+C / Ctrl/Cmd+V copy-paste.
 */
export function resolveScheduleKeyAction(
  state: ScheduleGridState,
  input: ScheduleKeyInput,
  rowCount: number,
  colCount: number
): ScheduleKeyAction {
  if (rowCount <= 0 || colCount <= 0) {
    return { type: "none" };
  }

  const focus = clampGridCoord(state.focus, rowCount, colCount);
  const anchor = state.anchor
    ? clampGridCoord(state.anchor, rowCount, colCount)
    : null;
  const hasPrimaryModifier = Boolean(input.ctrlKey || input.metaKey);
  const lowerKey = input.key.toLowerCase();

  if (hasPrimaryModifier && lowerKey === "c") {
    const range = anchor
      ? normalizeGridRange(anchor, focus)
      : normalizeGridRange(focus, focus);
    return { type: "copy", range };
  }

  if (hasPrimaryModifier && lowerKey === "v") {
    return { type: "paste", origin: focus };
  }

  if (
    !hasPrimaryModifier &&
    (input.key === " " || input.key === "Spacebar" || input.key === "Enter")
  ) {
    return { type: "toggle", coord: focus };
  }

  if (input.key === "Escape") {
    if (!anchor) return { type: "none" };
    return { type: "clear-selection", state: { focus, anchor: null } };
  }

  let rawNext: GridCoord | null = null;
  switch (input.key) {
    case "ArrowUp":
      rawNext = { row: focus.row - 1, col: focus.col };
      break;
    case "ArrowDown":
      rawNext = { row: focus.row + 1, col: focus.col };
      break;
    case "ArrowLeft":
      rawNext = { row: focus.row, col: focus.col - 1 };
      break;
    case "ArrowRight":
      rawNext = { row: focus.row, col: focus.col + 1 };
      break;
    case "Home":
      rawNext = hasPrimaryModifier
        ? { row: 0, col: 0 }
        : { row: focus.row, col: 0 };
      break;
    case "End":
      rawNext = hasPrimaryModifier
        ? { row: rowCount - 1, col: colCount - 1 }
        : { row: focus.row, col: colCount - 1 };
      break;
    default:
      return { type: "none" };
  }

  const nextFocus = clampGridCoord(rawNext, rowCount, colCount);
  if (input.shiftKey) {
    const nextAnchor = anchor ?? focus;
    const nextState: ScheduleGridState = {
      focus: nextFocus,
      anchor: nextAnchor,
    };
    return {
      type: "move",
      state: nextState,
      range: normalizeGridRange(nextAnchor, nextFocus),
    };
  }

  return {
    type: "move",
    state: { focus: nextFocus, anchor: null },
    range: null,
  };
}

/** Extracts a rectangular boolean matrix for `range` from a schedule grid. */
export function extractScheduleClipboard(
  schedule: StudyScheduleGrid,
  range: GridRange
): ScheduleClipboard {
  const values: boolean[][] = [];
  for (let row = range.startRow; row <= range.endRow; row += 1) {
    const scheduleRow = schedule.rows[row];
    if (!scheduleRow) continue;
    const rowValues: boolean[] = [];
    for (let col = range.startCol; col <= range.endCol; col += 1) {
      rowValues.push(Boolean(scheduleRow.cells[col]?.scheduled));
    }
    values.push(rowValues);
  }
  return {
    rows: values.length,
    cols: values[0]?.length ?? 0,
    values,
  };
}

/**
 * Computes clipped cell updates for pasting `clipboard` at `origin` in
 * `schedule`, along with how many cells actually change state.
 */
export function computePasteBlockUpdates(
  schedule: StudyScheduleGrid,
  origin: GridCoord,
  clipboard: ScheduleClipboard
): {
  readonly updates: readonly StudyScheduledActivityCellUpdate[];
  readonly changedCount: number;
  readonly targetRange: GridRange | null;
} {
  const rowCount = schedule.rows.length;
  const colCount = schedule.visits.length;
  if (
    rowCount === 0 ||
    colCount === 0 ||
    clipboard.rows === 0 ||
    clipboard.cols === 0
  ) {
    return { updates: [], changedCount: 0, targetRange: null };
  }

  const updates: StudyScheduledActivityCellUpdate[] = [];
  let changedCount = 0;
  let endRow = origin.row;
  let endCol = origin.col;

  for (let rOffset = 0; rOffset < clipboard.rows; rOffset += 1) {
    const targetRow = origin.row + rOffset;
    if (targetRow < 0 || targetRow >= rowCount) continue;
    const scheduleRow = schedule.rows[targetRow];

    for (let cOffset = 0; cOffset < clipboard.cols; cOffset += 1) {
      const targetCol = origin.col + cOffset;
      if (targetCol < 0 || targetCol >= colCount) continue;
      const visit = schedule.visits[targetCol];
      const scheduled = Boolean(clipboard.values[rOffset]?.[cOffset]);
      const current = Boolean(scheduleRow.cells[targetCol]?.scheduled);

      updates.push({
        encounterId: visit.id,
        activityId: scheduleRow.activity.id,
        scheduled,
      });
      if (current !== scheduled) {
        changedCount += 1;
      }
      endRow = Math.max(endRow, targetRow);
      endCol = Math.max(endCol, targetCol);
    }
  }

  return {
    updates,
    changedCount,
    targetRange:
      updates.length > 0
        ? {
            startRow: origin.row,
            endRow,
            startCol: origin.col,
            endCol,
          }
        : null,
  };
}
