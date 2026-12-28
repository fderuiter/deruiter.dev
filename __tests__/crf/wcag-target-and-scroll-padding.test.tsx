// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FormCanvas } from "@/components/crf/CenterCanvas/FormCanvas";
import { FieldRenderer } from "@/components/crf/CenterCanvas/FieldRenderer";
import { StudySpine } from "@/components/crf/LeftSidebar/StudySpine";
import { ActiveFormGrid } from "@/components/crf/Modes/ActiveFormGrid";
import { VisitMatrixEditor } from "@/components/crf/Modes/VisitMatrixEditor";
import { AstRuleEditor } from "@/components/crf/RightInspector/AstRuleEditor";
import { LogicRulesTab } from "@/components/crf/RightInspector/LogicRulesTab";
import { TABLE_SCROLL } from "@/components/study-data/ui";
import { buildFormCatalog } from "@/lib/crf";
import { getOncologyPresetSync } from "@/lib/crf/presets";
import type { CRFField, CRFForm, StudyProtocol } from "@/lib/crf/types";

describe("WCAG 2.2 toolbar wrapping, target minimums, focus reveal, and scroll padding", () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockStudy: StudyProtocol = getOncologyPresetSync();
  const sampleForm: CRFForm = {
    id: "form_dm",
    name: "Demographics",
    domain: "DM",
    description: "Baseline demographics",
    version: "1.0",
    rules: [],
    sections: [
      {
        id: "sec_dm_1",
        title: "Subject Identification",
        fields: [
          {
            id: "f_subjid",
            variableName: "SUBJID",
            label: "Subject Identifier",
            dataType: "text",
            columnSpan: 6,
            required: true,
          },
        ],
      },
      {
        id: "sec_dm_2",
        title: "Baseline Demographics",
        fields: [
          {
            id: "f_brthyr",
            variableName: "BRTHYR",
            label: "Year of Birth (YYYY)",
            dataType: "number",
            columnSpan: 6,
            required: true,
          },
        ],
      },
    ],
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    if (container.parentNode) {
      document.body.removeChild(container);
    }
    vi.restoreAllMocks();
  });

  it("reveals Duplicate Form and Edit Form Properties on keyboard focus and wraps section headers without shrinking Rename Section", async () => {
    await act(async () => {
      root.render(
        <FormCanvas
          form={sampleForm}
          selectedFieldId={null}
          viewport="desktop"
          codelists={[]}
          onChangeViewport={vi.fn()}
          onSelectField={vi.fn()}
          onUpdateFormMeta={vi.fn()}
          onAddSection={vi.fn()}
          onDeleteSection={vi.fn()}
          onUpdateSectionTitle={vi.fn()}
          onDuplicateField={vi.fn()}
          onDeleteField={vi.fn()}
          onOpenPalette={vi.fn()}
          onSaveAsTemplate={vi.fn()}
          onDuplicateForm={vi.fn()}
        />
      );
    });

    const duplicateBtn = container.querySelector(
      'button[aria-label="Duplicate form Demographics"]'
    );
    const editPropsBtn = container.querySelector(
      'button[aria-label="Edit Form Properties"]'
    );
    expect(duplicateBtn?.className).toContain("focus-visible:opacity-100");
    expect(editPropsBtn?.className).toContain("focus-visible:opacity-100");

    const section = container.querySelector('[data-section-id="sec_dm_2"]');
    expect(section).not.toBeNull();
    const sectionHeader = section?.firstElementChild;
    expect(sectionHeader?.className).toContain("flex-wrap");

    const renameBtn = section?.querySelector(
      'button[aria-label="Rename Section"]'
    );
    expect(renameBtn?.className).toContain("shrink-0");
    expect(renameBtn?.className).toContain("min-h-6");
    expect(renameBtn?.className).toContain("min-w-6");
    expect(renameBtn?.className).toContain("pointer-coarse:min-h-11");
    expect(renameBtn?.className).toContain("pointer-coarse:min-w-11");

    const addFieldBtn = section?.querySelector(
      'button[aria-label="Add field to Baseline Demographics"]'
    );
    const deleteSecBtn = section?.querySelector(
      'button[aria-label="Delete Section"]'
    );
    for (const btn of [addFieldBtn, deleteSecBtn]) {
      expect(btn?.className).toContain("min-h-6");
      expect(btn?.className).toContain("min-w-6");
      expect(btn?.className).toContain("pointer-coarse:min-h-11");
      expect(btn?.className).toContain("pointer-coarse:min-w-11");
    }
  });

  it("enforces 24px fine-pointer and 44px coarse-pointer minimums on FieldRenderer controls", async () => {
    const field: CRFField = sampleForm.sections[1].fields[0];

    await act(async () => {
      root.render(
        <FieldRenderer
          field={field}
          isSelected={true}
          onSelect={vi.fn()}
          onDuplicate={vi.fn()}
          onDelete={vi.fn()}
          onUpdateField={vi.fn()}
          onMoveUp={vi.fn()}
          onMoveDown={vi.fn()}
          canMoveUp={true}
          canMoveDown={true}
          onMoveToSection={vi.fn()}
          sections={[
            { id: "sec_dm_1", title: "Subject Identification", fieldCount: 1 },
            { id: "sec_dm_2", title: "Baseline Demographics", fieldCount: 1 },
          ]}
          currentSectionId="sec_dm_2"
          codelists={[]}
        />
      );
    });

    const labels = [
      "Shrink column span",
      "Expand column span",
      "Move Field Up",
      "Move Field Down",
      "Move to Section",
      "Quick Edit",
      "Duplicate Field",
      "Delete Field",
      "Field Actions",
    ];
    for (const label of labels) {
      const btn = container.querySelector(`button[aria-label="${label}"]`);
      expect(btn, `Expected button with aria-label="${label}"`).not.toBeNull();
      expect(btn?.className).toContain("min-h-6");
      expect(btn?.className).toContain("min-w-6");
      expect(btn?.className).toContain("pointer-coarse:min-h-11");
      expect(btn?.className).toContain("pointer-coarse:min-w-11");
    }
  });

  it("enforces 24px fine-pointer and 44px coarse-pointer minimums on StudySpine row actions", async () => {
    const normalizedStudy: StudyProtocol = {
      ...mockStudy,
      visits: mockStudy.visits.map((v, i) => ({
        ...v,
        assignedFormIds:
          i === 0
            ? mockStudy.forms.slice(0, 2).map((f) => f.id)
            : v.assignedFormIds,
      })),
    };

    await act(async () => {
      root.render(
        <StudySpine
          study={normalizedStudy}
          activeVisitId={normalizedStudy.visits[0].id}
          activeFormId={normalizedStudy.forms[0].id}
          activeTab="spine"
          onChangeTab={vi.fn()}
          onSelectVisit={vi.fn()}
          onSelectForm={vi.fn()}
          onAddVisit={vi.fn()}
          onDeleteVisit={vi.fn()}
          onAddForm={vi.fn()}
          onDuplicateForm={vi.fn()}
          onDeleteForm={vi.fn()}
          onOpenFormCatalog={vi.fn()}
          onAddField={vi.fn()}
          onAssignFormToVisit={vi.fn()}
          onUnassignFormFromVisit={vi.fn()}
          catalogEntries={buildFormCatalog()}
          onAddCatalogEntry={vi.fn()}
        />
      );
    });

    const collapseBtn = container.querySelector(
      `button[aria-label="Collapse ${normalizedStudy.visits[0].name}"]`
    );
    const assignBtn = container.querySelector(
      `button[aria-label="Assign form to ${normalizedStudy.visits[0].name}"]`
    );
    const unassignBtn = container.querySelector(
      `button[aria-label="Unassign ${normalizedStudy.forms[0].name} from ${normalizedStudy.visits[0].name}"]`
    );
    const deleteVisitBtn = container.querySelector(
      'button[aria-label="Delete Visit"]'
    );

    for (const btn of [collapseBtn, assignBtn, unassignBtn, deleteVisitBtn]) {
      expect(btn).not.toBeNull();
      expect(btn?.className).toContain("min-h-6");
      expect(btn?.className).toContain("min-w-6");
      expect(btn?.className).toContain("pointer-coarse:min-h-11");
      expect(btn?.className).toContain("pointer-coarse:min-w-11");
    }
  });

  it("applies scroll padding to TABLE_SCROLL, ActiveFormGrid, and VisitMatrixEditor and unpins VisitMatrixEditor sticky column below sm", async () => {
    expect(TABLE_SCROLL).toContain("scroll-pt-");

    await act(async () => {
      root.render(
        <ActiveFormGrid
          form={sampleForm}
          study={mockStudy}
          selectedFieldId={null}
          onSelectField={vi.fn()}
          onUpdateField={vi.fn()}
          onUpdateStudy={vi.fn()}
        />
      );
    });

    const spreadsheetRegion = container.querySelector(
      '[aria-label="Form fields spreadsheet"]'
    );
    expect(spreadsheetRegion?.className).toContain("scroll-pt-");

    await act(async () => {
      root.render(
        <VisitMatrixEditor study={mockStudy} onUpdateVisits={vi.fn()} />
      );
    });

    const matrixTable = container.querySelector(
      'table[aria-label="Schedule of Activities Visit Matrix"]'
    );
    const matrixWrapper = matrixTable?.parentElement;
    expect(matrixWrapper?.className).toContain("scroll-pt-");
    expect(matrixWrapper?.className).toContain("sm:scroll-pl-");

    const cornerHeader = matrixTable?.querySelector("thead th");
    expect(cornerHeader?.className).toContain("sm:sticky");
    expect(cornerHeader?.className).not.toMatch(/(?:^|\s)sticky(?:\s|$)/);

    const rowHeader = matrixTable?.querySelector("tbody th");
    expect(rowHeader?.className).toContain("sm:sticky");
    expect(rowHeader?.className).not.toMatch(/(?:^|\s)sticky(?:\s|$)/);
  });

  it("enforces 24px fine-pointer and 44px coarse-pointer minimums on AstRuleEditor and LogicRulesTab icon buttons", async () => {
    const formWithRule: CRFForm = {
      ...sampleForm,
      rules: [
        {
          id: "rule_age_check",
          name: "Birth year range check",
          description: "Validate year of birth",
          triggerFieldIds: ["f_brthyr"],
          actionType: "raise_query",
          targetFieldId: "f_brthyr",
          conditions: [{ fieldId: "f_brthyr", operator: "lt", value: 1900 }],
          logicalOperator: "AND",
          querySeverity: "warning",
          queryMessage: "Confirm year of birth",
        },
      ],
    };

    await act(async () => {
      root.render(
        <div>
          <AstRuleEditor
            formula="BRTHYR + 1"
            onChange={vi.fn()}
            fields={sampleForm.sections.flatMap((s) => s.fields)}
          />
          <LogicRulesTab
            form={formWithRule}
            selectedField={null}
            onUpdateRules={vi.fn()}
          />
        </div>
      );
    });

    const guideBtn = container.querySelector(
      'button[aria-label="Formula Reference Guide"]'
    );
    const deleteRuleBtn = container.querySelector(
      'button[aria-label="Delete Rule"]'
    );

    for (const btn of [guideBtn, deleteRuleBtn]) {
      expect(btn).not.toBeNull();
      expect(btn?.className).toContain("inline-flex");
      expect(btn?.className).toContain("items-center");
      expect(btn?.className).toContain("justify-center");
      expect(btn?.className).toContain("min-h-6");
      expect(btn?.className).toContain("min-w-6");
      expect(btn?.className).toContain("pointer-coarse:min-h-11");
      expect(btn?.className).toContain("pointer-coarse:min-w-11");
    }
  });
});
