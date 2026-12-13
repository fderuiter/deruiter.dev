import {
  controlsFromActions,
  defineActions,
  type CabinetControl,
} from "@/lib/arcade";

/**
 * The two input contexts of Monkey C Mayhem (#3444): `run` while playing,
 * paused, idle or viewing a run result; `plan` while a Training Plan face
 * (Morning Report, map, gear bag or Recovery Hut) is showing.
 */
export type MonkeyCInputContext = "run" | "plan";

/**
 * Shared two-context action map for Monkey C Mayhem (#3444).
 *
 * Kept framework-free (no React or DOM imports) so both `useMonkeyCSession`
 * and `lib/arcade/manuals/garmin-watch.ts` can import it with zero circular
 * dependencies. `KeyF` is intentionally left unbound so `PlayCabinet` keeps
 * F-for-fullscreen enabled (#2122), and `Escape` sets `yieldsToCabinet: true`
 * so `findActionConflicts` reports zero conflicts against `CABINET_KEYS`.
 */
export const MONKEY_C_ACTIONS = defineActions(
  {
    "start-stop": {
      kind: "press",
      keys: ["Enter", "NumpadEnter"],
      label: "Start / Pause",
      touchLabel: "Tap START",
      context: "run",
      preventDefault: true,
      group: "start-pause",
    },
    pause: {
      kind: "press",
      keys: ["KeyP"],
      label: "Pause",
      touchLabel: "Tap START",
      context: "run",
      match: "key",
      preventDefault: true,
      onControls: true,
      group: "start-pause",
    },
    escape: {
      kind: "press",
      keys: ["Escape"],
      label: "Pause",
      touchLabel: "Tap START",
      context: "run",
      yieldsToCabinet: true,
      onControls: true,
      group: "start-pause",
    },
    jump: {
      kind: "hold",
      keys: ["ArrowUp", "Space"],
      label: "Jump",
      touchLabel: "Tap / Hold Jump",
      context: "run",
      preventDefault: true,
      group: "jump",
    },
    sprint: {
      kind: "hold",
      keys: ["ArrowRight"],
      label: "Sprint",
      touchLabel: "Hold Sprint",
      context: "run",
      preventDefault: true,
      onControls: true,
      group: "pace",
    },
    jog: {
      kind: "hold",
      keys: ["ArrowLeft"],
      label: "Jog",
      touchLabel: "Hold Jog",
      context: "run",
      preventDefault: true,
      onControls: true,
      group: "pace",
    },
    action: {
      kind: "press",
      keys: ["KeyX"],
      label: "Heat Bolt / Cape Spin",
      touchLabel: "Tap Action",
      context: "run",
      match: "key",
      preventDefault: true,
      onControls: true,
      group: "action",
    },
    down: {
      kind: "press",
      keys: ["ArrowDown"],
      label: "Enter a Water Station / Slam",
      touchLabel: "Tap Down",
      context: "run",
      preventDefault: true,
      onControls: true,
      group: "down",
    },
    gc: {
      kind: "press",
      keys: ["Backspace", "KeyG"],
      label: "Force GC / Restart Race",
      touchLabel: "Tap BACK",
      context: "run",
      match: "key",
      preventDefault: true,
      onControls: true,
      group: "gc",
    },
    backlight: {
      kind: "press",
      keys: ["KeyL"],
      label: "Backlight",
      touchLabel: "Tap LIGHT",
      context: "run",
      match: "key",
      preventDefault: true,
      onControls: true,
      group: "backlight",
    },
    "wipe-fog": {
      kind: "press",
      keys: ["KeyW"],
      label: "Wipe Fog",
      touchLabel: "Drag Across Screen",
      context: "run",
      match: "key",
      preventDefault: true,
      onControls: true,
      group: "wipe-fog",
    },
    "plan-up": {
      kind: "press",
      keys: ["ArrowUp"],
      label: "Previous workout",
      touchLabel: "Tap UP / DOWN",
      context: "plan",
      preventDefault: true,
      onControls: true,
      group: "plan",
    },
    "plan-down": {
      kind: "press",
      keys: ["ArrowDown"],
      label: "Next workout",
      touchLabel: "Tap UP / DOWN",
      context: "plan",
      preventDefault: true,
      onControls: true,
      group: "plan",
    },
    "plan-left": {
      kind: "press",
      keys: ["ArrowLeft"],
      label: "Previous day",
      touchLabel: "Tap UP / DOWN",
      context: "plan",
      preventDefault: true,
      onControls: true,
      group: "plan",
    },
    "plan-right": {
      kind: "press",
      keys: ["ArrowRight"],
      label: "Next day",
      touchLabel: "Tap UP / DOWN",
      context: "plan",
      preventDefault: true,
      onControls: true,
      group: "plan",
    },
    "plan-select": {
      kind: "press",
      keys: ["Space", "Enter", "NumpadEnter"],
      label: "Select workout",
      touchLabel: "Tap START",
      context: "plan",
      preventDefault: true,
      group: "plan",
    },
    "plan-back": {
      kind: "press",
      keys: ["Escape", "Backspace"],
      label: "Back",
      touchLabel: "Tap BACK",
      context: "plan",
      yieldsToCabinet: true,
      preventDefault: true,
      onControls: true,
      group: "plan",
    },
    "plan-bag": {
      kind: "press",
      keys: ["KeyX"],
      label: "Gear Bag",
      touchLabel: "Tap Bag",
      context: "plan",
      match: "key",
      preventDefault: true,
      onControls: true,
      group: "plan",
    },
  },
  {
    groups: {
      "start-pause": { label: "Start / Pause" },
      jump: { label: "Jump (hold = higher)" },
      pace: { label: "Sprint / Jog" },
      action: { label: "Heat Bolt / Cape Spin" },
      down: { label: "Enter a Water Station / Slam" },
      gc: { label: "Force GC / Restart Race" },
      backlight: { label: "Backlight" },
      "wipe-fog": { label: "Wipe Fog (Dev Mode)" },
      plan: {
        label: "Training Plan Map",
        keyLabel: "Arrows / Space / Enter / X / Esc",
      },
    },
  }
);

/**
 * The cabinet's control list, generated from {@link MONKEY_C_ACTIONS}.
 */
export const MONKEY_C_CONTROLS: readonly CabinetControl[] = controlsFromActions(
  MONKEY_C_ACTIONS,
  [
    "start-pause",
    "jump",
    "pace",
    "action",
    "down",
    "gc",
    "backlight",
    "wipe-fog",
  ]
);
