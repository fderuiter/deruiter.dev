/**
 * Audio helpers for retro chiptune SFX and procedural synth BGM in Clinical Trial Chaos.
 * Uses Web Audio oscillator synthesis with central SoundEngine governance.
 */
import { useEffect } from "react";
import { clamp } from "../game-utils";
import { getSoundEngine, type SoundChannel } from "@/lib/audio/sound-engine";

let bgmSchedulerInterval: NodeJS.Timeout | number | null = null;
let bgmStep = 0;
let bgmTempoMs = 280; // milliseconds per beat
let isBgmPlaying = false;
let bgmNextNoteTime = 0;
let bgmInitialCtxTime = 0;
let bgmStartWallMs = 0;

/** Web Audio lookahead window (seconds) and scheduler poll interval (ms). */
const BGM_LOOKAHEAD_SEC = 0.08;
const BGM_SCHEDULER_INTERVAL_MS = 25;

/**
 * Play a short custom synthetic beep/tone routed through SoundEngine governance.
 */
export function playSyntheticTone(
  frequency: number,
  durationSeconds: number,
  type: OscillatorType = "square",
  gainLevel = 0.15,
  channel: SoundChannel = "sfx",
  delaySeconds = 0
): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed()) return;

  engine.playTone({
    frequency,
    duration: durationSeconds,
    delay: delaySeconds,
    type,
    volume: gainLevel,
    channel,
  });
}

/** Sound: Stamp / Validation Success (quick ascending 2-tone + crisp stamp foley) */
export function playValidationSound(): void {
  const engine = getSoundEngine();
  playSyntheticTone(523.25, 0.08, "triangle", 0.18); // C5
  engine.playNoise({
    duration: 0.045,
    volume: 0.14,
    filterType: "bandpass",
    filterFrequency: 1800,
    filterQ: 2.0,
  });
  setTimeout(() => {
    playSyntheticTone(659.25, 0.1, "triangle", 0.18); // E5
  }, 70);
}

/** Sound: Incorrect multi-choice option chosen (low blunt double-tap) */
export function playChoiceIncorrectSound(): void {
  playSyntheticTone(220, 0.1, "sawtooth", 0.18);
  setTimeout(() => playSyntheticTone(180, 0.15, "sawtooth", 0.2), 90);
}

/** Sound: 21 CFR Electronic Signature Verified (bright chime) */
export function playSignatureVerifiedSound(): void {
  playSyntheticTone(659.25, 0.1, "sine", 0.2); // E5
  setTimeout(() => playSyntheticTone(880.0, 0.12, "sine", 0.2), 80); // A5
  setTimeout(() => playSyntheticTone(1046.5, 0.25, "triangle", 0.25), 180); // C6
}

/** Sound: Error / Query Rejection (buzzing low tone + filtered grit) */
export function playAuditErrorBuzz(): void {
  playSyntheticTone(164.81, 0.22, "sawtooth", 0.2); // E3
  getSoundEngine().playNoise({
    duration: 0.14,
    volume: 0.12,
    filterType: "lowpass",
    filterFrequency: 600,
    filterQ: 1.5,
  });
}

/** Sound: Protocol Amendment Siren Alert (siren + filtered alert burst) */
export function playAmendmentSirenSound(): void {
  playSyntheticTone(880, 0.15, "square", 0.2);
  getSoundEngine().playNoise({
    duration: 0.09,
    volume: 0.1,
    filterType: "bandpass",
    filterFrequency: 2200,
    filterQ: 2.5,
  });
  setTimeout(() => playSyntheticTone(440, 0.18, "square", 0.22), 140);
  setTimeout(() => playSyntheticTone(880, 0.15, "square", 0.2), 300);
}

/** Sound: FDA Form 483 Issued Alarm (alarm horn + heavy filtered burst) */
export function playForm483AlarmSound(): void {
  playSyntheticTone(220, 0.35, "sawtooth", 0.3);
  getSoundEngine().playNoise({
    duration: 0.25,
    volume: 0.16,
    filterType: "bandpass",
    filterFrequency: 850,
    filterQ: 1.4,
  });
  setTimeout(() => playSyntheticTone(185, 0.5, "sawtooth", 0.3), 320);
}

/** Sound: Power-Up Activated (triumphant 4-note retro fan-fare) */
export function playPowerUpSound(): void {
  const notes = [440, 554.37, 659.25, 880];
  notes.forEach((freq, idx) => {
    setTimeout(() => playSyntheticTone(freq, 0.12, "sine", 0.22), idx * 60);
  });
}

/** Sound: Pneumatic chute delivery whoosh (filtered air burst + chime) */
export function playPneumaticChuteSound(): void {
  const engine = getSoundEngine();
  playSyntheticTone(300, 0.18, "triangle", 0.15);
  engine.playNoise({
    duration: 0.18,
    volume: 0.2,
    filterType: "bandpass",
    filterFrequency: 1200,
    filterQ: 1.2,
  });
  engine.playNoise({
    duration: 0.1,
    delay: 0.07,
    volume: 0.12,
    filterType: "highpass",
    filterFrequency: 2600,
    filterQ: 1.0,
  });
  setTimeout(() => playSyntheticTone(600, 0.12, "sine", 0.12), 60);
}

