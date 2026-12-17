/**
 * Procedural Web Audio foley for Quasi-Perfect Puzzler.
 * Synthesizes cardstock snaps, tactic rewrites, Q.E.D. stamps, and RAM pressure
 * cues through SoundEngine.playSequence and SoundEngine.playNoise.
 */
import { getSoundEngine } from "@/lib/audio";

/** History step direction for undo, redo, and reset foley. */
export type QuasiHistoryFoleyKind = "undo" | "redo" | "reset";

/**
 * Plays a crisp cardstock snap when selecting or dragging a tactic card.
 */
export function playQuasiCardSnapFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playNoise({
    duration: 0.022,
    volume: 0.11,
    filterType: "bandpass",
    filterFrequency: 2100,
    filterQ: 1.8,
    channel: "sfx",
  });
  engine.playSequence(
    [
      {
        frequency: 540,
        endFrequency: 660,
        duration: 0.032,
        type: "triangle",
        volume: 0.11,
      },
    ],
    { channel: "sfx" }
  );
}

/**
 * Plays a soft resonant tick when locking onto a target subterm node.
 */
export function playQuasiTargetLockFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playSequence(
    [
      {
        frequency: 440,
        endFrequency: 523.25,
        duration: 0.035,
        type: "sine",
        volume: 0.1,
      },
    ],
    { channel: "sfx" }
  );
}

/**
 * Plays a two-step harmonic rewrite chime with a light chalk-brush noise layer.
 */
export function playQuasiTacticRewriteFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playNoise({
    duration: 0.035,
    volume: 0.07,
    filterType: "bandpass",
    filterFrequency: 1850,
    filterQ: 1.5,
    channel: "sfx",
  });
  engine.playSequence(
    [
      {
        frequency: 659.25,
        duration: 0.07,
        type: "triangle",
        volume: 0.16,
        delay: 0,
      },
      {
        frequency: 880,
        duration: 0.095,
        type: "sine",
        volume: 0.18,
        delay: 0.065,
      },
    ],
    { channel: "sfx" }
  );
}

/**
 * Plays a descending minor sigh and muted thud when admitting a goal via sorry.
 */
export function playQuasiSorryAdmitFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playNoise({
    duration: 0.045,
    volume: 0.09,
    filterType: "lowpass",
    filterFrequency: 480,
    channel: "sfx",
  });
  engine.playSequence(
    [
      {
        frequency: 329.63,
        duration: 0.12,
        type: "triangle",
        volume: 0.15,
        delay: 0,
      },
      {
        frequency: 220,
        duration: 0.24,
        type: "sine",
        volume: 0.16,
        delay: 0.11,
      },
    ],
    { channel: "sfx" }
  );
}

/**
 * Plays a blunt refusal buzz when a tactic cannot apply, is banned, or hits a limit.
 */
export function playQuasiTacticErrorFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playNoise({
    duration: 0.05,
    volume: 0.1,
    filterType: "lowpass",
    filterFrequency: 650,
    channel: "sfx",
  });
  engine.playSequence(
    [
      {
        frequency: 155.56,
        duration: 0.08,
        type: "sawtooth",
        volume: 0.14,
        delay: 0,
      },
      {
        frequency: 130.81,
        duration: 0.13,
        type: "sawtooth",
        volume: 0.15,
        delay: 0.07,
      },
    ],
    { channel: "sfx" }
  );
}

/**
 * Plays a celebratory harmonic triad and crisp ink-stamp thump for Q.E.D. completion.
 */
export function playQuasiQedStampFoley(): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playNoise({
    duration: 0.055,
    volume: 0.16,
    filterType: "lowpass",
    filterFrequency: 780,
    filterQ: 1.2,
    channel: "sfx",
  });
  engine.playSequence(
    [
      {
        frequency: 523.25,
        duration: 0.09,
        type: "triangle",
        volume: 0.18,
        delay: 0,
      },
      {
        frequency: 659.25,
        duration: 0.09,
        type: "triangle",
        volume: 0.18,
        delay: 0.065,
      },
      {
        frequency: 783.99,
        duration: 0.11,
        type: "sine",
        volume: 0.2,
        delay: 0.13,
      },
      {
        frequency: 1046.5,
        duration: 0.22,
        type: "sine",
        volume: 0.22,
        delay: 0.195,
      },
    ],
    { channel: "sfx" }
  );
}

/**
 * Plays a RAM pressure alert when remaining memory drops below warning or critical thresholds.
 *
 * @param critical - True when RAM is exhausted (OOM) or critically depleted.
 */
export function playQuasiRamPressureFoley(critical = false): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playNoise({
    duration: critical ? 0.09 : 0.04,
    volume: critical ? 0.14 : 0.07,
    filterType: "bandpass",
    filterFrequency: critical ? 520 : 1200,
    filterQ: 2.0,
    channel: "sfx",
  });
  engine.playSequence(
    critical
      ? [
          {
            frequency: 196,
            duration: 0.12,
            type: "sawtooth",
            volume: 0.18,
            delay: 0,
          },
          {
            frequency: 98,
            duration: 0.28,
            type: "sawtooth",
            volume: 0.2,
            delay: 0.12,
          },
        ]
      : [
          {
            frequency: 587.33,
            duration: 0.055,
            type: "square",
            volume: 0.11,
            delay: 0,
          },
          {
            frequency: 440,
            duration: 0.075,
            type: "square",
            volume: 0.11,
            delay: 0.07,
          },
        ],
    { channel: "sfx" }
  );
}

/**
 * Plays a directional cue for undo, redo, or level reset actions.
 *
 * @param kind - Which history action was triggered.
 */
export function playQuasiHistoryStepFoley(kind: QuasiHistoryFoleyKind): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  if (kind === "undo") {
    engine.playSequence(
      [
        {
          frequency: 440,
          duration: 0.035,
          type: "triangle",
          volume: 0.11,
          delay: 0,
        },
        {
          frequency: 349.23,
          duration: 0.045,
          type: "triangle",
          volume: 0.11,
          delay: 0.035,
        },
      ],
      { channel: "sfx" }
    );
  } else if (kind === "redo") {
    engine.playSequence(
      [
        {
          frequency: 392,
          duration: 0.035,
          type: "triangle",
          volume: 0.11,
          delay: 0,
        },
        {
          frequency: 523.25,
          duration: 0.045,
          type: "triangle",
          volume: 0.11,
          delay: 0.035,
        },
      ],
      { channel: "sfx" }
    );
  } else {
    engine.playSequence(
      [
        {
          frequency: 329.63,
          duration: 0.05,
          type: "triangle",
          volume: 0.12,
          delay: 0,
        },
        {
          frequency: 261.63,
          duration: 0.08,
          type: "sine",
          volume: 0.12,
          delay: 0.05,
        },
      ],
      { channel: "sfx" }
    );
  }
}
