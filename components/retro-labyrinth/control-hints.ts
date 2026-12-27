import { controlHint } from "@/components/arcade/mobile/touch-hint";
import type { InputModality } from "@/lib/arcade";
import { LABYRINTH_ACTIONS } from "@/lib/retro-labyrinth";

const { actions } = LABYRINTH_ACTIONS;
const CONTINUE = actions.confirm.gamepadLabel;
const RETRY = actions.retry.gamepadLabel;

// Copy for the keyboard-named controls the phone player still sees. Each
// names the gesture on a coarse pointer and the keys everywhere else (ADR 0061).

/** The IP trace card: the restart control is the button above it. */
export const RETRY_HINT = controlHint({
  key: "Enter or R",
  touch: "Tap Retry Breach",
  desktop: "Enter or R to retry",
  gamepad: `${CONTINUE} or ${RETRY} to retry`,
});

/** The room-cleared card in a roguelike run, with the next room to come. */
export const ROOM_CLEAR_HINT = controlHint({
  key: "Enter",
  touch: "Tap Next Room to continue",
  desktop: "Enter to continue · R to retry this room",
  gamepad: `${CONTINUE} to continue · ${RETRY} to retry this room`,
});

/**
 * The run-finished card, which starts over from Room 01. The run is over, so
 * it offers no retry of the last room (#2291).
 */
export const FINAL_ROOM_HINT = controlHint({
  key: "Enter",
  touch: "Tap New Run to start over from Room 01",
  desktop: "Enter for a new run from Room 01",
  gamepad: `${CONTINUE} for a new run from Room 01`,
});

/** The hotbar's tool actions, in slot order. */
const TOOL_ACTIONS = [
  actions["tool-1"],
  actions["tool-2"],
  actions["tool-3"],
  actions["tool-4"],
  actions["tool-5"],
];

/**
 * The key a hotbar slot shows for the input in use: the pad button on a
 * gamepad (#2843), the number key everywhere else.
 *
 * @param slot - The slot, from zero.
 * @param modality - The player's last input.
 * @returns The label, such as "X" or "1".
 */
export function toolKeyLabel(slot: number, modality: InputModality): string {
  const pad = TOOL_ACTIONS[slot]?.gamepadLabel;
  return modality === "gamepad" && pad ? pad : String(slot + 1);
}

/**
 * The EMP key for the input in use.
 *
 * @param modality - The player's last input.
 * @returns The pad button on a gamepad, "SPACE" everywhere else.
 */
export function empKeyLabel(modality: InputModality): string {
  return modality === "gamepad" ? (actions.emp.gamepadLabel ?? "A") : "SPACE";
}

/**
 * The desktop footer's line of controls for the input in use, read from the
 * action map on a gamepad so it cannot drift from the bindings.
 *
 * @param modality - The player's last input.
 * @param tools - How many tools the loadout holds.
 * @returns The footer line.
 */
export function footerControls(modality: InputModality, tools: number): string {
  if (modality !== "gamepad") {
    return `WASD / ARROWS · 1-${tools}: TOOLS · SPACE: EMP · P / ESC: PAUSE · C: CRT`;
  }
  const toolKeys = TOOL_ACTIONS.slice(0, tools)
    .map((action) => action.gamepadLabel)
    .join(" ");
  return `${actions["move-up"].gamepadLabel} / STICK · ${toolKeys}: TOOLS · ${actions.emp.gamepadLabel}: EMP · ${actions.pause.gamepadLabel}: PAUSE`;
}
