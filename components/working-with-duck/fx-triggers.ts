/**
 * Tactile FX triggers emitted directly on each 60fps simulation step of
 * Working With Duck, replacing 15Hz React state diffs and adding hit-stop
 * feedback on high-impact events.
 */
import type { WorkingWithDuckState } from "@/lib/working-with-duck-engine";
import { resolveReducedEffectsPolicy } from "@/lib/arcade/polish";

/** Subset of `useArcadeFx` triggers needed by the 60fps simulation step. */
export interface DuckStepFxSink {
  shake: (px: number) => void;
  flash: (color?: string) => void;
  hitStop: (ms: number) => void;
  /** Optional pooled particle burst hook for tactile impact cues. */
  burst?: (x: number, y: number, color: string, count?: number) => void;
  /** Optional pooled floating callout hook for high-impact feedback. */
  callout?: (x: number, y: number, text: string, color: string) => void;
}

function countChewedHazards(state: WorkingWithDuckState): number {
  let count = 0;
  for (const h of state.hazards) {
    if (h.isChewed) count += 1;
  }
  return count;
}

/**
 * Compares consecutive 60fps engine states and immediately fires screen shake,
 * flash, hit-stop, and optional pooled burst/callout cues for high-impact
 * events. All cues are suppressed when `ReducedEffectsPolicy` is active.
 */
export function emitDuckStepFx(
  prev: WorkingWithDuckState,
  next: WorkingWithDuckState,
  fx: DuckStepFxSink,
  reducedEffects = false
): void {
  const policy = resolveReducedEffectsPolicy({ reducedEffects });
  if (policy.reduced) return;

  // Round outcomes
  if (next.status === "failed" && prev.status !== "failed") {
    fx.shake(5);
    fx.flash("#fb7185");
    fx.hitStop(70);
    fx.burst?.(next.duck.x, next.duck.y, "#fb7185", 16);
    fx.callout?.(
      next.duck.x,
      Math.max(48, next.duck.y - 36),
      "TIME-OUT!",
      "#fb7185"
    );
    return;
  }
  if (next.status === "won" && prev.status !== "won") {
    fx.flash("#fbbf24");
    fx.hitStop(60);
    fx.burst?.(next.duck.x, next.duck.y, "#fbbf24", 20);
    fx.callout?.(
      next.duck.x,
      Math.max(48, next.duck.y - 36),
      "SHIPPED!",
      "#fbbf24"
    );
    return;
  }

  // Office high-impact events
  if (countChewedHazards(next) > countChewedHazards(prev)) {
    fx.shake(4);
    fx.flash("#fb7185");
    fx.hitStop(55);
    fx.burst?.(next.duck.x, next.duck.y, "#fb7185", 12);
    fx.callout?.(
      next.duck.x,
      Math.max(48, next.duck.y - 32),
      "CHOMP!",
      "#fb7185"
    );
    return;
  }
  if ((next.indoorPuddles?.length ?? 0) > (prev.indoorPuddles?.length ?? 0)) {
    fx.shake(3);
    fx.burst?.(next.duck.x, next.duck.y, "#facc15", 8);
    return;
  }

  // Dog Park high-impact events
  if (next.parkState.status === "muddy" && prev.parkState.status !== "muddy") {
    fx.shake(4.5);
    fx.flash("#b45309");
    fx.hitStop(60);
    fx.burst?.(next.parkState.duckX, next.parkState.duckY, "#b45309", 14);
    fx.callout?.(
      next.parkState.duckX,
      Math.max(48, next.parkState.duckY - 32),
      "SPLASH!",
      "#fde68a"
    );
    return;
  }
  if (next.parkState.hurdlesCleared > prev.parkState.hurdlesCleared) {
    fx.shake(2.5);
    fx.flash("#4ade80");
    fx.hitStop(40);
    fx.burst?.(next.parkState.duckX, next.parkState.duckY, "#4ade80", 10);
    fx.callout?.(
      next.parkState.duckX,
      Math.max(48, next.parkState.duckY - 32),
      "CLEAR!",
      "#4ade80"
    );
    return;
  }
  if (
    next.parkState.status === "success" &&
    prev.parkState.status !== "success"
  ) {
    fx.flash("#4ade80");
    fx.hitStop(45);
    fx.burst?.(next.parkState.duckX, next.parkState.duckY, "#4ade80", 14);
    return;
  }

  // Office zoomies or surprise arrival
  if (
    (next.duck.state === "ZOOMIES" && prev.duck.state !== "ZOOMIES") ||
    (next.activeSurpriseEvent !== null && prev.activeSurpriseEvent === null)
  ) {
    fx.shake(2);
  }
}
