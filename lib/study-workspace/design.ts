/**
 * Study Workspace: design grid projection, metadata/arm/epoch/element edits,
 * and design controlled terminology slices.
 *
 * Depth-2 entry point for the Design tab without pulling reference USDM JSON
 * payloads or unrelated workspace slices.
 */
export {
  StudyDesignError,
  projectStudyDesignGrid,
} from "./internal/design-grid";
export {
  addStudyArm,
  addStudyElement,
  addStudyEpoch,
  moveStudyArm,
  moveStudyElement,
  moveStudyEpoch,
  projectStudyMetadata,
  removeStudyArm,
  removeStudyElement,
  removeStudyEpoch,
  renameStudyArm,
  renameStudyElement,
  renameStudyEpoch,
  updateStudyMetadata,
} from "./internal/design-ops";
export {
  DATA_GENERATED_WITHIN_STUDY,
  STUDY_ARM_TYPES,
  STUDY_BLINDING_SCHEMAS,
  STUDY_EPOCH_TYPES,
  STUDY_INTENT_TYPES,
  STUDY_PHASE_TYPES,
} from "./internal/design-terms";
