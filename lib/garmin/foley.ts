/**
 * Procedural Web Audio foley for Monkey C Mayhem.
 * Synthesizes layered piezo tones and filtered noise bursts through the
 * shared SoundEngine without external audio assets.
 */
import { getSoundEngine } from "@/lib/audio";
import { clamp } from "../game-utils";

/**
 * Plays a crisp jump foley cue with an upward piezo sweep and soft air click.
 */
export function playMonkeyCJumpFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: 620,
    endFrequency: 1180,
    rampType: "exponential",
    duration: 0.065,
    type: "triangle",
    volume: 0.16,
    attack: 0.004,
    decay: 0.02,
    sustain: 0.35,
    release: 0.03,
    channel: "sfx",
  });
  engine.playNoise({
    duration: 0.025,
    volume: 0.06,
    filterType: "highpass",
    filterFrequency: 2400,
    channel: "sfx",
  });
}

/**
 * Plays a layered bug or foe stomp impact with pitch escalation along a stomp chain.
 *
 * @param chain - Current airborne stomp chain count (1-indexed).
 */
export function playMonkeyCStompFoley(chain = 1): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  const clampedChain = clamp(Math.floor(chain), 1, 8);
  const pitchBoost = Math.pow(1.08, clampedChain - 1);

  engine.playTone({
    frequency: 260 * pitchBoost,
    endFrequency: 95,
    rampType: "exponential",
    duration: 0.075,
    type: "triangle",
    volume: 0.24,
    attack: 0.003,
    decay: 0.025,
    sustain: 0.2,
    release: 0.035,
    channel: "sfx",
  });
  engine.playTone({
    frequency: 520 * pitchBoost,
    endFrequency: 780 * pitchBoost,
    rampType: "exponential",
    duration: 0.05,
    delay: 0.02,
    type: "square",
    volume: 0.12,
    attack: 0.003,
    decay: 0.015,
    sustain: 0.25,
    release: 0.025,
    channel: "sfx",
  });
  engine.playNoise({
    duration: 0.045,
    volume: 0.14,
    filterType: "bandpass",
    filterFrequency: 1200 * pitchBoost,
    filterQ: 1.4,
    channel: "sfx",
  });
}

/**
 * Plays a bright ascending chime pair when collecting Kudos tokens.
 */
export function playMonkeyCKudosPickupFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: 880,
    duration: 0.045,
    type: "sine",
    volume: 0.16,
    attack: 0.003,
    decay: 0.015,
    sustain: 0.4,
    release: 0.025,
    channel: "sfx",
  });
  engine.playTone({
    frequency: 1318.5,
    duration: 0.065,
    delay: 0.04,
    type: "sine",
    volume: 0.18,
    attack: 0.003,
    decay: 0.02,
    sustain: 0.4,
    release: 0.04,
    channel: "sfx",
  });
}

/**
 * Plays a crisp digital chip chirp and high-pass tick for RAM, flash, or power-up pickups.
 */
export function playMonkeyCRamPickupFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: 1046.5,
    endFrequency: 1567.98,
    rampType: "exponential",
    duration: 0.055,
    type: "square",
    volume: 0.13,
    attack: 0.002,
    decay: 0.02,
    sustain: 0.3,
    release: 0.025,
    channel: "sfx",
  });
  engine.playNoise({
    duration: 0.02,
    volume: 0.07,
    filterType: "highpass",
    filterFrequency: 3200,
    channel: "sfx",
  });
}

/**
 * Plays a heavy sub-bass drop and low-pass noise thud for Burpee ground slams.
 */
export function playMonkeyCGroundSlamFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: 180,
    endFrequency: 46,
    rampType: "exponential",
    duration: 0.14,
    type: "triangle",
    volume: 0.3,
    attack: 0.003,
    decay: 0.04,
    sustain: 0.25,
    release: 0.06,
    channel: "sfx",
  });
  engine.playNoise({
    duration: 0.09,
    volume: 0.22,
    filterType: "lowpass",
    filterFrequency: 680,
    filterQ: 1.2,
    channel: "sfx",
  });
}

/**
 * Plays a subtle footfall thump when the runner lands back on footing.
 *
 * @param heavy - Whether the landing was from a high drop.
 */
export function playMonkeyCLandingFoley(heavy = false): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: heavy ? 135 : 165,
    endFrequency: 62,
    rampType: "exponential",
    duration: heavy ? 0.065 : 0.04,
    type: "sine",
    volume: heavy ? 0.16 : 0.09,
    attack: 0.002,
    decay: 0.015,
    sustain: 0.15,
    release: 0.02,
    channel: "sfx",
  });
  engine.playNoise({
    duration: heavy ? 0.04 : 0.025,
    volume: heavy ? 0.1 : 0.05,
    filterType: "lowpass",
    filterFrequency: 520,
    channel: "sfx",
  });
}

/**
 * Plays an authentic dual-beep watch lap split chime.
 */
export function playMonkeyCLapSplitFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: 1396.91,
    duration: 0.055,
    type: "square",
    volume: 0.15,
    attack: 0.002,
    decay: 0.015,
    sustain: 0.5,
    release: 0.02,
    channel: "sfx",
  });
  engine.playTone({
    frequency: 1760,
    duration: 0.095,
    delay: 0.075,
    type: "square",
    volume: 0.17,
    attack: 0.002,
    decay: 0.02,
    sustain: 0.5,
    release: 0.035,
    channel: "sfx",
  });
}

/**
 * Plays a gritty collision or fatal crash foley cue.
 *
 * @param fatal - True when the collision ends the run (crash or power loss).
 */
export function playMonkeyCCollisionFoley(fatal = false): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency: fatal ? 210 : 280,
    endFrequency: fatal ? 58 : 110,
    rampType: "exponential",
    duration: fatal ? 0.22 : 0.11,
    type: "sawtooth",
    volume: fatal ? 0.24 : 0.18,
    attack: 0.003,
    decay: 0.04,
    sustain: 0.3,
    release: fatal ? 0.08 : 0.04,
    channel: "sfx",
  });
  engine.playNoise({
    duration: fatal ? 0.14 : 0.065,
    volume: fatal ? 0.2 : 0.13,
    filterType: "bandpass",
    filterFrequency: fatal ? 720 : 1050,
    filterQ: 1.1,
    channel: "sfx",
  });
}
