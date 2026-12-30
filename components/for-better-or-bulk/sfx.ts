/**
 * The For Better or Bulk sounds: one short synthesized foley preset per sound
 * key, played through the shared procedural foley kit and SoundEngine. No
 * sampled assets. The engine's own mute (the site-wide default) decides whether
 * anything is heard.
 */

import {
  playArcadeFoley,
  type ArcadeFoleyOptions,
  type ArcadeFoleyPreset,
} from "@/lib/arcade";
import type { SoundKey } from "./messages";

const SOUND_KEY_TO_PRESET: Readonly<Record<SoundKey, ArcadeFoleyPreset>> = {
  place: "tactilePlace",
  category: "tactileCategory",
  cooked: "tactileCooked",
  burnt: "tactileBurnt",
  brothers: "tactilePhoneCall",
  fred: "tactileCalmReturn",
  finish: "tactileCeremony",
  refused: "tactileRefused",
};

/**
 * Plays one named sound through the shared procedural foley kit. Does nothing
 * when the engine is muted or bypassed, so the site-wide mute always wins.
 */
export function playSfx(key: SoundKey, options: ArcadeFoleyOptions = {}): void {
  playArcadeFoley(SOUND_KEY_TO_PRESET[key], options);
}
