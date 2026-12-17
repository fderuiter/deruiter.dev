import { createRng } from "@/lib/arcade/rng";
import {
  getAudioGainNode,
  notifyAudioPlaybackStarted,
  type SoundEngine,
} from "@/lib/audio";
import { clamp } from "@/lib/game-utils";
import type { TimelineStep } from "@/lib/trial-and-error";

/** Every named sound the cabinet can make. */
export const TE_CUES = [
  "chipTick",
  "multThunk",
  "xMultFlare",
  "zeroSlam",
  "cardSelect",
  "cardDeselect",
  "cardDeal",
  "cardFlip",
  "discardWhoosh",
  "blindCleared",
  "blindFailed",
  "csrLocked",
  "fireIgnite",
  "shopBell",
  "packTear",
  "reroll",
  "buy",
  "sell",
  "bossStinger",
] as const;
/** A named cabinet sound. */
export type TeCue = (typeof TE_CUES)[number];

interface CueOptions {
  /** For chipTick: the consecutive chip step in this hand; pitch rises with it. */
  step?: number;
}

const semitones = (base: number, n: number) => base * 2 ** (n / 12);

/**
 * Isolated cosmetic RNG stream for procedural foley pitch and stereo jitter.
 * Never touches gameplay RNG or Math.random so daily seeds and replay fixtures
 * remain bit-identical.
 */
const foleyRng = createRng("te-foley");

/** Applies bounded cosmetic pitch jitter (±cents) from the isolated foley RNG. */
const jitterFreq = (base: number, cents: number): number =>
  semitones(base, foleyRng.range(-cents / 100, cents / 100));

/** Applies bounded stereo pan jitter around `center`, clamped to [-1, 1]. */
const jitterPan = (center: number, spread: number): number =>
  clamp(center + foleyRng.range(-spread, spread), -1, 1);

interface ArpeggioOptions {
  duration?: number;
  volume?: number;
  panStart?: number;
  panEnd?: number;
  jitterCents?: number;
  filterType?: BiquadFilterType;
  filterFrequency?: number;
  filterEndFrequency?: number;
  attack?: number;
  decay?: number;
  sustain?: number;
  release?: number;
}

/** An arpeggio as delayed tones on the audio clock with stereo spread and pitch jitter. */
const arpeggio = (
  engine: SoundEngine,
  freqs: number[],
  gap: number,
  type: OscillatorType,
  options: ArpeggioOptions = {}
) => {
  const {
    duration = 0.14,
    volume = 0.28,
    panStart = -0.35,
    panEnd = 0.35,
    jitterCents = 8,
    filterType,
    filterFrequency,
    filterEndFrequency,
    attack = 0.004,
    decay = 0.04,
    sustain = 0.45,
    release = 0.04,
  } = options;
  const span = Math.max(1, freqs.length - 1);
  freqs.forEach((frequency, i) => {
    const pan = clamp(panStart + ((panEnd - panStart) * i) / span, -1, 1);
    engine.playTone({
      frequency: jitterFreq(frequency, jitterCents),
      duration,
      delay: i * gap,
      type,
      volume,
      pan,
      filterType,
      filterFrequency,
      filterEndFrequency,
      attack,
      decay,
      sustain,
      release,
    });
  });
};

/**
 * Synthesized recipes for each cue, built from the shared SoundEngine's
 * primitives. No sampled assets.
 */
export const CUE_RECIPES: Record<
  TeCue,
  (engine: SoundEngine, options: CueOptions) => void
