/**
 * Shared procedural Web Audio foley kit for arcade titles.
 *
 * Synthesizes layered tactile cues (paper ticks, stamps, audit pings, crisis
 * alerts, protocol deviations, day rollovers, and closeout fanfares) through
 * the singleton {@link SoundEngine} from `@/lib/audio`, with zero network
 * assets and deterministic seeded variation via {@link createRng}.
 */

import { getSoundEngine, type SoundEngine } from "@/lib/audio";
import { createRng, type RngSeed, type SessionRng } from "./rng";
import { clamp } from "./utils";

/** Procedural foley presets available to arcade games. */
export const ARCADE_FOLEY_PRESETS = [
  "paperTick",
  "paperStamp",
  "auditPing",
  "crisisAlert",
  "protocolDeviation",
  "dayRollover",
  "closeoutFanfare",
] as const;

/** A named procedural foley preset. */
export type ArcadeFoleyPreset = (typeof ARCADE_FOLEY_PRESETS)[number];

/** Optional playback overrides for {@link playArcadeFoley}. */
export interface ArcadeFoleyOptions {
  /**
   * Optional deterministic seed for pitch and stereo pan variation.
   * When omitted, an internal deterministic seeded stream is advanced.
   */
  readonly seed?: RngSeed;
  /** Optional volume multiplier in [0, 1.5], defaulting to 1. */
  readonly volume?: number;
  /** Optional custom SoundEngine instance (defaults to `getSoundEngine()`). */
  readonly engine?: SoundEngine;
}

const defaultFoleyRng: SessionRng = createRng("arcade-foley-kit-v1");

function resolveRng(seed?: RngSeed): SessionRng {
  return seed !== undefined ? createRng(seed) : defaultFoleyRng;
}

/**
 * Synthesizes and plays a layered procedural foley preset through the shared
 * {@link SoundEngine}. Respects mute and accessibility bypasses and never
 * throws.
 *
 * @param preset - The foley preset to play.
 * @param options - Optional seed, volume scale, or engine override.
 * @returns `true` if audio playback was scheduled, `false` if muted, bypassed,
 *   or synthesis failed.
 */
