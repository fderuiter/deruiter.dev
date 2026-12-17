/**
 * Headless Web Audio Synthesizer & Governance Engine
 *
 * Provides pure oscillator synthesis, sequence scheduling, procedural noise generation,
 * master volume scaling, mute governance, and accessibility bypass detection with zero React dependencies.
 */

import { getMatchMediaMatches } from "@/hooks/useMediaQuery";
import { clamp } from "@/lib/game-utils";
import {
  safeIsAvailable,
  safeRawStorage,
  type RawStorage,
} from "@/lib/safe-storage";
import { mulberry32Stream } from "@/lib/utils/prng";
import {
  closeSharedAudioContext,
  getAudioGainNode,
  getSharedAudioContext,
  notifyAudioPlaybackStarted,
} from "./unlock";

/** Fixed seed for deterministic procedural white-noise AudioBuffer generation. */
const NOISE_BUFFER_SEED = 0x534f554e;

/** Duration in seconds of each cached mono white-noise AudioBuffer. */
const NOISE_BUFFER_DURATION_SEC = 2;

export type WaveformType = OscillatorType;

/** Logical audio channel governed by in-memory multipliers on SoundEngine. */
export type SoundChannel = "sfx" | "music";

export interface SoundEngineOptions {
  /** Initial volume level (0.0 to 1.0). If omitted, loads from storage or defaults to 0.3 */
  initialVolume?: number;
  /** Initial mute state. If omitted, loads from storage or defaults to true */
  initialMuted?: boolean;
  /** Custom storage provider (defaults to localStorage through lib/safe-storage when available) */
  storage?: Storage | null;
  /** Custom AudioContext constructor or instance (useful for dependency injection in testing) */
  audioContext?: AudioContext | null;
}

export interface ToneOptions {
  /** Frequency in Hz (e.g. 440 for A4) */
  frequency: number;
  /** Target frequency in Hz at note end for pitch sweeps/ramps */
  endFrequency?: number;
  /** Ramp curve type for endFrequency (default: 'exponential') */
  rampType?: "exponential" | "linear";
  /** Duration in seconds (e.g. 0.1 for 100ms) */
  duration?: number;
  /** Delay in seconds before playing this note (relative to sound start) */
  delay?: number;
  /** Oscillator waveform type */
  type?: OscillatorType;
  /** Tone-specific volume gain multiplier (0.0 to 1.0, default: 0.5) */
  volume?: number;
  /** Stereo pan position (-1.0 to 1.0, where -1 is full left, 1 is full right) */
  pan?: number;
  /** Attack time in seconds (linear ramp up) */
  attack?: number;
  /** Decay time in seconds (linear ramp down to sustain level) */
  decay?: number;
  /** Sustain volume level multiplier (0.0 to 1.0) */
  sustain?: number;
  /** Release time in seconds (linear ramp to 0) */
  release?: number;
  /** Optional biquad filter type for shaping oscillator harmonics and formants */
  filterType?: BiquadFilterType;
  /** Initial biquad filter cutoff or center frequency in Hz */
  filterFrequency?: number;
  /** Target biquad filter frequency in Hz at note end for filter sweeps */
  filterEndFrequency?: number;
  /** Biquad filter resonance / quality factor Q */
  filterQ?: number;
  /** Audio channel multiplier to apply (default: "sfx") */
  channel?: SoundChannel;
}

