/**
 * Canvas pointer ownership and active gesture state for Working With Duck (#3904).
 *
 * Models the single owning pointer for continuous canvas gestures (dragging Duck,
 * aiming the park throw, or scrubbing the bath, puddle, or belly) so secondary
 * contacts and unrelated dock pointers cannot steal or cancel an active gesture.
 */

export type CanvasInputSource = "pointer" | "mouse" | "touch";

interface CanvasPoint {
  x: number;
  y: number;
}

export type ActiveCanvasGesture =
  | {
      pointerId: number;
      source: CanvasInputSource;
      mode: "drag-duck";
      /** Where the pointer went down, and whether it has left that spot. */
      from: CanvasPoint;
      moved: boolean;
    }
  | {
      pointerId: number;
      source: CanvasInputSource;
      mode: "aim-park";
      aimPoint: CanvasPoint;
    }
  | {
      pointerId: number;
      source: CanvasInputSource;
      mode: "scrub-bath";
    }
  | {
      pointerId: number;
      source: CanvasInputSource;
      mode: "scrub-puddle";
    }
  | {
      pointerId: number;
      source: CanvasInputSource;
      mode: "scrub-belly";
      lastPos: CanvasPoint;
    };

/** Canonical synthetic pointer id used for legacy mouse fallback events. */
export const MOUSE_POINTER_ID = -1;

/** Feature-detects Pointer Events in the current browser environment. */
export function supportsPointerEvents(): boolean {
  return (
    typeof window !== "undefined" && typeof window.PointerEvent === "function"
  );
}

/** Returns true when `(source, pointerId)` owns the active canvas gesture. */
export function isOwnedGesture(
  gesture: ActiveCanvasGesture | null,
  source: CanvasInputSource,
  pointerId: number
): gesture is ActiveCanvasGesture {
  return (
    gesture !== null &&
    gesture.source === source &&
    gesture.pointerId === pointerId
  );
}

/** Returns the active park aim point when an `aim-park` gesture is active. */
export function getAimPoint(
  gesture: ActiveCanvasGesture | null
): CanvasPoint | null {
  return gesture?.mode === "aim-park" ? gesture.aimPoint : null;
}

/** Safely releases pointer capture on a canvas element if currently held. */
export function releaseCanvasPointerCapture(
  canvas: HTMLCanvasElement | null,
  pointerId: number | null
): void {
  if (!canvas || pointerId === null) return;
  if (typeof canvas.releasePointerCapture !== "function") return;
  try {
    if (
      typeof canvas.hasPointerCapture !== "function" ||
      canvas.hasPointerCapture(pointerId)
    ) {
      canvas.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore capture release errors on detached or synthetic targets.
  }
}
