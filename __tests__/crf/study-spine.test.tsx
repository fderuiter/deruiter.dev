// @vitest-environment jsdom
import { buildFormCatalog } from "@/lib/crf";
import * as crfLib from "@/lib/crf/core";
import { fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StudySpine } from "@/components/crf/LeftSidebar/StudySpine";
import { getOncologyPresetSync } from "@/lib/crf/presets";
import { StudyProtocol } from "@/lib/crf/types";

describe("StudySpine Component (Left Sidebar & Global Library)", () => {
  let container: HTMLDivElement;
  let root: Root;
  const mockStudy: StudyProtocol = getOncologyPresetSync();

  // Ensure first visit has assigned forms that match study.forms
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

  const defaultProps = {
    study: normalizedStudy,
    activeVisitId: normalizedStudy.visits[0]?.id || "v_screen",
    activeFormId: normalizedStudy.forms[0]?.id || "f_vs",
    activeTab: "spine" as const,
    onChangeTab: vi.fn(),
    onSelectVisit: vi.fn(),
    onSelectForm: vi.fn(),
    onAddVisit: vi.fn(),
    onDeleteVisit: vi.fn(),
    onAddForm: vi.fn(),
    onDuplicateForm: vi.fn(),
    onDeleteForm: vi.fn(),
    onOpenFormCatalog: vi.fn(),
    onAddField: vi.fn(),
    onAssignFormToVisit: vi.fn(),
    onUnassignFormFromVisit: vi.fn(),
    catalogEntries: buildFormCatalog(),
    onAddCatalogEntry: vi.fn(),
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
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

  it("renders the 3 sub-navigation tabs (Spine, Forms, Palette)", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} />);
    });

    const spineBtn = container.querySelector(
      'button[data-tooltip*="Study Spine"]'
    );
    const formsBtn = container.querySelector(
      'button[data-tooltip*="Protocol Forms"]'
    );
    const paletteBtn = container.querySelector(
      'button[data-tooltip*="Widget Palette"]'
    );

    expect(spineBtn).not.toBeNull();
    expect(formsBtn).not.toBeNull();
    expect(paletteBtn).not.toBeNull();
  });

  it("renders longitudinal study epochs and visits in Spine tab", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="spine" />);
    });

    expect(container.textContent).toContain("Study Timeline");
    expect(container.textContent).toContain(normalizedStudy.visits[0].name);
  });

  it("calls onSelectVisit and onSelectForm when clicking a visit", async () => {
    const onSelectVisit = vi.fn();
    const onSelectForm = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="spine"
          onSelectVisit={onSelectVisit}
          onSelectForm={onSelectForm}
        />
      );
    });

    const visitTitle = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.includes(normalizedStudy.visits[0].name)
    );
    expect(visitTitle).not.toBeUndefined();

    await act(async () => {
      visitTitle?.parentElement?.parentElement?.parentElement?.dispatchEvent(
        new MouseEvent("click", { bubbles: true })
      );
    });

    expect(onSelectVisit).toHaveBeenCalledWith(normalizedStudy.visits[0].id);
    expect(onSelectForm).toHaveBeenCalled();
  });

  it("triggers onAddVisit when clicking the + Visit button", async () => {
    const onAddVisit = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="spine"
          onAddVisit={onAddVisit}
        />
      );
    });

    const addVisitBtn = within(container).getByRole("button", {
      name: "Visit",
    });
    expect(addVisitBtn).not.toBeNull();

    await act(async () => {
      addVisitBtn.click();
    });

    expect(onAddVisit).toHaveBeenCalledTimes(1);
  });

  it("triggers unassign form when clicking unassign button on a visit's form", async () => {
    const onUnassign = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="spine"
          onUnassignFormFromVisit={onUnassign}
        />
      );
    });

    const visit = normalizedStudy.visits[0];
    const form = normalizedStudy.forms[0];
    const unassignBtn = container.querySelector(
      `button[aria-label="Unassign ${form.name} from ${visit.name}"]`
    ) as HTMLButtonElement;
    expect(unassignBtn).not.toBeNull();

    await act(async () => {
      unassignBtn.click();
    });

    expect(onUnassign).toHaveBeenCalledWith(
      normalizedStudy.visits[0].id,
      normalizedStudy.forms[0].id
    );
  });

  // #1617: every unassign button used to share one generic name, so a
  // screen reader could not tell which form or visit it affected.
  it("gives each unassign button a unique name naming its form and visit", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="spine" />);
    });

    const visit = normalizedStudy.visits[0];
    const names = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-label^="Unassign "]'
      )
    ).map((b) => b.getAttribute("aria-label"));

    expect(names).toContain(
      `Unassign ${normalizedStudy.forms[0].name} from ${visit.name}`
    );
    expect(names).toContain(
      `Unassign ${normalizedStudy.forms[1].name} from ${visit.name}`
    );
    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(new Set(names).size).toBe(names.length);
  });

  it("lists the form catalog and saved templates in the 'forms' tab (#2927 item 11)", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="forms" />);
    });

    expect(container.textContent).toContain("Study Forms");
    expect(container.textContent).toContain("Form catalog");
    expect(container.textContent).toContain("My form templates");
    expect(
      container.querySelector('input[aria-label="Search the form catalog"]') ??
        container.querySelector('input[type="search"]')
    ).not.toBeNull();
    expect(container.textContent).not.toContain("Global CDASH Library");
  });

  it("narrows the catalog to entries matching the search", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="forms" />);
    });

    const searchInput = container.querySelector(
      'input[type="search"]'
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(searchInput, { target: { value: "QTc" } });
    });

    const titles = Array.from(
      container.querySelectorAll('[data-testid="form-catalog"] h4')
    ).map((h) => h.textContent);
    expect(titles).toContain("12-Lead Electrocardiogram & QTc");
    expect(titles).not.toContain("Demographics & Informed Consent");
  });

  it("adds a catalog form to the selected visit", async () => {
    const onAddCatalogEntry = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="forms"
          onAddCatalogEntry={onAddCatalogEntry}
        />
      );
    });

    const addButton = container.querySelector(
      'button[aria-label="Add Vital Signs & Anthropometrics to the study"]'
    ) as HTMLButtonElement;
    expect(addButton).not.toBeNull();

    await act(async () => {
      addButton.click();
    });

    expect(onAddCatalogEntry).toHaveBeenCalledWith(
      "cdash:VS",
      defaultProps.activeVisitId
    );
  });

  it("switches to Palette tab and triggers onAddField when selecting a widget", async () => {
    const onAddField = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="palette"
          onAddField={onAddField}
        />
      );
    });

    const textWidgetBtn = Array.from(container.querySelectorAll("button")).find(
      (el) => el.textContent?.includes("Single-Line Text")
    );
    expect(textWidgetBtn).not.toBeUndefined();

    await act(async () => {
      textWidgetBtn?.click();
    });

    expect(onAddField).toHaveBeenCalledWith(
      expect.objectContaining({
        dataType: "text",
      })
    );
  });

  it("makes form selection reachable and activatable by keyboard (#659)", async () => {
    const onSelectForm = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="forms"
          onSelectForm={onSelectForm}
        />
      );
    });

    const formRow = container.querySelector(
      '[role="button"][aria-label^="Select form"]'
    ) as HTMLElement;
    expect(formRow).toBeTruthy();
    expect(formRow.tabIndex).toBe(0);

    formRow.focus();
    expect(document.activeElement).toBe(formRow);

    await act(async () => {
      formRow.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect(onSelectForm).toHaveBeenCalledTimes(1);
  });

  it("does not re-trigger form selection when Enter is pressed on the nested duplicate/delete buttons (#659)", async () => {
    const onSelectForm = vi.fn();
    const onDuplicateForm = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="forms"
          onSelectForm={onSelectForm}
          onDuplicateForm={onDuplicateForm}
        />
      );
    });

    const formRow = container.querySelector(
      '[role="button"][aria-label^="Select form"]'
    ) as HTMLElement;
    const duplicateBtn = formRow.querySelector(
      'button[data-tooltip="Duplicate Form"]'
    ) as HTMLButtonElement;
    expect(duplicateBtn).toBeTruthy();

    duplicateBtn.focus();
    await act(async () => {
      duplicateBtn.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });

    expect(onSelectForm).not.toHaveBeenCalled();
  });

  it("expands only the active visit on initial render and collapses inactive visits", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="spine" />);
    });

    const activeVisit = normalizedStudy.visits[0];
    const inactiveVisit = normalizedStudy.visits[1];
    expect(inactiveVisit).toBeDefined();

    const activeToggle = container.querySelector<HTMLButtonElement>(
      `button[aria-label="Collapse ${activeVisit.name}"]`
    );
    const inactiveToggle = container.querySelector<HTMLButtonElement>(
      `button[aria-label="Expand ${inactiveVisit.name}"]`
    );

    expect(activeToggle).not.toBeNull();
    expect(activeToggle?.getAttribute("aria-expanded")).toBe("true");
    expect(inactiveToggle).not.toBeNull();
    expect(inactiveToggle?.getAttribute("aria-expanded")).toBe("false");

    // Inactive visit's assigned forms are not mounted until expanded.
    const inactiveFormButtons = container.querySelectorAll(
      `button[aria-label$=" from ${inactiveVisit.name}"]`
    );
    expect(inactiveFormButtons.length).toBe(0);

    // Expanding the inactive visit mounts its assigned forms.
    await act(async () => {
      inactiveToggle?.click();
    });
    const expandedToggle = container.querySelector<HTMLButtonElement>(
      `button[aria-label="Collapse ${inactiveVisit.name}"]`
    );
    expect(expandedToggle?.getAttribute("aria-expanded")).toBe("true");
  });

  it("mounts only the active tab panel content while keeping tabpanel containers for ARIA", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="spine" />);
    });

    const spinePanel = container.querySelector("#study-spine-panel-spine");
    const formsPanel = container.querySelector("#study-spine-panel-forms");
    const palettePanel = container.querySelector("#study-spine-panel-palette");

    expect(spinePanel).not.toBeNull();
    expect(formsPanel).not.toBeNull();
    expect(palettePanel).not.toBeNull();

    expect(spinePanel?.childElementCount).toBeGreaterThan(0);
    expect(formsPanel?.childElementCount).toBe(0);
    expect(palettePanel?.childElementCount).toBe(0);
  });

  it("keeps drag-and-drop form assignment working on a collapsed visit", async () => {
    const onAssignFormToVisit = vi.fn();
    const onSelectVisit = vi.fn();
    const onSelectForm = vi.fn();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <StudySpine
          {...defaultProps}
          activeTab="spine"
          onAssignFormToVisit={onAssignFormToVisit}
          onSelectVisit={onSelectVisit}
          onSelectForm={onSelectForm}
        />
      );
    });

    const inactiveVisit = normalizedStudy.visits[1];
    const visitRegion = container.querySelector(
      `[role="group"][aria-label="${inactiveVisit.name}"]`
    );
    const visitCard = visitRegion?.parentElement;
    expect(visitCard).not.toBeNull();

    const targetFormId = normalizedStudy.forms[0].id;
    await act(async () => {
      fireEvent.drop(visitCard!, {
        dataTransfer: {
          getData: () => JSON.stringify({ type: "form", formId: targetFormId }),
        },
      });
    });

    expect(onAssignFormToVisit).toHaveBeenCalledWith(
      inactiveVisit.id,
      targetFormId
    );
    expect(onSelectVisit).toHaveBeenCalledWith(inactiveVisit.id);
    expect(onSelectForm).toHaveBeenCalledWith(targetFormId);
  });

  it("does not re-render StudySpine when only a field label changes", async () => {
    const formatSpy = vi.spyOn(crfLib, "formatVisitWindow");
    const targetForm = normalizedStudy.forms[0];
    const targetField = targetForm.sections[0].fields[0];

    await act(async () => {
      root = createRoot(container);
      root.render(<StudySpine {...defaultProps} activeTab="spine" />);
    });

    expect(formatSpy).toHaveBeenCalled();
    formatSpy.mockClear();

    const updatedStudy: StudyProtocol = {
      ...normalizedStudy,
      forms: normalizedStudy.forms.map((form) =>
        form.id !== targetForm.id
          ? form
          : {
              ...form,
              sections: form.sections.map((section, sIdx) =>
                sIdx !== 0
                  ? section
                  : {
                      ...section,
                      fields: section.fields.map((field) =>
                        field.id !== targetField.id
                          ? field
                          : { ...field, label: `${field.label} edited` }
                      ),
                    }
              ),
            }
      ),
    };

    await act(async () => {
      root.render(
        <StudySpine {...defaultProps} study={updatedStudy} activeTab="spine" />
      );
    });

    expect(formatSpy).not.toHaveBeenCalled();

    const renamedFormStudy: StudyProtocol = {
      ...updatedStudy,
      forms: updatedStudy.forms.map((form) =>
        form.id !== targetForm.id
          ? form
          : { ...form, name: `${form.name} Renamed` }
      ),
    };

    await act(async () => {
      root.render(
        <StudySpine
          {...defaultProps}
          study={renamedFormStudy}
          activeTab="spine"
        />
      );
    });

    expect(formatSpy).toHaveBeenCalled();
    expect(container.textContent).toContain(`${targetForm.name} Renamed`);
  });
});
