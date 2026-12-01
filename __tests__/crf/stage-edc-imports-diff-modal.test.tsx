/**
 * @vitest-environment jsdom
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ONCOLOGY_RECIST_PRESET } from "@/lib/crf/presets";
import {
  MAX_EDC_IMPORT_FILE_SIZE_BYTES,
  StudyProtocolEngine,
  buildSimulationCellKey,
  commitStagedEdcImport,
  detectClinicalCsvKind,
  exportSimulationSnapshotCsv,
  exportSimulationSubjectsCsv,
  exportStudyToCdiscOdmXml,
  exportStudyToR,
  exportStudyToSas,
  formatEdcImportSizeLimitError,
  importSimulationSnapshotCsv,
  importSimulationSubjectsCsv,
  parseEdcImportPayload,
  reduceEdcSimulationState,
  seedEdcSimulationState,
  stageEdcClinicalImport,
} from "@/lib/crf";
import type { EdcSimulationState, StudyProtocol } from "@/lib/crf/types";
import {
  checkRegulatoryWording,
  findClinicalClaims,
} from "@/lib/clinical-platform";
import { LiveEdcSimulator } from "@/components/crf/Modes/LiveEdcSimulator";
import { ExportImportModal } from "@/components/crf/Modes/ExportImportModal";
import { EdcManualQueryModal } from "@/components/crf/Modes/EdcManualQueryModal";
import { EdcImportReviewModal } from "@/components/crf/Modes/EdcImportReviewModal";
import * as downloadModule from "@/lib/download";

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: vi.fn() }),
}));

function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function stripNoPhiNotices(rootEl: HTMLElement): string {
  const clone = rootEl.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll('[data-testid="no-phi-notice"]')
    .forEach((node) => node.remove());
  return clone.textContent || "";
}

describe("Staged EDC Clinical Imports, Snapshot CSV, Statistical Fallbacks & Accessible Dialogs", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it.each(["subjects", "snapshot"] as const)(
    "reviews and commits distinct repeat rows for the same item in a %s CSV",
    (kind) => {
      const preset = ONCOLOGY_RECIST_PRESET;
      const visit = preset.visits[0]!;
      const dm = preset.forms.find((form) => form.domain === "DM")!;
      const section = dm.sections.find((group) =>
        group.fields.some((field) => field.variableName === "BRTHYR")
      )!;
      const field = section.fields.find(
        (item) => item.variableName === "BRTHYR"
      )!;
      const subjectId = "001-101";
      const study: StudyProtocol = {
        ...preset,
        forms: preset.forms.map((form) =>
          form.id === dm.id
            ? {
                ...form,
                isLogForm: true,
                sections: form.sections.map((group) =>
                  group.id === section.id
                    ? { ...group, isRepeating: true }
                    : group
                ),
              }
            : form
        ),
      };
      const firstKey = buildSimulationCellKey(
        subjectId,
        visit.id,
        field.id,
        "2",
        "3"
      );
      const secondKey = buildSimulationCellKey(
        subjectId,
        visit.id,
        field.id,
        "2",
        "4"
      );
      const currentSimulationState = { availableSubjects: [subjectId] };
      const toExport = {
        ...study,
        simulationState: {
          ...currentSimulationState,
          formValues: { [firstKey]: 1984, [secondKey]: 1989 },
        },
      };
      const csv =
        kind === "subjects"
          ? exportSimulationSubjectsCsv(toExport)
          : exportSimulationSnapshotCsv(toExport);
      const payload = parseEdcImportPayload(csv, "repeat-rows.csv", study);
      expect(payload.sourceFormat).toBe(kind);
      const role = "Site Coordinator";
      const plan = stageEdcClinicalImport({
        study,
        currentSimulationState,
        payload,
        role,
      });
      expect(plan.fieldDiffs.map(({ key }) => key)).toEqual([
        firstKey,
        secondKey,
      ]);
      const { appendedAuditEntries, simulationState } = commitStagedEdcImport({
        plan,
        role,
        reasonForChange: "Import independently captured repeat rows",
        confirmUnlock: false,
        timestamp: "2026-11-30T12:00:00Z",
      });
      expect(simulationState.formValues).toMatchObject({
        [firstKey]: 1984,
        [secondKey]: 1989,
      });
      expect(appendedAuditEntries).toMatchObject([
        { fieldId: field.id, formRepeatKey: "2", itemGroupRepeatKey: "3" },
        { fieldId: field.id, formRepeatKey: "2", itemGroupRepeatKey: "4" },
      ]);

      root = createRoot(container);
      act(() => {
        root.render(
          <EdcImportReviewModal
            study={study}
            currentSimulationState={currentSimulationState}
            payload={payload}
            currentRole={role}
            onClose={vi.fn()}
            onCommit={vi.fn()}
          />
        );
      });
      const rows = [...container.querySelectorAll("tbody tr")].map(
        (row) => row.textContent
      );
      expect(rows).toEqual([
        expect.stringMatching(
          /BRTHYR.*Form repeat: 2 · Item group repeat: 3.*1984/
        ),
        expect.stringMatching(
          /BRTHYR.*Form repeat: 2 · Item group repeat: 4.*1989/
        ),
      ]);
    }
  );

  it("enforces role permissions, PI lock revocation confirmation, and per-field + FORM_UNLOCK audit entries during staging", () => {
    const baseStudy = ONCOLOGY_RECIST_PRESET;
    const visitId = baseStudy.visits[0]!.id;
    const dmForm = baseStudy.forms.find((f) => f.domain === "DM")!;
    const brthyrField = dmForm.sections
      .flatMap((s) => s.fields)
      .find((f) => f.variableName === "BRTHYR")!;
    const lockKey = `001-101_${visitId}_${dmForm.id}`;

    const seededSim = reduceEdcSimulationState(
      baseStudy,
      seedEdcSimulationState(baseStudy),
      {
        type: "LOCK_FORM",
        subjectId: "001-101",
        visitId,
        formId: dmForm.id,
        role: "Principal Investigator",
        timestamp: "2026-11-29T09:00:00Z",
      }
    );
    expect(seededSim.lockedForms?.[lockKey]?.locked).toBe(true);

    // Incoming ODM modifies BRTHYR on locked subject 001-101 and omits lock
    const incomingStudy: StudyProtocol = {
      ...baseStudy,
      simulationState: {
        ...seededSim,
        formValues: {
          ...seededSim.formValues,
          [`001-101_${visitId}_${brthyrField.id}`]: 1984,
        },
        lockedForms: {},
        signatures: [],
      },
    };
    const xml = exportStudyToCdiscOdmXml(incomingStudy);
    const payload = parseEdcImportPayload(xml, "site-transfer.xml", baseStudy);

    // 1. CRA Monitor is blocked from mutating clinical values
    const monitorPlan = stageEdcClinicalImport({
      study: baseStudy,
      currentSimulationState: seededSim,
      payload,
      role: "CRA Monitor",
      schemaScope: "match_forms",
    });
    expect(monitorPlan.roleGate.allowed).toBe(false);
    expect(monitorPlan.roleGate.blockingReason).toContain("CRA Monitor");
    expect(() =>
      commitStagedEdcImport({
        plan: monitorPlan,
        role: "CRA Monitor",
        actorName: "M. Vance, CCRA (CRA Monitor)",
        reasonForChange: "Attempted unauthorized import",
        confirmUnlock: true,
        timestamp: "2026-11-30T12:00:00Z",
      })
    ).toThrow();

    // 2. Data Manager is blocked from mutating clinical values
    const dmPlan = stageEdcClinicalImport({
      study: baseStudy,
      currentSimulationState: seededSim,
      payload,
      role: "Data Manager",
      schemaScope: "match_forms",
    });
    expect(dmPlan.roleGate.allowed).toBe(false);

    // 3. Site Coordinator is blocked because 001-101 Screening DM is Locked (PI)
    const coordPlan = stageEdcClinicalImport({
      study: baseStudy,
      currentSimulationState: seededSim,
      payload,
      role: "Site Coordinator",
      schemaScope: "match_forms",
    });
    expect(coordPlan.lockedConflictForms.length).toBeGreaterThan(0);
    expect(coordPlan.roleGate.allowed).toBe(false);
    expect(coordPlan.roleGate.blockingReason).toContain(
      "Principal Investigator"
    );

    // 4. Principal Investigator is allowed when unlock confirmation + audit reason are supplied
    const piPlan = stageEdcClinicalImport({
      study: baseStudy,
      currentSimulationState: seededSim,
      payload,
      role: "Principal Investigator",
      schemaScope: "match_forms",
    });
    expect(piPlan.roleGate.allowed).toBe(true);
    expect(piPlan.roleGate.requiresUnlockConfirmation).toBe(true);
    expect(piPlan.fieldDiffs.some((d) => d.fieldId === brthyrField.id)).toBe(
      true
    );

    // Throws without confirmUnlock
    expect(() =>
      commitStagedEdcImport({
        plan: piPlan,
        role: "Principal Investigator",
        actorName: "Dr. E. Vance, MD (Principal Investigator)",
        reasonForChange: "Verified against hospital chart",
        confirmUnlock: false,
        timestamp: "2026-11-30T12:00:00Z",
      })
    ).toThrow(/revoke active Data Lock/i);

    // Throws without audit justification
    expect(() =>
      commitStagedEdcImport({
        plan: piPlan,
        role: "Principal Investigator",
        actorName: "Dr. E. Vance, MD (Principal Investigator)",
        reasonForChange: "   ",
        confirmUnlock: true,
        timestamp: "2026-11-30T12:00:00Z",
      })
    ).toThrow(/justification/i);

    const committed = commitStagedEdcImport({
      plan: piPlan,
      role: "Principal Investigator",
      actorName: "Dr. E. Vance, MD (Principal Investigator)",
      reasonForChange: "Verified external chart reconciliation",
      confirmUnlock: true,
      timestamp: "2026-11-30T12:00:00Z",
    });

    expect(
      committed.simulationState.formValues?.[
        `001-101_${visitId}_${brthyrField.id}`
      ]
    ).toBe(1984);
    expect(committed.simulationState.lockedForms?.[lockKey]).toBeUndefined();
    expect(
      committed.appendedAuditEntries.some((a) => a.actionType === "FORM_UNLOCK")
    ).toBe(true);
    expect(
      committed.appendedAuditEntries.some(
        (a) =>
          a.actionType === "FIELD_UPDATE" &&
          a.fieldId === brthyrField.id &&
          a.newValue === 1984 &&
          a.reasonForChange === "Verified external chart reconciliation"
      )
    ).toBe(true);
  });

  it("supports Match Scheduled Forms vs Replace Study Schema on foreign ODM-XML imports", () => {
    const activeStudy = ONCOLOGY_RECIST_PRESET;
    const dmBrthyrField = activeStudy.forms[0]!.sections.flatMap(
      (s) => s.fields
    ).find((f) => f.variableName === "BRTHYR")!;
    const foreignStudy: StudyProtocol = {
      ...activeStudy,
      id: "study_foreign_cardio_99",
      protocolNumber: "CARDIO-FOREIGN-99",
      studyName: "Foreign Cardiology Registry",
      forms: [
        activeStudy.forms[0]!, // Shared DM domain
        {
          id: "form_foreign_eg",
          name: "12-Lead ECG Telemetry",
          domain: "EG",
          description: "Foreign ECG domain not in active oncology study",
          version: "1.0",
          sections: [
            {
              id: "sec_eg",
              title: "ECG Parameters",
              fields: [
                {
                  id: "fld_qtc",
                  variableName: "EGQTCM",
                  label: "QTcF Interval (ms)",
                  dataType: "number",
                  columnSpan: 6,
                  required: true,
                },
              ],
            },
          ],
          rules: [],
        },
      ],
      visits: [
        {
          ...activeStudy.visits[0]!,
          assignedFormIds: [activeStudy.forms[0]!.id, "form_foreign_eg"],
        },
      ],
      simulationState: {
        availableSubjects: ["077-501"],
        formValues: {
          [`077-501_${activeStudy.visits[0]!.id}_${dmBrthyrField.id}`]: 1968,
          [`077-501_${activeStudy.visits[0]!.id}_fld_qtc`]: 432,
        },
        auditLog: [],
        signatures: [],
        queries: [],
      },
    };

    const foreignXml = exportStudyToCdiscOdmXml(foreignStudy);
    const parsed = parseEdcImportPayload(
      foreignXml,
      "foreign-cardio.xml",
      activeStudy
    );

    const matchedPlan = stageEdcClinicalImport({
      study: activeStudy,
      currentSimulationState: {
        availableSubjects: ["001-101"],
        formValues: {},
        auditLog: [],
        signatures: [],
        queries: [],
      },
      payload: parsed,
      role: "Principal Investigator",
      schemaScope: "match_forms",
    });

    expect(matchedPlan.hasForeignSchema).toBe(true);
    expect(matchedPlan.unmappedItemCount).toBe(1);
    expect(matchedPlan.targetStudy.protocolNumber).toBe(
      activeStudy.protocolNumber
    );
    expect(
      matchedPlan.stagedSimulationState.formValues?.[
        `077-501_${activeStudy.visits[0]!.id}_fld_qtc`
      ]
    ).toBeUndefined();
    expect(
      matchedPlan.stagedSimulationState.formValues?.[
        `077-501_${activeStudy.visits[0]!.id}_${dmBrthyrField.id}`
      ]
    ).toBe(1968);

    // Replace Study Schema preserves foreign EG form and QTc value
    const replacedPlan = stageEdcClinicalImport({
      study: activeStudy,
      currentSimulationState: {
        availableSubjects: ["001-101"],
        formValues: {},
        auditLog: [],
        signatures: [],
        queries: [],
      },
      payload: parsed,
      role: "Principal Investigator",
      schemaScope: "replace_schema",
    });
    expect(replacedPlan.targetStudy.protocolNumber).toBe("CARDIO-FOREIGN-99");
    expect(replacedPlan.targetStudy.forms.some((f) => f.domain === "EG")).toBe(
      true
    );
    const committedReplace = commitStagedEdcImport({
      plan: replacedPlan,
      role: "Principal Investigator",
      actorName: "Dr. E. Vance, MD (Principal Investigator)",
      reasonForChange: "Adopt foreign ODM protocol schema",
      confirmUnlock: true,
      timestamp: "2026-11-30T12:15:00Z",
    });
    expect(committedReplace.replacedSchema).toBe(true);
    expect(committedReplace.study.protocolNumber).toBe("CARDIO-FOREIGN-99");
  });

  it("round-trips ElectronicSignature records via Snapshot CSV and clears omitted locks and SDV flags", () => {
    const study = ONCOLOGY_RECIST_PRESET;
    const visitId = study.visits[0]!.id;
    const dmForm = study.forms[0]!;
    const fieldId = dmForm.sections[0]!.fields[0]!.id;
    const lockKey = `001-101_${visitId}_${dmForm.id}`;
    const sdvKey = `001-101_${visitId}_${fieldId}`;

    const lockedSeeded = reduceEdcSimulationState(
      study,
      seedEdcSimulationState(study),
      {
        type: "LOCK_FORM",
        subjectId: "001-101",
        visitId,
        formId: dmForm.id,
        role: "Principal Investigator",
        timestamp: "2026-11-29T09:30:00Z",
      }
    );

    const richSim: EdcSimulationState = {
      ...lockedSeeded,
      sdvMap: {
        ...lockedSeeded.sdvMap,
        [sdvKey]: {
          verified: true,
          auditedBy: "M. Vance, CCRA (CRA Monitor)",
          timestamp: "2026-11-29T10:00:00Z",
        },
      },
    };

    const snapshotCsv = StudyProtocolEngine.exportSnapshotCsv({
      ...study,
      simulationState: richSim,
    });

    expect(snapshotCsv).toContain(
      "SNAPSHOT_RECORD_TYPE,STUDYID,SIMULATION_NOTICE"
    );
    expect(snapshotCsv).toContain(
      "not a validated system and not a compliance claim"
    );
    expect(detectClinicalCsvKind(snapshotCsv)).toBe("snapshot");
    expect(checkRegulatoryWording(snapshotCsv)).toEqual([]);
    expect(findClinicalClaims(snapshotCsv)).toEqual([]);
    expect(snapshotCsv).toContain("\nSIGNATURE,");

    // Round-trip into an empty state preserves signatures, locks, and SDV
    const restored = importSimulationSnapshotCsv(snapshotCsv, study);
    expect(restored.signatures?.length).toBeGreaterThan(0);
    expect(restored.signatures?.[0]?.digest).toBe(
      richSim.signatures?.[0]?.digest
    );
    expect(restored.lockedForms?.[lockKey]?.locked).toBe(true);
    expect(restored.sdvMap?.[sdvKey]?.verified).toBe(true);

    // Exporting a snapshot with locks, signatures, and SDV cleared and re-importing over richSim clears omitted locks & SDV
    const unlockedSnapshotCsv = StudyProtocolEngine.exportSnapshotCsv({
      ...study,
      simulationState: {
        ...richSim,
        lockedForms: {},
        signatures: [],
        sdvMap: {},
      },
    });
    const clearedFromSnapshot = importSimulationSnapshotCsv(
      unlockedSnapshotCsv,
      study,
      richSim
    );
    expect(clearedFromSnapshot.lockedForms?.[lockKey]).toBeUndefined();
    expect(clearedFromSnapshot.sdvMap?.[sdvKey]).toBeUndefined();
    expect(clearedFromSnapshot.signatures).toEqual([]);

    // Subjects CSV also clears omitted/false locks and SDV flags instead of retaining stale true flags
    const subjectsCsvCleared = exportSimulationSubjectsCsv({
      ...study,
      simulationState: {
        ...richSim,
        lockedForms: {},
        signatures: [],
        sdvMap: {},
      },
    });
    const afterSubjectsReimport = importSimulationSubjectsCsv(
      subjectsCsvCleared,
      study,
      richSim
    );
    expect(afterSubjectsReimport.lockedForms?.[lockKey]).toBeUndefined();
    expect(afterSubjectsReimport.sdvMap?.[sdvKey]).toBeUndefined();
  });

  it("emits SAS DATALINES4/CARDS4;, widens R null-flavor columns to character, and supports per-form fallback vs strictCapturedOnly", () => {
    const base = ONCOLOGY_RECIST_PRESET;
    const visitId = base.visits[0]!.id;
    const dmForm = base.forms.find((f) => f.domain === "DM")!;
    const aeForm = base.forms.find((f) => f.domain === "AE")!;
    const vsForm = base.forms.find((f) => f.domain === "VS")!;
    const brthyrField = dmForm.sections
      .flatMap((s) => s.fields)
      .find((f) => f.variableName === "BRTHYR")!;
    const textField = aeForm.sections
      .flatMap((s) => s.fields)
      .find((f) => f.dataType === "text" || f.dataType === "textarea")!;

    // Study where ONLY DM has captured simulation data (with semicolons and null flavors), and VS is untouched
    const partialLiveStudy: StudyProtocol = {
      ...base,
      simulationState: {
        availableSubjects: ["099-001", "099-002"],
        formValues: {
          [`099-001_${visitId}_${brthyrField.id}`]: 1972,
          [`099-002_${visitId}_${brthyrField.id}`]: "UNK",
          [`099-001_${visitId}_${textField.id}`]:
            "Patient note; contains semicolons ;;;; safely",
        },
        auditLog: [],
        signatures: [],
        queries: [],
      },
    };

    // 1. Default Per-Form Fallback (strictCapturedOnly: false)
    const sasFallback = exportStudyToSas(partialLiveStudy);
    expect(sasFallback).toContain("INFILE DATALINES4 DSD DLM=',' TRUNCOVER;");
    expect(sasFallback).toContain("CARDS4;");
    expect(sasFallback).toContain(";;;;\nRUN;");
    // Embedded ;;;; inside free-text was sanitized so CARDS4 does not terminate prematurely
    expect(sasFallback).toContain("contains semicolons ; ; ; ; safely");
    // Untouched VS domain falls back to synthetic rows using discovered simulation subjects
    const vsBlockFallback =
      sasFallback.split("DATA raw_vs ")[1]?.split("RUN;")[0] || "";
    expect(vsBlockFallback).toContain("CARDS4;");
    expect(vsBlockFallback).toContain("099-001");

    // 2. Strict Captured Rows (strictCapturedOnly: true)
    const sasStrict = exportStudyToSas(partialLiveStudy, {
      strictCapturedOnly: true,
    });
    const vsBlockStrict =
      sasStrict.split("DATA raw_vs ")[1]?.split("RUN;")[0] || "";
    expect(vsBlockStrict).toContain("CARDS4;\n;;;;");
    expect(vsBlockStrict).not.toContain("099-001");

    // 3. R null-flavor widening & fallback toggle
    const rFallback = exportStudyToR(partialLiveStudy);
    // Numeric BRTHYR has 1972 and "UNK", so it must widen to character vector c("1972", "UNK")
    expect(rFallback).toContain('"1972"');
    expect(rFallback).toContain('"UNK"');
    // Untouched VS domain gets synthetic fallback rows for 099-001
    const rVsSectionFallback =
      rFallback.split(`tbl_${vsForm.domain.toLowerCase()} <-`)[1] || "";
    expect(rVsSectionFallback).toContain('"099-001"');

    const rStrict = exportStudyToR(partialLiveStudy, {
      strictCapturedOnly: true,
    });
    const rVsSectionStrict =
      rStrict
        .split(`tbl_${vsForm.domain.toLowerCase()} <-`)[1]
        ?.split("labelled::var_label")[0] || "";
    expect(rVsSectionStrict).toContain("character(0)");
    expect(rVsSectionStrict).not.toContain('"099-001"');
  });

  it("intercepts uploads in LiveEdcSimulator and ExportImportModal, enforces Escape/48x48px ModalContainer a11y, and supports unscheduled query triage & jump", async () => {
    vi.spyOn(downloadModule, "downloadFile").mockImplementation(() => true);

    // Create a study where TR (Tumor Assessment) is NOT scheduled in Screening visit
    const baseStudy = ONCOLOGY_RECIST_PRESET;
    const screeningVisit = baseStudy.visits[0]!;
    const dmForm = baseStudy.forms.find((f) => f.domain === "DM")!;
    const trForm = baseStudy.forms.find((f) => f.domain === "TR")!;
    const trField = trForm.sections[0]!.fields[0]!;

    const studyWithUnscheduledForm: StudyProtocol = {
      ...baseStudy,
      visits: baseStudy.visits.map((v, idx) =>
        idx === 0
          ? {
              ...v,
              assignedFormIds: [dmForm.id],
            }
          : v
      ),
    };

    // Verify EdcManualQueryModal groups scheduled vs unscheduled forms and uses ModalContainer + 48x48 close target
    const onCloseManual = vi.fn();
    const onSubmitManual = vi.fn();
    await act(async () => {
      root = createRoot(container);
      root.render(
        <EdcManualQueryModal
          study={studyWithUnscheduledForm}
          availableSubjects={["001-101"]}
          defaultSubjectId="001-101"
          defaultVisitId={screeningVisit.id}
          defaultFormId={dmForm.id}
          currentRole="CRA Monitor"
          onClose={onCloseManual}
          onSubmit={onSubmitManual}
        />
      );
    });

    const manualDialog = container.querySelector('dialog[role="dialog"]');
    expect(manualDialog).not.toBeNull();
    expect(manualDialog?.getAttribute("aria-modal")).toBe("true");
    const closeBtn = container.querySelector(
      'button[aria-label="Close manual query dialog"]'
    );
    expect(closeBtn?.className).toContain("min-h-12");
    expect(closeBtn?.className).toContain("min-w-12");

    const optgroups = Array.from(container.querySelectorAll("optgroup")).map(
      (og) => og.getAttribute("label")
    );
    expect(optgroups).toEqual([
      "Scheduled for Visit",
      "Unscheduled Override Forms",
    ]);

    // Select unscheduled TR form and verify Unscheduled Override badge renders
    const formSelect = container.querySelector(
      "#manual-query-form"
    ) as HTMLSelectElement;
    await act(async () => {
      setNativeValue(formSelect, trForm.id);
    });
    expect(
      container.querySelector('[data-testid="manual-query-unscheduled-badge"]')
        ?.textContent
    ).toContain("Unscheduled Override");

    // Escape dismisses ModalContainer
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(onCloseManual).toHaveBeenCalled();

    // Render LiveEdcSimulator with an unscheduled query on TR during Screening
    const seeded = seedEdcSimulationState(studyWithUnscheduledForm);
    const simWithUnscheduledQuery: EdcSimulationState = {
      ...seeded,
      queries: [
        ...(seeded.queries || []),
        {
          id: "qry_unsched_tr_1",
          subjectId: "001-102",
          visitId: screeningVisit.id,
          formId: trForm.id,
          fieldId: trField.id,
          fieldName: trField.variableName,
          severity: "warning",
          status: "Open",
          message: "Unscheduled RECIST assessment reported during Screening",
          raisedBy: "M. Vance, CCRA (CRA Monitor)",
          raisedAt: "2026-11-30T09:00:00Z",
        },
      ],
    };

    let updatedLiveSim: EdcSimulationState | undefined;
    await act(async () => {
      root.render(
        <LiveEdcSimulator
          study={{
            ...studyWithUnscheduledForm,
            simulationState: simWithUnscheduledQuery,
          }}
          onUpdateSimulationState={(next) => {
            updatedLiveSim = next;
          }}
        />
      );
    });

    // Switch to Subject Status Matrix and verify Unscheduled Discrepancy Queries bar appears
    const matrixTab = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Subject Status Matrix")
    );
    await act(async () => {
      matrixTab?.click();
    });
    const unschedBar = container.querySelector(
      '[data-testid="edc-unscheduled-queries-bar"]'
    );
    expect(unschedBar).not.toBeNull();
    expect(unschedBar?.textContent).toContain("001-102");
    expect(unschedBar?.textContent).toContain("Unscheduled");

    // Switch to Discrepancy Queries view, verify context badges & Open Form jump button
    const queriesTab = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Discrepancy Queries")
    );
    await act(async () => {
      queriesTab?.click();
    });
    const unschedCard = container.querySelector(
      '[data-testid="edc-query-card-qry_unsched_tr_1"]'
    ) as HTMLElement;
    expect(unschedCard).not.toBeNull();
    expect(unschedCard.textContent).toContain("Unscheduled Override");
    expect(unschedCard.textContent).toContain(`Visit: ${screeningVisit.name}`);
    expect(unschedCard.textContent).toContain(`[${trForm.domain}]`);

    // Verify Respond to Clinical Query uses ModalContainer with labelled textarea & 48x48 close button
    const respondBtn = Array.from(unschedCard.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Respond to Query")
    );
    await act(async () => {
      respondBtn?.click();
    });
    const responseDialog = container.querySelector(
      'dialog[aria-labelledby="edc-query-response-title"]'
    );
    expect(responseDialog).not.toBeNull();
    const responseCloseBtn = container.querySelector(
      'button[aria-label="Dismiss query response dialog"]'
    ) as HTMLButtonElement | null;
    expect(responseCloseBtn?.className).toContain("min-h-12");
    expect(responseCloseBtn?.className).toContain("min-w-12");
    expect(
      container.querySelector('label[for="edc-query-response-textarea"]')
    ).not.toBeNull();
    await act(async () => {
      responseCloseBtn?.click();
    });

    // Click Open Form on the unscheduled query card -> jumps directly to 001-102 + Screening + TR form!
    const openFormBtn = Array.from(unschedCard.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Open Form")
    );
    await act(async () => {
      openFormBtn?.click();
    });
    const activeSubjSelect = container.querySelector(
      "#edc-active-subject-select"
    ) as HTMLSelectElement;
    const activeFormSelect = container.querySelector(
      "#edc-crf-form-select"
    ) as HTMLSelectElement;
    expect(activeSubjSelect.value).toBe("001-102");
    expect(activeFormSelect.value).toBe(trForm.id);
    expect(container.textContent).toContain("Unscheduled Override");

    // Upload Snapshot CSV (modifying a field) in LiveEdcSimulator -> opens EdcImportReviewModal and blocks CRA Monitor
    const craRoleBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "CRA Monitor"
    );
    await act(async () => {
      craRoleBtn?.click();
    });

    const dmFieldId = dmForm.sections[0]!.fields[0]!.id;
    const snapshotCsv = exportSimulationSnapshotCsv({
      ...studyWithUnscheduledForm,
      simulationState: {
        ...simWithUnscheduledQuery,
        availableSubjects: ["001-101", "001-102", "001-909"],
        formValues: {
          ...simWithUnscheduledQuery.formValues,
          [`001-909_${screeningVisit.id}_${dmFieldId}`]: 1990,
        },
      },
    });
    const fileInput = container.querySelector(
      'input[aria-label="Import ODM-XML or RFC 4180 CSV file"]'
    ) as HTMLInputElement;
    const snapFile = new File([snapshotCsv], "study-snapshot.csv", {
      type: "text/csv",
    });
    Object.defineProperty(fileInput, "files", {
      value: [snapFile],
      configurable: true,
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(updatedLiveSim).toBeUndefined();
    expect(
      container.querySelector('[data-testid="edc-import-role-blocked-banner"]')
    ).not.toBeNull();
    expect(checkRegulatoryWording(stripNoPhiNotices(container))).toEqual([]);
    expect(findClinicalClaims(container.textContent || "")).toEqual([]);

    // Switch role in modal to Principal Investigator, enter justification, and commit
    const modalRoleSelect = container.querySelector(
      "#edc-import-reviewer-role"
    ) as HTMLSelectElement;
    await act(async () => {
      setNativeValue(modalRoleSelect, "Principal Investigator");
    });
    const unlockConfirmBox = container.querySelector(
      "#edc-import-confirm-unlock"
    ) as HTMLInputElement | null;
    if (unlockConfirmBox) {
      await act(async () => {
        unlockConfirmBox.click();
      });
    }
    const reasonBox = container.querySelector(
      "#edc-import-justification"
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(reasonBox, "Snapshot restore approved by PI");
    });
    const commitBtn = Array.from(container.querySelectorAll("button")).find(
      (b) =>
        b.textContent?.includes("Commit Staged Import") ||
        b.textContent?.includes("Revoke Lock & Commit Import")
    );
    expect(commitBtn?.disabled).toBe(false);
    await act(async () => {
      commitBtn?.click();
    });
    expect(updatedLiveSim?.availableSubjects).toContain("001-909");

    // Also verify ExportImportModal exposes Snapshot CSV preview/export and statistical fallback toggle cleanly
    await act(async () => {
      root.render(
        <ExportImportModal
          study={studyWithUnscheduledForm}
          onImportStudy={vi.fn()}
        />
      );
    });
    const snapshotPill = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Snapshot CSV"
    );
    expect(snapshotPill).toBeDefined();
    await act(async () => {
      snapshotPill?.click();
    });
    const preview = container.querySelector(
      '[data-testid="clinical-csv-preview"]'
    );
    expect(preview?.textContent).toContain("SNAPSHOT_RECORD_TYPE");
    expect(checkRegulatoryWording(stripNoPhiNotices(container))).toEqual([]);
    expect(findClinicalClaims(container.textContent || "")).toEqual([]);
  });

  it("rejects clinical import files and payloads over MAX_EDC_IMPORT_FILE_SIZE_BYTES (5 MB) before parsing or opening the review modal", async () => {
    expect(MAX_EDC_IMPORT_FILE_SIZE_BYTES).toBe(5 * 1024 * 1024);
    expect(formatEdcImportSizeLimitError("  ", 6 * 1024 * 1024)).toContain(
      "Import file (6 MB) exceeds the 5 MB clinical staging limit."
    );
    expect(
      formatEdcImportSizeLimitError("large-odm.xml", 6 * 1024 * 1024)
    ).toContain(
      'Import file "large-odm.xml" (6 MB) exceeds the 5 MB clinical staging limit.'
    );

    const baseStudy = ONCOLOGY_RECIST_PRESET;
    const validCsv = exportSimulationSnapshotCsv(baseStudy);

    // Exact 5 MB fileSizeBytes boundary succeeds
    expect(() =>
      parseEdcImportPayload(
        validCsv,
        "exact-limit.csv",
        baseStudy,
        "snapshot",
        MAX_EDC_IMPORT_FILE_SIZE_BYTES
      )
    ).not.toThrow();

    // 5 MB + 1 byte fileSizeBytes throws immediately
    expect(() =>
      parseEdcImportPayload(
        validCsv,
        "over-limit.xml",
        baseStudy,
        undefined,
        MAX_EDC_IMPORT_FILE_SIZE_BYTES + 1
      )
    ).toThrow(/exceeds the 5 MB clinical staging limit/);

    // Multi-byte UTF-8 payload whose code-unit length < 5M but UTF-8 byte length > 5 MB throws
    const multiByteOverLimit = "€".repeat(
      Math.floor(MAX_EDC_IMPORT_FILE_SIZE_BYTES / 3) + 4
    );
    expect(multiByteOverLimit.length).toBeLessThan(
      MAX_EDC_IMPORT_FILE_SIZE_BYTES
    );
    expect(() =>
      parseEdcImportPayload(multiByteOverLimit, "multibyte.xml", baseStudy)
    ).toThrow(/exceeds the 5 MB clinical staging limit/);

    // 1. LiveEdcSimulator / EdcClinicalDataExchangePanel rejects > 5 MB file before reading file.text()
    const onUpdateSim = vi.fn();
    await act(async () => {
      root = createRoot(container);
      root.render(
        <LiveEdcSimulator
          study={baseStudy}
          onUpdateSimulationState={onUpdateSim}
        />
      );
    });

    const edcFileInput = container.querySelector(
      'input[aria-label="Import ODM-XML or RFC 4180 CSV file"]'
    ) as HTMLInputElement;
    const oversizedOdmFile = new File(["<ODM/>"], "oversized-study.xml", {
      type: "application/xml",
    });
    Object.defineProperty(oversizedOdmFile, "size", {
      value: MAX_EDC_IMPORT_FILE_SIZE_BYTES + 1,
    });
    const edcTextSpy = vi.fn().mockResolvedValue("<ODM/>");
    Object.defineProperty(oversizedOdmFile, "text", { value: edcTextSpy });
    Object.defineProperty(edcFileInput, "files", {
      value: [oversizedOdmFile],
      configurable: true,
    });

    await act(async () => {
      edcFileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(edcTextSpy).not.toHaveBeenCalled();
    expect(onUpdateSim).not.toHaveBeenCalled();
    expect(container.querySelector("dialog")).toBeNull();
    const edcAlert = container.querySelector('[role="alert"]');
    expect(edcAlert?.textContent).toContain('"oversized-study.xml"');
    expect(edcAlert?.textContent).toContain(
      "exceeds the 5 MB clinical staging limit"
    );
    expect(checkRegulatoryWording(stripNoPhiNotices(container))).toEqual([]);
    expect(findClinicalClaims(container.textContent || "")).toEqual([]);

    // 2. ExportImportModal rejects > 5 MB clinical CSV upload, dropzone ODM upload, and pasted payload
    const onImportStudy = vi.fn();
    await act(async () => {
      root.render(
        <ExportImportModal study={baseStudy} onImportStudy={onImportStudy} />
      );
    });

    // 2a. Clinical CSV upload input
    const csvUploadInput = container.querySelector(
      'input[aria-label="Import Clinical Data CSV file"]'
    ) as HTMLInputElement;
    const oversizedCsvFile = new File(
      ["SUBJECT_ID"],
      "oversized-subjects.csv",
      {
        type: "text/csv",
      }
    );
    Object.defineProperty(oversizedCsvFile, "size", {
      value: MAX_EDC_IMPORT_FILE_SIZE_BYTES + 1,
    });
    const csvTextSpy = vi.fn().mockResolvedValue("SUBJECT_ID");
    Object.defineProperty(oversizedCsvFile, "text", { value: csvTextSpy });
    Object.defineProperty(csvUploadInput, "files", {
      value: [oversizedCsvFile],
      configurable: true,
    });

    await act(async () => {
      csvUploadInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(csvTextSpy).not.toHaveBeenCalled();
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.textContent).toContain('"oversized-subjects.csv"');
    expect(container.textContent).toContain(
      "exceeds the 5 MB clinical staging limit"
    );

    // 2b. ImportDropzone inside ExportImportModal rejects > 5 MB ODM file before reading text
    const dropzone = Array.from(
      container.querySelectorAll('[role="button"]')
    ).find((el) =>
      el.getAttribute("aria-label")?.includes("Upload study protocol dropzone")
    ) as HTMLDivElement;
    expect(dropzone).toBeDefined();
    expect(dropzone.getAttribute("aria-label")).toContain("up to 5MB");

    const dropOdmFile = new File(["<ODM/>"], "oversized-drop.xml", {
      type: "application/xml",
    });
    Object.defineProperty(dropOdmFile, "size", {
      value: MAX_EDC_IMPORT_FILE_SIZE_BYTES + 1,
    });
    const dropTextSpy = vi.fn().mockResolvedValue("<ODM/>");
    Object.defineProperty(dropOdmFile, "text", { value: dropTextSpy });

    const dropEvent = new Event("drop", { bubbles: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: {
        files: [dropOdmFile],
        clearData: vi.fn(),
      },
    });

    await act(async () => {
      dropzone.dispatchEvent(dropEvent);
    });

    expect(dropTextSpy).not.toHaveBeenCalled();
    expect(onImportStudy).not.toHaveBeenCalled();
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.textContent).toContain('"oversized-drop.xml"');

    // 2c. Pasted text over 5 MB in ExportImportModal textarea is rejected before parsing
    const pasteBox = container.querySelector(
      "#export-raw-study-import-textarea"
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(pasteBox, "X".repeat(MAX_EDC_IMPORT_FILE_SIZE_BYTES + 8));
    });
    const importBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Import Protocol into Studio")
    );
    await act(async () => {
      importBtn?.click();
    });
    expect(onImportStudy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('"pasted-import"');
    expect(checkRegulatoryWording(stripNoPhiNotices(container))).toEqual([]);
    expect(findClinicalClaims(container.textContent || "")).toEqual([]);
  });
});
