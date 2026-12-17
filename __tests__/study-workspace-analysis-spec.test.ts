// @vitest-environment node
/**
 * WorkspaceAnalysisSpec contract, validation, draft findings, canonical
 * digests, detached evidence staleness, v1 migration, and v2 tamper checks
 * (GitHub issue #3423).
 */
import { describe, expect, it } from "vitest";
import {
  StudyDesignError,
  StudyWorkspaceConflictError,
  TAVR_SAVR_USDM,
  addStudyRandomizationPlan,
  addWorkspaceAnalysisSpec,
  applyStudyEdit,
  bindWorkspaceAnalysisEvidence,
  checkWorkspaceAnalysisEvidence,
  computeWorkspaceAnalysisSpecDigest,
  createBuiltInWinRatioSpec,
  createStudyEdit,
  emptyStudyEditHistory,
  importUsdmStudy,
  openStudyWorkspace,
  redoStudyEdit,
  removeWorkspaceAnalysisSpec,
  resolveWorkspaceAnalysisSpec,
  serializeStudyWorkspace,
  undoStudyEdit,
  updateStudyEndpoint,
  updateWorkspaceAnalysisSpec,
  type NewWorkspaceWinRatioAnalysisSpec,
  type StudyEdit,
  type StudyWorkspace,
  type WorkspaceWinRatioComponent,
} from "@/lib/study-workspace";

const TAVR_COMPONENTS: readonly WorkspaceWinRatioComponent[] = [
  {
    id: "comp_death",
    endpointId: "ep_rct_death",
    paramcd: "HCEDTH",
    label: "Death from any cause",
    kind: "time-to-event",
    better: "higher",
    margin: 0,
    unit: "DAYS",
  },
  {
    id: "comp_stroke",
    endpointId: "ep_rct_stroke",
    paramcd: "HCESTRK",
    label: "Disabling stroke",
    kind: "time-to-event",
    better: "higher",
    margin: 0,
    unit: "DAYS",
  },
  {
    id: "comp_rehosp",
    endpointId: "ep_rct_rehosp",
    paramcd: "HCEREHOS",
    label: "Valve-related or heart-failure rehospitalisation",
    kind: "time-to-event",
    better: "higher",
    margin: 0,
    unit: "DAYS",
  },
  {
    id: "comp_vsfs",
    endpointId: "ep_rct_vsfs",
    paramcd: "HCEVSFS",
    label: "VSFS overall summary change from baseline at 1 year",
    kind: "continuous",
    better: "higher",
    margin: 5,
    unit: "POINTS",
  },
];

const VALID_TAVR_SPEC: NewWorkspaceWinRatioAnalysisSpec = {
  id: "WR_PRIMARY",
  name: "Primary stratified win ratio",
  objectiveId: "obj_rct_primary",
  endpointId: "ep_rct_hce",
  estimandId: "estimand_primary",
  analysisSetId: "pop_itt",
  methodVersion: "1.0",
  comparison: {
    groupingId: "AnlsGrouping_TRT01P",
    treatmentGroupId: "arm_rct_tavr",
    controlGroupId: "arm_rct_savr",
  },
  components: TAVR_COMPONENTS,
  strata: [
    {
      factor: "Surgical risk (STS-PROM)",
      adslVariable: "STRAT1R",
    },
  ],
  weighting: "mantel-haenszel",
  alpha: 0.05,
  sided: "two-sided",
  winRatioVariance: "restricted",
  missingOutcomePolicy: "tie-at-component",
};

async function tavrWorkspace(): Promise<StudyWorkspace> {
  const imported = await importUsdmStudy({ document: TAVR_SAVR_USDM });
  if (imported.status !== "ok") throw new Error(imported.status);
  return imported.workspace;
}

function apply(workspace: StudyWorkspace, edit: StudyEdit): StudyWorkspace {
  return applyStudyEdit(workspace, emptyStudyEditHistory(), edit).workspace;
}

