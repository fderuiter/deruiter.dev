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
import { fromPartial } from "@total-typescript/shoehorn";
import { LaserLoon } from "@/components/LaserLoon";
import {
  CabinetPauseProvider,
  createPauseController,
  type PauseController,
} from "@/components/arcade/pause";
import * as laserLoonLib from "@/lib/laser-loon";
import {
  COMBO_TIMEOUT_MS,
  LOON_INVULNERABLE_MS,
  type PowerUp,
  type Target,
} from "@/lib/laser-loon";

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
    updateTargetsPosition: vi.fn(
      (...args: Parameters<typeof actual.updateTargetsPosition>) =>
        actual.updateTargetsPosition(...args)
    ),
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
  scheduler = installFrameScheduler();
});

afterEach(() => {
  cleanup();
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

type HaltKind = "manual pause" | "overlay halt" | "tab blur";

function startCampaignWithPause(controller: PauseController) {
  render(
    <CabinetPauseProvider controller={controller}>
      <LaserLoon />
    </CabinetPauseProvider>
  );
  fireEvent.click(
    screen.getAllByRole("button", { name: /START CAMPAIGN/i })[0]
  );
  fireEvent.click(screen.getByRole("button", { name: /ENGAGE STAGE/i }));
  const playfield = screen.getByRole("application", {
    name: /Laser Loon Arcade Game/i,
  }).parentElement as HTMLElement;
  const canvas = document.querySelector("canvas");
  if (!canvas) throw new Error("Laser Loon canvas not rendered");
  return { playfield, canvas };
}

function haltGame(
  kind: HaltKind,
  playfield: HTMLElement,
  controller: PauseController
) {
  if (kind === "manual pause") {
    fireEvent.keyDown(playfield, { key: "p" });
  } else if (kind === "overlay halt") {
    fireEvent.keyDown(playfield, { key: "m" });
  } else {
    act(() => controller.pause("blur"));
  }
}

function resumeGame(kind: HaltKind, playfield: HTMLElement) {
  if (kind === "overlay halt") {
    fireEvent.keyDown(playfield, { key: "m" });
  } else {
    fireEvent.keyDown(playfield, { key: "p" });
  }
}

function makeCollidingTarget(id: number): Target {
  return fromPartial<Target>({
    id,
    x: 120,
    y: 180,
    vx: 0,
    vy: 0,
    radius: 20,
    type: "mosquito",
    label: "Mosquito",
    color: "#ef4444",
    hp: 1,
    maxHp: 1,
    points: 10,
    pulsePhase: 0,
    frozenTimer: 0,
  });
}

describe("Laser Loon simulation-clock combat timers across halt and resume", () => {
  const haltKinds: HaltKind[] = ["manual pause", "overlay halt", "tab blur"];

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(haltKinds)(
    "freezes power-up duration during %s and expires after exact remaining sim time",
    (haltKind) => {
      vi.useFakeTimers({
        toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"],
      });
      let wallMs = 10_000;
      vi.spyOn(Date, "now").mockImplementation(() => wallMs);
      vi.spyOn(performance, "now").mockImplementation(() => wallMs);

      const controller = createPauseController();
      const { playfield } = startCampaignWithPause(controller);

      let frameTs = 100;
      const advanceSim = (ms: number) => {
        let left = ms;
        while (left > 0) {
          const step = Math.min(left, 32);
          frameTs += step;
          left -= step;
          scheduler.tick(frameTs);
        }
      };

      const pickup = fromPartial<PowerUp>({
        id: 1,
        type: "hotdish",
        label: "Tater Tot Hotdish",
        color: "#f59e0b",
        durationMs: 5000,
        x: 120,
        y: 180,
        pulsePhase: 0,
      });

      // Anchor loop and collect a 5000ms power-up.
      vi.mocked(laserLoonLib.updatePowerUps).mockReturnValueOnce({
        remainingPowerUps: [],
        collectedPowerUp: pickup,
      });
      scheduler.tick(frameTs);
      expect(screen.getByText(/Tater Tot Hotdish \(5s\)/i)).toBeDefined();

      // Advance 2000ms of simulation time -> 3000ms remaining.
      advanceSim(2000);
      expect(screen.getByText(/Tater Tot Hotdish \(3s\)/i)).toBeDefined();

      // Halt and advance wall clock + timers far past expiry.
      haltGame(haltKind, playfield, controller);
      wallMs += 30_000;
      frameTs += 30_000;
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByText(/Tater Tot Hotdish \(3s\)/i)).toBeDefined();

      // Resume and re-anchor loop; remaining time must still be 3000ms.
      resumeGame(haltKind, playfield);
      scheduler.tick(frameTs);
      expect(screen.getByText(/Tater Tot Hotdish \(3s\)/i)).toBeDefined();

      // Advance 2900ms (100ms left -> still active), then final 100ms -> expired.
      advanceSim(2900);
      expect(screen.getByText(/Tater Tot Hotdish \(1s\)/i)).toBeDefined();
      advanceSim(100);
      expect(screen.queryByText(/Tater Tot Hotdish/i)).toBeNull();
    }
  );

  it.each(haltKinds)(
    "freezes 1500ms post-hit invulnerability during %s and expires after remaining sim time",
    (haltKind) => {
      let wallMs = 20_000;
      vi.spyOn(Date, "now").mockImplementation(() => wallMs);
      vi.spyOn(performance, "now").mockImplementation(() => wallMs);

      const controller = createPauseController();
      const { playfield } = startCampaignWithPause(controller);

      let frameTs = 100;
      const advanceSim = (ms: number) => {
        let left = ms;
        while (left > 0) {
          const step = Math.min(left, 32);
          frameTs += step;
          left -= step;
          scheduler.tick(frameTs);
        }
      };

      const injectHazard = (id: number) => {
        vi.mocked(laserLoonLib.updateTargetsPosition).mockReturnValueOnce([
          makeCollidingTarget(id),
        ]);
      };

      // Anchor loop, put an enemy on the loon on frame 1, and take the hit on frame 2.
      injectHazard(1);
      scheduler.tick(frameTs);
      advanceSim(16);
      expect(screen.getByLabelText(/Hits left: 2 of 3/i)).toBeDefined();

      // Advance 700ms (800ms invulnerability left). Contact must be ignored.
      advanceSim(684);
      injectHazard(2);
      advanceSim(16);
      expect(screen.getByLabelText(/Hits left: 2 of 3/i)).toBeDefined();

      // Halt and jump wall clock far past LOON_INVULNERABLE_MS (1500ms).
      haltGame(haltKind, playfield, controller);
      wallMs += 30_000;
      frameTs += 30_000;

      // Resume and advance 700ms more (1400ms total < 1500ms) with a hazard: still invulnerable.
      resumeGame(haltKind, playfield);
      scheduler.tick(frameTs);
      advanceSim(684);
      injectHazard(3);
      advanceSim(16);
      expect(screen.getByLabelText(/Hits left: 2 of 3/i)).toBeDefined();

      // Advance past the remaining 100ms (total >= LOON_INVULNERABLE_MS) with a hazard: second hit lands.
      advanceSim(LOON_INVULNERABLE_MS - 1400);
      injectHazard(4);
      advanceSim(16);
      expect(screen.getByLabelText(/Hits left: 1 of 3/i)).toBeDefined();
    }
  );

  it.each(haltKinds)(
    "freezes 1800ms combo timeout during %s and decays after remaining sim time",
    (haltKind) => {
      vi.useFakeTimers({
        toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"],
      });
      let wallMs = 30_000;
      vi.spyOn(Date, "now").mockImplementation(() => wallMs);
      vi.spyOn(performance, "now").mockImplementation(() => wallMs);

      const killedTarget = fromPartial<Target>({
        id: 50,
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

      const controller = createPauseController();
      const { playfield } = startCampaignWithPause(controller);

      let frameTs = 100;
      const advanceSim = (ms: number) => {
        let left = ms;
        while (left > 0) {
          const step = Math.min(left, 32);
          frameTs += step;
          left -= step;
          scheduler.tick(frameTs);
        }
      };

      // Anchor loop and score 2 laser kills to display the 2x combo pill.
      scheduler.tick(frameTs);
      fireEvent.keyDown(playfield, { key: " " });
      fireEvent.keyUp(playfield, { key: " " });
      wallMs += 400;
      advanceSim(100);
      fireEvent.keyDown(playfield, { key: " " });
      fireEvent.keyUp(playfield, { key: " " });
      expect(screen.getByText(/2x combo/i)).toBeDefined();

      // Advance 1000ms of sim time (800ms remaining before COMBO_TIMEOUT_MS).
      advanceSim(1000);
      expect(screen.getByText(/2x combo/i)).toBeDefined();

      // Halt and advance wall clock + timers far past 1800ms.
      haltGame(haltKind, playfield, controller);
      wallMs += 30_000;
      frameTs += 30_000;
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByText(/2x combo/i)).toBeDefined();

      // Resume and advance 700ms (1700ms total < 1800ms): combo still active and chains to 3x.
      resumeGame(haltKind, playfield);
      scheduler.tick(frameTs);
      advanceSim(700);
      expect(screen.getByText(/2x combo/i)).toBeDefined();

      wallMs += 400;
      fireEvent.keyDown(playfield, { key: " " });
      fireEvent.keyUp(playfield, { key: " " });
      expect(screen.getByText(/3x combo \(2x pts\)/i)).toBeDefined();

      // Advance full COMBO_TIMEOUT_MS without kills -> combo decays and HUD pill clears.
      advanceSim(COMBO_TIMEOUT_MS - 10);
      expect(screen.getByText(/3x combo \(2x pts\)/i)).toBeDefined();
      advanceSim(10);
      expect(screen.queryByText(/3x combo/i)).toBeNull();
      expect(screen.getByText(/Combo:\s*0x/i)).toBeDefined();
    }
  );
});
