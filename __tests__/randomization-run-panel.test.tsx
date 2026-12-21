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
import { afterEach, describe, expect, it, vi } from "vitest";

const downloads = vi.hoisted(() => [] as { content: string; name: string }[]);
vi.mock("@/lib/download", () => ({
  downloadFile: (content: string, name: string) => {
    downloads.push({ content, name });
  },
}));
import { verifyArtifact } from "@/lib/randomization";
import { StudyDesignGrid } from "@/components/study-workspace/StudyDesignGrid";

afterEach(() => {
  cleanup();
  downloads.length = 0;
});

/** Run, cancel and results in the Randomization work area (#4006 part 3). */

async function opened() {
  const view = render(<StudyDesignGrid />);
  await screen.findByRole("table");
  return view;
}

const area = () =>
  within(screen.getByRole("region", { name: "Randomization work area" }));
const runArea = () =>
  within(screen.getByRole("region", { name: "Run and results", hidden: true }));
const stageButton = (title: string) =>
  within(area().getByRole("navigation", { name: "Randomization stages" }))
    .getAllByRole("button")
    .find((button) => button.textContent?.endsWith(title))!;

function commit(label: string, value: string) {
  const input = area().getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

async function readyExploration() {
  await opened();
  fireEvent.click(stageButton("Mechanics"));
  commit("Seed", "RunPanelSeed1");
  fireEvent.click(stageButton("Review"));
}

describe("randomization run panel", () => {
  it("keeps Run off until the plan is ready", async () => {
    await opened();
    fireEvent.click(stageButton("Review"));
    expect(
      (runArea().getByRole("button", { name: "Run" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      runArea().getByText(/Run is available once review reports/)
    ).toBeTruthy();
  });

  it("runs the frozen request, shows masked results and pages them", async () => {
    await readyExploration();
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await waitFor(() =>
      expect(
        runArea().getByText(/^16 of 16 allocations generated/)
      ).toBeTruthy()
    );
    const table = await runArea().findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(17);
    expect(within(table).queryByText("Treatment")).toBeNull();
    expect(
      (
        runArea().getByRole("button", {
          name: "Next rows",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    // An exploration never exports.
    expect(
      (
        runArea().getByRole("button", {
          name: "Download CSV",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      runArea().getByText(/An exploration cannot be exported/)
    ).toBeTruthy();
  });

  it("reproduces the same digest on a rerun with the same seed", async () => {
    await readyExploration();
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    const first = await runArea().findByText(/^[0-9a-f]{64}$/);
    const digest = first.textContent;
    fireEvent.click(runArea().getByRole("button", { name: "Run again" }));
    await waitFor(() =>
      expect(runArea().getByText(/^[0-9a-f]{64}$/).textContent).toBe(digest)
    );
  });

  it("marks results stale after a plan edit and keeps them visible", async () => {
    await readyExploration();
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await runArea().findByRole("table");
    fireEvent.click(stageButton("Mechanics"));
    commit("Seed", "AnotherSeed2");
    fireEvent.click(stageButton("Review"));
    expect(runArea().getByRole("alert").textContent).toMatch(
      /stale: inputs-changed/
    );
    expect(runArea().getByRole("table")).toBeTruthy();
  });

  it("exports a promoted plan's masked schedule with the study metadata", async () => {
    await opened();
    fireEvent.click(area().getByRole("checkbox"));
    fireEvent.click(stageButton("Review"));
    fireEvent.click(
      area().getByRole("button", { name: "Promote to a plan for this study" })
    );
    fireEvent.click(stageButton("Mechanics"));
    commit("Block sizes, separated by commas", "3, 6");
    commit("Seed", "ExportSeed42");
    fireEvent.click(stageButton("Review"));
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await runArea().findByRole("table");
    fireEvent.click(runArea().getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    // The file starts with a UTF-8 byte order mark for spreadsheet tools.
    expect(downloads[0].content.startsWith("\uFEFF")).toBe(true);
    const csv = downloads[0].content.slice(1);
    expect(csv).toMatch(/^# Protocol ID: \S+/m);
    expect(csv).toMatch(/^# Study name: \S+/m);
    expect(csv).toMatch(/^# Phase: \S+/m);
    // A masked presentation leaves the seed out (#4010).
    expect(csv).not.toContain("ExportSeed42");
    expect(csv).toMatch(/masked-presentation/);
    const lines = csv.split("\r\n");
    const header = lines.findIndex((l) => l.startsWith("Subject ID,"));
    expect(
      lines.slice(header + 1).filter((l) => l.endsWith(",Blinded")).length
    ).toBe(16);
  });

  it("has no axe violations with results on screen", async () => {
    const { container } = await opened();
    fireEvent.click(stageButton("Mechanics"));
    commit("Seed", "RunPanelSeed1");
    fireEvent.click(stageButton("Review"));
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await runArea().findByRole("table");
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("previews, copies and packages a static or dynamic script from one prepared text (#4012, #4013)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const { container } = await opened();
    fireEvent.click(area().getByRole("checkbox"));
    fireEvent.click(stageButton("Review"));
    fireEvent.click(
      area().getByRole("button", { name: "Promote to a plan for this study" })
    );
    fireEvent.click(stageButton("Mechanics"));
    commit("Block sizes, separated by commas", "3, 6");
    commit("Seed", "CodeSeed77");
    fireEvent.click(stageButton("Review"));
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await runArea().findByRole("table");

    const code = within(runArea().getByRole("region", { name: "Code export" }));
    const show = () =>
      code.getByRole("button", { name: "Show code" }) as HTMLButtonElement;
    expect(show().disabled).toBe(true);
    expect(
      code.getByText(/Scripts carry every treatment assignment/)
    ).toBeTruthy();
    // The studio's block plan uses a random pool, so Python offers dynamic.
    expect(
      (code.getByRole("radio", { name: "Dynamic" }) as HTMLInputElement)
        .disabled
    ).toBe(false);

    fireEvent.change(runArea().getByRole("combobox", { name: "Persona" }), {
      target: { value: "Biostatistician" },
    });
    fireEvent.click(
      runArea().getByRole("checkbox", {
        name: "I understand this export reveals or can rebuild every treatment assignment.",
      })
    );
    expect(show().disabled).toBe(false);

    fireEvent.click(show());
    const preview = await code.findByLabelText(
      "randomization_schedule.py preview"
    );
    expect(preview.textContent).toContain("ROWS = (");
    fireEvent.click(code.getByRole("button", { name: "Copy code" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toBe(preview.textContent);

    fireEvent.click(code.getByRole("radio", { name: "Dynamic" }));
    expect(
      code.queryByLabelText("randomization_schedule.py preview")
    ).toBeNull();
    fireEvent.click(show());
    const dynamic = await code.findByLabelText(
      "randomization_schedule_dynamic.py preview"
    );
    expect(dynamic.textContent).toContain("class MT19937");
    expect(dynamic.textContent).not.toContain("ROWS = (");

    // SAS has no dynamic script, so the mode falls back to static.
    fireEvent.click(code.getByRole("radio", { name: "SAS" }));
    expect(
      (code.getByRole("radio", { name: /^Dynamic/ }) as HTMLInputElement)
        .disabled
    ).toBe(true);
    expect(
      code.getAllByText(/A dynamic script for this language is not qualified/)
        .length
    ).toBeGreaterThan(0);
    expect(
      code.queryByLabelText("randomization_schedule_dynamic.py preview")
    ).toBeNull();
    expect(code.getByText(/Syntax only/)).toBeTruthy();
    fireEvent.click(
      code.getByRole("button", { name: "Download SAS package (ZIP)" })
    );
    await waitFor(() =>
      expect(downloads.map((d) => d.name)).toEqual([
        expect.stringMatching(/-full-sas-static-code\.zip$/),
      ])
    );

    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("unmasks treatment as Biostatistician or Academic, exports CSV and artifact JSON after disclosure acknowledgment, and verifies the artifact", async () => {
    await opened();
    fireEvent.click(area().getByRole("checkbox"));
    fireEvent.click(stageButton("Review"));
    fireEvent.click(
      area().getByRole("button", { name: "Promote to a plan for this study" })
    );
    fireEvent.click(stageButton("Mechanics"));
    commit("Block sizes, separated by commas", "3, 6");
    commit("Seed", "VerifySeed99");
    fireEvent.click(stageButton("Review"));
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await runArea().findByRole("table");

    // Masked view blocks artifact JSON until treatment is unmasked.
    const jsonButtonMasked = runArea().getByRole("button", {
      name: "Download artifact JSON",
    }) as HTMLButtonElement;
    expect(jsonButtonMasked.disabled).toBe(true);

    // Switch to Biostatistician -> treatment unmasked -> disclosure checkbox appears, exports gated until checked.
    fireEvent.change(runArea().getByRole("combobox", { name: "Persona" }), {
      target: { value: "Biostatistician" },
    });
    const disclosureBox = runArea().getByRole("checkbox", {
      name: "I understand this export reveals or can rebuild every treatment assignment.",
    }) as HTMLInputElement;
    expect(disclosureBox.checked).toBe(false);
    expect(
      (
        runArea().getByRole("button", {
          name: "Download CSV",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (
        runArea().getByRole("button", {
          name: "Download artifact JSON",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);

    fireEvent.click(disclosureBox);
    expect(disclosureBox.checked).toBe(true);

    fireEvent.click(runArea().getByRole("button", { name: "Download CSV" }));
    fireEvent.click(
      runArea().getByRole("button", { name: "Download artifact JSON" })
    );
    await waitFor(() => expect(downloads).toHaveLength(2));

    const csvExport = downloads.find((d) => d.name.endsWith("-schedule.csv"))!;
    expect(csvExport.content).toMatch(/full-disclosure/);
    expect(csvExport.content).not.toContain("MASKED");

    const artifactExport = downloads.find((d) =>
      d.name.endsWith("-interchange.json")
    )!;
    const directCheck = verifyArtifact(artifactExport.content);
    expect(directCheck.outcome).toBe("verified");

    // Round-trip through VerificationPanel in the UI by uploading the exported file.
    const verifyRegion = within(
      screen.getByRole("region", { name: "Verify an artifact", hidden: true })
    );
    fireEvent.change(
      verifyRegion.getByLabelText("Artifact file (JSON, up to 8 MiB)"),
      {
        target: {
          files: [
            new File([artifactExport.content], artifactExport.name, {
              type: "application/json",
            }),
          ],
        },
      }
    );
    const verifyBanner = await verifyRegion.findByText(
      /Verified\. The digest matches/
    );
    expect(verifyBanner.textContent).toContain("Verified.");
    expect(verifyRegion.queryByText(/missing a field/i)).toBeNull();

    // Switching to TrialManager + Academic resets fullDisclosureAcknowledged, and unmasking Academic shows the checkbox again.
    fireEvent.change(runArea().getByRole("combobox", { name: "Persona" }), {
      target: { value: "TrialManager" },
    });
    fireEvent.change(
      runArea().getByRole("combobox", { name: "Organization" }),
      { target: { value: "Academic" } }
    );
    fireEvent.click(
      runArea().getByRole("checkbox", {
        name: "Show treatment values",
      })
    );
    const academicDisclosureBox = runArea().getByRole("checkbox", {
      name: "I understand this export reveals or can rebuild every treatment assignment.",
    }) as HTMLInputElement;
    expect(academicDisclosureBox.checked).toBe(false);
    fireEvent.click(academicDisclosureBox);
    expect(
      (
        runArea().getByRole("button", {
          name: "Download artifact JSON",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);

    // Rerunning resets fullDisclosureAcknowledged to false.
    fireEvent.click(runArea().getByRole("button", { name: "Run again" }));
    await waitFor(() =>
      expect(
        (
          runArea().getByRole("checkbox", {
            name: "I understand this export reveals or can rebuild every treatment assignment.",
          }) as HTMLInputElement
        ).checked
      ).toBe(false)
    );

    // Switching plans also resets fullDisclosureAcknowledged to false.
    fireEvent.click(
      runArea().getByRole("checkbox", {
        name: "I understand this export reveals or can rebuild every treatment assignment.",
      })
    );
    fireEvent.click(
      area().getByRole("button", { name: "Add a plan for this design" })
    );
    fireEvent.change(area().getByRole("combobox", { name: "Working on" }), {
      target: { value: "RandomizationPlan_1" },
    });
    fireEvent.click(stageButton("Review"));
    fireEvent.click(runArea().getByRole("button", { name: "Run" }));
    await runArea().findByRole("table");
    fireEvent.change(runArea().getByRole("combobox", { name: "Persona" }), {
      target: { value: "Biostatistician" },
    });
    expect(
      (
        runArea().getByRole("checkbox", {
          name: "I understand this export reveals or can rebuild every treatment assignment.",
        }) as HTMLInputElement
      ).checked
    ).toBe(false);
  });
});
