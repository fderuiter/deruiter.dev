import { defineActions, type ActionName } from "@/lib/arcade";

/**
 * Shared arcade action map for Clinical Trial Chaos (#3447).
 *
 * `PlayCabinet` generates its control rows from this map via
 * `controlsFromActions(CLINICAL_CHAOS_ACTIONS)`, and `useClinicalChaosSession`
 * dispatches keyboard input through `useActionInput`.
 *
 * `KeyF` is intentionally left unbound so `PlayCabinet` keeps F-for-fullscreen
 * enabled (#2105). `Escape` sets `yieldsToCabinet: true` so `findActionConflicts`
 * reports zero conflicts against `CABINET_KEYS`.
 */
export const CLINICAL_CHAOS_ACTIONS = defineActions(
  {
    "next-step": {
      kind: "press",
      keys: ["Enter", "NumpadEnter"],
      label: "Next step (fix / route / sign)",
      preventDefault: true,
      group: "next-step",
    },
    "route-1": {
      kind: "press",
      keys: ["Digit1", "Numpad1"],
      label: "Station 1",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-2": {
      kind: "press",
      keys: ["Digit2", "Numpad2"],
      label: "Station 2",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-3": {
      kind: "press",
      keys: ["Digit3", "Numpad3"],
      label: "Station 3",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-4": {
      kind: "press",
      keys: ["Digit4", "Numpad4"],
      label: "Station 4",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-5": {
      kind: "press",
      keys: ["Digit5", "Numpad5"],
      label: "Station 5",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-6": {
      kind: "press",
      keys: ["Digit6", "Numpad6"],
      label: "Station 6",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-7": {
      kind: "press",
      keys: ["Digit7", "Numpad7"],
      label: "Station 7",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "route-8": {
      kind: "press",
      keys: ["Digit8", "Numpad8"],
      label: "Station 8",
      preventDefault: true,
      onControls: true,
      group: "route",
    },
    "lifeline-coffee": {
      kind: "press",
      keys: ["KeyQ"],
      label: "FDA Coffee Break",
      preventDefault: true,
      onControls: true,
      group: "lifelines",
    },
    "lifeline-clean": {
      kind: "press",
      keys: ["KeyW"],
      label: "Auto-Clean",
      preventDefault: true,
      onControls: true,
      group: "lifelines",
    },
    "lifeline-query": {
      kind: "press",
      keys: ["KeyE"],
      label: "Query Extension",
      preventDefault: true,
      onControls: true,
      group: "lifelines",
    },
    "lifeline-sign": {
      kind: "press",
      keys: ["KeyR"],
      label: "Fast-Sign",
      preventDefault: true,
      onControls: true,
      group: "lifelines",
    },
    "prev-subject": {
      kind: "press",
      keys: ["ArrowLeft"],
      label: "Previous subject",
      preventDefault: true,
      onControls: true,
      group: "subject",
    },
    "next-subject": {
      kind: "press",
      keys: ["ArrowRight"],
      label: "Next subject",
      preventDefault: true,
      onControls: true,
      group: "subject",
    },
    pause: {
      kind: "press",
      keys: ["KeyP"],
      match: "key",
      label: "Pause",
      preventDefault: true,
      onControls: true,
      group: "pause",
    },
    start: {
      kind: "press",
      keys: ["Space"],
      label: "Start shift",
      preventDefault: true,
    },
    cancel: {
      kind: "press",
      keys: ["Escape"],
      label: "Back / cancel",
      preventDefault: true,
      onControls: true,
      yieldsToCabinet: true,
    },
  },
  {
    groups: {
      route: { keyLabel: "1–8", label: "Pick answer / route to station" },
      lifelines: { keyLabel: "Q W E R", label: "Lifelines" },
      subject: { keyLabel: "← →", label: "Change subject" },
    },
  }
);

/** One action name of {@link CLINICAL_CHAOS_ACTIONS}. */
export type ClinicalChaosActionName = ActionName<typeof CLINICAL_CHAOS_ACTIONS>;
