// @vitest-environment jsdom
import React, { useRef, useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
  cleanup,
} from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { useFormErrorFocus } from "@/hooks/useFormErrorFocus";
import { StatusRegion } from "@/components/ui/StatusRegion";
import {
  A11yProvider,
  LiveAnnouncer,
} from "@/components/providers/A11yProvider";
import { ContactForm } from "@/components/ContactForm";
import { NewsletterForm } from "@/components/NewsletterForm";
import { DiagnosticsDrawer } from "@/components/crf/DiagnosticsDrawer";
import { BlogAuthoringForm } from "@/components/admin/BlogAuthoringForm";
import { CaseStudyFeedbackSection } from "@/components/CaseStudyFeedbackSection";
import { FieldPropertiesTab } from "@/components/crf/RightInspector/FieldPropertiesTab";
import { FormCanvas } from "@/components/crf/CenterCanvas/FormCanvas";
import { ProofTerminalConsole } from "@/components/proof/ProofTerminalConsole";
import { ProofCanvas } from "@/components/proof/ProofCanvas";
import { ProgressHUD } from "@/components/neuro/ProgressHUD";
import { ROIAnalyticsPanel } from "@/components/neuro/ROIAnalyticsPanel";
import { CaseStudyShowcase } from "@/components/CaseStudyShowcase";
import { CommandPalette } from "@/components/CommandPalette";
import { SearchProvider } from "@/components/providers/SearchProvider";
import { AudioProvider } from "@/components/providers/AudioProvider";
import { PersonaProvider } from "@/components/providers/PersonaProvider";
import { progressBus } from "@/lib/neuro/progress-bus";
import { getOncologyPresetSync } from "@/lib/crf";
import { safeStorage } from "@/lib/safe-storage";
import { LaserLoon } from "@/components/LaserLoon";
import type { QAAnomalyAlert } from "@/lib/neuro/types";
import type { FallacyDiagnosis, TheoremDefinition } from "@/lib/proof";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/",
}));

vi.mock("@/lib/auth/admin", () => ({
  getAdminAuthSession: vi.fn(),
}));

const oncologyStudy = getOncologyPresetSync();
const oncologyForm = oncologyStudy.forms[0];
const oncologyField = oncologyForm.sections[0].fields[0];

describe("useFormErrorFocus primitive", () => {
  afterEach(() => {
    cleanup();
  });

  it("defers focus until after React commits aria-invalid and aria-describedby to the DOM", () => {
    const observedAtFocus: Array<{
      ariaInvalid: string | null;
      ariaDescribedBy: string | null;
      errorNodePresent: boolean;
    }> = [];

    function Harness() {
      const [error, setError] = useState<string | null>(null);
      const inputRef = useRef<HTMLInputElement>(null);
      const { requestErrorFocus } = useFormErrorFocus();

      return (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError("Field is required");
            requestErrorFocus(inputRef);
          }}
        >
          <input
            ref={inputRef}
            aria-label="Test field"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "test-field-error" : undefined}
            onFocus={(e) => {
              observedAtFocus.push({
                ariaInvalid: e.currentTarget.getAttribute("aria-invalid"),
                ariaDescribedBy:
                  e.currentTarget.getAttribute("aria-describedby"),
                errorNodePresent: Boolean(
                  document.getElementById("test-field-error")
                ),
              });
            }}
          />
          {error && <span id="test-field-error">{error}</span>}
          <button type="submit">Submit</button>
        </form>
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    expect(observedAtFocus).toEqual([
      {
        ariaInvalid: "true",
        ariaDescribedBy: "test-field-error",
        errorNodePresent: true,
      },
    ]);
  });
});

