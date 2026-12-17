/**
 * Pure, React-free reduced-effects policy helper for arcade visual polish.
 *
 * Honors both the OS `prefers-reduced-motion: reduce` media query and the
 * arcade cabinet's `deviceSettings.reducedEffects` preference without
 * importing React, `hooks/useMediaQuery.ts`, or `lib/arcade/progress`.
 */

import { safeGetRawItem } from "@/lib/safe-storage";
import { clamp } from "../utils";

/** Storage key matching `ARCADE_DEVICE_SETTINGS_KEY` in device settings. */
const DEVICE_SETTINGS_STORAGE_KEY = "arcade_device_settings_v1";

/** Resolved visual effects policy snapshot for a single frame or trigger. */
export interface ReducedEffectsSnapshot {
  /** True when either `prefers-reduced-motion` or `deviceSettings.reducedEffects` is active. */
  readonly reduced: boolean;
  /** True when the OS `prefers-reduced-motion: reduce` media query matches. */
  readonly prefersReducedMotion: boolean;
  /** True when `deviceSettings.reducedEffects` is enabled. */
  readonly deviceReducedEffects: boolean;
  /** Whether camera shake / screen impulse cues are permitted. */
  readonly allowShake: boolean;
  /** Whether screen flash overlays are permitted. */
  readonly allowFlash: boolean;
  /** Whether hit-stop freeze frames are permitted. */
  readonly allowHitStop: boolean;
  /** Multiplier in `[0, 1]` applied to particle burst counts. */
  readonly particleScale: number;
}

/** Configuration options for {@link ReducedEffectsPolicy}. */
export interface ReducedEffectsPolicyOptions {
  /**
   * Particle count multiplier applied when reduced effects are active.
   * Clamped to `[0, 1]`. Defaults to `0.5`.
   */
  readonly reducedParticleScale?: number;
}

/** Per-call overrides for {@link ReducedEffectsPolicy.evaluate}. */
export interface ReducedEffectsEvaluateOptions {
  /**
   * Explicit `deviceSettings.reducedEffects` value (for example from a
   * component that already subscribed to `useDeviceSettings()`). When omitted,
   * the policy reads the persisted device settings record safely.
   */
  readonly reducedEffects?: boolean;
  /**
   * Explicit override for `prefers-reduced-motion` (useful in deterministic
   * simulations and headless tests). When omitted, queries `window.matchMedia`.
   */
  readonly prefersReducedMotion?: boolean;
}

function readOsReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function readPersistedDeviceReducedEffects(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    const raw = safeGetRawItem(DEVICE_SETTINGS_STORAGE_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return false;
    }
    return (parsed as Record<string, unknown>).reducedEffects === true;
  } catch {
    return false;
  }
}

/**
 * Evaluates whether an arcade game should suppress high-intensity motion cues
 * (shake, flash, hit-stop) and scale down particle counts.
 */
export class ReducedEffectsPolicy {
  private readonly reducedParticleScale: number;

  /**
   * Creates a reduced-effects policy evaluator.
   *
   * @param options - Optional reduced particle scaling factor.
   */
  constructor(options: ReducedEffectsPolicyOptions = {}) {
    const scale = options.reducedParticleScale ?? 0.5;
    this.reducedParticleScale = Number.isFinite(scale)
      ? clamp(scale, 0, 1)
      : 0.5;
  }

  /**
   * Resolves the current policy snapshot combining OS reduced motion and
   * arcade device settings.
   *
   * @param overrides - Optional explicit flags overriding environment reads.
   * @returns The resolved policy snapshot.
   */
  public evaluate(
    overrides: ReducedEffectsEvaluateOptions = {}
  ): ReducedEffectsSnapshot {
    const prefersReducedMotion =
      overrides.prefersReducedMotion ?? readOsReducedMotion();
    const deviceReducedEffects =
      overrides.reducedEffects ?? readPersistedDeviceReducedEffects();
    const reduced = prefersReducedMotion || deviceReducedEffects;

    return {
      reduced,
      prefersReducedMotion,
      deviceReducedEffects,
      allowShake: !reduced,
      allowFlash: !reduced,
      allowHitStop: !reduced,
      particleScale: reduced ? this.reducedParticleScale : 1,
    };
  }

  /**
   * Convenience check returning `true` when reduced effects are active.
   *
   * @param overrides - Optional explicit flags overriding environment reads.
   * @returns Whether calm/reduced visuals should be used.
   */
  public isReduced(overrides: ReducedEffectsEvaluateOptions = {}): boolean {
    return this.evaluate(overrides).reduced;
  }

  /**
   * Scales a requested particle burst count according to the active policy.
   *
   * @param count - Requested unscaled particle count.
   * @param overrides - Optional explicit flags overriding environment reads.
   * @returns Non-negative integer particle count to emit.
   */
  public scaleParticleCount(
    count: number,
    overrides: ReducedEffectsEvaluateOptions = {}
  ): number {
    if (!Number.isFinite(count) || count <= 0) return 0;
    const { particleScale } = this.evaluate(overrides);
    return Math.max(0, Math.round(count * particleScale));
  }
}

/** Shared default policy instance with `reducedParticleScale = 0.5`. */
export const DEFAULT_REDUCED_EFFECTS_POLICY = new ReducedEffectsPolicy();

/**
 * Resolves a {@link ReducedEffectsSnapshot} using {@link DEFAULT_REDUCED_EFFECTS_POLICY}.
 *
 * @param overrides - Optional explicit flags overriding environment reads.
 * @returns The resolved policy snapshot.
 */
export function resolveReducedEffectsPolicy(
  overrides: ReducedEffectsEvaluateOptions = {}
): ReducedEffectsSnapshot {
  return DEFAULT_REDUCED_EFFECTS_POLICY.evaluate(overrides);
}
