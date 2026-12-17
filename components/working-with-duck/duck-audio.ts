/**
 * Procedural foley bank and Web Audio lookahead lo-fi music scheduler
 * for Working With Duck.
 *
 * Uses SoundEngine synthesis primitives exclusively (zero external audio files)
 * and keeps cosmetic pitch variation on its own seeded Mulberry32 stream,
 * completely isolated from gameplay session.rng.
 */

import {
  getSoundEngine,
  type SequenceHandle,
  type SequenceNote,
  type SoundEngine,
} from "@/lib/audio";
import { createRng, type RngSeed, type SessionRng } from "@/lib/arcade/rng";
import { clamp } from "@/lib/game-utils";
import { CANVAS_WIDTH, type SoundCue } from "@/lib/working-with-duck-engine";

const DEFAULT_FOLEY_SEED = "working-with-duck-foley";
const MAX_STEREO_PAN = 0.8;

const LOFI_CHORDS: readonly (readonly number[])[] = [
  [261.63, 329.63, 392.0, 493.88], // Cmaj7
  [220.0, 261.63, 329.63, 392.0], // Am7
  [293.66, 349.23, 440.0, 523.25], // Dm7
  [196.0, 246.94, 293.66, 349.23], // G7
];

const CHORD_INTERVAL_SEC = 2.4;
const LOOKAHEAD_SEC = 0.25;
const SCHEDULER_POLL_MS = 100;
const CHORD_STRUM_STEP_SEC = 0.045;
const CHORD_NOTE_PANS = [-0.24, -0.08, 0.08, 0.24] as const;

/**
 * Creates a cosmetic seeded RNG stream for foley pitch variation, isolated from
 * gameplay session.rng so replay fixtures and daily seeds stay bit-identical.
 */
export function createDuckFoleyRng(
  seed: RngSeed = DEFAULT_FOLEY_SEED
): SessionRng {
  return createRng(seed);
}

/**
 * Maps Duck's horizontal canvas coordinate to a gentle stereo pan position in [-0.8, 0.8].
 */
export function duckXToPan(
  duckX: number,
  canvasWidth: number = CANVAS_WIDTH
): number {
  if (
    !Number.isFinite(duckX) ||
    !Number.isFinite(canvasWidth) ||
    canvasWidth <= 0
  ) {
    return 0;
  }
  const normalized = (duckX / canvasWidth) * 2 - 1;
  return clamp(normalized * MAX_STEREO_PAN, -MAX_STEREO_PAN, MAX_STEREO_PAN);
}

interface DuckCueOptions {
  duckX?: number;
  canvasWidth?: number;
  rng?: SessionRng;
  engine?: SoundEngine;
}

/**
 * Synthesizes a procedural foley cue for Working With Duck via SoundEngine.
 */
