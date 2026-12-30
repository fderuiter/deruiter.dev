"use client";

import { useCallback, useMemo, useRef, type RefObject } from "react";
import { useCabinetSetup } from "@/components/arcade/CabinetSetupContext";
import { useArcadeCalmMotion } from "@/hooks/useArcadeCalmMotion";
import {
  crtCalibrationForFilter,
  type CabinetCrtFilter,
  type CRTCalibrationConfig,
} from "@/lib/arcade";
import { CameraImpulse, type HitStopClock } from "@/lib/arcade/polish";
import type { RngSeed } from "@/lib/arcade/rng";
import { triggerHaptic, type HapticPatternName } from "@/lib/haptics";

/** Largest shake offset, in CSS pixels, whatever a game asks for. */
export const ARCADE_FX_MAX_SHAKE_PX = 6;

/** Narrowest viewport, in CSS pixels, that gets shake and flash. */
export const ARCADE_FX_MIN_VIEWPORT_PX = 768;

/** Minimum gap, in milliseconds, between equal- or lower-priority haptic cues. */
export const ARCADE_FX_HAPTIC_COOLDOWN_MS = 45;

const SHAKE_DURATION_MS = 220;
const FLASH_DURATION_MS = 160;

/** Priority order allowing higher-impact outcomes to preempt rapid low-priority cues. */
const HAPTIC_PRIORITY: Readonly<Record<HapticPatternName, number>> = {
  tap: 1,
  warning: 2,
  heavy: 3,
  success: 4,
  fail: 5,
};

/** How much of a requested shake each Setup Wizard setting lets through. */
const SHAKE_SCALE = { none: 0, subtle: 0.5, high: 1 } as const;

/** Options for {@link useArcadeFx}. */
export interface ArcadeFxOptions {
  /**
   * The game's own effects toggle, if it has one. Defaults to true. Effects
   * run only when this and the cabinet's Setup Wizard setting both allow them.
   */
  enabled?: boolean;
  /**
   * Optional seed for deterministic screen-shake keyframes. Defaults to
   * `"arcade-fx"`.
   */
  seed?: RngSeed;
  /**
   * Optional fixed-timestep hit-stop clock from `@/lib/arcade/polish`. When
   * provided, `hitStop` and `isHitStopped` bridge to this clock instead of
   * wall-clock `performance.now()`.
   */
  hitStopClock?: HitStopClock;
}

/** Feedback effects returned by {@link useArcadeFx}. */
export interface ArcadeFx {
  /** Attach to the element that shakes, usually the canvas wrapper. */
  stageRef: RefObject<HTMLDivElement | null>;
  /**
   * Attach to an absolutely positioned overlay inside the stage with
   * `opacity: 0` and `pointer-events: none`. Flash fades it in and out.
   */
  flashRef: RefObject<HTMLDivElement | null>;
  /**
   * Shakes the stage by up to `px` CSS pixels, scaled by the Setup Wizard's
   * screen shake setting and capped at {@link ARCADE_FX_MAX_SHAKE_PX}.
   */
  shake: (px: number) => void;
  /** Briefly shows the flash overlay in `color`. */
  flash: (color?: string) => void;
  /** Freezes the game for `ms` milliseconds; read it with `isHitStopped`. */
  hitStop: (ms: number) => void;
  /** True while a hit stop is running. Call it from the game loop. */
  isHitStopped: () => boolean;
  /**
   * Triggers a named haptic pattern through `triggerHaptic`. Unlike shake and
   * flash, haptics stay active below 768px and under calm motion whenever the
   * device's Vibration setting is enabled, with a short cooldown that lets
   * higher-priority outcomes (`heavy`, `success`, `fail`) preempt rapid
   * lower-priority cues (`tap`, `warning`).
   */
  haptic: (pattern: HapticPatternName) => void;
  /**
   * True when calm motion is active from either the cabinet's `reducedEffects`
   * setting or OS `prefers-reduced-motion`.
   */
  calmMotion: boolean;
  /**
   * The Setup Wizard's CRT setting, or `off` outside a cabinet. The cabinet
   * draws the CRT layer itself; a game reads this only to match it, for
   * example to skip a CRT pass of its own.
   */
  crtFilter: CabinetCrtFilter;
  /**
   * The calibration for `crtFilter` from `lib/arcade/crt-pipeline.ts`, for a
   * game that draws its CRT inside its canvas with `renderCRTEffects`.
   * Null when the setting is `off`.
   */
  crtCalibration: CRTCalibrationConfig | null;
}

function isNarrowViewport(): boolean {
  if (typeof window === "undefined") return true;
  return window.innerWidth < ARCADE_FX_MIN_VIEWPORT_PX;
}

