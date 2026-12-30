/**
 * The sounds of the Study Director office, synthesized through the shared
 * procedural foley kit and SoundEngine like Protocol Drift's. Each is a single
 * short event cue; there are no loops, no ambience and no hover cues. The
 * engine owns the mute switch (muted until the player turns sound on),
 * reduced-motion and forced-colors bypass, so a muted site stays silent. On
 * touch devices (`hover: none`) the footstep, the only cue that can fire many
 * times a second, is dropped.
 */
import {
  playArcadeFoley,
  type ArcadeFoleyOptions,
  type ArcadeFoleyPreset,
} from "@/lib/arcade";
import { getSoundEngine } from "@/lib/audio";

/** The cues the office can play. */
export type WorldSoundCue =
  | "footstep"
  | "door"
  | "phoneRing"
  | "emailChime"
  | "coffee"
  | "stamp"
  | "crisis"
  | "deviation"
  | "dayRollover"
  | "closeout";

/** Every cue, for the manual and for tests. */
export const WORLD_SOUND_CUES: readonly WorldSoundCue[] = [
  "footstep",
  "door",
  "phoneRing",
  "emailChime",
  "coffee",
  "stamp",
  "crisis",
  "deviation",
  "dayRollover",
  "closeout",
];

const WORLD_CUE_TO_PRESET: Readonly<Record<WorldSoundCue, ArcadeFoleyPreset>> =
  {
    footstep: "officeFootstep",
    door: "officeDoor",
    phoneRing: "officePhoneRing",
    emailChime: "officeEmailChime",
    coffee: "officeCoffee",
    stamp: "paperStamp",
    crisis: "crisisAlert",
    deviation: "protocolDeviation",
    dayRollover: "dayRollover",
    closeout: "closeoutFanfare",
  };

function touchOnly(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: none)").matches
    );
  } catch {
    return false;
  }
}

/** Plays one cue unless sound is muted or bypassed. Never throws. */
export function playWorldCue(
  cue: WorldSoundCue,
  options: ArcadeFoleyOptions = {}
): void {
  const engine = options.engine ?? getSoundEngine();
  if (!engine.isSoundAllowed()) return;
  if (cue === "footstep" && touchOnly()) return;
  playArcadeFoley(WORLD_CUE_TO_PRESET[cue], { ...options, engine });
}
