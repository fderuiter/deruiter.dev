/**
 * @vitest-environment jsdom
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { StudyDesignGrid } from "@/components/study-workspace/StudyDesignGrid";

afterEach(cleanup);

/** The Randomization work area under the design grid (#4006). */

async function opened() {
  const view = render(<StudyDesignGrid />);
  await screen.findByRole("table");
  return view;
}

const area = () =>
  screen.getByRole("region", { name: "Randomization work area" });
const inArea = () => within(area());
const stageButton = (title: string) =>
  within(inArea().getByRole("navigation", { name: "Randomization stages" }))
    .getAllByRole("button")
    .find((button) => button.textContent?.endsWith(title))!;

function commit(label: string, value: string) {
  const input = inArea().getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe("randomization work area", () => {
  it("offers seven stages and starts on the use notice in exploration", async () => {
    await opened();
    const stages = within(
      inArea().getByRole("navigation", { name: "Randomization stages" })
    ).getAllByRole("button");
    expect(stages.map((b) => b.textContent)).toEqual([
      "1. Use notice",
      "2. Study metadata",
      "3. Arms and method",
      "4. Sites and factors",
      "5. Mechanics",
      "6. Caps",
      "7. Review",
    ]);
    expect(stages[0].getAttribute("aria-current")).toBe("step");
    expect(
      (
        inArea().getByRole("combobox", {
          name: "Working on",
        }) as HTMLSelectElement
      ).value
    ).toBe("exploration");
  });

  it("shows the Simple preset's arms and keeps edits across stages", async () => {
    await opened();
    fireEvent.click(stageButton("Arms and method"));
    expect(inArea().getByText("Reduced ratio 1:1")).toBeTruthy();
    commit("Treatment ratio", "2");
    expect(inArea().getByText("Reduced ratio 2:1")).toBeTruthy();
    fireEvent.click(inArea().getByRole("button", { name: "Next" }));
    fireEvent.click(inArea().getByRole("button", { name: "Back" }));
    expect(
      (inArea().getByLabelText("Treatment ratio") as HTMLInputElement).value
    ).toBe("2");
  });

  it("asks before a preset replaces edits, and replaces on confirmation", async () => {
    await opened();
    fireEvent.click(stageButton("Arms and method"));
    commit("Treatment ratio", "3");
    fireEvent.click(inArea().getByRole("button", { name: /^Complex preset/ }));
    const dialog = await screen.findByRole("dialog", {
      name: "Replace your edits?",
    });
    expect(within(dialog).getByText(/arms/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Replace" }));
    expect(inArea().getByText("Reduced ratio 1:1:1")).toBeTruthy();
    fireEvent.click(stageButton("Sites and factors"));
    expect(inArea().getByText("8 stratum intersections")).toBeTruthy();
  });

  it("shows the validator's exact findings in review until a seed is set", async () => {
    await opened();
    fireEvent.click(stageButton("Review"));
    expect(inArea().getByText(/^Not ready/)).toBeTruthy();
    expect(inArea().getByText("(seed)")).toBeTruthy();
    fireEvent.click(stageButton("Mechanics"));
    fireEvent.click(inArea().getByRole("button", { name: "Generate a seed" }));
    expect(
      inArea().getByText(/generated seed is kept with the plan/)
    ).toBeTruthy();
    fireEvent.click(stageButton("Review"));
    expect(inArea().getByText(/^Ready to run/)).toBeTruthy();
  });

  it("previews the subject ID mask without drawing IDs", async () => {
    await opened();
    fireEvent.click(stageButton("Mechanics"));
    expect(inArea().getByText("A-001")).toBeTruthy();
    commit("Subject ID mask", "{NOPE}");
    expect(
      inArea().getByLabelText("Subject ID mask").getAttribute("aria-invalid")
    ).toBe("true");
  });

  it("promotes an exploration only after the acknowledgment, as a study plan", async () => {
    await opened();
    fireEvent.click(stageButton("Review"));
    const promote = inArea().getByRole("button", {
      name: "Promote to a plan for this study",
    }) as HTMLButtonElement;
    expect(promote.disabled).toBe(true);
    fireEvent.click(stageButton("Use notice"));
    fireEvent.click(inArea().getByRole("checkbox"));
    fireEvent.click(stageButton("Review"));
    fireEvent.click(
      inArea().getByRole("button", { name: "Promote to a plan for this study" })
    );
    const select = inArea().getByRole("combobox", {
      name: "Working on",
    }) as HTMLSelectElement;
    expect(select.value).toBe("RandomizationPlan_1");
    // The seed is not carried over, so the plan is a draft until one is set.
    expect(inArea().getByText(/^Not ready/)).toBeTruthy();
    expect(inArea().queryByText(/Plan digest/)).toBeNull();
  });

  it("gates a stored plan behind the acknowledgment and reads metadata from the study", async () => {
    await opened();
    fireEvent.click(
      inArea().getByRole("button", { name: "Add a plan for this design" })
    );
    expect((stageButton("Study metadata") as HTMLButtonElement).disabled).toBe(
      true
    );
    fireEvent.click(inArea().getByRole("checkbox"));
    fireEvent.click(stageButton("Study metadata"));
    expect(inArea().queryByLabelText("Protocol ID")).toBeNull();
    fireEvent.click(stageButton("Arms and method"));
    expect(
      inArea().getByText(/Arms come from the selected design/)
    ).toBeTruthy();
  });

  it("adds and removes arms but always keeps two, with unique new IDs (RND-DESIG-002)", async () => {
    await opened();
    fireEvent.click(stageButton("Arms and method"));
    const removeButtons = () =>
      inArea()
        .getAllByRole("button", { name: /^Remove / })
        .filter(
          (b) => !/site|factor|level/i.test(b.getAttribute("aria-label") ?? "")
        );
    expect(
      removeButtons().every((b) => (b as HTMLButtonElement).disabled)
    ).toBe(true);
    fireEvent.click(inArea().getByRole("button", { name: "Add an arm" }));
    fireEvent.click(inArea().getByRole("button", { name: "Add an arm" }));
    expect(inArea().getByText("Reduced ratio 1:1:1:1")).toBeTruthy();
    expect(inArea().getByLabelText("Arm 3 ratio")).toBeTruthy();
    expect(inArea().getByLabelText("Arm 4 ratio")).toBeTruthy();
    fireEvent.click(inArea().getByRole("button", { name: "Remove Arm 3" }));
    expect(inArea().getByText("Reduced ratio 1:1:1")).toBeTruthy();
    expect(inArea().queryByLabelText("Arm 3 ratio")).toBeNull();
    // A new arm never reuses a remaining arm's identity.
    fireEvent.click(inArea().getByRole("button", { name: "Add an arm" }));
    expect(inArea().getAllByLabelText(/ ratio$/)).toHaveLength(4);
    expect(inArea().getByLabelText("Arm 5 ratio")).toBeTruthy();
    fireEvent.click(inArea().getByRole("button", { name: "Remove Arm 4" }));
    fireEvent.click(inArea().getByRole("button", { name: "Remove Arm 5" }));
    expect(inArea().getAllByLabelText(/ ratio$/)).toHaveLength(2);
    expect(
      removeButtons().every((b) => (b as HTMLButtonElement).disabled)
    ).toBe(true);
  });

  it("keeps site weights with their sites as sites are added, moved and removed (RND-DESIG-005)", async () => {
    await opened();
    fireEvent.click(stageButton("Sites and factors"));
    fireEvent.click(inArea().getByRole("button", { name: "Add a site" }));
    expect(
      (inArea().getByLabelText("Site 3 code") as HTMLInputElement).value
    ).toBe("S3");
    commit("Site 1 label", "First");
    const weights = () =>
      inArea()
        .getAllByLabelText("Weight")
        .map((input) => (input as HTMLInputElement).value);
    fireEvent.change(inArea().getAllByLabelText("Weight")[0], {
      target: { value: "3" },
    });
    fireEvent.blur(inArea().getAllByLabelText("Weight")[0]);
    expect(weights()).toEqual(["3", "1", "1"]);
    fireEvent.click(
      inArea().getAllByRole("button", { name: /^Move site .+ down$/ })[0]
    );
    expect(
      (inArea().getByLabelText("Site 2 label") as HTMLInputElement).value
    ).toBe("First");
    expect(weights()).toEqual(["1", "3", "1"]);
    fireEvent.click(inArea().getByRole("button", { name: "Remove site S3" }));
    expect(weights()).toEqual(["1", "3"]);
    expect(inArea().queryByLabelText("Site 3 code")).toBeNull();
  });

  it("recounts stratum intersections after each factor and level change (RND-DESIG-009)", async () => {
    await opened();
    fireEvent.click(stageButton("Sites and factors"));
    const count = () =>
      Number(
        inArea()
          .getByText(/stratum intersections?$/)
          .textContent?.split(" ")[0]
      );
    const before = count();
    fireEvent.click(inArea().getByRole("button", { name: "Add a factor" }));
    const withFactor = count();
    fireEvent.click(inArea().getByRole("button", { name: /^Add a level to / }));
    const withLevel = count();
    expect(withLevel).toBeGreaterThan(withFactor);
    expect(withFactor).toBeGreaterThanOrEqual(before);
    fireEvent.click(inArea().getByRole("button", { name: /^Remove factor / }));
    expect(count()).toBe(before);
  });

  it("offers the two methods and shows only the chosen method's controls (RND-DESIG-001)", async () => {
    await opened();
    fireEvent.click(stageButton("Arms and method"));
    expect(
      (
        inArea().getByRole("radio", {
          name: "Permuted blocks",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    fireEvent.click(stageButton("Mechanics"));
    expect(
      inArea().getByLabelText("Block sizes, separated by commas")
    ).toBeTruthy();
    expect(inArea().queryByLabelText("Virtual cohort size")).toBeNull();
    fireEvent.click(stageButton("Arms and method"));
    fireEvent.click(inArea().getByRole("radio", { name: "Minimization" }));
    fireEvent.click(stageButton("Mechanics"));
    expect(inArea().getByLabelText("Virtual cohort size")).toBeTruthy();
    expect(
      inArea().queryByLabelText("Block sizes, separated by commas")
    ).toBeNull();
    fireEvent.click(stageButton("Review"));
    expect(inArea().getByText("MINIMIZATION")).toBeTruthy();
  });

  it("reduces ratios by their divisor and rejects a zero ratio with its field (RND-DESIG-003, RND-DESIG-004)", async () => {
    await opened();
    fireEvent.click(stageButton("Arms and method"));
    commit("Treatment ratio", "2");
    commit("Control ratio", "4");
    expect(inArea().getByText("Reduced ratio 1:2")).toBeTruthy();
    commit("Treatment ratio", "0");
    expect(inArea().getByText(/^Ratios need fixing/)).toBeTruthy();
    fireEvent.click(stageButton("Review"));
    expect(inArea().getByText("(arms[0].allocationRatio)")).toBeTruthy();
  });

  it("refuses a repeated or blank site code and a negative weight before a run (RND-DESIG-006, RND-DESIG-007)", async () => {
    await opened();
    fireEvent.click(stageButton("Sites and factors"));
    commit("Site 2 code", "A");
    fireEvent.click(inArea().getByRole("button", { name: "Add a site" }));
    commit("Site 3 code", " ");
    fireEvent.change(inArea().getAllByLabelText("Weight")[0], {
      target: { value: "-1" },
    });
    fireEvent.blur(inArea().getAllByLabelText("Weight")[0]);
    fireEvent.click(stageButton("Review"));
    expect(inArea().getByText(/^Not ready/)).toBeTruthy();
    expect(inArea().getByText("(sites[1].code)")).toBeTruthy();
    expect(inArea().getByText("(sites[2].code)")).toBeTruthy();
    expect(inArea().getByText("(sites[0].recruitmentWeight)")).toBeTruthy();
  });

  it("reorders factors with the move buttons and keeps their levels (RND-DESIG-010)", async () => {
    await opened();
    fireEvent.click(stageButton("Sites and factors"));
    fireEvent.click(inArea().getByRole("button", { name: "Add a factor" }));
    fireEvent.click(inArea().getByRole("button", { name: "Add a factor" }));
    commit("Factor 1 name", "Age");
    commit("Factor 2 name", "Region");
    commit("Region level 1 label", "North");
    const names = () =>
      [1, 2].map(
        (n) =>
          (inArea().getByLabelText(`Factor ${n} name`) as HTMLInputElement)
            .value
      );
    expect(
      (
        inArea().getByRole("button", {
          name: "Move factor Age up",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.click(
      inArea().getByRole("button", { name: "Move factor Region up" })
    );
    expect(names()).toEqual(["Region", "Age"]);
    expect(
      (inArea().getByLabelText("Region level 1 label") as HTMLInputElement)
        .value
    ).toBe("North");
    fireEvent.click(
      inArea().getByRole("button", { name: "Move factor Region down" })
    );
    expect(names()).toEqual(["Age", "Region"]);
  });

  it("refuses repeated factor codes and repeated or blank level codes (RND-DESIG-011)", async () => {
    await opened();
    fireEvent.click(stageButton("Sites and factors"));
    fireEvent.click(inArea().getByRole("button", { name: "Add a factor" }));
    fireEvent.click(inArea().getByRole("button", { name: "Add a factor" }));
    commit("Factor 2 code", "F1");
    commit("Factor 1 level 2 code", "L1");
    commit("Factor 2 level 1 code", " ");
    fireEvent.click(stageButton("Review"));
    expect(inArea().getByText("(factors[1].code)")).toBeTruthy();
    expect(inArea().getByText("(factors[0].levels[1].code)")).toBeTruthy();
    expect(inArea().getByText("(factors[1].levels[0].code)")).toBeTruthy();
  });

  it("has no axe violations on each stage", async () => {
    const { container } = await opened();
    for (const title of [
      "Use notice",
      "Study metadata",
      "Arms and method",
      "Sites and factors",
      "Mechanics",
      "Caps",
      "Review",
    ]) {
      fireEvent.click(stageButton(title));
      const results = await axe.run(container, {
        rules: { "color-contrast": { enabled: false } },
      });
      expect(results.violations.map((v) => `${title}: ${v.id}`)).toEqual([]);
    }
  });

  it("renames and removes plans with reversible revisions and valid fallback selection, and links MetadataStage to Inspector", async () => {
    await opened();
    fireEvent.click(
      inArea().getByRole("button", { name: "Add a plan for this design" })
    );
    fireEvent.click(
      inArea().getByRole("button", { name: "Add a plan for this design" })
    );

    const select = inArea().getByRole("combobox", {
      name: "Working on",
    }) as HTMLSelectElement;
    expect(select.value).toBe("RandomizationPlan_2");

    // Rename RandomizationPlan_2 -> creates reversible revision.
    fireEvent.click(inArea().getByRole("button", { name: "Rename plan" }));
    fireEvent.change(inArea().getByRole("textbox", { name: "Plan name" }), {
      target: { value: "Pivotal valve plan" },
    });
    fireEvent.click(inArea().getByRole("button", { name: "Save plan name" }));
    expect(
      within(select).getByRole("option", { name: "Pivotal valve plan" })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(
      within(select).getByRole("option", { name: "Randomization plan 2" })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(
      within(select).getByRole("option", { name: "Pivotal valve plan" })
    ).toBeTruthy();

    // Removing active plan falls back to the remaining stored plan.
    fireEvent.click(inArea().getByRole("button", { name: "Remove plan" }));
    expect(select.value).toBe("RandomizationPlan_1");
    expect(
      within(select).queryByRole("option", { name: "Pivotal valve plan" })
    ).toBeNull();

    // Acknowledge plan 1 and jump from MetadataStage to the Design Inspector.
    fireEvent.click(inArea().getByRole("checkbox"));
    fireEvent.click(stageButton("Study metadata"));
    fireEvent.click(
      inArea().getByRole("button", { name: "Edit study metadata" })
    );
    const metadataInspector = screen.getByRole("region", {
      name: "Study metadata",
    });
    expect(
      within(metadataInspector).getByRole("textbox", { name: "Protocol ID" })
    ).toBeTruthy();

    // Removing the last remaining plan falls back to Exploration, and Undo restores it.
    fireEvent.click(inArea().getByRole("button", { name: "Remove plan" }));
    expect(select.value).toBe("exploration");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(
      within(select).getByRole("option", { name: "Randomization plan 1" })
    ).toBeTruthy();
  });
});
