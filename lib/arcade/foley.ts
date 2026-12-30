/**
 * Shared procedural Web Audio foley kit for arcade titles.
 *
 * Synthesizes categorized tactile cues (office, retro-cyber, counter-service,
 * and tactile UI) and exposes reusable audio-clock synthesis primitives built
 * directly on {@link SoundEngine.playTone}, {@link SoundEngine.playNoise}, and
 * {@link SoundEngine.playSequence}. All cues use zero network assets, derive
 * cosmetic pitch and pan jitter from {@link createRng}, and route mute and
 * accessibility checks through {@link SoundEngine.isSoundAllowed}.
 */

import {
  getSoundEngine,
  type NoiseOptions,
  type SequenceHandle,
  type SequenceNote,
  type SequenceOptions,
  type SoundEngine,
  type ToneOptions,
} from "@/lib/audio";
import { createRng, type RngSeed, type SessionRng } from "./rng";
import { clamp } from "./utils";

/** Minimal engine interface required to synthesize tone layers. */
export interface FoleyToneEngine {
  /** Optional sound-allowed governance gate (present on {@link SoundEngine}). */
  readonly isSoundAllowed?: () => boolean;
  /** Schedules a synthesized oscillator tone on the Web Audio clock. */
  readonly playTone: SoundEngine["playTone"];
}

/** Minimal engine interface required to synthesize filtered noise bursts. */
export interface FoleyNoiseEngine {
  /** Optional sound-allowed governance gate (present on {@link SoundEngine}). */
  readonly isSoundAllowed?: () => boolean;
  /** Schedules a cached deterministic white-noise burst on the Web Audio clock. */
  readonly playNoise: SoundEngine["playNoise"];
}

/** Minimal engine interface required to schedule audio-clock note sequences. */
export interface FoleySequenceEngine {
  /** Optional sound-allowed governance gate (present on {@link SoundEngine}). */
  readonly isSoundAllowed?: () => boolean;
  /** Schedules an ordered note sequence on the Web Audio clock. */
  readonly playSequence: SoundEngine["playSequence"];
}

/** Structural engine interface supporting both tone and noise synthesis. */
export interface FoleySynthEngine extends FoleyToneEngine, FoleyNoiseEngine {}

/** Categories organizing the shared procedural foley preset catalog. */
export const ARCADE_FOLEY_CATEGORIES = [
  "office",
  "retro-cyber",
  "counter-service",
  "tactile-ui",
] as const;

/** A category name in {@link ARCADE_FOLEY_CATEGORIES}. */
export type ArcadeFoleyCategory = (typeof ARCADE_FOLEY_CATEGORIES)[number];

/**
 * Categorized procedural foley presets available to arcade titles.
 *
 * All seven original office preset names (`paperTick`, `paperStamp`,
 * `auditPing`, `crisisAlert`, `protocolDeviation`, `dayRollover`,
 * `closeoutFanfare`) remain backward compatible.
 */
export const ARCADE_FOLEY_PRESETS_BY_CATEGORY = {
  office: [
    "paperTick",
    "paperStamp",
    "auditPing",
    "crisisAlert",
    "protocolDeviation",
    "dayRollover",
    "closeoutFanfare",
    "officeFootstep",
    "officeDoor",
    "officePhoneRing",
    "officeEmailChime",
    "officeCoffee",
  ],
  "retro-cyber": [
    "cyberStep",
    "cyberPortScan",
    "cyberExploitBlast",
    "cyberCriticalHit",
    "cyberHackSuccess",
    "cyberAlertPulse",
    "cyberPickup",
    "cyberTerminalOpen",
    "cyberHexTick",
    "cyberAccessDenied",
  ],
  "counter-service": [
    "headsetOrder",
    "orderExpired",
    "managerYell",
    "drinkDropped",
    "dilemmaPrompt",
    "coworkerReady",
    "registerError",
    "registerKey",
    "orderBumpOk",
    "orderBumpLate",
    "counterWipe",
    "shiftComplete",
  ],
  "tactile-ui": [
    "tactilePlace",
    "tactileCategory",
    "tactileCooked",
    "tactileBurnt",
    "tactilePhoneCall",
    "tactileCalmReturn",
    "tactileCeremony",
    "tactileRefused",
  ],
} as const;

/** Flat list of all procedural foley presets available to arcade games. */
export const ARCADE_FOLEY_PRESETS = [
  ...ARCADE_FOLEY_PRESETS_BY_CATEGORY.office,
  ...ARCADE_FOLEY_PRESETS_BY_CATEGORY["retro-cyber"],
  ...ARCADE_FOLEY_PRESETS_BY_CATEGORY["counter-service"],
  ...ARCADE_FOLEY_PRESETS_BY_CATEGORY["tactile-ui"],
] as const;

/** A named procedural foley preset. */
export type ArcadeFoleyPreset = (typeof ARCADE_FOLEY_PRESETS)[number];

/** Optional playback overrides shared across foley presets and primitives. */
export interface ArcadeFoleyOptions {
  /**
   * Optional deterministic seed for pitch and stereo pan variation.
   * When omitted, an internal deterministic seeded stream is advanced.
   */
  readonly seed?: RngSeed;
  /** Optional volume multiplier in `[0, 1.5]`, defaulting to `1`. */
  readonly volume?: number;
  /**
   * Optional explicit stereo pan position in `[-1, 1]`.
   * When omitted, subtle deterministic stereo variation is applied.
   */
  readonly pan?: number;
  /** Optional custom {@link SoundEngine} instance (defaults to `getSoundEngine()`). */
  readonly engine?: SoundEngine;
}

/** ADSR envelope parameters shared by foley synthesis primitives. */
export interface FoleyEnvelope {
  /** Attack time in seconds. */
  readonly attack?: number;
  /** Decay time in seconds. */
  readonly decay?: number;
  /** Sustain gain level multiplier in `[0, 1]`. */
  readonly sustain?: number;
  /** Release time in seconds. */
  readonly release?: number;
}

/** Specification for a filtered noise burst played by {@link playFoleyNoiseBurst}. */
export interface FoleyNoiseBurstSpec extends FoleyEnvelope {
  /** Noise duration in seconds. */
  readonly duration: number;
  /** Optional Web Audio clock delay in seconds. */
  readonly delay?: number;
  /** Base noise volume multiplier before caller scaling. */
  readonly volume?: number;
  /** Biquad filter mode shaping the noise burst (defaults to `"bandpass"`). */
  readonly filterType?: BiquadFilterType;
  /** Starting filter cutoff or center frequency in Hz. */
  readonly filterFrequency?: number;
  /** Optional target filter frequency in Hz at burst end. */
  readonly filterEndFrequency?: number;
  /** Optional frequency ramp curve for `filterEndFrequency`. */
  readonly rampType?: "exponential" | "linear";
  /** Optional biquad filter quality factor Q. */
  readonly filterQ?: number;
  /** Fractional pitch/filter jitter spread in `[0, 0.25]`, defaulting to `0.03`. */
  readonly pitchJitter?: number;
}

