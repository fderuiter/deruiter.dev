// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  render,
  renderHook,
  screen,
  act,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  DEFAULT_SETUP,
  TICK_SECONDS,
  type GameEvent,
  type GameState,
  type Setup,
} from "@/lib/for-better-or-bulk";
import { setDeviceSettings } from "@/lib/arcade";
import { CabinetSetupContext } from "@/components/arcade/CabinetSetupContext";
import type { GameSetupConfig } from "@/components/arcade/PreGameSetupWizard";
import { FBB_LOUD_QUERY } from "@/components/for-better-or-bulk/bursts";
import { safeClear } from "@/lib/safe-storage";

const engineControl = vi.hoisted(() => ({
  nextEvents: [] as GameEvent[],
  finishNext: false,
}));

const rafControl = vi.hoisted(() => ({
  callback: null as ((deltaMs: number) => void) | null,
  active: false,
}));

vi.mock("@/lib/for-better-or-bulk", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/for-better-or-bulk")>();
  return {
    ...actual,
    stepGame(state: GameState, frame: Parameters<typeof actual.stepGame>[1]) {
      const res = actual.stepGame(state, frame);
      const extra = engineControl.nextEvents.splice(0);
      const nextState = engineControl.finishNext
        ? { ...res.state, phase: "done" as const, finishedAt: res.state.time }
        : res.state;
      engineControl.finishNext = false;
      return {
        state: nextState,
        events: [...res.events, ...extra],
      };
    },
  };
});

vi.mock("@/hooks/useAnimationFrame", () => ({
  useAnimationFrame(
    callback: (deltaMs: number) => void,
    options?: { isActive?: boolean }
  ) {
    rafControl.callback = callback;
    rafControl.active = options?.isActive ?? true;
  },
}));

import { useForBetterOrBulkSession } from "@/components/for-better-or-bulk/useForBetterOrBulkSession";
import { ForBetterOrBulkGame } from "@/components/for-better-or-bulk/ForBetterOrBulkGame";

const TICK_MS = TICK_SECONDS * 1000;
const SETUP: Setup = { ...DEFAULT_SETUP, seed: 7 };

