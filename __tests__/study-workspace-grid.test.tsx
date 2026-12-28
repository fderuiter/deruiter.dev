/**
 * @vitest-environment jsdom
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import axe from "axe-core";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";

const downloads = vi.hoisted(() => [] as { content: string; name: string }[]);
vi.mock("@/lib/download", () => ({
  downloadFile: (content: string, name: string) => {
    downloads.push({ content, name });
  },
}));
import { StudyDesignGrid } from "@/components/study-workspace/StudyDesignGrid";
import {
  STUDY_WORKSPACE_DRAFT_KEY,
  STUDY_WORKSPACE_DRAFT_QUARANTINE_KEY,
  loadStudyWorkspaceDraft,
} from "@/components/study-workspace/randomization-draft-storage";

afterEach(() => {
  cleanup();
  downloads.length = 0;
  // Unmounting flushes the draft; each test starts with none.
  localStorage.removeItem(STUDY_WORKSPACE_DRAFT_KEY);
  localStorage.removeItem(STUDY_WORKSPACE_DRAFT_QUARANTINE_KEY);
});

/** The design view's arms-by-epochs grid (#3401, ADR 0074). */

async function opened() {
  const view = render(<StudyDesignGrid />);
  await screen.findByRole("table");
  return view;
}

const table = () => screen.getByRole("table");
const cellButtons = () =>
  within(table())
    .getAllByRole("button")
    .filter((button) => button.closest("td"));

function renameFirstArm(name: string) {
  fireEvent.click(
    within(within(table()).getAllByRole("rowheader")[0]).getByRole("button")
  );
  const panel = screen.getByRole("region", { name: /^Edit arm / });
  fireEvent.change(within(panel).getByRole("textbox", { name: "Arm name" }), {
    target: { value: name },
  });
  fireEvent.click(within(panel).getByRole("button", { name: "Rename" }));
}

