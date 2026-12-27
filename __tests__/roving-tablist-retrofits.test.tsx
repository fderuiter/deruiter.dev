// @vitest-environment jsdom
import React, { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { InspectorPanel } from "@/components/crf/RightInspector/InspectorPanel";
import { FieldManualModal } from "@/components/FieldManualModal";
import { EdcRepeatingSectionHeader } from "@/components/crf/Modes/EdcRepeatingSectionHeader";
import { LiveEdcSimulator } from "@/components/crf/Modes/LiveEdcSimulator";
import { ArcadeTrophyCabinet } from "@/components/arcade/ArcadeTrophyCabinet";
import { StudioHeader } from "@/components/crf/StudioHeader";
import { getOncologyPresetSync } from "@/lib/crf/presets";
import type {
  CRFForm,
  CRFSection,
  StudyProtocol,
  StudyReviewActor,
  StudioMode,
} from "@/lib/crf/types";
import { buildRovingTabpanelProps } from "@/hooks/useRovingTablist";
import { GAME_MANUALS } from "@/lib/game-manuals";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
    playAutocomplete: vi.fn(),
  }),
  AudioProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function assertTablistContract(
  tablist: HTMLElement,
  root: ParentNode = document
) {
  expect(tablist.getAttribute("aria-orientation")).toBe("horizontal");
  const tabs = within(tablist).getAllByRole("tab");
  expect(tabs.length).toBeGreaterThan(0);

  const selectedTabs = tabs.filter(
    (tab) => tab.getAttribute("aria-selected") === "true"
  );
  expect(selectedTabs).toHaveLength(1);
  const activeTab = selectedTabs[0];

  for (const tab of tabs) {
    expect(tab.getAttribute("type")).toBe("button");
    expect(tab.id).toBeTruthy();
    expect(tab.getAttribute("aria-controls")).toBeTruthy();
    expect(tab.tabIndex).toBe(tab === activeTab ? 0 : -1);
  }

  const controlsId = activeTab.getAttribute("aria-controls");
  expect(controlsId).toBeTruthy();
  const panel = root.querySelector(`#${controlsId}`);
  expect(panel).not.toBeNull();
  expect(panel?.getAttribute("role")).toBe("tabpanel");
  expect(panel?.getAttribute("aria-labelledby")).toBe(activeTab.id);

  return { tabs, activeTab, panel: panel as HTMLElement };
}

