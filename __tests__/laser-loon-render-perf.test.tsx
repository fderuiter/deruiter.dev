// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  act,
  cleanup,
} from "@testing-library/react";
import { LaserLoon } from "@/components/LaserLoon";
import {
  ENEMY_SILHOUETTE_TYPES,
  drawEnemySilhouette,
  drawLoon,
} from "@/components/laser-loon/scene-art";
import {
  POWER_UP_CONFIGS,
  updateShockwaves,
  updateShockwavesInPlace,
  type IceBlock,
  type PowerUp,
  type Shockwave,
  type Target,
} from "@/lib/laser-loon";

const perfHooks = vi.hoisted(() => ({
  activePowerUp: null as PowerUp | null,
  collectedPowerUp: null as PowerUp | null,
  activeIceBlock: null as IceBlock | null,
  activeEnemy: null as Target | null,
}));

vi.mock("@/lib/laser-loon", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/laser-loon")>();
  return {
    ...actual,
    updatePowerUps: (
      powerUps: Parameters<typeof actual.updatePowerUps>[0],
      dt: Parameters<typeof actual.updatePowerUps>[1],
      loonX: Parameters<typeof actual.updatePowerUps>[2],
      loonY: Parameters<typeof actual.updatePowerUps>[3],
      radius: Parameters<typeof actual.updatePowerUps>[4]
    ) => {
      const collected = perfHooks.collectedPowerUp;
      perfHooks.collectedPowerUp = null;
      if (perfHooks.activePowerUp || collected) {
        return {
          remainingPowerUps: perfHooks.activePowerUp
            ? [perfHooks.activePowerUp]
            : powerUps,
          collectedPowerUp: collected,
        };
      }
      return actual.updatePowerUps(powerUps, dt, loonX, loonY, radius);
    },
    updateIceBlocksAndCollisions: (
      ...args: Parameters<typeof actual.updateIceBlocksAndCollisions>
    ) => {
      if (perfHooks.activeIceBlock) {
        return {
          updatedIceBlocks: [perfHooks.activeIceBlock],
          updatedTargets: args[1],
          killedTargets: [],
          shatteredBlocks: [],
          frozenTargets: [],
          hitPoints: [],
        };
      }
      return actual.updateIceBlocksAndCollisions(...args);
    },
    updateTargetsPosition: (
      ...args: Parameters<typeof actual.updateTargetsPosition>
    ) => {
      if (perfHooks.activeEnemy) {
        return [perfHooks.activeEnemy];
      }
      return actual.updateTargetsPosition(...args);
    },
  };
});

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playHover: vi.fn(),
    playSubmit: vi.fn(),
    playSuccess: vi.fn(),
    playLaser: vi.fn(),
  }),
}));

vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({ announce: vi.fn() }),
}));

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({
    recordEvent: vi.fn().mockResolvedValue(true),
  }),
}));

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

function instrumentShadowBlur(ctx: CanvasRenderingContext2D) {
  let shadowBlurValue = 0;
  let nonZeroWrites = 0;
  let totalWrites = 0;
  Object.defineProperty(ctx, "shadowBlur", {
    configurable: true,
    get: () => shadowBlurValue,
    set: (value: number) => {
      totalWrites += 1;
      shadowBlurValue = value;
      if (value > 0) {
        nonZeroWrites += 1;
      }
    },
  });
  return {
    reset() {
      nonZeroWrites = 0;
      totalWrites = 0;
    },
    get nonZeroWrites() {
      return nonZeroWrites;
    },
    get totalWrites() {
      return totalWrites;
    },
  };
}

let scheduler: ReturnType<typeof installFrameScheduler>;