export function playDuckSoundCue(
  cue: SoundCue,
  options: DuckCueOptions = {}
): void {
  const engine = options.engine ?? getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  const pan =
    typeof options.duckX === "number"
      ? duckXToPan(options.duckX, options.canvasWidth)
      : 0;
  const rng = options.rng;
  const jitter = (min: number, max: number): number =>
    rng ? rng.range(min, max) : (min + max) / 2;

  switch (cue) {
    case "tippy-tap": {
      const pitch = jitter(680, 920);
      engine.playNoise({
        duration: 0.016,
        volume: 0.16,
        filterType: "highpass",
        filterFrequency: 2400,
        filterEndFrequency: 1400,
        attack: 0.001,
        decay: 0.012,
        sustain: 0.05,
        release: 0.01,
        pan,
      });
      engine.playTone({
        frequency: pitch,
        endFrequency: pitch * 0.65,
        duration: 0.02,
        type: "triangle",
        volume: 0.14,
        attack: 0.002,
        decay: 0.015,
        sustain: 0.05,
        release: 0.01,
        filterType: "bandpass",
        filterFrequency: 1200,
        filterQ: 1.5,
        pan,
      });
      break;
    }

    case "squeak": {
      const base = jitter(1120, 1280);
      engine.playSequence([
        {
          frequency: base,
          endFrequency: base * 1.42,
          duration: 0.055,
          type: "triangle",
          volume: 0.24,
          attack: 0.005,
          decay: 0.02,
          sustain: 0.6,
          release: 0.02,
          filterType: "bandpass",
          filterFrequency: base * 1.3,
          filterEndFrequency: base * 1.8,
          filterQ: 2.8,
          pan,
        },
        {
          frequency: base * 1.38,
          endFrequency: base * 1.05,
          duration: 0.045,
          delay: 0.055,
          type: "sine",
          volume: 0.2,
          attack: 0.004,
          decay: 0.02,
          sustain: 0.4,
          release: 0.025,
          pan,
        },
      ]);
      engine.playNoise({
        duration: 0.035,
        volume: 0.08,
        filterType: "bandpass",
        filterFrequency: 2600,
        filterEndFrequency: 3400,
        filterQ: 3,
        attack: 0.004,
        decay: 0.02,
        sustain: 0.1,
        release: 0.015,
        pan,
      });
      break;
    }

    case "bark": {
      const pitch = jitter(310, 365);
      engine.playTone({
        frequency: pitch,
        endFrequency: pitch * 0.46,
        duration: 0.095,
        type: "sawtooth",
        volume: 0.28,
        attack: 0.006,
        decay: 0.045,
        sustain: 0.25,
        release: 0.045,
        filterType: "bandpass",
        filterFrequency: 920,
        filterEndFrequency: 360,
        filterQ: 2.2,
        pan,
      });
      engine.playTone({
        frequency: pitch * 0.65,
        endFrequency: pitch * 0.38,
        duration: 0.085,
        delay: 0.018,
        type: "triangle",
        volume: 0.22,
        attack: 0.005,
        decay: 0.04,
        sustain: 0.2,
        release: 0.04,
        filterType: "lowpass",
        filterFrequency: 680,
        filterEndFrequency: 260,
        pan,
      });
      engine.playNoise({
        duration: 0.05,
        volume: 0.14,
        filterType: "bandpass",
        filterFrequency: 1100,
        filterEndFrequency: 420,
        filterQ: 1.6,
        attack: 0.004,
        decay: 0.03,
        sustain: 0.1,
        release: 0.02,
        pan,
      });
      break;
    }

    case "belly-rub": {
      const base = jitter(470, 565);
      engine.playTone({
        frequency: base,
        endFrequency: base * 1.14,
        rampType: "linear",
        duration: 0.09,
        type: "triangle",
        volume: 0.2,
        attack: 0.018,
        decay: 0.04,
        sustain: 0.45,
        release: 0.06,
        filterType: "lowpass",
        filterFrequency: 1100,
        filterEndFrequency: 1600,
        filterQ: 1.1,
        pan,
      });
      break;
    }

    case "whistle": {
      engine.playSequence([
        {
          frequency: 1620,
          endFrequency: 1960,
          duration: 0.085,
          type: "sine",
          volume: 0.22,
          attack: 0.01,
          decay: 0.025,
          sustain: 0.7,
          release: 0.03,
          pan,
        },
        {
          frequency: 1960,
          endFrequency: 2240,
          duration: 0.075,
          delay: 0.075,
          type: "sine",
          volume: 0.24,
          attack: 0.008,
          decay: 0.025,
          sustain: 0.6,
          release: 0.04,
          pan,
        },
      ]);
      engine.playNoise({
        duration: 0.11,
        volume: 0.07,
        filterType: "bandpass",
        filterFrequency: 2400,
        filterEndFrequency: 3100,
        filterQ: 4,
        attack: 0.015,
        decay: 0.04,
        sustain: 0.3,
        release: 0.035,
        pan,
      });
      break;
    }

    case "snore": {
      engine.playTone({
        frequency: 138,
        endFrequency: 96,
        duration: 0.26,
        type: "sawtooth",
        volume: 0.16,
        attack: 0.06,
        decay: 0.08,
        sustain: 0.45,
        release: 0.12,
        filterType: "lowpass",
        filterFrequency: 340,
        filterEndFrequency: 190,
        filterQ: 1.8,
        pan,
      });
      engine.playNoise({
        duration: 0.24,
        volume: 0.09,
        filterType: "bandpass",
        filterFrequency: 520,
        filterEndFrequency: 300,
        filterQ: 1.4,
        attack: 0.07,
        decay: 0.08,
        sustain: 0.35,
        release: 0.1,
        pan,
      });
      break;
    }

    case "ding": {
      engine.playSequence([
        {
          frequency: 523.25,
          duration: 0.085,
          type: "triangle",
          volume: 0.22,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.35,
          release: 0.09,
          filterType: "lowpass",
          filterFrequency: 2400,
          pan,
        },
        {
          frequency: 659.25,
          duration: 0.085,
          delay: 0.06,
          type: "triangle",
          volume: 0.24,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.35,
          release: 0.1,
          filterType: "lowpass",
          filterFrequency: 2600,
          pan,
        },
        {
          frequency: 783.99,
          duration: 0.13,
          delay: 0.12,
          type: "sine",
          volume: 0.26,
          attack: 0.004,
          decay: 0.05,
          sustain: 0.4,
          release: 0.16,
          pan,
        },
      ]);
      break;
    }

    case "fail": {
      engine.playSequence([
        {
          frequency: 240,
          endFrequency: 196,
          duration: 0.15,
          type: "triangle",
          volume: 0.24,
          attack: 0.01,
          decay: 0.06,
          sustain: 0.5,
          release: 0.06,
          filterType: "lowpass",
          filterFrequency: 900,
          filterEndFrequency: 480,
          pan,
        },
        {
          frequency: 190,
          endFrequency: 132,
          duration: 0.22,
          delay: 0.12,
          type: "sawtooth",
          volume: 0.2,
          attack: 0.01,
          decay: 0.08,
          sustain: 0.4,
          release: 0.1,
          filterType: "lowpass",
          filterFrequency: 650,
          filterEndFrequency: 260,
          pan,
        },
      ]);
      break;
    }

    case "door-knock": {
      const knockDelays = [0, 0.095, 0.19];
      const knockFreqs = [152, 140, 148];
      knockDelays.forEach((delay, idx) => {
        engine.playTone({
          frequency: knockFreqs[idx],
          endFrequency: 82,
          duration: 0.055,
          delay,
          type: "triangle",
          volume: 0.28,
          attack: 0.002,
          decay: 0.03,
          sustain: 0.1,
          release: 0.025,
          filterType: "lowpass",
          filterFrequency: 520,
          filterEndFrequency: 220,
          pan,
        });
        engine.playNoise({
          duration: 0.03,
          delay,
          volume: 0.16,
          filterType: "bandpass",
          filterFrequency: 780,
          filterEndFrequency: 340,
          filterQ: 2.1,
          attack: 0.001,
          decay: 0.02,
          sustain: 0.05,
          release: 0.015,
          pan,
        });
      });
      break;
    }

    case "squirrel-chirp": {
      engine.playSequence([
        {
          frequency: 2150,
          endFrequency: 2780,
          duration: 0.038,
          type: "sine",
          volume: 0.2,
          attack: 0.003,
          decay: 0.015,
          sustain: 0.4,
          release: 0.015,
          pan,
        },
        {
          frequency: 2450,
          endFrequency: 3050,
          duration: 0.042,
          delay: 0.05,
          type: "triangle",
          volume: 0.22,
          attack: 0.003,
          decay: 0.015,
          sustain: 0.4,
          release: 0.02,
          filterType: "highpass",
          filterFrequency: 1800,
          pan,
        },
      ]);
      break;
    }

    case "hiccup": {
      engine.playTone({
        frequency: 430,
        endFrequency: 810,
        duration: 0.04,
        type: "sine",
        volume: 0.24,
        attack: 0.003,
        decay: 0.02,
        sustain: 0.2,
        release: 0.018,
        pan,
      });
      engine.playNoise({
        duration: 0.02,
        volume: 0.09,
        filterType: "bandpass",
        filterFrequency: 1500,
        filterQ: 2,
        attack: 0.002,
        decay: 0.012,
        sustain: 0.05,
        release: 0.01,
        pan,
      });
      break;
    }

    case "combo-fanfare": {
      engine.playSequence([
        {
          frequency: 523.25,
          duration: 0.07,
          type: "triangle",
          volume: 0.22,
          attack: 0.005,
          decay: 0.03,
          sustain: 0.5,
          release: 0.06,
          filterType: "lowpass",
          filterFrequency: 2200,
          pan: clamp(pan - 0.15, -1, 1),
        },
        {
          frequency: 659.25,
          duration: 0.07,
          delay: 0.055,
          type: "triangle",
          volume: 0.24,
          attack: 0.005,
          decay: 0.03,
          sustain: 0.5,
          release: 0.06,
          filterType: "lowpass",
          filterFrequency: 2500,
          pan,
        },
        {
          frequency: 783.99,
          duration: 0.08,
          delay: 0.11,
          type: "triangle",
          volume: 0.26,
          attack: 0.005,
          decay: 0.03,
          sustain: 0.55,
          release: 0.08,
          filterType: "lowpass",
          filterFrequency: 2800,
          pan: clamp(pan + 0.15, -1, 1),
        },
        {
          frequency: 1046.5,
          duration: 0.14,
          delay: 0.165,
          type: "sine",
          volume: 0.28,
          attack: 0.006,
          decay: 0.05,
          sustain: 0.5,
          release: 0.16,
          pan,
        },
      ]);
      break;
    }

    case "trick-chime": {
      engine.playSequence([
        {
          frequency: 880,
          duration: 0.07,
          type: "sine",
          volume: 0.22,
          attack: 0.004,
          decay: 0.03,
          sustain: 0.4,
          release: 0.08,
          pan,
        },
        {
          frequency: 1174.66,
          duration: 0.09,
          delay: 0.05,
          type: "triangle",
          volume: 0.24,
          attack: 0.004,
          decay: 0.035,
          sustain: 0.45,
          release: 0.1,
          filterType: "lowpass",
          filterFrequency: 3200,
          pan,
        },
        {
          frequency: 1760,
          duration: 0.11,
          delay: 0.1,
          type: "sine",
          volume: 0.2,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.3,
          release: 0.12,
          pan,
        },
      ]);
      break;
    }

    case "paw-clap": {
      engine.playNoise({
        duration: 0.045,
        volume: 0.24,
        filterType: "bandpass",
        filterFrequency: 1450,
        filterEndFrequency: 680,
        filterQ: 1.5,
        attack: 0.002,
        decay: 0.03,
        sustain: 0.1,
        release: 0.02,
        pan,
      });
      engine.playTone({
        frequency: 390,
        endFrequency: 210,
        duration: 0.045,
        type: "triangle",
        volume: 0.22,
        attack: 0.002,
        decay: 0.025,
        sustain: 0.1,
        release: 0.02,
        pan,
      });
      break;
    }

    case "spin-whoosh": {
      engine.playNoise({
        duration: 0.14,
        volume: 0.2,
        filterType: "bandpass",
        filterFrequency: 320,
        filterEndFrequency: 1650,
        filterQ: 2.2,
        attack: 0.03,
        decay: 0.05,
        sustain: 0.4,
        release: 0.06,
        pan,
      });
      engine.playTone({
        frequency: 280,
        endFrequency: 640,
        duration: 0.12,
        type: "sine",
        volume: 0.15,
        attack: 0.02,
        decay: 0.04,
        sustain: 0.3,
        release: 0.05,
        pan,
      });
      break;
    }

    case "bath-soap": {
      const bubblePitch = jitter(760, 1140);
      engine.playTone({
        frequency: bubblePitch,
        endFrequency: bubblePitch * 1.45,
        duration: 0.04,
        type: "sine",
        volume: 0.2,
        attack: 0.003,
        decay: 0.02,
        sustain: 0.25,
        release: 0.02,
        pan,
      });
      engine.playNoise({
        duration: 0.045,
        volume: 0.1,
        filterType: "highpass",
        filterFrequency: 3200,
        filterEndFrequency: 4600,
        attack: 0.005,
        decay: 0.025,
        sustain: 0.15,
        release: 0.02,
        pan,
      });
      break;
    }

    case "bath-rinse": {
      engine.playNoise({
        duration: 0.18,
        volume: 0.2,
        filterType: "bandpass",
        filterFrequency: 1850,
        filterEndFrequency: 880,
        filterQ: 1.1,
        attack: 0.02,
        decay: 0.07,
        sustain: 0.45,
        release: 0.08,
        pan,
      });
      engine.playTone({
        frequency: 420,
        endFrequency: 560,
        duration: 0.09,
        delay: 0.04,
        type: "sine",
        volume: 0.12,
        attack: 0.01,
        decay: 0.04,
        sustain: 0.25,
        release: 0.04,
        pan,
      });
      break;
    }

    case "water-lap": {
      const lapPitch = jitter(470, 560);
      engine.playTone({
        frequency: lapPitch,
        endFrequency: lapPitch * 1.65,
        duration: 0.045,
        type: "sine",
        volume: 0.22,
        attack: 0.004,
        decay: 0.02,
        sustain: 0.25,
        release: 0.02,
        pan,
      });
      engine.playNoise({
        duration: 0.032,
        delay: 0.01,
        volume: 0.11,
        filterType: "bandpass",
        filterFrequency: 1600,
        filterEndFrequency: 2400,
        filterQ: 2.0,
        attack: 0.003,
        decay: 0.018,
        sustain: 0.1,
        release: 0.015,
        pan,
      });
      break;
    }

    case "crunch-kibble": {
      const crunchFreq = jitter(1900, 2400);
      engine.playNoise({
        duration: 0.032,
        volume: 0.24,
        filterType: "bandpass",
        filterFrequency: crunchFreq,
        filterEndFrequency: 850,
        filterQ: 1.8,
        attack: 0.002,
        decay: 0.02,
        sustain: 0.1,
        release: 0.012,
        pan,
      });
      engine.playNoise({
        duration: 0.028,
        delay: 0.028,
        volume: 0.2,
        filterType: "highpass",
        filterFrequency: 1700,
        filterEndFrequency: 950,
        attack: 0.002,
        decay: 0.018,
        sustain: 0.08,
        release: 0.012,
        pan,
      });
      engine.playTone({
        frequency: 245,
        endFrequency: 135,
        duration: 0.035,
        type: "triangle",
        volume: 0.16,
        attack: 0.002,
        decay: 0.02,
        sustain: 0.05,
        release: 0.012,
        pan,
      });
      break;
    }

    case "code-type": {
      const keyPitch = jitter(1120, 1460);
      engine.playNoise({
        duration: 0.014,
        volume: 0.14,
        filterType: "bandpass",
        filterFrequency: 2600,
        filterEndFrequency: 1400,
        filterQ: 2.2,
        attack: 0.001,
        decay: 0.01,
        sustain: 0.05,
        release: 0.008,
        pan,
      });
      engine.playTone({
        frequency: keyPitch,
        endFrequency: keyPitch * 0.72,
        duration: 0.016,
        type: "triangle",
        volume: 0.12,
        attack: 0.001,
        decay: 0.012,
        sustain: 0.05,
        release: 0.008,
        pan,
      });
      break;
    }

    case "frisbee-throw": {
      engine.playNoise({
        duration: 0.14,
        volume: 0.18,
        filterType: "bandpass",
        filterFrequency: 620,
        filterEndFrequency: 2200,
        filterQ: 2.4,
        attack: 0.015,
        decay: 0.06,
        sustain: 0.35,
        release: 0.06,
        pan,
      });
      engine.playTone({
        frequency: 580,
        endFrequency: 1080,
        duration: 0.13,
        type: "sine",
        volume: 0.18,
        attack: 0.012,
        decay: 0.05,
        sustain: 0.35,
        release: 0.05,
        pan,
      });
      break;
    }

    case "cone-bonk": {
      // Hollow plastic e-collar *clonk-boing* sound cue
      engine.playNoise({
        duration: 0.04,
        volume: 0.2,
        filterType: "bandpass",
        filterFrequency: 980,
        filterEndFrequency: 420,
        filterQ: 3.2,
        attack: 0.002,
        decay: 0.025,
        sustain: 0.1,
        release: 0.018,
        pan,
      });
      engine.playSequence([
        {
          frequency: 215,
          endFrequency: 142,
          duration: 0.065,
          type: "triangle",
          volume: 0.28,
          attack: 0.003,
          decay: 0.035,
          sustain: 0.25,
          release: 0.035,
          filterType: "bandpass",
          filterFrequency: 520,
          filterQ: 2.4,
          pan,
        },
        {
          frequency: 152,
          endFrequency: 272,
          duration: 0.075,
          delay: 0.055,
          type: "sine",
          volume: 0.22,
          attack: 0.004,
          decay: 0.035,
          sustain: 0.3,
          release: 0.05,
          pan,
        },
      ]);
      break;
    }
  }
}

