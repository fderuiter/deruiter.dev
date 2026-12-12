/**
 * Per-player input action maps for For Better or Bulk (#3449, ADR 0060, ADR 0062).
 *
 * Fred and Abbi each have a `defineActions` map keyed by physical
 * `KeyboardEvent.code`, so the layout stays put across keyboard languages.
 * `PlayCabinet`'s control rows (`FOR_BETTER_OR_BULK_CONTROLS`) and the
 * keyboard codes prevented from scrolling (`GAME_CODES`) derive from the same
 * definitions.
 */

import {
  actionKeyCodes,
  controlsFromActions,
  defineActions,
  type CabinetControl,
} from "@/lib/arcade";

/** Fred's bindings: WASD to move, E or Space to interact, F to work. */
export const FRED_ACTIONS = defineActions({
  move: {
    kind: "axis2d",
    keys: {
      up: ["KeyW"],
      down: ["KeyS"],
      left: ["KeyA"],
      right: ["KeyD"],
    },
    label: "Move Fred",
    keyLabel: "WASD",
    preventDefault: true,
    group: "move",
  },
  interact: {
    kind: "hold",
    keys: ["KeyE", "Space"],
    label: "Pick up or put down",
    keyLabel: "E or Space",
    preventDefault: true,
    group: "interact",
  },
  work: {
    kind: "hold",
    keys: ["KeyF"],
    label: "Arrange, pluck or simplify",
    keyLabel: "F",
    preventDefault: true,
    // PlayCabinet disables fullscreenKey for this game, and KeyF is in CABINET_KEYS.
    yieldsToCabinet: true,
    group: "work",
  },
});

/** Abbi's bindings: Arrow keys to move, Enter to interact, Shift to work. */
export const ABBI_ACTIONS = defineActions({
  move: {
    kind: "axis2d",
    keys: {
      up: ["ArrowUp"],
      down: ["ArrowDown"],
      left: ["ArrowLeft"],
      right: ["ArrowRight"],
    },
    label: "Move Abbi",
    keyLabel: "arrows",
    preventDefault: true,
    group: "move",
  },
  interact: {
    kind: "hold",
    keys: ["Enter", "NumpadEnter"],
    label: "Pick up or put down",
    keyLabel: "Enter",
    preventDefault: true,
    group: "interact",
  },
  work: {
    kind: "hold",
    keys: ["ShiftRight", "ShiftLeft"],
    label: "Arrange, pluck or simplify",
    keyLabel: "Shift (hold)",
    preventDefault: true,
    group: "work",
  },
});

/**
 * Unified cabinet action map combining both players, solo swap (`Tab`), and
 * pause (`Escape`) so `PlayCabinet` control rows derive from one source.
 */
const FOR_BETTER_OR_BULK_ACTIONS = defineActions(
  {
    "fred-move": FRED_ACTIONS.actions.move,
    "abbi-move": ABBI_ACTIONS.actions.move,
    "fred-interact": FRED_ACTIONS.actions.interact,
    "abbi-interact": ABBI_ACTIONS.actions.interact,
    "fred-work": FRED_ACTIONS.actions.work,
    "abbi-work": ABBI_ACTIONS.actions.work,
    swap: {
      kind: "press",
      keys: ["Tab"],
      label: "Swap people (one player)",
      keyLabel: "Tab",
      context: "solo",
      preventDefault: true,
      group: "swap",
    },
    pause: {
      kind: "press",
      keys: ["Escape"],
      label: "Pause",
      keyLabel: "Esc",
      preventDefault: true,
      onControls: true,
      yieldsToCabinet: true,
      group: "pause",
    },
  },
  {
    groups: {
      move: { keyLabel: "WASD / arrows", label: "Move Fred / Abbi" },
      interact: {
        keyLabel: "E or Space / Enter",
        label: "Pick up or put down",
      },
      work: {
        keyLabel: "F / Shift (hold)",
        label: "Arrange, pluck or simplify",
      },
      swap: { keyLabel: "Tab", label: "Swap people (one player)" },
      pause: { keyLabel: "Esc", label: "Pause" },
    },
  }
);

/** PlayCabinet control rows generated from the action maps. */
export const FOR_BETTER_OR_BULK_CONTROLS: CabinetControl[] =
  controlsFromActions(FOR_BETTER_OR_BULK_ACTIONS);

/**
 * Every gameplay `KeyboardEvent.code` handled on the game surface, so the
 * browser does not scroll or submit. `Tab` and `Escape` are intentionally
 * excluded because focus traversal and cabinet pause handle them separately.
 */
export const GAME_CODES: ReadonlySet<string> = new Set([
  ...FRED_ACTIONS.names.flatMap((name) =>
    actionKeyCodes(FRED_ACTIONS.actions[name])
  ),
  ...ABBI_ACTIONS.names.flatMap((name) =>
    actionKeyCodes(ABBI_ACTIONS.actions[name])
  ),
]);
