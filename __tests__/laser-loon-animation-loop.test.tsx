// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  act,
  cleanup,
  renderHook,
} from "@testing-library/react";
import { LaserLoon } from "@/components/LaserLoon";
import { useLaserLoonSession } from "@/components/laser-loon/useLaserLoonSession";
import {
  CabinetPauseProvider,
  createPauseController,
} from "@/components/arcade/pause";
import {
  COMBO_TIMEOUT_MS,
  LOON_INVULNERABLE_MS,
  LOON_MAX_HITS,
  POWER_UP_CONFIGS,
  type PowerUp,
  type Target,
} from "@/lib/laser-loon";

const engineHooks = vi.hoisted(() => ({
  nextCollectedPowerUp: null as PowerUp | null,
  injectContactEnemy: false,
  nextLaserKill: null as Target | null,
  nextIceKill: null as Target | null,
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
      if (engineHooks.nextCollectedPowerUp) {
        const collectedPowerUp = engineHooks.nextCollectedPowerUp;
        engineHooks.nextCollectedPowerUp = null;
        return { remainingPowerUps: [], collectedPowerUp };
      }
      return actual.updatePowerUps(powerUps, dt, loonX, loonY, radius);
    },
    resolveLoonCollision: (
      input: Parameters<typeof actual.resolveLoonCollision>[0]
    ) => {
      if (engineHooks.injectContactEnemy) {
        engineHooks.injectContactEnemy = false;
        const contactTarget: Target = {
          id: 9999,
          type: "mosquito",
          x: input.loonX,
          y: input.loonY,
          vx: 0,
          vy: 0,
          radius: 18,
          hp: 1,
          maxHp: 1,
          points: 100,
          color: "#f43f5e",
          label: "Mosquito",
          pulsePhase: 0,
          frozenTimer: 0,
        };
        return actual.resolveLoonCollision({
          ...input,
          targets: [...input.targets, contactTarget],
        });
      }
      return actual.resolveLoonCollision(input);
    },
    checkLaserRayHit: (...args: Parameters<typeof actual.checkLaserRayHit>) => {
      if (engineHooks.nextLaserKill) {
        const killed = engineHooks.nextLaserKill;
        engineHooks.nextLaserKill = null;
        return {
          updatedTargets: args[5],
          killedTargets: [killed],
          damagedPoints: [],
          hitAny: true,
          ultimateGained: 0,
        };
      }
      return actual.checkLaserRayHit(...args);
    },
    updateIceBlocksAndCollisions: (
      ...args: Parameters<typeof actual.updateIceBlocksAndCollisions>
    ) => {
      if (engineHooks.nextIceKill) {
        const killed = engineHooks.nextIceKill;
        engineHooks.nextIceKill = null;
        return {
          updatedIceBlocks: args[0],
          updatedTargets: args[1],
          killedTargets: [killed],
          shatteredBlocks: [],
          frozenTargets: [],
          hitPoints: [],
        };
      }
      return actual.updateIceBlocksAndCollisions(...args);
    },
  };
});

/**
 * Issue #1589: the Laser Loon render loop runs on useAnimationFrame. The
 * frames are driven by the test, so these checks pin that the loop ticks
 * while playing, stops while halted or with a lost context, and cancels its
 * pending frame on unmount.
 */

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
    pendingCount: () => pending.size,
    tick(timestamp: number) {
      const batch = [...pending.values()];
      pending.clear();
      act(() => {
        for (const cb of batch) cb(timestamp);
      });
    },
  };
}

let scheduler: ReturnType<typeof installFrameScheduler>;

