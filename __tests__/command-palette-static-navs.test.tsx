/* eslint-disable @typescript-eslint/no-explicit-any */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandPalette } from "@/components/CommandPalette";
import { FALLBACK_CASE_STUDIES } from "@/lib/case-studies-data";
import { workspaceCommandRegistry } from "@/lib/workspace-command-registry";
import { macroEngine, MACRO_STORAGE_KEY } from "@/lib/macro-engine";
import { safeStorage } from "@/lib/safe-storage";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockPlayHover = vi.fn();
const mockPlaySubmit = vi.fn();
vi.mock("@/components/providers/AudioProvider", () => ({
  registerAudioCleanup: vi.fn(() => vi.fn()),
  useAudio: () => ({
    playHover: mockPlayHover,
    playSubmit: mockPlaySubmit,
    playSuccess: vi.fn(),
    playNote: vi.fn(),
    volume: 0.3,
    muted: false,
  }),
}));

const mockAnnounce = vi.fn();
vi.mock("@/components/providers/A11yProvider", () => ({
  useAnnouncer: () => ({
    announce: mockAnnounce,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

let mockIsDyslexic = false;
vi.mock("@/hooks/useFontPreference", () => ({
  useFontPreference: () => ({
    isDyslexic: mockIsDyslexic,
    toggleDyslexiaMode: vi.fn(),
  }),
}));

let mockIsOpen = true;
const mockCloseSearch = vi.fn();
const mockSetIsOpen = vi.fn((val: boolean) => {
  mockIsOpen = val;
});

vi.mock("@/components/providers/SearchProvider", () => ({
  useSearch: () => ({
    isOpen: mockIsOpen,
    setIsOpen: mockSetIsOpen,
    closeSearch: mockCloseSearch,
  }),
}));

const EXPECTED_ROWS = [
  "nav-work | Work",
  "nav-blog | Blog",
  "nav-about | About Frederick (Bio & Timeline)",
  "nav-contact | Contact",
  "nav-arcade | Arcade",
  "nav-oxidizemath | OxidizeMath: Verified Numerical Framework in Rust",
  "nav-equipose-randomization | Equipose Randomization: Technical Breakdown & Portfolio Integration",
  "nav-lambda-wave | Lambda-Wave: Real-Time SGRT FMCW Radar System",
  "nav-duckdeploy | DuckDeploy: Schema-Driven Dynamic UI Engine",
  "nav-cardiac-risk-modeling | Predictive Cardiac Risk Modeling Pipeline",
  "nav-4glory | 4Glory | Does Fred Know Ball?: Sports Analytics Engine",
  "nav-crf-xl | CRF.xl: Spreadsheet-to-CDISC CRF Compiler",
  "nav-laser-loon | Laser Loon: Quest for the State Flag",
  "nav-laser-loon-cs | The Laser Loon: Graphic Design Case Study & Open Asset Hub",
  "nav-quasi-puzzler | Quasi-Perfect Puzzler",
  "nav-clinical-chaos | Clinical Trial Chaos: CDISC Compliance Arcade",
  "nav-trial-and-error | Trial & Error: Biostat Ops",
  "nav-study-director | Study Director: Everything Is Fine",
  "nav-patty-drive-thru | Patty's Drive-Thru",
  "nav-for-better-or-bulk | For Better or Bulk",
  "nav-protocol-drift | Trial Data Pipeline Simulator",
  "nav-garmin-watch | Monkey C Mayhem: A Garmin 5K Platformer",
  "nav-working-with-duck | Working With Duck: Pet Simulation Arcade",
  "nav-retro-labyrinth | Retro Labyrinth: Graveyard Roguelike",
  "nav-proof | Logical Proof Workspace",
  "nav-neuro | NeuroRecon: FreeSurfer Pipeline Simulator",
  "nav-crf | Case report form designer (CRF Studio)",
  "nav-patrol-shift | Patrol Shift Studio: Midwest Ski Patrol Simulator",
  "nav-stack | Under the Hood: Architecture & Stack Overview",
  "nav-merch | Laser Loon Merch",
  "nav-acknowledgments | Open Source Credits and Licenses",
  "nav-wedding | Abbi & Fred: Our Wedding Archive",
  "nav-simulator | Architectural Archetype Simulator",
  "nav-schedule | Say Hi / Book a Chat",
  "nav-meme-vault | Meme Vault & Soundboard",
  "nav-photos | Behind the Code · Visual Archive",
  "action-toggle-dyslexia | Toggle Dyslexia Mode (OpenDyslexic)",
  "case-study-designing-for-my-brother | Designing for My Brother: Accessible Typography",
  "nav-platform-architecture | Platform architecture views",
  "nav-platform-strategy | Vendor scoring (Platform Strategy)",
  "nav-platform-operations | Clinical Operations Dashboards",
  "nav-platform-portfolio | Clinical Portfolio Dashboard",
  "nav-platform-explore | Study metrics explorer (Metrics Explorer)",
  "nav-platform-sql | Query workbench (SQL Workbench)",
  "nav-clinical-standards | Standards Conformance",
  "nav-clinical-ai-governance | AI Governance",
  "nav-platform-governance | Data rules and catalog (Data Governance)",
  "nav-clinical | Clinical Journey",
  "nav-labs | Labs",
  "nav-platform | Clinical Data Platform",
  "nav-study-data | Study Data Pipeline",
  "nav-study-studio | Clinical Study Studio",
];

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  )?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

// The palette's static entries moved out of the component (#3490). This pins
// the id and title of every item the palette lists with an empty query, in
// order, so the move cannot reorder, drop or
// rename an entry.
describe("Command palette static entries", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsOpen = true;
    mockIsDyslexic = false;
    workspaceCommandRegistry.clearActions();
    safeStorage.removeItem(MACRO_STORAGE_KEY);
    if (macroEngine.isRecording()) {
      macroEngine.stopRecording();
    }
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    } as Response);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    workspaceCommandRegistry.clearActions();
    safeStorage.removeItem(MACRO_STORAGE_KEY);
    if (macroEngine.isRecording()) {
      macroEngine.stopRecording();
    }
    container.remove();
    document.body.innerHTML = "";
  });

  it("lists the curated items in order without internal routes or unscoped macros", async () => {
    await act(async () => {
      root.render(<CommandPalette />);
    });
    const options = Array.from(document.querySelectorAll('[role="option"]'));
    const rows = options.map(
      (option) =>
        `${option.id.replace(/^palette-option-/, "")} | ${
          option.querySelector(".text-sm.font-semibold")?.textContent ?? ""
        }`
    );
    expect(rows).toEqual(EXPECTED_ROWS);
    expect(document.getElementById("palette-option-nav-admin")).toBeNull();
    expect(document.getElementById("palette-option-nav-offline")).toBeNull();
    expect(document.getElementById("palette-option-nav-newsletter")).toBeNull();
    expect(
      document.getElementById("palette-option-action-macro-start")
    ).toBeNull();
  });

  it("preserves newsletter search discoverability via nav-contact", async () => {
    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(combobox, "newsletter");
    });

    const contactOption = document.getElementById("palette-option-nav-contact");
    expect(contactOption).not.toBeNull();
  });

  it("shows the dyslexia toggle's on-state title while dyslexia mode is on", async () => {
    mockIsDyslexic = true;
    await act(async () => {
      root.render(<CommandPalette />);
    });
    const toggle = document.getElementById(
      "palette-option-action-toggle-dyslexia"
    );
    expect(toggle?.textContent).toContain(
      "Disable Dyslexia Mode (Return to Atkinson/Lexend)"
    );
    expect(toggle?.textContent).toContain("Active");
  });

  it("deduplicates overlapping /api/case-studies URLs while keeping richer static entries", async () => {
    const apiStudies = FALLBACK_CASE_STUDIES.map((study) => ({
      id: study.id,
      slug: study.slug,
      title: study.title,
      primary_language: study.primary_language,
      tags: study.tags,
    }));

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => apiStudies,
    } as Response);

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const options = Array.from(document.querySelectorAll('[role="option"]'));
    const ids = options.map((opt) => opt.id.replace(/^palette-option-/, ""));

    // Richer static entries win for overlapping case studies
    expect(ids).toContain("nav-oxidizemath");
    expect(ids).toContain("case-study-designing-for-my-brother");
    expect(ids).not.toContain("fallback-oxidizemath");
    expect(ids).not.toContain("fallback-designing-for-my-brother");

    // Non-overlapping dynamic case studies are appended
    const nonOverlapping = FALLBACK_CASE_STUDIES.filter(
      (study) =>
        ![
          "oxidizemath",
          "equipose-randomization",
          "lambda-wave",
          "duckdeploy",
          "cardiac-risk-modeling",
          "4glory",
          "crf-xl",
          "designing-for-my-brother",
        ].includes(study.slug)
    );
    for (const study of nonOverlapping) {
      expect(ids).toContain(study.id);
    }

    // Total count equals curated static items + non-overlapping dynamic studies
    expect(options).toHaveLength(EXPECTED_ROWS.length + nonOverlapping.length);
  });

  it("scopes macro controls and saved macros to active workspace actions or active recording", async () => {
    // Seed a saved macro in storage (MacroEngine requires at least 1 recorded step)
    workspaceCommandRegistry.registerAction({
      id: "sandbox:seed",
      title: "Seed Step",
      subToolId: "sandbox",
      subToolName: "Sandbox Terminal",
      handler: vi.fn(),
    });
    macroEngine.startRecording("Saved Routine");
    await workspaceCommandRegistry.executeAction("sandbox:seed");
    macroEngine.saveMacro("Saved Routine");
    workspaceCommandRegistry.clearActions();

    await act(async () => {
      root.render(<CommandPalette />);
    });

    // Without workspace actions, macro controls and saved macros stay hidden
    expect(
      document.getElementById("palette-option-action-macro-start")
    ).toBeNull();
    expect(document.querySelector('[id^="palette-option-macro-"]')).toBeNull();

    // Registering a workspace action reveals start-recording and saved macros
    await act(async () => {
      workspaceCommandRegistry.registerAction({
        id: "sandbox:run",
        title: "Run Sandbox Script",
        subToolId: "sandbox",
        subToolName: "Sandbox Terminal",
        handler: vi.fn(),
      });
    });

    expect(
      document.getElementById("palette-option-action-macro-start")
    ).not.toBeNull();
    expect(
      document.querySelector('[id^="palette-option-macro-"]')
    ).not.toBeNull();

    // Starting recording and clearing workspace actions still keeps stop-and-save visible
    await act(async () => {
      macroEngine.startRecording("Active Session");
      workspaceCommandRegistry.clearActions();
    });

    expect(
      document.getElementById("palette-option-action-macro-stop-save")
    ).not.toBeNull();
    expect(document.querySelector('[id^="palette-option-macro-"]')).toBeNull();
  });

  it("saves and cancels macros with the inline form without calling window.prompt", async () => {
    const promptSpy = vi.spyOn(window, "prompt").mockImplementation(() => null);

    workspaceCommandRegistry.registerAction({
      id: "sandbox:run",
      title: "Run Sandbox Script",
      subToolId: "sandbox",
      subToolName: "Sandbox Terminal",
      handler: vi.fn(),
    });
    macroEngine.startRecording("My Default Macro");
    await workspaceCommandRegistry.executeAction("sandbox:run");

    await act(async () => {
      root.render(<CommandPalette />);
    });

    const stopSaveOption = document.getElementById(
      "palette-option-action-macro-stop-save"
    ) as HTMLElement;
    expect(stopSaveOption).not.toBeNull();

    // Open inline macro-naming form
    await act(async () => {
      stopSaveOption.click();
    });

    expect(promptSpy).not.toHaveBeenCalled();
    expect(mockCloseSearch).not.toHaveBeenCalled();

    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const namingForm = document.querySelector(
      '[data-testid="macro-naming-form"]'
    ) as HTMLFormElement;
    expect(namingForm).not.toBeNull();

    const nameInput = namingForm.querySelector("input") as HTMLInputElement;
    expect(nameInput.value).toBe("My Default Macro");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(nameInput);

    // Pressing Escape cancels naming, announces, and returns focus to search input inside modal
    await act(async () => {
      nameInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });

    expect(
      document.querySelector('[data-testid="macro-naming-form"]')
    ).toBeNull();
    expect(mockCloseSearch).not.toHaveBeenCalled();
    expect(mockAnnounce).toHaveBeenCalledWith(
      "Cancelled saving macro.",
      "polite"
    );
    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(combobox);
    expect(macroEngine.getSavedMacros()).toHaveLength(0);

    // Re-open inline naming form, edit name, and submit
    const stopSaveAgain = document.getElementById(
      "palette-option-action-macro-stop-save"
    ) as HTMLElement;
    await act(async () => {
      stopSaveAgain.click();
    });

    const formAgain = document.querySelector(
      '[data-testid="macro-naming-form"]'
    ) as HTMLFormElement;
    const inputAgain = formAgain.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(inputAgain, "CDISC Validation Flow");
    });

    await act(async () => {
      formAgain.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
    });

    expect(promptSpy).not.toHaveBeenCalled();
    expect(macroEngine.getSavedMacros()).toHaveLength(1);
    expect(macroEngine.getSavedMacros()[0].name).toBe("CDISC Validation Flow");
    expect(mockAnnounce).toHaveBeenCalledWith(
      'Saved macro "CDISC Validation Flow" with 1 steps.',
      "polite"
    );
    expect(mockCloseSearch).toHaveBeenCalledTimes(1);

    promptSpy.mockRestore();
  });

  it("scrolls active option into view on arrow navigation but skips forced scroll on hover", async () => {
    await act(async () => {
      root.render(<CommandPalette />);
    });

    const combobox = document.querySelector(
      'input[role="combobox"]'
    ) as HTMLInputElement;
    const options = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]')
    );
    expect(options.length).toBeGreaterThan(3);

    const scrollSpies = options.map((opt) => {
      const fn = vi.fn();
      opt.scrollIntoView = fn;
      return fn;
    });

    // ArrowDown scrolls option[1] into view
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    expect(scrollSpies[1]).toHaveBeenCalledWith({ block: "nearest" });

    // ArrowUp scrolls option[0] back into view
    await act(async () => {
      combobox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })
      );
    });
    expect(scrollSpies[0]).toHaveBeenCalledWith({ block: "nearest" });

    // Pointer hover updates selection without calling scrollIntoView
    scrollSpies.forEach((spy) => spy.mockClear());
    await act(async () => {
      options[2].dispatchEvent(
        new MouseEvent("mouseover", {
          bubbles: true,
          relatedTarget: document.body,
        })
      );
    });
    expect(options[2].getAttribute("aria-selected")).toBe("true");
    expect(scrollSpies[2]).not.toHaveBeenCalled();

    // Missing scrollIntoView (JSDOM default) does not throw
    (options[3] as { scrollIntoView?: unknown }).scrollIntoView = undefined;
    await expect(
      act(async () => {
        combobox.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
      })
    ).resolves.not.toThrow();
  });
});
