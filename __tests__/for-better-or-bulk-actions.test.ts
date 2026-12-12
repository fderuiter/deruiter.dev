// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  actionKeyCodes,
  defineActions,
  findActionConflicts,
} from "@/lib/arcade";
import {
  DEFAULT_SETUP,
  IDLE_INPUT,
  buildFrame,
  createLevel,
  decodeRunCode,
  encodeRunCode,
  recordedFrame,
  replayLevel,
  runResultOf,
  stepGame,
  type Frame,
  type PlayerActionState,
  type PresenceDecision,
} from "@/lib/for-better-or-bulk";
import {
  ABBI_ACTIONS,
  FOR_BETTER_OR_BULK_CONTROLS,
  FRED_ACTIONS,
  GAME_CODES,
} from "@/components/for-better-or-bulk/actions";
import { resolvePlayerActions } from "@/components/for-better-or-bulk/input";

const IDLE_ACTIONS: PlayerActionState = {
  moveX: 0,
  moveY: 0,
  interactPressed: false,
  interactHeld: false,
  workHeld: false,
};

describe("For Better or Bulk per-player action maps (#3449)", () => {
  it("defines Fred and Abbi bindings with zero conflicts against each other or the cabinet", () => {
    expect(findActionConflicts(FRED_ACTIONS)).toEqual([]);
    expect(findActionConflicts(ABBI_ACTIONS)).toEqual([]);

    const combined = defineActions({
      "fred-move": FRED_ACTIONS.actions.move,
      "fred-interact": FRED_ACTIONS.actions.interact,
      "fred-work": FRED_ACTIONS.actions.work,
      "abbi-move": ABBI_ACTIONS.actions.move,
      "abbi-interact": ABBI_ACTIONS.actions.interact,
      "abbi-work": ABBI_ACTIONS.actions.work,
    });
    expect(findActionConflicts(combined)).toEqual([]);
  });

  it("marks KeyF as yielding to the cabinet while binding all expected per-player codes", () => {
    expect(FRED_ACTIONS.actions.work.yieldsToCabinet).toBe(true);
    expect(actionKeyCodes(FRED_ACTIONS.actions.move)).toEqual([
      "KeyW",
      "KeyS",
      "KeyA",
      "KeyD",
    ]);
    expect(actionKeyCodes(FRED_ACTIONS.actions.interact)).toEqual([
      "KeyE",
      "Space",
    ]);
    expect(actionKeyCodes(FRED_ACTIONS.actions.work)).toEqual(["KeyF"]);

    expect(actionKeyCodes(ABBI_ACTIONS.actions.move)).toEqual([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
    ]);
    expect(actionKeyCodes(ABBI_ACTIONS.actions.interact)).toEqual([
      "Enter",
      "NumpadEnter",
    ]);
    expect(actionKeyCodes(ABBI_ACTIONS.actions.work)).toEqual([
      "ShiftRight",
      "ShiftLeft",
    ]);
  });

  it("derives PlayCabinet control rows from the action maps", () => {
    expect(FOR_BETTER_OR_BULK_CONTROLS).toEqual([
      { key: "WASD / arrows", action: "Move Fred / Abbi" },
      { key: "E or Space / Enter", action: "Pick up or put down" },
      { key: "F / Shift (hold)", action: "Arrange, pluck or simplify" },
      { key: "Tab", action: "Swap people (one player)" },
      { key: "Esc", action: "Pause" },
    ]);
  });

  it("includes every gameplay code in GAME_CODES and excludes Tab and Escape", () => {
    const expected = [
      "KeyW",
      "KeyS",
      "KeyA",
      "KeyD",
      "KeyE",
      "Space",
      "KeyF",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Enter",
      "NumpadEnter",
      "ShiftRight",
      "ShiftLeft",
    ];
    expect(GAME_CODES.size).toBe(expected.length);
    for (const code of expected) {
      expect(GAME_CODES.has(code)).toBe(true);
    }
    expect(GAME_CODES.has("Tab")).toBe(false);
    expect(GAME_CODES.has("Escape")).toBe(false);
  });
});

