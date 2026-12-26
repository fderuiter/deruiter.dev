/**
 * Trial & Error: Biostat Ops — public tutorial leaf entrypoint.
 *
 * Re-exports the cabinet tutorial script without pulling in the game engine
 * barrel, keeping `internal/` private under ADR 0046.
 */
export { TRIAL_AND_ERROR_TUTORIAL } from "./internal/tutorial";