describe("StatusRegion primitive", () => {
  afterEach(() => {
    cleanup();
  });

  it("stays mounted in the DOM before text updates for status and alert variants", () => {
    const { rerender } = render(
      <>
        <StatusRegion variant="status" className="visible-status">
          {null}
        </StatusRegion>
        <StatusRegion variant="alert" className="visible-alert">
          {null}
        </StatusRegion>
      </>
    );

    const statusNode = screen.getByRole("status");
    const alertNode = screen.getByRole("alert");

    expect(statusNode.getAttribute("aria-live")).toBe("polite");
    expect(statusNode.getAttribute("aria-atomic")).toBe("true");
    expect(statusNode.className).toBe("sr-only");

    expect(alertNode.getAttribute("aria-live")).toBe("assertive");
    expect(alertNode.getAttribute("aria-atomic")).toBe("true");
    expect(alertNode.className).toBe("sr-only");

    rerender(
      <>
        <StatusRegion variant="status" className="visible-status">
          Saved successfully
        </StatusRegion>
        <StatusRegion variant="alert" className="visible-alert">
          Validation failed
        </StatusRegion>
      </>
    );

    expect(screen.getByRole("status")).toBe(statusNode);
    expect(statusNode.className).toBe("visible-status");
    expect(statusNode.textContent).toBe("Saved successfully");

    expect(screen.getByRole("alert")).toBe(alertNode);
    expect(alertNode.className).toBe("visible-alert");
    expect(alertNode.textContent).toBe("Validation failed");
  });
});