export interface SequenceNote {
  /** Frequency in Hz */
  frequency: number;
  /** Target frequency in Hz at note end for pitch sweeps */
  endFrequency?: number;
  /** Ramp curve type for endFrequency and filterEndFrequency */
  rampType?: "exponential" | "linear";
  /** Note duration in seconds */
  duration: number;
  /** Delay in seconds before playing this note (relative to sequence start) */
  delay?: number;
  /** Specific oscillator waveform type for this note */
  type?: OscillatorType;
  /** Note volume multiplier (0.0 to 1.0) */
  volume?: number;
  /** Stereo pan position (-1.0 to 1.0) */
  pan?: number;
  /** Attack time in seconds (linear ramp up) */
  attack?: number;
  /** Decay time in seconds (linear ramp down to sustain level) */
  decay?: number;
  /** Sustain volume level multiplier (0.0 to 1.0) */
  sustain?: number;
  /** Release time in seconds (linear ramp to 0) */
  release?: number;
  /** Optional biquad filter type for this note */
  filterType?: BiquadFilterType;
  /** Initial biquad filter cutoff or center frequency in Hz */
  filterFrequency?: number;
  /** Target biquad filter frequency in Hz at note end for filter sweeps */
  filterEndFrequency?: number;
  /** Biquad filter resonance / quality factor Q */
  filterQ?: number;
  /** Audio channel multiplier to apply (default: "sfx") */
  channel?: SoundChannel;
}

export interface SequenceOptions {
  /** Default oscillator waveform type if not specified on individual notes */
  defaultType?: OscillatorType;
  /** Master volume multiplier for the sequence */
  volume?: number;
  /** Default audio channel multiplier for notes in this sequence (default: "sfx") */
  channel?: SoundChannel;
}

export interface SequenceHandle {
  /** Cancel any pending or active scheduled notes in this sequence immediately */
  cancel: () => void;
}

export interface NoiseOptions {
  /** Duration in seconds */
  duration: number;
  /** Delay in seconds before playing noise (relative to sound start) */
  delay?: number;
  /** Volume gain multiplier (0.0 to 1.0, default: 0.3) */
  volume?: number;
  /** Optional filter type */
  filterType?: BiquadFilterType;
  /** Initial filter cutoff / center frequency in Hz */
  filterFrequency?: number;
  /** Target filter frequency in Hz at noise end for filter sweeps */
  filterEndFrequency?: number;
  /** Ramp curve type for filterEndFrequency (default: 'exponential') */
  rampType?: "exponential" | "linear";
  /** Filter resonance / quality factor Q */
  filterQ?: number;
  /** Attack time in seconds (linear ramp up) */
  attack?: number;
  /** Decay time in seconds (linear ramp down to sustain level) */
  decay?: number;
  /** Sustain volume level multiplier (0.0 to 1.0) */
  sustain?: number;
  /** Release time in seconds (linear ramp to 0) */
  release?: number;
  /** Stereo pan position (-1.0 to 1.0) */
  pan?: number;
  /** Audio channel multiplier to apply (default: "sfx") */
  channel?: SoundChannel;
}

export class SoundEngine {
  private volume: number;
  private muted: boolean;
  private channelVolumes: Record<SoundChannel, number> = {
    sfx: 1,
    music: 1,
  };
  private storage: RawStorage | null;
  private reducedMotionOptIn = false;
  private audioCtx: AudioContext | null = null;
  private usesSharedContext = false;
  private activeSources = new Set<AudioScheduledSourceNode>();
  private noiseBufferCache = new WeakMap<
    AudioContext,
    Map<number, AudioBuffer>
  >();
  private outputTap: AudioNode | null = null;

  constructor(options: SoundEngineOptions = {}) {
    this.storage =
      options.storage !== undefined
        ? options.storage
        : safeIsAvailable()
          ? safeRawStorage
          : null;

    if (options.audioContext) {
      this.audioCtx = options.audioContext;
    }

    if (options.initialVolume !== undefined) {
      this.volume = clamp(options.initialVolume, 0, 1);
    } else {
      this.volume = this.loadStoredVolume();
    }

    if (options.initialMuted !== undefined) {
      this.muted = options.initialMuted;
    } else {
      this.muted = this.loadStoredMuted();
    }
  }

  private loadStoredVolume(): number {
    if (!this.storage) return 0.3;
    try {
      const stored = this.storage.getItem("sound_volume");
      if (stored !== null) {
        const val = parseFloat(stored);
        if (!isNaN(val)) {
          return clamp(val, 0, 1);
        }
      }
    } catch {
      // Storage access failure defense
    }
    return 0.3;
  }

