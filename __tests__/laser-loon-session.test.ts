import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { useLaserLoonSession } from "@/components/laser-loon/useLaserLoonSession";
import * as laserLoonLib from "@/lib/laser-loon";
import { LOON_MAX_HITS, type PowerUp, type Target } from "@/lib/laser-loon";

vi.mock("@/lib/laser-loon", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/laser-loon")>();
  return {
    ...actual,
    checkLaserRayHit: vi.fn(
      (...args: Parameters<typeof actual.checkLaserRayHit>) =>
        actual.checkLaserRayHit(...args)
    ),
    updatePowerUps: vi.fn((...args: Parameters<typeof actual.updatePowerUps>) =>
      actual.updatePowerUps(...args)
    ),
  };
});

/**
 * The Laser Loon session hook on its own (#3436): advancing through acts and
 * resetting the run, without rendering the cabinet.
 */

function installFrameScheduler() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    })
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => {
      pending.delete(id);
    })
  );
  return {
    tick(timestamp: number) {
      const batch = [...pending.values()];
      pending.clear();
      act(() => {
        for (const cb of batch) cb(timestamp);
      });
    },
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A desktop cabinet: no touch, no reduced motion. */
const DESKTOP = {
  touch: false,
  touchHint: false,
  prefersReducedMotion: false,
  initialScreenShake: true,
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
    expect(result.current.activePowerUpTimeMs).toBe(0);
    expect(result.current.isPaused).toBe(false);
  });

  it("keeps the campaign as the default mode across a reset", () => {
    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    expect(result.current.mode).toBe("campaign");
    act(() => result.current.resetGame());
    expect(result.current.mode).toBe("campaign");
  });

  it("resets combat timers cleanly across startAct, startGame, and resetGame without inheriting prior combos", () => {
    const scheduler = installFrameScheduler();
    const canvas = document.createElement("canvas");
    const perfNowSpy = vi.spyOn(performance, "now");
    let perfMs = 1000;
    perfNowSpy.mockImplementation(() => perfMs);

    const killedTarget = fromPartial<Target>({
      id: 99,
      x: 400,
      y: 180,
      radius: 18,
      type: "mosquito",
      label: "Mosquito",
      color: "#fff",
      hp: 0,
      maxHp: 1,
      points: 10,
      pulsePhase: 0,
      frozenTimer: 0,
    });

    vi.mocked(laserLoonLib.checkLaserRayHit).mockReturnValue({
      updatedTargets: [],
      killedTargets: [killedTarget],
      damagedPoints: [],
      hitAny: true,
      ultimateGained: 0,
    });

    const pickup = fromPartial<PowerUp>({
      id: 1,
      type: "hotdish",
      label: "Hotdish Overdrive",
      color: "#f59e0b",
      durationMs: 5000,
      x: 120,
      y: 180,
      pulsePhase: 0,
    });

    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    (
      result.current.canvasRef as { current: HTMLCanvasElement | null }
    ).current = canvas;

    act(() => result.current.startAct(1));

    // Collect a power-up and build a 2x combo.
    vi.mocked(laserLoonLib.updatePowerUps).mockReturnValueOnce({
      remainingPowerUps: [],
      collectedPowerUp: pickup,
    });
    scheduler.tick(0);
    expect(result.current.activePowerUpType).toBe("hotdish");
    expect(result.current.activePowerUpTimeMs).toBe(5000);

    act(() => result.current.fireWeapon());
    perfMs += 500;
    act(() => result.current.fireWeapon());
    expect(result.current.combo).toBe(2);

    // startAct must clear activePowerUpTimeMs and reset lastComboTimeRef so the
    // very first kill in the new act starts at combo 1.
    act(() => result.current.startAct(2));
    expect(result.current.activePowerUpType).toBeNull();
    expect(result.current.activePowerUpTimeMs).toBe(0);
    expect(result.current.combo).toBe(0);
    expect(result.current.multiplier).toBe(1);

    perfMs += 500;
    act(() => result.current.fireWeapon());
    expect(result.current.combo).toBe(1);

    // startGame and resetGame also clear activePowerUpTimeMs cleanly.
    vi.mocked(laserLoonLib.updatePowerUps).mockReturnValueOnce({
      remainingPowerUps: [],
      collectedPowerUp: pickup,
    });
    scheduler.tick(32);
    expect(result.current.activePowerUpTimeMs).toBe(5000);

    act(() => result.current.startGame());
    expect(result.current.activePowerUpType).toBeNull();
    expect(result.current.activePowerUpTimeMs).toBe(0);

    act(() => result.current.startAct(1));
    vi.mocked(laserLoonLib.updatePowerUps).mockReturnValueOnce({
      remainingPowerUps: [],
      collectedPowerUp: pickup,
    });
    scheduler.tick(64);
    expect(result.current.activePowerUpTimeMs).toBe(5000);

    act(() => result.current.resetGame());
    expect(result.current.activePowerUpType).toBeNull();
    expect(result.current.activePowerUpTimeMs).toBe(0);
  });

  it("throttles activePowerUpTimeMs updates to 100ms steps and clears immediately at zero", () => {
    const scheduler = installFrameScheduler();
    const canvas = document.createElement("canvas");
    const pickup = fromPartial<PowerUp>({
      id: 2,
      type: "hotdish",
      label: "Hotdish Overdrive",
      color: "#f59e0b",
      durationMs: 300,
      x: 120,
      y: 180,
      pulsePhase: 0,
    });

    const { result } = renderHook(() => useLaserLoonSession(DESKTOP));
    (
      result.current.canvasRef as { current: HTMLCanvasElement | null }
    ).current = canvas;
    act(() => result.current.startAct(1));

    // Anchor loop at t=0 and collect a 300ms power-up.
    vi.mocked(laserLoonLib.updatePowerUps).mockReturnValueOnce({
      remainingPowerUps: [],
      collectedPowerUp: pickup,
    });
    scheduler.tick(0);
    expect(result.current.activePowerUpTimeMs).toBe(300);

    // 32ms + 32ms + 32ms = 96ms elapsed (204ms remaining -> still in 300ms step).
    scheduler.tick(32);
    expect(result.current.activePowerUpTimeMs).toBe(300);
    scheduler.tick(64);
    expect(result.current.activePowerUpTimeMs).toBe(300);
    scheduler.tick(96);
    expect(result.current.activePowerUpTimeMs).toBe(300);

    // Crossing 100ms elapsed (172ms remaining -> 200ms step).
    scheduler.tick(128);
    expect(result.current.activePowerUpTimeMs).toBe(200);

    // Reaching 300ms elapsed clears the power-up immediately.
    let ts = 128;
    for (let i = 0; i < 6; i++) {
      ts += 32;
      scheduler.tick(ts);
    }
    expect(result.current.activePowerUpType).toBeNull();
    expect(result.current.activePowerUpTimeMs).toBe(0);
  });
});
