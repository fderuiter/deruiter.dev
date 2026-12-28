// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { fireEvent } from "@testing-library/react";
import { CabinetTouchContext, TouchButton } from "@/components/arcade/mobile";
import { DuckControlDock } from "@/components/working-with-duck/DuckControlDock";
import { ActionSinkProvider, type ActionInput } from "@/lib/arcade";
import {
  DUCK_ACTIONS,
  type DuckActionName,
  createInitialDuckGameState,
  enterDogPark,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck";
import {
  createDuckTouchBridge,
  DuckTouchProvider,
  type DuckTouchBridge,
} from "@/components/working-with-duck/touch-bridge";
import { fromAny } from "@total-typescript/shoehorn";

const testGlobals: { IS_REACT_ACT_ENVIRONMENT: boolean } = fromAny(globalThis);
testGlobals.IS_REACT_ACT_ENVIRONMENT = true;

global.ResizeObserver = fromAny(
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

global.IntersectionObserver = fromAny(
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

const mockCtx = {
  save: vi.fn(),
  restore: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  scale: vi.fn(),
  fillRect: vi.fn(),
  strokeRect: vi.fn(),
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  closePath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  bezierCurveTo: vi.fn(),
  quadraticCurveTo: vi.fn(),
  arcTo: vi.fn(),
  arc: vi.fn(),
  ellipse: vi.fn(),
  roundRect: vi.fn(),
  rect: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  fillText: vi.fn(),
  measureText: vi.fn(() => ({ width: 40 })),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  setLineDash: vi.fn(),
};

HTMLCanvasElement.prototype.getContext = vi.fn(() => fromAny(mockCtx));
HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({
  left: 0,
  top: 0,
  width: 360,
  height: 225,
  right: 360,
  bottom: 225,
  x: 0,
  y: 0,
  toJSON: () => {},
}));

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
    volume: 0.8,
    muted: false,
    profile: "8-bit",
    setVolume: vi.fn(),
    setMuted: vi.fn(),
    setProfile: vi.fn(),
  }),
  AudioProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({
    recordEvent: vi.fn().mockResolvedValue(true),
  }),
}));

import { WorkingWithDuck } from "@/components/WorkingWithDuck";

const storageStore: Record<string, string> = {};
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (k: string) => storageStore[k] || null,
    setItem: (k: string, v: string) => {
      storageStore[k] = String(v);
    },
    removeItem: (k: string) => {
      delete storageStore[k];
    },
    clear: () => {
      Object.keys(storageStore).forEach((k) => delete storageStore[k]);
    },
    key: () => null,
    length: 0,
  },
  writable: true,
});

/** A sprint already running, in the office. */
function runningOffice() {
  return {
    ...createInitialDuckGameState(1, "campaign"),
    status: "running" as const,
  };
}

describe("Working With Duck touch bridge (ADR 0061)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let bridge: DuckTouchBridge;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    bridge = createDuckTouchBridge();
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("publishes the office scene, unpaused, once the game mounts", async () => {
    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <WorkingWithDuck initialState={runningOffice()} />
        </DuckTouchProvider>
      );
    });

    expect(bridge.getSnapshot()).toEqual({
      scene: "office",
      aiming: false,
      parkDone: false,
      bathPhase: "soap",
      paused: false,
      manualPause: false,
    });
  });

  it("publishes the park scene during a dog park visit", async () => {
    const park = enterDogPark(runningOffice());
    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <WorkingWithDuck initialState={park} />
        </DuckTouchProvider>
      );
    });

    expect(bridge.getSnapshot().scene).toBe("park");
  });

  it("pauses and resumes a running sprint through the pause command", async () => {
    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <WorkingWithDuck initialState={runningOffice()} />
        </DuckTouchProvider>
      );
    });

    act(() => bridge.run("pause"));
    expect(bridge.getSnapshot().paused).toBe(true);

    act(() => bridge.run("pause"));
    expect(bridge.getSnapshot().paused).toBe(false);
  });

  it("pauses a running sprint on the cabinet's auto-pause, as P does", async () => {
    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <WorkingWithDuck initialState={runningOffice()} />
        </DuckTouchProvider>
      );
    });

    act(() => bridge.run("auto-pause"));
    expect(bridge.getSnapshot().paused).toBe(true);
    // A second auto-pause while paused changes nothing: the player resumes.
    act(() => bridge.run("auto-pause"));
    expect(bridge.getSnapshot().paused).toBe(true);
  });

  it("stops taking commands once the game unmounts", async () => {
    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <WorkingWithDuck initialState={runningOffice()} />
        </DuckTouchProvider>
      );
    });
    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    expect(() => bridge.run("treat")).not.toThrow();
  });
});

