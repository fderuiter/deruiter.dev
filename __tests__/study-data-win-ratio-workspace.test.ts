// @vitest-environment node
/**
 * Workspace-driven win-ratio reporting adapter tests (GitHub issue #3423):
 * verifies equivalence with existing DEMO-301 and TAVR-SAVR fixtures,
 * reversed arms, reordered components, tie-margin equality, missing outcomes,
 * forwarded inference options, unsupported-option findings, ARS separation,
 * and deterministic replay.
 */
import { describe, expect, it } from "vitest";
import {
  DEMO_301_STUDY,
  DEMO_301_USDM,
  buildTlfOutputs,
  buildWorkspaceWinRatioOutputs,
  checkReportingEvent,
  prepareStudyHandoff,
  runPipeline,
  winStatistics,
  writeArsJson,
  type ArsAnalysis,
  type CellValue,
  type Dataset,
  type PipelineRun,
  type WinRatioComponent,
  type WinRatioOptions,
  type WinRatioSubject,
  type WorkspaceWinRatioExecutionSpec,
} from "@/lib/study-data";
import {
  TAVR_SAVR_USDM,
  addWorkspaceAnalysisSpec,
  applyStudyEdit,
  createBuiltInWinRatioSpec,
  emptyStudyEditHistory,
  importUsdmStudy,
  resolveWorkspaceAnalysisSpec,
  type StudyWorkspace,
  type WorkspaceWinRatioComponent,
} from "@/lib/study-workspace";

const demoRun = runPipeline(DEMO_301_STUDY, { seed: 301, nSubjects: 90 });
const tavrStudy = prepareStudyHandoff(TAVR_SAVR_USDM).definition;
const tavrRun = runPipeline(tavrStudy, { seed: 701, nSubjects: 80 });

const DEMO_COMPONENTS: readonly WorkspaceWinRatioComponent[] = [
  {
    id: "comp_dth",
    endpointId: "endpoint_teae_incidence",
    paramcd: "HCEDTH",
    label: "Death from any cause",
    kind: "time-to-event",
    better: "higher",
    margin: 0,
    unit: "DAYS",
  },
  {
    id: "comp_sae",
    endpointId: "endpoint_teae_incidence",
    paramcd: "HCESAE",
    label: "First serious TEAE",
    kind: "time-to-event",
    better: "higher",
    margin: 0,
    unit: "DAYS",
  },
  {
    id: "comp_resc",
    endpointId: "endpoint_tte_ae_disc",
    paramcd: "HCERESC",
    label: "First rescue medication",
    kind: "time-to-event",
    better: "higher",
    margin: 0,
    unit: "DAYS",
  },
  {
    id: "comp_sbp",
    endpointId: "endpoint_sysbp_cfb_w12",
    paramcd: "HCESBP",
    label: "SBP change from baseline at Week 12",
    kind: "continuous",
    better: "lower",
    margin: 5,
    unit: "mmHg",
  },
];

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

async function demoWorkspace(): Promise<StudyWorkspace> {
  const imported = await importUsdmStudy({ document: DEMO_301_USDM });
  if (imported.status !== "ok") throw new Error(imported.status);
  return imported.workspace;
}

async function tavrWorkspace(): Promise<StudyWorkspace> {
  const imported = await importUsdmStudy({ document: TAVR_SAVR_USDM });
  if (imported.status !== "ok") throw new Error(imported.status);
  return imported.workspace;
}

function resolveFromWorkspace(
  workspace: StudyWorkspace,
  spec: Parameters<typeof addWorkspaceAnalysisSpec>[1]
): WorkspaceWinRatioExecutionSpec {
  const next = applyStudyEdit(
    workspace,
    emptyStudyEditHistory(),
    addWorkspaceAnalysisSpec(workspace, spec)
  ).workspace;
  const resolved = resolveWorkspaceAnalysisSpec(next, next.analyses.at(-1)!.id);
  if (resolved.status !== "ready") {
    throw new Error(
      `Expected ready spec, got findings: ${resolved.findings.map((f) => f.message).join("; ")}`
    );
  }
  return resolved.executionInput;
}

