/**
 * Procedural Web Audio API 8-Bit Chiptune Sound Synthesizer for Retro Labyrinth.
 *
 * Delegates all mute, volume, and accessibility governance to {@link SoundEngine}
 * and synthesizes every game cue through the shared procedural foley kit in
 * `@/lib/arcade` using Web Audio clock scheduling (no JS timer callbacks).
 * Safe for SSR, Node, and headless test environments.
 */

import { useEffect } from "react";
import { playArcadeFoley, type ArcadeFoleyOptions } from "@/lib/arcade";
import { getSoundEngine, type SoundEngine } from "@/lib/audio";

/**
 * Sound facade for Retro Labyrinth built on top of {@link SoundEngine} and the
 * shared procedural foley kit.
 */
export class RetroAudioEngine {
  private readonly engine: SoundEngine;

  /**
   * Creates a new RetroAudioEngine wrapping the shared or injected {@link SoundEngine}.
   *
   * @param engine - Optional {@link SoundEngine} instance (defaults to `getSoundEngine()`).
   */
  constructor(engine: SoundEngine = getSoundEngine()) {
    this.engine = engine;
  }

  private playFoley(
    preset: Parameters<typeof playArcadeFoley>[0],
    options: Omit<ArcadeFoleyOptions, "engine"> = {}
  ): void {
    playArcadeFoley(preset, { ...options, engine: this.engine });
  }

  /**
   * Immediately halts all active and scheduled Web Audio sources on the underlying
   * {@link SoundEngine}.
   */
  public stopAll(): void {
    this.engine.stopAll();
  }

  /**
   * Updates the global mute state on {@link SoundEngine} and stops active audio
   * when muting.
   *
   * @param muted - Whether audio playback should be muted.
   */
  public setMuted(muted: boolean): void {
    this.engine.setMuted(muted);
  }

  /**
   * Returns the current mute state from {@link SoundEngine}.
   *
   * @returns `true` if the underlying {@link SoundEngine} is muted.
   */
  public getMuted(): boolean {
    return this.engine.isMuted();
  }

  /**
   * Plays a customizable synthesized frequency pulse through {@link SoundEngine}.
   *
   * @param freq - Fundamental frequency in Hz.
   * @param durationMs - Pulse duration in milliseconds (defaults to `80`).
   * @param type - Oscillator waveform type (defaults to `"square"`).
   * @param volume - Gain multiplier (defaults to `0.08`).
   */
  public playTone(
    freq: number,
    durationMs: number = 80,
    type: OscillatorType = "square",
    volume: number = 0.08
  ): void {
    if (!this.engine.isSoundAllowed()) return;
    this.engine.playTone({
      frequency: freq,
      duration: durationMs / 1000,
      type,
      volume,
    });
  }

  /**
   * Subnet step movement blip with subtle filtered noise transient.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playStep(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberStep", options);
  }

  /**
   * Port Scan resonant frequency ramp and highpass sweep.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playPortScan(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberPortScan", options);
  }

  /**
   * High-impact Exploit blast with downward sweep and lowpass noise transient.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playExploitBlast(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberExploitBlast", options);
  }

  /**
   * Critical CVE hit arpeggio scheduled on the Web Audio clock.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playCriticalHit(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberCriticalHit", options);
  }

  /**
   * Hex terminal bypass success fanfare scheduled on the Web Audio clock.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playHackSuccess(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberHackSuccess", options);
  }

  /**
   * Security Alert / IDS alarm pulse scheduled on the Web Audio clock.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playAlertPulse(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberAlertPulse", options);
  }

  /**
   * Item / Crypto pickup chime scheduled on the Web Audio clock.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playPickup(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberPickup", options);
  }

  /**
   * Terminal boot sweep played when opening a hacking terminal.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playTerminalOpen(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberTerminalOpen", options);
  }

  /**
   * Crisp tactile chime played when selecting a hex matrix cell.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playHexTick(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberHexTick", options);
  }

  /**
   * Low dissonant denial cue played on failed hack attempts or insufficient vendor funds.
   *
   * @param options - Optional deterministic seed, volume, or stereo pan override.
   */
  public playAccessDenied(options?: Omit<ArcadeFoleyOptions, "engine">): void {
    this.playFoley("cyberAccessDenied", options);
  }
}

/** Shared {@link RetroAudioEngine} singleton for Retro Labyrinth sessions. */
export const retroAudio = new RetroAudioEngine();

/**
 * React lifecycle hook that immediately cancels active Retro Labyrinth audio
 * sources when the hosting component unmounts.
 */
export function useRetroAudioCleanup(): void {
  useEffect(() => {
    return () => {
      retroAudio.stopAll();
    };
  }, []);
}