/** Options for {@link playFoleyNoiseBurst}. */
export interface FoleyNoiseBurstOptions extends Omit<
  ArcadeFoleyOptions,
  "engine"
> {
  /** Optional engine supporting `playNoise` (defaults to `getSoundEngine()`). */
  readonly engine?: FoleyNoiseEngine;
}

/** Specification for an enveloped chime played by {@link playFoleyChime}. */
export interface FoleyChimeSpec extends FoleyEnvelope {
  /** Base fundamental frequency in Hz. */
  readonly frequency: number;
  /** Optional target frequency in Hz for a pitch glide. */
  readonly endFrequency?: number;
  /** Optional pitch ramp curve (`"exponential"` or `"linear"`). */
  readonly rampType?: "exponential" | "linear";
  /** Oscillator waveform type (defaults to `"sine"`). */
  readonly type?: OscillatorType;
  /** Tone duration in seconds. */
  readonly duration: number;
  /** Optional Web Audio clock delay in seconds. */
  readonly delay?: number;
  /** Base volume multiplier before caller scaling. */
  readonly volume?: number;
  /** Optional biquad filter type shaping the chime harmonics. */
  readonly filterType?: BiquadFilterType;
  /** Optional starting filter frequency in Hz. */
  readonly filterFrequency?: number;
  /** Optional ending filter frequency in Hz. */
  readonly filterEndFrequency?: number;
  /** Optional biquad filter resonance Q. */
  readonly filterQ?: number;
  /** Optional overtone ratio (e.g. `2` for an octave shimmer). */
  readonly overtoneRatio?: number;
  /** Optional overtone volume multiplier relative to the fundamental. */
  readonly overtoneVolume?: number;
  /** Optional overtone waveform type (defaults to `"triangle"`). */
  readonly overtoneType?: OscillatorType;
  /** Fractional pitch jitter spread in `[0, 0.25]`, defaulting to `0.03`. */
  readonly pitchJitter?: number;
}

/** Options for {@link playFoleyChime}. */
export interface FoleyChimeOptions extends Omit<ArcadeFoleyOptions, "engine"> {
  /** Optional engine supporting `playTone` (defaults to `getSoundEngine()`). */
  readonly engine?: FoleyToneEngine;
}

/** Specification for a layered impact played by {@link playFoleyImpact}. */
export interface FoleyImpactSpec {
  /** Primary pitched thump or impact body tone. */
  readonly body: FoleyChimeSpec;
  /** Optional secondary harmonic or transient click tone. */
  readonly accent?: FoleyChimeSpec;
  /** Optional filtered noise transient layered onto the impact. */
  readonly noise?: FoleyNoiseBurstSpec;
  /** Fractional pitch jitter spread in `[0, 0.25]`, defaulting to `0.03`. */
  readonly pitchJitter?: number;
}

/** Options for {@link playFoleyImpact}. */
export interface FoleyImpactOptions extends Omit<ArcadeFoleyOptions, "engine"> {
  /** Optional engine supporting `playTone` and `playNoise` (defaults to `getSoundEngine()`). */
  readonly engine?: FoleySynthEngine;
}

/** Options for {@link buildFoleySequenceNotes}. */
export interface FoleySequenceBuildOptions {
  /** Optional deterministic seed for pitch and stereo pan variation. */
  readonly seed?: RngSeed;
  /** Optional volume multiplier in `[0, 1.5]`, defaulting to `1`. */
  readonly volume?: number;
  /** Optional explicit stereo pan override in `[-1, 1]` applied to every note. */
  readonly pan?: number;
  /** Fractional pitch jitter spread in `[0, 0.25]`, defaulting to `0.025`. */
  readonly pitchJitter?: number;
  /** Default ADSR envelope applied to notes missing envelope parameters. */
  readonly defaultEnvelope?: FoleyEnvelope;
}

/** Options for {@link playFoleySequence}. */
export interface FoleySequenceOptions
  extends FoleySequenceBuildOptions, Omit<SequenceOptions, "volume"> {
  /** Optional engine supporting `playSequence` (defaults to `getSoundEngine()`). */
  readonly engine?: FoleySequenceEngine;
}

const defaultFoleyRng: SessionRng = createRng("arcade-foley-kit-v1");

const NOOP_SEQUENCE_HANDLE: SequenceHandle = {
  cancel: () => {},
};

const DEFAULT_TONE_ENVELOPE: Required<FoleyEnvelope> = {
  attack: 0.004,
  decay: 0.03,
  sustain: 0.35,
  release: 0.04,
};

const DEFAULT_NOISE_ENVELOPE: Required<FoleyEnvelope> = {
  attack: 0.002,
  decay: 0.02,
  sustain: 0.2,
  release: 0.025,
};

function resolveRng(seed?: RngSeed): SessionRng {
  return seed !== undefined ? createRng(seed) : defaultFoleyRng;
}

function isEngineSoundAllowed(engine: {
  readonly isSoundAllowed?: () => boolean;
}): boolean {
  return typeof engine.isSoundAllowed === "function"
    ? engine.isSoundAllowed()
    : true;
}

function resolveJitter(rng: SessionRng, spread: number = 0.03): number {
  const clamped = clamp(spread, 0, 0.25);
  if (clamped <= 0) return 1;
  return rng.range(1 - clamped, 1 + clamped);
}

function resolvePan(
  rng: SessionRng,
  explicitPan?: number
): { readonly primary: number; readonly secondary: number } {
  if (typeof explicitPan === "number" && Number.isFinite(explicitPan)) {
    const clamped = clamp(explicitPan, -1, 1);
    return { primary: clamped, secondary: clamped };
  }
  const drifted = rng.range(-0.14, 0.14);
  return { primary: drifted, secondary: -drifted };
}

function buildToneFromChime(
  spec: FoleyChimeSpec,
  jitter: number,
  scale: number,
  pan: number
): ToneOptions {
  return {
    frequency: spec.frequency * jitter,
    endFrequency:
      spec.endFrequency !== undefined ? spec.endFrequency * jitter : undefined,
    rampType: spec.rampType,
    type: spec.type ?? "sine",
    duration: spec.duration,
    delay: spec.delay,
    volume: (spec.volume ?? 0.08) * scale,
    attack: spec.attack ?? DEFAULT_TONE_ENVELOPE.attack,
    decay: spec.decay ?? DEFAULT_TONE_ENVELOPE.decay,
    sustain: spec.sustain ?? DEFAULT_TONE_ENVELOPE.sustain,
    release: spec.release ?? DEFAULT_TONE_ENVELOPE.release,
    filterType: spec.filterType,
    filterFrequency:
      spec.filterFrequency !== undefined
        ? spec.filterFrequency * jitter
        : undefined,
    filterEndFrequency:
      spec.filterEndFrequency !== undefined
        ? spec.filterEndFrequency * jitter
        : undefined,
    filterQ: spec.filterQ,
    pan,
  };
}