describe("WorkspaceAnalysisSpec payload edits and persistence", () => {
  it("adds, updates, undoes, redoes, and removes specs as reversible payload edits", async () => {
    const start = await tavrWorkspace();
    expect(start.analyses).toEqual([]);

    const added = applyStudyEdit(
      start,
      emptyStudyEditHistory(),
      addWorkspaceAnalysisSpec(start, VALID_TAVR_SPEC)
    );
    expect(added.workspace.revision).toMatchObject({
      id: "R2",
      parentId: "R1",
    });
    expect(added.workspace.revision.sha256).toBe(start.revision.sha256);
    expect(added.workspace.revision.payloadSha256).not.toBe(
      start.revision.payloadSha256
    );
    expect(added.workspace.analyses).toHaveLength(1);
    expect(added.workspace.analyses[0].id).toBe("WR_PRIMARY");

    const updated = applyStudyEdit(
      added.workspace,
      added.history,
      updateWorkspaceAnalysisSpec(added.workspace, "WR_PRIMARY", {
        alpha: 0.1,
      })
    );
    expect(updated.workspace.analyses[0].alpha).toBe(0.1);
    expect(updated.workspace.revision.payloadSha256).not.toBe(
      added.workspace.revision.payloadSha256
    );

    const undone = undoStudyEdit(updated.workspace, updated.history);
    expect(undone.workspace.analyses[0].alpha).toBe(0.05);
    expect(undone.workspace.revision.payloadSha256).toBe(
      added.workspace.revision.payloadSha256
    );

    const redone = redoStudyEdit(undone.workspace, undone.history);
    expect(redone.workspace.analyses[0].alpha).toBe(0.1);

    const removed = apply(
      redone.workspace,
      removeWorkspaceAnalysisSpec(redone.workspace, "WR_PRIMARY")
    );
    expect(removed.analyses).toEqual([]);
  });

  it("rejects duplicate ids, unknown ids, and stale revision edits", async () => {
    const start = await tavrWorkspace();
    const withSpec = apply(
      start,
      addWorkspaceAnalysisSpec(start, VALID_TAVR_SPEC)
    );

    expect(() => addWorkspaceAnalysisSpec(withSpec, VALID_TAVR_SPEC)).toThrow(
      StudyDesignError
    );
    expect(() => removeWorkspaceAnalysisSpec(withSpec, "WR_MISSING")).toThrow(
      StudyDesignError
    );

    const staleEdit = removeWorkspaceAnalysisSpec(withSpec, "WR_PRIMARY");
    const moved = apply(
      withSpec,
      createStudyEdit(
        withSpec,
        [{ op: "replace", path: "/study/name", value: "Renamed Study" }],
        "Rename study"
      )
    );
    expect(() =>
      applyStudyEdit(moved, emptyStudyEditHistory(), staleEdit)
    ).toThrow(StudyWorkspaceConflictError);
  });

  it("migrates v1 workspace files with empty analyses and never fabricates clinical intent", async () => {
    const workspace = await tavrWorkspace();
    const {
      analyses: _analyses,
      randomizationPlans: _plans,
      revision: { payloadSha256: _payloadSha256, ...v1Revision },
      ...rest
    } = workspace;
    const v1Json = JSON.stringify({
      ...rest,
      workspaceVersion: 1,
      revision: v1Revision,
    });

    const opened = openStudyWorkspace(v1Json);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") return;
    expect(opened.workspace.workspaceVersion).toBe(2);
    expect(opened.workspace.analyses).toEqual([]);
    expect(opened.workspace.randomizationPlans).toEqual([]);
    expect(opened.workspace.revision.sha256).toBe(workspace.revision.sha256);
    expect(opened.workspace.revision.payloadSha256).toBe(
      workspace.revision.payloadSha256
    );
  });

  it("fails with revision-hash-mismatch on tampered v2 analysis entries and not-a-workspace on malformed shapes", async () => {
    const start = await tavrWorkspace();
    const withSpec = apply(
      start,
      addWorkspaceAnalysisSpec(start, VALID_TAVR_SPEC)
    );
    const saved = JSON.parse(serializeStudyWorkspace(withSpec));

    // Tamper with a valid field (margin) without recomputing payloadSha256
    saved.analyses[0].components[3].margin = 12;
    expect(openStudyWorkspace(JSON.stringify(saved))).toEqual({
      status: "invalid",
      problem: "revision-hash-mismatch",
    });

    // Malformed shape (missing required identity fields)
    saved.analyses[0] = { id: "bad", kind: "win-ratio" };
    expect(openStudyWorkspace(JSON.stringify(saved))).toEqual({
      status: "invalid",
      problem: "not-a-workspace",
    });
  });

  it("creates built-in example specs with explicit 0.05, two-sided, restricted policy", async () => {
    const start = await tavrWorkspace();
    const builtIn = createBuiltInWinRatioSpec(start, {
      id: "WR_BUILTIN",
      objectiveId: "obj_rct_primary",
      endpointId: "ep_rct_hce",
      estimandId: null,
      analysisSetId: "pop_itt",
      comparison: VALID_TAVR_SPEC.comparison,
      components: TAVR_COMPONENTS,
      strata: VALID_TAVR_SPEC.strata,
    });
    expect(builtIn).toMatchObject({
      alpha: 0.05,
      sided: "two-sided",
      winRatioVariance: "restricted",
      missingOutcomePolicy: "tie-at-component",
      weighting: "mantel-haenszel",
      estimandId: null,
    });
    const withBuiltIn = apply(start, addWorkspaceAnalysisSpec(start, builtIn));
    const resolved = resolveWorkspaceAnalysisSpec(withBuiltIn, "WR_BUILTIN");
    expect(resolved.status).toBe("ready");
  });
});

