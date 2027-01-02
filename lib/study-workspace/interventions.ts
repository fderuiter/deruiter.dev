/**
 * Study Workspace: study intervention projection, authoring edits, and
 * intervention controlled terminology slices.
 *
 * Depth-2 entry point for Interventions UI without pulling reference USDM JSON
 * payloads or unrelated workspace slices.
 */
export {
  addStudyIntervention,
  assignStudyIntervention,
  projectStudyInterventions,
  removeStudyIntervention,
  unassignStudyIntervention,
  updateStudyIntervention,
  type NewStudyIntervention,
  type StudyInterventionChanges,
} from "./internal/interventions";
export {
  STUDY_INTERVENTION_ROLES,
  STUDY_INTERVENTION_TYPES,
} from "./internal/design-terms";