export function playArcadeFoley(
  preset: ArcadeFoleyPreset,
  options: ArcadeFoleyOptions = {}
): boolean {
  const engine = options.engine ?? getSoundEngine();
  if (!engine.isSoundAllowed()) return false;

  const scale = clamp(options.volume ?? 1, 0, 1.5);
  if (scale <= 0) return false;

  const rng = resolveRng(options.seed);
  const jitter = rng.range(0.97, 1.03);
  const pan = rng.range(-0.14, 0.14);

  try {
    switch (preset) {
      case "paperTick": {
        // Subtle folder rustle + crisp tactile click for inbox selection.
        engine.playNoise({
          duration: 0.032,
          volume: 0.045 * scale,
          filterType: "bandpass",
          filterFrequency: 1900 * jitter,
          filterQ: 2.2,
          pan,
        });
        engine.playTone({
          frequency: 520 * jitter,
          endFrequency: 360 * jitter,
          type: "triangle",
          duration: 0.035,
          volume: 0.05 * scale,
          attack: 0.003,
          decay: 0.015,
          sustain: 0.2,
          release: 0.015,
          pan,
        });
        return true;
      }

      case "paperStamp": {
        // Layered ink-pad thump, paper snap noise, and low desk resonance.
        engine.playTone({
          frequency: 155 * jitter,
          endFrequency: 68 * jitter,
          type: "triangle",
          duration: 0.085,
          volume: 0.14 * scale,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.25,
          release: 0.035,
          pan,
        });
        engine.playNoise({
          duration: 0.045,
          delay: 0.006,
          volume: 0.08 * scale,
          filterType: "bandpass",
          filterFrequency: 1350 * jitter,
          filterQ: 1.6,
          pan,
        });
        engine.playTone({
          frequency: 280 * jitter,
          endFrequency: 190 * jitter,
          type: "square",
          duration: 0.03,
          delay: 0.012,
          volume: 0.045 * scale,
          pan,
        });
        return true;
      }

      case "auditPing": {
        // Clinical inspection chime + subtle paper rustle for site audits.
        engine.playNoise({
          duration: 0.04,
          volume: 0.05 * scale,
          filterType: "highpass",
          filterFrequency: 2200 * jitter,
          filterQ: 1.2,
          pan: -pan,
        });
        engine.playTone({
          frequency: 587.33 * jitter,
          type: "sine",
          duration: 0.09,
          volume: 0.08 * scale,
          attack: 0.005,
          decay: 0.03,
          sustain: 0.4,
          release: 0.05,
          pan,
        });
        engine.playTone({
          frequency: 880 * jitter,
          type: "triangle",
          duration: 0.12,
          delay: 0.075,
          volume: 0.07 * scale,
          attack: 0.005,
          decay: 0.04,
          sustain: 0.35,
          release: 0.06,
          pan: -pan,
        });
        return true;
      }

      case "crisisAlert": {
        // Urgent two-pulse high-contrast alert with harmonic tension.
        engine.playTone({
          frequency: 784 * jitter,
          endFrequency: 622.25 * jitter,
          type: "sawtooth",
          duration: 0.11,
          volume: 0.09 * scale,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.45,
          release: 0.04,
          pan,
        });
        engine.playTone({
          frequency: 392 * jitter,
          type: "square",
          duration: 0.1,
          volume: 0.055 * scale,
          pan: -pan,
        });
        engine.playTone({
          frequency: 830.61 * jitter,
          endFrequency: 554.37 * jitter,
          type: "sawtooth",
          duration: 0.14,
          delay: 0.14,
          volume: 0.095 * scale,
          attack: 0.004,
          decay: 0.05,
          sustain: 0.4,
          release: 0.05,
          pan: -pan,
        });
        engine.playNoise({
          duration: 0.05,
          delay: 0.14,
          volume: 0.045 * scale,
          filterType: "bandpass",
          filterFrequency: 2400 * jitter,
          filterQ: 3,
          pan,
        });
        return true;
      }

      case "protocolDeviation": {
        // Dissonant tritone warning pulse + low desk thud for deviations.
        engine.playTone({
          frequency: 311.13 * jitter,
          endFrequency: 220 * jitter,
          type: "sawtooth",
          duration: 0.14,
          volume: 0.085 * scale,
          attack: 0.005,
          decay: 0.05,
          sustain: 0.35,
          release: 0.06,
          pan,
        });
        engine.playTone({
          frequency: 220 * jitter,
          endFrequency: 155.56 * jitter,
          type: "square",
          duration: 0.16,
          delay: 0.045,
          volume: 0.065 * scale,
          attack: 0.005,
          decay: 0.05,
          sustain: 0.3,
          release: 0.06,
          pan: -pan,
        });
        engine.playNoise({
          duration: 0.06,
          volume: 0.065 * scale,
          filterType: "lowpass",
          filterFrequency: 900 * jitter,
          filterQ: 1.5,
          pan,
        });
        return true;
      }

      case "dayRollover": {
        // Calendar page flip + warm two-step evening/morning desk bell.
        engine.playNoise({
          duration: 0.075,
          volume: 0.065 * scale,
          filterType: "bandpass",
          filterFrequency: 1600 * jitter,
          filterQ: 1.4,
          pan,
        });
        engine.playTone({
          frequency: 392 * jitter,
          type: "triangle",
          duration: 0.11,
          delay: 0.03,
          volume: 0.08 * scale,
          attack: 0.006,
          decay: 0.04,
          sustain: 0.4,
          release: 0.06,
          pan,
        });
        engine.playTone({
          frequency: 523.25 * jitter,
          type: "sine",
          duration: 0.18,
          delay: 0.12,
          volume: 0.09 * scale,
          attack: 0.006,
          decay: 0.05,
          sustain: 0.45,
          release: 0.09,
          pan: -pan,
        });
        return true;
      }

      case "closeoutFanfare": {
        // Ascending brass-like triad + ceremonial closeout stamp.
        const notes = [
          { frequency: 392, delay: 0, duration: 0.12 },
          { frequency: 493.88, delay: 0.11, duration: 0.12 },
          { frequency: 587.33, delay: 0.22, duration: 0.14 },
          { frequency: 783.99, delay: 0.34, duration: 0.28 },
        ] as const;

        for (let i = 0; i < notes.length; i += 1) {
          const note = notes[i];
          const notePan = i % 2 === 0 ? pan : -pan;
          engine.playTone({
            frequency: note.frequency * jitter,
            type: i === notes.length - 1 ? "triangle" : "sine",
            duration: note.duration,
            delay: note.delay,
            volume: (i === notes.length - 1 ? 0.11 : 0.085) * scale,
            attack: 0.008,
            decay: 0.04,
            sustain: 0.5,
            release: 0.1,
            pan: notePan,
          });
        }
        // Final closeout ink stamp landing on the tonic.
        engine.playTone({
          frequency: 146.83 * jitter,
          endFrequency: 73.42 * jitter,
          type: "triangle",
          duration: 0.11,
          delay: 0.34,
          volume: 0.12 * scale,
          pan: 0,
        });
        engine.playNoise({
          duration: 0.05,
          delay: 0.34,
          volume: 0.075 * scale,
          filterType: "bandpass",
          filterFrequency: 1450 * jitter,
          filterQ: 1.5,
          pan: 0,
        });
        return true;
      }
    }
  } catch {
    // Audio is polish: synthesis failures never disrupt gameplay.
    return false;
  }
}