function findAnalysis(
  analyses: readonly ArsAnalysis[],
  predicate: (analysis: ArsAnalysis) => boolean
): ArsAnalysis {
  const found = analyses.find(predicate);
  if (!found) throw new Error("Analysis not found");
  return found;
}

function resultVal(
  analysis: ArsAnalysis,
  operationId: string,
  groupId?: string
) {
  return analysis.results.find(
    (result) =>
      result.operationId === operationId &&
      (groupId === undefined
        ? result.resultGroups.length === 0
        : result.resultGroups.some((group) => group.groupId === groupId))
  )!;
}

function directWinStats(
  run: PipelineRun,
  treatmentName: string,
  controlName: string,
  components: readonly WinRatioComponent[],
  options?: Omit<WinRatioOptions, "components">,
  stratumVar?: string
) {
  const adsl = run.datasets.find(
    (d) => d.layer === "adam" && d.name === "ADSL"
  )!;
  const adhce = run.datasets.find(
    (d) => d.layer === "adam" && d.name === "ADHCE"
  )!;
  const stratumBySubject = new Map<string, string>();
  for (let i = 0; i < adsl.rowCount; i += 1) {
    if (adsl.columns.ITTFL[i] !== "Y") continue;
    const trt = adsl.columns.TRT01P[i];
    if (trt !== treatmentName && trt !== controlName) continue;
    const id = String(adsl.columns.USUBJID[i]);
    if (stratumVar) {
      stratumBySubject.set(
        id,
        String(adsl.columns[stratumVar][i] ?? "Missing")
      );
    }
  }
  const recordsBySubject = new Map<string, Record<string, CellValue>[]>();
  for (let i = 0; i < adhce.rowCount; i += 1) {
    const trt = adhce.columns.TRT01P[i];
    if (trt !== treatmentName && trt !== controlName) continue;
    const id = String(adhce.columns.USUBJID[i]);
    const row: Record<string, CellValue> = {};
    for (const v of adhce.variables) row[v.name] = adhce.columns[v.name][i];
    recordsBySubject.set(id, [...(recordsBySubject.get(id) ?? []), row]);
  }
  const subjects: WinRatioSubject[] = [];
  for (let i = 0; i < adsl.rowCount; i += 1) {
    if (adsl.columns.ITTFL[i] !== "Y") continue;
    const trt = adsl.columns.TRT01P[i];
    if (trt !== treatmentName && trt !== controlName) continue;
    const id = String(adsl.columns.USUBJID[i]);
    const records = recordsBySubject.get(id) ?? [];
    subjects.push({
      id,
      group: trt === treatmentName ? "treatment" : "control",
      ...(stratumVar ? { stratum: stratumBySubject.get(id) } : {}),
      outcomes: components.map((comp) => {
        const rec = records.find((r) => r.PARAMCD === comp.id);
        const value = rec && typeof rec.AVAL === "number" ? rec.AVAL : null;
        if (comp.kind !== "time-to-event" || value === null) return { value };
        return rec?.CNSR === 0 || rec?.CNSR === 1
          ? { value, event: rec.CNSR === 0 }
          : { value: null };
      }),
    });
  }
  return winStatistics(subjects, { components, ...options });
}

function cloneRunWithAdhcePatch(
  run: PipelineRun,
  patch: (adhce: Dataset) => Dataset
): PipelineRun {
  return {
    ...run,
    datasets: run.datasets.map((dataset) =>
      dataset.layer === "adam" && dataset.name === "ADHCE"
        ? patch(dataset)
        : dataset
    ),
  };
}

