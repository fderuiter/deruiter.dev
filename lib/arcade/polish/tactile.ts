/**
 * Deterministic tactile feedback primitives for arcade games:
 *
 * - {@link CameraImpulse}: seeded camera shake driven by fixed-timestep delta
 *   time or discrete WAAPI keyframe sampling.
 * - {@link HitStopClock}: fixed-timestep hit-stop freeze timer compatible with
 *   `ArcadeGameLoop` (`dtSec` in seconds).
 */

import { createRng, type RngSeed, type SessionRng } from "../rng";
import { clamp } from "../utils";

/** Two-dimensional camera shake offset in logical pixels. */
export interface CameraOffset {
  /** Horizontal displacement in pixels. */
  x: number;
  /** Vertical displacement in pixels. */
  y: number;
}

/** Configuration options for {@link CameraImpulse}. */
export interface CameraImpulseOptions {
  /** Seed used when `rng` is not supplied. Defaults to `"arcade-polish-camera"`. */
  readonly seed?: RngSeed;
  /** Optional explicit seeded RNG stream. */
  readonly rng?: SessionRng;
  /** Hard cap on shake displacement in pixels. Defaults to `6`. */
  readonly maxOffsetPx?: number;
}

/**
 * Deterministic camera shake generator backed by `createRng` from
 * `lib/arcade/rng.ts`.
 */
export class CameraImpulse {
  private readonly rng: SessionRng;
  private readonly maxOffsetPx: number;
  private readonly currentOffset: CameraOffset = { x: 0, y: 0 };

  private intensityPx = 0;
  private durationSec = 0;
  private remainingSec = 0;

  /**
   * Creates a deterministic camera impulse controller.
   *
   * @param options - Optional RNG seed, custom RNG stream, and max displacement cap.
   */
  constructor(options: CameraImpulseOptions = {}) {
    this.rng = options.rng ?? createRng(options.seed ?? "arcade-polish-camera");
    const cap = options.maxOffsetPx ?? 6;
    this.maxOffsetPx = Number.isFinite(cap) && cap > 0 ? cap : 6;
  }

  /**
   * Triggers or intensifies a camera shake impulse.
   *
   * @param intensityPx - Requested peak displacement in pixels (clamped to `maxOffsetPx`).
   * @param durationSec - Shake duration in seconds. Defaults to `0.22`.
   */
  public trigger(intensityPx: number, durationSec = 0.22): void {
    if (
      !Number.isFinite(intensityPx) ||
      intensityPx <= 0 ||
      !Number.isFinite(durationSec) ||
      durationSec <= 0
    ) {
      return;
    }
    const clamped = clamp(intensityPx, 0, this.maxOffsetPx);
    this.intensityPx = Math.max(this.intensityPx, clamped);
    this.durationSec = Math.max(this.durationSec, durationSec);
    this.remainingSec = Math.max(this.remainingSec, durationSec);
  }

  /**
   * Advances the impulse timer by `dtSec` seconds and updates the current offset
   * deterministically in place without allocating.
   *
   * @param dtSec - Fixed or frame delta time in seconds.
   * @returns Readonly reference to the updated camera offset.
   */
  public update(dtSec: number): Readonly<CameraOffset> {
    if (!Number.isFinite(dtSec) || dtSec < 0) {
      return this.currentOffset;
    }
    if (this.remainingSec <= 0) {
      this.currentOffset.x = 0;
      this.currentOffset.y = 0;
      this.intensityPx = 0;
      this.durationSec = 0;
      return this.currentOffset;
    }

    this.remainingSec = Math.max(0, this.remainingSec - dtSec);
    if (this.remainingSec <= 0 || this.durationSec <= 0) {
      this.currentOffset.x = 0;
      this.currentOffset.y = 0;
      this.intensityPx = 0;
      this.durationSec = 0;
      return this.currentOffset;
    }

    const decay = this.remainingSec / this.durationSec;
    const amplitude = this.intensityPx * decay;
    this.currentOffset.x = this.rng.range(-amplitude, amplitude);
    this.currentOffset.y = this.rng.range(-amplitude, amplitude);
    return this.currentOffset;
  }

