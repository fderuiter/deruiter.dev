// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalUsdmJson } from "@/lib/clinical-standards";
import {
  STUDY_BLINDING_SCHEMAS,
  STUDY_INTENT_TYPES,
  StudyDesignError,
  TAVR_SAVR_USDM,
  applyStudyEdit,
  createBlankStudyWorkspace,
  emptyStudyEditHistory,
  exportValidatedStudyUsdm,
  importUsdmStudy,
  projectStudyMetadata,
  redoStudyEdit,
  undoStudyEdit,
  updateStudyMetadata,
  type StudyMetadataChanges,
  type StudyWorkspace,
} from "@/lib/study-workspace";

/** Masking and trial intent on the selected study design (#4107). */

const DOUBLE_BLIND = "C15228";
const OPEN_LABEL = "C49659";
const TREATMENT = "C49656";
const PREVENTION = "C49657";

async function reference(): Promise<StudyWorkspace> {
  const result = await importUsdmStudy({ document: TAVR_SAVR_USDM });
  if (result.status !== "ok") throw new Error(result.status);
  return result.workspace;
}

function edit(workspace: StudyWorkspace, changes: StudyMetadataChanges) {
  return applyStudyEdit(
    workspace,
    emptyStudyEditHistory(),
    updateStudyMetadata(workspace, changes)
  );
}

function design(workspace: StudyWorkspace): Record<string, unknown> {
  const study = workspace.usdm.study as unknown as {
    versions: { id: string; studyDesigns: Record<string, unknown>[] }[];
  };
  const version = study.versions.find(
    (v) => v.id === workspace.selection.studyVersionId
  );
  const found = version?.studyDesigns.find(
    (d) => d.id === workspace.selection.studyDesignId
  );
  if (!found) throw new Error("no selected design");
  return found;
}

describe("study design masking and trial intent", () => {
  it("offers every term of the Trial Blinding Schema and Trial Intent Type codelists", () => {
    const subset = JSON.parse(
      readFileSync(
        path.resolve(import.meta.dirname, "fixtures/cdisc-ct/ct-subset.json"),
        "utf8"
      )
    ) as { codelists: Record<string, { terms: Record<string, string> }> };
    const members = (codelist: string) =>
      Object.values(subset.codelists[codelist].terms).sort();
    const codes = (terms: readonly { code: string }[]) =>
      terms.map((term) => term.code).sort();
    expect(codes(STUDY_BLINDING_SCHEMAS)).toEqual(members("C66735"));
    expect(codes(STUDY_INTENT_TYPES)).toEqual(members("C66736"));
  });

  it("sets masking and intents with undo and redo, and the export still validates", async () => {
    const start = await reference();
    expect(projectStudyMetadata(start)).toMatchObject({
      blinding: null,
      intents: [],
      interventional: true,
    });
    const before = canonicalUsdmJson(start.usdm);

    const edited = edit(start, {
      blindingCode: DOUBLE_BLIND,
      intentCodes: [TREATMENT, PREVENTION, TREATMENT],
    });
    expect(projectStudyMetadata(edited.workspace)).toMatchObject({
      blinding: { code: DOUBLE_BLIND, decode: "Double Blind Study" },
      intents: [
        { code: TREATMENT, decode: "Treatment Study" },
        { code: PREVENTION, decode: "Prevention Study" },
      ],
    });
    const schema = design(edited.workspace).blindingSchema as Record<
      string,
      unknown
    >;
    expect(schema.instanceType).toBe("AliasCode");
    expect(schema.standardCode).toMatchObject({
      code: DOUBLE_BLIND,
      codeSystem: "http://www.cdisc.org",
      instanceType: "Code",
    });
    expect((await exportValidatedStudyUsdm(edited.workspace)).status).toBe(
      "ok"
    );

    const undone = undoStudyEdit(edited.workspace, edited.history);
    expect(canonicalUsdmJson(undone.workspace.usdm)).toBe(before);
    const redone = redoStudyEdit(undone.workspace, undone.history);
    expect(projectStudyMetadata(redone.workspace).blinding?.code).toBe(
      DOUBLE_BLIND
    );
  });

  it("keeps ids when the masking changes and clears both fields", async () => {
    const first = edit(await reference(), {
      blindingCode: DOUBLE_BLIND,
      intentCodes: [TREATMENT],
    }).workspace;
    const firstSchema = design(first).blindingSchema as {
      id: string;
      standardCode: { id: string };
    };
    const firstIntentId = (design(first).intentTypes as { id: string }[])[0].id;

    const second = edit(first, {
      blindingCode: OPEN_LABEL,
      intentCodes: [PREVENTION, TREATMENT],
    }).workspace;
    const secondSchema = design(second).blindingSchema as {
      id: string;
      standardCode: { id: string; code: string };
    };
    expect(secondSchema.id).toBe(firstSchema.id);
    expect(secondSchema.standardCode.id).toBe(firstSchema.standardCode.id);
    expect(secondSchema.standardCode.code).toBe(OPEN_LABEL);
    const intents = design(second).intentTypes as {
      id: string;
      code: string;
    }[];
    expect(intents.map((i) => i.code)).toEqual([PREVENTION, TREATMENT]);
    expect(intents[1].id).toBe(firstIntentId);

    const cleared = edit(second, { blindingCode: null, intentCodes: [] });
    expect(projectStudyMetadata(cleared.workspace)).toMatchObject({
      blinding: null,
      intents: [],
    });
    expect((await exportValidatedStudyUsdm(cleared.workspace)).status).toBe(
      "ok"
    );
  });

  it("makes no change when the values are already set", async () => {
    const set = edit(await reference(), {
      blindingCode: DOUBLE_BLIND,
      intentCodes: [TREATMENT],
    }).workspace;
    const again = updateStudyMetadata(set, {
      blindingCode: DOUBLE_BLIND,
      intentCodes: [TREATMENT],
    });
    expect(again.forward).toEqual([]);
  });

  it("refuses codes outside the codelists", async () => {
    const start = await reference();
    expect(() =>
      updateStudyMetadata(start, { blindingCode: "C99999" })
    ).toThrow(StudyDesignError);
    expect(() =>
      updateStudyMetadata(start, { intentCodes: [TREATMENT, "C99999"] })
    ).toThrow(/not an trial intent term/);
  });

  it("works on a blank study", async () => {
    const blank = (await createBlankStudyWorkspace({ name: "Masked" }))
      .workspace;
    const edited = edit(blank, {
      blindingCode: DOUBLE_BLIND,
      intentCodes: [TREATMENT],
    });
    expect(projectStudyMetadata(edited.workspace).blinding?.code).toBe(
      DOUBLE_BLIND
    );
    expect((await exportValidatedStudyUsdm(edited.workspace)).status).toBe(
      "ok"
    );
  });
});
