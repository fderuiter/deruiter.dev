/**
 * Tactile FX triggers emitted directly on each 60fps simulation step of
 * Working With Duck, replacing 15Hz React state diffs and adding hit-stop
 * feedback on high-impact events.
 */
import type { WorkingWithDuckState } from "@/lib/working-with-duck-engine";
import { prefersReducedMotion } from "./office-art";

/** Subset of `useArcadeFx` triggers needed by the 60fps simulation step. */
export interface DuckStepFxSink {
  shake: (px: number) => void;
  flash: (color?: string) => void;
  hitStop: (ms: number) => void;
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
 * flash, and hit-stop cues for high-impact events. All cues are suppressed
 * when `reducedEffects` or `prefersReducedMotion()` is active.
 */
export function emitDuckStepFx(
  prev: WorkingWithDuckState,
  next: WorkingWithDuckState,
  fx: DuckStepFxSink,
  reducedEffects = false
): void {
  if (reducedEffects || prefersReducedMotion()) return;

  // Round outcomes
  if (next.status === "failed" && prev.status !== "failed") {
    fx.shake(5);
    fx.flash("#fb7185");
    fx.hitStop(70);
    return;
  }
  if (next.status === "won" && prev.status !== "won") {
    fx.flash("#fbbf24");
    fx.hitStop(60);
    return;
  }

  // Office high-impact events
  if (countChewedHazards(next) > countChewedHazards(prev)) {
    fx.shake(4);
    fx.flash("#fb7185");
    fx.hitStop(55);
    return;
  }
  if ((next.indoorPuddles?.length ?? 0) > (prev.indoorPuddles?.length ?? 0)) {
    fx.shake(3);
    return;
  }

  // Dog Park high-impact events
  if (next.parkState.status === "muddy" && prev.parkState.status !== "muddy") {
    fx.shake(4.5);
    fx.flash("#b45309");
    fx.hitStop(60);
    return;
  }
  if (next.parkState.hurdlesCleared > prev.parkState.hurdlesCleared) {
    fx.shake(2.5);
    fx.flash("#4ade80");
    fx.hitStop(40);
    return;
  }
  if (
    next.parkState.status === "success" &&
    prev.parkState.status !== "success"
  ) {
    fx.flash("#4ade80");
    fx.hitStop(45);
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
