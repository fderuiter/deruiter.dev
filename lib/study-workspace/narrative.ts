/**
 * Study Workspace: narrative projection (objectives, endpoints, eligibility
 * criteria, population), authoring edits, and narrative controlled terminology.
 *
 * Depth-2 entry point for the Narrative tab and population card without
 * pulling reference USDM JSON payloads or unrelated workspace slices.
 */
export {
  addStudyCriterion,
  addStudyEndpoint,
  addStudyObjective,
  moveStudyCriterion,
  moveStudyEndpoint,
  moveStudyObjective,
  projectStudyNarrative,
  removeStudyCriterion,
  removeStudyEndpoint,
  removeStudyObjective,
  updateStudyCriterion,
  updateStudyEndpoint,
  updateStudyObjective,
  updateStudyPopulation,
  type NewStudyCriterionInput,
  type NewStudyEndpointInput,
  type NewStudyObjectiveInput,
  type StudyCriterionChanges,
  type StudyEndpointChanges,
  type StudyObjectiveChanges,
} from "./internal/narrative";
export {
  STUDY_AGE_UNITS,
  STUDY_CRITERION_CATEGORIES,
  STUDY_ENDPOINT_LEVELS,
  STUDY_OBJECTIVE_LEVELS,
  STUDY_SEX_TYPES,
} from "./internal/design-terms";
