// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  useQuasiSession,
  type QuasiSessionEvent,
} from "@/components/QuasiPerfectPuzzler/useQuasiSession";
import { useQuasiSandboxSession } from "@/components/QuasiPerfectPuzzler/useQuasiSandboxSession";
import type { ArcadeFx } from "@/hooks/useArcadeFx";
import { safeClear } from "@/lib/safe-storage";
import { computeLevelStars, tacticDefs } from "@/lib/quasi-perfect";

/**
 * The Quasi-Perfect Puzzler sessions on their own (#3433): one intent from
 * each group (arming, proving, history, goals and the sandbox), the named
 * events, and a failed tactic that stays armed (#1232).
 */

// A fresh session opens on Level 1 (rfl, sorry). By index, Level 2 deals
// symm, rw [h], rfl and sorry, and Level 9 split, exact h_p, exact h_q and
// sorry.
const LEVEL_TWO = 1;
const LEVEL_NINE = 8;

function renderSession() {
  const events: QuasiSessionEvent[] = [];
  const fx = fromPartial<ArcadeFx>({
    shake: vi.fn(),
    flash: vi.fn(),
    haptic: vi.fn(),
  });
  const hook = renderHook(() =>
    useQuasiSession({ fx, onEvent: (event) => events.push(event) })
  );
  return { ...hook, events, fx };
}

function openLevel(
  result: ReturnType<typeof renderSession>["result"],
  index: number
) {
  act(() => result.current.loadLevel(index));
  expect(result.current.currentLevelIndex).toBe(index);
}

beforeEach(() => safeClear());
afterEach(() => cleanup());

describe("useQuasiSession arming", () => {
  it("arms and disarms a tactic, and selects a target", () => {
    const { result } = renderSession();
    act(() => result.current.arm(1));
    expect(result.current.selectedTacticIndex).toBe(1);
    act(() => result.current.disarm());
    expect(result.current.selectedTacticIndex).toBeNull();

    const rootId = result.current.goalAST.id;
    act(() => result.current.selectTarget(rootId));
    expect(result.current.selectedTargetId).toBe(rootId);
  });

  it("keeps a failed tactic armed so it can be retargeted (#1232)", () => {
    const { result, events, fx } = renderSession();
    openLevel(result, LEVEL_TWO);
    const ram = result.current.currentRam;

    // rw [h] on the whole equality is refused: it rewrites sub-terms only.
    act(() => result.current.arm(1));
    act(() => result.current.applyTactic(1, result.current.goalAST.id));

    expect(result.current.selectedTacticIndex).toBe(1);
    expect(result.current.proofSteps).toHaveLength(0);
    expect(result.current.currentRam).toBeLessThan(ram);
    expect(events).toEqual([
      { type: "tacticFailed", tacticId: "rw", reason: "refused" },
    ]);
    expect(fx.shake).toHaveBeenCalled();
  });
});

describe("useQuasiSession proving", () => {
  it("solves Level 1 with rfl: applied, goal closed, level solved", () => {
    const { result, events } = renderSession();
    act(() => result.current.applyTactic(0, result.current.goalAST.id));

    expect(result.current.levelSolved).toBe(true);
    expect(events.map((e) => e.type)).toEqual([
      "tacticApplied",
      "goalClosed",
      "levelSolved",
    ]);
    const solved = events.find((e) => e.type === "levelSolved");
    expect(solved).toMatchObject({
      score: { levelId: 1, usedSorry: false, completed: true },
    });
    expect(result.current.parsedProgress.completedLevels[1]).toMatchObject({
      completed: true,
      usedSorry: false,
    });
  });

  it("shows a practice proof but never saves it (#3454)", () => {
    const fx = fromPartial<ArcadeFx>({
      shake: vi.fn(),
      flash: vi.fn(),
      haptic: vi.fn(),
    });
    const { result } = renderHook(() =>
      useQuasiSession({ fx, practice: true })
    );
    act(() => result.current.applyTactic(0, result.current.goalAST.id));

    expect(result.current.levelSolved).toBe(true);
    expect(result.current.currentScore?.levelId).toBe(1);
    expect(result.current.parsedProgress.completedLevels?.[1]).toBeUndefined();
  });

  it("admits the goal with sorry", () => {
    const { result, events } = renderSession();
    act(() => result.current.admitSorry());

    expect(result.current.levelSolved).toBe(true);
    expect(result.current.currentScore?.usedSorry).toBe(true);
    expect(events[0]).toEqual({ type: "tacticApplied", tacticId: "sorry" });
  });
});

