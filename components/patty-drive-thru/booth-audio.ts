import {
  buildFoleySequenceNotes,
  playFoleyNoiseBurst,
  playFoleySequence,
  type FoleyNoiseEngine,
  type FoleySequenceEngine,
  type RngSeed,
} from "@/lib/arcade";
import type { SequenceNote } from "@/lib/audio";
import type { ShiftEvent } from "@/lib/patty-drive-thru";

/** The headset is in the left ear (ADR 0059, decision 8). */
export const HEADSET_PAN = -0.85;
/** The kitchen, the dispenser and the manager are on the right. */
export const KITCHEN_PAN = 0.75;
/** The register sits just right of centre. */
export const REGISTER_PAN = 0.1;

/** Optional deterministic seed override for {@link cueFor} and {@link playShiftEvents}. */
interface BoothAudioOptions {
  /** Optional deterministic seed for subtle pitch variation. */
  readonly seed?: RngSeed;
}

function buildCue(
  notes: readonly SequenceNote[],
  pan: number,
  seed?: RngSeed
): SequenceNote[] {
  return buildFoleySequenceNotes(notes, {
    seed,
    pan,
    pitchJitter: 0.02,
  });
}

/** The cue for one shift event, or null for events that stay silent. */
export function cueFor(
  event: ShiftEvent,
  options: BoothAudioOptions = {}
): SequenceNote[] | null {
  const { seed } = options;
  switch (event.type) {
    case "order-arrived":
      return buildCue(
        [
          {
            frequency: 988,
            duration: 0.09,
            type: "sine",
            volume: 0.25,
            attack: 0.004,
            decay: 0.025,
            sustain: 0.45,
            release: 0.035,
          },
          {
            frequency: 740,
            duration: 0.14,
            delay: 0.1,
            type: "sine",
            volume: 0.25,
            attack: 0.004,
            decay: 0.035,
            sustain: 0.45,
            release: 0.05,
          },
        ],
        HEADSET_PAN,
        seed
      );
    case "order-expired":
      return buildCue(
        [
          {
            frequency: 260,
            endFrequency: 90,
            duration: 0.56,
            type: "triangle",
            volume: 0.32,
            attack: 0.008,
            decay: 0.12,
            sustain: 0.35,
            release: 0.12,
            filterType: "lowpass",
            filterFrequency: 900,
          },
        ],
        HEADSET_PAN,
        seed
      );
    case "manager-yell":
      return buildCue(
        [
          {
            frequency: 120,
            endFrequency: 108,
            duration: 0.22,
            type: "sawtooth",
            volume: 0.28,
            attack: 0.006,
            decay: 0.05,
            sustain: 0.45,
            release: 0.06,
            filterType: "lowpass",
            filterFrequency: 560,
          },
          {
            frequency: 96,
            endFrequency: 84,
            duration: 0.28,
            delay: 0.2,
            type: "sawtooth",
            volume: 0.28,
            attack: 0.006,
            decay: 0.06,
            sustain: 0.4,
            release: 0.08,
            filterType: "lowpass",
            filterFrequency: 480,
          },
        ],
        KITCHEN_PAN,
        seed
      );
    case "drink-dropped":
      return buildCue(
        [0, 0.12, 0.24].map((delay) => ({
          frequency: 1320,
          duration: 0.07,
          delay,
          type: "square" as const,
          volume: 0.18,
          attack: 0.003,
          decay: 0.02,
          sustain: 0.4,
          release: 0.025,
          filterType: "bandpass" as const,
          filterFrequency: 1900,
          filterQ: 1.5,
        })),
        KITCHEN_PAN,
        seed
      );
    case "dilemma-offered":
      // Two soft centred taps: someone wants an answer (#2087).
      return buildCue(
        [0, 0.16].map((delay) => ({
          frequency: 587,
          duration: 0.1,
          delay,
          type: "triangle" as const,
          volume: 0.24,
          attack: 0.004,
          decay: 0.03,
          sustain: 0.35,
          release: 0.04,
        })),
        0,
        seed
      );
    case "coworker-ready":
      return buildCue(
        [
          {
            frequency: 1568,
            duration: 0.18,
            type: "sine",
            volume: 0.24,
            attack: 0.004,
            decay: 0.05,
            sustain: 0.4,
            release: 0.08,
          },
        ],
        KITCHEN_PAN,
        seed
      );
    case "locked":
    case "wrong-entry":
      return buildCue(
        [
          {
            frequency: 196,
            endFrequency: 156,
            duration: 0.16,
            type: "square",
            volume: 0.22,
            attack: 0.004,
            decay: 0.045,
            sustain: 0.35,
            release: 0.05,
            filterType: "lowpass",
            filterFrequency: 820,
          },
        ],
        REGISTER_PAN,
        seed
      );
    case "item-rung":
    case "drink-reentered":
      return buildCue(
        [
          {
            frequency: 1046,
            duration: 0.05,
            type: "triangle",
            volume: 0.15,
            attack: 0.002,
            decay: 0.018,
            sustain: 0.3,
            release: 0.02,
          },
        ],
        REGISTER_PAN,
        seed
      );
    case "bumped":
      return buildCue(
        [
          {
            frequency: event.band === "red" ? 330 : 660,
            endFrequency: event.band === "red" ? 262 : 784,
            duration: 0.12,
            type: "triangle",
            volume: 0.24,
            attack: 0.004,
            decay: 0.035,
            sustain: 0.35,
            release: 0.045,
          },
        ],
        REGISTER_PAN,
        seed
      );
    case "shift-ended":
      return buildCue(
        [
          {
            frequency: 523,
            duration: 0.12,
            type: "triangle",
            volume: 0.2,
            attack: 0.005,
            decay: 0.035,
            sustain: 0.45,
            release: 0.05,
          },
          {
            frequency: 392,
            duration: 0.28,
            delay: 0.14,
            type: "triangle",
            volume: 0.2,
            attack: 0.005,
            decay: 0.06,
            sustain: 0.4,
            release: 0.1,
          },
        ],
        0,
        seed
      );
    default:
      return null;
  }
}

/**
 * Plays the cues for a batch of shift events through the shared foley
 * primitives and site sound engine, which owns muting, volume and the
 * accessibility bypass. Intentional shift cues play on both desktop and touch
 * devices.
 */
export function playShiftEvents(
  events: readonly ShiftEvent[],
  engine: FoleySequenceEngine & FoleyNoiseEngine,
  _hoverNone?: boolean,
  options: BoothAudioOptions = {}
): void {
  for (const event of events) {
    if (event.type === "wiped") {
      playFoleyNoiseBurst(
        {
          duration: 0.25,
          volume: 0.12,
          filterType: "bandpass",
          filterFrequency: 2400,
          filterEndFrequency: 1450,
          filterQ: 1.6,
          attack: 0.015,
          decay: 0.06,
          sustain: 0.4,
          release: 0.08,
        },
        { engine, pan: REGISTER_PAN, seed: options.seed }
      );
      continue;
    }
    const cue = cueFor(event, options);
    if (cue) {
      playFoleySequence(cue, { engine, pitchJitter: 0 });
    }
  }
}