> = {
  chipTick: (engine, { step = 0 }) => {
    const clampedStep = Math.min(step, 12);
    const freq = jitterFreq(semitones(880, clampedStep), 12);
    const pan = jitterPan(-0.35 + clampedStep * 0.058, 0.08);
    engine.playTone({
      frequency: freq,
      duration: 0.05,
      type: "square",
      volume: 0.2,
      pan,
      filterType: "lowpass",
      filterFrequency: 3400,
      attack: 0.002,
      decay: 0.03,
      sustain: 0.1,
      release: 0.02,
    });
    engine.playSequence([
      {
        frequency: freq * 2,
        duration: 0.035,
        type: "triangle",
        volume: 0.08,
        pan: clamp(pan + 0.12, -1, 1),
        attack: 0.002,
        decay: 0.02,
        sustain: 0.05,
        release: 0.015,
      },
    ]);
    engine.playNoise({
      duration: 0.016,
      volume: 0.1,
      pan,
      filterType: "bandpass",
      filterFrequency: jitterFreq(3200, 40),
      filterQ: 1.8,
    });
  },
  multThunk: (engine) => {
    const pan = jitterPan(0, 0.12);
    engine.playTone({
      frequency: jitterFreq(120, 18),
      endFrequency: jitterFreq(55, 18),
      duration: 0.14,
      type: "triangle",
      volume: 0.5,
      pan,
    });
    engine.playNoise({
      duration: 0.06,
      volume: 0.25,
      pan,
      filterType: "lowpass",
      filterFrequency: jitterFreq(300, 30),
    });
  },
  xMultFlare: (engine) => {
    const base = jitterFreq(440, 12);
    engine.playTone({
      frequency: base,
      endFrequency: base * 4,
      duration: 0.28,
      type: "sawtooth",
      volume: 0.2,
      pan: -0.25,
      filterType: "lowpass",
      filterFrequency: 1100,
      filterEndFrequency: 5200,
      attack: 0.008,
      decay: 0.06,
      sustain: 0.65,
      release: 0.08,
    });
    engine.playTone({
      frequency: base * 1.5,
      endFrequency: base * 6,
      duration: 0.26,
      delay: 0.02,
      type: "triangle",
      volume: 0.16,
      pan: 0.25,
      attack: 0.01,
      decay: 0.05,
      sustain: 0.5,
      release: 0.08,
    });
    engine.playNoise({
      duration: 0.22,
      volume: 0.14,
      pan: 0,
      filterType: "bandpass",
      filterFrequency: 1800,
      filterEndFrequency: 5000,
      filterQ: 1.2,
    });
  },
  zeroSlam: (engine) => {
    // A minor second apart: deliberately dissonant and spread wide in stereo.
    engine.playTone({
      frequency: jitterFreq(98, 10),
      duration: 0.4,
      type: "sawtooth",
      volume: 0.35,
      pan: -0.35,
      filterType: "lowpass",
      filterFrequency: 900,
      filterEndFrequency: 240,
    });
    engine.playTone({
      frequency: jitterFreq(103.83, 10),
      duration: 0.4,
      type: "sawtooth",
      volume: 0.3,
      pan: 0.35,
      filterType: "lowpass",
      filterFrequency: 900,
      filterEndFrequency: 240,
    });
    engine.playNoise({
      duration: 0.14,
      volume: 0.35,
      pan: 0,
      filterType: "lowpass",
      filterFrequency: jitterFreq(220, 25),
    });
  },
  cardSelect: (engine) => {
    const freq = jitterFreq(660, 20);
    const pan = jitterPan(0, 0.22);
    engine.playTone({
      frequency: freq,
      endFrequency: freq * 1.08,
      duration: 0.04,
      type: "triangle",
      volume: 0.18,
      pan,
      attack: 0.002,
      decay: 0.02,
      sustain: 0.2,
      release: 0.015,
    });
    engine.playTone({
      frequency: freq * 2,
      duration: 0.03,
      type: "sine",
      volume: 0.07,
      pan: clamp(pan + 0.1, -1, 1),
    });
    engine.playNoise({
      duration: 0.018,
      volume: 0.12,
      pan,
      filterType: "bandpass",
      filterFrequency: jitterFreq(2600, 50),
      filterQ: 1.4,
    });
  },
  cardDeselect: (engine) => {
    const freq = jitterFreq(494, 20);
    const pan = jitterPan(0, 0.22);
    engine.playTone({
      frequency: freq,
      endFrequency: freq * 0.88,
      duration: 0.04,
      type: "triangle",
      volume: 0.16,
      pan,
      attack: 0.002,
      decay: 0.02,
      sustain: 0.15,
      release: 0.015,
    });
    engine.playTone({
      frequency: freq * 0.5,
      duration: 0.035,
      type: "sine",
      volume: 0.08,
      pan: clamp(pan - 0.1, -1, 1),
    });
    engine.playNoise({
      duration: 0.018,
      volume: 0.1,
      pan,
      filterType: "bandpass",
      filterFrequency: jitterFreq(1700, 50),
      filterQ: 1.2,
    });
  },
  cardDeal: (engine) => {
    const pan = jitterPan(0, 0.35);
    engine.playNoise({
      duration: 0.05,
      volume: 0.18,
      pan,
      filterType: "bandpass",
      filterFrequency: jitterFreq(2200, 60),
      filterEndFrequency: 1400,
    });
    engine.playTone({
      frequency: jitterFreq(180, 25),
      endFrequency: 95,
      duration: 0.03,
      type: "triangle",
      volume: 0.1,
      pan,
    });
  },
  cardFlip: (engine) => {
    const pan = jitterPan(0, 0.28);
    engine.playNoise({
      duration: 0.03,
      volume: 0.15,
      pan,
      filterType: "highpass",
      filterFrequency: jitterFreq(3000, 50),
    });
    engine.playTone({
      frequency: jitterFreq(990, 20),
      duration: 0.03,
      type: "sine",
      volume: 0.12,
      pan,
    });
  },
  discardWhoosh: (engine) => {
    const pan = jitterPan(-0.15, 0.15);
    engine.playNoise({
      duration: 0.22,
      volume: 0.25,
      pan,
      filterType: "bandpass",
      filterFrequency: jitterFreq(1400, 40),
      filterEndFrequency: 380,
      filterQ: 0.7,
    });
    engine.playTone({
      frequency: jitterFreq(260, 20),
      endFrequency: 110,
      duration: 0.16,
      type: "sine",
      volume: 0.09,
      pan: clamp(pan + 0.15, -1, 1),
    });
  },
  blindCleared: (engine) => {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    arpeggio(engine, notes, 0.09, "square", {
      duration: 0.14,
      volume: 0.24,
      panStart: -0.45,
      panEnd: 0.45,
      filterType: "lowpass",
      filterFrequency: 2800,
    });
    arpeggio(
      engine,
      notes.map((f) => f * 0.5),
      0.09,
      "triangle",
      {
        duration: 0.18,
        volume: 0.16,
        panStart: 0.3,
        panEnd: -0.3,
      }
    );
    engine.playNoise({
      duration: 0.12,
      delay: 0.27,
      volume: 0.12,
      pan: 0.2,
      filterType: "highpass",
      filterFrequency: 3600,
      attack: 0.005,
      decay: 0.05,
      sustain: 0.1,
      release: 0.06,
    });
  },
  // The victory cue: the cleared arpeggio an octave up, landing on a chord.
  csrLocked: (engine) => {
    arpeggio(
      engine,
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98],
      0.08,
      "square",
      {
        duration: 0.14,
        volume: 0.24,
        panStart: -0.55,
        panEnd: 0.55,
        filterType: "lowpass",
        filterFrequency: 3400,
      }
    );
    const chordPans = [-0.4, 0, 0.4];
    [1046.5, 1318.51, 1567.98].forEach((frequency, i) => {
      engine.playTone({
        frequency: jitterFreq(frequency, 6),
        duration: 0.6,
        delay: 0.5,
        type: "triangle",
        volume: 0.2,
        pan: chordPans[i],
        attack: 0.015,
        decay: 0.12,
        sustain: 0.6,
        release: 0.2,
      });
    });
    engine.playTone({
      frequency: jitterFreq(523.25, 6),
      duration: 0.65,
      delay: 0.5,
      type: "sine",
      volume: 0.2,
      pan: 0,
      attack: 0.015,
      decay: 0.15,
      sustain: 0.55,
      release: 0.2,
    });
    engine.playNoise({
      duration: 0.18,
      delay: 0.48,
      volume: 0.14,
      pan: 0,
      filterType: "bandpass",
      filterFrequency: 3800,
      filterEndFrequency: 5400,
      filterQ: 1.5,
    });
  },
  blindFailed: (engine) => {
    const notes = [392, 329.63, 261.63, 220];
    arpeggio(engine, notes, 0.14, "triangle", {
      duration: 0.22,
      volume: 0.28,
      panStart: 0.35,
      panEnd: -0.35,
      filterType: "lowpass",
      filterFrequency: 1400,
      filterEndFrequency: 420,
    });
    engine.playTone({
      frequency: jitterFreq(110, 12),
      endFrequency: 98,
      duration: 0.45,
      delay: 0.28,
      type: "sine",
      volume: 0.2,
      pan: 0,
      attack: 0.02,
      decay: 0.15,
      sustain: 0.4,
      release: 0.15,
    });
    engine.playNoise({
      duration: 0.16,
      delay: 0.42,
      volume: 0.18,
      pan: -0.1,
      filterType: "lowpass",
      filterFrequency: 380,
    });
  },
  fireIgnite: (engine) => {
    engine.playNoise({
      duration: 0.3,
      volume: 0.25,
      pan: jitterPan(0, 0.15),
      filterType: "lowpass",
      filterFrequency: 1100,
      filterEndFrequency: 3400,
    });
    engine.playTone({
      frequency: jitterFreq(220, 14),
      endFrequency: jitterFreq(880, 14),
      duration: 0.3,
      type: "triangle",
      volume: 0.2,
      pan: -0.2,
    });
    engine.playTone({
      frequency: jitterFreq(330, 14),
      endFrequency: jitterFreq(1320, 14),
      duration: 0.26,
      delay: 0.03,
      type: "sine",
      volume: 0.12,
      pan: 0.2,
    });
  },
  shopBell: (engine) => {
    const root = jitterFreq(1318.5, 10);
    const partials: Array<[number, number, number, number]> = [
      [root, 0.45, 0.24, -0.18],
      [root * 1.498, 0.4, 0.16, 0.22],
      [root * 2.378, 0.26, 0.09, -0.28],
      [root * 3.175, 0.18, 0.06, 0.28],
    ];
    for (const [frequency, duration, volume, pan] of partials) {
      engine.playTone({
        frequency,
        duration,
        type: "sine",
        volume,
        pan,
        attack: 0.002,
        decay: duration * 0.55,
        sustain: 0.08,
        release: duration * 0.35,
      });
    }
    engine.playNoise({
      duration: 0.016,
      volume: 0.14,
      pan: 0,
      filterType: "bandpass",
      filterFrequency: jitterFreq(4200, 40),
      filterQ: 2.2,
    });
  },
  packTear: (engine) => {
    engine.playNoise({
      duration: 0.16,
      volume: 0.26,
      pan: -0.25,
      filterType: "highpass",
      filterFrequency: jitterFreq(2200, 40),
      filterEndFrequency: 5200,
    });
    engine.playNoise({
      duration: 0.11,
      delay: 0.04,
      volume: 0.18,
      pan: 0.3,
      filterType: "bandpass",
      filterFrequency: jitterFreq(3400, 50),
      filterEndFrequency: 1800,
      filterQ: 1.4,
    });
    engine.playTone({
      frequency: jitterFreq(320, 20),
      endFrequency: 140,
      duration: 0.045,
      type: "triangle",
      volume: 0.14,
      pan: 0,
    });
  },
  reroll: (engine) => {
    arpeggio(engine, [659.25, 783.99, 659.25, 880], 0.05, "square", {
      duration: 0.05,
      volume: 0.22,
      panStart: -0.4,
      panEnd: 0.4,
      jitterCents: 14,
      filterType: "lowpass",
      filterFrequency: 2800,
    });
    engine.playNoise({
      duration: 0.09,
      volume: 0.14,
      pan: -0.2,
      filterType: "bandpass",
      filterFrequency: jitterFreq(2100, 50),
      filterEndFrequency: 3200,
      filterQ: 1.2,
    });
    engine.playNoise({
      duration: 0.07,
      delay: 0.1,
      volume: 0.12,
      pan: 0.25,
      filterType: "bandpass",
      filterFrequency: jitterFreq(2600, 50),
      filterQ: 1.4,
    });
  },
  buy: (engine) => {
    arpeggio(engine, [783.99, 1174.66], 0.07, "square", {
      duration: 0.08,
      volume: 0.24,
      panStart: -0.25,
      panEnd: 0.25,
      jitterCents: 10,
      filterType: "lowpass",
      filterFrequency: 3200,
    });
    arpeggio(engine, [1567.98, 2349.32], 0.07, "sine", {
      duration: 0.1,
      volume: 0.1,
      panStart: 0.25,
      panEnd: -0.25,
      jitterCents: 10,
    });
    engine.playNoise({
      duration: 0.02,
      volume: 0.12,
      pan: 0.1,
      filterType: "highpass",
      filterFrequency: jitterFreq(3200, 40),
    });
  },
  sell: (engine) => {
    arpeggio(engine, [1174.66, 783.99], 0.07, "square", {
      duration: 0.08,
      volume: 0.22,
      panStart: 0.25,
      panEnd: -0.25,
      jitterCents: 10,
      filterType: "lowpass",
      filterFrequency: 2800,
    });
    arpeggio(engine, [587.33, 392], 0.07, "triangle", {
      duration: 0.1,
      volume: 0.12,
      panStart: -0.2,
      panEnd: 0.2,
      jitterCents: 10,
    });
    engine.playNoise({
      duration: 0.022,
      volume: 0.11,
      pan: -0.1,
      filterType: "bandpass",
      filterFrequency: jitterFreq(2600, 40),
      filterQ: 1.5,
    });
  },
  bossStinger: (engine) => {
    const notes = [55, 58.27, 82.41];
    arpeggio(engine, notes, 0.18, "sawtooth", {
      duration: 0.6,
      volume: 0.28,
      panStart: -0.4,
      panEnd: 0.4,
      jitterCents: 8,
      filterType: "lowpass",
      filterFrequency: 950,
      filterEndFrequency: 300,
      attack: 0.015,
      decay: 0.15,
      sustain: 0.65,
      release: 0.2,
    });
    arpeggio(
      engine,
      notes.map((f) => f * 2),
      0.18,
      "triangle",
      {
        duration: 0.52,
        volume: 0.14,
        panStart: 0.35,
        panEnd: -0.35,
        jitterCents: 12,
      }
    );
    engine.playNoise({
      duration: 0.35,
      volume: 0.22,
      pan: 0,
      filterType: "lowpass",
      filterFrequency: 260,
      filterEndFrequency: 110,
    });
  },
};

