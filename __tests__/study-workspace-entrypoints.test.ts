import { describe, expect, it } from "vitest";
import * as barrel from "@/lib/study-workspace";
import * as io from "@/lib/study-workspace/io";
import * as repository from "@/lib/study-workspace/repository";

describe("lib/study-workspace depth-2 entry points", () => {
  it("exports repository store, sync, summary, and serialization primitives matching the barrel", () => {
    expect(repository.STUDY_REPOSITORY_DB_NAME).toBe(
      barrel.STUDY_REPOSITORY_DB_NAME
    );
    expect(repository.STUDY_REPOSITORY_DB_VERSION).toBe(
      barrel.STUDY_REPOSITORY_DB_VERSION
    );
    expect(repository.StudyRepositoryStoreError).toBe(
      barrel.StudyRepositoryStoreError
    );
    expect(repository.openStudyRepositoryStore).toBe(
      barrel.openStudyRepositoryStore
    );
    expect(repository.createMemoryStudyRepositoryStore).toBe(
      barrel.createMemoryStudyRepositoryStore
    );
    expect(repository.buildSeedRepositoryRecord).toBe(
      barrel.buildSeedRepositoryRecord
    );
    expect(repository.describeStudyWorkspace).toBe(
      barrel.describeStudyWorkspace
    );
    expect(repository.summarizeStudyRepositoryRecord).toBe(
      barrel.summarizeStudyRepositoryRecord
    );
    expect(repository.STUDY_REPOSITORY_CHANNEL_NAME).toBe(
      barrel.STUDY_REPOSITORY_CHANNEL_NAME
    );
    expect(repository.openStudyRepositorySync).toBe(
      barrel.openStudyRepositorySync
    );
    expect(repository.StudyWorkspaceConflictError).toBe(
      barrel.StudyWorkspaceConflictError
    );
    expect(repository.openStudyWorkspace).toBe(barrel.openStudyWorkspace);
    expect(repository.serializeStudyWorkspace).toBe(
      barrel.serializeStudyWorkspace
    );
  });

  it("exports import, export, blank creation, branching, and reconciliation helpers matching the barrel", () => {
    expect(io.importUsdmStudy).toBe(barrel.importUsdmStudy);
    expect(io.importStudyRepositoryFile).toBe(barrel.importStudyRepositoryFile);
    expect(io.exportValidatedStudyUsdm).toBe(barrel.exportValidatedStudyUsdm);
    expect(io.createBlankStudyWorkspace).toBe(barrel.createBlankStudyWorkspace);
    expect(io.branchStudyWorkspace).toBe(barrel.branchStudyWorkspace);
    expect(io.reconcileUsdmStudyRevision).toBe(
      barrel.reconcileUsdmStudyRevision
    );
  });
});