describe("Form error focus and ARIA bindings across forms & inspectors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    safeStorage.clear();
    global.fetch = vi.fn();
  });

  afterEach(() => {
    cleanup();
    safeStorage.clear();
  });

  it("ContactForm commits ARIA attributes before focusing and announces validation failures assertively", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");

    render(
      <A11yProvider announcer={announcer}>
        <ContactForm />
      </A11yProvider>
    );

    const nameInput = screen.getByLabelText(/Your Name/i);
    let ariaInvalidAtFocus: string | null = null;
    let ariaDescribedByAtFocus: string | null = null;
    nameInput.addEventListener("focus", () => {
      ariaInvalidAtFocus = nameInput.getAttribute("aria-invalid");
      ariaDescribedByAtFocus = nameInput.getAttribute("aria-describedby");
    });

    fireEvent.click(screen.getByRole("button", { name: /Send Message/i }));

    expect(document.activeElement).toBe(nameInput);
    expect(ariaInvalidAtFocus).toBe("true");
    expect(ariaDescribedByAtFocus).toBe("name_error");
    expect(announceSpy).toHaveBeenCalledWith(
      expect.stringContaining("Form validation failed"),
      "assertive"
    );
  });

  it("BlogAuthoringForm focuses invalid field post-commit and keeps success StatusRegion mounted", async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { id: "post-1" } }), { status: 201 })
    );

    render(<BlogAuthoringForm isNew={true} />);

    // Success StatusRegion is persistently mounted even before saving
    const statusRegion = screen.getByRole("status");
    expect(statusRegion.className).toBe("sr-only");

    const titleInput = screen.getByLabelText(/Article Title/i);
    let ariaInvalidAtFocus: string | null = null;
    titleInput.addEventListener("focus", () => {
      ariaInvalidAtFocus = titleInput.getAttribute("aria-invalid");
    });

    fireEvent.click(screen.getByRole("button", { name: /Save Draft/i }));
    expect(document.activeElement).toBe(titleInput);
    expect(ariaInvalidAtFocus).toBe("true");

    // Fill valid fields and verify the exact same mounted StatusRegion receives success text
    fireEvent.change(titleInput, { target: { value: "Valid Draft Title" } });
    fireEvent.change(screen.getByLabelText(/Dek \/ Standfirst Summary/i), {
      target: { value: "A standfirst long enough to pass validation." },
    });
    fireEvent.change(screen.getByLabelText(/Tags/i), {
      target: { value: "testing" },
    });
    fireEvent.change(screen.getByLabelText(/Sanitized HTML Body Markup/i), {
      target: { value: "<p>Body copy.</p>" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Draft/i }));

    await waitFor(() => {
      expect(statusRegion.textContent).toContain("Draft created successfully!");
    });
    expect(screen.getByRole("status")).toBe(statusRegion);
  });

  it("CaseStudyFeedbackSection binds aria-invalid, aria-describedby, and post-commit focus on comments textarea", () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response(JSON.stringify({ counts: {}, userReactions: [] }), {
        status: 200,
      })
    );

    render(<CaseStudyFeedbackSection slug="test-study" />);

    const textarea = screen.getByLabelText(
      /Constructive Comments & Key Takeaways/i
    );
    let ariaInvalidAtFocus: string | null = null;
    let ariaDescribedByAtFocus: string | null = null;
    textarea.addEventListener("focus", () => {
      ariaInvalidAtFocus = textarea.getAttribute("aria-invalid");
      ariaDescribedByAtFocus = textarea.getAttribute("aria-describedby");
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Submit Learning Feedback/i })
    );

    expect(document.activeElement).toBe(textarea);
    expect(ariaInvalidAtFocus).toBe("true");
    expect(ariaDescribedByAtFocus).toBe("comments-error-test-study");
    expect(
      document.getElementById("comments-error-test-study")?.getAttribute("role")
    ).toBe("alert");
  });

  it("FieldPropertiesTab links variable-name input to persistent error alert and rename status region", () => {
    const onRenameEverywhere = vi.fn();
    render(
      <FieldPropertiesTab
        field={oncologyField}
        allFieldsInForm={oncologyForm.sections.flatMap((s) => s.fields)}
        codelists={oncologyStudy.codelists ?? []}
        onUpdateField={vi.fn()}
        onRenameEverywhere={onRenameEverywhere}
      />
    );

    const varInput = screen.getByLabelText(/CDASH \/ SDTM Variable Name/i);
    const errorRegion = document.getElementById(
      "field-prop-variable-name-error"
    );
    expect(errorRegion).not.toBeNull();
    expect(errorRegion?.getAttribute("role")).toBe("alert");

    const renameStatusRegion = screen.getByRole("status");
    expect(renameStatusRegion.className).toBe("sr-only");

    // Trigger validation error
    fireEvent.change(varInput, { target: { value: "1INVALID" } });
    expect(varInput.getAttribute("aria-invalid")).toBe("true");
    expect(varInput.getAttribute("aria-describedby")).toBe(
      "field-prop-variable-name-error"
    );
    expect(errorRegion?.textContent).toContain("must start with a letter");

    // Fix variable name and trigger rename confirmation
    fireEvent.change(varInput, { target: { value: "VALIDVAR" } });
    expect(varInput.getAttribute("aria-invalid")).toBe("false");
    expect(varInput.getAttribute("aria-describedby")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Rename Everywhere/i }));
    expect(onRenameEverywhere).toHaveBeenCalledWith("VALIDVAR");
    expect(screen.getByRole("status").textContent).toContain(
      "Renamed everywhere"
    );
  });

  it("NewsletterForm commits ARIA attributes before focusing email input on invalid submission", async () => {
    render(<NewsletterForm variant="card" />);

    const emailInput = screen.getByLabelText(/Email address/i);
    let ariaInvalidAtFocus: string | null = null;
    let ariaDescribedByAtFocus: string | null = null;
    let alertPresentAtFocus = false;

    emailInput.addEventListener("focus", () => {
      ariaInvalidAtFocus = emailInput.getAttribute("aria-invalid");
      ariaDescribedByAtFocus = emailInput.getAttribute("aria-describedby");
      alertPresentAtFocus = Boolean(
        ariaDescribedByAtFocus &&
        document.getElementById(ariaDescribedByAtFocus)
      );
    });

    fireEvent.change(emailInput, { target: { value: "invalid-email" } });
    fireEvent.submit(emailInput.closest("form") as HTMLFormElement);

    await waitFor(() => {
      expect(document.activeElement).toBe(emailInput);
    });

    expect(ariaInvalidAtFocus).toBe("true");
    expect(ariaDescribedByAtFocus).toBeTruthy();
    expect(alertPresentAtFocus).toBe(true);
    expect(
      document.getElementById(ariaDescribedByAtFocus!)?.getAttribute("role")
    ).toBe("alert");
  });
});