// 8-Bit Chiptune Melody Arpeggio Scale for Procedural BGM
const BGM_MELODY = [
  261.63,
  329.63,
  392.0,
  523.25, // C4, E4, G4, C5
  293.66,
  349.23,
  440.0,
  587.33, // D4, F4, A4, D5
  329.63,
  392.0,
  493.88,
  659.25, // E4, G4, B4, E5
  261.63,
  392.0,
  523.25,
  659.25, // C4, G4, C5, E5
];

const BGM_BASS = [130.81, 146.83, 164.81, 130.81]; // C3, D3, E3, C3

/**
 * Starts the procedural retro 8-bit chiptune background synth loop using
 * Web Audio lookahead scheduling on `AudioContext.currentTime` (zero drift).
 */
export function startProceduralBGM(initialTempoMs = 280): void {
  const engine = getSoundEngine();
  if (!engine.isSoundAllowed() || engine.getChannelVolume("music") <= 0) return;
  if (isBgmPlaying) return;

  const ctx = engine.getAudioContext();
  if (!ctx) return;

  isBgmPlaying = true;
  bgmTempoMs = Math.max(80, initialTempoMs);
  bgmStep = 0;
  bgmInitialCtxTime = ctx.currentTime;
  bgmStartWallMs = Date.now();
  bgmNextNoteTime = bgmInitialCtxTime;

  const getAudioNow = (activeCtx: AudioContext): number => {
    // In real browsers, AudioContext.currentTime advances on the hardware clock.
    // In headless fake-timer tests where currentTime is static, fall back to wall elapsed time.
    if (activeCtx.currentTime > bgmInitialCtxTime) {
      return activeCtx.currentTime;
    }
    return (
      bgmInitialCtxTime + Math.max(0, (Date.now() - bgmStartWallMs) / 1000)
    );
  };

  const scheduleNotes = () => {
    if (
      !isBgmPlaying ||
      !engine.isSoundAllowed() ||
      engine.getChannelVolume("music") <= 0
    ) {
      stopProceduralBGM();
      return;
    }

    const activeCtx = engine.getAudioContext();
    if (!activeCtx) {
      stopProceduralBGM();
      return;
    }

    const audioNow = getAudioNow(activeCtx);
    // Clamp catch-up if the tab was backgrounded so we never burst stale notes.
    if (bgmNextNoteTime < audioNow - 0.5) {
      bgmNextNoteTime = audioNow;
    }

    while (bgmNextNoteTime < audioNow + BGM_LOOKAHEAD_SEC) {
      const delaySec = Math.max(0, bgmNextNoteTime - audioNow);
      const noteFreq = BGM_MELODY[bgmStep % BGM_MELODY.length];
      playSyntheticTone(noteFreq, 0.08, "triangle", 0.05, "music", delaySec);

      if (bgmStep % 4 === 0) {
        const bassFreq = BGM_BASS[Math.floor(bgmStep / 4) % BGM_BASS.length];
        playSyntheticTone(bassFreq, 0.18, "square", 0.04, "music", delaySec);
      }

      bgmStep++;
      bgmNextNoteTime += bgmTempoMs / 1000;
    }
  };

  scheduleNotes();
  bgmSchedulerInterval = setInterval(scheduleNotes, BGM_SCHEDULER_INTERVAL_MS);
}

/**
 * Updates procedural BGM tempo based on auditor suspicion & excitement.
 */
export function updateBGMTempo(suspicion: number): void {
  // Scales from 280ms (relaxed) down to 160ms (intense frenzy)
  const clampedSusp = clamp(suspicion, 0, 100);
  bgmTempoMs = Math.round(280 - (clampedSusp / 100) * 120);
}

/**
 * Stops procedural background music and clears active lookahead scheduler timers.
 */
export function stopProceduralBGM(): void {
  isBgmPlaying = false;
  if (bgmSchedulerInterval !== null) {
    clearInterval(bgmSchedulerInterval as NodeJS.Timeout);
    bgmSchedulerInterval = null;
  }
}

/**
 * React hook to automatically stop procedural audio and clean up on component unmount.
 */
export function useClinicalAudioCleanup(): void {
  useEffect(() => {
    return () => {
      stopProceduralBGM();
    };
  }, []);
}

/**
 * React hook to manage procedural BGM lifecycle with automatic unmount cleanup.
 */
export function useProceduralBGM(enabled: boolean, suspicion = 0): void {
  useEffect(() => {
    if (enabled && getSoundEngine().isSoundAllowed()) {
      startProceduralBGM();
    } else {
      stopProceduralBGM();
    }
    return () => {
      stopProceduralBGM();
    };
  }, [enabled]);

  useEffect(() => {
    if (enabled) {
      updateBGMTempo(suspicion);
    }
  }, [enabled, suspicion]);
}