describe("pure buildFrame(actions) (#3449)", () => {
  it("handles two players acting simultaneously in the same co-op frame", () => {
    const resolved = resolvePlayerActions(
      new Set(["KeyD", "KeyF", "ArrowUp", "Enter"]),
      new Set(),
      new Set(["KeyE", "Enter"])
    );
    const frame = buildFrame(resolved, "coop", "fred");

    expect(frame.assisted).toBeUndefined();
    expect(frame.inputs.fred).toEqual({
      moveX: 1,
      moveY: 0,
      interact: true,
      interactHeld: false,
      work: true,
    });
    expect(frame.inputs.abbi).toEqual({
      moveX: 0,
      moveY: -1,
      interact: true,
      interactHeld: true,
      work: false,
    });

    // Both players move independently when stepped through the engine.
    const start = createLevel(DEFAULT_SETUP);
    const next = stepGame(start, frame).state;
    expect(next.players.fred.x).toBeGreaterThan(start.players.fred.x);
    expect(next.players.abbi.y).toBeLessThan(start.players.abbi.y);
  });

  it("merges both players' actions onto the active player in solo mode and marks the partner assisted", () => {
    const resolved = resolvePlayerActions(
      new Set(["KeyD", "ArrowUp", "ShiftLeft"]),
      new Set(),
      new Set(["Space"])
    );
    const frame = buildFrame(resolved, "solo", "abbi");

    expect(frame.assisted).toBe("fred");
    expect(frame.inputs.fred).toEqual(IDLE_INPUT);
    expect(frame.inputs.abbi).toEqual({
      moveX: 1,
      moveY: -1,
      interact: true,
      interactHeld: false,
      work: true,
    });
  });

  it("clamps merged solo movement axes to -1, 0, or 1 for matching and opposite directions", () => {
    const matching = buildFrame(
      {
        fred: { ...IDLE_ACTIONS, moveX: 1, moveY: -1 },
        abbi: { ...IDLE_ACTIONS, moveX: 1, moveY: -1 },
      },
      "solo",
      "fred"
    );
    expect(matching.inputs.fred.moveX).toBe(1);
    expect(matching.inputs.fred.moveY).toBe(-1);

    const opposite = buildFrame(
      {
        fred: { ...IDLE_ACTIONS, moveX: 1, moveY: 1 },
        abbi: { ...IDLE_ACTIONS, moveX: -1, moveY: -1 },
      },
      "solo",
      "fred"
    );
    expect(opposite.inputs.fred.moveX).toBe(0);
    expect(opposite.inputs.fred.moveY).toBe(0);
    expect(Object.is(opposite.inputs.fred.moveX, -0)).toBe(false);
    expect(Object.is(opposite.inputs.fred.moveY, -0)).toBe(false);
  });

  it("stays pure: never mutates action inputs and returns equal frames for equal inputs", () => {
    const fred: PlayerActionState = Object.freeze({
      moveX: 1,
      moveY: 0,
      interactPressed: true,
      interactHeld: true,
      workHeld: false,
    });
    const abbi: PlayerActionState = Object.freeze({
      moveX: 0,
      moveY: 1,
      interactPressed: false,
      interactHeld: false,
      workHeld: true,
    });
    const actions = Object.freeze({ fred, abbi });
    const decision: PresenceDecision = Object.freeze({
      choice: "stay",
      commitment: null,
    });

    const first = buildFrame(actions, "coop", "fred", decision);
    const second = buildFrame(actions, "coop", "fred", decision);

    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first.decision).toEqual(decision);
  });

  it("produces frames compatible with replayLevel and run-code encoding", () => {
    const initial = createLevel(DEFAULT_SETUP);
    const frames: Frame[] = [];
    let state = initial;

    const steps = [
      { held: ["KeyD", "ArrowLeft"], tapped: [], pressed: [] },
      { held: ["KeyD", "ArrowLeft"], tapped: [], pressed: ["KeyE"] },
      { held: ["KeyW", "ArrowDown", "KeyF"], tapped: [], pressed: [] },
      { held: [], tapped: ["KeyS", "ShiftRight"], pressed: ["Enter"] },
      { held: [], tapped: [], pressed: [] },
    ];

    for (const s of steps) {
      const actions = resolvePlayerActions(
        new Set(s.held),
        new Set(s.tapped),
        new Set(s.pressed)
      );
      const frame = buildFrame(actions, "coop", "fred");
      frames.push(recordedFrame(state, frame));
      state = stepGame(state, frame).state;
    }

    const replayed = replayLevel(DEFAULT_SETUP, frames);
    expect(replayed.dropped).toEqual([]);
    expect(replayed.state).toEqual(state);

    const code = encodeRunCode({
      setup: DEFAULT_SETUP,
      frames,
      result: runResultOf(state),
    });
    const decoded = decodeRunCode(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(replayLevel(decoded.run.setup, decoded.run.frames).state).toEqual(
        state
      );
    }
  });
});