const isChipStep = (step: TimelineStep) =>
  step.kind === "HAND_BASE" ||
  step.kind === "CARD_SCORED" ||
  (step.kind === "RULE" && step.multDelta <= 0 && step.chipsDelta > 0) ||
  (step.kind === "RELIC" && step.xMult === 1 && step.mult <= 0);

/**
 * The cue step `index` of a score timeline makes, if any. Consecutive chip
 * steps climb in pitch; a penalty gets a falling blip.
 */
export function cueForStep(
  steps: TimelineStep[],
  index: number
): { cue: TeCue; step?: number } | null {
  const step = steps[index];
  if (!step) return null;
  if (isChipStep(step)) {
    return {
      cue: "chipTick",
      step: steps.slice(0, index).filter(isChipStep).length,
    };
  }
  switch (step.kind) {
    case "RULE":
      return step.multDelta > 0
        ? { cue: "multThunk" }
        : { cue: "cardDeselect" };
    case "RELIC":
      return step.xMult !== 1 ? { cue: "xMultFlare" } : { cue: "multThunk" };
    case "X_MULT":
      return step.factor === 1 ? null : { cue: "xMultFlare" };
    case "ZERO_RULE":
      return { cue: "zeroSlam" };
    case "BLIND_PROGRESS":
      return step.crossed ? { cue: "fireIgnite" } : null;
    default:
      return null;
  }
}

