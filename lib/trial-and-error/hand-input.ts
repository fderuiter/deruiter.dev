/**
 * Trial & Error: Biostat Ops — public hand-input leaf entrypoint.
 *
 * Re-exports the pure hand keyboard/gesture intent helpers without pulling in
 * the full game engine barrel, keeping `internal/` private under ADR 0046.
 */
export {
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  SEAL_DRAG_TYPE,
  handActivationIntent,
  handDisplayOrder,
  handKeyIntent,
  pressTravelled,
  reorderTarget,
  type HandActivation,
  type HandInputContext,
  type HandIntent,
  type HandKeyInput,
} from "./internal/hand-input";