  private loadStoredMuted(): boolean {
    if (!this.storage) return true;
    try {
      const stored = this.storage.getItem("sound_muted");
      if (stored !== null) {
        return stored === "true";
      }
    } catch {
      // Storage access failure defense
    }
    return true;
  }

  /**
   * Lazily resolves or instantiates the active AudioContext.
   */
  public getAudioContext(): AudioContext | null {
    if (!this.usesSharedContext && this.audioCtx) {
      if (this.audioCtx.state !== "closed") {
        if (this.audioCtx.state === "suspended") {
          this.audioCtx.resume().catch(() => {});
        }
        return this.audioCtx;
      }
      this.audioCtx = null;
    }

    const shared = getSharedAudioContext({ allowWithoutGesture: true });
    if (shared) {
      this.audioCtx = shared;
      this.usesSharedContext = true;
      return shared;
    }

    this.audioCtx = null;
    this.usesSharedContext = false;
    return null;
  }

  /**
   * Routes every sound played after this call through `node` instead of
   * straight to the speakers, so a visualizer can read the mixed output. The
   * caller owns `node` and must connect it onward to the destination; pass
   * null to restore direct output. A tap from a different AudioContext is
   * ignored, so a stale node can never swallow sound.
   *
   * @param node - The node sounds connect to, such as an AnalyserNode, or
   *   null to remove the tap.
   */
  public setOutputTap(node: AudioNode | null): void {
    this.outputTap = node;
  }

  /**
   * Returns the node set with {@link SoundEngine.setOutputTap}, or null.
   */
  public getOutputTap(): AudioNode | null {
    return this.outputTap;
  }

  private outputFor(
    ctx: AudioContext,
    channel: SoundChannel = "sfx"
  ): AudioNode {
    const tap = this.outputTap;
    if (tap && tap.context === ctx) return tap;
    if (this.usesSharedContext) {
      const bus = getAudioGainNode(
        channel === "music" ? "music" : "sound",
        ctx
      );
      if (bus) return bus;
    }
    return ctx.destination;
  }

  /**
   * Returns current master volume (0.0 to 1.0).
   */
  public getVolume(): number {
    return this.volume;
  }

  /**
   * Returns the current in-memory volume multiplier (0.0 to 1.0) for a channel.
   */
  public getChannelVolume(channel: SoundChannel): number {
    return this.channelVolumes[channel];
  }

  /**
   * Sets the in-memory volume multiplier (0.0 to 1.0) for a channel without
   * writing to site-wide storage.
   */
  public setChannelVolume(channel: SoundChannel, value: number): void {
    this.channelVolumes[channel] = Number.isNaN(value) ? 1 : clamp(value, 0, 1);
  }

  /**
   * Sets master volume, clamps between 0 and 1, and persists to storage.
   */
  public setVolume(v: number): void {
    const clamped = clamp(v, 0, 1);
    this.volume = clamped;
    if (this.storage && typeof this.storage.setItem === "function") {
      try {
        this.storage.setItem("sound_volume", String(clamped));
      } catch {}
    }
  }