describe("WorkspaceAnalysisSpec validation and draft findings", () => {
  it("resolves a valid spec with canonical digest and full provenance", async () => {
    const start = await tavrWorkspace();
    const withSpec = apply(
      start,
      addWorkspaceAnalysisSpec(start, VALID_TAVR_SPEC)
    );
    const resolved = resolveWorkspaceAnalysisSpec(withSpec, "WR_PRIMARY");
    expect(resolved.status).toBe("ready");
    if (resolved.status !== "ready") return;
    expect(resolved.specSha256).toBe(
      computeWorkspaceAnalysisSpecDigest(withSpec.analyses[0])
    );
    expect(resolved.provenance).toEqual({
      analysisId: "WR_PRIMARY",
      sourceSha256: withSpec.source.sha256,
      studyVersionId: withSpec.selection.studyVersionId,
      studyDesignId: withSpec.selection.studyDesignId,
      workspaceRevisionId: withSpec.revision.id,
      usdmSha256: withSpec.revision.sha256,
      payloadSha256: withSpec.revision.payloadSha256,
      specSha256: resolved.specSha256,
    });
  });

  it("preserves an incomplete draft in analyses and blocks execution with structured findings", async () => {
    const start = await tavrWorkspace();
    const draftWorkspace = apply(
      start,
      addWorkspaceAnalysisSpec(start, {
        ...VALID_TAVR_SPEC,
        id: "WR_DRAFT",
        alpha: null,
        sided: null,
        winRatioVariance: null,
        components: [],
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_rct_tavr",
          controlGroupId: "arm_rct_tavr",
        },
      })
    );

    // Draft is preserved and round-trips through .study.json
    const reopened = openStudyWorkspace(
      serializeStudyWorkspace(draftWorkspace)
    );
    expect(reopened.status).toBe("ok");

    // Execution resolution is blocked with clear findings
    const resolved = resolveWorkspaceAnalysisSpec(draftWorkspace, "WR_DRAFT");
    expect(resolved.status).toBe("draft");
    if (resolved.status !== "draft") return;
    const codes = new Set(resolved.findings.map((finding) => finding.code));
    expect(codes.has("identical-comparison-groups")).toBe(true);
    expect(codes.has("empty-components")).toBe(true);
    expect(codes.has("missing-inference-option")).toBe(true);
    expect(
      bindWorkspaceAnalysisEvidence(draftWorkspace, "WR_DRAFT")
    ).toBeNull();
  });

  it("reports invalid study references, incompatible strata/weighting, and unsupported policies", async () => {
    const start = await tavrWorkspace();
    const invalidWorkspace = apply(
      start,
      addWorkspaceAnalysisSpec(start, {
        ...VALID_TAVR_SPEC,
        id: "WR_INVALID",
        studyDesignId: "design_other",
        objectiveId: "obj_missing",
        endpointId: "ep_missing",
        estimandId: "est_missing",
        analysisSetId: "pop_missing",
        methodVersion: "",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_missing_1",
          controlGroupId: "arm_missing_2",
        },
        components: [
          {
            ...TAVR_COMPONENTS[0],
            endpointId: "ep_unknown",
            margin: -1,
            unit: "",
            horizon: { value: 0, unit: "" },
          },
        ],
        strata: [{ factor: "Unknown", adslVariable: "STRAT9R" }],
        weighting: "unstratified",
        alpha: 1.5,
        missingOutcomePolicy: "impute-worst",
      })
    );

    const resolved = resolveWorkspaceAnalysisSpec(
      invalidWorkspace,
      "WR_INVALID"
    );
    expect(resolved.status).toBe("draft");
    if (resolved.status !== "draft") return;
    const codes = new Set(resolved.findings.map((finding) => finding.code));
    expect(codes).toEqual(
      new Set([
        "different-design",
        "unknown-objective",
        "unknown-endpoint",
        "unknown-estimand",
        "unknown-analysis-set",
        "missing-method-version",
        "unknown-arm",
        "unknown-component-endpoint",
        "invalid-margin",
        "missing-unit",
        "invalid-horizon",
        "incompatible-strata-weighting",
        "unknown-stratum",
        "invalid-inference-option",
        "unsupported-missing-outcome-policy",
      ])
    );
  });

  it("blocks unrestricted variance on stratified analyses", async () => {
    const start = await tavrWorkspace();
    const stratifiedUnrestricted = apply(
      start,
      addWorkspaceAnalysisSpec(start, {
        ...VALID_TAVR_SPEC,
        id: "WR_BAD_VAR",
        winRatioVariance: "unrestricted",
      })
    );
    const resolved = resolveWorkspaceAnalysisSpec(
      stratifiedUnrestricted,
      "WR_BAD_VAR"
    );
    expect(resolved.status).toBe("draft");
    if (resolved.status !== "draft") return;
    expect(resolved.findings.map((f) => f.code)).toContain(
      "unsupported-option"
    );
  });
});