function stubLoud(loud: boolean) {
  window.matchMedia = vi.fn((query: string) =>
    fromPartial<MediaQueryList>({
      matches: loud && query === FBB_LOUD_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
  );
}

beforeEach(() => {
  safeClear();
  setDeviceSettings({ reducedEffects: false });
  engineControl.nextEvents = [];
  engineControl.finishNext = false;
  rafControl.callback = null;
  rafControl.active = false;
});

afterEach(() => {
  cleanup();
  setDeviceSettings({ reducedEffects: false });
  vi.unstubAllGlobals();
  delete (window as Partial<Window>).matchMedia;
});

describe("For Better or Bulk useArcadeFx integration", () => {
  it("triggers shake, flash, and hitStop on burnt food when loud, and skips hitStop when calm", () => {
    const fx = {
      shake: vi.fn(),
      flash: vi.fn(),
      hitStop: vi.fn(),
      haptic: vi.fn(),
    };
    const boundaryRef = { current: null };
    const { result, rerender } = renderHook(
      ({ loud }: { loud: boolean }) =>
        useForBetterOrBulkSession({
          initialSetup: SETUP,
          initialMode: "solo",
          loud,
          touch: false,
          boundaryRef,
          fx,
        }),
      { initialProps: { loud: true } }
    );

    act(() => result.current.start(SETUP, "solo"));
    const grillId =
      result.current.stateRef.current?.stations.find((s) => s.kind === "grill")
        ?.id ?? "grill-0";

    engineControl.nextEvents.push({
      type: "burnt",
      station: grillId,
      item: "hotdogs",
    });
    act(() => {
      result.current.advanceFrame(TICK_MS);
    });

    expect(fx.shake).toHaveBeenCalledWith(5);
    expect(fx.flash).toHaveBeenCalledWith("#ef4444");
    expect(fx.hitStop).toHaveBeenCalledWith(55);
    expect(fx.haptic).toHaveBeenCalledWith("fail");

    fx.shake.mockClear();
    fx.flash.mockClear();
    fx.hitStop.mockClear();
    fx.haptic.mockClear();

    rerender({ loud: false });
    engineControl.nextEvents.push({
      type: "burnt",
      station: grillId,
      item: "hotdogs",
    });
    act(() => {
      result.current.advanceFrame(TICK_MS);
    });

    expect(fx.shake).toHaveBeenCalledWith(5);
    expect(fx.flash).toHaveBeenCalledWith("#ef4444");
    expect(fx.hitStop).not.toHaveBeenCalled();
  });

  it("triggers shake, flash, and hitStop on ceremony completion", () => {
    const fx = {
      shake: vi.fn(),
      flash: vi.fn(),
      hitStop: vi.fn(),
      haptic: vi.fn(),
    };
    const boundaryRef = { current: null };
    const { result } = renderHook(() =>
      useForBetterOrBulkSession({
        initialSetup: SETUP,
        initialMode: "solo",
        loud: true,
        touch: false,
        boundaryRef,
        fx,
      })
    );

    act(() => result.current.start(SETUP, "solo"));
    engineControl.finishNext = true;
    act(() => {
      result.current.advanceFrame(TICK_MS);
    });

    expect(result.current.phase).toBe("playback");
    expect(fx.shake).toHaveBeenCalledWith(4);
    expect(fx.flash).toHaveBeenCalledWith("#f59e0b");
    expect(fx.hitStop).toHaveBeenCalledWith(70);
    expect(fx.haptic).toHaveBeenCalledWith("success");
  });

  it("mounts stageRef and pointer-events-none flashRef and gates loud bursts on reducedEffects and screenShake", () => {
    stubLoud(true);
    setDeviceSettings({ reducedEffects: false });

    const { rerender } = render(
      <CabinetSetupContext.Provider
        value={{
          config: fromPartial<GameSetupConfig>({
            difficulty: "normal",
            screenShake: "high",
            crtFilter: "scanlines",
          }),
          runRevision: 0,
          isSetupOpen: false,
          skipTitleScreen: false,
        }}
      >
        <ForBetterOrBulkGame />
      </CabinetSetupContext.Provider>
    );

    const cabinet = screen.getByTestId("fbb-game");
    expect(cabinet.getAttribute("data-fbb-loud")).toBe("on");
    expect(cabinet.getAttribute("data-crt-filter")).toBe("scanlines");

    fireEvent.click(screen.getByRole("button", { name: "Start setup" }));
    expect(screen.getByTestId("fbb-stage")).toBeTruthy();
    const flashEl = screen.getByTestId("fbb-flash");
    expect(flashEl.className).toContain("pointer-events-none");

    // Setup Wizard screenShake: "none" gates loud bursts off.
    rerender(
      <CabinetSetupContext.Provider
        value={{
          config: fromPartial<GameSetupConfig>({
            difficulty: "normal",
            screenShake: "none",
            crtFilter: "off",
          }),
          runRevision: 0,
          isSetupOpen: false,
          skipTitleScreen: false,
        }}
      >
        <ForBetterOrBulkGame />
      </CabinetSetupContext.Provider>
    );
    expect(screen.getByTestId("fbb-game").getAttribute("data-fbb-loud")).toBe(
      "off"
    );
    expect(screen.getByTestId("fbb-game").getAttribute("data-crt-filter")).toBe(
      "off"
    );

    // Device reducedEffects also gates loud bursts off even with screenShake: "high".
    act(() => {
      setDeviceSettings({ reducedEffects: true });
    });
    rerender(
      <CabinetSetupContext.Provider
        value={{
          config: fromPartial<GameSetupConfig>({
            difficulty: "normal",
            screenShake: "high",
            crtFilter: "off",
          }),
          runRevision: 0,
          isSetupOpen: false,
          skipTitleScreen: false,
        }}
      >
        <ForBetterOrBulkGame />
      </CabinetSetupContext.Provider>
    );
    expect(screen.getByTestId("fbb-game").getAttribute("data-fbb-loud")).toBe(
      "off"
    );
  });

  it("freezes live gameplay ticks deterministically via HitStopClock on a burnt event", () => {
    stubLoud(true);
    // Pin performance.now() to a constant so this test proves hitStop advances
    // via fixed/clamped frame deltaMs on HitStopClock rather than wall-clock time.
    const nowSpy = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      render(<ForBetterOrBulkGame />);
      fireEvent.click(screen.getByRole("button", { name: "Start setup" }));
      expect(rafControl.active).toBe(true);

      // Step 1 triggers a burnt event which starts a 55ms hitStop.
      engineControl.nextEvents.push({
        type: "burnt",
        station: "grill-0",
        item: "hotdogs",
      });
      act(() => {
        rafControl.callback?.(TICK_MS);
      });
      const clockAfterBurn = screen.getByTestId("fbb-clock").textContent;

      // Advancing 3 frames (~50ms < 55ms) keeps gameplay frozen while HitStopClock ticks down.
      act(() => {
        for (let i = 0; i < 3; i++) rafControl.callback?.(TICK_MS);
      });
      expect(screen.getByTestId("fbb-clock").textContent).toBe(clockAfterBurn);

      // Advancing further frames expires the 55ms HitStopClock and resumes simulation.
      act(() => {
        for (let i = 0; i < 60; i++) rafControl.callback?.(TICK_MS);
      });
      expect(screen.getByTestId("fbb-clock").textContent).not.toBe(
        clockAfterBurn
      );
    } finally {
      nowSpy.mockRestore();
    }
  });
});
