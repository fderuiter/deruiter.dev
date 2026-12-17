/**
 * @vitest-environment jsdom
 */
import { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { StudyApplyFn } from "@/components/study-workspace/StudyDesignGrid";
import { StudySchedulePanel } from "@/components/study-workspace/StudySchedulePanel";
import {
  resolveScheduleKeyAction,
  type ScheduleGridState,
} from "@/components/study-workspace/scheduleKeyboard";
import { getUsdmV4EncounterSchedule } from "@/lib/clinical-standards";
import { DEMO_301_USDM } from "@/lib/study-data";
import {
  StudyDesignError,
  TAVR_SAVR_USDM,
  applyStudyEdit,
  emptyStudyEditHistory,
  importUsdmStudy,
  projectStudySchedule,
  setStudyScheduledActivityBlock,
  undoStudyEdit,
  type StudyEditHistory,
  type StudyWorkspace,
} from "@/lib/study-workspace";

afterEach(cleanup);

let rctWorkspace: StudyWorkspace;
let demo301Workspace: StudyWorkspace;

beforeAll(async () => {
  const rct = await importUsdmStudy({ document: TAVR_SAVR_USDM });
  const demo = await importUsdmStudy({ document: DEMO_301_USDM });
  if (rct.status !== "ok" || demo.status !== "ok") {
    throw new Error("Reference studies failed to import.");
  }
  rctWorkspace = rct.workspace;
  demo301Workspace = demo.workspace;
});

function ScheduleHarness({ initial }: { readonly initial: StudyWorkspace }) {
  const [session, setSession] = useState<{
    readonly workspace: StudyWorkspace;
    readonly history: StudyEditHistory;
  }>({
    workspace: initial,
    history: emptyStudyEditHistory(),
  });
  const [error, setError] = useState<string | null>(null);

  const apply: StudyApplyFn = (build) => {
    try {
      const next = applyStudyEdit(
        session.workspace,
        session.history,
        build(session.workspace)
      );
      setSession(next);
      setError(null);
      return true;
    } catch (caught) {
      setError(
        caught instanceof StudyDesignError
          ? caught.message
          : "Unexpected edit error."
      );
      return false;
    }
  };

  return (
    <div>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        onClick={() =>
          setSession((prev) => undoStudyEdit(prev.workspace, prev.history))
        }
        disabled={session.history.undo.length === 0}
      >
        Undo ({session.history.undo.length})
      </button>
      <span data-testid="revision-id">{session.workspace.revision.id}</span>
      <StudySchedulePanel workspace={session.workspace} apply={apply} />
    </div>
  );
}

function getGridCellButton(row: number, col: number): HTMLButtonElement {
  const grid = screen.getByRole("grid", { name: "Schedule of activities" });
  const rows = within(grid).getAllByRole("row");
  // Row 0 = epoch bands, Row 1 = visit headers, Row 2+ = activity rows.
  const dataRow = rows[row + 2];
  const cells = within(dataRow).getAllByRole("gridcell");
  return within(cells[col]).getByRole("button") as HTMLButtonElement;
}

describe("StudySchedulePanel ARIA grid and keyboard model", () => {
  it("exposes ARIA grid semantics, contiguous epoch bands, visit headers, and SDTM row headers", () => {
    const projected = projectStudySchedule(rctWorkspace);
    expect(projected.epochBands.length).toBeGreaterThan(0);
    expect(
      projected.epochBands.reduce((sum, band) => sum + band.colSpan, 0)
    ).toBe(projected.visits.length);

    render(<ScheduleHarness initial={rctWorkspace} />);

    const grid = screen.getByRole("grid", { name: "Schedule of activities" });
    expect(grid.getAttribute("aria-rowcount")).toBe(
      String(projected.rows.length + 2)
    );
    expect(grid.getAttribute("aria-colcount")).toBe(
      String(projected.visits.length + 1)
    );

    const rows = within(grid).getAllByRole("row");
    const epochHeaders = within(rows[0]).getAllByRole("columnheader");
    expect(epochHeaders[0].textContent).toBe("Epoch");
    expect(epochHeaders.slice(1).map((el) => el.textContent)).toEqual(
      projected.epochBands.map((band) => band.name)
    );
    for (let i = 0; i < projected.epochBands.length; i += 1) {
      expect(epochHeaders[i + 1].getAttribute("colspan")).toBe(
        String(projected.epochBands[i].colSpan)
      );
    }

    const visitHeaders = within(rows[1]).getAllByRole("columnheader");
    expect(visitHeaders[0].textContent).toBe("Activity");
    expect(visitHeaders).toHaveLength(projected.visits.length + 1);

    const rowHeaders = within(grid).getAllByRole("rowheader");
    expect(rowHeaders).toHaveLength(projected.activities.length);
    const firstWithDomain = projected.activities.find((a) => a.sdtmDomain);
    if (firstWithDomain) {
      expect(
        rowHeaders.some((el) =>
          el.textContent?.includes(`SDTM ${firstWithDomain.sdtmDomain}`)
        )
      ).toBe(true);
    }
  });

  it("navigates with roving tabIndex across arrows, Home, and End, and toggles with Space and Enter", () => {
    render(<ScheduleHarness initial={rctWorkspace} />);

    const projected = projectStudySchedule(rctWorkspace);
    const cell00 = getGridCellButton(0, 0);
    const cell01 = getGridCellButton(0, 1);
    expect(cell00.tabIndex).toBe(0);
    expect(cell01.tabIndex).toBe(-1);

    cell00.focus();
    fireEvent.keyDown(cell00, { key: "ArrowRight" });
    expect(document.activeElement).toBe(getGridCellButton(0, 1));
    expect(getGridCellButton(0, 1).tabIndex).toBe(0);
    expect(getGridCellButton(0, 0).tabIndex).toBe(-1);

    fireEvent.keyDown(getGridCellButton(0, 1), { key: "ArrowDown" });
    expect(document.activeElement).toBe(getGridCellButton(1, 1));

    fireEvent.keyDown(getGridCellButton(1, 1), { key: "End" });
    const lastCol = projected.visits.length - 1;
    expect(document.activeElement).toBe(getGridCellButton(1, lastCol));

    fireEvent.keyDown(getGridCellButton(1, lastCol), { key: "Home" });
    expect(document.activeElement).toBe(getGridCellButton(1, 0));

    fireEvent.keyDown(getGridCellButton(1, 0), { key: "ArrowUp" });
    expect(document.activeElement).toBe(getGridCellButton(0, 0));

    // Toggle with Space
    const initialPressed = getGridCellButton(0, 0).getAttribute("aria-pressed");
    fireEvent.keyDown(getGridCellButton(0, 0), { key: " " });
    const toggledPressed = getGridCellButton(0, 0).getAttribute("aria-pressed");
    expect(toggledPressed).not.toBe(initialPressed);
    expect(screen.getByRole("status").textContent).toMatch(
      /scheduled|not scheduled/i
    );

    // Toggle back with Enter
    fireEvent.keyDown(getGridCellButton(0, 0), { key: "Enter" });
    expect(getGridCellButton(0, 0).getAttribute("aria-pressed")).toBe(
      initialPressed
    );
  });

  it("selects a rectangular block with Shift+Arrows, copies, pastes in one atomic edit, and undoes in one step", () => {
    render(<ScheduleHarness initial={rctWorkspace} />);

    // Select a 2x2 block at rows [0..1], cols [0..1].
    const origin = getGridCellButton(0, 0);
    origin.focus();
    fireEvent.keyDown(origin, { key: "ArrowRight", shiftKey: true });
    fireEvent.keyDown(getGridCellButton(0, 1), {
      key: "ArrowDown",
      shiftKey: true,
    });

    const grid = screen.getByRole("grid", { name: "Schedule of activities" });
    const selectedCells = within(grid)
      .getAllByRole("gridcell")
      .filter((el) => el.getAttribute("aria-selected") === "true");
    expect(selectedCells).toHaveLength(4);

    // Record the 2x2 source pattern.
    const sourcePattern = [
      [
        getGridCellButton(0, 0).getAttribute("aria-pressed"),
        getGridCellButton(0, 1).getAttribute("aria-pressed"),
      ],
      [
        getGridCellButton(1, 0).getAttribute("aria-pressed"),
        getGridCellButton(1, 1).getAttribute("aria-pressed"),
      ],
    ];

    // Copy with Ctrl+C.
    fireEvent.keyDown(getGridCellButton(1, 1), { key: "c", ctrlKey: true });
    expect(screen.getByRole("status").textContent).toContain(
      "Copied 2 rows by 2 columns."
    );

    // Move to target origin (row 0, col 4) where values differ.
    fireEvent.keyDown(getGridCellButton(1, 1), { key: "ArrowUp" });
    fireEvent.keyDown(getGridCellButton(0, 1), { key: "ArrowRight" });
    fireEvent.keyDown(getGridCellButton(0, 2), { key: "ArrowRight" });
    fireEvent.keyDown(getGridCellButton(0, 3), { key: "ArrowRight" });
    expect(document.activeElement).toBe(getGridCellButton(0, 4));

    const beforeTarget = [
      [
        getGridCellButton(0, 4).getAttribute("aria-pressed"),
        getGridCellButton(0, 5).getAttribute("aria-pressed"),
      ],
      [
        getGridCellButton(1, 4).getAttribute("aria-pressed"),
        getGridCellButton(1, 5).getAttribute("aria-pressed"),
      ],
    ];
    expect(beforeTarget).not.toEqual(sourcePattern);

    // Paste with Ctrl+V.
    fireEvent.keyDown(getGridCellButton(0, 4), { key: "v", ctrlKey: true });

    const afterTarget = [
      [
        getGridCellButton(0, 4).getAttribute("aria-pressed"),
        getGridCellButton(0, 5).getAttribute("aria-pressed"),
      ],
      [
        getGridCellButton(1, 4).getAttribute("aria-pressed"),
        getGridCellButton(1, 5).getAttribute("aria-pressed"),
      ],
    ];
    expect(afterTarget).toEqual(sourcePattern);

    // Exactly one undoable StudyEdit was pushed.
    expect(screen.getByRole("button", { name: "Undo (1)" })).toBeTruthy();

    // Re-pasting the same block onto the now-matching target is a no-op (no new revision).
    const revisionAfterPaste = screen.getByTestId("revision-id").textContent;
    fireEvent.keyDown(getGridCellButton(0, 4), { key: "v", ctrlKey: true });
    expect(screen.getByTestId("revision-id").textContent).toBe(
      revisionAfterPaste
    );
    expect(screen.getByRole("status").textContent).toContain(
      "all target cells already match"
    );

    // Single undo restores the entire 2x2 target block.
    fireEvent.click(screen.getByRole("button", { name: "Undo (1)" }));
    const undoneTarget = [
      [
        getGridCellButton(0, 4).getAttribute("aria-pressed"),
        getGridCellButton(0, 5).getAttribute("aria-pressed"),
      ],
      [
        getGridCellButton(1, 4).getAttribute("aria-pressed"),
        getGridCellButton(1, 5).getAttribute("aria-pressed"),
      ],
    ];
    expect(undoneTarget).toEqual(beforeTarget);
  });

  it("handles Escape to clear selection and clamps pure keyboard coordinates at bounds", () => {
    const start: ScheduleGridState = {
      focus: { row: 0, col: 0 },
      anchor: { row: 1, col: 1 },
    };
    const cleared = resolveScheduleKeyAction(start, { key: "Escape" }, 4, 4);
    expect(cleared).toEqual({
      type: "clear-selection",
      state: { focus: { row: 0, col: 0 }, anchor: null },
    });

    const clamped = resolveScheduleKeyAction(
      { focus: { row: 0, col: 0 }, anchor: null },
      { key: "ArrowUp" },
      4,
      4
    );
    expect(clamped).toEqual({
      type: "move",
      state: { focus: { row: 0, col: 0 }, anchor: null },
      range: null,
    });
  });

  it("round-trips DEMO-301 schedule with identical getUsdmV4EncounterSchedule study days after a no-op edit", () => {
    const beforeDesign =
      demo301Workspace.usdm.study.versions![0].studyDesigns![0];
    const beforeSchedule = getUsdmV4EncounterSchedule(beforeDesign);
    const beforeDays = beforeSchedule.map((entry) => ({
      encounterId: entry.encounterId,
      targetDay: entry.targetDay,
      windowBefore: entry.windowBefore,
      windowAfter: entry.windowAfter,
    }));

    const projected = projectStudySchedule(demo301Workspace);
    expect(projected.epochBands.length).toBeGreaterThan(0);
    expect(
      projected.epochBands.reduce((sum, band) => sum + band.colSpan, 0)
    ).toBe(projected.visits.length);

    // Apply a no-op block edit mirroring the current scheduled state of every cell.
    const noopUpdates = projected.rows.flatMap((row) =>
      row.cells.map((cell) => ({
        encounterId: cell.encounterId,
        activityId: cell.activityId,
        scheduled: cell.scheduled,
      }))
    );
    const noopEdit = setStudyScheduledActivityBlock(
      demo301Workspace,
      noopUpdates
    );
    expect(noopEdit.forward).toEqual([]);
    expect(noopEdit.inverse).toEqual([]);

    const applied = applyStudyEdit(
      demo301Workspace,
      emptyStudyEditHistory(),
      noopEdit
    );
    const afterDesign =
      applied.workspace.usdm.study.versions![0].studyDesigns![0];
    const afterSchedule = getUsdmV4EncounterSchedule(afterDesign);
    const afterDays = afterSchedule.map((entry) => ({
      encounterId: entry.encounterId,
      targetDay: entry.targetDay,
      windowBefore: entry.windowBefore,
      windowAfter: entry.windowAfter,
    }));

    expect(afterDays).toEqual(beforeDays);
    expect(applied.workspace.revision.sha256).toBe(
      demo301Workspace.revision.sha256
    );
  });
});
