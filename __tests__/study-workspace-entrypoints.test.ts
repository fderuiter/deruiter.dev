import { describe, expect, it } from "vitest";
import * as barrel from "@/lib/study-workspace";
import * as analysis from "@/lib/study-workspace/analysis";
import * as design from "@/lib/study-workspace/design";
import * as interventions from "@/lib/study-workspace/interventions";
import * as io from "@/lib/study-workspace/io";
import * as lens from "@/lib/study-workspace/lens";
import * as narrative from "@/lib/study-workspace/narrative";
import * as ops from "@/lib/study-workspace/ops";
import * as repository from "@/lib/study-workspace/repository";
import * as schedule from "@/lib/study-workspace/schedule";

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

  it("exports reversible edit and patch ops matching the barrel", () => {
    expect(ops.StudyPatchError).toBe(barrel.StudyPatchError);
    expect(ops.applyStudyEdit).toBe(barrel.applyStudyEdit);
    expect(ops.applyStudyPatch).toBe(barrel.applyStudyPatch);
    expect(ops.applyStudyPayloadPatch).toBe(barrel.applyStudyPayloadPatch);
    expect(ops.createStudyEdit).toBe(barrel.createStudyEdit);
    expect(ops.createStudyPayloadEdit).toBe(barrel.createStudyPayloadEdit);
    expect(ops.emptyStudyEditHistory).toBe(barrel.emptyStudyEditHistory);
    expect(ops.redoStudyEdit).toBe(barrel.redoStudyEdit);
    expect(ops.undoStudyEdit).toBe(barrel.undoStudyEdit);
  });

  it("exports design grid, metadata/arm/epoch/element ops, and design terms matching the barrel", () => {
    expect(design.StudyDesignError).toBe(barrel.StudyDesignError);
    expect(design.projectStudyDesignGrid).toBe(barrel.projectStudyDesignGrid);
    expect(design.addStudyArm).toBe(barrel.addStudyArm);
    expect(design.addStudyElement).toBe(barrel.addStudyElement);
    expect(design.addStudyEpoch).toBe(barrel.addStudyEpoch);
    expect(design.moveStudyArm).toBe(barrel.moveStudyArm);
    expect(design.moveStudyElement).toBe(barrel.moveStudyElement);
    expect(design.moveStudyEpoch).toBe(barrel.moveStudyEpoch);
    expect(design.projectStudyMetadata).toBe(barrel.projectStudyMetadata);
    expect(design.removeStudyArm).toBe(barrel.removeStudyArm);
    expect(design.removeStudyElement).toBe(barrel.removeStudyElement);
    expect(design.removeStudyEpoch).toBe(barrel.removeStudyEpoch);
    expect(design.renameStudyArm).toBe(barrel.renameStudyArm);
    expect(design.renameStudyElement).toBe(barrel.renameStudyElement);
    expect(design.renameStudyEpoch).toBe(barrel.renameStudyEpoch);
    expect(design.updateStudyMetadata).toBe(barrel.updateStudyMetadata);
    expect(design.DATA_GENERATED_WITHIN_STUDY).toBe(
      barrel.DATA_GENERATED_WITHIN_STUDY
    );
    expect(design.STUDY_ARM_TYPES).toBe(barrel.STUDY_ARM_TYPES);
    expect(design.STUDY_BLINDING_SCHEMAS).toBe(barrel.STUDY_BLINDING_SCHEMAS);
    expect(design.STUDY_EPOCH_TYPES).toBe(barrel.STUDY_EPOCH_TYPES);
    expect(design.STUDY_INTENT_TYPES).toBe(barrel.STUDY_INTENT_TYPES);
    expect(design.STUDY_PHASE_TYPES).toBe(barrel.STUDY_PHASE_TYPES);
  });

  it("exports intervention ops and terms matching the barrel", () => {
    expect(interventions.addStudyIntervention).toBe(
      barrel.addStudyIntervention
    );
    expect(interventions.assignStudyIntervention).toBe(
      barrel.assignStudyIntervention
    );
    expect(interventions.projectStudyInterventions).toBe(
      barrel.projectStudyInterventions
    );
    expect(interventions.removeStudyIntervention).toBe(
      barrel.removeStudyIntervention
    );
    expect(interventions.unassignStudyIntervention).toBe(
      barrel.unassignStudyIntervention
    );
    expect(interventions.updateStudyIntervention).toBe(
      barrel.updateStudyIntervention
    );
    expect(interventions.STUDY_INTERVENTION_ROLES).toBe(
      barrel.STUDY_INTERVENTION_ROLES
    );
    expect(interventions.STUDY_INTERVENTION_TYPES).toBe(
      barrel.STUDY_INTERVENTION_TYPES
    );
  });

  it("exports schedule ops and encounter terms matching the barrel", () => {
    expect(schedule.addStudyActivity).toBe(barrel.addStudyActivity);
    expect(schedule.addStudyEncounter).toBe(barrel.addStudyEncounter);
    expect(schedule.moveStudyActivity).toBe(barrel.moveStudyActivity);
    expect(schedule.moveStudyEncounter).toBe(barrel.moveStudyEncounter);
    expect(schedule.projectStudySchedule).toBe(barrel.projectStudySchedule);
    expect(schedule.removeStudyActivity).toBe(barrel.removeStudyActivity);
    expect(schedule.removeStudyEncounter).toBe(barrel.removeStudyEncounter);
    expect(schedule.renameStudyActivity).toBe(barrel.renameStudyActivity);
    expect(schedule.renameStudyEncounter).toBe(barrel.renameStudyEncounter);
    expect(schedule.setStudyScheduledActivityBlock).toBe(
      barrel.setStudyScheduledActivityBlock
    );
    expect(schedule.toggleStudyScheduledActivity).toBe(
      barrel.toggleStudyScheduledActivity
    );
    expect(schedule.updateStudyEncounterTiming).toBe(
      barrel.updateStudyEncounterTiming
    );
    expect(schedule.STUDY_ENCOUNTER_TYPES).toBe(barrel.STUDY_ENCOUNTER_TYPES);
  });

  it("exports narrative ops and terms matching the barrel", () => {
    expect(narrative.addStudyCriterion).toBe(barrel.addStudyCriterion);
    expect(narrative.addStudyEndpoint).toBe(barrel.addStudyEndpoint);
    expect(narrative.addStudyObjective).toBe(barrel.addStudyObjective);
    expect(narrative.moveStudyCriterion).toBe(barrel.moveStudyCriterion);
    expect(narrative.moveStudyEndpoint).toBe(barrel.moveStudyEndpoint);
    expect(narrative.moveStudyObjective).toBe(barrel.moveStudyObjective);
    expect(narrative.projectStudyNarrative).toBe(barrel.projectStudyNarrative);
    expect(narrative.removeStudyCriterion).toBe(barrel.removeStudyCriterion);
    expect(narrative.removeStudyEndpoint).toBe(barrel.removeStudyEndpoint);
    expect(narrative.removeStudyObjective).toBe(barrel.removeStudyObjective);
    expect(narrative.updateStudyCriterion).toBe(barrel.updateStudyCriterion);
    expect(narrative.updateStudyEndpoint).toBe(barrel.updateStudyEndpoint);
    expect(narrative.updateStudyObjective).toBe(barrel.updateStudyObjective);
    expect(narrative.updateStudyPopulation).toBe(barrel.updateStudyPopulation);
    expect(narrative.STUDY_AGE_UNITS).toBe(barrel.STUDY_AGE_UNITS);
    expect(narrative.STUDY_CRITERION_CATEGORIES).toBe(
      barrel.STUDY_CRITERION_CATEGORIES
    );
    expect(narrative.STUDY_ENDPOINT_LEVELS).toBe(barrel.STUDY_ENDPOINT_LEVELS);
    expect(narrative.STUDY_OBJECTIVE_LEVELS).toBe(
      barrel.STUDY_OBJECTIVE_LEVELS
    );
    expect(narrative.STUDY_SEX_TYPES).toBe(barrel.STUDY_SEX_TYPES);
  });

  it("exports analysis-intent ops and terms matching the barrel", () => {
    expect(analysis.addStudyAnalysisPopulation).toBe(
      barrel.addStudyAnalysisPopulation
    );
    expect(analysis.addStudyEstimand).toBe(barrel.addStudyEstimand);
    expect(analysis.addStudyIntercurrentEvent).toBe(
      barrel.addStudyIntercurrentEvent
    );
    expect(analysis.moveStudyEstimand).toBe(barrel.moveStudyEstimand);
    expect(analysis.moveStudyIntercurrentEvent).toBe(
      barrel.moveStudyIntercurrentEvent
    );
    expect(analysis.projectStudyAnalysisIntent).toBe(
      barrel.projectStudyAnalysisIntent
    );
    expect(analysis.removeStudyAnalysisPopulation).toBe(
      barrel.removeStudyAnalysisPopulation
    );
    expect(analysis.removeStudyEstimand).toBe(barrel.removeStudyEstimand);
    expect(analysis.removeStudyIntercurrentEvent).toBe(
      barrel.removeStudyIntercurrentEvent
    );
    expect(analysis.updateStudyAnalysisPopulation).toBe(
      barrel.updateStudyAnalysisPopulation
    );
    expect(analysis.updateStudyEstimand).toBe(barrel.updateStudyEstimand);
    expect(analysis.updateStudyIntercurrentEvent).toBe(
      barrel.updateStudyIntercurrentEvent
    );
    expect(analysis.STUDY_INTERCURRENT_EVENT_STRATEGIES).toBe(
      barrel.STUDY_INTERCURRENT_EVENT_STRATEGIES
    );
  });

  it("exports lens validation rules matching the barrel", () => {
    expect(lens.STUDY_LENS_RULES).toBe(barrel.STUDY_LENS_RULES);
    expect(lens.runStudyLensRules).toBe(barrel.runStudyLensRules);
  });
});
