/**
 * Study Director: "Everything Is Fine" — public domain API.
 *
 * A clinical study management simulator. The core is pure and deterministic:
 * the same seed and the same decisions always replay to the same study.
 * React components are thin adapters over it. Internals under `internal/`
 * are private (ADR 0054).
 */
export * from "./types";
export {
  AUDIT_ATTENTION,
  AUDIT_WINDOW_DAYS,
  ATTENTION_PER_DAY,
  DOCUMENTATION_ATTENTION,
  EVENT_CALENDAR_DAYS,
  RESCUE_SLIP_DAYS,
  advanceDay,
  applyDifficulty,
  applyEffects,
  auditSite,
  calendarScale,
  computeMeters,
  createStudy,
  dashboard,
  dataManagerCapacity,
  phaseForDay,
  projectedFinishDay,
  reportedSite,
  resolveDecision,
  routineLoad,
  scaleDays,
  siteVisibility,
  studyLength,
  totalOpenQueries,
} from "./internal/model";
export {
  STUDY_24_081,
  STUDY_24_081_SHORT,
  STUDY_24_081_SHORT_SITES,
  STUDY_24_081_SITES,
  STUDY_24_081_TEAM,
  studyPreset,
} from "./presets";
export { STUDY_EVENTS } from "./internal/events-data";
export {
  DAY_ONE_OPENERS,
  DECK_KEEP_SHARE,
  WILDCARDS_PER_RUN,
  beginStudy,
  deckDay,
  documentDecision,
  drawDeck,
  endDay,
  eventDay,
  getEvent,
  inbox,
  readDeck,
  resolveEvent,
  scheduleWildcards,
  type DeckOptions,
} from "./internal/events";
export {
  classifyProfile,
  evaluate,
  finalizeStudy,
  inspectionReadiness,
  lockDatabase,
  runInspection,
} from "./internal/endgame";
export * from "./export";
export * from "./scenario";
export * from "./tutorial";
export {
  STUDY_DIRECTOR_ACTIONS,
  STUDY_DIRECTOR_CONTROLS,
  type StudyDirectorActionName,
} from "./actions";