describe("Working With Duck: keys and touch run the same game (#2039 round 2)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let bridge: DuckTouchBridge;

  /** Mounts the game fresh, optionally inside the touch cabinet context. */
  async function mountGame(state: WorkingWithDuckState, inCabinet = false) {
    await act(async () => {
      root.render(
        <CabinetTouchContext.Provider value={inCabinet}>
          <DuckTouchProvider bridge={bridge}>
            <WorkingWithDuck initialState={state} />
          </DuckTouchProvider>
        </CabinetTouchContext.Provider>
      );
    });
  }

  /** Unmounts and mounts a clean container, so each path starts from the same state. */
  function freshRoot() {
    act(() => {
      root.unmount();
    });
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }

  function focusGame() {
    const boundary = container.querySelector<HTMLElement>(
      '[data-keyboard-boundary="true"]'
    );
    expect(boundary).not.toBeNull();
    act(() => {
      boundary!.focus();
    });
    return boundary!;
  }

  beforeEach(() => {
    // No animation frames: the sprint clock stays still, so the two paths
    // can be compared frame for frame.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-13T12:00:00Z"));
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    bridge = createDuckTouchBridge();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Kong is held, so the 1 key changes the selection and shows it. */
  const paritySprint = () => ({
    ...runningOffice(),
    selectedItem: "kong" as const,
  });

  it.each<[string, string, "toy-1" | "trick-sit" | "space"]>([
    ["the 1 key", "1", "toy-1"],
    ["the Q key", "q", "trick-sit"],
    ["the Space key", " ", "space"],
  ])(
    "%s and its touch command leave the same game state",
    async (_label, key, command) => {
      await mountGame(paritySprint());
      const baseline = container.innerHTML;

      freshRoot();
      await mountGame(paritySprint());
      const boundary = focusGame();
      fireEvent.keyDown(boundary, {
        key,
        code: key === " " ? "Space" : undefined,
      });
      const viaKey = container.innerHTML;

      freshRoot();
      await mountGame(paritySprint());
      act(() => bridge.run(command));
      const viaTouch = container.innerHTML;

      // The action did something, and both paths did the same thing.
      expect(viaKey).not.toBe(baseline);
      expect(viaTouch).toBe(viaKey);
    }
  );

  it("ignores every command but pause while the sprint is paused", async () => {
    const paused = { ...runningOffice(), status: "paused" as const };
    await mountGame(paused);
    const before = container.innerHTML;

    act(() => {
      bridge.run("toy-1");
      bridge.run("treat");
      bridge.run("trick-sit");
      bridge.run("space");
      bridge.run("steer-up");
      bridge.run("auto-pause");
    });

    expect(container.innerHTML).toBe(before);
  });

  it("draws the game's own duplicate deck outside the cabinet, and not inside it", async () => {
    const hasButton = (label: string) =>
      Array.from(container.querySelectorAll("button")).some((b) =>
        b.textContent?.includes(label)
      );

    await mountGame(runningOffice(), false);
    expect(hasButton("Toys")).toBe(true);
    expect(hasButton("Focus Work Sprint")).toBe(true);
    const outsideStage = container.querySelector("canvas")?.parentElement;
    expect(outsideStage?.className).not.toContain("justify-end");
    const outsideChips = container.querySelector(
      '[aria-label="Duck Companion Interactive Actions"]'
    );
    expect(outsideChips?.hasAttribute("hidden")).toBe(false);
    expect(
      container.querySelector('[data-testid="duck-cabinet-actions"]')
    ).toBeNull();

    freshRoot();
    await mountGame(runningOffice(), true);
    expect(hasButton("Toys")).toBe(false);
    expect(hasButton("Focus Work Sprint")).toBe(false);
    expect(hasButton("Jump Hurdle")).toBe(false);
    // The actions with no dock control stay, in one compact row.
    expect(hasButton("Dog Park")).toBe(true);
    expect(hasButton("Bathtub")).toBe(true);
    const row = container.querySelector('[data-testid="duck-cabinet-actions"]');
    expect(row?.getAttribute("role")).toBe("group");
    expect(row?.querySelectorAll("button").length).toBeGreaterThanOrEqual(4);
    // The stage anchors the room to its bottom, and the game's own chips
    // (screen-reader copies of the dock) leave the layout and taps.
    const insideStage = container.querySelector("canvas")?.parentElement;
    expect(insideStage?.className).toContain("justify-end");
    const insideChips = container.querySelector(
      '[aria-label="Duck Companion Interactive Actions"]'
    );
    expect(insideChips?.hasAttribute("hidden")).toBe(true);
  });

  it("supports park Steer+Jump in both release orders and isolates dock releases from canvas aim (#3904)", async () => {
    const run = vi.fn<(command: string) => void>();
    bridge.setRunner(run);
    bridge.publish({
      scene: "park",
      aiming: false,
      paused: false,
      manualPause: false,
    });

    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <DuckControlDock />
        </DuckTouchProvider>
      );
    });

    const steerUp = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Move Up"]'
    )!;
    const jumpBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Jump"]'
    )!;
    expect(steerUp).not.toBeNull();
    expect(jumpBtn).not.toBeNull();

    // Order 1: Hold Steer (pointer 11), press & release Jump (pointer 12) first, then release Steer (pointer 11)
    vi.useFakeTimers();
    try {
      await act(async () => {
        fireEvent.pointerDown(steerUp, { pointerId: 11, pointerType: "touch" });
        fireEvent.pointerDown(jumpBtn, { pointerId: 12, pointerType: "touch" });
        fireEvent.pointerUp(jumpBtn, { pointerId: 12, pointerType: "touch" });
      });
      const steerCountBeforeHold = run.mock.calls.filter(
        ([cmd]) => cmd === "steer-up"
      ).length;
      const jumpCountAfterOrder1 = run.mock.calls.filter(
        ([cmd]) => cmd === "space"
      ).length;
      expect(steerCountBeforeHold).toBeGreaterThanOrEqual(1);
      expect(jumpCountAfterOrder1).toBe(1);

      // Steer must still be repeating after Jump was released
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      const steerCountDuringHold = run.mock.calls.filter(
        ([cmd]) => cmd === "steer-up"
      ).length;
      expect(steerCountDuringHold).toBeGreaterThan(steerCountBeforeHold);

      await act(async () => {
        fireEvent.pointerUp(steerUp, { pointerId: 11, pointerType: "touch" });
      });

      // Order 2: Hold Steer (pointer 13), press Jump (pointer 14), release Steer first, then release Jump
      run.mockClear();
      await act(async () => {
        fireEvent.pointerDown(steerUp, { pointerId: 13, pointerType: "touch" });
        fireEvent.pointerDown(jumpBtn, { pointerId: 14, pointerType: "touch" });
        fireEvent.pointerUp(steerUp, { pointerId: 13, pointerType: "touch" });
      });
      const steerAfterRelease = run.mock.calls.filter(
        ([cmd]) => cmd === "steer-up"
      ).length;
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      // Steer stopped cleanly; Jump did not re-fire
      expect(run.mock.calls.filter(([cmd]) => cmd === "steer-up").length).toBe(
        steerAfterRelease
      );
      expect(run.mock.calls.filter(([cmd]) => cmd === "space")).toHaveLength(1);

      await act(async () => {
        fireEvent.pointerUp(jumpBtn, { pointerId: 14, pointerType: "touch" });
      });
      expect(run.mock.calls.filter(([cmd]) => cmd === "space")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }

    // Releasing an unrelated dock button never throws or cancels an active canvas park aim
    freshRoot();
    const park = enterDogPark(runningOffice());
    await act(async () => {
      root.render(
        <CabinetTouchContext.Provider value={true}>
          <DuckTouchProvider bridge={bridge}>
            <WorkingWithDuck initialState={park} />
            <DuckControlDock />
          </DuckTouchProvider>
        </CabinetTouchContext.Provider>
      );
    });

    const canvas = container.querySelector("canvas")!;
    const whistleBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Whistle"]'
    )!;
    expect(canvas).not.toBeNull();
    expect(whistleBtn).not.toBeNull();

    // Start aiming on canvas with pointer 30
    await act(async () => {
      canvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 30,
          pointerType: "touch",
          clientX: 120,
          clientY: 110,
        })
      );
      // Tap and release Treat dock button with pointer 31
      fireEvent.pointerDown(whistleBtn, {
        pointerId: 31,
        pointerType: "touch",
      });
      fireEvent.pointerUp(whistleBtn, { pointerId: 31, pointerType: "touch" });
    });

    // Still aiming (ball not prematurely thrown by dock button release)
    expect(bridge.getSnapshot().aiming).toBe(true);

    // Release owning canvas pointer 30 -> throws ball
    await act(async () => {
      canvas.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 30,
          pointerType: "touch",
          clientX: 180,
          clientY: 90,
        })
      );
    });
    expect(bridge.getSnapshot().aiming).toBe(false);
  });

  it("freezes discrete control intent from press to release across Throw -> Jump and TouchButton prop swaps (#3904)", async () => {
    const run = vi.fn<(command: string) => void>();
    bridge.setRunner(run);
    bridge.publish({
      scene: "park",
      aiming: true,
      paused: false,
      manualPause: false,
    });

    await act(async () => {
      root.render(
        <DuckTouchProvider bridge={bridge}>
          <DuckControlDock />
        </DuckTouchProvider>
      );
    });

    // Press Throw while aiming, then aiming flips to false (button becomes Jump) while finger is held
    const throwBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Throw"]'
    )!;
    expect(throwBtn).not.toBeNull();
    await act(async () => {
      fireEvent.pointerDown(throwBtn, { pointerId: 40, pointerType: "touch" });
    });
    expect(run).toHaveBeenCalledTimes(1);

    await act(async () => {
      bridge.publish({
        scene: "park",
        aiming: false,
        paused: false,
        manualPause: false,
      });
    });

    const jumpBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Jump"]'
    )!;
    expect(jumpBtn).toBe(throwBtn);

    // Secondary contact and release while held must NOT fire Jump
    await act(async () => {
      fireEvent.pointerDown(jumpBtn, { pointerId: 41, pointerType: "touch" });
      fireEvent.pointerUp(jumpBtn, { pointerId: 41, pointerType: "touch" });
      fireEvent.pointerUp(jumpBtn, { pointerId: 40, pointerType: "touch" });
    });
    expect(run).toHaveBeenCalledTimes(1);

    // Generic TouchButton: changing action/onRelease under a held finger releases the pressed intent
    freshRoot();
    const received: Array<{ action: string; phase: string }> = [];
    const onReleaseFirst = vi.fn();
    const onReleaseSecond = vi.fn();

    const renderTouchButton = (
      action: DuckActionName,
      onRelease: () => void
    ) => (
      <ActionSinkProvider
        actions={DUCK_ACTIONS}
        onAction={(input: ActionInput<DuckActionName>) => {
          received.push({ action: input.action, phase: input.phase });
        }}
      >
        <TouchButton
          label={action === "toy-1" ? "Tennis ball" : "Kong"}
          action={action}
          onRelease={onRelease}
        >
          {action}
        </TouchButton>
      </ActionSinkProvider>
    );

    await act(async () => {
      root.render(renderTouchButton("toy-1", onReleaseFirst));
    });
    const btn = container.querySelector("button")!;
    await act(async () => {
      fireEvent.pointerDown(btn, { pointerId: 50, pointerType: "touch" });
    });

    // Swap action & onRelease while pointer 50 is still held
    await act(async () => {
      root.render(renderTouchButton("toy-2", onReleaseSecond));
    });
    await act(async () => {
      fireEvent.pointerUp(btn, { pointerId: 50, pointerType: "touch" });
    });

    expect(received).toEqual([
      { action: "toy-1", phase: "down" },
      { action: "toy-1", phase: "up" },
    ]);
    expect(onReleaseFirst).toHaveBeenCalledTimes(1);
    expect(onReleaseSecond).not.toHaveBeenCalled();
  });

  it("throws on desktop Throw Ball while aiming in the park and switches to Jump Hurdle (#3431)", async () => {
    const park = enterDogPark(runningOffice());
    await mountGame(park, false);

    expect(bridge.getSnapshot().aiming).toBe(true);
    const throwButton = Array.from(container.querySelectorAll("button")).find(
      (b) =>
        b.getAttribute("data-intent") === "throw" &&
        b.textContent?.includes("Throw Ball")
    );
    expect(throwButton).toBeTruthy();

    await act(async () => {
      throwButton!.click();
    });

    expect(bridge.getSnapshot().aiming).toBe(false);
    const jumpButton = Array.from(container.querySelectorAll("button")).find(
      (b) =>
        b.getAttribute("data-intent") === "jump" &&
        b.textContent?.includes("Jump Hurdle")
    );
    expect(jumpButton).toBeTruthy();
  });

  it("matches clicking an already-selected desktop toy button with pressing its number key twice (#3431)", async () => {
    await mountGame(paritySprint(), false);
    const boundary = focusGame();
    fireEvent.keyDown(boundary, { key: "2", code: "Digit2" });
    const viaKey = container.innerHTML;

    freshRoot();
    await mountGame(paritySprint(), false);
    const kongButtons = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.textContent?.includes("Kong Chew")
    );
    expect(kongButtons.length).toBeGreaterThan(0);
    await act(async () => {
      kongButtons[kongButtons.length - 1].click();
    });
    const viaClick = container.innerHTML;

    expect(viaClick).toBe(viaKey);
  });
});