describe("Detached evidence binding and staleness invalidation", () => {
  it("marks evidence stale when components reorder, arms flip, margins change, or endpoints edit", async () => {
    const start = await tavrWorkspace();
    const withSpec = apply(
      start,
      addWorkspaceAnalysisSpec(start, VALID_TAVR_SPEC)
    );
    const binding = bindWorkspaceAnalysisEvidence(withSpec, "WR_PRIMARY");
    expect(binding).not.toBeNull();
    if (!binding) return;

    // Current on unchanged workspace
    expect(checkWorkspaceAnalysisEvidence(withSpec, binding)).toEqual({
      status: "current",
    });

    // Reorder components -> stale
    const reordered = apply(
      withSpec,
      updateWorkspaceAnalysisSpec(withSpec, "WR_PRIMARY", {
        components: [
          TAVR_COMPONENTS[1],
          TAVR_COMPONENTS[0],
          TAVR_COMPONENTS[2],
          TAVR_COMPONENTS[3],
        ],
      })
    );
    expect(checkWorkspaceAnalysisEvidence(reordered, binding)).toEqual({
      status: "stale",
      reasons: ["spec-changed"],
    });

    // Flip arms -> stale
    const flipped = apply(
      withSpec,
      updateWorkspaceAnalysisSpec(withSpec, "WR_PRIMARY", {
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_rct_savr",
          controlGroupId: "arm_rct_tavr",
        },
      })
    );
    expect(checkWorkspaceAnalysisEvidence(flipped, binding)).toEqual({
      status: "stale",
      reasons: ["spec-changed"],
    });

    // Change tie margin -> stale
    const marginEdited = apply(
      withSpec,
      updateWorkspaceAnalysisSpec(withSpec, "WR_PRIMARY", {
        components: [
          ...TAVR_COMPONENTS.slice(0, 3),
          { ...TAVR_COMPONENTS[3], margin: 10 },
        ],
      })
    );
    expect(checkWorkspaceAnalysisEvidence(marginEdited, binding)).toEqual({
      status: "stale",
      reasons: ["spec-changed"],
    });

    // Edit an endpoint in USDM -> stale (study-changed)
    const endpointEdited = apply(
      withSpec,
      updateStudyEndpoint(withSpec, {
        objectiveId: "obj_rct_components",
        endpointId: "ep_rct_death",
        text: "All-cause mortality through 12 months (revised).",
      })
    );
    expect(checkWorkspaceAnalysisEvidence(endpointEdited, binding)).toEqual({
      status: "stale",
      reasons: ["study-changed"],
    });

    // Remove spec -> stale (analysis-removed)
    const removed = apply(
      withSpec,
      removeWorkspaceAnalysisSpec(withSpec, "WR_PRIMARY")
    );
    expect(checkWorkspaceAnalysisEvidence(removed, binding)).toEqual({
      status: "stale",
      reasons: ["analysis-removed"],
    });

    // Unrelated randomization plan edit -> provenance-changed (study & spec unchanged)
    const unrelatedEdit = apply(
      withSpec,
      addStudyRandomizationPlan(withSpec, {
        name: "Unrelated plan",
        arms: [
          { armId: "arm_rct_tavr", code: "T", allocationRatio: 1 },
          { armId: "arm_rct_savr", code: "S", allocationRatio: 1 },
        ],
      })
    );
    expect(checkWorkspaceAnalysisEvidence(unrelatedEdit, binding)).toEqual({
      status: "provenance-changed",
    });
  });
});
