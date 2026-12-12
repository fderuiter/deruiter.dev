/**
 * Pure frame construction for For Better or Bulk (#3449, ADR 0060).
 *
 * Maps resolved per-player actions into a simulation `Frame` without touching
 * DOM events or raw keyboard codes. In co-op, Fred and Abbi act independently;
 * in solo, both players' actions merge onto the active person and the partner
 * is marked for solo assist.
 */

import { clamp } from "@/lib/game-utils";
import type {
  ControlMode,
  Frame,
  PlayerActionState,
  PlayerId,
  PlayerInput,
  PresenceDecision,
} from "../types";
import { IDLE_INPUT } from "./sim";

function clampAxis(value: number): number {
  const clamped = clamp(Math.trunc(value), -1, 1);
  return clamped === 0 ? 0 : clamped;
}

function toPlayerInput(action: PlayerActionState): PlayerInput {
  return {
    moveX: clampAxis(action.moveX),
    moveY: clampAxis(action.moveY),
    interact: action.interactPressed,
    interactHeld: action.interactHeld,
    work: action.workHeld,
  };
}

function mergeSoloActions(
  fred: PlayerActionState,
  abbi: PlayerActionState
): PlayerInput {
  return {
    moveX: clampAxis(clampAxis(fred.moveX) + clampAxis(abbi.moveX)),
    moveY: clampAxis(clampAxis(fred.moveY) + clampAxis(abbi.moveY)),
    interact: fred.interactPressed || abbi.interactPressed,
    interactHeld: fred.interactHeld || abbi.interactHeld,
    work: fred.workHeld || abbi.workHeld,
  };
}

/**
 * Builds one simulation frame from resolved per-player actions.
 *
 * In `"coop"` mode, Fred and Abbi keep independent inputs and no player is
 * marked `assisted`. In `"solo"` mode, both players' actions merge onto
 * `active` (with `moveX` and `moveY` clamped to `-1`, `0`, or `1`), the
 * partner receives `IDLE_INPUT`, and `assisted` is set to the partner.
 *
 * @param actions - Resolved per-player action states for Fred and Abbi.
 * @param mode - Solo or co-op control mode.
 * @param active - Active player in solo mode (ignored in co-op).
 * @param decision - Optional brothers' text decision for this tick.
 * @returns A pure simulation frame.
 */
export function buildFrame(
  actions: Readonly<Record<PlayerId, PlayerActionState>>,
  mode: ControlMode,
  active: PlayerId,
  decision?: PresenceDecision
): Frame {
  let inputs: Record<PlayerId, PlayerInput>;
  let assisted: PlayerId | undefined;
  if (mode === "coop") {
    inputs = {
      fred: toPlayerInput(actions.fred),
      abbi: toPlayerInput(actions.abbi),
    };
  } else {
    const input = mergeSoloActions(actions.fred, actions.abbi);
    inputs =
      active === "fred"
        ? { fred: input, abbi: IDLE_INPUT }
        : { fred: IDLE_INPUT, abbi: input };
    assisted = active === "fred" ? "abbi" : "fred";
  }
  return {
    inputs,
    ...(assisted ? { assisted } : {}),
    ...(decision ? { decision } : {}),
  };
}