function buildNoiseFromSpec(
  spec: FoleyNoiseBurstSpec,
  jitter: number,
  scale: number,
  pan: number
): NoiseOptions {
  return {
    duration: spec.duration,
    delay: spec.delay,
    volume: (spec.volume ?? 0.06) * scale,
    filterType: spec.filterType ?? "bandpass",
    filterFrequency:
      spec.filterFrequency !== undefined
        ? spec.filterFrequency * jitter
        : undefined,
    filterEndFrequency:
      spec.filterEndFrequency !== undefined
        ? spec.filterEndFrequency * jitter
        : undefined,
    rampType: spec.rampType,
    filterQ: spec.filterQ,
    attack: spec.attack ?? DEFAULT_NOISE_ENVELOPE.attack,
    decay: spec.decay ?? DEFAULT_NOISE_ENVELOPE.decay,
    sustain: spec.sustain ?? DEFAULT_NOISE_ENVELOPE.sustain,
    release: spec.release ?? DEFAULT_NOISE_ENVELOPE.release,
    pan,
  };
}

/**
 * Synthesizes a filtered noise burst with an ADSR envelope and deterministic
 * filter-frequency variation through {@link SoundEngine.playNoise}.
 *
 * @param spec - Noise duration, filter parameters, and envelope shaping.
 * @param options - Optional seed, volume scale, explicit stereo pan, or engine.
 * @returns `true` if the noise burst was scheduled, `false` if suppressed or failed.
 */
export function playFoleyNoiseBurst(
  spec: FoleyNoiseBurstSpec,
  options: FoleyNoiseBurstOptions = {}
): boolean {
  const engine = options.engine ?? getSoundEngine();
  if (!isEngineSoundAllowed(engine)) return false;

  const scale = clamp(options.volume ?? 1, 0, 1.5);
  if (scale <= 0) return false;

  const rng = resolveRng(options.seed);
  const jitter = resolveJitter(rng, spec.pitchJitter);
  const { primary: pan } = resolvePan(rng, options.pan);

  try {
    engine.playNoise(buildNoiseFromSpec(spec, jitter, scale, pan));
    return true;
  } catch {
    return false;
  }
}

/**
 * Synthesizes an enveloped chime tone (with optional harmonic overtone)
 * through {@link SoundEngine.playTone}.
 *
 * @param spec - Chime pitch, waveform, envelope, and optional overtone settings.
 * @param options - Optional seed, volume scale, explicit stereo pan, or engine.
 * @returns `true` if the chime was scheduled, `false` if suppressed or failed.
 */
