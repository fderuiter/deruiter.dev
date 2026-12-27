// @vitest-environment jsdom
//
// Retro Labyrinth on a gamepad (#2843): the pad moves, fires a hotbar slot
// and pauses through the action map, and the footer names the pad's buttons.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      playSuccess: () => {},
      playNote: () => {},
      playHover: () => {},
    }),
  };
});

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: () => Promise.resolve(true) }),
}));

import { RetroLabyrinth } from "@/components/RetroLabyrinth";
import {
  empKeyLabel,
  footerControls,
  toolKeyLabel,
} from "@/components/retro-labyrinth/control-hints";
import type { GamepadLike } from "@/lib/arcade";

/** Standard-mapping button indexes. */
const PAD = { a: 0, x: 2, start: 9, up: 12, down: 13, left: 14, right: 15 };

let pads: GamepadLike[];
let frames: Map<number, FrameRequestCallback>;
let now: number;

function pad(pressed: number[] = []): GamepadLike {
  return {
    index: 0,
    connected: true,
    buttons: Array.from({ length: 16 }, (_, i) => ({
      pressed: pressed.includes(i),
    })),
    axes: [0, 0, 0, 0],
  };
}

async function frame() {
  now += 16;
  const due = [...frames.values()];
  frames.clear();
  await act(async () => due.forEach((callback) => callback(now)));
}

/** Presses and lets go of one pad button. */
async function press(button: number) {
  pads = [pad([button])];
  await frame();
  pads = [pad()];
  await frame();
}

async function mount() {
  const view = render(<RetroLabyrinth isMounted={true} />);
  await act(async () => {});
  const board = view.container.querySelector<HTMLElement>(
    '[data-field-manual="retro-labyrinth"]'
  )!;
  act(() => board.focus());
  fireEvent.focus(board);
  await frame();
  const cell = () =>
    view.container
      .querySelector("[data-player-cell]")
      ?.getAttribute("data-player-cell");
  const text = () => board.textContent ?? "";
  return { ...view, board, cell, text };
}

beforeEach(() => {
  window.localStorage.clear();
  frames = new Map();
  pads = [pad()];
  now = 1000;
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
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "getGamepads");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Retro Labyrinth on a gamepad (#2843)", () => {
  it("moves with the d-pad", async () => {
    const game = await mount();
    const start = game.cell();
    expect(start).toBeTruthy();
    // The start cell has a wall on some sides, so try each way.
    for (const way of [PAD.right, PAD.down, PAD.left, PAD.up]) {
      await press(way);
      if (game.cell() !== start) break;
    }
    expect(game.cell()).not.toBe(start);
  });

  it("fires the first hotbar slot with X", async () => {
    const game = await mount();
    const slot = () =>
      [...game.container.querySelectorAll("button")].find((button) =>
        /^\[\s*(1|X)\s*\]/.test(button.textContent ?? "")
      )?.textContent;
    const ammo = () => Number(/\((\d+)\)/.exec(slot() ?? "")?.[1]);
    const before = ammo();
    expect(before).toBeGreaterThan(0);
    await press(PAD.x);
    await frame();
    expect(ammo()).toBe(before - 1);
  });

  it("pauses and resumes with Start", async () => {
    const game = await mount();
    await press(PAD.start);
    expect(game.text()).toContain("Start to resume");
    await press(PAD.start);
    expect(game.text()).not.toContain("Start to resume");
  });

  it("names pad buttons in the footer until a key is pressed", async () => {
    const game = await mount();
    expect(game.text()).toContain("WASD / ARROWS");
    await press(PAD.x);
    expect(game.text()).toContain("D-pad / STICK");
    expect(game.text()).toContain("A: EMP");
    expect(game.text()).not.toContain("WASD / ARROWS");
    fireEvent.keyDown(game.board, { key: "x", code: "KeyX" });
    expect(game.text()).toContain("WASD / ARROWS");
  });

  it("labels the hotbar from the action map", () => {
    expect([0, 1, 2, 3, 4].map((i) => toolKeyLabel(i, "gamepad"))).toEqual([
      "X",
      "Y",
      "LB",
      "RB",
      "LT",
    ]);
    expect(toolKeyLabel(2, "keyboard")).toBe("3");
    expect(empKeyLabel("gamepad")).toBe("A");
    expect(empKeyLabel("mouse")).toBe("SPACE");
    expect(footerControls("gamepad", 3)).toBe(
      "D-pad / STICK · X Y LB: TOOLS · A: EMP · Start: PAUSE"
    );
  });
});
