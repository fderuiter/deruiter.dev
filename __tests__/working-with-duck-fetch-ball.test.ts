// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  DOG_BED_BOUNDS,
  createInitialDuckGameState,
  stepDuckGame,
  throwBall,
} from "@/lib/working-with-duck-engine";

// The FETCHING_BALL state of the step loop: Duck runs at the thrown ball,
// grabs it within reach and then refuses to give it back.

const FETCH_SPEED = 5.2;

function running() {
  const state = createInitialDuckGameState(1, "campaign");
  state.status = "running";
  return state;
}

describe("fetching a thrown ball", () => {
  it("runs at the ball at fetch speed while it is out of reach", () => {
    const thrown = throwBall(running(), 600, 300);
    const dx = 600 - thrown.duck.x;
    const dy = 300 - thrown.duck.y;
    const dist = Math.hypot(dx, dy);

    const next = stepDuckGame(thrown);

    expect(next.duck.state).toBe("FETCHING_BALL");
    expect(next.duck.isCarryingBall).toBe(false);
    expect(next.duck.vx).toBeCloseTo((dx / dist) * FETCH_SPEED, 9);
    expect(next.duck.vy).toBeCloseTo((dy / dist) * FETCH_SPEED, 9);
    expect(next.duck.x).toBeCloseTo(thrown.duck.x + next.duck.vx, 9);
    expect(next.duck.y).toBeCloseTo(thrown.duck.y + next.duck.vy, 9);
    expect(next.duck.angle).toBeCloseTo(Math.atan2(dy, dx), 9);
    expect(next.soundCueQueue).not.toContain("bark");
  });

  it("grabs the ball once it is within reach and keeps it", () => {
    const base = running();
    const thrown = throwBall(base, base.duck.x + 10, base.duck.y);
    thrown.excitement = 50;
    thrown.naughtyVsGood = 15;

    const next = stepDuckGame(thrown);

    expect(next.duck.isCarryingBall).toBe(true);
    expect(next.duck.state).toBe("NO_TAKE_THROW");
    expect(next.duck.stateTimer).toBe(480);
    expect(next.duck.maxStateTimer).toBe(480);
    expect(next.excitement).toBeGreaterThanOrEqual(25);
    expect(next.excitement).toBeLessThan(26);
    expect(next.naughtyVsGood).toBe(30);
    expect(next.soundCueQueue).toContain("bark");
    const caught = next.floatingAlerts.find(
      (alert) => alert.text === "🎾 Caught item! (Trade treat or call Drop It)"
    );
    // Alerts drift by vy in the step that spawns them.
    expect(caught).toMatchObject({ id: thrown.nextAlertId + 5, vy: -1.2 });
    expect(caught!.y).toBeCloseTo(next.duck.y - 25 - 1.2, 9);
  });

  it("grabs a ball exactly at the edge of reach", () => {
    const base = running();
    const thrown = throwBall(base, base.duck.x + 14, base.duck.y);
    expect(stepDuckGame(thrown).duck.isCarryingBall).toBe(true);
  });

  it("does not grab a ball just past reach", () => {
    const base = running();
    const thrown = throwBall(base, base.duck.x + 20, base.duck.y);
    const next = stepDuckGame(thrown);
    expect(next.duck.state).toBe("FETCHING_BALL");
    expect(next.duck.isCarryingBall).toBe(false);
  });

  it("caps Good Boy at 100 when the grab would pass it", () => {
    const base = running();
    const thrown = throwBall(base, base.duck.x + 10, base.duck.y);
    thrown.naughtyVsGood = 95;
    expect(stepDuckGame(thrown).naughtyVsGood).toBe(100);
  });

  it("goes back to roaming when the ball is gone", () => {
    const thrown = throwBall(running(), 600, 300);
    const lost = { ...thrown, ball: null };
    const next = stepDuckGame(lost);
    expect(next.duck.state).toBe("IDLE_ROAM");
    expect(next.duck.stateTimer).toBe(90);
    expect(next.duck.maxStateTimer).toBe(90);

    const inactive = {
      ...thrown,
      ball: { ...thrown.ball!, active: false },
    };
    expect(stepDuckGame(inactive).duck.state).toBe("IDLE_ROAM");
  });
});

describe("napping and being dragged", () => {
  it("keeps a napping Duck still on the dog bed and snores once a second", () => {
    const state = running();
    state.duck = { ...state.duck, state: "NAP_TIME", vx: 3, vy: -2 };
    state.ticks = 59;
    const next = stepDuckGame(state);

    expect(next.duck.x).toBe(DOG_BED_BOUNDS.x + DOG_BED_BOUNDS.width / 2);
    expect(next.duck.y).toBe(DOG_BED_BOUNDS.y + DOG_BED_BOUNDS.height / 2);
    expect(next.duck.vx).toBe(0);
    expect(next.duck.vy).toBe(0);
    expect(next.soundCueQueue).toContain("snore");
    const zzz = next.particles.find((p) => p.color === "#c084fc");
    expect(zzz).toMatchObject({
      id: state.nextParticleId,
      vx: -0.3,
      vy: -0.7,
      size: 10,
      shape: "star",
    });
    // Particles drift and fade in the step that spawns them.
    expect(zzz!.x).toBeCloseTo(next.duck.x - 20 - 0.3, 9);
    expect(zzz!.y).toBeCloseTo(next.duck.y - 15 - 0.7, 9);
    expect(zzz!.alpha).toBeCloseTo(1 - 0.015, 9);
  });

  it("does not snore between beats", () => {
    const state = running();
    state.duck = { ...state.duck, state: "NAP_TIME" };
    state.ticks = 60;
    const next = stepDuckGame(state);
    expect(next.soundCueQueue).not.toContain("snore");
    expect(next.particles.some((p) => p.color === "#c084fc")).toBe(false);
  });
});
