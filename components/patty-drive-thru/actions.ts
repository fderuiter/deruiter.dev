import {
  actionKeyCodes,
  codeForKeyEvent,
  defineActions,
  type ActionName,
} from "@/lib/arcade";

/**
 * Unified input action map for Patty's Drive-Thru (#3448, ADR 0062).
 *
 * Keyboard handling in `PattyDriveThruGame`, look/turn resolution in
 * `usePattySession`, and the 10 `PlayCabinet` control rows in
 * `PattyDriveThruClient` all derive from this single source of truth. `KeyF`
 * stays unbound so `PlayCabinet` fullscreen remains active.
 */
export const PATTY_ACTIONS = defineActions(
  {
    "turn-left": {
      kind: "hold",
      keys: ["KeyA", "ArrowLeft"],
      label: "Turn left",
      touchLabel: "Hold Turn left",
      preventDefault: true,
      group: "turn",
    },
    "turn-right": {
      kind: "hold",
      keys: ["KeyD", "ArrowRight"],
      label: "Turn right",
      touchLabel: "Hold Turn right",
      preventDefault: true,
      group: "turn",
    },
    look: {
      kind: "pointer",
      label: "Look around",
      keyLabel: "Drag",
      touchLabel: "Drag the booth",
      group: "turn",
    },
    "open-register": {
      kind: "press",
      keys: ["Enter", "Tab"],
      keyLabel: "Enter or Tab",
      label: "Use the register",
      touchLabel: "Tap Register",
      preventDefault: true,
      group: "register",
    },
    wipe: {
      kind: "press",
      keys: ["KeyW"],
      label: "Wipe the counter",
      touchLabel: "Tap Wipe",
      preventDefault: true,
      group: "wipe",
    },
    "pick-order": {
      kind: "press",
      keys: [
        "Digit1",
        "Digit2",
        "Digit3",
        "Digit4",
        "Digit5",
        "Digit6",
        "Digit7",
        "Digit8",
        "Digit9",
      ],
      keyLabel: "1 - 6",
      label: "Pick an order",
      preventDefault: true,
      group: "pick-order",
    },
    bump: {
      kind: "press",
      keys: ["KeyB"],
      label: "Bump the order",
      preventDefault: true,
      group: "bump",
    },
    "reenter-drink": {
      kind: "press",
      keys: ["KeyR"],
      label: "Re-enter a dropped drink",
      preventDefault: true,
      group: "reenter-drink",
    },
    "flag-coworker": {
      kind: "press",
      keys: ["KeyC"],
      label: "Flag a coworker for coffee",
      preventDefault: true,
      group: "flag-coworker",
    },
    "dilemma-first": {
      kind: "press",
      keys: ["KeyQ"],
      label: "Answer dilemma (option 1)",
      preventDefault: true,
      group: "dilemma",
    },
    "dilemma-second": {
      kind: "press",
      keys: ["KeyE"],
      label: "Answer dilemma (option 2)",
      preventDefault: true,
      group: "dilemma",
    },
    pause: {
      kind: "press",
      keys: ["KeyP"],
      label: "Pause",
      touchLabel: "Tap Pause",
      preventDefault: true,
      group: "pause",
    },
    "step-back": {
      kind: "press",
      keys: ["Escape"],
      label: "Step back from the register",
      preventDefault: true,
      yieldsToCabinet: true,
      group: "step-back",
    },
    "register-back": {
      kind: "press",
      keys: ["Backspace"],
      label: "Step back in register",
      preventDefault: true,
    },
    "register-home": {
      kind: "press",
      keys: ["Home"],
      label: "Return to register home",
      preventDefault: true,
    },
  },
  {
    groups: {
      turn: { keyLabel: "A D or ← →", label: "Turn" },
      dilemma: { keyLabel: "Q / E", label: "Answer a dilemma" },
    },
  }
);

/** One named action of {@link PATTY_ACTIONS}. */
type PattyActionName = ActionName<typeof PATTY_ACTIONS>;

/** Physical `KeyboardEvent.code` lookup built from {@link PATTY_ACTIONS}. */
const CODE_TO_ACTION: ReadonlyMap<string, PattyActionName> = new Map(
  PATTY_ACTIONS.names.flatMap((name) =>
    actionKeyCodes(PATTY_ACTIONS.actions[name]).map(
      (code) => [code, name] as const
    )
  )
);

const TURN_LEFT_CODES: ReadonlySet<string> = new Set(
  actionKeyCodes(PATTY_ACTIONS.actions["turn-left"])
);
const TURN_RIGHT_CODES: ReadonlySet<string> = new Set(
  actionKeyCodes(PATTY_ACTIONS.actions["turn-right"])
);

const DIGIT_CODE_RE = /^Digit([1-9])$/;

/** A keyboard event resolved to a {@link PATTY_ACTIONS} entry and its physical code. */
interface ResolvedPattyKey {
  readonly action: PattyActionName;
  readonly code: string;
}

/**
 * Resolves a keyboard event to its named Patty's Drive-Thru action using
 * {@link PATTY_ACTIONS}. Modifier shortcuts (`Ctrl`, `Meta`, `Alt`) and
 * shifted non-digit symbol keys (such as `Shift+1` -> `!`) return `null`.
 */
export function resolvePattyKeyAction(
  event: Pick<
    KeyboardEvent,
    "code" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >
): ResolvedPattyKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const code = codeForKeyEvent({ key: event.key, code: event.code ?? "" });
  if (!code) return null;
  if (
    event.shiftKey &&
    DIGIT_CODE_RE.test(code) &&
    !/^[1-9]$/.test(event.key ?? "")
  ) {
    return null;
  }
  const action = CODE_TO_ACTION.get(code);
  if (!action) return null;
  return { action, code };
}

/**
 * Returns the horizontal head-turn direction (`1` left, `-1` right, `0` still
 * or cancelled) from the set of held physical key codes and touch tokens.
 */
export function getPattyTurnDirection(
  held: ReadonlySet<string>,
  touchTokens: { readonly left: string; readonly right: string }
): -1 | 0 | 1 {
  let left = 0;
  let right = 0;
  for (const key of held) {
    if (key === touchTokens.left || TURN_LEFT_CODES.has(key)) left = 1;
    if (key === touchTokens.right || TURN_RIGHT_CODES.has(key)) right = 1;
  }
  return (left - right) as -1 | 0 | 1;
}
