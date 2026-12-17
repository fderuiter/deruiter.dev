// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  BATHTUB_SCENE_GEOMETRY,
  createInitialDuckGameState,
  enterBathtub,
  enterDogPark,
  exitBathtub,
  exitDogPark,
  rinseBathtub,
  scrubBathtub,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";

const running = (over: Partial<WorkingWithDuckState> = {}) => ({
  ...createInitialDuckGameState(1),
  status: "running" as const,
  excitement: 52,
  bladder: 37,
  ...over,
});

describe("Working With Duck playtest fixes (#1942)", () => {
  it("an instant Dog Park round trip only takes the edge off the meters", () => {
    const back = exitDogPark(enterDogPark(running()), false);
    expect(back.inDogPark).toBe(false);
    expect(back.excitement).toBe(37);
    expect(back.bladder).toBe(17);
    expect(back.calmBuffTimer).toBe(0);
  });

  it("a completed fetch still settles the duck fully", () => {
    const park = enterDogPark(running());
    const fetched = {
      ...park,
      parkState: { ...park.parkState, status: "success" as const },
    };
    const back = exitDogPark(fetched, true);
    expect(back.excitement).toBe(0);
    expect(back.bladder).toBe(0);
    expect(back.calmBuffTimer).toBeGreaterThan(0);
  });

  it("an instant Dog Park round trip preserves prior office mud without granting free meter resets", () => {
    const back = exitDogPark(enterDogPark(running({ isMuddy: true })), false);
    expect(back.inDogPark).toBe(false);
    expect(back.isMuddy).toBe(true);
    expect(back.excitement).toBe(37);
    expect(back.bladder).toBe(17);
    expect(back.calmBuffTimer).toBe(0);
    expect(back.floatingAlerts.at(-1)?.text).toMatch(/Bathtub/);
  });

  it("a completed Dog Park fetch still settles meters while preserving prior office mud", () => {
    const park = enterDogPark(running({ isMuddy: true }));
    const fetched = {
      ...park,
      parkState: { ...park.parkState, status: "success" as const },
    };
    const back = exitDogPark(fetched, true);
    expect(back.inDogPark).toBe(false);
    expect(back.isMuddy).toBe(true);
    expect(back.excitement).toBe(0);
    expect(back.bladder).toBe(0);
    expect(back.calmBuffTimer).toBeGreaterThan(0);
  });

  it("closes the Dog Park for a while after a trip", () => {
    const back = exitDogPark(enterDogPark(running()), false);
    const again = enterDogPark(back);
    expect(again.inDogPark).toBe(false);
    expect(again.floatingAlerts.at(-1)?.text).toMatch(/Park opens again/);
    const later = enterDogPark({
      ...back,
      ticks: (back.parkReadyAtTick ?? 0) + 1,
    });
    expect(later.inDogPark).toBe(true);
  });

  it("a bath with no mud is a small treat, not +35 Good Boy", () => {
    const start = running({ naughtyVsGood: 15, isMuddy: false });
    let state = enterBathtub(start);
    const { x, y } = BATHTUB_SCENE_GEOMETRY.duck;
    for (let i = 0; i < 9; i++) state = scrubBathtub(state, x, y);
    for (let i = 0; i < 4; i++) state = rinseBathtub(state);
    const done = exitBathtub(state);
    expect(done.naughtyVsGood).toBe(20);
    expect(done.totalScore - start.totalScore).toBe(20);
    expect(done.calmBuffTimer).toBe(300);
  });

  it("washing off park mud keeps the full reward", () => {
    const start = running({ naughtyVsGood: 15, isMuddy: true });
    let state = enterBathtub(start);
    const { x, y } = BATHTUB_SCENE_GEOMETRY.duck;
    for (let i = 0; i < 9; i++) state = scrubBathtub(state, x, y);
    for (let i = 0; i < 4; i++) state = rinseBathtub(state);
    const done = exitBathtub(state);
    expect(done.naughtyVsGood).toBe(50);
    expect(done.totalScore - start.totalScore).toBe(120);
    expect(done.calmBuffTimer).toBe(1200);
    expect(done.isMuddy).toBe(false);
  });

  it("leaving an unwashed bath early grants zero reward and keeps mud (#3903)", () => {
    const start = running({
      naughtyVsGood: 15,
      isMuddy: true,
      calmBuffTimer: 180,
    });
    const tub = enterBathtub(start);
    const done = exitBathtub(tub);
    expect(done.inBathtub).toBe(false);
    expect(done.isMuddy).toBe(true);
    expect(done.naughtyVsGood).toBe(15);
    expect(done.totalScore).toBe(start.totalScore);
    expect(done.calmBuffTimer).toBe(180);
  });
});
