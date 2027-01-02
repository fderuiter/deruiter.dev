/**
 * Study Workspace: reversible edit and RFC 6902 patch primitives.
 *
 * Depth-2 entry point exposing study edit creation, application, undo/redo,
 * and patch helpers without pulling reference USDM JSON payloads.
 */
export {
  StudyPatchError,
  applyStudyEdit,
  applyStudyPatch,
  applyStudyPayloadPatch,
  createStudyEdit,
  createStudyPayloadEdit,
  emptyStudyEditHistory,
  redoStudyEdit,
  undoStudyEdit,
  type StudyEditResult,
} from "./internal/ops";