const MUSIC_PATTERN = [0, 7, 3, 10, 0, 7, 5, 12];
const LOOKAHEAD_S = 0.12;
const TICK_MS = 30;

/**
 * The ambient music loop: a sequenced synth pattern scheduled on the audio
 * clock by a small lookahead timer. It holds no React state, so a beat never
 * re-renders anything. Tempo and filter rise in boss Blinds, and it ducks
 * under score resolution.
 */
export class TeMusicLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextTime = 0;
  private beat = 0;
  private boss = false;
  private ducked = false;
  private musicVolume = 1;
  private output: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;

  constructor(private readonly engine: SoundEngine) {}

  get running(): boolean {
    return this.timer !== null;
  }

  start(boss = false): void {
    this.boss = boss;
    if (this.timer || !this.engine.isSoundAllowed() || this.musicVolume <= 0) {
      return;
    }
    const ctx = this.engine.getAudioContext();
    if (!ctx) return;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = boss ? 1800 : 900;
    this.output = ctx.createGain();
    this.output.gain.value =
      (this.ducked ? 0.02 : 0.06) * this.engine.getVolume() * this.musicVolume;
    this.filter.connect(this.output);
    this.output.connect(getAudioGainNode("music", ctx) ?? ctx.destination);
    notifyAudioPlaybackStarted();
    this.nextTime = ctx.currentTime + 0.05;
    this.beat = 0;
    this.timer = setInterval(() => this.schedule(ctx), TICK_MS);
  }

  /** Scales the loop output gain live (0 to 1) with click-free ramping. */
  setMusicVolume(v: number): void {
    const clamped = Number.isNaN(v) ? 1 : clamp(v, 0, 1);
    this.musicVolume = clamped;
    if (clamped <= 0) {
      this.stop();
      return;
    }
    const ctx = this.output?.context;
    if (!ctx || !this.output) return;
    const target =
      (this.ducked ? 0.02 : 0.06) * this.engine.getVolume() * this.musicVolume;
    this.output.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
  }

  /** Lowers the loop under score resolution; restores it afterwards. */
  duck(on: boolean): void {
    this.ducked = on;
    const ctx = this.output?.context;
    if (!ctx || !this.output) return;
    const target =
      (on ? 0.02 : 0.06) * this.engine.getVolume() * this.musicVolume;
    this.output.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      this.output?.disconnect();
      this.filter?.disconnect();
    } catch {
      // Already disconnected.
    }
    this.output = null;
    this.filter = null;
  }

  private schedule(ctx: AudioContext): void {
    if (
      !this.engine.isSoundAllowed() ||
      this.musicVolume <= 0 ||
      !this.filter
    ) {
      this.stop();
      return;
    }
    const beatLength = 60 / (this.boss ? 132 : 96) / 2;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD_S) {
      const osc = this.engine.trackSource(ctx.createOscillator());
      const env = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = semitones(
        110,
        MUSIC_PATTERN[this.beat % MUSIC_PATTERN.length]
      );
      env.gain.setValueAtTime(0.0001, this.nextTime);
      env.gain.exponentialRampToValueAtTime(1, this.nextTime + 0.02);
      env.gain.exponentialRampToValueAtTime(
        0.0001,
        this.nextTime + beatLength * 0.9
      );
      osc.connect(env);
      env.connect(this.filter);
      osc.start(this.nextTime);
      osc.stop(this.nextTime + beatLength);
      this.nextTime += beatLength;
      this.beat += 1;
    }
  }
}