describe("study design grid", () => {
  it("renders a labelled cell for every arm and epoch pair", async () => {
    await opened();
    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((header) => header.textContent)
    ).toEqual([
      "SCREENINGScreening",
      "TREATMENTTreatment",
      "FOLLOW-UPFollow-Up",
    ]);
    expect(within(table()).getAllByRole("rowheader")).toHaveLength(3);
    expect(cellButtons()).toHaveLength(9);
    expect(
      screen.getByRole("button", {
        name: "Placebo, TREATMENT: Placebo",
      })
    ).toBeTruthy();
    expect(
      screen.getByText("Every arm and epoch pair has a cell.")
    ).toBeTruthy();
  });

  it("shows a finding where a blank study's design has no cell", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: /Study actions/ }));
    fireEvent.click(screen.getByRole("button", { name: "New blank study" }));
    await screen.findByText(/no arms or epochs yet/);
    fireEvent.change(screen.getByRole("textbox", { name: "Arm name" }), {
      target: { value: "Device" },
    });
    fireEvent.click(
      within(screen.getByRole("group", { name: "Add an arm" })).getByRole(
        "button",
        { name: "Add" }
      )
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Epoch name" }), {
      target: { value: "Screening" },
    });
    fireEvent.click(
      within(screen.getByRole("group", { name: "Add an epoch" })).getByRole(
        "button",
        { name: "Add" }
      )
    );
    expect(
      screen.getByRole("button", { name: "Device, Screening: no cell" })
    ).toBeTruthy();
    expect(screen.getByText("Device has no cell in Screening.")).toBeTruthy();
  });

  it("renames an arm from the inspector and undoes it", async () => {
    await opened();
    fireEvent.click(
      within(within(table()).getAllByRole("rowheader")[0]).getByRole("button")
    );
    const panel = screen.getByRole("region", { name: "Edit arm Placebo" });
    fireEvent.change(within(panel).getByRole("textbox", { name: "Arm name" }), {
      target: { value: "Matched Placebo" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "Rename" }));
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Matched Placebo"
    );
    expect(screen.getByText("Revision R2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Placebo"
    );
    expect(screen.getByText("Revision R3")).toBeTruthy();
  });

  it("moves an element to another cell with the keyboard action", async () => {
    await opened();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Placebo, SCREENING: Screening",
      })
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit element Screening",
      })
    );
    const panel = screen.getByRole("region", {
      name: "Edit element Screening",
    });
    fireEvent.change(
      within(panel).getByRole("combobox", { name: "Move to cell" }),
      { target: { value: "0" } }
    );
    fireEvent.click(within(panel).getByRole("button", { name: "Move" }));
    expect(
      screen.getByRole("button", {
        name: "Placebo, SCREENING: no elements",
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: /^Placebo, TREATMENT: Placebo, Screening$/,
      })
    ).toBeTruthy();
  });

  it("shows why an epoch the schedule uses cannot be removed", async () => {
    await opened();
    fireEvent.click(
      within(within(table()).getAllByRole("columnheader")[1]).getByRole(
        "button"
      )
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove epoch" }));
    // The reference schedule places activities in this epoch, so the
    // removal is refused and the grid says why.
    expect(screen.getByRole("alert").textContent).toMatch(/still referenced/);
    expect(within(table()).getAllByRole("columnheader")).toHaveLength(3);
  });

  it("has no axe violations", async () => {
    const { container } = await opened();
    const results = await axe.run(container, {
      rules: { region: { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("records masking and trial intent from the Inspector, with Undo, and passes axe (#4107)", async () => {
    const { container } = await opened();
    const inspector = () =>
      screen.getByRole("region", { name: "Study metadata" });
    fireEvent.change(
      within(inspector()).getByRole("combobox", { name: "Masking" }),
      { target: { value: "C49659" } }
    );
    const intents = within(inspector()).getByRole("group", {
      name: "Trial intent",
    });
    fireEvent.click(
      within(intents).getByRole("checkbox", { name: /^Treatment Study/ })
    );
    fireEvent.click(
      within(intents).getByRole("checkbox", { name: /^Prevention Study/ })
    );
    fireEvent.click(
      within(inspector()).getByRole("button", { name: "Save metadata" })
    );
    expect(screen.getByText("Revision R2")).toBeTruthy();
    expect(
      (
        within(inspector()).getByRole("combobox", {
          name: "Masking",
        }) as HTMLSelectElement
      ).value
    ).toBe("C49659");
    expect(
      (
        within(inspector()).getByRole("checkbox", {
          name: /^Treatment Study/,
        }) as HTMLInputElement
      ).checked
    ).toBe(true);

    const results = await axe.run(container, {
      rules: { region: { enabled: false } },
    });
    expect(results.violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(
      (
        within(inspector()).getByRole("combobox", {
          name: "Masking",
        }) as HTMLSelectElement
      ).value
    ).toBe("C15228");
  });

  it("saves an edit as a draft and offers it back after a reload", async () => {
    const first = await opened();
    renameFirstArm("TAVR arm");
    expect(
      await screen.findByText(
        "Draft saved in this browser.",
        {},
        { timeout: 3000 }
      )
    ).toBeTruthy();
    first.unmount();

    await opened();
    expect(
      screen.getByRole("heading", { name: "A saved draft is in this browser" })
    ).toBeTruthy();
    // The reference study stays open until the person chooses.
    expect(screen.getByText("Revision R1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore draft" }));
    expect(screen.getByText("Revision R2")).toBeTruthy();
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "TAVR arm"
    );
  });

  it("discards an offered draft only when asked", async () => {
    const first = await opened();
    renameFirstArm("Renamed");
    first.unmount();
    expect(loadStudyWorkspaceDraft().status).toBe("recovered");

    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(loadStudyWorkspaceDraft().status).toBe("empty");
  });

  it("sets an unreadable draft aside and offers its text for download", async () => {
    localStorage.setItem(STUDY_WORKSPACE_DRAFT_KEY, "{broken");
    await opened();
    expect(
      await screen.findByRole("button", { name: "Download unreadable draft" })
    ).toBeTruthy();
    expect(screen.getByText("not-json")).toBeTruthy();
    expect(localStorage.getItem(STUDY_WORKSPACE_DRAFT_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(
      screen.queryByRole("button", { name: "Download unreadable draft" })
    ).toBeNull();
  });

  it("edits Protocol ID, Study name, and Phase in Inspector and propagates to MetadataStage and CSV headers with Undo and Redo", async () => {
    await opened();
    const inspector = screen.getByRole("region", { name: "Study metadata" });
    fireEvent.change(
      within(inspector).getByRole("textbox", { name: "Protocol ID" }),
      { target: { value: "VALVE-2028-P2" } }
    );
    fireEvent.change(
      within(inspector).getByRole("textbox", { name: "Study name" }),
      { target: { value: "Transcatheter Valve Phase II" } }
    );
    fireEvent.change(
      within(inspector).getByRole("combobox", { name: "Phase" }),
      { target: { value: "C15601" } }
    );
    fireEvent.click(
      within(inspector).getByRole("button", { name: "Save metadata" })
    );
    expect(screen.getByText("Revision R2")).toBeTruthy();

    // Check MetadataStage in RandomizationWorkspace for a stored plan.
    const randArea = within(
      screen.getByRole("region", { name: "Randomization work area" })
    );
    fireEvent.click(
      randArea.getByRole("button", { name: "Add a plan for this design" })
    );
    fireEvent.click(randArea.getByRole("checkbox"));
    const stageNav = within(
      randArea.getByRole("navigation", { name: "Randomization stages" })
    );
    fireEvent.click(
      stageNav
        .getAllByRole("button")
        .find((b) => b.textContent?.endsWith("Study metadata"))!
    );
    expect(randArea.getByText("VALVE-2028-P2")).toBeTruthy();
    expect(randArea.getByText("Transcatheter Valve Phase II")).toBeTruthy();
    expect(randArea.getByText("Phase II Trial")).toBeTruthy();

    // Undo metadata edit (after undoing plan state + plan creation) or test Undo/Redo directly:
    fireEvent.click(screen.getByRole("button", { name: "Undo" })); // undo notice ack
    fireEvent.click(screen.getByRole("button", { name: "Undo" })); // undo add plan
    fireEvent.click(screen.getByRole("button", { name: "Undo" })); // undo metadata edit
    const undoneInspector = screen.getByRole("region", {
      name: "Study metadata",
    });
    expect(
      (
        within(undoneInspector).getByRole("textbox", {
          name: "Protocol ID",
        }) as HTMLInputElement
      ).value
    ).toBe("DEMO-301");

    // Redo metadata edit and export CSV to confirm header propagation.
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(
      (
        within(
          screen.getByRole("region", { name: "Study metadata" })
        ).getByRole("textbox", { name: "Protocol ID" }) as HTMLInputElement
      ).value
    ).toBe("VALVE-2028-P2");

    fireEvent.click(stageNav.getAllByRole("button")[0]);
    fireEvent.click(randArea.getByRole("checkbox"));
    fireEvent.click(
      stageNav
        .getAllByRole("button")
        .find((b) => b.textContent?.endsWith("Review"))!
    );
    fireEvent.click(
      randArea.getByRole("button", { name: "Promote to a plan for this study" })
    );
    fireEvent.click(
      stageNav
        .getAllByRole("button")
        .find((b) => b.textContent?.endsWith("Mechanics"))!
    );
    const blockSizeInput = randArea.getByLabelText(
      "Block sizes, separated by commas"
    );
    fireEvent.change(blockSizeInput, { target: { value: "3, 6" } });
    fireEvent.blur(blockSizeInput);
    const seedInput = randArea.getByLabelText("Seed");
    fireEvent.change(seedInput, { target: { value: "MetaCsvSeed1" } });
    fireEvent.blur(seedInput);
    fireEvent.click(
      stageNav
        .getAllByRole("button")
        .find((b) => b.textContent?.endsWith("Review"))!
    );
    const runRegion = within(
      screen.getByRole("region", { name: "Run and results", hidden: true })
    );
    fireEvent.click(runRegion.getByRole("button", { name: "Run" }));
    await runRegion.findByRole("table");
    fireEvent.click(runRegion.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].content).toContain("# Protocol ID: VALVE-2028-P2");
    expect(downloads[0].content).toContain(
      "# Study name: Transcatheter Valve Phase II"
    );
    expect(downloads[0].content).toContain("# Phase: Phase II Trial");
  });

  it("imports multi-design USDM via ModalContainer while preserving unselected content, saves and reopens .study.json, enforces the size limit, and surfaces schema diagnostics", async () => {
    await opened();
    const fileInput = screen.getByTestId(
      "study-repository-file-input"
    ) as HTMLInputElement;

    // 1. Oversized file (> 25 MiB repository limit) is rejected before reading or parsing.
    const oversized = new File(["{}"], "too-large.usdm.json", {
      type: "application/json",
    });
    Object.defineProperty(oversized, "size", {
      value: 26 * 1024 * 1024,
    });
    const readSpy = vi.spyOn(oversized, "text");
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    const sizeFeedback = await screen.findByTestId("study-repository-feedback");
    expect(sizeFeedback.textContent).toMatch(/exceeding the/);
    expect(readSpy).not.toHaveBeenCalled();

    // 2. Export workspace -> downloads .study.json -> re-import via StudyRepositoryBar file input.
    fireEvent.click(screen.getByRole("button", { name: /Study actions/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Export workspace (.study.json)" })
    );
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].name).toMatch(/\.study\.json$/);
    const savedWorkspaceJson = downloads[0].content;
    downloads.length = 0;

    const wsFile = new File([savedWorkspaceJson], "reopened.study.json", {
      type: "application/json",
    });
    fireEvent.change(fileInput, { target: { files: [wsFile] } });
    await waitFor(() =>
      expect(
        (
          screen.getByRole("combobox", {
            name: "Active study",
          }) as HTMLSelectElement
        ).value
      ).not.toBe("DEMO-301")
    );

    // 3. Multi-version & multi-design USDM with extensionAttributes opens ModalContainer and preserves unselected items on Export USDM.
    const baseStudy = structuredClone(TAVR_SAVR_USDM.study);
    const baseVersion = baseStudy.versions![0];
    const baseDesign = baseVersion.studyDesigns![0];
    const secondDesign = {
      id: "design_cohort_b",
      name: "Registry Cohort Design",
      rationale: "Parallel registry cohort",
      arms: [],
      epochs: [],
      studyCells: [],
      eligibilityCriteria: [],
      population: {
        id: "pop_reg_1",
        name: "Registry population",
        includesHealthySubjects: false,
        instanceType: "StudyDesignPopulation" as const,
      },
      model: {
        id: "model_reg_1",
        code: "C82639",
        codeSystem: "http://www.cdisc.org",
        codeSystemVersion: "2026-09-25",
        decode: "Parallel Study",
        instanceType: "Code" as const,
      },
      instanceType: "InterventionalStudyDesign" as const,
    };
    const secondVersion = {
      id: "study_version_2",
      versionIdentifier: "2",
      rationale: "Preserved version 2",
      studyIdentifiers: [],
      titles: [],
      studyDesigns: [
        {
          ...structuredClone(secondDesign),
          id: "design_v2_only",
          name: "Version 2 Design",
          population: {
            ...structuredClone(secondDesign.population),
            id: "pop_v2_1",
          },
          model: {
            ...structuredClone(secondDesign.model),
            id: "model_v2_1",
          },
        },
      ],
      instanceType: "StudyVersion" as const,
    };
    const multiDoc = {
      ...structuredClone(TAVR_SAVR_USDM),
      study: {
        ...baseStudy,
        extensionAttributes: [
          {
            id: "ext_preserved_root",
            url: "https://example.org/ext/preserved",
            valueString: "keep-me",
            instanceType: "ExtensionAttribute" as const,
          },
        ],
        versions: [
          {
            ...baseVersion,
            studyDesigns: [baseDesign, secondDesign],
          },
          secondVersion,
        ],
      },
    };

    const multiFile = new File(
      [JSON.stringify(multiDoc)],
      "multi-design.usdm.json",
      { type: "application/json" }
    );
    fireEvent.change(fileInput, { target: { files: [multiFile] } });

    const modal = await screen.findByRole("dialog", {
      name: "Choose study version and design",
    });
    fireEvent.change(
      within(modal).getByRole("combobox", { name: "Study design" }),
      { target: { value: "design_cohort_b" } }
    );
    fireEvent.click(
      within(modal).getByRole("button", { name: "Open selected design" })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Choose study version and design",
        })
      ).toBeNull()
    );

    fireEvent.click(screen.getByRole("button", { name: /Study actions/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Export USDM (.usdm.json)" })
    );
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].name).toMatch(/\.usdm\.json$/);
    const exportedUsdm = JSON.parse(downloads[0].content) as {
      study: {
        extensionAttributes: unknown[];
        versions: Array<{ studyDesigns: unknown[] }>;
      };
    };
    expect(exportedUsdm.study.extensionAttributes).toEqual([
      expect.objectContaining({
        id: "ext_preserved_root",
        valueString: "keep-me",
      }),
    ]);
    expect(exportedUsdm.study.versions).toHaveLength(2);
    expect(exportedUsdm.study.versions[0].studyDesigns).toHaveLength(2);
    downloads.length = 0;

    // 4. Schema-invalid USDM imports cleanly (per ADR 0074) and surfaces validation diagnostics on Export USDM.
    const invalidDoc = {
      ...structuredClone(TAVR_SAVR_USDM),
      study: {
        ...structuredClone(TAVR_SAVR_USDM.study),
        id: "not-a-valid-uuid",
      },
    };
    const invalidFile = new File(
      [JSON.stringify(invalidDoc)],
      "invalid-schema.usdm.json",
      { type: "application/json" }
    );
    fireEvent.change(fileInput, { target: { files: [invalidFile] } });
    await waitFor(() =>
      expect(
        (
          screen.getByRole("combobox", {
            name: "Active study",
          }) as HTMLSelectElement
        ).value
      ).toBe("invalid-schema")
    );
    fireEvent.click(screen.getByRole("button", { name: /Study actions/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Export USDM (.usdm.json)" })
    );
    const diagHeading = await screen.findByRole("heading", {
      name: /Canonical USDM export blocked/,
    });
    expect(diagHeading).toBeTruthy();
    expect(downloads).toHaveLength(0);
  });

  it("persists DEMO-301 via repository.selectStudy when initialize returns activeStudyId null", async () => {
    const idb = new IDBFactory();
    const repo = createStudyRepositoryClient({ indexedDB: idb });
    const baseInit = repo.initialize.bind(repo);
    vi.spyOn(repo, "initialize").mockImplementation(async () => {
      const snap = await baseInit();
      return { ...snap, activeStudyId: null, activeRecord: null };
    });
    const selectSpy = vi.spyOn(repo, "selectStudy");

    render(<StudyDesignGrid repository={repo} />);
    await screen.findByRole("table");

    expect(selectSpy).toHaveBeenCalledWith("DEMO-301");
    expect(
      (
        screen.getByRole("combobox", {
          name: "Active study",
        }) as HTMLSelectElement
      ).value
    ).toBe("DEMO-301");
    repo.dispose();
  });

  it("renders a layout-reserving aria-busy skeleton while the study session is opening", () => {
    const repo = createStudyRepositoryClient();
    vi.spyOn(repo, "initialize").mockImplementation(
      () => new Promise(() => {})
    );

    const { container } = render(<StudyDesignGrid repository={repo} />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.textContent).toContain("Opening the study…");
    expect(
      container.querySelectorAll(".motion-safe\\:animate-pulse").length
    ).toBeGreaterThan(0);
    repo.dispose();
  });

  it("surfaces QuotaExceededError with Retry save, retries cleanly, and clears generic save errors on study switch", async () => {
    const idb = new IDBFactory();
    const repo = createStudyRepositoryClient({ indexedDB: idb });
    const baseSave = repo.saveWorkspace.bind(repo);
    let failMode: "quota" | "generic" | null = "quota";
    const saveSpy = vi
      .spyOn(repo, "saveWorkspace")
      .mockImplementation((...args) => {
        if (failMode === "quota") {
          const err = new Error("The quota has been exceeded.");
          err.name = "QuotaExceededError";
          return Promise.reject(err);
        }
        if (failMode === "generic") {
          return Promise.reject(
            new TypeError(
              "Cannot read properties of undefined\n    at IDBTransaction (https://deruiter.dev/chunk.js:1:2)"
            )
          );
        }
        return baseSave(...args);
      });

    render(<StudyDesignGrid repository={repo} />);
    await screen.findByRole("table");

    // Trigger a save that rejects with QuotaExceededError.
    renameFirstArm("Quota Test Arm");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Browser storage is full/i);
    const retryBtn = screen.getByRole("button", { name: "Retry save" });
    expect(retryBtn.className).toContain("min-h-12");

    // Clear simulated failure and click Retry save -> persists and clears banner.
    failMode = null;
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Retry save" })).toBeNull();
    });
    expect(saveSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Trigger a generic error with raw stack trace -> sanitized, then cleared on study switch.
    failMode = "generic";
    renameFirstArm("Generic Error Arm");
    const genericAlert = await screen.findByRole("alert");
    expect(genericAlert.textContent).not.toMatch(/TypeError|https?:\/\//);
    expect(genericAlert.textContent).toMatch(/could not be saved/i);

    failMode = null;
    const studySelect = screen.getByRole("combobox", { name: "Active study" });
    const options = within(studySelect).getAllByRole(
      "option"
    ) as HTMLOptionElement[];
    const otherStudy = options.find((opt) => opt.value !== "DEMO-301");
    if (otherStudy) {
      fireEvent.change(studySelect, { target: { value: otherStudy.value } });
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Retry save" })).toBeNull();
      });
    }

    repo.dispose();
  });

  it("surfaces errors from conflict force-save and branch actions with Retry save", async () => {
    const idb = new IDBFactory();
    const repo = createStudyRepositoryClient({ indexedDB: idb });
    const baseSave = repo.saveWorkspace.bind(repo);
    const baseBranch = repo.branchConflictToNewStudy.bind(repo);

    let mode: "conflict" | "fail-force" | "fail-branch" | "ok" = "conflict";
    vi.spyOn(repo, "saveWorkspace").mockImplementation(async (...args) => {
      const [studyId, , options] = args;
      if (mode === "conflict" && !options?.force) {
        const latest = await repo.getRecord(studyId);
        return {
          status: "conflict",
          expectedRevisionId: options?.expectedRevisionId ?? "R1",
          currentRevisionId: "R99",
          latestRecord: latest,
        };
      }
      if (mode === "fail-force" && options?.force) {
        throw new Error("Force overwrite failed.");
      }
      return baseSave(...args);
    });
    vi.spyOn(repo, "branchConflictToNewStudy").mockImplementation((...args) => {
      if (mode === "fail-branch") {
        const err = new Error("Quota exceeded while branching");
        err.name = "QuotaExceededError";
        return Promise.reject(err);
      }
      return baseBranch(...args);
    });

    render(<StudyDesignGrid repository={repo} />);
    await screen.findByRole("table");

    // 1. Trigger conflict -> click Overwrite -> fails -> Retry save succeeds.
    renameFirstArm("Conflict Arm 1");
    const overwriteBtn = await screen.findByRole("button", {
      name: /Overwrite with this tab/i,
    });
    mode = "fail-force";
    fireEvent.click(overwriteBtn);

    const forceAlert = await screen.findByRole("alert");
    expect(forceAlert.textContent).toContain("Force overwrite failed.");
    mode = "ok";
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Retry save" })).toBeNull();
    });

    // 2. Trigger conflict -> click Save as branch -> fails -> Retry save succeeds.
    mode = "conflict";
    renameFirstArm("Conflict Arm 2");
    const branchBtn = await screen.findByRole("button", {
      name: /Save as branch/i,
    });
    mode = "fail-branch";
    fireEvent.click(branchBtn);

    const branchAlert = await screen.findByRole("alert");
    expect(branchAlert.textContent).toMatch(/Browser storage is full/i);
    mode = "ok";
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Retry save" })).toBeNull();
    });

    repo.dispose();
  });

  it("supports Cmd/Ctrl+Z undo and Cmd/Ctrl+Shift+Z or Ctrl+Y redo shortcuts while respecting inputs and conflict dialogs", async () => {
    const repo = createStudyRepositoryClient();
    const baseSave = repo.saveWorkspace.bind(repo);
    let returnConflict = false;
    vi.spyOn(repo, "saveWorkspace").mockImplementation(async (...args) => {
      if (returnConflict) {
        const latest = await repo.getRecord(args[0]);
        return {
          status: "conflict",
          expectedRevisionId: "R1",
          currentRevisionId: "R99",
          latestRecord: latest,
        };
      }
      return baseSave(...args);
    });

    render(<StudyDesignGrid repository={repo} />);
    await screen.findByRole("table");

    const undoBtn = screen.getByRole("button", { name: "Undo" });
    const redoBtn = screen.getByRole("button", { name: "Redo" });
    expect(undoBtn.getAttribute("aria-keyshortcuts")).toBe("Control+Z Meta+Z");
    expect(redoBtn.getAttribute("aria-keyshortcuts")).toBe(
      "Control+Shift+Z Meta+Shift+Z Control+Y"
    );

    renameFirstArm("Keyboard Shortcut Arm");
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Keyboard Shortcut Arm"
    );

    // Focus an input and press Ctrl+Z -> must NOT undo the study edit.
    const armNameInput = within(
      screen.getByRole("region", { name: /^Edit arm / })
    ).getByRole("textbox", { name: "Arm name" });
    armNameInput.focus();
    fireEvent.keyDown(armNameInput, { key: "z", ctrlKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Keyboard Shortcut Arm"
    );

    // Focus a contenteditable element and press Meta+Z -> must NOT undo.
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);
    fireEvent.keyDown(editable, { key: "z", metaKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Keyboard Shortcut Arm"
    );
    editable.remove();

    // Blur back to document body -> Ctrl+Z undoes and announces via live region.
    armNameInput.blur();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Placebo"
    );
    expect(screen.getByRole("status").textContent).toMatch(/^Undid:/);

    // Ctrl+Y redoes.
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Keyboard Shortcut Arm"
    );
    expect(screen.getByRole("status").textContent).toMatch(/^Redid:/);

    // Meta+Z undoes, Meta+Shift+Z redoes.
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Placebo"
    );
    fireEvent.keyDown(window, { key: "z", metaKey: true, shiftKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Keyboard Shortcut Arm"
    );

    // When conflictPrompt is open, Ctrl+Z must NOT undo.
    returnConflict = true;
    renameFirstArm("Conflict Guard Arm");
    await screen.findByRole("button", { name: /Overwrite with this tab/i });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(within(table()).getAllByRole("rowheader")[0].textContent).toContain(
      "Conflict Guard Arm"
    );

    repo.dispose();
  });
});