interface DuckMusicSchedulerOptions {
  engine?: SoundEngine;
}

interface DuckMusicScheduler {
  start: () => void;
  stop: () => void;
}

/**
 * Creates a Web Audio lookahead chord scheduler that plays warm filtered
 * lo-fi chords on the "music" channel without setInterval rhythm drift.
 */
export function createDuckMusicScheduler(
  options: DuckMusicSchedulerOptions = {}
): DuckMusicScheduler {
  const engine = options.engine ?? getSoundEngine();
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let running = false;
  let chordIdx = 0;
  let nextChordTime = 0;
  const activeHandles = new Set<SequenceHandle>();

  const scheduleChordAt = (chordTime: number, now: number) => {
    const chord = LOFI_CHORDS[chordIdx];
    const baseDelay = Math.max(0, chordTime - now);
    const notes: SequenceNote[] = chord.map((freq, index) => ({
      frequency: freq,
      duration: 0.65,
      delay: baseDelay + index * CHORD_STRUM_STEP_SEC,
      type: index === 0 ? "sine" : "triangle",
      volume: index === 0 ? 0.15 : 0.1,
      pan: CHORD_NOTE_PANS[index] ?? 0,
      attack: 0.08,
      decay: 0.24,
      sustain: 0.45,
      release: 0.55,
      filterType: "lowpass",
      filterFrequency: index === 0 ? 720 : 1080,
      filterEndFrequency: index === 0 ? 520 : 760,
      filterQ: 0.8,
      channel: "music",
    }));

    const handle = engine.playSequence(notes, { channel: "music" });
    activeHandles.add(handle);
    if (activeHandles.size > 4) {
      const oldest = activeHandles.values().next().value;
      if (oldest) {
        activeHandles.delete(oldest);
      }
    }
    chordIdx = (chordIdx + 1) % LOFI_CHORDS.length;
  };

  const pump = () => {
    if (!running) return;
    if (!engine.isSoundAllowed() || engine.getChannelVolume("music") <= 0) {
      return;
    }

    const ctx = engine.getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (nextChordTime < now - CHORD_INTERVAL_SEC) {
      nextChordTime = now;
    }

    while (nextChordTime < now + LOOKAHEAD_SEC) {
      scheduleChordAt(nextChordTime, now);
      nextChordTime += CHORD_INTERVAL_SEC;
    }
  };

  const stop = () => {
    running = false;
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    activeHandles.forEach((handle) => {
      try {
        handle.cancel();
      } catch {}
    });
    activeHandles.clear();
  };

  const start = () => {
    if (running) return;
    if (!engine.isSoundAllowed() || engine.getChannelVolume("music") <= 0) {
      return;
    }
    const ctx = engine.getAudioContext();
    if (!ctx) return;

    running = true;
    chordIdx = 0;
    nextChordTime = ctx.currentTime;
    pump();
    pollTimer = setInterval(pump, SCHEDULER_POLL_MS);
  };

  return { start, stop };
}
