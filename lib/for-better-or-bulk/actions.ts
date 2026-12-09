import {
  controlsFromActions,
  defineActions,
  type ActionName,
  type CabinetControl,
} from "@/lib/arcade";

/**
 * Everything the player can do in For Better or Bulk (ADR 0060, ADR 0062).
 * The cabinet's control list and the phone touch docks derive from this map so
 * key names and labels stay in sync.
 */
export const FBB_ACTIONS = defineActions(
  {
    "move-up": {
      kind: "hold",
      keys: ["KeyW", "ArrowUp"],
      label: "Move up",
      onControls: true,
      group: "move",
    },
    "move-down": {
      kind: "hold",
      keys: ["KeyS", "ArrowDown"],
      label: "Move down",
      onControls: true,
      group: "move",
    },
    "move-left": {
      kind: "hold",
      keys: ["KeyA", "ArrowLeft"],
      label: "Move left",
      onControls: true,
      group: "move",
    },
    "move-right": {
      kind: "hold",
      keys: ["KeyD", "ArrowRight"],
      label: "Move right",
      onControls: true,
      group: "move",
    },
    interact: {
      kind: "hold",
      keys: ["KeyE", "Space", "Enter"],
      label: "Use",
      onControls: true,
    },
    work: {
      kind: "hold",
      keys: ["KeyF", "ShiftLeft", "ShiftRight"],
      label: "Work",
      onControls: true,
    },
    swap: {
      kind: "press",
      keys: ["Tab"],
      label: "Swap",
      onControls: true,
    },
    pause: {
      kind: "press",
      keys: ["Escape"],
      label: "Pause",
      onControls: true,
    },
  },
  {
    groups: {
      move: { label: "Move Fred / Abbi" },
    },
  }
);

/** One action name from {@link FBB_ACTIONS}. */
export type FbbActionName = ActionName<typeof FBB_ACTIONS>;

/** Cabinet controls generated from {@link FBB_ACTIONS}. */
export const FBB_CONTROLS: readonly CabinetControl[] = controlsFromActions(
  FBB_ACTIONS,
  ["move", "interact", "work", "swap", "pause"]
);