export function playFoleyChime(
  spec: FoleyChimeSpec,
  options: FoleyChimeOptions = {}
): boolean {
  const engine = options.engine ?? getSoundEngine();
  if (!isEngineSoundAllowed(engine)) return false;

  const scale = clamp(options.volume ?? 1, 0, 1.5);
  if (scale <= 0) return false;

  const rng = resolveRng(options.seed);
  const jitter = resolveJitter(rng, spec.pitchJitter);
  const { primary: pan, secondary: overtonePan } = resolvePan(rng, options.pan);

  try {
    engine.playTone(buildToneFromChime(spec, jitter, scale, pan));
    if (
      typeof spec.overtoneRatio === "number" &&
      spec.overtoneRatio > 0 &&
      (spec.overtoneVolume ?? 0.35) > 0
    ) {
      const overtoneScale = scale * (spec.overtoneVolume ?? 0.35);
      engine.playTone({
        frequency: spec.frequency * spec.overtoneRatio * jitter,
        endFrequency:
          spec.endFrequency !== undefined
            ? spec.endFrequency * spec.overtoneRatio * jitter
            : undefined,
        rampType: spec.rampType,
        type: spec.overtoneType ?? "triangle",
        duration: spec.duration * 0.85,
        delay: (spec.delay ?? 0) + 0.004,
        volume: (spec.volume ?? 0.08) * overtoneScale,
        attack: spec.attack ?? DEFAULT_TONE_ENVELOPE.attack,
        decay: spec.decay ?? DEFAULT_TONE_ENVELOPE.decay,
        sustain: spec.sustain ?? DEFAULT_TONE_ENVELOPE.sustain,
        release: spec.release ?? DEFAULT_TONE_ENVELOPE.release,
        pan: overtonePan,
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Synthesizes a layered impact combining a pitched body tone, an optional
 * filtered noise transient, and an optional secondary accent tone.
 *
 * @param spec - Body tone, optional noise transient, and optional accent tone.
 * @param options - Optional seed, volume scale, explicit stereo pan, or engine.
 * @returns `true` if the impact layers were scheduled, `false` if suppressed or failed.
 */
export function playFoleyImpact(
  spec: FoleyImpactSpec,
  options: FoleyImpactOptions = {}
): boolean {
  const engine = options.engine ?? getSoundEngine();
  if (!isEngineSoundAllowed(engine)) return false;

  const scale = clamp(options.volume ?? 1, 0, 1.5);
  if (scale <= 0) return false;

  const rng = resolveRng(options.seed);
  const jitter = resolveJitter(rng, spec.pitchJitter);
  const { primary: pan, secondary: accentPan } = resolvePan(rng, options.pan);

  try {
    engine.playTone(buildToneFromChime(spec.body, jitter, scale, pan));
    if (spec.noise) {
      engine.playNoise(buildNoiseFromSpec(spec.noise, jitter, scale, pan));
    }
    if (spec.accent) {
      engine.playTone(
        buildToneFromChime(spec.accent, jitter, scale, accentPan)
      );
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds an array of ADSR-enveloped, deterministically pitch-jittered
 * {@link SequenceNote} objects suitable for {@link playFoleySequence} or
 * {@link SoundEngine.playSequence}.
 *
 * @param notes - Base note definitions to shape.
 * @param options - Optional seed, volume scale, explicit stereo pan, and defaults.
 * @returns A new array of shaped {@link SequenceNote} entries.
 */
export function buildFoleySequenceNotes(
  notes: readonly SequenceNote[],
  options: FoleySequenceBuildOptions = {}
): SequenceNote[] {
  if (notes.length === 0) return [];

  const scale = clamp(options.volume ?? 1, 0, 1.5);
  const rng = resolveRng(options.seed);
  const jitter = resolveJitter(rng, options.pitchJitter ?? 0.025);
  const hasExplicitPan =
    typeof options.pan === "number" && Number.isFinite(options.pan);
  const explicitPan = hasExplicitPan ? clamp(options.pan as number, -1, 1) : 0;
  const fallbackPan = hasExplicitPan ? explicitPan : rng.range(-0.1, 0.1);
  const env = options.defaultEnvelope ?? DEFAULT_TONE_ENVELOPE;

  return notes.map((note) => {
    const resolvedPan = hasExplicitPan
      ? explicitPan
      : note.pan !== undefined
        ? clamp(note.pan, -1, 1)
        : fallbackPan;

    return {
      ...note,
      frequency: note.frequency * jitter,
      endFrequency:
        note.endFrequency !== undefined
          ? note.endFrequency * jitter
          : undefined,
      filterFrequency:
        note.filterFrequency !== undefined
          ? note.filterFrequency * jitter
          : undefined,
      filterEndFrequency:
        note.filterEndFrequency !== undefined
          ? note.filterEndFrequency * jitter
          : undefined,
      volume: note.volume !== undefined ? note.volume * scale : 0.25 * scale,
      attack: note.attack ?? env.attack ?? DEFAULT_TONE_ENVELOPE.attack,
      decay: note.decay ?? env.decay ?? DEFAULT_TONE_ENVELOPE.decay,
      sustain: note.sustain ?? env.sustain ?? DEFAULT_TONE_ENVELOPE.sustain,
      release: note.release ?? env.release ?? DEFAULT_TONE_ENVELOPE.release,
      pan: resolvedPan,
    };
  });
}

/**
 * Schedules an ADSR-enveloped, deterministically jittered note sequence on the
 * Web Audio clock through {@link SoundEngine.playSequence}. Every scheduled
 * oscillator is tracked by `SoundEngine` and cancelled immediately on
 * `SoundEngine.stopAll()` or via the returned {@link SequenceHandle}.
 *
 * @param notes - Ordered sequence notes with Web Audio clock delays.
 * @param options - Optional seed, volume scale, explicit pan, sequence defaults, or engine.
 * @returns A {@link SequenceHandle} whose `cancel()` halts pending and active notes.
 */
export function playFoleySequence(
  notes: readonly SequenceNote[],
  options: FoleySequenceOptions = {}
): SequenceHandle {
  const engine = options.engine ?? getSoundEngine();
  if (!isEngineSoundAllowed(engine) || notes.length === 0) {
    return NOOP_SEQUENCE_HANDLE;
  }

  const scale = clamp(options.volume ?? 1, 0, 1.5);
  if (scale <= 0) return NOOP_SEQUENCE_HANDLE;

  const shapedNotes = buildFoleySequenceNotes(notes, {
    seed: options.seed,
    volume: scale,
    pan: options.pan,
    pitchJitter: options.pitchJitter,
    defaultEnvelope: options.defaultEnvelope,
  });

  try {
    return (
      engine.playSequence(shapedNotes, {
        defaultType: options.defaultType,
        channel: options.channel,
      }) ?? NOOP_SEQUENCE_HANDLE
    );
  } catch {
    return NOOP_SEQUENCE_HANDLE;
  }
}

function scheduleToneSequence(
  engine: SoundEngine,
  notes: readonly SequenceNote[],
  jitter: number,
  scale: number,
  primaryPan: number,
  secondaryPan: number,
  alternatePan: boolean
): void {
  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i];
    const notePan =
      note.pan !== undefined
        ? clamp(note.pan, -1, 1)
        : alternatePan && i % 2 === 1
          ? secondaryPan
          : primaryPan;
    engine.playTone({
      frequency: note.frequency * jitter,
      endFrequency:
        note.endFrequency !== undefined
          ? note.endFrequency * jitter
          : undefined,
      rampType: note.rampType,
      type: note.type ?? "sine",
      duration: note.duration,
      delay: note.delay,
      volume: (note.volume ?? 0.08) * scale,
      attack: note.attack ?? DEFAULT_TONE_ENVELOPE.attack,
      decay: note.decay ?? DEFAULT_TONE_ENVELOPE.decay,
      sustain: note.sustain ?? DEFAULT_TONE_ENVELOPE.sustain,
      release: note.release ?? DEFAULT_TONE_ENVELOPE.release,
      filterType: note.filterType,
      filterFrequency:
        note.filterFrequency !== undefined
          ? note.filterFrequency * jitter
          : undefined,
      filterEndFrequency:
        note.filterEndFrequency !== undefined
          ? note.filterEndFrequency * jitter
          : undefined,
      filterQ: note.filterQ,
      pan: notePan,
    });
  }
}

/**
 * Synthesizes and plays a layered procedural foley preset through the shared
 * {@link SoundEngine}. Respects mute and accessibility bypasses and never
 * throws.
 *
 * @param preset - The foley preset to play.
 * @param options - Optional seed, volume scale, explicit stereo pan, or engine override.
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
  const jitter = resolveJitter(rng, 0.03);
  const { primary: pan, secondary: altPan } = resolvePan(rng, options.pan);
  const hasExplicitPan =
    typeof options.pan === "number" && Number.isFinite(options.pan);

  try {
    switch (preset) {
      // --- Office category ---
      case "paperTick": {
        engine.playNoise({
          duration: 0.032,
          volume: 0.045 * scale,
          filterType: "bandpass",
          filterFrequency: 1900 * jitter,
          filterQ: 2.2,
          attack: 0.002,
          decay: 0.015,
          sustain: 0.2,
          release: 0.015,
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
          attack: 0.002,
          decay: 0.02,
          sustain: 0.15,
          release: 0.02,
          pan,
        });
        engine.playTone({
          frequency: 280 * jitter,
          endFrequency: 190 * jitter,
          type: "square",
          duration: 0.03,
          delay: 0.012,
          volume: 0.045 * scale,
          attack: 0.002,
          decay: 0.015,
          sustain: 0.2,
          release: 0.015,
          pan,
        });
        return true;
      }

      case "auditPing": {
        engine.playNoise({
          duration: 0.04,
          volume: 0.05 * scale,
          filterType: "highpass",
          filterFrequency: 2200 * jitter,
          filterQ: 1.2,
          attack: 0.002,
          decay: 0.018,
          sustain: 0.15,
          release: 0.02,
          pan: altPan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 587.33,
              type: "sine",
              duration: 0.09,
              volume: 0.08,
              attack: 0.005,
              decay: 0.03,
              sustain: 0.4,
              release: 0.05,
            },
            {
              frequency: 880,
              type: "triangle",
              duration: 0.12,
              delay: 0.075,
              volume: 0.07,
              attack: 0.005,
              decay: 0.04,
              sustain: 0.35,
              release: 0.06,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "crisisAlert": {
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
          attack: 0.004,
          decay: 0.03,
          sustain: 0.4,
          release: 0.03,
          pan: altPan,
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
          pan: altPan,
        });
        engine.playNoise({
          duration: 0.05,
          delay: 0.14,
          volume: 0.045 * scale,
          filterType: "bandpass",
          filterFrequency: 2400 * jitter,
          filterQ: 3,
          attack: 0.002,
          decay: 0.02,
          sustain: 0.2,
          release: 0.02,
          pan,
        });
        return true;
      }

      case "protocolDeviation": {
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
          pan: altPan,
        });
        engine.playNoise({
          duration: 0.06,
          volume: 0.065 * scale,
          filterType: "lowpass",
          filterFrequency: 900 * jitter,
          filterQ: 1.5,
          attack: 0.003,
          decay: 0.025,
          sustain: 0.2,
          release: 0.03,
          pan,
        });
        return true;
      }

      case "dayRollover": {
        engine.playNoise({
          duration: 0.075,
          volume: 0.065 * scale,
          filterType: "bandpass",
          filterFrequency: 1600 * jitter,
          filterQ: 1.4,
          attack: 0.003,
          decay: 0.03,
          sustain: 0.2,
          release: 0.03,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 392,
              type: "triangle",
              duration: 0.11,
              delay: 0.03,
              volume: 0.08,
              attack: 0.006,
              decay: 0.04,
              sustain: 0.4,
              release: 0.06,
            },
            {
              frequency: 523.25,
              type: "sine",
              duration: 0.18,
              delay: 0.12,
              volume: 0.09,
              attack: 0.006,
              decay: 0.05,
              sustain: 0.45,
              release: 0.09,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "closeoutFanfare": {
        const notes: readonly SequenceNote[] = [
          {
            frequency: 392,
            delay: 0,
            duration: 0.12,
            type: "sine",
            volume: 0.085,
            attack: 0.008,
            decay: 0.04,
            sustain: 0.5,
            release: 0.1,
          },
          {
            frequency: 493.88,
            delay: 0.11,
            duration: 0.12,
            type: "sine",
            volume: 0.085,
            attack: 0.008,
            decay: 0.04,
            sustain: 0.5,
            release: 0.1,
          },
          {
            frequency: 587.33,
            delay: 0.22,
            duration: 0.14,
            type: "sine",
            volume: 0.085,
            attack: 0.008,
            decay: 0.04,
            sustain: 0.5,
            release: 0.1,
          },
          {
            frequency: 783.99,
            delay: 0.34,
            duration: 0.28,
            type: "triangle",
            volume: 0.11,
            attack: 0.008,
            decay: 0.04,
            sustain: 0.5,
            release: 0.1,
          },
        ];
        scheduleToneSequence(
          engine,
          notes,
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        const stampPan = hasExplicitPan ? pan : 0;
        engine.playTone({
          frequency: 146.83 * jitter,
          endFrequency: 73.42 * jitter,
          type: "triangle",
          duration: 0.11,
          delay: 0.34,
          volume: 0.12 * scale,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.25,
          release: 0.05,
          pan: stampPan,
        });
        engine.playNoise({
          duration: 0.05,
          delay: 0.34,
          volume: 0.075 * scale,
          filterType: "bandpass",
          filterFrequency: 1450 * jitter,
          filterQ: 1.5,
          attack: 0.002,
          decay: 0.02,
          sustain: 0.15,
          release: 0.02,
          pan: stampPan,
        });
        return true;
      }

      case "officeFootstep": {
        engine.playTone({
          frequency: 118 * jitter,
          endFrequency: 74 * jitter,
          type: "triangle",
          duration: 0.032,
          volume: 0.042 * scale,
          attack: 0.003,
          decay: 0.015,
          sustain: 0.15,
          release: 0.018,
          filterType: "lowpass",
          filterFrequency: 420 * jitter,
          pan,
        });
        engine.playNoise({
          duration: 0.028,
          volume: 0.032 * scale,
          filterType: "bandpass",
          filterFrequency: 780 * jitter,
          filterQ: 1.4,
          attack: 0.002,
          decay: 0.012,
          sustain: 0.15,
          release: 0.014,
          pan,
        });
        return true;
      }

      case "officeDoor": {
        engine.playNoise({
          duration: 0.03,
          volume: 0.048 * scale,
          filterType: "bandpass",
          filterFrequency: 2100 * jitter,
          filterQ: 2.0,
          attack: 0.002,
          decay: 0.012,
          sustain: 0.15,
          release: 0.015,
          pan,
        });
        engine.playTone({
          frequency: 205 * jitter,
          endFrequency: 132 * jitter,
          type: "triangle",
          duration: 0.11,
          delay: 0.012,
          volume: 0.068 * scale,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.25,
          release: 0.045,
          filterType: "lowpass",
          filterFrequency: 720 * jitter,
          pan,
        });
        return true;
      }

      case "officePhoneRing": {
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 880,
              type: "triangle",
              duration: 0.08,
              delay: 0,
              volume: 0.065,
              attack: 0.004,
              decay: 0.025,
              sustain: 0.45,
              release: 0.035,
              filterType: "bandpass",
              filterFrequency: 1500,
              filterQ: 1.6,
            },
            {
              frequency: 740,
              type: "triangle",
              duration: 0.09,
              delay: 0.115,
              volume: 0.065,
              attack: 0.004,
              decay: 0.025,
              sustain: 0.45,
              release: 0.04,
              filterType: "bandpass",
              filterFrequency: 1400,
              filterQ: 1.6,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        engine.playNoise({
          duration: 0.025,
          volume: 0.025 * scale,
          filterType: "highpass",
          filterFrequency: 2800 * jitter,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.1,
          release: 0.012,
          pan,
        });
        return true;
      }

      case "officeEmailChime": {
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 659.25,
              type: "sine",
              duration: 0.095,
              delay: 0,
              volume: 0.075,
              attack: 0.004,
              decay: 0.03,
              sustain: 0.4,
              release: 0.055,
            },
            {
              frequency: 987.77,
              type: "triangle",
              duration: 0.11,
              delay: 0.055,
              volume: 0.055,
              attack: 0.004,
              decay: 0.035,
              sustain: 0.3,
              release: 0.06,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "officeCoffee": {
        engine.playNoise({
          duration: 0.15,
          volume: 0.045 * scale,
          filterType: "bandpass",
          filterFrequency: 1200 * jitter,
          filterEndFrequency: 2100 * jitter,
          filterQ: 1.8,
          attack: 0.015,
          decay: 0.04,
          sustain: 0.35,
          release: 0.06,
          pan,
        });
        engine.playTone({
          frequency: 330 * jitter,
          endFrequency: 245 * jitter,
          type: "sine",
          duration: 0.16,
          delay: 0.015,
          volume: 0.065 * scale,
          attack: 0.008,
          decay: 0.05,
          sustain: 0.35,
          release: 0.06,
          pan,
        });
        return true;
      }

      // --- Retro-cyber category ---
      case "cyberStep": {
        engine.playTone({
          frequency: 220 * jitter,
          endFrequency: 170 * jitter,
          type: "triangle",
          duration: 0.04,
          volume: 0.05 * scale,
          attack: 0.002,
          decay: 0.015,
          sustain: 0.2,
          release: 0.018,
          pan,
        });
        engine.playNoise({
          duration: 0.022,
          volume: 0.026 * scale,
          filterType: "bandpass",
          filterFrequency: 1850 * jitter,
          filterQ: 2.0,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.1,
          release: 0.01,
          pan,
        });
        return true;
      }

      case "cyberPortScan": {
        engine.playTone({
          frequency: 400 * jitter,
          endFrequency: 1200 * jitter,
          type: "sawtooth",
          duration: 0.15,
          volume: 0.065 * scale,
          attack: 0.005,
          decay: 0.04,
          sustain: 0.45,
          release: 0.045,
          filterType: "bandpass",
          filterFrequency: 900 * jitter,
          filterEndFrequency: 2600 * jitter,
          filterQ: 2.2,
          pan,
        });
        engine.playNoise({
          duration: 0.12,
          volume: 0.03 * scale,
          filterType: "highpass",
          filterFrequency: 2400 * jitter,
          filterEndFrequency: 4200 * jitter,
          attack: 0.005,
          decay: 0.04,
          sustain: 0.25,
          release: 0.04,
          pan,
        });
        return true;
      }

      case "cyberExploitBlast": {
        engine.playTone({
          frequency: 280 * jitter,
          endFrequency: 60 * jitter,
          type: "sawtooth",
          duration: 0.24,
          volume: 0.11 * scale,
          attack: 0.003,
          decay: 0.07,
          sustain: 0.35,
          release: 0.08,
          filterType: "lowpass",
          filterFrequency: 1400 * jitter,
          filterEndFrequency: 280 * jitter,
          filterQ: 1.5,
          pan,
        });
        engine.playNoise({
          duration: 0.16,
          volume: 0.085 * scale,
          filterType: "lowpass",
          filterFrequency: 1100 * jitter,
          filterEndFrequency: 260 * jitter,
          attack: 0.002,
          decay: 0.06,
          sustain: 0.25,
          release: 0.06,
          pan,
        });
        return true;
      }

      case "cyberCriticalHit": {
        engine.playNoise({
          duration: 0.045,
          volume: 0.055 * scale,
          filterType: "bandpass",
          filterFrequency: 2300 * jitter,
          filterQ: 2.0,
          attack: 0.002,
          decay: 0.018,
          sustain: 0.15,
          release: 0.02,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 523.25,
              type: "square",
              duration: 0.06,
              delay: 0,
              volume: 0.08,
              attack: 0.003,
              decay: 0.02,
              sustain: 0.4,
              release: 0.025,
              filterType: "lowpass",
              filterFrequency: 2600,
            },
            {
              frequency: 659.25,
              type: "square",
              duration: 0.06,
              delay: 0.05,
              volume: 0.08,
              attack: 0.003,
              decay: 0.02,
              sustain: 0.4,
              release: 0.025,
              filterType: "lowpass",
              filterFrequency: 3000,
            },
            {
              frequency: 783.99,
              type: "square",
              duration: 0.12,
              delay: 0.1,
              volume: 0.09,
              attack: 0.003,
              decay: 0.035,
              sustain: 0.45,
              release: 0.05,
              filterType: "lowpass",
              filterFrequency: 3400,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "cyberHackSuccess": {
        engine.playNoise({
          duration: 0.03,
          volume: 0.03 * scale,
          filterType: "highpass",
          filterFrequency: 3000 * jitter,
          attack: 0.002,
          decay: 0.012,
          sustain: 0.1,
          release: 0.012,
          pan,
        });
        scheduleToneSequence(
          engine,
          [440, 554.37, 659.25, 880].map((frequency, idx) => ({
            frequency,
            type: idx === 3 ? "triangle" : "sine",
            duration: idx === 3 ? 0.14 : 0.09,
            delay: idx * 0.07,
            volume: idx === 3 ? 0.095 : 0.08,
            attack: 0.004,
            decay: 0.025,
            sustain: 0.45,
            release: 0.045,
          })),
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "cyberAlertPulse": {
        engine.playNoise({
          duration: 0.05,
          volume: 0.038 * scale,
          filterType: "bandpass",
          filterFrequency: 2200 * jitter,
          filterQ: 2.5,
          attack: 0.002,
          decay: 0.02,
          sustain: 0.2,
          release: 0.02,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 880,
              type: "square",
              duration: 0.1,
              delay: 0,
              volume: 0.065,
              attack: 0.003,
              decay: 0.03,
              sustain: 0.45,
              release: 0.03,
              filterType: "lowpass",
              filterFrequency: 2400,
            },
            {
              frequency: 440,
              type: "square",
              duration: 0.1,
              delay: 0.11,
              volume: 0.065,
              attack: 0.003,
              decay: 0.03,
              sustain: 0.45,
              release: 0.035,
              filterType: "lowpass",
              filterFrequency: 1800,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      case "cyberPickup": {
        engine.playNoise({
          duration: 0.028,
          volume: 0.026 * scale,
          filterType: "highpass",
          filterFrequency: 3200 * jitter,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.1,
          release: 0.012,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 587.33,
              type: "sine",
              duration: 0.055,
              delay: 0,
              volume: 0.075,
              attack: 0.003,
              decay: 0.02,
              sustain: 0.4,
              release: 0.03,
            },
            {
              frequency: 880,
              type: "triangle",
              duration: 0.09,
              delay: 0.04,
              volume: 0.08,
              attack: 0.003,
              decay: 0.025,
              sustain: 0.45,
              release: 0.045,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "cyberTerminalOpen": {
        engine.playNoise({
          duration: 0.035,
          volume: 0.035 * scale,
          filterType: "bandpass",
          filterFrequency: 2600 * jitter,
          filterQ: 2.0,
          attack: 0.002,
          decay: 0.014,
          sustain: 0.15,
          release: 0.015,
          pan,
        });
        engine.playTone({
          frequency: 460 * jitter,
          endFrequency: 660 * jitter,
          type: "sawtooth",
          duration: 0.085,
          volume: 0.075 * scale,
          attack: 0.004,
          decay: 0.025,
          sustain: 0.4,
          release: 0.035,
          filterType: "lowpass",
          filterFrequency: 1800 * jitter,
          pan,
        });
        return true;
      }

      case "cyberHexTick": {
        engine.playNoise({
          duration: 0.018,
          volume: 0.022 * scale,
          filterType: "highpass",
          filterFrequency: 3100 * jitter,
          attack: 0.001,
          decay: 0.008,
          sustain: 0.1,
          release: 0.008,
          pan,
        });
        engine.playTone({
          frequency: 800 * jitter,
          endFrequency: 740 * jitter,
          type: "sine",
          duration: 0.042,
          volume: 0.055 * scale,
          attack: 0.002,
          decay: 0.015,
          sustain: 0.25,
          release: 0.02,
          pan,
        });
        return true;
      }

      case "cyberAccessDenied": {
        engine.playNoise({
          duration: 0.055,
          volume: 0.048 * scale,
          filterType: "lowpass",
          filterFrequency: 760 * jitter,
          attack: 0.002,
          decay: 0.02,
          sustain: 0.2,
          release: 0.025,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 165,
              endFrequency: 118,
              type: "sawtooth",
              duration: 0.14,
              delay: 0,
              volume: 0.09,
              attack: 0.004,
              decay: 0.045,
              sustain: 0.35,
              release: 0.05,
              filterType: "lowpass",
              filterFrequency: 820,
            },
            {
              frequency: 138,
              endFrequency: 96,
              type: "square",
              duration: 0.12,
              delay: 0.055,
              volume: 0.06,
              attack: 0.004,
              decay: 0.04,
              sustain: 0.3,
              release: 0.05,
              filterType: "lowpass",
              filterFrequency: 640,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      // --- Counter-service category ---
      case "headsetOrder": {
        engine.playNoise({
          duration: 0.025,
          volume: 0.03 * scale,
          filterType: "bandpass",
          filterFrequency: 2400 * jitter,
          filterQ: 2.2,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.15,
          release: 0.01,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 988,
              type: "sine",
              duration: 0.09,
              delay: 0,
              volume: 0.18,
              attack: 0.004,
              decay: 0.025,
              sustain: 0.45,
              release: 0.035,
            },
            {
              frequency: 740,
              type: "sine",
              duration: 0.14,
              delay: 0.1,
              volume: 0.18,
              attack: 0.004,
              decay: 0.035,
              sustain: 0.45,
              release: 0.05,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      case "orderExpired": {
        engine.playTone({
          frequency: 260 * jitter,
          endFrequency: 90 * jitter,
          type: "triangle",
          duration: 0.52,
          volume: 0.22 * scale,
          attack: 0.008,
          decay: 0.12,
          sustain: 0.35,
          release: 0.12,
          filterType: "lowpass",
          filterFrequency: 900 * jitter,
          pan,
        });
        engine.playNoise({
          duration: 0.12,
          volume: 0.045 * scale,
          filterType: "lowpass",
          filterFrequency: 620 * jitter,
          attack: 0.01,
          decay: 0.04,
          sustain: 0.2,
          release: 0.05,
          pan,
        });
        return true;
      }

      case "managerYell": {
        engine.playNoise({
          duration: 0.09,
          volume: 0.06 * scale,
          filterType: "lowpass",
          filterFrequency: 680 * jitter,
          attack: 0.005,
          decay: 0.035,
          sustain: 0.25,
          release: 0.04,
          pan,
        });
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 120,
              endFrequency: 108,
              type: "sawtooth",
              duration: 0.2,
              delay: 0,
              volume: 0.2,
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
              type: "sawtooth",
              duration: 0.26,
              delay: 0.2,
              volume: 0.2,
              attack: 0.006,
              decay: 0.06,
              sustain: 0.4,
              release: 0.08,
              filterType: "lowpass",
              filterFrequency: 480,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      case "drinkDropped": {
        engine.playNoise({
          duration: 0.06,
          volume: 0.05 * scale,
          filterType: "bandpass",
          filterFrequency: 2800 * jitter,
          filterQ: 2.0,
          attack: 0.002,
          decay: 0.02,
          sustain: 0.2,
          release: 0.025,
          pan,
        });
        scheduleToneSequence(
          engine,
          [0, 0.12, 0.24].map((delay) => ({
            frequency: 1320,
            type: "square" as const,
            duration: 0.07,
            delay,
            volume: 0.14,
            attack: 0.003,
            decay: 0.02,
            sustain: 0.4,
            release: 0.025,
            filterType: "bandpass" as const,
            filterFrequency: 1900,
            filterQ: 1.5,
          })),
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      case "dilemmaPrompt": {
        scheduleToneSequence(
          engine,
          [0, 0.16].map((delay) => ({
            frequency: 587,
            type: "triangle" as const,
            duration: 0.1,
            delay,
            volume: 0.18,
            attack: 0.004,
            decay: 0.03,
            sustain: 0.35,
            release: 0.04,
          })),
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      case "coworkerReady": {
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 1568,
              type: "sine",
              duration: 0.18,
              delay: 0,
              volume: 0.18,
              attack: 0.004,
              decay: 0.05,
              sustain: 0.4,
              release: 0.08,
            },
            {
              frequency: 2349.32,
              type: "triangle",
              duration: 0.12,
              delay: 0.005,
              volume: 0.06,
              attack: 0.003,
              decay: 0.035,
              sustain: 0.25,
              release: 0.06,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      case "registerError": {
        engine.playTone({
          frequency: 196 * jitter,
          endFrequency: 156 * jitter,
          type: "square",
          duration: 0.16,
          volume: 0.16 * scale,
          attack: 0.004,
          decay: 0.045,
          sustain: 0.35,
          release: 0.05,
          filterType: "lowpass",
          filterFrequency: 820 * jitter,
          pan,
        });
        engine.playNoise({
          duration: 0.04,
          volume: 0.04 * scale,
          filterType: "lowpass",
          filterFrequency: 700 * jitter,
          attack: 0.002,
          decay: 0.015,
          sustain: 0.15,
          release: 0.02,
          pan,
        });
        return true;
      }

      case "registerKey": {
        engine.playNoise({
          duration: 0.018,
          volume: 0.035 * scale,
          filterType: "bandpass",
          filterFrequency: 2700 * jitter,
          filterQ: 2.0,
          attack: 0.001,
          decay: 0.008,
          sustain: 0.1,
          release: 0.008,
          pan,
        });
        engine.playTone({
          frequency: 1046 * jitter,
          type: "triangle",
          duration: 0.048,
          volume: 0.12 * scale,
          attack: 0.002,
          decay: 0.018,
          sustain: 0.3,
          release: 0.02,
          pan,
        });
        return true;
      }

      case "orderBumpOk": {
        engine.playNoise({
          duration: 0.03,
          volume: 0.04 * scale,
          filterType: "bandpass",
          filterFrequency: 2000 * jitter,
          filterQ: 1.8,
          attack: 0.002,
          decay: 0.012,
          sustain: 0.15,
          release: 0.014,
          pan,
        });
        engine.playTone({
          frequency: 660 * jitter,
          endFrequency: 784 * jitter,
          type: "triangle",
          duration: 0.11,
          volume: 0.18 * scale,
          attack: 0.004,
          decay: 0.035,
          sustain: 0.35,
          release: 0.045,
          pan,
        });
        return true;
      }

      case "orderBumpLate": {
        engine.playNoise({
          duration: 0.035,
          volume: 0.042 * scale,
          filterType: "lowpass",
          filterFrequency: 1100 * jitter,
          attack: 0.002,
          decay: 0.014,
          sustain: 0.15,
          release: 0.016,
          pan,
        });
        engine.playTone({
          frequency: 330 * jitter,
          endFrequency: 262 * jitter,
          type: "triangle",
          duration: 0.12,
          volume: 0.18 * scale,
          attack: 0.004,
          decay: 0.04,
          sustain: 0.3,
          release: 0.05,
          pan,
        });
        return true;
      }

      case "counterWipe": {
        engine.playNoise({
          duration: 0.24,
          volume: 0.12 * scale,
          filterType: "bandpass",
          filterFrequency: 2400 * jitter,
          filterEndFrequency: 1450 * jitter,
          filterQ: 1.6,
          attack: 0.015,
          decay: 0.06,
          sustain: 0.4,
          release: 0.08,
          pan,
        });
        engine.playTone({
          frequency: 240 * jitter,
          endFrequency: 180 * jitter,
          type: "sine",
          duration: 0.14,
          volume: 0.025 * scale,
          attack: 0.012,
          decay: 0.04,
          sustain: 0.2,
          release: 0.05,
          pan,
        });
        return true;
      }

      case "shiftComplete": {
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 523.25,
              type: "triangle",
              duration: 0.12,
              delay: 0,
              volume: 0.16,
              attack: 0.005,
              decay: 0.035,
              sustain: 0.45,
              release: 0.05,
            },
            {
              frequency: 392,
              type: "triangle",
              duration: 0.28,
              delay: 0.14,
              volume: 0.16,
              attack: 0.005,
              decay: 0.06,
              sustain: 0.4,
              release: 0.1,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        return true;
      }

      // --- Tactile UI category ---
      case "tactilePlace": {
        engine.playNoise({
          duration: 0.022,
          volume: 0.04 * scale,
          filterType: "bandpass",
          filterFrequency: 1750 * jitter,
          filterQ: 1.8,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.15,
          release: 0.01,
          pan,
        });
        engine.playTone({
          frequency: 660 * jitter,
          endFrequency: 580 * jitter,
          type: "sine",
          duration: 0.045,
          volume: 0.18 * scale,
          attack: 0.003,
          decay: 0.018,
          sustain: 0.25,
          release: 0.02,
          pan,
        });
        return true;
      }

      case "tactileCategory": {
        scheduleToneSequence(
          engine,
          [523.25, 659.25, 783.99].map((frequency, idx) => ({
            frequency,
            type: "triangle" as const,
            duration: 0.12,
            delay: idx * 0.07,
            volume: 0.22,
            attack: 0.004,
            decay: 0.035,
            sustain: 0.45,
            release: 0.055,
          })),
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "tactileCooked": {
        engine.playNoise({
          duration: 0.038,
          volume: 0.035 * scale,
          filterType: "highpass",
          filterFrequency: 3400 * jitter,
          attack: 0.003,
          decay: 0.015,
          sustain: 0.2,
          release: 0.018,
          pan,
        });
        engine.playTone({
          frequency: 990 * jitter,
          type: "sine",
          duration: 0.065,
          volume: 0.16 * scale,
          attack: 0.003,
          decay: 0.02,
          sustain: 0.35,
          release: 0.035,
          pan,
        });
        return true;
      }

      case "tactileBurnt": {
        engine.playTone({
          frequency: 112 * jitter,
          endFrequency: 54 * jitter,
          type: "triangle",
          duration: 0.16,
          volume: 0.34 * scale,
          attack: 0.004,
          decay: 0.055,
          sustain: 0.3,
          release: 0.06,
          filterType: "lowpass",
          filterFrequency: 420 * jitter,
          pan,
        });
        engine.playNoise({
          duration: 0.095,
          volume: 0.14 * scale,
          filterType: "lowpass",
          filterFrequency: 280 * jitter,
          attack: 0.003,
          decay: 0.035,
          sustain: 0.25,
          release: 0.04,
          pan,
        });
        return true;
      }

      case "tactilePhoneCall": {
        scheduleToneSequence(
          engine,
          [0, 0.2].map((delay) => ({
            frequency: 988,
            type: "triangle" as const,
            duration: 0.13,
            delay,
            volume: 0.13,
            attack: 0.004,
            decay: 0.035,
            sustain: 0.45,
            release: 0.045,
            filterType: "bandpass" as const,
            filterFrequency: 1650,
            filterQ: 1.5,
          })),
          jitter,
          scale,
          pan,
          altPan,
          false
        );
        engine.playNoise({
          duration: 0.022,
          volume: 0.025 * scale,
          filterType: "highpass",
          filterFrequency: 2800 * jitter,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.1,
          release: 0.01,
          pan,
        });
        return true;
      }

      case "tactileCalmReturn": {
        scheduleToneSequence(
          engine,
          [
            {
              frequency: 659.25,
              type: "sine",
              duration: 0.15,
              delay: 0,
              volume: 0.2,
              attack: 0.006,
              decay: 0.04,
              sustain: 0.45,
              release: 0.07,
            },
            {
              frequency: 523.25,
              type: "sine",
              duration: 0.18,
              delay: 0.12,
              volume: 0.2,
              attack: 0.006,
              decay: 0.05,
              sustain: 0.45,
              release: 0.08,
            },
          ],
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        return true;
      }

      case "tactileCeremony": {
        scheduleToneSequence(
          engine,
          [523.25, 659.25, 783.99, 1046.5].map((frequency, idx) => ({
            frequency,
            type: idx === 3 ? "sine" : "triangle",
            duration: idx === 3 ? 0.24 : 0.16,
            delay: idx * 0.1,
            volume: 0.24,
            attack: 0.006,
            decay: 0.045,
            sustain: 0.5,
            release: 0.09,
          })),
          jitter,
          scale,
          pan,
          altPan,
          !hasExplicitPan
        );
        engine.playNoise({
          duration: 0.045,
          delay: 0.3,
          volume: 0.032 * scale,
          filterType: "highpass",
          filterFrequency: 3200 * jitter,
          attack: 0.004,
          decay: 0.015,
          sustain: 0.2,
          release: 0.02,
          pan,
        });
        return true;
      }

      case "tactileRefused": {
        engine.playNoise({
          duration: 0.025,
          volume: 0.042 * scale,
          filterType: "lowpass",
          filterFrequency: 650 * jitter,
          attack: 0.002,
          decay: 0.01,
          sustain: 0.15,
          release: 0.012,
          pan,
        });
        engine.playTone({
          frequency: 185 * jitter,
          endFrequency: 135 * jitter,
          type: "square",
          duration: 0.05,
          volume: 0.13 * scale,
          attack: 0.003,
          decay: 0.018,
          sustain: 0.25,
          release: 0.022,
          filterType: "lowpass",
          filterFrequency: 720 * jitter,
          pan,
        });
        return true;
      }
    }
  } catch {
    // Audio is polish: synthesis failures never disrupt gameplay.
    return false;
  }
}
