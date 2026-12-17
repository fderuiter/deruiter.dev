import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_301_USDM } from "@/lib/study-data/presets";
import {
  STUDY_AGE_UNITS,
  STUDY_SEX_TYPES,
  StudyDesignError,
  addStudyCriterion,
  applyStudyEdit,
  emptyStudyEditHistory,
  exportValidatedStudyUsdm,
  importUsdmStudy,
  moveStudyCriterion,
  projectStudyNarrative,
  redoStudyEdit,
  undoStudyEdit,
  updateStudyPopulation,
  type StudyWorkspace,
} from "@/lib/study-workspace";

let demoWorkspace: StudyWorkspace;

beforeAll(async () => {
  const imported = await importUsdmStudy({ document: DEMO_301_USDM });
  if (imported.status !== "ok") {
    throw new Error("DEMO-301 study failed to import.");
  }
  demoWorkspace = imported.workspace;
});

describe("study workspace population projection and patch operations", () => {
  it("matches verified Sex (C66731) and Age Unit (C66781) terms in the pinned CT subset", () => {
    const subset = JSON.parse(
      readFileSync(
        path.resolve(import.meta.dirname, "fixtures/cdisc-ct/ct-subset.json"),
        "utf8"
      )
    ) as {
      concepts: Record<string, { memberOf: Record<string, string> }>;
    };
    const membersOf = (codelist: string) =>
      Object.entries(subset.concepts)
        .filter(([, concept]) => codelist in concept.memberOf)
        .map(([code]) => code)
        .sort();
    const codes = (terms: readonly { code: string }[]) =>
      terms.map((term) => term.code).sort();

    expect(codes(STUDY_SEX_TYPES)).toEqual(membersOf("C66731"));
    expect(codes(STUDY_AGE_UNITS)).toEqual(membersOf("C66781"));
  });

  it("projects DEMO-301 population metadata and three ordered eligibility criteria without findings", async () => {
    const view = projectStudyNarrative(demoWorkspace);
    expect(view.findings).toEqual([]);
    expect(view.population).toEqual({
      id: "population_main",
      name: "Adults with mild hypertension",
      description:
        "Adults aged 18 to 75 with untreated or washed-out mild essential hypertension.",
      includesHealthySubjects: false,
      plannedSex: [
        { code: "C16576", decode: "Female" },
        { code: "C20197", decode: "Male" },
      ],
      plannedAge: {
        minValue: 18,
        maxValue: 75,
        unit: { code: "C29848", decode: "Year" },
        isApproximate: false,
      },
      criterionIds: ["ec_inc_age", "ec_inc_bp", "ec_exc_renal"],
    });
    expect(view.criteria.map((c) => c.name)).toEqual([
      "INC01",
      "INC02",
      "EXC01",
    ]);

    const initialExport = await exportValidatedStudyUsdm(demoWorkspace);
    expect(initialExport.status).toBe("ok");
  });

  it("applies population and criterion edits, preserves criterionIds/cohorts, supports undo/redo, and exports valid USDM v4", async () => {
    const popEdit = updateStudyPopulation(demoWorkspace, {
      name: "Adults with stage 1 hypertension",
      description:
        "Adult participants aged 21 to 70 with mild-to-moderate essential hypertension.",
      includesHealthySubjects: true,
      plannedSexCodes: ["C16576"],
      plannedAge: {
        minValue: 21,
        maxValue: 70,
        unitCode: "C29848",
        isApproximate: true,
      },
    });
    expect(popEdit.forward.length).toBeGreaterThan(0);

    const step1 = applyStudyEdit(
      demoWorkspace,
      emptyStudyEditHistory(),
      popEdit
    );
    const updatedView = projectStudyNarrative(step1.workspace);
    expect(updatedView.findings).toEqual([]);
    expect(updatedView.population).toEqual({
      id: "population_main",
      name: "Adults with stage 1 hypertension",
      description:
        "Adult participants aged 21 to 70 with mild-to-moderate essential hypertension.",
      includesHealthySubjects: true,
      plannedSex: [{ code: "C16576", decode: "Female" }],
      plannedAge: {
        minValue: 21,
        maxValue: 70,
        unit: { code: "C29848", decode: "Year" },
        isApproximate: true,
      },
      criterionIds: ["ec_inc_age", "ec_inc_bp", "ec_exc_renal"],
    });

    // Preserves untouched population fields such as cohorts and plannedEnrollmentNumber
    const rawPopulation =
      step1.workspace.usdm.study.versions![0].studyDesigns![0].population;
    expect(rawPopulation?.cohorts).toEqual([]);
    expect(rawPopulation?.plannedEnrollmentNumber).toEqual({
      id: "population_main_n",
      value: 90,
      unit: null,
      instanceType: "Quantity",
    });

    // Combine with criterion addition and reordering
    const step2 = applyStudyEdit(
      step1.workspace,
      step1.history,
      addStudyCriterion(step1.workspace, {
        name: "EXC02",
        identifier: "02",
        categoryCode: "C25370",
        text: "Known secondary hypertension.",
      })
    );
    const addedId = projectStudyNarrative(step2.workspace).criteria[3].id;
    const step3 = applyStudyEdit(
      step2.workspace,
      step2.history,
      moveStudyCriterion(step2.workspace, addedId, 0)
    );
    const afterCriteria = projectStudyNarrative(step3.workspace);
    expect(afterCriteria.findings).toEqual([]);
    expect(afterCriteria.criteria.map((c) => c.name)).toEqual([
      "EXC02",
      "INC01",
      "INC02",
      "EXC01",
    ]);
    expect(afterCriteria.population?.criterionIds).toEqual(
      afterCriteria.criteria.map((c) => c.id)
    );

    const editedExport = await exportValidatedStudyUsdm(step3.workspace);
    expect(editedExport.status).toBe("ok");

    // Undo back to initial population and redo forward
    const undoneMove = undoStudyEdit(step3.workspace, step3.history);
    const undoneAdd = undoStudyEdit(undoneMove.workspace, undoneMove.history);
    const undonePop = undoStudyEdit(undoneAdd.workspace, undoneAdd.history);
    expect(projectStudyNarrative(undonePop.workspace).population).toEqual(
      projectStudyNarrative(demoWorkspace).population
    );

    const redonePop = redoStudyEdit(undonePop.workspace, undonePop.history);
    expect(projectStudyNarrative(redonePop.workspace).population).toEqual(
      updatedView.population
    );

    const redoneExport = await exportValidatedStudyUsdm(redonePop.workspace);
    expect(redoneExport.status).toBe("ok");
  });

  it("rejects invalid age ranges, unknown codes, and blank population names", () => {
    expect(() =>
      updateStudyPopulation(demoWorkspace, {
        plannedAge: { minValue: 80, maxValue: 18, unitCode: "C29848" },
      })
    ).toThrow(StudyDesignError);

    expect(() =>
      updateStudyPopulation(demoWorkspace, {
        plannedAge: { minValue: -1, maxValue: 50, unitCode: "C29848" },
      })
    ).toThrow(StudyDesignError);

    expect(() =>
      updateStudyPopulation(demoWorkspace, {
        plannedAge: { minValue: Number.NaN, maxValue: 50, unitCode: "C29848" },
      })
    ).toThrow(StudyDesignError);

    expect(() =>
      updateStudyPopulation(demoWorkspace, {
        plannedAge: { minValue: 18, maxValue: 50, unitCode: "INVALID" },
      })
    ).toThrow(StudyDesignError);

    expect(() =>
      updateStudyPopulation(demoWorkspace, {
        plannedSexCodes: ["INVALID"],
      })
    ).toThrow(StudyDesignError);

    expect(() =>
      updateStudyPopulation(demoWorkspace, {
        name: "   ",
      })
    ).toThrow(StudyDesignError);
  });

  it("surfaces explicit findings when population metadata is missing or has invalid age bounds", () => {
    const missingPop = structuredClone(demoWorkspace);
    Reflect.set(
      missingPop.usdm.study.versions![0].studyDesigns![0],
      "population",
      null
    );
    const missingView = projectStudyNarrative(missingPop);
    expect(missingView.population).toBeNull();
    expect(missingView.findings.map((f) => f.kind)).toContain(
      "missing-population"
    );

    const invalidPop = structuredClone(demoWorkspace);
    const pop = invalidPop.usdm.study.versions![0].studyDesigns![0].population!;
    pop.name = "   ";
    pop.plannedAge!.minValue.value = 90;
    pop.plannedAge!.maxValue.value = 20;
    const invalidView = projectStudyNarrative(invalidPop);
    expect(invalidView.findings.map((f) => f.kind)).toEqual(
      expect.arrayContaining([
        "missing-population-name",
        "invalid-population-age",
      ])
    );
  });
});