beforeEach(() => {
  engineHooks.nextCollectedPowerUp = null;
  engineHooks.injectContactEnemy = false;
  engineHooks.nextLaserKill = null;
  engineHooks.nextIceKill = null;
  scheduler = installFrameScheduler();
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("canvas").forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function startCampaign(): HTMLCanvasElement {
  render(<LaserLoon />);
  fireEvent.click(
    screen.getAllByRole("button", { name: /START CAMPAIGN/i })[0]
  );
  fireEvent.click(screen.getByRole("button", { name: /ENGAGE STAGE/i }));
  const canvas = document.querySelector("canvas");
  if (!canvas) throw new Error("Laser Loon canvas not rendered");
  return canvas;
}

function backdropPaints(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext("2d") as unknown as {
    fillRect: { mock: { calls: unknown[] } };
  };
  return ctx.fillRect.mock.calls.length;
}

describe("Laser Loon render loop on useAnimationFrame (#1589)", () => {
  it("paints a frame on every tick while playing", () => {
    const canvas = startCampaign();
    expect(scheduler.pendingCount()).toBeGreaterThan(0);

    scheduler.tick(16);
    const afterFirst = backdropPaints(canvas);
    expect(afterFirst).toBeGreaterThan(0);

    scheduler.tick(32);
    expect(backdropPaints(canvas)).toBeGreaterThan(afterFirst);
    expect(scheduler.pendingCount()).toBeGreaterThan(0);
  });

  it("stops scheduling frames while paused and resumes after", () => {
    const canvas = startCampaign();
    scheduler.tick(16);

    const playfield = screen.getByRole("application", {
      name: /Laser Loon Arcade Game/i,
    }).parentElement as HTMLElement;
    fireEvent.keyDown(playfield, { key: "p" });
    expect(screen.getByText(/GAME PAUSED/i)).toBeDefined();

    const paused = backdropPaints(canvas);
    scheduler.tick(48);
    scheduler.tick(64);
    expect(backdropPaints(canvas)).toBe(paused);

    fireEvent.keyDown(playfield, { key: "p" });
    scheduler.tick(80);
    expect(backdropPaints(canvas)).toBeGreaterThan(paused);
  });

  it("halts on a lost context and restarts when it is restored", () => {
    const canvas = startCampaign();
    scheduler.tick(16);

    const lost = new Event("contextlost", { cancelable: true });
    act(() => {
      canvas.dispatchEvent(lost);
    });
    expect(lost.defaultPrevented).toBe(true);

    const atLoss = backdropPaints(canvas);
    scheduler.tick(32);
    expect(backdropPaints(canvas)).toBe(atLoss);

    act(() => {
      canvas.dispatchEvent(new Event("contextrestored"));
    });
    scheduler.tick(48);
    expect(backdropPaints(canvas)).toBeGreaterThan(atLoss);
  });

  it("cancels its pending frame on unmount", () => {
    const canvas = startCampaign();
    scheduler.tick(16);
    const painted = backdropPaints(canvas);
    cleanup();
    expect(scheduler.pendingCount()).toBe(0);
    scheduler.tick(32);
    expect(backdropPaints(canvas)).toBe(painted);
  });
});

type HaltKind = "manual-pause" | "overlay-museum" | "tab-blur";

const DESKTOP_OPTIONS = {
  touch: false,
  touchHint: false,
  prefersReducedMotion: false,
};

function makeKillTarget(id: number): Target {
  return {
    id,
    type: "mosquito",
    x: 320,
    y: 180,
    vx: 0,
    vy: 0,
    radius: 18,
    hp: 1,
    maxHp: 1,
    points: 100,
    color: "#38bdf8",
    label: "Mosquito",
    pulsePhase: 0,
    frozenTimer: 0,
  };
}

function makePowerUp(type: PowerUp["type"]): PowerUp {
  const cfg = POWER_UP_CONFIGS[type];
  return {
    id: 700,
    type,
    x: 120,
    y: 180,
    vx: 0,
    vy: 0,
    label: cfg.label,
    color: cfg.color,
    durationMs: cfg.durationMs,
    pulsePhase: 0,
  };
}

function createSimClockDriver() {
  let rafTime = 0;
  return {
    /** Anchors useAnimationFrame after start or resume (first frame receives deltaMs = 0). */
    anchor() {
      rafTime += 16;
      scheduler.tick(rafTime);
    },
    /** Advances simulation time by exact ms in <=25ms steps (below maxDeltaMs = 32). */
    advance(ms: number) {
      let remaining = ms;
      while (remaining > 0) {
        const step = Math.min(25, remaining);
        rafTime += step;
        scheduler.tick(rafTime);
        remaining -= step;
      }
    },
  };
}

function mountSessionWithCanvas() {
  const pauseController = createPauseController();
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 420;
  document.body.appendChild(canvas);

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <CabinetPauseProvider controller={pauseController}>
      {children}
    </CabinetPauseProvider>
  );

  const hook = renderHook(() => useLaserLoonSession(DESKTOP_OPTIONS), {
    wrapper,
  });

  act(() => {
    (
      hook.result.current.canvasRef as { current: HTMLCanvasElement | null }
    ).current = canvas;
    hook.result.current.startAct(1);
  });

  return { hook, canvas, pauseController };
}

function haltSession(
  kind: HaltKind,
  hook: ReturnType<typeof mountSessionWithCanvas>["hook"],
  pauseController: ReturnType<typeof createPauseController>
) {
  if (kind === "manual-pause") {
    act(() => hook.result.current.togglePause());
  } else if (kind === "overlay-museum") {
    act(() => hook.result.current.setShowMuseum(true));
  } else {
    act(() => pauseController.pause("blur"));
  }
}

function resumeSession(
  kind: HaltKind,
  hook: ReturnType<typeof mountSessionWithCanvas>["hook"],
  pauseController: ReturnType<typeof createPauseController>
) {
  if (kind === "manual-pause") {
    act(() => hook.result.current.togglePause());
  } else if (kind === "overlay-museum") {
    act(() => hook.result.current.setShowMuseum(false));
  } else {
    act(() => {
      pauseController.resume("blur");
      hook.result.current.setIsPaused(false);
    });
  }
}

describe("Laser Loon simulation clock combat timers", () => {
  const haltKinds: readonly HaltKind[] = [
    "manual-pause",
    "overlay-museum",
    "tab-blur",
  ];

  it.each(haltKinds)(
    "freezes power-up duration during %s and resumes with exact remaining time",
    (kind) => {
      let wallNow = 10_000;
      vi.spyOn(Date, "now").mockImplementation(() => wallNow);
      vi.spyOn(performance, "now").mockImplementation(() => wallNow);

      const { hook, pauseController } = mountSessionWithCanvas();
      const sim = createSimClockDriver();
      sim.anchor();

      // Collect North Star power-up (5000ms)
      engineHooks.nextCollectedPowerUp = makePowerUp("north-star");
      sim.advance(25);
      expect(hook.result.current.activePowerUpType).toBe("north-star");
      expect(hook.result.current.activePowerUpTimeMs).toBe(5000);

      // Consume 1000ms of active simulation time
      sim.advance(1000);
      expect(hook.result.current.activePowerUpType).toBe("north-star");
      expect(hook.result.current.activePowerUpTimeMs).toBe(4000);

      // Halt and jump wall clock far past the 5000ms duration
      haltSession(kind, hook, pauseController);
      wallNow += 30_000;
      sim.advance(500); // Loop is halted; frames do not execute
      expect(hook.result.current.activePowerUpType).toBe("north-star");
      expect(hook.result.current.activePowerUpTimeMs).toBe(4000);

      // Resume: first frame has deltaMs = 0, so remaining time is untouched
      resumeSession(kind, hook, pauseController);
      sim.anchor();
      expect(hook.result.current.activePowerUpType).toBe("north-star");
      expect(hook.result.current.activePowerUpTimeMs).toBe(4000);

      // Advance 3900ms: still active with 100ms remaining
      sim.advance(3900);
      expect(hook.result.current.activePowerUpType).toBe("north-star");
      expect(hook.result.current.activePowerUpTimeMs).toBe(100);

      // Advance final 100ms: clears immediately at 0ms
      sim.advance(100);
      expect(hook.result.current.activePowerUpType).toBeNull();
      expect(hook.result.current.activePowerUpTimeMs).toBe(0);
    }
  );

  it.each(haltKinds)(
    "freezes 1500ms post-hit invulnerability and blink during %s",
    (kind) => {
      let wallNow = 20_000;
      vi.spyOn(Date, "now").mockImplementation(() => wallNow);
      vi.spyOn(performance, "now").mockImplementation(() => wallNow);

      const { hook, canvas, pauseController } = mountSessionWithCanvas();
      const sim = createSimClockDriver();
      sim.anchor();

      // First hit: drops from 3 to 2 hits and starts 1500ms invulnerability
      engineHooks.injectContactEnemy = true;
      sim.advance(25);
      expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS - 1);

      // 500ms of active sim time: still invulnerable
      sim.advance(500);
      engineHooks.injectContactEnemy = true;
      sim.advance(25);
      expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS - 1);

      // Halt and jump wall clock far past LOON_INVULNERABLE_MS (1500ms)
      haltSession(kind, hook, pauseController);
      wallNow += 30_000;
      resumeSession(kind, hook, pauseController);
      sim.anchor();

      // Track canvas globalAlpha writes during blink rendering on next frame
      const ctx = canvas.getContext("2d");
      expect(ctx).not.toBeNull();
      const alphas: number[] = [];
      let alphaValue = 1;
      Object.defineProperty(ctx, "globalAlpha", {
        configurable: true,
        get: () => alphaValue,
        set: (v: number) => {
          alphaValue = v;
          alphas.push(v);
        },
      });

      // Advance 900ms (total 1425ms < 1500ms): still blinking & invulnerable
      sim.advance(900);
      expect(alphas.some((a) => a === 0.25 || a === 0.9)).toBe(true);
      engineHooks.injectContactEnemy = true;
      sim.advance(25);
      expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS - 1);

      // Advance past remaining invulnerability window (total >= 1500ms)
      sim.advance(LOON_INVULNERABLE_MS - 1450);
      engineHooks.injectContactEnemy = true;
      sim.advance(25);
      expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS - 2);
    }
  );

  it.each(haltKinds)(
    "freezes 1800ms combo timeout during %s and extends/expires on simulation time",
    (kind) => {
      let wallNow = 30_000;
      vi.spyOn(Date, "now").mockImplementation(() => wallNow);
      vi.spyOn(performance, "now").mockImplementation(() => wallNow);

      const { hook, pauseController } = mountSessionWithCanvas();
      const sim = createSimClockDriver();
      sim.anchor();

      // Kill #1 via laser
      engineHooks.nextLaserKill = makeKillTarget(1);
      wallNow += 500; // Satisfy weapon fire cooldown
      act(() => hook.result.current.fireWeapon());
      expect(hook.result.current.combo).toBe(1);

      // Kill #2 via laser 200ms sim time later -> 2x combo
      sim.advance(200);
      engineHooks.nextLaserKill = makeKillTarget(2);
      wallNow += 500;
      act(() => hook.result.current.fireWeapon());
      expect(hook.result.current.combo).toBe(2);

      // Advance 1000ms sim time (< 1800ms)
      sim.advance(1000);
      expect(hook.result.current.combo).toBe(2);

      // Halt and jump wall clock far past COMBO_TIMEOUT_MS (1800ms)
      haltSession(kind, hook, pauseController);
      wallNow += 30_000;
      resumeSession(kind, hook, pauseController);
      sim.anchor();
      expect(hook.result.current.combo).toBe(2);

      // Kill #3 via ice block 500ms sim time later (1500ms < 1800ms since kill #2)
      sim.advance(475);
      engineHooks.nextIceKill = makeKillTarget(3);
      sim.advance(25);
      expect(hook.result.current.combo).toBe(3);
      expect(hook.result.current.multiplier).toBe(2);

      // Advance 1750ms sim time: combo still active
      sim.advance(COMBO_TIMEOUT_MS - 50);
      expect(hook.result.current.combo).toBe(3);

      // Advance final 50ms: combo expires cleanly
      sim.advance(50);
      expect(hook.result.current.combo).toBe(0);
      expect(hook.result.current.multiplier).toBe(1);
    }
  );

  it("resets combat timers cleanly across startAct, retryAct, startGame, and resetGame", () => {
    let wallNow = 40_000;
    vi.spyOn(Date, "now").mockImplementation(() => wallNow);
    vi.spyOn(performance, "now").mockImplementation(() => wallNow);

    const { hook } = mountSessionWithCanvas();
    const sim = createSimClockDriver();
    sim.anchor();

    const buildActiveCombatTimers = () => {
      engineHooks.nextCollectedPowerUp = makePowerUp("pronto-pup");
      sim.advance(25);
      expect(hook.result.current.activePowerUpType).toBe("pronto-pup");
      expect(hook.result.current.activePowerUpTimeMs).toBeGreaterThan(0);

      engineHooks.nextLaserKill = makeKillTarget(10);
      wallNow += 500;
      act(() => hook.result.current.fireWeapon());
      sim.advance(100);
      engineHooks.nextLaserKill = makeKillTarget(11);
      wallNow += 500;
      act(() => hook.result.current.fireWeapon());
      expect(hook.result.current.combo).toBeGreaterThanOrEqual(2);
    };

    // 1. startAct resets power-up, combo, invulnerability, and prevents inherited combo
    buildActiveCombatTimers();
    act(() => hook.result.current.startAct(2));
    expect(hook.result.current.activePowerUpType).toBeNull();
    expect(hook.result.current.activePowerUpTimeMs).toBe(0);
    expect(hook.result.current.combo).toBe(0);
    expect(hook.result.current.multiplier).toBe(1);

    // Immediate kill at simClock = 0 must start at combo 1 (no inherited combo)
    engineHooks.nextLaserKill = makeKillTarget(12);
    wallNow += 500;
    act(() => hook.result.current.fireWeapon());
    expect(hook.result.current.combo).toBe(1);

    // Immediate enemy contact must hit (no leftover invulnerability or shield)
    engineHooks.injectContactEnemy = true;
    sim.advance(25);
    expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS - 1);

    // 2. retryAct resets power-up, combo, and invulnerability
    buildActiveCombatTimers();
    act(() => hook.result.current.retryAct());
    expect(hook.result.current.activePowerUpType).toBeNull();
    expect(hook.result.current.activePowerUpTimeMs).toBe(0);
    expect(hook.result.current.combo).toBe(0);
    expect(hook.result.current.multiplier).toBe(1);
    expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS);

    engineHooks.injectContactEnemy = true;
    sim.advance(25);
    expect(hook.result.current.hitsLeft).toBe(LOON_MAX_HITS - 1);

    // 3. startGame resets all timers
    buildActiveCombatTimers();
    act(() => hook.result.current.startGame());
    expect(hook.result.current.activePowerUpType).toBeNull();
    expect(hook.result.current.activePowerUpTimeMs).toBe(0);
    expect(hook.result.current.combo).toBe(0);
    expect(hook.result.current.multiplier).toBe(1);

    // 4. resetGame resets all timers
    act(() => hook.result.current.startAct(1));
    buildActiveCombatTimers();
    act(() => hook.result.current.resetGame());
    expect(hook.result.current.activePowerUpType).toBeNull();
    expect(hook.result.current.activePowerUpTimeMs).toBe(0);
    expect(hook.result.current.combo).toBe(0);
    expect(hook.result.current.multiplier).toBe(1);
  });
});