  /**
   * Returns current mute status.
   */
  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Sets mute status, persists to storage, and halts active audio on mute.
   */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.storage && typeof this.storage.setItem === "function") {
      try {
        this.storage.setItem("sound_muted", String(muted));
      } catch {}
    }
    if (muted) {
      this.stopAll();
    } else {
      const ctx = this.getAudioContext();
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    }
  }

  /**
   * Toggles mute status and returns the next value.
   */
  public toggleMute(): boolean {
    const next = !this.isMuted();
    this.setMuted(next);
    return next;
  }

  /**
   * Lets a page whose purpose is sound (the Meme Vault soundboard) play under
   * `prefers-reduced-motion` once the visitor asks for it. Reduced motion is
   * about motion; contrast and the stored bypass still silence everything.
   * The page clears it when it unmounts.
   */
  public setReducedMotionOptIn(optIn: boolean): void {
    this.reducedMotionOptIn = optIn;
    if (!optIn && this.isBypassActive()) this.stopAll();
  }

  /**
   * Why sound is bypassed: `"reduced-motion"` when that preference is the
   * only cause (a page may offer an opt-in), `"contrast"` for forced colours,
   * or high contrast, or `null` when sound is not bypassed.
   */
  public getBypassReason(): "reduced-motion" | "contrast" | null {
    if (typeof window === "undefined") return null;
    try {
      const forcedColors = getMatchMediaMatches("(forced-colors: active)");
      const msHighContrast = getMatchMediaMatches(
        "(-ms-high-contrast: active)"
      );
      const prefersReducedMotion = getMatchMediaMatches(
        "(prefers-reduced-motion: reduce)"
      );
      const documentClasses = document.documentElement?.className || "";
      const documentHtmlContrast =
        document.documentElement?.getAttribute("data-contrast") || "";

      if (
        forcedColors ||
        msHighContrast ||
        documentClasses.includes("high-contrast") ||
        documentClasses.includes("contrast") ||
        documentHtmlContrast === "high"
      ) {
        return "contrast";
      }
      return prefersReducedMotion ? "reduced-motion" : null;
    } catch {
      return null;
    }
  }

  /**
   * Checks if user has enabled OS or browser-level accessibility bypasses
   * (e.g. forced-colors, high-contrast, or prefers-reduced-motion). Reduced
   * motion does not count once a page has called `setReducedMotionOptIn`.
   */
  public isBypassActive(): boolean {
    const reason = this.getBypassReason();
    if (reason === "reduced-motion") return !this.reducedMotionOptIn;
    return reason !== null;
  }

  /**
   * Returns whether sound playback is currently permitted.
   */
  public isSoundAllowed(): boolean {
    return !this.isMuted() && !this.isBypassActive();
  }

  /**
   * Tracks an active audio source node for unified lifecycle governance and immediate stopAll() termination.
   */
  public trackSource<T extends AudioScheduledSourceNode>(source: T): T {
    this.activeSources.add(source);
    try {
      if (typeof source.addEventListener === "function") {
        source.addEventListener("ended", () => {
          this.activeSources.delete(source);
        });
      }
    } catch {}
    return source;
  }

  private applyBiquadFilter(
    ctx: AudioContext,
    source: AudioNode,
    destination: AudioNode,
    startTime: number,
    duration: number,
    filterType: BiquadFilterType | undefined,
    filterFrequency: number | undefined,
    filterEndFrequency: number | undefined,
    filterQ: number | undefined,
    rampType: "exponential" | "linear"
  ): BiquadFilterNode | null {
    if (!filterType || typeof ctx.createBiquadFilter !== "function") {
      source.connect(destination);
      return null;
    }

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    if (filterFrequency !== undefined) {
      filter.frequency.setValueAtTime(filterFrequency, startTime);
    } else if (
      typeof filterEndFrequency === "number" &&
      filterEndFrequency > 0
    ) {
      filter.frequency.setValueAtTime(filter.frequency.value, startTime);
    }

    if (typeof filterEndFrequency === "number" && filterEndFrequency > 0) {
      if (
        rampType === "linear" &&
        typeof filter.frequency.linearRampToValueAtTime === "function"
      ) {
        filter.frequency.linearRampToValueAtTime(
          filterEndFrequency,
          startTime + duration
        );
      } else if (
        typeof filter.frequency.exponentialRampToValueAtTime === "function"
      ) {
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(1, filterEndFrequency),
          startTime + duration
        );
      }
    }

    if (filterQ !== undefined) {
      filter.Q.setValueAtTime(filterQ, startTime);
    }

    source.connect(filter);
    filter.connect(destination);
    return filter;
  }

  private getOrCreateNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    let byRate = this.noiseBufferCache.get(ctx);
    if (!byRate) {
      byRate = new Map<number, AudioBuffer>();
      this.noiseBufferCache.set(ctx, byRate);
    }

    const cached = byRate.get(sampleRate);
    if (cached) {
      return cached;
    }

    const bufferSize = Math.max(
      1,
      Math.floor(sampleRate * NOISE_BUFFER_DURATION_SEC)
    );
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);

    if (typeof buffer.getChannelData === "function") {
      const channelData = buffer.getChannelData(0);
      if (channelData) {
        const nextRandom = mulberry32Stream(NOISE_BUFFER_SEED);
        for (let i = 0; i < bufferSize; i++) {
          channelData[i] = nextRandom() * 2 - 1;
        }
      }
    }

    byRate.set(sampleRate, buffer);
    return buffer;
  }

  private scheduleTone(options: ToneOptions): AudioScheduledSourceNode | null {
    if (!this.isSoundAllowed()) return null;

    const frequency = options.frequency;
    const endFrequency = options.endFrequency;
    const rampType = options.rampType ?? "exponential";
    const duration = options.duration ?? 0.08;
    const delay = Math.max(0, options.delay ?? 0);
    const type = options.type ?? "sine";
    const volume = options.volume ?? 0.5;
    const pan = options.pan;
    const attack = options.attack;
    const decay = options.decay;
    const sustain = options.sustain;
    const release = options.release;
    const channel = options.channel ?? "sfx";

    const channelVolume = this.getChannelVolume(channel);
    if (channelVolume <= 0) return null;

    const ctx = this.getAudioContext();
    if (!ctx) return null;

    try {
      const masterVolume = this.getVolume();
      const effectiveGain = volume * masterVolume * channelVolume;
      const now = ctx.currentTime;
      const startTime = now + delay;

      const osc = this.trackSource(ctx.createOscillator());
      const gainNode = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(frequency, startTime);
      if (typeof endFrequency === "number" && endFrequency > 0) {
        if (rampType === "linear") {
          osc.frequency.linearRampToValueAtTime(
            endFrequency,
            startTime + duration
          );
        } else {
          osc.frequency.exponentialRampToValueAtTime(
            Math.max(1, endFrequency),
            startTime + duration
          );
        }
      }

      let totalDuration = duration;

      if (
        typeof attack === "number" ||
        typeof decay === "number" ||
        typeof sustain === "number" ||
        typeof release === "number"
      ) {
        const att = attack ?? 0.005;
        const dec = decay ?? 0.05;
        const sus = sustain ?? 0.5;
        const rel = release ?? 0.05;

        gainNode.gain.setValueAtTime(0, startTime);
        gainNode.gain.linearRampToValueAtTime(effectiveGain, startTime + att);
        gainNode.gain.linearRampToValueAtTime(
          effectiveGain * sus,
          startTime + att + dec
        );

        const sustainEndTime = startTime + att + dec + duration;
        gainNode.gain.setValueAtTime(effectiveGain * sus, sustainEndTime);
        gainNode.gain.linearRampToValueAtTime(0, sustainEndTime + rel);

        totalDuration = att + dec + duration + rel;
      } else {
        gainNode.gain.setValueAtTime(effectiveGain, startTime);
      }

      let lastNode: AudioNode = gainNode;

      if (
        typeof pan === "number" &&
        typeof ctx.createStereoPanner === "function"
      ) {
        try {
          const panner = ctx.createStereoPanner();
          panner.pan.setValueAtTime(clamp(pan, -1, 1), startTime);
          gainNode.connect(panner);
          lastNode = panner;
        } catch {}
      }

      lastNode.connect(this.outputFor(ctx, channel));

      const filterNode = this.applyBiquadFilter(
        ctx,
        osc,
        gainNode,
        startTime,
        duration,
        options.filterType,
        options.filterFrequency,
        options.filterEndFrequency,
        options.filterQ,
        rampType
      );

      osc.start(startTime);
      osc.stop(startTime + totalDuration);
      notifyAudioPlaybackStarted();

      setTimeout(
        () => {
          try {
            osc.disconnect();
            if (filterNode) {
              filterNode.disconnect();
            }
            gainNode.disconnect();
            if (lastNode !== gainNode) {
              lastNode.disconnect();
            }
          } catch {}
        },
        (delay + totalDuration + 0.1) * 1000
      );

      return osc;
    } catch {
      // Ignore audio synthesis exceptions
      return null;
    }
  }

  /**
   * Synthesizes and plays a customizable frequency pulse.
   */
  public playTone(options: ToneOptions): void;
  public playTone(
    frequency: number,
    duration?: number,
    type?: OscillatorType,
    volume?: number,
    pan?: number
  ): void;
  public playTone(
    firstArg: ToneOptions | number,
    durationArg?: number,
    typeArg?: OscillatorType,
    volumeArg?: number,
    panArg?: number
  ): void {
    const options: ToneOptions =
      typeof firstArg === "object" && firstArg !== null
        ? firstArg
        : {
            frequency: firstArg,
            duration: durationArg,
            type: typeArg,
            volume: volumeArg,
            pan: panArg,
          };

    this.scheduleTone(options);
  }

  /**
   * Plays an ordered sequence or arpeggio of notes scheduled on the Web Audio clock.
   */
  public playSequence(
    notes: SequenceNote[],
    options: SequenceOptions = {}
  ): SequenceHandle {
    if (!this.isSoundAllowed() || notes.length === 0) {
      return { cancel: () => {} };
    }

    const scheduledSources = new Set<AudioScheduledSourceNode>();
    const defaultType = options.defaultType ?? "sine";
    const seqVolMultiplier = options.volume !== undefined ? options.volume : 1;

    notes.forEach((note) => {
      const delay = Math.max(0, note.delay ?? 0);
      const noteBaseVol =
        note.volume !== undefined
          ? note.volume
          : options.volume !== undefined
            ? 1
            : 0.5;

      const source = this.scheduleTone({
        frequency: note.frequency,
        endFrequency: note.endFrequency,
        rampType: note.rampType,
        duration: note.duration,
        delay,
        type: note.type ?? defaultType,
        volume: noteBaseVol * seqVolMultiplier,
        pan: note.pan,
        attack: note.attack,
        decay: note.decay,
        sustain: note.sustain,
        release: note.release,
        filterType: note.filterType,
        filterFrequency: note.filterFrequency,
        filterEndFrequency: note.filterEndFrequency,
        filterQ: note.filterQ,
        channel: note.channel ?? options.channel,
      });

      if (source) {
        scheduledSources.add(source);
        try {
          if (typeof source.addEventListener === "function") {
            source.addEventListener("ended", () => {
              scheduledSources.delete(source);
            });
          }
        } catch {}
      }
    });

    const cancel = () => {
      const ctx = this.audioCtx;
      const now = ctx ? ctx.currentTime : 0;
      scheduledSources.forEach((src) => {
        try {
          src.stop(now);
        } catch {}
        try {
          src.disconnect();
        } catch {}
        this.activeSources.delete(src);
      });
      scheduledSources.clear();
    };

    return { cancel };
  }

  /**
   * Synthesizes and plays deterministic cached procedural white noise with optional
   * biquad filter sweep and ADSR gain envelope.
   */
  public playNoise(options: NoiseOptions): void {
    if (!this.isSoundAllowed()) return;
    const channelVolume = this.getChannelVolume(options.channel ?? "sfx");
    if (channelVolume <= 0) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;

    if (
      typeof ctx.createBuffer !== "function" ||
      typeof ctx.createBufferSource !== "function"
    ) {
      return;
    }

    try {
      const buffer = this.getOrCreateNoiseBuffer(ctx);
      const source = this.trackSource(ctx.createBufferSource());
      source.buffer = buffer;
      source.loop = true;

      const masterVolume = this.getVolume();
      const gainNode = ctx.createGain();
      const effectiveGain =
        (options.volume ?? 0.3) * masterVolume * channelVolume;
      const now = ctx.currentTime;
      const delay = Math.max(0, options.delay ?? 0);
      const startTime = now + delay;
      const duration = options.duration;
      const rampType = options.rampType ?? "exponential";

      let totalDuration = duration;

      if (
        typeof options.attack === "number" ||
        typeof options.decay === "number" ||
        typeof options.sustain === "number" ||
        typeof options.release === "number"
      ) {
        const att = options.attack ?? 0.005;
        const dec = options.decay ?? 0.05;
        const sus = options.sustain ?? 0.5;
        const rel = options.release ?? 0.05;

        gainNode.gain.setValueAtTime(0, startTime);
        gainNode.gain.linearRampToValueAtTime(effectiveGain, startTime + att);
        gainNode.gain.linearRampToValueAtTime(
          effectiveGain * sus,
          startTime + att + dec
        );

        const sustainEndTime = startTime + att + dec + duration;
        gainNode.gain.setValueAtTime(effectiveGain * sus, sustainEndTime);
        gainNode.gain.linearRampToValueAtTime(0, sustainEndTime + rel);

        totalDuration = att + dec + duration + rel;
      } else {
        gainNode.gain.setValueAtTime(effectiveGain, startTime);
      }

      let lastNode: AudioNode = gainNode;

      const filterNode = this.applyBiquadFilter(
        ctx,
        source,
        gainNode,
        startTime,
        duration,
        options.filterType,
        options.filterFrequency,
        options.filterEndFrequency,
        options.filterQ,
        rampType
      );

      if (
        typeof options.pan === "number" &&
        typeof ctx.createStereoPanner === "function"
      ) {
        try {
          const panner = ctx.createStereoPanner();
          panner.pan.setValueAtTime(clamp(options.pan, -1, 1), startTime);
          gainNode.connect(panner);
          lastNode = panner;
        } catch {}
      }

      lastNode.connect(this.outputFor(ctx, options.channel ?? "sfx"));

      source.start(startTime);
      source.stop(startTime + totalDuration);
      notifyAudioPlaybackStarted();

      setTimeout(
        () => {
          try {
            source.disconnect();
            if (filterNode) {
              filterNode.disconnect();
            }
            gainNode.disconnect();
            if (lastNode !== gainNode) {
              lastNode.disconnect();
            }
          } catch {}
        },
        (delay + totalDuration + 0.1) * 1000
      );
    } catch {
      // Ignore audio synthesis exceptions
    }
  }

  /**
   * Immediately halts all active playing oscillators and noise sources.
   */
  public stopAll(): void {
    const ctx = this.audioCtx;
    const now = ctx ? ctx.currentTime : 0;

    this.activeSources.forEach((src) => {
      try {
        src.stop(now);
      } catch {}
      try {
        src.disconnect();
      } catch {}
    });
    this.activeSources.clear();
  }

  /**
   * Closes and disposes of AudioContext resources.
   */
  public close(): void {
    this.stopAll();
    if (this.usesSharedContext) {
      closeSharedAudioContext();
      this.audioCtx = null;
      this.usesSharedContext = false;
      return;
    }
    if (this.audioCtx) {
      try {
        this.audioCtx.close().catch(() => {});
      } catch {}
      this.audioCtx = null;
    }
  }
}

let globalSoundEngine: SoundEngine | null = null;

/**
 * Returns the singleton SoundEngine instance.
 */
export function getSoundEngine(): SoundEngine {
  if (!globalSoundEngine) {
    globalSoundEngine = new SoundEngine();
  }
  return globalSoundEngine;
}
