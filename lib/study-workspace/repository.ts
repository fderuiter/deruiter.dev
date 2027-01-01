/**
 * Study Workspace: focused browser repository primitives.
 *
 * Depth-2 entry point exposing IndexedDB/memory storage, BroadcastChannel
 * sync, summary projection, conflict errors, and workspace serialization
 * without pulling reference USDM JSON payloads or authoring/IO modules.
 */
export {
  STUDY_REPOSITORY_DB_NAME,
  STUDY_REPOSITORY_DB_VERSION,
  StudyRepositoryStoreError,
  openStudyRepositoryStore,
} from "./internal/repository-idb";
export { createMemoryStudyRepositoryStore } from "./internal/repository-memory";
export {
  buildSeedRepositoryRecord,
  describeStudyWorkspace,
  summarizeStudyRepositoryRecord,
} from "./internal/repository-meta";
export {
  STUDY_REPOSITORY_CHANNEL_NAME,
  openStudyRepositorySync,
} from "./internal/repository-sync";
export {
  StudyWorkspaceConflictError,
  openStudyWorkspace,
  serializeStudyWorkspace,
} from "./internal/revision";
