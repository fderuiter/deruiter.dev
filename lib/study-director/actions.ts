import {
  controlsFromActions,
  defineActions,
  type ActionName,
  type CabinetControl,
} from "@/lib/arcade";

/**
 * Everything the player can do in Study Director (ADR 0054, ADR 0062).
 * The cabinet's control list derives from this action map.
 */
export const STUDY_DIRECTOR_ACTIONS = defineActions(
  {
    "walk-up": {
      kind: "hold",
      keys: ["KeyW", "ArrowUp"],
      label: "Walk up",
      onControls: true,
      group: "walk",
    },
    "walk-down": {
      kind: "hold",
      keys: ["KeyS", "ArrowDown"],
      label: "Walk down",
      onControls: true,
      group: "walk",
    },
    "walk-left": {
      kind: "hold",
      keys: ["KeyA", "ArrowLeft"],
      label: "Walk left",
      onControls: true,
      group: "walk",
    },
    "walk-right": {
      kind: "hold",
      keys: ["KeyD", "ArrowRight"],
      label: "Walk right",
      onControls: true,
      group: "walk",
    },
    interact: {
      kind: "press",
      keys: ["KeyE"],
      label: "Use / Talk / End day",
      onControls: true,
    },
    "check-in": {
      kind: "press",
      keys: ["KeyF"],
      label: "Ask yourself how you are",
      onControls: true,
    },
    "choose-1": {
      kind: "press",
      keys: ["Digit1"],
      label: "Choose option 1",
      onControls: true,
      group: "choose",
    },
    "choose-2": {
      kind: "press",
      keys: ["Digit2"],
      label: "Choose option 2",
      onControls: true,
      group: "choose",
    },
    "choose-3": {
      kind: "press",
      keys: ["Digit3"],
      label: "Choose option 3",
      onControls: true,
      group: "choose",
    },
    "choose-4": {
      kind: "press",
      keys: ["Digit4"],
      label: "Choose option 4",
      onControls: true,
      group: "choose",
    },
    "choose-5": {
      kind: "press",
      keys: ["Digit5"],
      label: "Choose option 5",
      onControls: true,
      group: "choose",
    },
    "skip-quiet": {
      kind: "press",
      keys: ["KeyN"],
      label: "Skip to next message",
      onControls: true,
    },
  },
  {
    groups: {
      walk: { label: "Walk the office" },
      choose: { label: "Choose a desk option" },
    },
  }
);

/** One action name from {@link STUDY_DIRECTOR_ACTIONS}. */
export type StudyDirectorActionName = ActionName<typeof STUDY_DIRECTOR_ACTIONS>;

/** Cabinet controls generated from {@link STUDY_DIRECTOR_ACTIONS}. */
export const STUDY_DIRECTOR_CONTROLS: readonly CabinetControl[] =
  controlsFromActions(STUDY_DIRECTOR_ACTIONS, [
    "walk",
    "interact",
    "check-in",
    "choose",
    "skip-quiet",
  ]);