  /**
   * Samples a deterministic sequence of decaying shake offsets suitable for
   * Web Animations API keyframes.
   *
   * @param intensityPx - Peak displacement in pixels (clamped to `maxOffsetPx`).
   * @param decayMultipliers - Relative amplitude per intermediate frame. Defaults to `[1, 0.6, 0.3]`.
   * @returns Deterministic offset list for each decay step.
   */
  public sampleKeyframes(
    intensityPx: number,
    decayMultipliers: readonly number[] = [1, 0.6, 0.3]
  ): ReadonlyArray<CameraOffset> {
    if (!Number.isFinite(intensityPx) || intensityPx <= 0) {
      return [];
    }
    const clamped = clamp(intensityPx, 0, this.maxOffsetPx);
    const frames: CameraOffset[] = [];
    for (let i = 0; i < decayMultipliers.length; i++) {
      const amp = clamped * clamp(decayMultipliers[i], 0, 1);
      frames.push({
        x: this.rng.range(-amp, amp),
        y: this.rng.range(-amp, amp),
      });
    }
    return frames;
  }

  /** Current camera offset in logical pixels. */
  public get offset(): Readonly<CameraOffset> {
    return this.currentOffset;
  }

  /** True while a shake impulse is active. */
  public get isActive(): boolean {
    return this.remainingSec > 0;
  }

  /** Clears any active shake impulse and resets offset to `(0, 0)`. */
  public reset(): void {
    this.intensityPx = 0;
    this.durationSec = 0;
    this.remainingSec = 0;
    this.currentOffset.x = 0;
    this.currentOffset.y = 0;
  }
}

const HIT_STOP_EPSILON_SEC = 1e-9;

/**
 * Fixed-timestep hit-stop freeze timer compatible with `ArcadeGameLoop`.
 *
 * Instead of reading wall-clock `performance.now()`, callers advance the clock
 * by fixed delta-time steps (`dtSec`) so replays and frame-rate variations stay
 * deterministic.
 */
export class HitStopClock {
  private remainingSec = 0;

  /**
   * Freezes simulation updates for at least `durationMs` milliseconds.
   *
   * @param durationMs - Hit-stop duration in milliseconds. Non-positive values are ignored.
   */
  public trigger(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;
    this.remainingSec = Math.max(this.remainingSec, durationMs / 1000);
  }

  /**
   * Freezes simulation updates for at least `durationSec` seconds.
   *
   * @param durationSec - Hit-stop duration in seconds. Non-positive values are ignored.
   */
  public triggerSeconds(durationSec: number): void {
    if (!Number.isFinite(durationSec) || durationSec <= 0) return;
    this.remainingSec = Math.max(this.remainingSec, durationSec);
  }

  /**
   * Advances the hit-stop timer by `dtSec` seconds.
   *
   * @param dtSec - Fixed or frame delta time in seconds.
   * @returns `true` if the simulation was frozen for this step (caller should skip physics), `false` otherwise.
   */
  public step(dtSec: number): boolean {
    if (this.remainingSec <= 0) {
      return false;
    }
    if (Number.isFinite(dtSec) && dtSec > 0) {
      const next = this.remainingSec - dtSec;
      this.remainingSec = next <= HIT_STOP_EPSILON_SEC ? 0 : next;
    }
    return true;
  }

  /**
   * Returns `true` while a hit-stop freeze is currently active.
   *
   * @returns Whether remaining hit-stop time is greater than zero.
   */
  public isFrozen(): boolean {
    return this.remainingSec > 0;
  }

  /** Remaining hit-stop time in milliseconds. */
  public get remainingMs(): number {
    return this.remainingSec * 1000;
  }

  /** Remaining hit-stop time in seconds. */
  public get remainingSeconds(): number {
    return this.remainingSec;
  }

  /** Clears any active hit-stop freeze immediately. */
  public reset(): void {
    this.remainingSec = 0;
  }
}
