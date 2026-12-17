/**
 * Pure frame-time statistics calculator for the mobile E2E rAF probe (#2366).
 */

/** Nominal 60 Hz frame duration in milliseconds. */
export const NOMINAL_FRAME_MS = 1000 / 60;

/**
 * Default threshold above which a single rAF delta counts as a dropped frame
 * (1.5x the 60 Hz budget, indicating a missed vsync).
 */
export const DEFAULT_DROPPED_FRAME_THRESHOLD_MS = 25;

/** Default p95 frame-time pass marks in milliseconds. */
export const FRAME_TIME_BUDGETS = {
  defaultP95Ms: 20,
  heavy3dP95Ms: 40,
} as const;

/** Frame pacing budget tier for 2D/default views vs heavy 3D views. */
export type FrameBudgetTier = "default" | "heavy-3d";

/** Summary statistics computed from in-page `requestAnimationFrame` deltas. */
export interface FrameStats {
  samples: number;
  p50: number;
  p95: number;
  droppedFrames: number;
  droppedFrameRatio: number;
}

/**
 * Returns the p95 frame-time budget in milliseconds for a given view tier.
 */
export function frameBudgetForTier(tier: FrameBudgetTier = "default"): number {
  return tier === "heavy-3d"
    ? FRAME_TIME_BUDGETS.heavy3dP95Ms
    : FRAME_TIME_BUDGETS.defaultP95Ms;
}

/**
 * Computes `p50`, `p95`, and dropped-frame ratio from a sequence of frame
 * deltas in milliseconds. Non-finite and negative deltas are ignored.
 */
export function computeFrameStats(
  deltasMs: readonly number[],
  droppedThresholdMs = DEFAULT_DROPPED_FRAME_THRESHOLD_MS
): FrameStats {
  const valid = deltasMs.filter(
    (delta) => Number.isFinite(delta) && delta >= 0
  );
  if (valid.length === 0) {
    return {
      samples: 0,
      p50: 0,
      p95: 0,
      droppedFrames: 0,
      droppedFrameRatio: 0,
    };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const rawP50 =
    sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  const p95Index = Math.min(
    sorted.length - 1,
    Math.ceil(0.95 * sorted.length) - 1
  );
  const rawP95 = sorted[p95Index];

  const droppedFrames = valid.filter(
    (delta) => delta > droppedThresholdMs
  ).length;
  const droppedFrameRatio = droppedFrames / valid.length;

  return {
    samples: valid.length,
    p50: Number(rawP50.toFixed(2)),
    p95: Number(rawP95.toFixed(2)),
    droppedFrames,
    droppedFrameRatio: Number(droppedFrameRatio.toFixed(4)),
  };
}

/**
 * Returns true when frame statistics contain at least one sample and satisfy
 * the p95 ceiling.
 */
export function isFrameStatsWithinBudget(
  stats: FrameStats,
  maxP95Ms: number
): boolean {
  return stats.samples > 0 && stats.p95 <= maxP95Ms;
}
