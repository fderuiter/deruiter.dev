/**
 * Study Workspace: ICH E9(R1) analysis-intent projection (estimands, analysis
 * populations, intercurrent events), authoring edits, and strategy terms.
 *
 * Depth-2 entry point for the Analysis Intent tab without pulling reference
 * USDM JSON payloads or unrelated workspace slices.
 */
export {
  addStudyAnalysisPopulation,
  addStudyEstimand,
  addStudyIntercurrentEvent,
  moveStudyEstimand,
  moveStudyIntercurrentEvent,
  projectStudyAnalysisIntent,
  removeStudyAnalysisPopulation,
  removeStudyEstimand,
  removeStudyIntercurrentEvent,
  updateStudyAnalysisPopulation,
  updateStudyEstimand,
  updateStudyIntercurrentEvent,
  type NewStudyAnalysisPopulationInput,
  type NewStudyEstimandInput,
  type NewStudyIntercurrentEventInput,
  type StudyAnalysisPopulationChanges,
  type StudyEstimandChanges,
  type StudyIntercurrentEventChanges,
} from "./internal/analysis";
export { STUDY_INTERCURRENT_EVENT_STRATEGIES } from "./internal/design-terms";