describe("Persistent live regions, studio announcements, log, progressbar & telemetry muting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    progressBus.clear();
    global.fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
  });

  afterEach(() => {
    cleanup();
  });

  it("CommandPalette mounts a persistent StatusRegion inside the dialog for search counts and zero results", async () => {
    render(
      <AudioProvider>
        <SearchProvider>
          <CommandPalette />
        </SearchProvider>
      </AudioProvider>
    );

    await waitFor(() => {
      expect(typeof window.__openSearch).toBe("function");
    });

    act(() => {
      window.__openSearch?.();
    });

    const dialog = await screen.findByRole("dialog", {
      name: "Command Palette",
    });
    const statusRegion = screen.getByTestId("command-palette-status");
    expect(dialog.contains(statusRegion)).toBe(true);
    expect(statusRegion.getAttribute("role")).toBe("status");
    expect(statusRegion.getAttribute("aria-live")).toBe("polite");

    const combobox = screen.getByRole("combobox");
    const assertAriaControlsInvariant = () => {
      const controlsId = combobox.getAttribute("aria-controls");
      if (controlsId !== null) {
        const target = document.getElementById(controlsId);
        expect(target).not.toBeNull();
        expect(target?.getAttribute("role")).toBe("listbox");
      }
    };

    // Open populated state: combobox is expanded and aria-controls resolves to mounted listbox
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    expect(combobox.getAttribute("aria-controls")).toBe("palette-results-list");
    assertAriaControlsInvariant();

    // Empty state: combobox collapses and omits aria-controls so it never points to an unmounted node
    fireEvent.change(combobox, { target: { value: "zzzzzz-no-match-999" } });

    await waitFor(() => {
      expect(statusRegion.textContent).toContain(
        'No outcomes match "zzzzzz-no-match-999".'
      );
    });
    expect(combobox.getAttribute("aria-expanded")).toBe("false");
    expect(combobox.getAttribute("aria-controls")).toBeNull();
    expect(document.getElementById("palette-results-list")).toBeNull();
    assertAriaControlsInvariant();

    // Filtered state with matches: aria-expanded and aria-controls restore cleanly
    fireEvent.change(combobox, { target: { value: "schedule" } });
    await waitFor(() => {
      expect(statusRegion.textContent).toMatch(
        /search results? for "schedule"/
      );
    });
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    expect(combobox.getAttribute("aria-controls")).toBe("palette-results-list");
    assertAriaControlsInvariant();
  });

  it("DiagnosticsDrawer keeps a persistent StatusRegion mounted and updates it on auto-fix", () => {
    const studyWithIssues = {
      ...oncologyStudy,
      forms: [
        {
          ...oncologyForm,
          id: "form_issues",
          name: "Faulty Form",
          domain: "DM" as const,
          rules: [],
          sections: [
            {
              id: "sec_1",
              title: "Test",
              fields: [
                {
                  id: "f_too_long",
                  variableName: "VERY_LONG_NAME_TEST",
                  label: "Long",
                  dataType: "text" as const,
                  columnSpan: 6 as const,
                  required: false,
                },
              ],
            },
          ],
        },
      ],
      visits: [
        {
          id: "v1",
          oid: "SE.V1",
          name: "Visit 1",
          visitType: "Scheduled" as const,
          targetDay: 0,
          windowBefore: 0,
          windowAfter: 0,
          assignedFormIds: ["form_issues"],
        },
      ],
    };

    const onUpdateStudy = vi.fn();
    render(
      <DiagnosticsDrawer
        isOpen={true}
        study={studyWithIssues}
        onClose={vi.fn()}
        onSelectForm={vi.fn()}
        onUpdateStudy={onUpdateStudy}
      />
    );

    const dialog = screen.getByRole("dialog", {
      name: /CDISC Conformance & Regulatory Validation Studio/i,
    });
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();

    const statusRegion = screen.getByRole("status");
    expect(dialog.contains(statusRegion)).toBe(true);
    expect(statusRegion.getAttribute("aria-live")).toBe("polite");
    expect(statusRegion.getAttribute("aria-atomic")).toBe("true");
    expect(statusRegion.className).toBe("sr-only");

    fireEvent.click(
      screen.getByRole("button", { name: /1-Click Auto-Fix All/i })
    );

    expect(onUpdateStudy).toHaveBeenCalled();
    expect(screen.getByRole("status")).toBe(statusRegion);
    expect(statusRegion.className).not.toBe("sr-only");
    expect(statusRegion.textContent).toContain("Successfully auto-fixed");
  });

  it("CaseStudyShowcase keeps an empty-filter StatusRegion persistently mounted", () => {
    render(
      <PersonaProvider>
        <CaseStudyShowcase caseStudies={[]} />
      </PersonaProvider>
    );

    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain(
      "No projects found matching the active filter criteria."
    );
  });

  it("FormCanvas announces section reorders politely through useAnnouncer", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");
    const onUpdateFormMeta = vi.fn();

    const multiSectionForm = {
      ...oncologyForm,
      sections: [
        { ...oncologyForm.sections[0], id: "sec-1", title: "Demographics" },
        { ...oncologyForm.sections[0], id: "sec-2", title: "Vitals" },
      ],
    };

    render(
      <A11yProvider announcer={announcer}>
        <FormCanvas
          form={multiSectionForm}
          selectedFieldId={null}
          viewport="desktop"
          codelists={oncologyStudy.codelists ?? []}
          onChangeViewport={vi.fn()}
          onSelectField={vi.fn()}
          onUpdateFormMeta={onUpdateFormMeta}
          onAddSection={vi.fn()}
          onDeleteSection={vi.fn()}
          onUpdateSectionTitle={vi.fn()}
          onDuplicateField={vi.fn()}
          onDeleteField={vi.fn()}
          onOpenPalette={vi.fn()}
        />
      </A11yProvider>
    );

    const moveDownBtn = screen.getAllByRole("button", {
      name: /Move Section Down/i,
    })[0];
    fireEvent.click(moveDownBtn);

    expect(onUpdateFormMeta).toHaveBeenCalled();
    expect(announceSpy).toHaveBeenCalledWith(
      'Moved section "Demographics" to 2 of 2',
      "polite"
    );
  });

  it("ProofTerminalConsole exposes role=log with aria-live=polite and aria-relevant", () => {
    render(
      <ProofTerminalConsole
        isConsoleOpen={true}
        toggleConsole={vi.fn()}
        mobileActiveView="terminal"
        consoleLogs={[{ id: "1", type: "info", text: "System ready" }]}
        consoleInput=""
        setConsoleInput={vi.fn()}
        handleConsoleSubmit={vi.fn()}
        handleConsoleKeyDown={vi.fn()}
        consoleInputRef={React.createRef()}
        toggleBtnRef={React.createRef()}
        terminalLogsContainerRef={React.createRef()}
      />
    );

    const logEl = screen.getByRole("log", {
      name: /Proof terminal output log/i,
    });
    expect(logEl.getAttribute("aria-live")).toBe("polite");
    expect(logEl.getAttribute("aria-relevant")).toBe("additions text");
  });

  it("ProofCanvas keeps fallacy alert StatusRegion mounted before fallacy triggers", () => {
    const baseProps: React.ComponentProps<typeof ProofCanvas> = {
      canvasWrapperRef: React.createRef<HTMLDivElement>(),
      svgCanvasRef: React.createRef<SVGSVGElement>(),
      mobileActiveView: "canvas",
      activeTheorem: fromPartial<TheoremDefinition>({
        title: "Modus Ponens",
        nodes: [],
      }),
      edges: [],
      selectedNodeIds: [],
      inspectedNodeId: "",
      nodeOffsets: {},
      isSnappingEnabled: false,
      activeGuides: [],
      dragConnection: null,
      isSimulating: false,
      simulationProgress: null,
      toggleSnapping: vi.fn(),
      handleAutoStep: vi.fn(),
      handleResetLayout: vi.fn(),
      handleNodeClick: vi.fn(),
      handleNodePointerDown: vi.fn(),
      handleNodePointerMove: vi.fn(),
      handleNodePointerUp: vi.fn(),
      handleHandlePointerDown: vi.fn(),
      handleCanvasPointerMove: vi.fn(),
      handleCanvasPointerUp: vi.fn(),
      handleApplyRule: vi.fn(),
      handleStartSimulation: vi.fn(),
      activeTacticHint: {
        title: "Modus Ponens",
        hint: "Connect P and P -> Q to derive Q.",
      },
      currentFallacy: null,
    };

    const { rerender } = render(<ProofCanvas {...baseProps} />);
    const alertNode = screen.getByRole("alert");
    expect(alertNode.className).toBe("sr-only");

    rerender(
      <ProofCanvas
        {...baseProps}
        currentFallacy={fromPartial<FallacyDiagnosis>({
          fallacyName: "Affirming the Consequent",
          formalFormula: "(P -> Q), Q |- P",
          sourceId: "n1",
          targetId: "n2",
        })}
        handleRollback={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toBe(alertNode);
    expect(alertNode.textContent).toContain("Affirming the Consequent");
  });

  it("ProgressHUD exposes role=progressbar and announces only discrete milestones", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");

    render(
      <A11yProvider announcer={announcer}>
        <ProgressHUD />
      </A11yProvider>
    );

    act(() => {
      progressBus.publish({
        url: "/models/brain.glb",
        loaded: 100,
        total: 1000,
        percentage: 10,
        status: "loading",
      });
    });

    const bar = screen.getByRole("progressbar", {
      name: /Loading brain\.glb/i,
    });
    expect(bar.getAttribute("aria-valuenow")).toBe("10");
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(announceSpy).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenCalledWith("Loading brain.glb", "polite");

    // Intermediate percentage ticks must NOT trigger extra announcements
    act(() => {
      progressBus.publish({
        url: "/models/brain.glb",
        loaded: 500,
        total: 1000,
        percentage: 50,
        status: "loading",
      });
    });
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    expect(announceSpy).toHaveBeenCalledTimes(1);

    // Completion milestone announces once
    act(() => {
      progressBus.publish({
        url: "/models/brain.glb",
        loaded: 1000,
        total: 1000,
        percentage: 100,
        status: "complete",
      });
    });
    expect(announceSpy).toHaveBeenCalledTimes(2);
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Asset Ready: brain.glb",
      "polite"
    );

    // Error milestone announces assertively
    act(() => {
      progressBus.publish({
        url: "/models/corrupt.glb",
        loaded: 0,
        total: 0,
        percentage: 0,
        status: "error",
        error: "404",
      });
    });
    expect(announceSpy).toHaveBeenCalledTimes(3);
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Fetch Failed: corrupt.glb",
      "assertive"
    );
  });

  it("ROIAnalyticsPanel keeps QA alert and clean-scan StatusRegions mounted across transitions", () => {
    const alertItem: QAAnomalyAlert = fromPartial({
      id: "qa-1",
      type: "signal_dropout",
      severity: "critical",
      description: "Signal dropout in slice 42",
      suggestedAction: "Inspect axial slice 42",
      voxelCoord: { x: 10, y: 20, z: 42 },
    });

    const { rerender } = render(
      <ROIAnalyticsPanel forceExpanded={true} qaAlerts={[]} />
    );

    const alertRegion = screen.getByRole("alert");
    const statusRegion = screen.getByRole("status");
    expect(alertRegion.className).toBe("sr-only");
    expect(statusRegion.textContent).toContain("Zero anomaly defects");

    rerender(<ROIAnalyticsPanel forceExpanded={true} qaAlerts={[alertItem]} />);

    expect(screen.getByRole("alert")).toBe(alertRegion);
    expect(alertRegion.textContent).toContain("Signal dropout in slice 42");
    expect(screen.getByRole("status")).toBe(statusRegion);
    expect(statusRegion.className).toBe("sr-only");
  });

  it("LaserLoon sets aria-live=off on every telemetry output element", () => {
    const { container } = render(<LaserLoon />);
    const outputs = Array.from(container.querySelectorAll("output"));
    expect(outputs.length).toBeGreaterThanOrEqual(9);
    for (const output of outputs) {
      expect(output.getAttribute("aria-live")).toBe("off");
    }
  });
});
