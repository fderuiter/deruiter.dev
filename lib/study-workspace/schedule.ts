/**
 * Study Workspace: Schedule of Activities projection, authoring edits, and
 * encounter type controlled terminology.
 *
 * Depth-2 entry point for the Schedule tab without pulling reference USDM JSON
 * payloads or unrelated workspace slices.
 */
export {
  addStudyActivity,
  addStudyEncounter,
  moveStudyActivity,
  moveStudyEncounter,
  projectStudySchedule,
  removeStudyActivity,
  removeStudyEncounter,
  renameStudyActivity,
  renameStudyEncounter,
  setStudyScheduledActivityBlock,
  toggleStudyScheduledActivity,
  updateStudyEncounterTiming,
  type NewStudyActivityInput,
  type NewStudyEncounterInput,
  type StudyEncounterTimingInput,
} from "./internal/schedule";
export { STUDY_ENCOUNTER_TYPES } from "./internal/design-terms";
