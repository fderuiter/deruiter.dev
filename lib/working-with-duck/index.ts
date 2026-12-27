/**
 * Working With Duck's public surface (#3492): the deterministic engine, the
 * action map and the guided tutorial (#3453). Everything under `internal/` is
 * private to this folder.
 */
export * from "./internal/engine";
export * from "./internal/actions";
export {
  TUTORIAL_WORK_CAP,
  WORKING_WITH_DUCK_TUTORIAL,
  WORKING_WITH_DUCK_TUTORIAL_SIGNALS,
  duckTutorialSignals,
  holdTutorialMeters,
} from "./tutorial";
