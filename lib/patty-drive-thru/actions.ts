import {
  controlsFromActions,
  defineActions,
  type ActionName,
  type CabinetControl,
} from "@/lib/arcade";

/**
 * Everything the player can do in Patty's Drive-Thru (ADR 0059, ADR 0062).
 * The cabinet's control list and phone touch controls derive from this map.
 */
export const PATTY_ACTIONS = defineActions(
  {
    "turn-left": {
      kind: "hold",
      keys: ["KeyA", "ArrowLeft"],
      label: "Turn left",
      onControls: true,
      group: "turn",
    },
    "turn-right": {
      kind: "hold",
      keys: ["KeyD", "ArrowRight"],
      label: "Turn right",
      onControls: true,
      group: "turn",
    },
    register: {
      kind: "press",
      keys: ["Enter", "Tab"],
      label: "Use the register",
      onControls: true,
    },
    wipe: {
      kind: "press",
      keys: ["KeyW"],
      label: "Wipe the counter",
      onControls: true,
    },
    bump: {
      kind: "press",
      keys: ["KeyB"],
      label: "Bump the order",
      onControls: true,
    },
    reenter: {
      kind: "press",
      keys: ["KeyR"],
      label: "Re-enter a dropped drink",
      onControls: true,
    },
    coffee: {
      kind: "press",
      keys: ["KeyC"],
      label: "Flag a coworker for coffee",
      onControls: true,
    },
    "dilemma-a": {
      kind: "press",
      keys: ["KeyQ"],
      label: "Dilemma option A",
      onControls: true,
      group: "dilemma",
    },
    "dilemma-b": {
      kind: "press",
      keys: ["KeyE"],
      label: "Dilemma option B",
      onControls: true,
      group: "dilemma",
    },
    pause: {
      kind: "press",
      keys: ["KeyP", "Escape"],
      label: "Pause / Step back",
      onControls: true,
    },
  },
  {
    groups: {
      turn: { label: "Turn in the booth" },
      dilemma: { label: "Answer a dilemma" },
    },
  }
);

/** One action name from {@link PATTY_ACTIONS}. */
export type PattyActionName = ActionName<typeof PATTY_ACTIONS>;

/** Cabinet controls generated from {@link PATTY_ACTIONS}. */
export const PATTY_CONTROLS: readonly CabinetControl[] = controlsFromActions(
  PATTY_ACTIONS,
  ["turn", "register", "wipe", "bump", "reenter", "coffee", "dilemma", "pause"]
);
