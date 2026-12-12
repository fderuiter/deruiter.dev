import {
  actionKeyCodes,
  codeForKeyEvent,
  controlsFromActions,
  defineActions,
  isTextEntryTarget,
  type ActionName,
  type CabinetControl,
} from "@/lib/arcade";

/**
 * Unified action map for Quasi-Perfect Puzzler (#3442, ADR 0062).
 *
 * Distinct contexts (`"board"`, `"mod"`, `"mod-shift"`) keep `KeyZ` conflict-free
 * across Undo (`Ctrl/Cmd+Z`) and Redo (`Ctrl/Cmd+Shift+Z`) while generating the
 * `PlayCabinet` controls list from the same source of truth.
 */
export const QUASI_PUZZLER_ACTIONS = defineActions(
  {
    "apply-tactic": {
      kind: "pointer",
      keyLabel: "Click / Drag",
      label: "Apply Tactic",
      touchLabel: "Tap / Drag",
      group: "apply",
    },
    undo: {
      kind: "press",
      keys: ["KeyZ"],
      keyLabel: "Ctrl/⌘ + Z",
      label: "Undo",
      context: "mod",
      preventDefault: true,
      group: "history",
    },
    redo: {
      kind: "press",
      keys: ["KeyY"],
      keyLabel: "Ctrl/⌘ + Y",
      label: "Redo",
      context: "mod",
      preventDefault: true,
      group: "history",
    },
    "redo-shift": {
      kind: "press",
      keys: ["KeyZ"],
      keyLabel: "Ctrl/⌘ + Shift + Z",
      label: "Redo",
      context: "mod-shift",
      preventDefault: true,
      group: "history",
    },
    reset: {
      kind: "press",
      keys: ["KeyR"],
      label: "Reset Level",
      context: "board",
      preventDefault: true,
      group: "level",
    },
    "toggle-mode": {
      kind: "press",
      keys: ["KeyM"],
      label: "Switch Mode",
      context: "board",
      preventDefault: true,
      group: "level",
    },
    "toggle-hints": {
      kind: "press",
      keys: ["KeyH"],
      label: "Hints",
      context: "board",
      preventDefault: true,
      group: "panels",
    },
    "toggle-ide": {
      kind: "press",
      keys: ["KeyC"],
      label: "IDE",
      context: "board",
      preventDefault: true,
      group: "panels",
    },
    "toggle-briefing": {
      kind: "press",
      keys: ["KeyB"],
      label: "Brief",
      context: "board",
      preventDefault: true,
      group: "panels",
    },
    "toggle-level-map": {
      kind: "press",
      keys: ["KeyL"],
      label: "Level Map",
      context: "board",
      preventDefault: true,
      group: "panels",
    },
    "arm-tactic-1": {
      kind: "press",
      keys: ["Digit1"],
      label: "Arm tactic 1",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-2": {
      kind: "press",
      keys: ["Digit2"],
      label: "Arm tactic 2",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-3": {
      kind: "press",
      keys: ["Digit3"],
      label: "Arm tactic 3",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-4": {
      kind: "press",
      keys: ["Digit4"],
      label: "Arm tactic 4",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-5": {
      kind: "press",
      keys: ["Digit5"],
      label: "Arm tactic 5",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-6": {
      kind: "press",
      keys: ["Digit6"],
      label: "Arm tactic 6",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-7": {
      kind: "press",
      keys: ["Digit7"],
      label: "Arm tactic 7",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "arm-tactic-8": {
      kind: "press",
      keys: ["Digit8"],
      label: "Arm tactic 8",
      context: "board",
      preventDefault: true,
      group: "tactics",
    },
    "admit-sorry": {
      kind: "pointer",
      keyLabel: "sorry",
      label: "Admit Goal",
      touchLabel: "Tap sorry",
      group: "sorry",
    },
  },
  {
    groups: {
      history: {
        keyLabel: "Ctrl/⌘ + Z / Y",
        label: "Undo / Redo",
      },
      tactics: {
        keyLabel: "1–8",
        label: "Arm Tactic",
      },
    },
  }
);

/** One named action of {@link QUASI_PUZZLER_ACTIONS}. */
export type QuasiPuzzlerActionName = ActionName<typeof QUASI_PUZZLER_ACTIONS>;

/** PlayCabinet control rows generated from {@link QUASI_PUZZLER_ACTIONS}. */
export const QUASI_PUZZLER_CONTROLS: readonly CabinetControl[] =
  controlsFromActions(QUASI_PUZZLER_ACTIONS);

/** Targets that own keyboard shortcuts: text entry fields, selects, and open dialogs. */
const BLOCKED_TARGET_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [role='dialog']";

const CONTEXT_CODE_TO_ACTION: ReadonlyMap<string, QuasiPuzzlerActionName> =
  (() => {
    const map = new Map<string, QuasiPuzzlerActionName>();
    for (const name of QUASI_PUZZLER_ACTIONS.names) {
      const definition = QUASI_PUZZLER_ACTIONS.actions[name];
      if (definition.kind === "pointer") continue;
      const context = definition.context ?? "board";
      for (const code of actionKeyCodes(definition)) {
        map.set(`${context}:${code}`, name);
      }
    }
    return map;
  })();

interface QuasiKeyEventLike {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly target?: EventTarget | null;
  readonly isComposing?: boolean;
}

/**
 * Resolves a keyboard event to its semantic Quasi-Perfect Puzzler action using
 * {@link QUASI_PUZZLER_ACTIONS}.
 *
 * Ignores IME composition, `Alt` combinations, text inputs, `select`,
 * `contenteditable`, and `[role="dialog"]` targets, and falls back to
 * {@link codeForKeyEvent} for synthetic events that omit `event.code`.
 */
export function resolveQuasiKeyAction(
  event: QuasiKeyEventLike
): QuasiPuzzlerActionName | null {
  if (event.isComposing || event.altKey) return null;

  const target = event.target ?? null;
  if (isTextEntryTarget(target)) return null;
  if (
    typeof Element !== "undefined" &&
    target instanceof Element &&
    target.closest(BLOCKED_TARGET_SELECTOR)
  ) {
    return null;
  }

  const code = codeForKeyEvent({
    code: event.code ?? "",
    key: event.key ?? "",
  });
  if (!code) return null;

  const hasMod = Boolean(event.ctrlKey || event.metaKey);
  if (hasMod) {
    const context = event.shiftKey ? "mod-shift" : "mod";
    return CONTEXT_CODE_TO_ACTION.get(`${context}:${code}`) ?? null;
  }

  // Ignore shifted symbol presses on the number row (e.g. Shift+1 -> "!")
  // while keeping AZERTY Shift+1 ("1") and unshifted digits working.
  if (
    code.startsWith("Digit") &&
    event.shiftKey &&
    !/^[1-8]$/.test(event.key)
  ) {
    return null;
  }

  return CONTEXT_CODE_TO_ACTION.get(`board:${code}`) ?? null;
}
