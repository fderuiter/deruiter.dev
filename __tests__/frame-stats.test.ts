// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_DROPPED_FRAME_THRESHOLD_MS,
  FRAME_TIME_BUDGETS,
  computeFrameStats,
  frameBudgetForTier,
  isFrameStatsWithinBudget,
} from "./e2e/helpers/frame-stats";

describe("frame-stats percentile and dropped-frame calculator (#2366)", () => {
  it("handles empty or invalid delta arrays gracefully", () => {
    expect(computeFrameStats([])).toEqual({
      samples: 0,
      p50: 0,
      p95: 0,
      droppedFrames: 0,
      droppedFrameRatio: 0,
    });
    expect(
      computeFrameStats([Number.NaN, -5, Number.POSITIVE_INFINITY])
    ).toEqual({
      samples: 0,
      p50: 0,
      p95: 0,
      droppedFrames: 0,
      droppedFrameRatio: 0,
    });
  });

  it("computes p50, p95, and droppedFrameRatio accurately for smooth 60 Hz pacing", () => {
    const deltas = Array.from({ length: 20 }, () => 16.67);
    const stats = computeFrameStats(deltas);

    expect(stats.samples).toBe(20);
    expect(stats.p50).toBe(16.67);
    expect(stats.p95).toBe(16.67);
    expect(stats.droppedFrames).toBe(0);
    expect(stats.droppedFrameRatio).toBe(0);
    expect(isFrameStatsWithinBudget(stats, frameBudgetForTier("default"))).toBe(
      true
    );
  });

  it("computes p50, p95, and droppedFrameRatio with occasional frame drops", () => {
    // 18 smooth frames (16ms), 2 dropped frames (32ms, 45ms)
    const deltas = [...Array.from({ length: 18 }, () => 16), 32, 45];
    const stats = computeFrameStats(deltas, DEFAULT_DROPPED_FRAME_THRESHOLD_MS);

    expect(stats.samples).toBe(20);
    expect(stats.p50).toBe(16);
    // 95th percentile of 20 items -> index ceil(0.95 * 20) - 1 = 18 -> 32ms
    expect(stats.p95).toBe(32);
    expect(stats.droppedFrames).toBe(2);
    expect(stats.droppedFrameRatio).toBe(0.1);
    expect(isFrameStatsWithinBudget(stats, frameBudgetForTier("default"))).toBe(
      false
    );
    expect(
      isFrameStatsWithinBudget(stats, frameBudgetForTier("heavy-3d"))
    ).toBe(true);
  });

  it("exposes 20ms default and 40ms heavy-3d pass marks", () => {
    expect(FRAME_TIME_BUDGETS.defaultP95Ms).toBe(20);
    expect(FRAME_TIME_BUDGETS.heavy3dP95Ms).toBe(40);
    expect(frameBudgetForTier()).toBe(20);
    expect(frameBudgetForTier("default")).toBe(20);
    expect(frameBudgetForTier("heavy-3d")).toBe(40);
  });
});