beforeEach(() => {
  perfHooks.activePowerUp = null;
  perfHooks.collectedPowerUp = null;
  perfHooks.activeIceBlock = null;
  perfHooks.activeEnemy = null;
  scheduler = installFrameScheduler();
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("canvas").forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Laser Loon render performance & in-place shockwave invariants", () => {
  it("updates and compacts shockwaves in place without allocating new arrays or objects", () => {
    const surviving: Shockwave = {
      id: 1,
      x: 120,
      y: 180,
      radius: 20,
      maxRadius: 200,
      speed: 12,
      alpha: 1,
      color: "#22d3ee",
    };
    const expiring: Shockwave = {
      id: 2,
      x: 120,
      y: 180,
      radius: 198,
      maxRadius: 200,
      speed: 12,
      alpha: 0.1,
      color: "#f43f5e",
    };
    const alsoSurviving: Shockwave = {
      id: 3,
      x: 120,
      y: 180,
      radius: 50,
      maxRadius: 250,
      speed: 10,
      alpha: 0.9,
      color: "#10b981",
    };

    const pureInput: Shockwave[] = [
      { ...surviving },
      { ...expiring },
      { ...alsoSurviving },
    ];
    const inPlaceList: Shockwave[] = [surviving, expiring, alsoSurviving];

    const pureResult = updateShockwaves(pureInput, 1);
    const inPlaceResult = updateShockwavesInPlace(inPlaceList, 1);

    // Exact same array reference and exact same surviving Shockwave objects.
    expect(inPlaceResult).toBe(inPlaceList);
    expect(inPlaceList).toHaveLength(2);
    expect(inPlaceList[0]).toBe(surviving);
    expect(inPlaceList[1]).toBe(alsoSurviving);
    expect(inPlaceList).toEqual(pureResult);
  });

  it("draws loon eye glow and enemy contact shadows with zero shadowBlur and zero main-context gradients", () => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Expected 2D canvas context");

    const blurTracker = instrumentShadowBlur(ctx);
    const radialSpy = vi.spyOn(ctx, "createRadialGradient");
    const linearSpy = vi.spyOn(ctx, "createLinearGradient");
    const drawImageSpy = vi.spyOn(ctx, "drawImage");

    const sampleEnemy: Target = {
      id: 1,
      x: 240,
      y: 160,
      vx: -1,
      vy: 0,
      radius: 22,
      type: "mosquito",
      label: "Mosquito",
      color: "#f43f5e",
      hp: 3,
      maxHp: 3,
      points: 100,
      pulsePhase: 0.5,
      frozenTimer: 0,
    };

    // Warm up caches
    drawLoon(ctx, "#ef4444", { timeMs: 100, isFiring: false, recoil: 0 });
    drawLoon(ctx, "#22d3ee", { timeMs: 200, isFiring: true, recoil: 0.8 });
    for (const type of ENEMY_SILHOUETTE_TYPES) {
      drawEnemySilhouette(ctx, { ...sampleEnemy, type });
    }

    blurTracker.reset();
    radialSpy.mockClear();
    linearSpy.mockClear();
    drawImageSpy.mockClear();

    // Steady-state frames
    drawLoon(ctx, "#ef4444", { timeMs: 300, isFiring: false, recoil: 0 });
    drawLoon(ctx, "#22d3ee", { timeMs: 400, isFiring: true, recoil: 0.5 });
    for (const type of ENEMY_SILHOUETTE_TYPES) {
      drawEnemySilhouette(ctx, { ...sampleEnemy, type, pulsePhase: 1.1 });
    }

    expect(blurTracker.totalWrites).toBe(0);
    expect(blurTracker.nonZeroWrites).toBe(0);
    expect(radialSpy).not.toHaveBeenCalled();
    expect(linearSpy).not.toHaveBeenCalled();
    expect(drawImageSpy).toHaveBeenCalled();
  });

  it("falls back cleanly with zero shadowBlur when offscreen canvas contexts are unavailable", () => {
    const mainCanvas = document.createElement("canvas");
    const mainCtx = mainCanvas.getContext("2d");
    if (!mainCtx) throw new Error("Expected 2D canvas context");
    const blurTracker = instrumentShadowBlur(mainCtx);

    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ..._args: Parameters<typeof originalGetContext>
    ) {
      if (this === mainCanvas) {
        return mainCtx;
      }
      return null;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const target: Target = {
        id: 42,
        x: 300,
        y: 180,
        vx: 0,
        vy: 0,
        radius: 37, // uncached radius bucket to force cache miss -> null fallback
        type: "butter-colossus",
        label: "Butter Colossus",
        color: "#f59e0b",
        hp: 10,
        maxHp: 10,
        points: 500,
        pulsePhase: 0.8,
        frozenTimer: 10,
      };
      expect(() =>
        drawLoon(mainCtx, "#38bdf8", {
          timeMs: 500,
          isFiring: true,
          recoil: 0.4,
        })
      ).not.toThrow();
      expect(() => drawEnemySilhouette(mainCtx, target)).not.toThrow();
      expect(blurTracker.totalWrites).toBe(0);
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it("runs steady-state LaserLoon frames with zero shadowBlur and zero per-frame gradients across all active VFX", () => {
    render(<LaserLoon />);

    // Enter Sandbox Mode so play starts immediately and Tremolo is available.
    fireEvent.click(screen.getAllByRole("button", { name: /SANDBOX/i })[0]);

    const canvas = document.querySelector("canvas");
    if (!canvas) throw new Error("Laser Loon canvas not rendered");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Expected 2D canvas context");

    // Select Aurora Wave weapon so the multi-spectral beam gradient path runs.
    const auroraButton = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes("Aurora (3)"));
    if (!auroraButton) throw new Error("Aurora weapon button not found");
    fireEvent.click(auroraButton);

    // Inject active floating power-up, Pronto Pup shield collection, active ice block, and enemy.
    perfHooks.activePowerUp = {
      id: 101,
      x: 340,
      y: 160,
      vx: -0.5,
      vy: 0,
      type: "hotdish",
      label: POWER_UP_CONFIGS.hotdish.label,
      color: POWER_UP_CONFIGS.hotdish.color,
      pulsePhase: 0.4,
      durationMs: POWER_UP_CONFIGS.hotdish.durationMs,
    };
    perfHooks.collectedPowerUp = {
      id: 102,
      x: 120,
      y: 180,
      vx: 0,
      vy: 0,
      type: "pronto-pup",
      label: POWER_UP_CONFIGS["pronto-pup"].label,
      color: POWER_UP_CONFIGS["pronto-pup"].color,
      pulsePhase: 0,
      durationMs: POWER_UP_CONFIGS["pronto-pup"].durationMs,
    };
    perfHooks.activeIceBlock = {
      id: 201,
      x: 280,
      y: 140,
      vx: 2,
      vy: 0,
      size: 24,
      rotation: 0.3,
      vRot: 0.05,
      hp: 3,
    };
    perfHooks.activeEnemy = {
      id: 301,
      x: 520,
      y: 180,
      vx: -1,
      vy: 0,
      radius: 22,
      type: "seal-guardian",
      label: "Seal Drone",
      color: "#10b981",
      hp: 8,
      maxHp: 8,
      points: 200,
      pulsePhase: 0.9,
      frozenTimer: 0,
    };

    // Trigger Ultimate Tremolo to spawn shockwaves, particles, and floating text.
    const tremoloBtn = screen.getByRole("button", {
      name: "Trigger Loon Tremolo",
    });
    fireEvent.click(tremoloBtn);

    // Hold fire on the canvas so the aurora-wave beam draws every frame.
    fireEvent.pointerDown(canvas, {
      clientX: 460,
      clientY: 180,
      pointerId: 1,
      pointerType: "mouse",
    });

    const blurTracker = instrumentShadowBlur(ctx);
    const radialSpy = vi.spyOn(ctx, "createRadialGradient");
    const linearSpy = vi.spyOn(ctx, "createLinearGradient");
    const drawImageSpy = vi.spyOn(ctx, "drawImage");
    const strokeTextSpy = vi.spyOn(ctx, "strokeText");
    const fillTextSpy = vi.spyOn(ctx, "fillText");

    // Warm-up frames: populates OffscreenSurfaceCache stamps and WeakMap aurora beam gradient.
    scheduler.tick(1000);
    scheduler.tick(1016);

    // Zero shadowBlur even during warm-up, and aurora-wave caches its linear gradient once.
    expect(blurTracker.nonZeroWrites).toBe(0);
    expect(linearSpy).toHaveBeenCalledTimes(1);

    // Reset counters before steady-state frames.
    blurTracker.reset();
    radialSpy.mockClear();
    linearSpy.mockClear();
    drawImageSpy.mockClear();
    strokeTextSpy.mockClear();
    fillTextSpy.mockClear();

    // Steady-state frames with active particles, floating texts, enemy, power-up,
    // ice block, shockwave, Pronto Pup shield, loon eye, and aurora-wave beam.
    scheduler.tick(1032);
    scheduler.tick(1048);
    scheduler.tick(1064);

    expect(blurTracker.totalWrites).toBe(0);
    expect(blurTracker.nonZeroWrites).toBe(0);
    expect(radialSpy).not.toHaveBeenCalled();
    expect(linearSpy).not.toHaveBeenCalled();
    expect(drawImageSpy).toHaveBeenCalled();
    expect(strokeTextSpy).toHaveBeenCalled();
    expect(fillTextSpy).toHaveBeenCalled();
  });
});