describe("Workspace-driven win-ratio reporting adapter", () => {
  it("matches existing DEMO-301 numerical fixtures and passes ARS checks with no workspace leakage", async () => {
    const ws = await demoWorkspace();
    const spec10 = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "DMX10",
        objectiveId: "obj_primary",
        endpointId: "endpoint_sysbp_cfb_w12",
        estimandId: "estimand_primary",
        analysisSetId: "pop_fas",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_low",
          controlGroupId: "arm_placebo",
        },
        components: DEMO_COMPONENTS,
      })
    );
    const spec20 = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "DMX20",
        objectiveId: "obj_primary",
        endpointId: "endpoint_sysbp_cfb_w12",
        estimandId: "estimand_primary",
        analysisSetId: "pop_fas",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_high",
          controlGroupId: "arm_placebo",
        },
        components: DEMO_COMPONENTS,
      })
    );

    const baseline = buildTlfOutputs(DEMO_301_STUDY, demoRun);
    const execution = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, demoRun, [
      spec10,
      spec20,
    ]);
    expect(execution.status).toBe("ok");
    if (execution.status !== "ok") return;

    const baseWin10 = findAnalysis(
      baseline.reportingEvent.analyses,
      (a) => a.id === "An_14_2_3_WIN_DMX10"
    );
    const wsWin10 = findAnalysis(
      execution.outputs.reportingEvent.analyses,
      (a) =>
        a.methodId === "Mth_WinStat" &&
        a.name.includes("Demoxacin 10 mg vs Placebo")
    );
    for (const op of [
      "Mth_WinStat_PAIRS",
      "Mth_WinStat_WINS",
      "Mth_WinStat_LOSSES",
      "Mth_WinStat_TIES",
      "Mth_WinStat_WR",
      "Mth_WinStat_WR_LCL",
      "Mth_WinStat_WR_UCL",
      "Mth_WinStat_NB",
      "Mth_WinStat_WO",
      "Mth_WinStat_FS_Z",
    ]) {
      expect(resultVal(wsWin10, op).rawValue).toBe(
        resultVal(baseWin10, op).rawValue
      );
    }

    // Reproduces cleanly under checkReportingEvent
    expect(
      checkReportingEvent(
        execution.outputs.reportingEvent,
        demoRun,
        DEMO_301_STUDY,
        { winRatioSpecs: [spec10, spec20] }
      )
    ).toEqual([]);

    // ARS JSON keeps workspace-only extensions out and describes tie-at-component
    const arsJson = writeArsJson(execution.outputs.reportingEvent);
    expect(arsJson).not.toContain('"comparison"');
    expect(arsJson).not.toContain('"hierarchy"');
    expect(arsJson).not.toContain('"specSha256"');
    expect(arsJson).toContain("tie-at-component");
  });

  it("matches stratified TAVR-SAVR fixture and reproduces deterministically on replay", async () => {
    const ws = await tavrWorkspace();
    const spec = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "TAVR_PRIMARY",
        objectiveId: "obj_rct_primary",
        endpointId: "ep_rct_hce",
        estimandId: "estimand_primary",
        analysisSetId: "pop_itt",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_rct_tavr",
          controlGroupId: "arm_rct_savr",
        },
        components: TAVR_COMPONENTS,
        strata: [
          { factor: "Surgical risk (STS-PROM)", adslVariable: "STRAT1R" },
        ],
        weighting: "mantel-haenszel",
      })
    );

    const baseline = buildTlfOutputs(tavrStudy, tavrRun);
    const run1 = buildWorkspaceWinRatioOutputs(tavrStudy, tavrRun, [spec]);
    const run2 = buildWorkspaceWinRatioOutputs(tavrStudy, tavrRun, [spec]);
    expect(run1.status).toBe("ok");
    expect(run2.status).toBe("ok");
    if (run1.status !== "ok" || run2.status !== "ok") return;

    const baseWin = findAnalysis(
      baseline.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    const wsWin = findAnalysis(
      run1.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    expect(resultVal(wsWin, "Mth_WinStat_WR").rawValue).toBe(
      resultVal(baseWin, "Mth_WinStat_WR").rawValue
    );
    expect(resultVal(wsWin, "Mth_WinStat_NB").rawValue).toBe(
      resultVal(baseWin, "Mth_WinStat_NB").rawValue
    );

    // Identical replay
    expect(writeArsJson(run1.outputs.reportingEvent)).toBe(
      writeArsJson(run2.outputs.reportingEvent)
    );
  });

  it("reverses treatment and control arms cleanly without display-order heuristics", async () => {
    const ws = await demoWorkspace();
    const forwardSpec = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "WR_FWD",
        objectiveId: "obj_primary",
        endpointId: "endpoint_sysbp_cfb_w12",
        estimandId: "estimand_primary",
        analysisSetId: "pop_fas",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_high",
          controlGroupId: "arm_placebo",
        },
        components: DEMO_COMPONENTS,
      })
    );
    const reversedSpec: WorkspaceWinRatioExecutionSpec = {
      ...forwardSpec,
      id: "WR_REV",
      comparison: {
        groupingId: "AnlsGrouping_TRT01P",
        treatmentGroupId: "arm_placebo",
        controlGroupId: "arm_high",
      },
    };

    const fwd = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, demoRun, [
      forwardSpec,
    ]);
    const rev = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, demoRun, [
      reversedSpec,
    ]);
    expect(fwd.status).toBe("ok");
    expect(rev.status).toBe("ok");
    if (fwd.status !== "ok" || rev.status !== "ok") return;

    const fwdWin = findAnalysis(
      fwd.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    const revWin = findAnalysis(
      rev.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );

    expect(resultVal(revWin, "Mth_WinStat_WINS").rawValue).toBe(
      resultVal(fwdWin, "Mth_WinStat_LOSSES").rawValue
    );
    expect(resultVal(revWin, "Mth_WinStat_LOSSES").rawValue).toBe(
      resultVal(fwdWin, "Mth_WinStat_WINS").rawValue
    );
    expect(resultVal(revWin, "Mth_WinStat_TIES").rawValue).toBe(
      resultVal(fwdWin, "Mth_WinStat_TIES").rawValue
    );
    const fwdWr = Number(resultVal(fwdWin, "Mth_WinStat_WR").rawValue);
    const revWr = Number(resultVal(revWin, "Mth_WinStat_WR").rawValue);
    expect(revWr).toBeCloseTo(1 / fwdWr, 10);

    const revTable = rev.outputs.tables.find((t) => t.number === "14.2.3")!;
    expect(revTable.columns[0].label).toBe("Placebo vs Demoxacin 20 mg");
  });

  it("evaluates reordered components in exact specification array order", async () => {
    const ws = await demoWorkspace();
    const reorderedComponents: readonly WorkspaceWinRatioComponent[] = [
      DEMO_COMPONENTS[3], // SBP first!
      DEMO_COMPONENTS[0],
      DEMO_COMPONENTS[1],
      DEMO_COMPONENTS[2],
    ];
    const spec = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "WR_REORDER",
        objectiveId: "obj_primary",
        endpointId: "endpoint_sysbp_cfb_w12",
        estimandId: "estimand_primary",
        analysisSetId: "pop_fas",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_high",
          controlGroupId: "arm_placebo",
        },
        components: reorderedComponents,
      })
    );

    const execution = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, demoRun, [
      spec,
    ]);
    expect(execution.status).toBe("ok");
    if (execution.status !== "ok") return;

    const expected = directWinStats(
      demoRun,
      "Demoxacin 20 mg",
      "Placebo",
      reorderedComponents.map((c) => ({
        id: c.paramcd,
        label: c.label,
        kind: c.kind,
        better: c.better,
        margin: c.margin,
      }))
    );
    const wsWin = findAnalysis(
      execution.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    expect(resultVal(wsWin, "Mth_WinStat_WINS").rawValue).toBe(
      String(expected.wins)
    );
    expect(resultVal(wsWin, "Mth_WinStat_LOSSES").rawValue).toBe(
      String(expected.losses)
    );

    const table = execution.outputs.tables.find((t) => t.number === "14.2.3")!;
    expect(table.sections[0].label).toBe(
      "1. SBP change from baseline at Week 12"
    );
  });

  it("applies exact tie-margin equality and missing-outcome tie-at-component rules", async () => {
    const ws = await demoWorkspace();
    const sbpOnlyZeroMargin = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "WR_MARGIN_0",
        objectiveId: "obj_primary",
        endpointId: "endpoint_sysbp_cfb_w12",
        estimandId: "estimand_primary",
        analysisSetId: "pop_fas",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_high",
          controlGroupId: "arm_placebo",
        },
        components: [{ ...DEMO_COMPONENTS[3], margin: 0 }],
      })
    );
    const sbpOnlyMargin10: WorkspaceWinRatioExecutionSpec = {
      ...sbpOnlyZeroMargin,
      id: "WR_MARGIN_10",
      components: [{ ...DEMO_COMPONENTS[3], margin: 10 }],
    };

    // Patch ADHCE so every DMX20 subject has AVAL = -10 and every Placebo subject has AVAL = 0:
    // difference is exactly 10, so margin=0 decides all pairs, margin=10 ties all pairs.
    const patchedRun = cloneRunWithAdhcePatch(demoRun, (adhce) => {
      const nextAval = [...adhce.columns.AVAL];
      for (let i = 0; i < adhce.rowCount; i += 1) {
        if (adhce.columns.PARAMCD[i] !== "HCESBP") continue;
        if (adhce.columns.TRT01P[i] === "Demoxacin 20 mg") nextAval[i] = -10;
        if (adhce.columns.TRT01P[i] === "Placebo") nextAval[i] = 0;
      }
      return { ...adhce, columns: { ...adhce.columns, AVAL: nextAval } };
    });

    const m0 = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, patchedRun, [
      sbpOnlyZeroMargin,
    ]);
    const m10 = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, patchedRun, [
      sbpOnlyMargin10,
    ]);
    expect(m0.status).toBe("ok");
    expect(m10.status).toBe("ok");
    if (m0.status !== "ok" || m10.status !== "ok") return;

    const win0 = findAnalysis(
      m0.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    const win10 = findAnalysis(
      m10.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    expect(
      Number(resultVal(win0, "Mth_WinStat_WINS").rawValue)
    ).toBeGreaterThan(0);
    expect(resultVal(win0, "Mth_WinStat_TIES").rawValue).toBe("0");
    expect(resultVal(win10, "Mth_WinStat_WINS").rawValue).toBe("0");
    expect(resultVal(win10, "Mth_WinStat_LOSSES").rawValue).toBe("0");
    expect(resultVal(win10, "Mth_WinStat_TIES").rawValue).toBe(
      resultVal(win10, "Mth_WinStat_PAIRS").rawValue
    );

    // Missing outcomes on HCESBP tie at component
    const missingRun = cloneRunWithAdhcePatch(patchedRun, (adhce) => {
      const nextAval = [...adhce.columns.AVAL];
      for (let i = 0; i < adhce.rowCount; i += 1) {
        if (adhce.columns.PARAMCD[i] === "HCESBP") nextAval[i] = null;
      }
      return { ...adhce, columns: { ...adhce.columns, AVAL: nextAval } };
    });
    const missingExec = buildWorkspaceWinRatioOutputs(
      DEMO_301_STUDY,
      missingRun,
      [sbpOnlyZeroMargin]
    );
    expect(missingExec.status).toBe("ok");
    if (missingExec.status !== "ok") return;
    const missingWin = findAnalysis(
      missingExec.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    expect(resultVal(missingWin, "Mth_WinStat_TIES").rawValue).toBe(
      resultVal(missingWin, "Mth_WinStat_PAIRS").rawValue
    );
  });

  it("forwards alpha, sided, and winRatioVariance to winStatistics", async () => {
    const ws = await demoWorkspace();
    const baseSpec = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "WR_OPTS",
        objectiveId: "obj_primary",
        endpointId: "endpoint_sysbp_cfb_w12",
        estimandId: "estimand_primary",
        analysisSetId: "pop_fas",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_high",
          controlGroupId: "arm_placebo",
        },
        components: DEMO_COMPONENTS,
      })
    );
    const customSpec: WorkspaceWinRatioExecutionSpec = {
      ...baseSpec,
      alpha: 0.1,
      sided: "one-sided",
      winRatioVariance: "unrestricted",
    };

    const execution = buildWorkspaceWinRatioOutputs(DEMO_301_STUDY, demoRun, [
      customSpec,
    ]);
    expect(execution.status).toBe("ok");
    if (execution.status !== "ok") return;

    const expected = directWinStats(
      demoRun,
      "Demoxacin 20 mg",
      "Placebo",
      DEMO_COMPONENTS.map((c) => ({
        id: c.paramcd,
        label: c.label,
        kind: c.kind,
        better: c.better,
        margin: c.margin,
      })),
      {
        weighting: "unstratified",
        alpha: 0.1,
        sided: "one-sided",
        winRatioVariance: "unrestricted",
      }
    );

    const wsWin = findAnalysis(
      execution.outputs.reportingEvent.analyses,
      (a) => a.methodId === "Mth_WinStat"
    );
    expect(Number(resultVal(wsWin, "Mth_WinStat_WR_LCL").rawValue)).toBeCloseTo(
      expected.winRatio.lower!,
      12
    );
    expect(Number(resultVal(wsWin, "Mth_WinStat_WR_UCL").rawValue)).toBeCloseTo(
      expected.winRatio.upper!,
      12
    );
    expect(
      Number(resultVal(wsWin, "Mth_WinStat_WR_PVAL").rawValue)
    ).toBeCloseTo(expected.winRatio.pValue!, 12);
    expect(
      Number(resultVal(wsWin, "Mth_WinStat_FS_PVAL").rawValue)
    ).toBeCloseTo(expected.finkelsteinSchoenfeld.pValue!, 12);

    const table = execution.outputs.tables.find((t) => t.number === "14.2.3")!;
    expect(
      table.sections.at(-1)!.rows.some((r) => r.label === "Win ratio (90% CI)")
    ).toBe(true);
  });

  it("returns explicit unsupported-spec findings for horizon, stratified unrestricted variance, unknown missingOutcomePolicy, and invalid references", async () => {
    const ws = await tavrWorkspace();
    const baseSpec = resolveFromWorkspace(
      ws,
      createBuiltInWinRatioSpec(ws, {
        id: "TAVR_BASE",
        objectiveId: "obj_rct_primary",
        endpointId: "ep_rct_hce",
        estimandId: "estimand_primary",
        analysisSetId: "pop_itt",
        comparison: {
          groupingId: "AnlsGrouping_TRT01P",
          treatmentGroupId: "arm_rct_tavr",
          controlGroupId: "arm_rct_savr",
        },
        components: TAVR_COMPONENTS,
        strata: [
          { factor: "Surgical risk (STS-PROM)", adslVariable: "STRAT1R" },
        ],
        weighting: "mantel-haenszel",
      })
    );

    const badSpec: WorkspaceWinRatioExecutionSpec = {
      ...baseSpec,
      winRatioVariance: "unrestricted",
      missingOutcomePolicy: "drop-missing",
      components: [
        { ...TAVR_COMPONENTS[0], horizon: { value: 180, unit: "DAYS" } },
        { ...TAVR_COMPONENTS[1], paramcd: "HCE_UNKNOWN" },
      ],
    };

    const result = buildWorkspaceWinRatioOutputs(tavrStudy, tavrRun, [badSpec]);
    expect(result.status).toBe("unsupported");
    if (result.status !== "unsupported") return;
    const codes = new Set(result.findings.map((f) => f.code));
    expect(codes.has("unsupported-horizon")).toBe(true);
    expect(codes.has("unsupported-variance")).toBe(true);
    expect(codes.has("unsupported-missing-outcome-policy")).toBe(true);
    expect(codes.has("unknown-paramcd")).toBe(true);
  });
});