describe("useQuasiSession history", () => {
  it("undoes, redoes and resets a step", () => {
    const { result } = renderSession();
    openLevel(result, LEVEL_TWO);
    act(() => result.current.applyTactic(0, result.current.goalAST.id));
    expect(result.current.proofSteps).toHaveLength(1);

    act(() => result.current.undo());
    expect(result.current.proofSteps).toHaveLength(0);
    act(() => result.current.redo());
    expect(result.current.proofSteps).toHaveLength(1);
    act(() => result.current.reset());
    expect(result.current.proofSteps).toHaveLength(0);
    expect(result.current.history).toHaveLength(0);
  });

  it("restores levelSolved and currentScore on redo without duplicating saves or events", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const { result, events } = renderSession();

    act(() => result.current.applyTactic(0, result.current.goalAST.id));
    expect(result.current.levelSolved).toBe(true);
    const originalScore = result.current.currentScore;
    expect(originalScore).not.toBeNull();
    expect(events.filter((e) => e.type === "levelSolved")).toHaveLength(1);

    const progressSavesBeforeUndo = setItemSpy.mock.calls.filter(
      ([key]) => key === "quasi_perfect_puzzler_progress_v1"
    ).length;
    expect(progressSavesBeforeUndo).toBeGreaterThan(0);

    act(() => result.current.undo());
    expect(result.current.levelSolved).toBe(false);
    expect(result.current.currentScore).toBeNull();

    act(() => result.current.redo());
    expect(result.current.levelSolved).toBe(true);
    expect(result.current.currentScore).toEqual(originalScore);
    expect(events.filter((e) => e.type === "levelSolved")).toHaveLength(1);

    const progressSavesAfterRedo = setItemSpy.mock.calls.filter(
      ([key]) => key === "quasi_perfect_puzzler_progress_v1"
    ).length;
    expect(progressSavesAfterRedo).toBe(progressSavesBeforeUndo);
    setItemSpy.mockRestore();
  });

  it("restores sorry solved state and morality penalty on redo without duplicate events", () => {
    const { result, events } = renderSession();

    act(() => result.current.admitSorry());
    expect(result.current.levelSolved).toBe(true);
    const originalScore = result.current.currentScore;
    expect(originalScore).toMatchObject({
      completed: true,
      usedSorry: true,
      morality: -100,
    });

    act(() => result.current.undo());
    expect(result.current.levelSolved).toBe(false);
    expect(result.current.currentScore).toBeNull();

    act(() => result.current.redo());
    expect(result.current.levelSolved).toBe(true);
    expect(result.current.currentScore).toEqual(originalScore);
    expect(result.current.currentScore?.usedSorry).toBe(true);
    expect(result.current.currentScore?.morality).toBe(-100);
    expect(events.filter((e) => e.type === "levelSolved")).toHaveLength(1);
  });

  it("preserves failed-tactic RAM penalties across undo and redo and resets them on reset", () => {
    const { result } = renderSession();
    openLevel(result, LEVEL_TWO);
    const startRam = result.current.currentRam;
    const symmCost = tacticDefs.symm.baseRamCost;
    const rflFailCost = tacticDefs.rfl.failureCost;

    // Apply a valid step (symm) then a failed step (rfl on b = a).
    act(() => result.current.applyTactic(0, result.current.goalAST.id));
    expect(result.current.currentRam).toBe(startRam - symmCost);

    act(() => result.current.applyTactic(2, result.current.goalAST.id));
    expect(result.current.currentRam).toBe(startRam - symmCost - rflFailCost);

    // Undo refunds the valid step's RAM but preserves the failure penalty.
    act(() => result.current.undo());
    expect(result.current.proofSteps).toHaveLength(0);
    expect(result.current.currentRam).toBe(startRam - rflFailCost);

    // Redo reapplies the valid step while still preserving the failure penalty.
    act(() => result.current.redo());
    expect(result.current.proofSteps).toHaveLength(1);
    expect(result.current.currentRam).toBe(startRam - symmCost - rflFailCost);

    // Reset clears the failure penalty completely.
    act(() => result.current.reset());
    expect(result.current.currentRam).toBe(startRam);
  });

  it("recomputes remainingRam and star rating when redoing a solved snapshot after a failure penalty", () => {
    const { result } = renderSession();
    act(() => result.current.handleToggleMode("hacker"));
    openLevel(result, LEVEL_TWO);

    // Solve Level 2 cleanly in 1 step (rw [h] on the 'a' sub-term) for 3 stars.
    const subTermId = result.current.goalAST.children?.[1]?.id ?? null;
    expect(subTermId).not.toBeNull();
    act(() => result.current.applyTactic(1, subTermId));

    expect(result.current.levelSolved).toBe(true);
    expect(result.current.currentScore?.stars).toBe(3);

    // Undo the closing step, incur failure penalties, then redo.
    act(() => result.current.undo());
    expect(result.current.levelSolved).toBe(false);

    for (let i = 0; i < 4; i += 1) {
      act(() => result.current.applyTactic(2, result.current.goalAST.id));
    }
    expect(result.current.isOOM).toBe(false);

    act(() => result.current.redo());
    expect(result.current.levelSolved).toBe(true);
    const expectedRam = result.current.currentRam;
    const expectedStars = computeLevelStars(
      result.current.currentLevel,
      "hacker",
      expectedRam,
      false
    );
    expect(expectedStars).toBeLessThan(3);
    expect(result.current.currentScore?.remainingRam).toBe(expectedRam);
    expect(result.current.currentScore?.stars).toBe(expectedStars);
  });

  it("no-ops undo and redo when isOOM is true and emits oom when redo exhausts RAM", () => {
    const { result, events } = renderSession();
    act(() => result.current.handleToggleMode("hacker"));
    openLevel(result, LEVEL_TWO);

    // Valid step followed by failures down to 0 GB.
    act(() => result.current.applyTactic(0, result.current.goalAST.id));
    expect(result.current.history).toHaveLength(1);

    let guard = 0;
    while (!result.current.isOOM && guard < 32) {
      act(() => result.current.applyTactic(2, result.current.goalAST.id));
      guard += 1;
    }
    expect(result.current.isOOM).toBe(true);
    expect(result.current.currentRam).toBe(0);

    // Undo and redo must no-op during OOM.
    act(() => result.current.undo());
    expect(result.current.isOOM).toBe(true);
    expect(result.current.currentRam).toBe(0);
    expect(result.current.proofSteps).toHaveLength(1);
    expect(result.current.history).toHaveLength(1);

    act(() => result.current.redo());
    expect(result.current.isOOM).toBe(true);
    expect(result.current.currentRam).toBe(0);

    // Redoing into 0 GB with open subgoals emits oom and locks further undo.
    openLevel(result, LEVEL_TWO);
    const symmCost = tacticDefs.symm.baseRamCost;
    act(() => result.current.applyTactic(0, result.current.goalAST.id));
    act(() => result.current.undo());
    expect(result.current.redoHistory).toHaveLength(1);

    let failGuard = 0;
    while (result.current.currentRam > symmCost && failGuard < 32) {
      act(() => result.current.applyTactic(2, result.current.goalAST.id));
      failGuard += 1;
    }
    expect(result.current.isOOM).toBe(false);
    expect(result.current.currentRam).toBeGreaterThan(0);
    expect(result.current.currentRam).toBeLessThanOrEqual(symmCost);

    const oomEventsBefore = events.filter((e) => e.type === "oom").length;
    act(() => result.current.redo());
    expect(result.current.currentRam).toBe(0);
    expect(result.current.isOOM).toBe(true);
    expect(events.filter((e) => e.type === "oom")).toHaveLength(
      oomEventsBefore + 1
    );
    expect(
      result.current.logs.some((log) =>
        /Simulated RAM exhausted/i.test(log.text)
      )
    ).toBe(true);

    // Subsequent undo is locked.
    act(() => result.current.undo());
    expect(result.current.isOOM).toBe(true);
    expect(result.current.proofSteps).toHaveLength(1);
  });

  it("keeps undo working during stepLimitFailed when RAM remains above 0 GB", () => {
    const { result } = renderSession();
    act(() => result.current.loadLevel(LEVEL_TWO, "story", "step-limit"));
    expect(result.current.activeVariant?.kind).toBe("step-limit");

    let guard = 0;
    while (!result.current.stepLimitFailed && guard < 10) {
      act(() => result.current.applyTactic(0, result.current.goalAST.id));
      guard += 1;
    }
    expect(result.current.stepLimitFailed).toBe(true);
    expect(result.current.isOOM).toBe(false);
    expect(result.current.currentRam).toBeGreaterThan(0);

    const stepsAtLimit = result.current.proofSteps.length;
    act(() => result.current.undo());
    expect(result.current.stepLimitFailed).toBe(false);
    expect(result.current.proofSteps).toHaveLength(stepsAtLimit - 1);
  });

  it("resets failure RAM penalty when switching levels or modes", () => {
    const { result } = renderSession();
    openLevel(result, LEVEL_TWO);
    act(() => result.current.applyTactic(2, result.current.goalAST.id));
    expect(result.current.currentRam).toBeLessThan(
      result.current.runStartingRam
    );

    act(() => result.current.loadLevel(0));
    expect(result.current.currentRam).toBe(result.current.runStartingRam);

    openLevel(result, LEVEL_TWO);
    act(() => result.current.applyTactic(2, result.current.goalAST.id));
    expect(result.current.currentRam).toBeLessThan(
      result.current.runStartingRam
    );

    act(() => result.current.handleToggleMode("hacker"));
    act(() => result.current.handleConfirmModeChange());
    expect(result.current.gameMode).toBe("hacker");
    expect(result.current.currentRam).toBe(result.current.runStartingRam);
  });
});

