// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ActionInputController,
  actionKeyCodes,
  controlsFromActions,
  findActionConflicts,
  type ActionInput,
} from "@/lib/arcade";
import {
  CLINICAL_CHAOS_ACTIONS,
  type ClinicalChaosActionName,
} from "@/components/clinical-trial-chaos/actions";
import { useClinicalChaosSession } from "@/components/clinical-trial-chaos/useClinicalChaosSession";

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playSuccess: vi.fn(),
    playNote: vi.fn(),
    playHover: vi.fn(),
    muted: true,
  }),
}));
vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce: vi.fn() }),
}));
vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: vi.fn().mockResolvedValue(true) }),
}));

const DESKTOP = {
  touch: false,
  readReducedMotion: () => false,
  readCalmMotion: () => false,
};

function dispatchKey(
  controller: ActionInputController<ClinicalChaosActionName>,
  target: EventTarget,
  init: KeyboardEventInit
) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, "target", { value: target });
  controller.handleKeyDown(event);
  return event;
}

describe("CLINICAL_CHAOS_ACTIONS (#3447)", () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("has zero key or cabinet conflicts and leaves KeyF unbound", () => {
    expect(findActionConflicts(CLINICAL_CHAOS_ACTIONS)).toEqual([]);

    const allCodes = CLINICAL_CHAOS_ACTIONS.names.flatMap((name) =>
      actionKeyCodes(CLINICAL_CHAOS_ACTIONS.actions[name])
    );
    expect(allCodes).not.toContain("KeyF");
    expect(CLINICAL_CHAOS_ACTIONS.actions.cancel.yieldsToCabinet).toBe(true);
    expect(
      CLINICAL_CHAOS_ACTIONS.actions["next-step"].onControls
    ).toBeUndefined();
    expect(CLINICAL_CHAOS_ACTIONS.actions.start.onControls).toBeUndefined();
  });

  it("generates the 5 PlayCabinet control rows without key F", () => {
    const controls = controlsFromActions(CLINICAL_CHAOS_ACTIONS);
    expect(controls).toEqual([
      { key: "Enter", action: "Next step (fix / route / sign)" },
      { key: "1–8", action: "Pick answer / route to station" },
      { key: "Q W E R", action: "Lifelines" },
      { key: "← →", action: "Change subject" },
      { key: "P", action: "Pause" },
    ]);

    const keys = controls
      .flatMap((control) => control.key.split(/[\s/,–-]+/))
      .map((key) => key.toLowerCase());
    expect(keys).not.toContain("f");
  });

  it("wires ClinicalChaosClient to controlsFromActions(CLINICAL_CHAOS_ACTIONS)", () => {
    const clientSource = fs.readFileSync(
      path.join(process.cwd(), "components/arcade/ClinicalChaosClient.tsx"),
      "utf8"
    );
    expect(clientSource).toContain(
      "controls={controlsFromActions(CLINICAL_CHAOS_ACTIONS)}"
    );
  });

  it("dispatches routing 1-8, lifelines Q/W/E/R, signing Enter, cancel Escape, pause P, start Space, and queue cycling arrows", () => {
    const received: ActionInput<ClinicalChaosActionName>[] = [];
    const board = document.createElement("div");
    board.tabIndex = 0;
    document.body.appendChild(board);

    const controller = new ActionInputController(
      CLINICAL_CHAOS_ACTIONS,
      (input) => received.push(input),
      {
        accepts: (event) =>
          event.target instanceof Node && board.contains(event.target),
      }
    );

    const cases: Array<[KeyboardEventInit, ClinicalChaosActionName]> = [
      [{ code: "Digit1", key: "1" }, "route-1"],
      [{ code: "Digit2", key: "2" }, "route-2"],
      [{ code: "Digit3", key: "3" }, "route-3"],
      [{ code: "Digit4", key: "4" }, "route-4"],
      [{ code: "Digit5", key: "5" }, "route-5"],
      [{ code: "Digit6", key: "6" }, "route-6"],
      [{ code: "Digit7", key: "7" }, "route-7"],
      [{ code: "Digit8", key: "8" }, "route-8"],
      [{ code: "Numpad1", key: "1" }, "route-1"],
      [{ code: "Numpad8", key: "8" }, "route-8"],
      [{ code: "KeyQ", key: "q" }, "lifeline-coffee"],
      [{ code: "KeyW", key: "w" }, "lifeline-clean"],
      [{ code: "KeyE", key: "e" }, "lifeline-query"],
      [{ code: "KeyR", key: "r" }, "lifeline-sign"],
      [{ code: "Enter", key: "Enter" }, "next-step"],
      [{ code: "NumpadEnter", key: "Enter" }, "next-step"],
      [{ code: "Space", key: " " }, "start"],
      [{ code: "KeyP", key: "p" }, "pause"],
      [{ code: "Escape", key: "Escape" }, "cancel"],
      [{ code: "ArrowLeft", key: "ArrowLeft" }, "prev-subject"],
      [{ code: "ArrowRight", key: "ArrowRight" }, "next-subject"],
    ];

    for (const [init, expected] of cases) {
      received.length = 0;
      dispatchKey(controller, board, init);
      expect(received).toHaveLength(1);
      expect(received[0].action).toBe(expected);
      expect(received[0].phase).toBe("down");
    }
  });

  it("keeps Enter/Space native on buttons while routing, lifelines, pause, cancel, and arrows still fire", () => {
    const received: ClinicalChaosActionName[] = [];
    const board = document.createElement("div");
    const button = document.createElement("button");
    const input = document.createElement("input");
    input.type = "password";
    board.appendChild(button);
    board.appendChild(input);
    document.body.appendChild(board);

    const controller = new ActionInputController(
      CLINICAL_CHAOS_ACTIONS,
      (action) => received.push(action.action),
      {
        accepts: (event) =>
          event.target instanceof Node && board.contains(event.target),
      }
    );

    // Focused buttons keep native Enter and Space activation.
    dispatchKey(controller, button, { code: "Enter", key: "Enter" });
    dispatchKey(controller, button, { code: "Space", key: " " });
    expect(received).toEqual([]);

    // Routing, lifelines, pause, cancel, and queue cycling still act on buttons.
    dispatchKey(controller, button, { code: "Digit1", key: "1" });
    dispatchKey(controller, button, { code: "KeyQ", key: "q" });
    dispatchKey(controller, button, { code: "KeyP", key: "p" });
    dispatchKey(controller, button, { code: "Escape", key: "Escape" });
    dispatchKey(controller, button, { code: "ArrowLeft", key: "ArrowLeft" });
    dispatchKey(controller, button, { code: "ArrowRight", key: "ArrowRight" });
    expect(received).toEqual([
      "route-1",
      "lifeline-coffee",
      "pause",
      "cancel",
      "prev-subject",
      "next-subject",
    ]);

    // Text inputs (e.g. signature password) block all hotkeys.
    received.length = 0;
    dispatchKey(controller, input, { code: "Digit1", key: "1" });
    dispatchKey(controller, input, { code: "KeyQ", key: "q" });
    dispatchKey(controller, input, { code: "Enter", key: "Enter" });
    dispatchKey(controller, input, { code: "Escape", key: "Escape" });
    expect(received).toEqual([]);
  });

  it("handles pause (P), fix dialog (Enter/Escape), and subject cycling (ArrowRight/ArrowLeft) via useClinicalChaosSession", () => {
    const container = document.createElement("div");
    container.tabIndex = 0;
    document.body.appendChild(container);

    const { result } = renderHook(() => useClinicalChaosSession(DESKTOP));
    result.current.containerRef.current = container;

    act(() => result.current.startGame("campaign", 1));
    if (result.current.calibrationActive) {
      act(() => result.current.skipCalibration());
    }

    const press = (init: KeyboardEventInit) => {
      act(() => {
        container.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            ...init,
          })
        );
      });
    };

    // P toggles pause on and off.
    expect(result.current.isPaused).toBe(false);
    press({ code: "KeyP", key: "p" });
    expect(result.current.isPaused).toBe(true);
    press({ code: "KeyP", key: "p" });
    expect(result.current.isPaused).toBe(false);

    // Enter opens the fix dialog for the first flagged observation, and Escape closes it.
    expect(result.current.validatingObs).toBeNull();
    press({ code: "Enter", key: "Enter" });
    expect(result.current.validatingObs).not.toBeNull();
    press({ code: "Escape", key: "Escape" });
    expect(result.current.validatingObs).toBeNull();

    // ArrowRight / ArrowLeft cycle subjects when multiple are queued.
    if (result.current.conveyorSubjects.length > 1) {
      const firstId = result.current.activeSubject?.id;
      press({ code: "ArrowRight", key: "ArrowRight" });
      expect(result.current.activeSubject?.id).not.toBe(firstId);
      press({ code: "ArrowLeft", key: "ArrowLeft" });
      expect(result.current.activeSubject?.id).toBe(firstId);
    }
  });

  it("matches P (pause) by typed letter on non-QWERTY layouts while keeping Q W E R positional and ignoring Shift+digit", () => {
    const received: ClinicalChaosActionName[] = [];
    const board = document.createElement("div");
    board.tabIndex = 0;
    document.body.appendChild(board);

    const controller = new ActionInputController(
      CLINICAL_CHAOS_ACTIONS,
      (action) => received.push(action.action),
      {
        accepts: (event) =>
          event.target instanceof Node && board.contains(event.target),
      }
    );

    // Dvorak key labeled P sends physical KeyR: must pause, not spend Fast-Sign.
    dispatchKey(controller, board, { code: "KeyR", key: "p" });
    // Dvorak key labeled L sends physical KeyP: must not pause.
    dispatchKey(controller, board, { code: "KeyP", key: "l" });
    // AZERTY row Q W E R stays positional (physical KeyQ sends "a", KeyW sends "z").
    dispatchKey(controller, board, { code: "KeyQ", key: "a" });
    dispatchKey(controller, board, { code: "KeyW", key: "z" });
    // QWERTY Shift+1 ("!") must not route to station 1 or pick a fix answer.
    dispatchKey(controller, board, {
      code: "Digit1",
      key: "!",
      shiftKey: true,
    });
    // AZERTY unshifted "&" and shifted "1" on Digit1 both route to station 1.
    dispatchKey(controller, board, {
      code: "Digit1",
      key: "&",
      shiftKey: false,
    });
    dispatchKey(controller, board, {
      code: "Digit1",
      key: "1",
      shiftKey: true,
    });

    expect(received).toEqual([
      "pause",
      "lifeline-coffee",
      "lifeline-clean",
      "route-1",
      "route-1",
    ]);
  });

  it("leaves ArrowLeft and ArrowRight unhandled on a focused range slider without cycling activeSubject", () => {
    const container = document.createElement("div");
    container.tabIndex = 0;
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.value = "50";
    container.appendChild(slider);
    document.body.appendChild(container);

    const { result } = renderHook(() => useClinicalChaosSession(DESKTOP));
    result.current.containerRef.current = container;

    act(() => result.current.startGame("campaign", 1));
    if (result.current.calibrationActive) {
      act(() => result.current.skipCalibration());
    }

    slider.focus();
    const initialSubjectId = result.current.activeSubject?.id;

    const pressOnSlider = (code: string) => {
      const event = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        code,
        key: code,
      });
      act(() => {
        slider.dispatchEvent(event);
      });
      return event;
    };

    const right = pressOnSlider("ArrowRight");
    const left = pressOnSlider("ArrowLeft");
    expect(right.defaultPrevented).toBe(false);
    expect(left.defaultPrevented).toBe(false);
    expect(result.current.activeSubject?.id).toBe(initialSubjectId);
  });
});
