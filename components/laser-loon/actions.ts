import {
  controlsFromActions,
  defineActions,
  type ActionName,
  type CabinetControl,
} from "@/lib/arcade";
import type { LaserType } from "@/lib/laser-loon";

/**
 * The four optics in cycling order for `KeyQ` (`optic-cycle`) and keys 1 to 4.
 */
const OPTIC_ORDER: readonly LaserType[] = [
  "ruby-laser",
  "cyan-pulse",
  "aurora-wave",
  "ice-cannon",
];

/**
 * Unified input action map for Laser Loon (#3445, ADR 0062).
 *
 * Keyboard (`useActionInput`), touch controls (`ActionSinkProvider`), and
 * `PlayCabinet` control rows (`controlsFromActions`) all derive from this
 * single source of truth. `KeyF` stays unbound so `PlayCabinet` fullscreen
 * remains active, and `Space` is never bound to Tremolo.
 */
export const LASER_LOON_ACTIONS = defineActions(
  {
    "move-up": {
      kind: "press",
      keys: ["ArrowUp", "KeyW"],
      label: "Glide up",
      repeat: true,
      preventDefault: true,
      group: "move",
    },
    "move-down": {
      kind: "press",
      keys: ["ArrowDown", "KeyS"],
      label: "Glide down",
      repeat: true,
      preventDefault: true,
      group: "move",
    },
    "move-left": {
      kind: "press",
      keys: ["ArrowLeft", "KeyA"],
      label: "Glide left",
      repeat: true,
      preventDefault: true,
      group: "move",
    },
    "move-right": {
      kind: "press",
      keys: ["ArrowRight", "KeyD"],
      label: "Glide right",
      repeat: true,
      preventDefault: true,
      group: "move",
    },
    fire: {
      kind: "hold",
      keys: ["Space", "Enter"],
      label: "Aim & Shoot",
      touchLabel: "Hold Fire",
      preventDefault: true,
      group: "fire",
    },
    "optic-1": {
      kind: "press",
      keys: ["Digit1", "Numpad1"],
      label: "Ruby Eye Laser",
      preventDefault: true,
      group: "optics",
    },
    "optic-2": {
      kind: "press",
      keys: ["Digit2", "Numpad2"],
      label: "Cyan Pulse",
      preventDefault: true,
      group: "optics",
    },
    "optic-3": {
      kind: "press",
      keys: ["Digit3", "Numpad3"],
      label: "Aurora Wave",
      preventDefault: true,
      group: "optics",
    },
    "optic-4": {
      kind: "press",
      keys: ["Digit4", "Numpad4"],
      label: "Cryo-Mortar",
      preventDefault: true,
      group: "optics",
    },
    "optic-cycle": {
      kind: "press",
      keys: ["KeyQ"],
      label: "Cycle Optic",
      preventDefault: true,
      group: "optics",
    },
    tremolo: {
      kind: "press",
      keys: ["KeyU"],
      label: "Loon Tremolo",
      touchLabel: "Tap Tremolo",
      preventDefault: true,
      group: "tremolo",
    },
    pause: {
      kind: "press",
      keys: ["KeyP"],
      label: "Pause Game",
      preventDefault: true,
      onControls: true,
      group: "pause",
    },
    "escape-pause": {
      kind: "press",
      keys: ["Escape"],
      label: "Pause Game",
      preventDefault: true,
      yieldsToCabinet: true,
      group: "pause",
    },
    museum: {
      kind: "press",
      keys: ["KeyM"],
      label: "Flag Museum",
      preventDefault: true,
      group: "museum",
    },
  },
  {
    groups: {
      move: { label: "Glide Loon", keyLabel: "WASD / Arrows" },
      fire: { label: "Aim & Shoot", keyLabel: "Click / Space" },
      optics: { label: "Optic Arsenal", keyLabel: "1 - 4 / Q" },
      tremolo: { label: "Loon Tremolo", keyLabel: "U" },
      pause: { label: "Pause Game", keyLabel: "P / Esc" },
      museum: { label: "Flag Museum", keyLabel: "M" },
    },
  }
);

/** One named action of {@link LASER_LOON_ACTIONS}. */
export type LaserLoonActionName = ActionName<typeof LASER_LOON_ACTIONS>;

/**
 * PlayCabinet control rows generated from {@link LASER_LOON_ACTIONS}.
 */
export const LASER_LOON_CONTROLS: CabinetControl[] =
  controlsFromActions(LASER_LOON_ACTIONS);

/**
 * Returns the next optic in sequence when cycling with `KeyQ`.
 */
export function nextLaserType(current: LaserType): LaserType {
  const index = OPTIC_ORDER.indexOf(current);
  if (index === -1) return OPTIC_ORDER[0];
  return OPTIC_ORDER[(index + 1) % OPTIC_ORDER.length];
}
