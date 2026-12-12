/**
 * Keyboard mapping for For Better or Bulk (ADR 0060). Keys are read by
 * `KeyboardEvent.code`, so the layout stays put whatever the keyboard
 * language. In co-op Fred has WASD with E and F and Abbi has the arrows with
 * Enter and Shift; solo play takes either set for whoever is active, and Tab
 * swaps.
 */

import { actionKeyCodes, type ActionMap } from "@/lib/arcade";
import type {
  ControlMode,
  PlayerActionState,
  PlayerId,
} from "@/lib/for-better-or-bulk";
import { ABBI_ACTIONS, FRED_ACTIONS, GAME_CODES } from "./actions";

export { GAME_CODES };
export type { ControlMode };

interface CompiledPlayerBindings {
  readonly up: readonly string[];
  readonly down: readonly string[];
  readonly left: readonly string[];
  readonly right: readonly string[];
  readonly interact: readonly string[];
  readonly work: readonly string[];
}

function compileBindings(
  map: ActionMap<"move" | "interact" | "work">
): CompiledPlayerBindings {
  const move = map.actions.move;
  if (move.kind !== "axis2d") {
    throw new Error("Expected axis2d move action");
  }
  return {
    up: move.keys.up,
    down: move.keys.down,
    left: move.keys.left,
    right: move.keys.right,
    interact: actionKeyCodes(map.actions.interact),
    work: actionKeyCodes(map.actions.work),
  };
}

const FRED_BINDINGS = compileBindings(FRED_ACTIONS);
const ABBI_BINDINGS = compileBindings(ABBI_ACTIONS);

function anyCode(codes: readonly string[], set: ReadonlySet<string>): boolean {
  return codes.some((code) => set.has(code));
}

function resolveForBindings(
  bindings: CompiledPlayerBindings,
  down: ReadonlySet<string>,
  pressed: ReadonlySet<string>
): PlayerActionState {
  const moveX =
    (anyCode(bindings.right, down) ? 1 : 0) -
    (anyCode(bindings.left, down) ? 1 : 0);
  const moveY =
    (anyCode(bindings.down, down) ? 1 : 0) -
    (anyCode(bindings.up, down) ? 1 : 0);
  return {
    moveX,
    moveY,
    interactPressed: anyCode(bindings.interact, pressed),
    interactHeld: anyCode(bindings.interact, down),
    workHeld: anyCode(bindings.work, down),
  };
}

/**
 * Resolves raw keyboard/touch code sets into per-player action states.
 *
 * Interact fires once per press (`pressed`) and is also flagged as held while
 * it is down (a floor drop needs the hold); movement and work count a tapped
 * key (`tapped`) as held for that step.
 */
export function resolvePlayerActions(
  held: ReadonlySet<string>,
  tapped: ReadonlySet<string>,
  pressed: ReadonlySet<string>
): Record<PlayerId, PlayerActionState> {
  const down = new Set([...held, ...tapped]);
  return {
    fred: resolveForBindings(FRED_BINDINGS, down, pressed),
    abbi: resolveForBindings(ABBI_BINDINGS, down, pressed),
  };
}