/**
 * Shared arcade feedback: screen shake, a colour flash and hit stop, plus the
 * Setup Wizard's CRT setting.
 *
 * Shake and flash animate only `transform` and `opacity` through the Web
 * Animations API, so they cost no React renders and no game-loop work. Both
 * are skipped under `prefers-reduced-motion`, when cabinet `reducedEffects`
 * (`deviceSettings.reducedEffects`) is active, below a 768px viewport, and
 * when the cabinet's Setup Wizard sets screen shake to none. Shake offsets
 * are sampled deterministically through `CameraImpulse`. Hit stop bridges to
 * an optional `HitStopClock` when provided, or falls back to a wall-clock
 * timestamp. Both wizard settings, `screenShake` and `crtFilter`, are read
 * through the cabinet's setup context.
 *
 * @param options - The game's own effects toggle, optional RNG seed, and optional HitStopClock.
 * @returns Refs to attach and the effect triggers.
 */
export function useArcadeFx(options: ArcadeFxOptions = {}): ArcadeFx {
  const { enabled = true, seed = "arcade-fx", hitStopClock } = options;
  const setup = useCabinetSetup();
  const calmMotion = useArcadeCalmMotion();
  const shakeScale = SHAKE_SCALE[setup?.config.screenShake ?? "subtle"];
  const crtFilter: CabinetCrtFilter = setup?.config.crtFilter ?? "off";
  const crtCalibration = useMemo(() => {
    const base = crtCalibrationForFilter(crtFilter);
    if (!base) return null;
    return calmMotion ? { ...base, flickerShimmer: false } : base;
  }, [crtFilter, calmMotion]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const hitStopUntilRef = useRef(0);
  const impulseRef = useRef<CameraImpulse | null>(null);
  const impulseSeedRef = useRef<RngSeed>(seed);
  const lastHapticRef = useRef<{ at: number; priority: number }>({
    at: -Infinity,
    priority: 0,
  });

  const shake = useCallback(
    (px: number) => {
      const el = stageRef.current;
      const amount = Math.min(ARCADE_FX_MAX_SHAKE_PX, px * shakeScale);
      if (!enabled || amount < 0.5 || !el || calmMotion || isNarrowViewport())
        return;
      if (typeof el.animate !== "function") return;
      if (!impulseRef.current || impulseSeedRef.current !== seed) {
        impulseSeedRef.current = seed;
        impulseRef.current = new CameraImpulse({
          seed,
          maxOffsetPx: ARCADE_FX_MAX_SHAKE_PX,
        });
      }
      const frames = impulseRef.current.sampleKeyframes(amount);
      el.animate(
        [
          { transform: "translate(0, 0)" },
          ...frames.map((frame) => ({
            transform: `translate(${frame.x}px, ${frame.y}px)`,
          })),
          { transform: "translate(0, 0)" },
        ],
        { duration: SHAKE_DURATION_MS, easing: "ease-out" }
      );
    },
    [enabled, seed, shakeScale, calmMotion]
  );

  const flash = useCallback(
    (color = "#ffffff") => {
      const el = flashRef.current;
      if (
        !enabled ||
        shakeScale === 0 ||
        !el ||
        calmMotion ||
        isNarrowViewport()
      )
        return;
      if (typeof el.animate !== "function") return;
      el.style.backgroundColor = color;
      el.animate([{ opacity: 0 }, { opacity: 0.35 }, { opacity: 0 }], {
        duration: FLASH_DURATION_MS,
        easing: "ease-out",
      });
    },
    [enabled, shakeScale, calmMotion]
  );

  const hitStop = useCallback(
    (ms: number) => {
      if (!enabled || calmMotion) return;
      if (hitStopClock) {
        hitStopClock.trigger(ms);
        return;
      }
      hitStopUntilRef.current = Math.max(
        hitStopUntilRef.current,
        performance.now() + ms
      );
    },
    [enabled, calmMotion, hitStopClock]
  );

  const isHitStopped = useCallback(() => {
    if (hitStopClock) {
      return hitStopClock.isFrozen();
    }
    return performance.now() < hitStopUntilRef.current;
  }, [hitStopClock]);

  const haptic = useCallback((pattern: HapticPatternName) => {
    const now =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const priority = HAPTIC_PRIORITY[pattern];
    const prev = lastHapticRef.current;
    if (
      now - prev.at < ARCADE_FX_HAPTIC_COOLDOWN_MS &&
      priority <= prev.priority
    ) {
      return;
    }
    lastHapticRef.current = { at: now, priority };
    triggerHaptic(pattern);
  }, []);

  return useMemo(
    () => ({
      stageRef,
      flashRef,
      shake,
      flash,
      hitStop,
      isHitStopped,
      haptic,
      calmMotion,
      crtFilter,
      crtCalibration,
    }),
    [
      shake,
      flash,
      hitStop,
      isHitStopped,
      haptic,
      calmMotion,
      crtFilter,
      crtCalibration,
    ]
  );
}
