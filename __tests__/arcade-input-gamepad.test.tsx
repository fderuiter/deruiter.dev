// @vitest-environment jsdom
//
// Gamepads in the arcade's input layer (#2370): the "gamepad" modality, the
// button hints, polling that stops with the bindings and on a hidden page,
// and the cabinet's announcement and pause when a pad is unplugged.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import {
  TouchControlsGate,
  controlHint,
  useControlHint,
  useGamepadHotplug,
  useInputModality,
} from "@/components/arcade/mobile";
import { createPauseController } from "@/components/arcade/pause";
import { pauseReasonCopy } from "@/components/arcade/pause/PauseOverlay";
import { defineActions, useActionInput, type GamepadLike } from "@/lib/arcade";

const ACTIONS = defineActions({
  jump: {
    kind: "press",
    keys: ["Space"],
    label: "Jump",
    gamepad: { buttons: [0] },
    gamepadLabel: "A",
  },
  move: {
    kind: "axis2d",
    keys: { up: [], down: [], left: [], right: [] },
    label: "Move",
    gamepad: { stick: "left", dpad: true },
  },
});

let frames: Map<number, FrameRequestCallback>;
let pads: (GamepadLike | null)[];
let visibility: DocumentVisibilityState;

function pad(pressed: number[] = [], axes = [0, 0, 0, 0]): GamepadLike {
  return {
    index: 0,
    connected: true,
    buttons: Array.from({ length: 16 }, (_, i) => ({
      pressed: pressed.includes(i),
    })),
    axes,
  };
}

/** Runs the frame that is waiting. Returns whether there was one. */
function frame(): boolean {
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((callback) => callback(0)));
  return due.length > 0;
}

beforeEach(() => {
  frames = new Map();
  pads = [pad()];
  visibility = "visible";
  let next = 1;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(next, callback);
    return next++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: () => pads,
  });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility
  );
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "getGamepads");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("gamepad modality (#2370)", () => {
  function usePlayer(onAction: (name: string) => void = () => {}) {
    useActionInput(ACTIONS, (input) => onAction(input.action));
    return {
      modality: useInputModality(),
      hint: useControlHint(ACTIONS.actions.jump),
    };
  }

  it("reads gamepad after a bound button, and the button's name in hints", () => {
    const { result } = renderHook(() => usePlayer());
    frame();
    expect(result.current.modality).toBe("mouse");
    expect(result.current.hint).toBe("Press Space");

    pads = [pad([0])];
    frame();
    expect(result.current.modality).toBe("gamepad");
    expect(result.current.hint).toBe("Press A");

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    });
    expect(result.current.modality).toBe("keyboard");
    expect(result.current.hint).toBe("Press Space");
  });

  it("ignores stick drift inside the dead zone", () => {
    const { result } = renderHook(() => usePlayer());
    pads = [pad([], [0.08, -0.05, 0, 0])];
    frame();
    expect(result.current.modality).toBe("mouse");
    pads = [pad([], [0.9, 0, 0, 0])];
    frame();
    expect(result.current.modality).toBe("gamepad");
  });

  it("falls back to the desktop phrase when a hint names no button", () => {
    const { result } = renderHook(() => {
      usePlayer();
      return useControlHint(controlHint({ key: "Q", touch: "Tap Quit" }));
    });
    pads = [pad([0])];
    frame();
    expect(result.current).toBe("Press Q");
  });

  it("hides the touch controls", () => {
    function Stage() {
      usePlayer();
      return (
        <TouchControlsGate>
          <button type="button">Fire</button>
        </TouchControlsGate>
      );
    }
    const { container } = render(<Stage />);
    const gate = () =>
      container
        .querySelector("[data-touch-controls]")
        ?.getAttribute("data-touch-controls");
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event("pointerdown"), { pointerType: "touch" })
      );
    });
    expect(gate()).toBe("shown");
    pads = [pad([0])];
    frame();
    expect(gate()).toBe("hidden");
  });
});

describe("gamepad polling (#2370)", () => {
  it("stops while the bindings are off, and starts again with them", () => {
    const heard: string[] = [];
    const { rerender } = renderHook(
      ({ enabled }) =>
        useActionInput(ACTIONS, (input) => heard.push(input.action), {
          enabled,
        }),
      { initialProps: { enabled: true } }
    );
    expect(frame()).toBe(true);
    rerender({ enabled: false });
    pads = [pad([0])];
    expect(frame()).toBe(false);
    expect(heard).toEqual([]);
    rerender({ enabled: true });
    frame();
    expect(heard).toEqual(["jump"]);
  });

  it("stops on a hidden page and starts again when it shows", () => {
    const heard: string[] = [];
    renderHook(() =>
      useActionInput(ACTIONS, (input) => heard.push(input.action))
    );
    visibility = "hidden";
    pads = [pad([0])];
    frame();
    expect(frame()).toBe(false);
    expect(heard).toEqual([]);

    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    frame();
    expect(heard).toEqual(["jump"]);
  });
});

describe("gamepad hot-plug (#2370)", () => {
  function setup(launched = true) {
    const announce = vi.fn();
    const controller = createPauseController();
    renderHook(() => {
      useActionInput(ACTIONS, () => {});
      useGamepadHotplug(launched, {
        announce,
        pause: () => controller.pause("gamepad"),
      });
    });
    return { announce, controller };
  }
  const send = (name: string) =>
    act(() => {
      window.dispatchEvent(new Event(name));
    });

  it("announces, and pauses when the pad in use is unplugged", () => {
    const { announce, controller } = setup();
    send("gamepadconnected");
    expect(announce).toHaveBeenLastCalledWith("Gamepad connected.");
    pads = [pad([0])];
    frame();
    send("gamepaddisconnected");
    expect(announce).toHaveBeenLastCalledWith(
      "Gamepad disconnected. The game is paused."
    );
    expect(controller.getState().paused).toBe(true);
    expect(pauseReasonCopy(controller.getState().reasons)).toBe(
      "Paused when the gamepad disconnected."
    );
    controller.resume();
    expect(controller.getState().paused).toBe(false);
  });

  it("does not pause a player who had moved to the keyboard", () => {
    const { announce, controller } = setup();
    pads = [pad([0])];
    frame();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    });
    send("gamepaddisconnected");
    expect(announce).toHaveBeenLastCalledWith("Gamepad disconnected.");
    expect(controller.getState().paused).toBe(false);
  });

  it("says nothing before the cabinet launches", () => {
    const { announce } = setup(false);
    send("gamepadconnected");
    send("gamepaddisconnected");
    expect(announce).not.toHaveBeenCalled();
  });
});