describe("useQuasiSession goals", () => {
  it("splits a conjunction into subgoals and moves between them", () => {
    const { result, events } = renderSession();
    openLevel(result, LEVEL_NINE);
    act(() => result.current.applyTactic(0, result.current.goalAST.id));

    expect(result.current.subgoals).toHaveLength(2);
    expect(events).toContainEqual({ type: "subgoalsSplit", count: 2 });
    act(() => result.current.setActiveGoal(1));
    expect(result.current.activeGoalIndex).toBe(1);
    expect(result.current.activeSubgoal).toBe(result.current.subgoals[1]);
  });
});

describe("useQuasiSandboxSession", () => {
  it("compiles a custom formula into the goal", () => {
    const { result } = renderHook(() => useQuasiSandboxSession());
    const preset = result.current.currentGoal;
    act(() => result.current.setCustomGoalInput("x + 0 = x"));
    expect(result.current.parseResult.ast).not.toBeNull();
    act(() => result.current.compile());

    expect(result.current.selectedPresetIdx).toBeNull();
    expect(result.current.currentGoal.id).toMatch(/^custom-goal/);
    expect(result.current.currentGoal).not.toBe(preset);
    expect(result.current.activeFormulaTitle).toMatch(/^Custom Formula: /);
    expect(result.current.isComplete).toBe(false);
  });

  it("applies a tactic, keeping a failed one armed (#2323)", () => {
    const { result } = renderHook(() => useQuasiSandboxSession());
    const rfl = result.current.allTacticIds.indexOf("rfl");
    const ring = result.current.allTacticIds.indexOf("ring");

    act(() => result.current.setSelectedTacticIndex(rfl));
    act(() => result.current.apply(rfl, result.current.currentGoal.id));
    expect(result.current.isComplete).toBe(false);
    expect(result.current.selectedTacticIndex).toBe(rfl);

    act(() => result.current.apply(ring, result.current.currentGoal.id));
    expect(result.current.isComplete).toBe(true);
    expect(result.current.selectedTacticIndex).toBeNull();
  });
});
