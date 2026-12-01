// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  within,
} from "@testing-library/react";
import { LiveEdcSimulator } from "@/components/crf/Modes/LiveEdcSimulator";
import { FormTestDock } from "@/components/crf/Modes/FormTestDock";
import { WidgetPalette } from "@/components/crf/LeftSidebar/WidgetPalette";
import { FieldRenderer } from "@/components/crf/CenterCanvas/FieldRenderer";
import { FormCanvas } from "@/components/crf/CenterCanvas/FormCanvas";
import { InspectorPanel } from "@/components/crf/RightInspector/InspectorPanel";
import { RepeatingColumnsEditor } from "@/components/crf/RightInspector/RepeatingColumnsEditor";
import { ONCOLOGY_RECIST_PRESET } from "@/lib/crf/presets";
import {
  DEFAULT_REPEAT_KEY,
  DEFAULT_TEST_SCOPE,
  buildScopedTableCellKey,
  buildSimulationCellKey,
  createDefaultRepeatingColumns,
  exportFormToFhirQuestionnaire,
  exportSimulationAuditsCsv,
  exportSimulationQueriesCsv,
  exportSimulationSubjectsCsv,
  exportStudyToCdiscOdmXml,
  extractCapturedFormRows,
  importClinicalCsvIntoSimulationState,
  importFormFromFhirQuestionnaire,
  importStudyFromCdiscOdmXml,
  instantiateAtomicField,
  parseRfc4180Csv,
  reduceEdcSimulationState,
  searchSlashCommands,
  splitSimulationCellKeyRepeat,
  type ConditionalFieldValues,
} from "@/lib/crf";
import type {
  CRFField,
  CRFForm,
  EdcSimulationState,
  StudyProtocol,
} from "@/lib/crf/types";
import {
  checkRegulatoryWording,
  findClinicalClaims,
} from "@/lib/clinical-platform";
import fs from "node:fs";
import path from "node:path";
import { fromAny } from "@total-typescript/shoehorn";
import { validateOdmXml } from "../helpers/odm-xml-schema";
import legacyPreRepeatFixture from "../fixtures/crf-pre-repeat-study-save.json";

