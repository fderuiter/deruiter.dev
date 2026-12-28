import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { useLaserLoonSession } from "@/components/laser-loon/useLaserLoonSession";
import * as laserLoonLib from "@/lib/laser-loon";
import { LOON_MAX_HITS } from "@/lib/laser-loon";

/**
 * The Laser Loon session hook on its own (#3436): advancing through acts and
 * resetting the run, without rendering the cabinet.
 */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A desktop cabinet: no touch, no reduced motion. */
const DESKTOP = {
  touch: false,
  touchHint: false,
  prefersReducedMotion: false,
};

describe("useLaserLoonSession", () => {
  it("starts an act at full health, then advances to the next act's intro", () => {
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));

    act(() => result.current.startAct(1));
    expect(result.current.currentActNum).toBe(1);
    expect(result.current.gameState).toBe("playing");
    expect(result.current.hitsLeft).toBe(LOON_MAX_HITS);
    expect(result.current.actKills).toBe(0);
    expect(result.current.isPaused).toBe(false);

    act(() => result.current.advanceToNextAct());
    expect(result.current.currentActNum).toBe(2);
    expect(result.current.gameState).toBe("act-intro");
    expect(result.current.actKills).toBe(0);
    expect(result.current.currentAct).toBeDefined();
  });

  it("starts the next act where the intro left off", () => {
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    act(() => result.current.startAct(1));
    act(() => result.current.advanceToNextAct());
    act(() => result.current.startAct(result.current.currentActNum));
    expect(result.current.currentActNum).toBe(2);
    expect(result.current.gameState).toBe("playing");
  });

  it("resets the run to idle with a clean score and no boss", () => {
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    act(() => result.current.startGame());
    act(() => result.current.resetGame());

    expect(result.current.gameState).toBe("idle");
    expect(result.current.score).toBe(0);
    expect(result.current.combo).toBe(0);
    expect(result.current.maxCombo).toBe(0);
    expect(result.current.multiplier).toBe(1);
    expect(result.current.ultimateMeter).toBe(0);
    expect(result.current.bossActive).toBe(false);
    expect(result.current.activePowerUpType).toBeNull();
    expect(result.current.isPaused).toBe(false);
  });

  it("keeps the campaign as the default mode across a reset", () => {
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    expect(result.current.mode).toBe("campaign");
    act(() => result.current.resetGame());
    expect(result.current.mode).toBe("campaign");
  });

  it("exposes isHalted for pause, museum, menu, and Field Manual states", () => {
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    expect(result.current.isHalted).toBe(false);

    act(() => result.current.setIsPaused(true));
    expect(result.current.isHalted).toBe(true);
    act(() => result.current.setIsPaused(false));
    expect(result.current.isHalted).toBe(false);

    act(() => result.current.setShowMuseum(true));
    expect(result.current.isHalted).toBe(true);
    act(() => result.current.setShowMuseum(false));
    expect(result.current.isHalted).toBe(false);

    act(() => result.current.setShowMenu(true));
    expect(result.current.isHalted).toBe(true);
    act(() => result.current.setShowMenu(false));
    expect(result.current.isHalted).toBe(false);

    act(() => result.current.setIsManualOpen(true));
    expect(result.current.isHalted).toBe(true);
    act(() => result.current.setIsManualOpen(false));
    expect(result.current.isHalted).toBe(false);
  });

  it("blocks fireUltimateTremolo when paused, halted by modals, or outside active play, while allowing Sandbox active play", () => {
    const tremoloSpy = vi.spyOn(laserLoonLib, "triggerUltimateTremolo");
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));

    // Enter sandbox mode (sets gameState to "playing" and allows Tremolo without meter charge).
    act(() => result.current.chooseMode("sandbox"));
    expect(result.current.gameState).toBe("playing");

    // Blocked when paused
    act(() => result.current.setIsPaused(true));
    act(() => result.current.fireUltimateTremolo());
    expect(tremoloSpy).not.toHaveBeenCalled();
    act(() => result.current.setIsPaused(false));

    // Blocked when Flag Museum is open
    act(() => result.current.setShowMuseum(true));
    act(() => result.current.fireUltimateTremolo());
    expect(tremoloSpy).not.toHaveBeenCalled();
    act(() => result.current.setShowMuseum(false));

    // Blocked when menu sheet is open
    act(() => result.current.setShowMenu(true));
    act(() => result.current.fireUltimateTremolo());
    expect(tremoloSpy).not.toHaveBeenCalled();
    act(() => result.current.setShowMenu(false));

    // Blocked when Field Manual is open
    act(() => result.current.setIsManualOpen(true));
    act(() => result.current.fireUltimateTremolo());
    expect(tremoloSpy).not.toHaveBeenCalled();
    act(() => result.current.setIsManualOpen(false));

    // Blocked on non-playing overlays (e.g., act-intro)
    act(() => result.current.advanceToNextAct());
    expect(result.current.gameState).toBe("act-intro");
    act(() => result.current.fireUltimateTremolo());
    expect(tremoloSpy).not.toHaveBeenCalled();

    // Allowed during active play in Sandbox mode
    act(() => result.current.chooseMode("sandbox"));
    act(() => result.current.spawnTarget(800, 500));
    act(() => result.current.fireUltimateTremolo());
    expect(tremoloSpy).toHaveBeenCalledTimes(1);
    expect(result.current.score).toBeGreaterThan(0);
  });

  it("blocks gameplay hotkeys while Field Manual, menu, or museum is open, allows clean fire release, and preserves Spacebar resume from pause", () => {
    const tremoloSpy = vi.spyOn(laserLoonLib, "triggerUltimateTremolo");
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    const keyAction = <
      A extends Parameters<typeof result.current.handleAction>[0]["action"],
    >(
      action: A,
      phase: "down" | "up"
    ) => ({
      action,
      phase,
      source: "keyboard" as const,
      repeat: false,
      preventDefault: vi.fn(),
    });

    act(() => result.current.chooseMode("sandbox"));
    const initialY = result.current.loonPosRef.current.targetY;
    expect(result.current.laserType).toBe("ruby-laser");

    // Hold fire before opening the Field Manual
    result.current.isFiringRef.current = true;
    act(() => result.current.setIsManualOpen(true));

    // Fire key-up still releases held fire cleanly while modal is open
    act(() => result.current.handleAction(keyAction("fire", "up")));
    expect(result.current.isFiringRef.current).toBe(false);

    // Gameplay key-down actions are ignored while Field Manual is open
    act(() => {
      result.current.handleAction(keyAction("tremolo", "down"));
      result.current.handleAction(keyAction("move-up", "down"));
      result.current.handleAction(keyAction("optic-2", "down"));
      result.current.handleAction(keyAction("pause", "down"));
      result.current.handleAction(keyAction("fire", "down"));
    });

    expect(tremoloSpy).not.toHaveBeenCalled();
    expect(result.current.loonPosRef.current.targetY).toBe(initialY);
    expect(result.current.laserType).toBe("ruby-laser");
    expect(result.current.isPaused).toBe(false);
    expect(result.current.isFiringRef.current).toBe(false);

    // Close Field Manual, pause, then verify Spacebar resumes from pause
    act(() => result.current.setIsManualOpen(false));
    act(() => result.current.handleAction(keyAction("pause", "down")));
    expect(result.current.isPaused).toBe(true);

    act(() => result.current.handleAction(keyAction("fire", "down")));
    expect(result.current.isPaused).toBe(false);
  });
});