describe("Retrofitted WAI-ARIA roving tablists across CRF Studio, Labs, and Arcade", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("InspectorPanel exposes compliant tablist semantics and arrow/Home/End navigation", () => {
    const study = getOncologyPresetSync();
    const form = study.forms[0];
    const field = form.sections[0]?.fields[0] ?? null;
    const author: StudyReviewActor = { name: "Reviewer", role: "Data Manager" };

    const { container } = render(
      <InspectorPanel
        form={form}
        selectedField={field}
        codelists={study.codelists ?? []}
        onClose={vi.fn()}
        onUpdateField={vi.fn()}
        onUpdateFormMeta={vi.fn()}
        onUpdateRules={vi.fn()}
        reviewAuthor={author}
        onReviewAuthorChange={vi.fn()}
        onAddReviewComment={vi.fn()}
        onSetReviewThreadStatus={vi.fn()}
        onCommitReviewTargetChange={vi.fn()}
      />
    );

    const tablist = screen.getByRole("tablist", { name: "Inspector sections" });
    const { tabs } = assertTablistContract(tablist, container);
    expect(tabs).toHaveLength(4);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(document.activeElement).toBe(tabs[3]);
    expect(tabs[3].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);

    fireEvent.keyDown(tabs[3], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[0]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
  });

  it("FieldManualModal exposes compliant tablist semantics, type='button', and keyboard switching", () => {
    const manual = Object.values(GAME_MANUALS)[0];
    render(<FieldManualModal isOpen onClose={vi.fn()} manual={manual} />);

    const tablist = screen.getByRole("tablist", {
      name: "Field manual sections",
    });
    const { tabs } = assertTablistContract(tablist, document);
    expect(tabs).toHaveLength(4);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, document);

    fireEvent.keyDown(tabs[1], { key: "Home" });
    expect(document.activeElement).toBe(tabs[0]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
  });

  it("EdcRepeatingSectionHeader + LiveEdcSimulator link dynamic repeating row tabs to the section field grid tabpanel", () => {
    const baseStudy = getOncologyPresetSync();
    const repeatingSection: CRFSection = {
      id: "sec_vitals_repeat",
      title: "Serial Vitals",
      isRepeating: true,
      repeatMax: 5,
      fields: [
        {
          id: "fld_hr",
          variableName: "HR",
          label: "Heart Rate",
          dataType: "number",
          required: false,
          columnSpan: 6,
        },
      ],
    };
    const repeatingForm: CRFForm = {
      id: "form_serial_vitals",
      name: "Serial Vitals",
      description: "Serial vitals repeating section test form",
      version: "1.0.0",
      domain: "VS",
      sections: [repeatingSection],
      rules: [],
    };
    const studyWithRepeatingSection: StudyProtocol = {
      ...baseStudy,
      forms: [repeatingForm],
      visits: [
        {
          ...baseStudy.visits[0],
          assignedFormIds: [repeatingForm.id],
        },
      ],
    };

    const { container } = render(
      <LiveEdcSimulator study={studyWithRepeatingSection} />
    );

    const tablist = screen.getByRole("tablist", {
      name: "Serial Vitals repeating instances",
    });
    assertTablistContract(tablist, container);

    // Add two dynamic rows -> Row #1, Row #2, Row #3
    const addBtn = screen.getByTestId("edc-add-section-row-sec_vitals_repeat");
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);

    const { tabs } = assertTablistContract(tablist, container);
    expect(tabs).toHaveLength(3);

    // Active row is Row #3 after adding; ArrowLeft moves to Row #2
    tabs[2].focus();
    fireEvent.keyDown(tabs[2], { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);

    // Retire active row (#2) and confirm remaining tabs retain valid roving focus & tabpanel linkage
    fireEvent.click(
      screen.getByRole("button", {
        name: /Retire section row 2 from Serial Vitals/i,
      })
    );
    const afterRetire = assertTablistContract(tablist, container);
    expect(afterRetire.tabs).toHaveLength(2);
  });

  it("EdcRepeatingSectionHeader works standalone with roving navigation", () => {
    const section: CRFSection = {
      id: "sec_demo",
      title: "Demo Repeat",
      isRepeating: true,
      fields: [],
    };
    const onSelect = vi.fn();

    render(
      <EdcRepeatingSectionHeader
        section={section}
        instanceKeys={["1", "2", "3"]}
        activeInstanceKey="1"
        canEdit
        onSelectInstance={onSelect}
        onAddInstance={vi.fn()}
        onRetireInstance={vi.fn()}
      />
    );

    const tablist = screen.getByRole("tablist", {
      name: "Demo Repeat repeating instances",
    });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs[0].tabIndex).toBe(0);
    expect(tabs[1].tabIndex).toBe(-1);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(onSelect).toHaveBeenCalledWith("3");
    expect(document.activeElement).toBe(tabs[2]);
  });

  it("ArcadeTrophyCabinet exposes compliant filter tablist, type='button', and trophy grid tabpanel", () => {
    const { container } = render(<ArcadeTrophyCabinet />);

    const tablist = screen.getByRole("tablist", {
      name: "Trophy Filter Tabs",
    });
    const { tabs } = assertTablistContract(tablist, container);
    expect(tabs).toHaveLength(3);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(document.activeElement).toBe(tabs[2]);
    expect(tabs[2].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);
  });

  it("StudioHeader links mode tabs to an external tabpanel, removes outline-none, and adds padding to prevent focus clipping", () => {
    const study = getOncologyPresetSync();

    function StudioModeHarness() {
      const [mode, setMode] = useState<StudioMode>("designer");
      const prefix = "studio-mode-test";

      return (
        <div>
          <StudioHeader
            study={study}
            activeMode={mode}
            canUndo={false}
            canRedo={false}
            onUndo={vi.fn()}
            onRedo={vi.fn()}
            onChangeMode={setMode}
            modeTablistIdPrefix={prefix}
            onSelectPreset={vi.fn()}
            onOpenDiagnostics={vi.fn()}
            onOpenFormCatalog={vi.fn()}
            onOpenBranding={vi.fn()}
            onOpenExportDocument={vi.fn()}
            onOpenWizard={vi.fn()}
          />
          <div {...buildRovingTabpanelProps(prefix, mode)}>
            Active Mode: {mode}
          </div>
        </div>
      );
    }

    const { container } = render(<StudioModeHarness />);

    const tablist = screen.getByRole("tablist", {
      name: "Studio Mode Navigation",
    });
    expect(tablist.className).toContain("overflow-x-auto");
    expect(tablist.className).toContain("py-1.5");
    expect(tablist.className).not.toContain("py-0.5");

    const { tabs } = assertTablistContract(tablist, container);
    expect(tabs).toHaveLength(7);

    for (const tab of tabs) {
      expect(tab.className).not.toContain("outline-none");
    }

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(document.activeElement).toBe(tabs[6]);
    expect(tabs[6].getAttribute("aria-selected")).toBe("true");
    assertTablistContract(tablist, container);
  });
});