describe("CRF Hierarchical Repeat Keys & Repeating Tables", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  describe("AC1: Continuous Log Forms (form_ae_onc) multi-row entry & Part 11 audit trail", () => {
    it("captures Headache on row #1 and Grade 2 Nausea on row #2 as two Initial Entry audit records without overwriting row #1", () => {
      const { container } = render(
        <LiveEdcSimulator study={ONCOLOGY_RECIST_PRESET} />
      );

      // Select [AE] Adverse Events (continuous log form: form_ae_onc) via CRF Form dropdown
      fireEvent.change(screen.getByLabelText(/CRF Form/i), {
        target: { value: "form_ae_onc" },
      });

      // Verify EdcLogFormTable renders with Active FormRepeatKey: #1
      const logTable = screen.getByTestId("edc-log-form-table-form_ae_onc");
      expect(logTable.textContent).toContain("Active FormRepeatKey: #1");

      // Enter "Headache" in AETERM (#ecrf-input-ae-aeterm) on row #1
      const aetermInputRow1 = container.querySelector(
        "#ecrf-input-ae-aeterm"
      ) as HTMLInputElement;
      expect(aetermInputRow1).not.toBeNull();
      fireEvent.change(aetermInputRow1, { target: { value: "Headache" } });
      expect(aetermInputRow1.value).toBe("Headache");
      expect(
        within(logTable).getByTestId("edc-log-row-1").textContent
      ).toContain("Headache");

      // Click "+ Add Log Line" to allocate FormRepeatKey = "2"
      const addLogLineBtn = screen.getByTestId("edc-add-log-line-btn");
      fireEvent.click(addLogLineBtn);
      expect(logTable.textContent).toContain("Active FormRepeatKey: #2");

      // Row #2 input starts blank while row #1 summary retains "Headache"
      const aetermInputRow2 = container.querySelector(
        "#ecrf-input-ae-aeterm"
      ) as HTMLInputElement;
      expect(aetermInputRow2.value).toBe("");
      expect(
        within(logTable).getByTestId("edc-log-row-1").textContent
      ).toContain("Headache");

      // Enter "Grade 2 Nausea" on row #2 — must NOT prompt for Reason-for-Change
      fireEvent.change(aetermInputRow2, {
        target: { value: "Grade 2 Nausea" },
      });
      expect(screen.queryByText(/Reason for Change Required/i)).toBeNull();
      expect(
        within(logTable).getByTestId("edc-log-row-1").textContent
      ).toContain("Headache");
      expect(
        within(logTable).getByTestId("edc-log-row-2").textContent
      ).toContain("Grade 2 Nausea");

      // Live CDISC Clinical Data Exchange panel reflects multi-row FormRepeatKey count
      const exchangeAside = screen.getByRole("complementary", {
        name: /CDISC Clinical Data Exchange/i,
      });
      expect(exchangeAside.textContent).toContain("FormRepeatKey");
      expect(exchangeAside.textContent).toContain("2 log rows");

      // Switch back to row #1 to confirm independent editing state & WCAG 2.5.3 label-in-name
      fireEvent.click(
        within(logTable).getByRole("button", {
          name: "Edit — select log line 1",
        })
      );
      expect(
        within(logTable)
          .getByRole("button", { name: "Active — select log line 1" })
          .getAttribute("aria-pressed")
      ).toBe("true");
      expect(
        (container.querySelector("#ecrf-input-ae-aeterm") as HTMLInputElement)
          .value
      ).toBe("Headache");

      // Open Part 11 Audit Trail and verify two Initial Entry rows with Form #1 and Form #2
      const auditTab = Array.from(container.querySelectorAll("button")).find(
        (btn) => btn.textContent?.includes("Part 11 Audit Trail")
      );
      expect(auditTab).toBeDefined();
      fireEvent.click(auditTab!);

      const auditRows = Array.from(
        container.querySelectorAll("tbody tr")
      ).filter(
        (tr) =>
          tr.textContent?.includes("Initial Entry") &&
          (tr.textContent?.includes("Headache") ||
            tr.textContent?.includes("Grade 2 Nausea"))
      );
      expect(auditRows).toHaveLength(2);
      expect(
        auditRows.some(
          (tr) =>
            tr.textContent?.includes("Headache") &&
            tr.textContent?.includes("Form #1")
        )
      ).toBe(true);
      expect(
        auditRows.some(
          (tr) =>
            tr.textContent?.includes("Grade 2 Nausea") &&
            tr.textContent?.includes("Form #2")
        )
      ).toBe(true);
    });

    it("supports per-row CRA Monitor SDV and retiring log row #2 while preserving row #1", () => {
      const { container } = render(
        <LiveEdcSimulator study={ONCOLOGY_RECIST_PRESET} />
      );

      fireEvent.change(screen.getByLabelText(/CRF Form/i), {
        target: { value: "form_ae_onc" },
      });

      fireEvent.change(container.querySelector("#ecrf-input-ae-aeterm")!, {
        target: { value: "Headache" },
      });
      fireEvent.click(screen.getByTestId("edc-add-log-line-btn"));
      fireEvent.change(container.querySelector("#ecrf-input-ae-aeterm")!, {
        target: { value: "Grade 2 Nausea" },
      });

      // Switch to CRA Monitor and verify SDV on row #2 only
      const craBtn = Array.from(container.querySelectorAll("button")).find(
        (btn) => btn.textContent?.trim() === "CRA Monitor"
      )!;
      fireEvent.click(craBtn);

      const sdvButtons = Array.from(
        container.querySelectorAll("button")
      ).filter((btn) => btn.textContent?.includes("SDV Verify"));
      expect(sdvButtons.length).toBeGreaterThan(0);
      fireEvent.click(sdvButtons[0]!);

      const logTable = screen.getByTestId("edc-log-form-table-form_ae_onc");
      expect(
        within(logTable).getByTestId("edc-log-row-2").textContent
      ).toContain("Verified");
      expect(
        within(logTable).getByTestId("edc-log-row-1").textContent
      ).toContain("Pending");

      // Switch back to Clinical Research Coordinator and retire row #2
      const crcBtn = Array.from(container.querySelectorAll("button")).find(
        (btn) => btn.textContent?.trim() === "Site Coordinator"
      );
      if (crcBtn) fireEvent.click(crcBtn);

      const retireRow2Btn = within(logTable).getByRole("button", {
        name: /Retire log line 2/i,
      });
      fireEvent.click(retireRow2Btn);

      expect(within(logTable).queryByTestId("edc-log-row-2")).toBeNull();
      expect(
        within(logTable).getByTestId("edc-log-row-1").textContent
      ).toContain("Headache");
    });
  });

  describe("AC2: Repeating Table & Repeating Section authoring, preview, FormTestDock, and LiveEdcSimulator", () => {
    it("creates a repeating_table field via /table slash command and WidgetPalette with unique column IDs", () => {
      const matches = searchSlashCommands("/table");
      expect(
        matches.some((m) => m.id === "table" && m.action === "insert_field")
      ).toBe(true);

      const slashField = instantiateAtomicField("table", {
        existingVariableNames: ["TBL_TERM"],
      });
      expect(slashField).not.toBeNull();
      expect(slashField.dataType).toBe("repeating_table");
      expect(slashField.repeatingColumns).toHaveLength(3);
      const colIds = new Set(slashField.repeatingColumns!.map((c) => c.id));
      expect(colIds.size).toBe(3);
      // Avoids colliding with existing TBL_TERM variable name
      expect(
        slashField.repeatingColumns!.every((c) => c.variableName !== "TBL_TERM")
      ).toBe(true);

      // WidgetPalette click inserts Repeating Table (Inline Grid)
      const onAddField = vi.fn();
      render(<WidgetPalette onAddField={onAddField} />);
      fireEvent.click(
        screen.getByRole("button", { name: /Repeating Table \(Inline Grid\)/i })
      );
      expect(onAddField).toHaveBeenCalledTimes(1);
      const added: CRFField = onAddField.mock.calls[0]![0];
      expect(added.dataType).toBe("repeating_table");
      expect(added.repeatingColumns).toHaveLength(3);
    });

    it("configures repeatingColumns in RepeatingColumnsEditor, previews columns in FieldRenderer, and toggles section.isRepeating on canvas & inspector", () => {
      let columns = createDefaultRepeatingColumns();
      const handleColumnsChange = vi.fn((next: CRFField[]) => {
        columns = next;
      });

      const { rerender } = render(
        <RepeatingColumnsEditor
          columns={columns}
          allFieldsInForm={[]}
          codelists={ONCOLOGY_RECIST_PRESET.codelists}
          onChangeColumns={handleColumnsChange}
        />
      );

      // Add a 4th column
      fireEvent.click(screen.getByRole("button", { name: /Add Column/i }));
      expect(handleColumnsChange).toHaveBeenCalled();
      expect(columns).toHaveLength(4);

      rerender(
        <RepeatingColumnsEditor
          columns={columns}
          allFieldsInForm={[]}
          codelists={ONCOLOGY_RECIST_PRESET.codelists}
          onChangeColumns={handleColumnsChange}
        />
      );
      expect(screen.getByTestId("repeating-col-editor-3")).toBeDefined();

      // Render FieldRenderer preview with configured columns
      const tableField: CRFField = {
        id: "fld_lesion_tbl",
        variableName: "TR_TBL",
        label: "Target Lesion Measurements",
        dataType: "repeating_table",
        columnSpan: 12,
        required: true,
        repeatingColumns: columns,
      };

      cleanup();
      render(
        <FieldRenderer
          field={tableField}
          codelists={ONCOLOGY_RECIST_PRESET.codelists}
          isSelected={true}
          onSelect={vi.fn()}
          onDuplicate={vi.fn()}
          onDelete={vi.fn()}
        />
      );

      const preview = screen.getByTestId(
        "repeating-table-preview-fld_lesion_tbl"
      );
      for (const col of columns) {
        expect(preview.textContent).toContain(col.label);
        expect(preview.textContent).toContain(col.variableName);
      }

      // Toggle section.isRepeating in InspectorPanel & verify FormCanvas badge
      cleanup();
      const baseForm: CRFForm = {
        id: "form_tr_custom",
        name: "Tumor Measurements",
        domain: "TR",
        description: "Target lesions",
        version: "1.0",
        sections: [
          {
            id: "sec_lesions",
            title: "Target Lesions",
            isRepeating: false,
            fields: [tableField],
          },
        ],
        rules: [],
      };

      const onUpdateFormMeta = vi.fn();
      render(
        <InspectorPanel
          form={baseForm}
          selectedField={null}
          codelists={ONCOLOGY_RECIST_PRESET.codelists}
          reviewThreads={[]}
          reviewAuthor={{ name: "Designer", role: "Data Manager" }}
          onReviewAuthorChange={vi.fn()}
          onAddReviewComment={vi.fn()}
          onSetReviewThreadStatus={vi.fn()}
          onCommitReviewTargetChange={vi.fn()}
          onUpdateField={vi.fn()}
          onUpdateRules={vi.fn()}
          onUpdateFormMeta={onUpdateFormMeta}
          onSaveCodelist={vi.fn()}
          onClose={vi.fn()}
        />
      );

      const secRepeatCheckbox = screen.getByRole("checkbox", {
        name: /Repeatable section Target Lesions/i,
      });
      fireEvent.click(secRepeatCheckbox);
      expect(onUpdateFormMeta).toHaveBeenCalledWith({
        sections: [
          expect.objectContaining({ id: "sec_lesions", isRepeating: true }),
        ],
      });

      cleanup();
      const repeatingForm: CRFForm = {
        ...baseForm,
        sections: [
          { ...baseForm.sections[0]!, isRepeating: true, repeatMax: 5 },
        ],
      };
      const onCanvasUpdateFormMeta = vi.fn();
      render(
        <FormCanvas
          form={repeatingForm}
          codelists={ONCOLOGY_RECIST_PRESET.codelists}
          selectedFieldId={null}
          viewport="desktop"
          onChangeViewport={vi.fn()}
          onSelectField={vi.fn()}
          onDuplicateField={vi.fn()}
          onDeleteField={vi.fn()}
          onUpdateField={vi.fn()}
          onAddSection={vi.fn()}
          onDeleteSection={vi.fn()}
          onUpdateSectionTitle={vi.fn()}
          onUpdateFormMeta={onCanvasUpdateFormMeta}
          onOpenPalette={vi.fn()}
        />
      );
      expect(screen.getAllByText(/REPEATING/i).length).toBeGreaterThan(0);

      // WCAG 2.5.3 (axe label-content-name-mismatch): accessible name starts with visible "Repeat"
      expect(
        screen.queryByRole("button", { name: /Toggle repeating rows/i })
      ).toBeNull();
      const repeatSectionBtn = screen.getByRole("button", {
        name: "Repeat rows for Target Lesions",
      });
      expect(repeatSectionBtn.getAttribute("aria-pressed")).toBe("true");
      expect(repeatSectionBtn.textContent).toContain("Repeat");
      fireEvent.click(repeatSectionBtn);
      expect(onCanvasUpdateFormMeta).toHaveBeenCalledWith({
        sections: [
          expect.objectContaining({ id: "sec_lesions", isRepeating: false }),
        ],
      });
    });

    it("supports multi-row tabular entry, Fill sample, and Reset in FormTestDock and LiveEdcSimulator", () => {
      const tableForm: CRFForm = {
        id: "form_labs_grid",
        name: "Local Lab Panel",
        domain: "LB",
        description: "Inline lab panel",
        version: "1.0",
        sections: [
          {
            id: "sec_vitals_rep",
            title: "Repeated Orthostatic Vitals",
            isRepeating: true,
            repeatMax: 4,
            fields: [
              {
                id: "fld_sysbp",
                variableName: "SYSBP",
                label: "Systolic BP",
                dataType: "number",
                unit: "mmHg",
                columnSpan: 6,
                required: true,
              },
            ],
          },
          {
            id: "sec_lab_tbl",
            title: "Inline Chemistry Grid",
            fields: [
              {
                id: "fld_chem_tbl",
                variableName: "LB_GRID",
                label: "Chemistry Results",
                dataType: "repeating_table",
                columnSpan: 12,
                required: false,
                repeatingColumns: [
                  {
                    id: "col_lbtest",
                    variableName: "LBTEST",
                    label: "Analyte",
                    dataType: "text",
                    columnSpan: 6,
                    required: true,
                  },
                  {
                    id: "col_lborres",
                    variableName: "LBORRES",
                    label: "Result",
                    dataType: "number",
                    unit: "mg/dL",
                    columnSpan: 6,
                    required: true,
                  },
                ],
              },
            ],
          },
        ],
        rules: [],
      };

      // 1. Stateful FormTestDock harness
      const StatefulDock: React.FC = () => {
        const [vals, setVals] = React.useState<ConditionalFieldValues>({});
        return (
          <div>
            <FormTestDock
              isOpen={true}
              form={tableForm}
              values={vals}
              scope={DEFAULT_TEST_SCOPE}
              onChangeValues={setVals}
              onClose={vi.fn()}
            />
            <pre data-testid="dock-values-json">{JSON.stringify(vals)}</pre>
          </div>
        );
      };

      render(<StatefulDock />);

      const dockTable = screen.getByTestId("test-dock-table-fld_chem_tbl");
      const analyteRow1 = within(dockTable).getByLabelText(
        "Analyte row 1"
      ) as HTMLInputElement;
      fireEvent.change(analyteRow1, { target: { value: "Creatinine" } });

      fireEvent.click(
        within(dockTable).getByRole("button", { name: /Add Row/i })
      );
      const analyteRow2 = within(dockTable).getByLabelText(
        "Analyte row 2"
      ) as HTMLInputElement;
      fireEvent.change(analyteRow2, { target: { value: "Bilirubin" } });

      const storedAfterManual = JSON.parse(
        screen.getByTestId("dock-values-json").textContent || "{}"
      ) as ConditionalFieldValues;
      expect(
        storedAfterManual[
          buildScopedTableCellKey(DEFAULT_TEST_SCOPE, "col_lbtest", "1")
        ]
      ).toBe("Creatinine");
      expect(
        storedAfterManual[
          buildScopedTableCellKey(DEFAULT_TEST_SCOPE, "col_lbtest", "2")
        ]
      ).toBe("Bilirubin");

      // Fill sample populates multi-row sample values; Reset clears them
      fireEvent.click(screen.getByRole("button", { name: /Reset/i }));
      fireEvent.click(screen.getByRole("button", { name: /Fill sample/i }));
      const storedAfterSample = JSON.parse(
        screen.getByTestId("dock-values-json").textContent || "{}"
      ) as ConditionalFieldValues;
      expect(
        storedAfterSample[
          buildScopedTableCellKey(DEFAULT_TEST_SCOPE, "col_lbtest", "1")
        ]
      ).toBeDefined();
      expect(
        storedAfterSample[
          buildScopedTableCellKey(DEFAULT_TEST_SCOPE, "col_lbtest", "2")
        ]
      ).toBeDefined();

      // 2. LiveEdcSimulator with repeating section + repeating_table
      cleanup();
      const customStudy: StudyProtocol = {
        ...ONCOLOGY_RECIST_PRESET,
        forms: [tableForm],
        visits: [
          {
            id: "v_day1",
            oid: "SE.DAY1",
            name: "Cycle 1 Day 1",
            targetDay: 1,
            windowBefore: 0,
            windowAfter: 2,
            visitType: "Scheduled",
            assignedFormIds: [tableForm.id],
          },
        ],
      };

      render(<LiveEdcSimulator study={customStudy} />);

      // Repeating section row #1 & #2
      const sysbpRow1 = screen.getByLabelText(
        /Systolic BP/i
      ) as HTMLInputElement;
      fireEvent.change(sysbpRow1, { target: { value: "122" } });
      expect(sysbpRow1.value).toBe("122");

      fireEvent.click(screen.getByTestId("edc-add-section-row-sec_vitals_rep"));
      const sysbpRow2 = screen.getByLabelText(
        /Systolic BP/i
      ) as HTMLInputElement;
      expect(sysbpRow2.value).toBe("");
      fireEvent.change(sysbpRow2, { target: { value: "116" } });
      expect(sysbpRow2.value).toBe("116");

      // Repeating table row #1 & #2
      const edcTable = screen.getByTestId("edc-repeating-table-fld_chem_tbl");
      fireEvent.change(within(edcTable).getByLabelText("Analyte row 1"), {
        target: { value: "ALT" },
      });
      fireEvent.change(within(edcTable).getByLabelText("Result row 1"), {
        target: { value: "34" },
      });

      fireEvent.click(screen.getByTestId("edc-add-table-row-fld_chem_tbl"));
      fireEvent.change(within(edcTable).getByLabelText("Analyte row 2"), {
        target: { value: "AST" },
      });
      fireEvent.change(within(edcTable).getByLabelText("Result row 2"), {
        target: { value: "29" },
      });

      expect(
        (within(edcTable).getByLabelText("Analyte row 1") as HTMLInputElement)
          .value
      ).toBe("ALT");
      expect(
        (within(edcTable).getByLabelText("Analyte row 2") as HTMLInputElement)
          .value
      ).toBe("AST");
    });
  });

  describe("AC3: CDISC ODM-XML v1.3.2 multi-row FormRepeatKey & ItemGroupRepeatKey round-trip & XSD validation", () => {
    it("imports external ODM-XML with multiple FormRepeatKey and ItemGroupRepeatKey blocks without row loss and re-exports XSD-valid ODM 1.3.2", async () => {
      const externalOdmXml = `<?xml version="1.0" encoding="UTF-8"?>
<ODM xmlns="http://www.cdisc.org/ns/odm/v1.3"
     FileType="Snapshot"
     FileOID="ODM.EXT.REPEAT.01"
     CreationDateTime="2026-10-01T10:00:00Z"
     ODMVersion="1.3.2">
  <Study OID="STUDY.EXT_ONC">
    <GlobalVariables>
      <StudyName>External Multi-Repeat Oncology Study</StudyName>
      <StudyDescription>Phase II Trial</StudyDescription>
      <ProtocolName>EXT-ONC-202</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID="MDV.1.0" Name="Version 1.0">
      <Protocol>
        <StudyEventRef StudyEventOID="SE.C1D1" OrderNumber="1" Mandatory="Yes"/>
      </Protocol>
      <StudyEventDef OID="SE.C1D1" Name="Cycle 1 Day 1" Repeating="No" Type="Scheduled">
        <FormRef FormOID="FORM.AE_LOG" OrderNumber="1" Mandatory="Yes"/>
        <FormRef FormOID="FORM.TR_ASSESS" OrderNumber="2" Mandatory="Yes"/>
      </StudyEventDef>
      <FormDef OID="FORM.AE_LOG" Name="Adverse Events" Repeating="Yes">
        <ItemGroupRef ItemGroupOID="IG.AE.MAIN" OrderNumber="1" Mandatory="Yes"/>
      </FormDef>
      <FormDef OID="FORM.TR_ASSESS" Name="Tumor Assessment" Repeating="No">
        <ItemGroupRef ItemGroupOID="IG.TR.LESIONS" OrderNumber="1" Mandatory="Yes"/>
      </FormDef>
      <ItemGroupDef OID="IG.AE.MAIN" Name="AE Details" Repeating="No">
        <ItemRef ItemOID="IT.AE_LOG.AETERM" OrderNumber="1" Mandatory="Yes"/>
        <ItemRef ItemOID="IT.AE_LOG.AETOXGR" OrderNumber="2" Mandatory="Yes"/>
      </ItemGroupDef>
      <ItemGroupDef OID="IG.TR.LESIONS" Name="Target Lesions" Repeating="Yes">
        <ItemRef ItemOID="IT.TR_ASSESS.TRLNKID" OrderNumber="1" Mandatory="Yes"/>
        <ItemRef ItemOID="IT.TR_ASSESS.TRORRES" OrderNumber="2" Mandatory="Yes"/>
      </ItemGroupDef>
      <ItemDef OID="IT.AE_LOG.AETERM" Name="AETERM" DataType="text">
        <Question><TranslatedText xml:lang="en">Adverse Event Term</TranslatedText></Question>
      </ItemDef>
      <ItemDef OID="IT.AE_LOG.AETOXGR" Name="AETOXGR" DataType="integer">
        <Question><TranslatedText xml:lang="en">CTCAE Grade</TranslatedText></Question>
      </ItemDef>
      <ItemDef OID="IT.TR_ASSESS.TRLNKID" Name="TRLNKID" DataType="text">
        <Question><TranslatedText xml:lang="en">Lesion ID</TranslatedText></Question>
      </ItemDef>
      <ItemDef OID="IT.TR_ASSESS.TRORRES" Name="TRORRES" DataType="float">
        <Question><TranslatedText xml:lang="en">Longest Diameter (mm)</TranslatedText></Question>
      </ItemDef>
    </MetaDataVersion>
  </Study>
  <ClinicalData StudyOID="STUDY.EXT_ONC" MetaDataVersionOID="MDV.1.0">
    <SubjectData SubjectKey="SUBJ-001">
      <StudyEventData StudyEventOID="SE.C1D1">
        <FormData FormOID="FORM.AE_LOG" FormRepeatKey="1">
          <ItemGroupData ItemGroupOID="IG.AE.MAIN">
            <ItemData ItemOID="IT.AE_LOG.AETERM" Value="Headache"/>
            <ItemData ItemOID="IT.AE_LOG.AETOXGR" Value="1"/>
          </ItemGroupData>
        </FormData>
        <FormData FormOID="FORM.AE_LOG" FormRepeatKey="2">
          <ItemGroupData ItemGroupOID="IG.AE.MAIN">
            <ItemData ItemOID="IT.AE_LOG.AETERM" Value="Grade 2 Nausea"/>
            <ItemData ItemOID="IT.AE_LOG.AETOXGR" Value="2"/>
          </ItemGroupData>
        </FormData>
        <FormData FormOID="FORM.TR_ASSESS" FormRepeatKey="1">
          <ItemGroupData ItemGroupOID="IG.TR.LESIONS" ItemGroupRepeatKey="1">
            <ItemData ItemOID="IT.TR_ASSESS.TRLNKID" Value="TL-01"/>
            <ItemData ItemOID="IT.TR_ASSESS.TRORRES" Value="24.5"/>
          </ItemGroupData>
          <ItemGroupData ItemGroupOID="IG.TR.LESIONS" ItemGroupRepeatKey="2">
            <ItemData ItemOID="IT.TR_ASSESS.TRLNKID" Value="TL-02"/>
            <ItemData ItemOID="IT.TR_ASSESS.TRORRES" Value="18.0"/>
          </ItemGroupData>
          <ItemGroupData ItemGroupOID="IG.TR.LESIONS" ItemGroupRepeatKey="3">
            <ItemData ItemOID="IT.TR_ASSESS.TRLNKID" Value="TL-03"/>
            <ItemData ItemOID="IT.TR_ASSESS.TRORRES" Value="12.2"/>
          </ItemGroupData>
        </FormData>
      </StudyEventData>
    </SubjectData>
  </ClinicalData>
</ODM>`;

      const imported = importStudyFromCdiscOdmXml(externalOdmXml);
      expect(imported.simulationState).toBeDefined();

      const aeForm = imported.forms.find((f) => f.isLogForm)!;
      const trForm = imported.forms.find((f) => !f.isLogForm)!;
      expect(aeForm).toBeDefined();
      expect(trForm).toBeDefined();
      expect(trForm.sections[0]?.isRepeating).toBe(true);

      const aetermFieldId = aeForm.sections[0]!.fields.find(
        (f) => f.variableName === "AETERM"
      )!.id;
      const trlnkidFieldId = trForm.sections[0]!.fields.find(
        (f) => f.variableName === "TRLNKID"
      )!.id;
      const trorresFieldId = trForm.sections[0]!.fields.find(
        (f) => f.variableName === "TRORRES"
      )!.id;

      const aeRows = extractCapturedFormRows(aeForm, imported);
      expect(aeRows).toHaveLength(2);
      expect(
        aeRows.map((r) => [r.formRepeatKey, r.values[aetermFieldId]])
      ).toEqual([
        ["1", "Headache"],
        ["2", "Grade 2 Nausea"],
      ]);

      const trRows = extractCapturedFormRows(trForm, imported);
      expect(trRows).toHaveLength(3);
      expect(
        trRows.map((r) => [
          r.itemGroupRepeatKey,
          r.values[trlnkidFieldId],
          r.values[trorresFieldId],
        ])
      ).toEqual([
        ["1", "TL-01", 24.5],
        ["2", "TL-02", 18],
        ["3", "TL-03", 12.2],
      ]);

      // Re-export and validate against official CDISC ODM v1.3.2 XSD
      const reExportedXml = exportStudyToCdiscOdmXml({
        ...imported,
        auditTrail: [],
      });
      expect(reExportedXml).toContain('FormRepeatKey="1"');
      expect(reExportedXml).toContain('FormRepeatKey="2"');
      expect(reExportedXml).toContain('ItemGroupRepeatKey="1"');
      expect(reExportedXml).toContain('ItemGroupRepeatKey="2"');
      expect(reExportedXml).toContain('ItemGroupRepeatKey="3"');

      const xsdErrors = await validateOdmXml({ roundtrip: reExportedXml });
      expect(xsdErrors.roundtrip).toEqual([]);

      // Also validate ODM export for a study containing a repeating_table field + multi-row data
      const tableField: CRFField = {
        id: "fld_cm_tbl",
        variableName: "CM_TBL",
        label: "Concomitant Medications Grid",
        dataType: "repeating_table",
        columnSpan: 12,
        required: false,
        repeatingColumns: [
          {
            id: "col_cmtrt",
            variableName: "CMTRT",
            label: "Medication",
            dataType: "text",
            columnSpan: 6,
            required: true,
          },
          {
            id: "col_cmdose",
            variableName: "CMDOSE",
            label: "Dose",
            dataType: "number",
            unit: "mg",
            columnSpan: 6,
            required: false,
          },
        ],
      };
      const studyWithTable: StudyProtocol = {
        ...imported,
        auditTrail: [],
        forms: [
          ...imported.forms,
          {
            id: "form_cm_grid",
            name: "ConMeds Table",
            domain: "CM",
            description: "Inline ConMeds",
            version: "1.0",
            sections: [
              { id: "sec_cm", title: "Medications", fields: [tableField] },
            ],
            rules: [],
          },
        ],
        visits: imported.visits.map((v) => ({
          ...v,
          assignedFormIds: [...v.assignedFormIds, "form_cm_grid"],
        })),
        simulationState: {
          ...imported.simulationState!,
          formValues: {
            ...imported.simulationState!.formValues,
            [buildSimulationCellKey(
              "SUBJ-001",
              imported.visits[0]!.id,
              "col_cmtrt",
              "1",
              "1"
            )]: "Ondansetron",
            [buildSimulationCellKey(
              "SUBJ-001",
              imported.visits[0]!.id,
              "col_cmdose",
              "1",
              "1"
            )]: 8,
            [buildSimulationCellKey(
              "SUBJ-001",
              imported.visits[0]!.id,
              "col_cmtrt",
              "1",
              "2"
            )]: "Acetaminophen",
            [buildSimulationCellKey(
              "SUBJ-001",
              imported.visits[0]!.id,
              "col_cmdose",
              "1",
              "2"
            )]: 500,
          },
        },
      };

      const tableOdmXml = exportStudyToCdiscOdmXml(studyWithTable);
      const tableXsdErrors = await validateOdmXml({ tableOdm: tableOdmXml });
      expect(tableXsdErrors.tableOdm).toEqual([]);

      const reImportedTableStudy = importStudyFromCdiscOdmXml(tableOdmXml);
      const cmFormBack = reImportedTableStudy.forms.find(
        (f) => f.id === "form_cm_grid"
      )!;
      const cmTableBack = cmFormBack.sections[0]!.fields.find(
        (f) => f.id === "fld_cm_tbl"
      )!;
      expect(cmTableBack.dataType).toBe("repeating_table");
      expect(cmTableBack.repeatingColumns?.map((c) => c.variableName)).toEqual([
        "CMTRT",
        "CMDOSE",
      ]);
      expect(
        reImportedTableStudy.simulationState?.formValues?.[
          buildSimulationCellKey(
            "SUBJ-001",
            reImportedTableStudy.visits[0]!.id,
            cmTableBack.repeatingColumns![0]!.id,
            "1",
            "2"
          )
        ]
      ).toBe("Acetaminophen");
    });
  });

  describe("AC4: HL7 FHIR R4 Questionnaire repeating_table gtable export & round-trip", () => {
    it("emits repeats: true, questionnaire-itemControl gtable extension, and child column items, and round-trips cleanly", () => {
      const formWithGtable: CRFForm = {
        id: "form_pk_samples",
        name: "PK Blood Draws",
        domain: "PC",
        description: "Serial PK sampling table",
        version: "1.0",
        sections: [
          {
            id: "sec_pk",
            title: "Serial Draws",
            fields: [
              {
                id: "fld_pk_tbl",
                variableName: "PC_TBL",
                label: "PK Draw Schedule",
                dataType: "repeating_table",
                columnSpan: 12,
                required: true,
                repeatingColumns: [
                  {
                    id: "col_pctpt",
                    variableName: "PCTPT",
                    label: "Nominal Timepoint",
                    dataType: "text",
                    columnSpan: 4,
                    required: true,
                  },
                  {
                    id: "col_pcvol",
                    variableName: "PCVOL",
                    label: "Sample Volume",
                    dataType: "number",
                    unit: "mL",
                    columnSpan: 4,
                    required: true,
                  },
                  {
                    id: "col_pcfast",
                    variableName: "PCFAST",
                    label: "Fasting Confirmed",
                    dataType: "checkbox",
                    columnSpan: 4,
                    required: false,
                  },
                ],
              },
            ],
          },
        ],
        rules: [],
      };

      const questionnaire = exportFormToFhirQuestionnaire(
        formWithGtable,
        ONCOLOGY_RECIST_PRESET
      ) as {
        resourceType: string;
        item: Array<{
          linkId: string;
          type: string;
          item?: Array<{
            linkId: string;
            type: string;
            repeats?: boolean;
            required?: boolean;
            extension?: Array<{
              url: string;
              valueCodeableConcept?: {
                coding?: Array<{ system?: string; code?: string }>;
              };
            }>;
            item?: Array<{
              linkId: string;
              text: string;
              type: string;
              required?: boolean;
            }>;
          }>;
        }>;
      };

      expect(questionnaire.resourceType).toBe("Questionnaire");
      const sectionItem = questionnaire.item[0]!;
      const gtableItem = sectionItem.item![0]!;
      expect(gtableItem.type).toBe("group");
      expect(gtableItem.repeats).toBe(true);
      expect(gtableItem.required).toBe(true);

      const itemControlExt = gtableItem.extension?.find(
        (ext) =>
          ext.url ===
          "http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl"
      );
      expect(itemControlExt).toBeDefined();
      expect(itemControlExt?.valueCodeableConcept?.coding?.[0]?.code).toBe(
        "gtable"
      );

      expect(gtableItem.item).toHaveLength(3);
      expect(gtableItem.item?.map((child) => child.type)).toEqual([
        "string",
        "decimal",
        "open-choice",
      ]);

      // Round-trip back into a CRFForm
      const importedForm = importFormFromFhirQuestionnaire(
        JSON.stringify(questionnaire)
      );
      const roundTrippedField = importedForm.sections[0]!.fields[0]!;
      expect(roundTrippedField.dataType).toBe("repeating_table");
      expect(roundTrippedField.repeatingColumns).toHaveLength(3);
      expect(
        roundTrippedField.repeatingColumns?.map((c) => c.variableName)
      ).toEqual(["PCTPT", "PCVOL", "PCFAST"]);
      expect(roundTrippedField.repeatingColumns?.[1]?.unit).toBe("mL");
    });
  });

  describe("AC5: Backward compatibility, 18-col & legacy 16-col CSV, CWE-1236 neutralization & 48x48px touch targets", () => {
    it("preserves legacy composite cell key format for (1, 1) and round-trips explicit repeat tokens for (>1) instances", () => {
      const legacyKey = buildSimulationCellKey(
        "001-101",
        "v_scr",
        "fld_age",
        DEFAULT_REPEAT_KEY,
        DEFAULT_REPEAT_KEY
      );
      expect(legacyKey).toBe("001-101_v_scr_fld_age");

      const repeatKey = buildSimulationCellKey(
        "001-101",
        "v_scr",
        "fld_aeterm",
        "2",
        "3"
      );
      expect(repeatKey).toBe("001-101_v_scr::rk:2:3::fld_aeterm");

      const parsedDefault = splitSimulationCellKeyRepeat(legacyKey);
      expect(parsedDefault).toEqual({
        legacyCompositeKey: "001-101_v_scr_fld_age",
        formRepeatKey: "1",
        itemGroupRepeatKey: "1",
        hasExplicitRepeatToken: false,
      });

      const parsedRepeat = splitSimulationCellKeyRepeat(repeatKey);
      expect(parsedRepeat).toEqual({
        legacyCompositeKey: "001-101_v_scr_fld_aeterm",
        formRepeatKey: "2",
        itemGroupRepeatKey: "3",
        hasExplicitRepeatToken: true,
      });
    });

    it("round-trips 18-column CSVs with repeat keys, imports legacy 16-column CSVs cleanly, and neutralizes CWE-1236 formula payloads", () => {
      const visit = ONCOLOGY_RECIST_PRESET.visits[0]!;
      const aeForm = ONCOLOGY_RECIST_PRESET.forms.find(
        (f) => f.id === "form_ae_onc"
      )!;
      const aetermField = aeForm.sections
        .flatMap((s) => s.fields)
        .find((f) => f.variableName === "AETERM")!;

      const simState: EdcSimulationState = {
        availableSubjects: ["001-101"],
        formValues: {
          [buildSimulationCellKey(
            "001-101",
            visit.id,
            aetermField.id,
            "1",
            "1"
          )]: "Headache",
          [buildSimulationCellKey(
            "001-101",
            visit.id,
            aetermField.id,
            "2",
            "1"
          )]: "=CMD|' /C calc'!A0",
        },
        sdvMap: {},
        lockedForms: {},
        queries: [
          {
            id: "q_rep_2",
            subjectId: "001-101",
            visitId: visit.id,
            formId: aeForm.id,
            fieldId: aetermField.id,
            fieldName: "AETERM",
            formRepeatKey: "2",
            itemGroupRepeatKey: "1",
            severity: "warning",
            status: "Open",
            message: "+SUM(A1:A2) verify term",
            raisedBy: "System",
            raisedAt: "2026-10-01T12:00:00Z",
          },
        ],
        auditLog: [
          {
            id: "aud_rep_2",
            timestamp: "2026-10-01T12:00:00Z",
            changedBy: "S. Jenkins, RN",
            userRole: "Site Coordinator",
            actionType: "FIELD_UPDATE",
            action: "Initial Entry",
            subjectId: "001-101",
            formId: aeForm.id,
            fieldId: aetermField.id,
            fieldName: "AETERM",
            formRepeatKey: "2",
            itemGroupRepeatKey: "1",
            previousValue: "",
            newValue: "=CMD|' /C calc'!A0",
            reasonForChange: "Initial Entry",
          },
        ],
        signatures: [],
      };

      const studyWithSim: StudyProtocol = {
        ...ONCOLOGY_RECIST_PRESET,
        visits: ONCOLOGY_RECIST_PRESET.visits.map((v, idx) =>
          idx === 0 && !v.assignedFormIds.includes(aeForm.id)
            ? { ...v, assignedFormIds: [...v.assignedFormIds, aeForm.id] }
            : v
        ),
        simulationState: simState,
      };

      const subjectsCsv = exportSimulationSubjectsCsv(studyWithSim);
      const parsedSubjects = parseRfc4180Csv(subjectsCsv);
      expect(parsedSubjects[0]).toHaveLength(18);
      expect(parsedSubjects[0]).toContain("FORM_REPEAT_KEY");
      expect(parsedSubjects[0]).toContain("ITEM_GROUP_REPEAT_KEY");

      // CWE-1236 formula neutralization prefixes dangerous leading '=' with "'" in raw CSV output
      // while parseRfc4180Csv strips the prefix on import so round-tripping is lossless
      expect(subjectsCsv).toContain("'=CMD|' /C calc'!A0");
      const valueColIdx = parsedSubjects[0]!.indexOf("VALUE");
      const parsedValues = parsedSubjects
        .slice(1)
        .map((row) => row[valueColIdx]);
      expect(parsedValues).toContain("=CMD|' /C calc'!A0");

      const queriesCsv = exportSimulationQueriesCsv(studyWithSim);
      const parsedQueries = parseRfc4180Csv(queriesCsv);
      expect(parsedQueries[0]).toContain("FORM_REPEAT_KEY");
      expect(queriesCsv).toContain("'+SUM(A1:A2) verify term");

      const auditsCsv = exportSimulationAuditsCsv(studyWithSim);
      const parsedAudits = parseRfc4180Csv(auditsCsv);
      expect(parsedAudits[0]).toContain("FORM_REPEAT_KEY");
      expect(auditsCsv).toContain("'=CMD|' /C calc'!A0");

      // Re-import 18-column Subjects CSV into fresh simulation state
      const emptySim: EdcSimulationState = {
        availableSubjects: [],
        formValues: {},
        sdvMap: {},
        lockedForms: {},
        queries: [],
        auditLog: [],
        signatures: [],
      };
      const reImported18 = importClinicalCsvIntoSimulationState(
        subjectsCsv,
        studyWithSim,
        emptySim,
        "subjects"
      ).simulationState;
      expect(
        reImported18.formValues?.[
          buildSimulationCellKey("001-101", visit.id, aetermField.id, "1", "1")
        ]
      ).toBe("Headache");
      expect(
        reImported18.formValues?.[
          buildSimulationCellKey("001-101", visit.id, aetermField.id, "2", "1")
        ]
      ).toBeDefined();

      // Legacy 16-column Subjects CSV (without FORM_REPEAT_KEY / ITEM_GROUP_REPEAT_KEY)
      const legacyHeader = parsedSubjects[0]!.filter(
        (h) => h !== "FORM_REPEAT_KEY" && h !== "ITEM_GROUP_REPEAT_KEY"
      );
      expect(legacyHeader).toHaveLength(16);
      const frIdx = parsedSubjects[0]!.indexOf("FORM_REPEAT_KEY");
      const igrIdx = parsedSubjects[0]!.indexOf("ITEM_GROUP_REPEAT_KEY");
      const row1WithoutRepeatCols = parsedSubjects[1]!.filter(
        (_, i) => i !== frIdx && i !== igrIdx
      );
      const legacy16Csv = [
        legacyHeader.join(","),
        row1WithoutRepeatCols
          .map((c) => `"${c.replace(/"/g, '""')}"`)
          .join(","),
      ].join("\r\n");

      const importedLegacy = importClinicalCsvIntoSimulationState(
        legacy16Csv,
        studyWithSim,
        emptySim,
        "subjects"
      ).simulationState;
      expect(
        importedLegacy.formValues?.[`001-101_${visit.id}_${aetermField.id}`]
      ).toBe("Headache");
    });

    it("enforces regulatory wording hygiene and WCAG 2.1 AA 48px (min-h-12) touch targets on new repeating controls", () => {
      render(<LiveEdcSimulator study={ONCOLOGY_RECIST_PRESET} />);

      fireEvent.change(screen.getByLabelText(/CRF Form/i), {
        target: { value: "form_ae_onc" },
      });

      const logTable = screen.getByTestId("edc-log-form-table-form_ae_onc");
      const exchangeAside = screen.getByRole("complementary", {
        name: /CDISC Clinical Data Exchange/i,
      });
      expect(checkRegulatoryWording(logTable.textContent || "")).toEqual([]);
      expect(checkRegulatoryWording(exchangeAside.textContent || "")).toEqual(
        []
      );
      expect(findClinicalClaims(logTable.textContent || "")).toEqual([]);

      const addLogBtn = screen.getByTestId("edc-add-log-line-btn");
      expect(addLogBtn.className).toContain("min-h-12");

      const selectRow1Btn = screen.getByRole("button", {
        name: "Active — select log line 1",
      });
      expect(selectRow1Btn.className).toContain("min-h-12");

      const retireRow1Btn = screen.getByRole("button", {
        name: /Retire log line 1/i,
      });
      expect(retireRow1Btn.className).toContain("min-h-12");
    });

    it("loads a pre-change study fixture (legacy keys only), runs the simulation, and exports ODM-XML and CSVs byte-identical to main", () => {
      const loadedStudy: StudyProtocol = fromAny(
        structuredClone(legacyPreRepeatFixture.study)
      );
      let sim = loadedStudy.simulationState!;

      sim = reduceEdcSimulationState(loadedStudy, sim, {
        type: "UPDATE_FIELD_VALUE",
        role: "Site Coordinator",
        subjectId: "001-101",
        visitId: "v_c1d1",
        formId: "form_vs",
        fieldId: "fld_weight",
        value: 81,
        timestamp: "2026-06-16T09:00:00Z",
      });
      sim = reduceEdcSimulationState(loadedStudy, sim, {
        type: "UPDATE_FIELD_VALUE",
        role: "Site Coordinator",
        subjectId: "001-101",
        visitId: "v_c1d1",
        formId: "form_ae",
        fieldId: "fld_aetoxgr",
        value: 1,
        timestamp: "2026-06-16T09:05:00Z",
      });
      sim = reduceEdcSimulationState(loadedStudy, sim, {
        type: "TOGGLE_SDV",
        role: "CRA Monitor",
        subjectId: "001-101",
        visitId: "v_c1d1",
        formId: "form_vs",
        fieldId: "fld_weight",
        timestamp: "2026-06-16T09:10:00Z",
      });
      sim = reduceEdcSimulationState(loadedStudy, sim, {
        type: "SAVE_FORM",
        role: "Site Coordinator",
        subjectId: "001-101",
        visitId: "v_c1d1",
        formId: "form_vs",
        timestamp: "2026-06-16T09:15:00Z",
      });
      sim = reduceEdcSimulationState(loadedStudy, sim, {
        type: "RAISE_QUERY",
        input: {
          subjectId: "001-101",
          visitId: "v_c1d1",
          formId: "form_ae",
          fieldId: "fld_aeterm",
          severity: "warning",
          message: "Confirm verbatim term against source chart.",
          actor: "D. Patel, CCDM",
          userRole: "Data Manager",
          timestamp: "2026-06-16T09:20:00Z",
        },
      });
      sim = reduceEdcSimulationState(loadedStudy, sim, {
        type: "LOCK_FORM",
        role: "Principal Investigator",
        subjectId: "001-101",
        visitId: "v_c1d1",
        formId: "form_vs",
        timestamp: "2026-06-16T09:30:00Z",
      });

      const simulatedStudy: StudyProtocol = {
        ...loadedStudy,
        simulationState: sim,
      };

      expect(exportStudyToCdiscOdmXml(simulatedStudy)).toBe(
        legacyPreRepeatFixture.expectedMainExports.odm
      );
      expect(exportSimulationSubjectsCsv(simulatedStudy)).toBe(
        legacyPreRepeatFixture.expectedMainExports.subjectsCsv
      );
      expect(exportSimulationQueriesCsv(simulatedStudy)).toBe(
        legacyPreRepeatFixture.expectedMainExports.queriesCsv
      );
      expect(exportSimulationAuditsCsv(simulatedStudy)).toBe(
        legacyPreRepeatFixture.expectedMainExports.auditsCsv
      );
    });

    it("prevents crafted ODM fieldIds containing ::rk: from colliding with real repeat instances", () => {
      const craftedOdm = `<?xml version="1.0" encoding="UTF-8"?>
<ODM xmlns="http://www.cdisc.org/ns/odm/v1.3" ODMVersion="1.3.2" FileType="Snapshot" FileOID="OID.CRAFTED" CreationDateTime="2026-10-01T00:00:00Z">
  <Study OID="STUDY.CRAFT">
    <GlobalVariables>
      <StudyName>Crafted Repeat Collision Check</StudyName>
      <StudyDescription>Collision check</StudyDescription>
      <ProtocolName>PROTO-CRAFT</ProtocolName>
    </GlobalVariables>
    <MetaDataVersion OID="MDV.1" Name="v1">
      <Protocol>
        <StudyEventRef StudyEventOID="SE.V1" OrderNumber="1" Mandatory="Yes"/>
      </Protocol>
      <StudyEventDef OID="SE.V1" Name="Visit 1" Repeating="No" Type="Scheduled">
        <FormRef FormOID="FORM.AE" OrderNumber="1" Mandatory="Yes"/>
        <Alias Context="crfs:visitId" Name="v1"/>
      </StudyEventDef>
      <FormDef OID="FORM.AE" Name="Adverse Events" Repeating="Yes">
        <ItemGroupRef ItemGroupOID="IG.AE" OrderNumber="1" Mandatory="Yes"/>
        <Alias Context="crfs:formId" Name="form_ae"/>
      </FormDef>
      <ItemGroupDef OID="IG.AE" Name="Events" Repeating="No">
        <ItemRef ItemOID="IT.AE.CRAFTED" OrderNumber="1" Mandatory="No"/>
        <ItemRef ItemOID="IT.AE.REAL" OrderNumber="2" Mandatory="No"/>
        <Alias Context="crfs:sectionId" Name="sec_ae"/>
      </ItemGroupDef>
      <ItemDef OID="IT.AE.CRAFTED" Name="CRAFTED_VAR" DataType="text">
        <Question><TranslatedText xml:lang="en">Crafted Field</TranslatedText></Question>
        <Alias Context="crfs:fieldId" Name="fld_x::rk:2:1::real"/>
      </ItemDef>
      <ItemDef OID="IT.AE.REAL" Name="REAL_VAR" DataType="text">
        <Question><TranslatedText xml:lang="en">Real Field</TranslatedText></Question>
        <Alias Context="crfs:fieldId" Name="fld_x_real"/>
      </ItemDef>
    </MetaDataVersion>
  </Study>
  <ClinicalData StudyOID="STUDY.CRAFT" MetaDataVersionOID="MDV.1">
    <SubjectData SubjectKey="SUBJ-1">
      <StudyEventData StudyEventOID="SE.V1">
        <FormData FormOID="FORM.AE" FormRepeatKey="1">
          <ItemGroupData ItemGroupOID="IG.AE">
            <ItemData ItemOID="IT.AE.CRAFTED" Value="SpoofAttempt"/>
            <ItemData ItemOID="IT.AE.REAL" Value="Row1Real"/>
          </ItemGroupData>
        </FormData>
        <FormData FormOID="FORM.AE" FormRepeatKey="2">
          <ItemGroupData ItemGroupOID="IG.AE">
            <ItemData ItemOID="IT.AE.REAL" Value="Row2Real"/>
          </ItemGroupData>
        </FormData>
      </StudyEventData>
    </SubjectData>
  </ClinicalData>
</ODM>`;

      const imported = importStudyFromCdiscOdmXml(craftedOdm);
      const aeForm = imported.forms[0]!;
      const rows = extractCapturedFormRows(aeForm, imported);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        formRepeatKey: "1",
        itemGroupRepeatKey: "1",
        values: {
          "fld_x::rk:2:1::real": "SpoofAttempt",
          fld_x_real: "Row1Real",
        },
      });
      expect(rows[1]).toMatchObject({
        formRepeatKey: "2",
        itemGroupRepeatKey: "1",
        values: {
          fld_x_real: "Row2Real",
        },
      });
      expect(rows[1]!.values["fld_x::rk:2:1::real"]).toBeUndefined();
    });

    it("keeps odm-clinical-data.ts private under lib/crf/internal/ and exports public APIs only through lib/crf/index.ts", () => {
      const rootDir = process.cwd();
      const internalPath = path.join(
        rootDir,
        "lib/crf/internal/odm-clinical-data.ts"
      );
      expect(fs.existsSync(internalPath)).toBe(true);
      expect(
        fs.existsSync(path.join(rootDir, "lib/crf/odm-clinical-data.ts"))
      ).toBe(false);
      const indexSource = fs.readFileSync(
        path.join(rootDir, "lib/crf/index.ts"),
        "utf8"
      );
      expect(indexSource).not.toContain("odm-clinical-data");
    });
  });
});
