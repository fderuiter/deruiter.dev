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
import StudyStudioPage, { metadata } from "@/app/study-studio/page";
import {
  STUDY_WORKSPACE_DRAFT_KEY,
  STUDY_WORKSPACE_DRAFT_QUARANTINE_KEY,
} from "@/components/study-workspace/randomization-draft-storage";
import { getNavGroupForHref } from "@/lib/navigation";
import { PUBLIC_ROUTE_REGISTRY } from "@/lib/public-routes";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/study-studio");
  localStorage.removeItem(STUDY_WORKSPACE_DRAFT_KEY);
  localStorage.removeItem(STUDY_WORKSPACE_DRAFT_QUARANTINE_KEY);
});

async function renderStudio() {
  const view = render(<StudyStudioPage />);
  await screen.findByText("Revision R1");
  return view;
}

async function selectStudy(studyId: string) {
  const select = screen.getByRole("combobox", {
    name: "Active study",
  }) as HTMLSelectElement;
  fireEvent.change(select, { target: { value: studyId } });
  await screen.findAllByDisplayValue(
    studyId === "tavr-savr" ? "DEV-2026-VALVE-RCT" : studyId
  );
}

function selectStudioTab(name: RegExp) {
  fireEvent.click(screen.getByRole("tab", { name }));
}

/** The Clinical Study Studio interactive tabbed workspace (ADR 0074). */
describe("Clinical Study Studio page", () => {
  it("shows an accessible loading skeleton before an inactive tab chunk resolves and supports hover/focus prefetching", async () => {
    const { container } = await renderStudio();
    const narrativeTab = screen.getByRole("tab", { name: /03.*Narrative/i });
    const scheduleTab = screen.getByRole("tab", { name: /02.*Schedule/i });

    // Hovering and focusing an inactive tab prefetches without changing selection.
    fireEvent.mouseEnter(scheduleTab);
    fireEvent.focus(scheduleTab);
    expect(
      screen
        .getByRole("tab", { name: /01.*Design/i })
        .getAttribute("aria-selected")
    ).toBe("true");

    // Switching to an uncached tab immediately renders the accessible loading skeleton.
    fireEvent.click(narrativeTab);
    const loadingStatus = within(screen.getByRole("tabpanel")).getByRole(
      "status"
    );
    expect(loadingStatus.getAttribute("aria-busy")).toBe("true");
    expect(loadingStatus.textContent).toContain("Loading study narrative");
    const skeletonAxe = await axe.run(container, {
      rules: { region: { enabled: false } },
    });
    expect(skeletonAxe.violations).toEqual([]);

    // The page's own copy says "objectives" too, so look for the heading that
    // only the loaded narrative panel has.
    expect(
      await screen.findByRole("heading", { level: 3, name: /^objectives/i })
    ).toBeTruthy();
  });

  it("opens the work area the URL hash names, and records the one chosen (#4016)", async () => {
    window.history.replaceState(null, "", "/study-studio#view=randomization");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await renderStudio();
    expect(
      screen
        .getByRole("tab", { name: /Randomization/ })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      await screen.findByRole("region", { name: "Randomization work area" })
    ).toBeTruthy();
    selectStudioTab(/Schedule/);
    expect(window.location.hash).toBe("#view=schedule");
    expect(
      await screen.findByRole("grid", { name: "Schedule of activities" })
    ).toBeTruthy();
    selectStudioTab(/Design/);
    expect(window.location.hash).toBe("");
  });

  it("falls back to Design for a view it doesn't know", async () => {
    window.history.replaceState(null, "", "/study-studio#view=nope");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await renderStudio();
    expect(
      screen.getByRole("tab", { name: /Design/ }).getAttribute("aria-selected")
    ).toBe("true");
  });

  it("renders the heading, accessible tablist in build order, and keyboard roving focus", async () => {
    await renderStudio();
    expect(
      screen.getByRole("heading", { level: 1, name: "Clinical Study Studio" })
    ).toBeTruthy();
    expect(String(metadata.title)).toContain("Clinical Study Studio");

    const tablist = screen.getByRole("tablist", { name: "Study work areas" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(tabs.map((tab) => tab.getAttribute("id"))).toEqual([
      "study-tab-design",
      "study-tab-schedule",
      "study-tab-narrative",
      "study-tab-analysis",
      "study-tab-randomization",
    ]);
    const expectActiveTabPanelLink = (activeIndex: number, panelId: string) => {
      tabs.forEach((tab, index) => {
        if (index === activeIndex) {
          expect(tab.getAttribute("aria-selected")).toBe("true");
          expect(tab.getAttribute("aria-controls")).toBe(panelId);
          const panel = document.getElementById(panelId);
          expect(panel).not.toBeNull();
          expect(panel?.getAttribute("role")).toBe("tabpanel");
        } else {
          expect(tab.getAttribute("aria-selected")).toBe("false");
          expect(tab.hasAttribute("aria-controls")).toBe(false);
        }
      });
    };

    expectActiveTabPanelLink(0, "study-panel-design");

    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expectActiveTabPanelLink(1, "study-panel-schedule");
    expect(
      screen.getByRole("heading", { level: 2, name: "Schedule" })
    ).toBeTruthy();

    fireEvent.keyDown(tabs[1], { key: "End" });
    expectActiveTabPanelLink(4, "study-panel-randomization");
    expect(
      screen.getByRole("heading", { level: 2, name: "Randomization" })
    ).toBeTruthy();

    fireEvent.keyDown(tabs[4], { key: "Home" });
    expectActiveTabPanelLink(0, "study-panel-design");
    expect(
      screen.getByRole("heading", { level: 2, name: "Design" })
    ).toBeTruthy();

    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expectActiveTabPanelLink(4, "study-panel-randomization");
  });

  it("is registered once and sits in the Clinical menu", () => {
    expect(
      PUBLIC_ROUTE_REGISTRY.filter((r) => r.path === "/study-studio")
    ).toHaveLength(1);
    expect(getNavGroupForHref("/study-studio")?.id).toBe("clinical");
  });

  it("displays DEV-2026-VALVE-RCT counts across Schedule, Narrative, and Analysis intent", async () => {
    await renderStudio();
    expect(
      (
        screen.getByRole("combobox", {
          name: "Active study",
        }) as HTMLSelectElement
      ).value
    ).toBe("DEMO-301");
    await selectStudy("tavr-savr");

    selectStudioTab(/02.*Schedule/i);
    expect(await screen.findByText("7 encounters")).toBeTruthy();
    expect(screen.getByText("10 activities")).toBeTruthy();
    expect(screen.getByText("37 scheduled links")).toBeTruthy();

    const soaGrid = screen.getByRole("grid", {
      name: "Schedule of activities",
    });
    const headerRows = within(soaGrid)
      .getAllByRole("row")
      .filter((row) => row.closest("thead") !== null);
    const visitHeaderRow = headerRows.at(-1);
    expect(visitHeaderRow).toBeTruthy();
    const visitHeaders = within(visitHeaderRow!)
      .getAllByRole("columnheader")
      .slice(1);
    expect(visitHeaders).toHaveLength(7);
    expect(visitHeaders[0].textContent).toContain("Screening");
    expect(visitHeaders[6].textContent).toContain(
      "Unscheduled Event / Repeat Visit"
    );

    selectStudioTab(/03.*Narrative/i);
    expect(await screen.findByText("4 objectives")).toBeTruthy();
    expect(screen.getByText("7 endpoints")).toBeTruthy();
    expect(screen.getByText("7 criteria")).toBeTruthy();

    selectStudioTab(/04.*Analysis intent/i);
    expect(await screen.findByText("1 estimand")).toBeTruthy();
    expect(screen.getByText("3 analysis populations")).toBeTruthy();
    expect(screen.getByText("7 catalog endpoints")).toBeTruthy();
  });

  it("preserves revision history, undo, and redo when editing across Schedule, Narrative, Analysis intent, and Randomization", async () => {
    await renderStudio();
    await selectStudy("tavr-savr");

    // 1. Toggle a scheduled cell on Schedule -> R2
    selectStudioTab(/02.*Schedule/i);
    fireEvent.click(
      await screen.findByRole("button", {
        name: /Subject Demographics & IDE Consent at Index Procedure \(Day 0\): not scheduled/,
      })
    );
    expect(screen.getByText("38 scheduled links")).toBeTruthy();
    expect(screen.getByText("Revision R2")).toBeTruthy();

    // 2. Add an eligibility criterion on Narrative -> R3
    selectStudioTab(/03.*Narrative/i);
    const critGroup = await screen.findByRole("group", {
      name: "Add an eligibility criterion",
    });
    fireEvent.change(
      within(critGroup).getByRole("textbox", { name: "New criterion name" }),
      { target: { value: "Left Ventricular Function" } }
    );
    fireEvent.change(
      within(critGroup).getByRole("textbox", { name: "Criterion identifier" }),
      { target: { value: "INC-05" } }
    );
    fireEvent.change(
      within(critGroup).getByRole("textbox", { name: "New criterion text" }),
      { target: { value: "LVEF >= 20% by transthoracic echocardiography." } }
    );
    fireEvent.click(
      within(critGroup).getByRole("button", { name: "Add criterion" })
    );
    expect(screen.getByText("8 criteria")).toBeTruthy();
    expect(screen.getByText("Revision R3")).toBeTruthy();

    // 3. Add an analysis population on Analysis intent -> R4
    selectStudioTab(/04.*Analysis intent/i);
    const popGroup = await screen.findByRole("group", {
      name: "Add an analysis population",
    });
    fireEvent.change(
      within(popGroup).getByRole("textbox", { name: "New population name" }),
      { target: { value: "Valve Implanted Set" } }
    );
    fireEvent.change(
      within(popGroup).getByRole("textbox", { name: "Population definition" }),
      { target: { value: "All participants receiving an implanted valve." } }
    );
    fireEvent.click(
      within(popGroup).getByRole("button", { name: "Add analysis population" })
    );
    expect(screen.getByText("4 analysis populations")).toBeTruthy();
    expect(screen.getByText("Revision R4")).toBeTruthy();

    // 4. Visit Randomization and return to Schedule without losing undo history
    selectStudioTab(/05.*Randomization/i);
    await screen.findByRole("region", { name: "Randomization work area" });
    expect(screen.getByText("Revision R4")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")
    ).toBe(false);

    selectStudioTab(/02.*Schedule/i);
    expect(await screen.findByText("38 scheduled links")).toBeTruthy();

    // Undo 3 edits back to initial schedule state -> R5, R6, R7
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Revision R7")).toBeTruthy();
    expect(screen.getByText("37 scheduled links")).toBeTruthy();

    // Redo schedule toggle -> R8
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByText("Revision R8")).toBeTruthy();
    expect(screen.getByText("38 scheduled links")).toBeTruthy();
  });

  it("alerts immediately with both visit names and overlapping day count when visit windows collide", async () => {
    await renderStudio();
    await selectStudy("tavr-savr");
    selectStudioTab(/02.*Schedule/i);

    fireEvent.click(
      await screen.findByRole("button", { name: /30-Day Follow-up.*Day 30/i })
    );
    const inspector = screen.getByRole("region", {
      name: "Edit visit 30-Day Follow-up",
    });
    fireEvent.change(
      within(inspector).getByRole("spinbutton", {
        name: "Window before (days)",
      }),
      { target: { value: "28" } }
    );
    fireEvent.click(
      within(inspector).getByRole("button", { name: "Save timing" })
    );

    const conflictSection = screen.getByRole("region", {
      name: /Visit window overlaps/,
    });
    expect(conflictSection.textContent).toContain(
      "Pre-Discharge Assessment (Day 1 - 3)"
    );
    expect(conflictSection.textContent).toContain("30-Day Follow-up");
    expect(conflictSection.textContent).toContain("3 day(s)");
  });

  it("surfaces explicit findings on Blank study instead of inventing defaults", async () => {
    await renderStudio();
    fireEvent.click(screen.getByRole("button", { name: /Study actions/ }));
    fireEvent.click(screen.getByRole("button", { name: "New blank study" }));
    await screen.findByText(/no arms or epochs yet/);

    selectStudioTab(/02.*Schedule/i);
    expect(
      await screen.findByText(
        "The selected study design has no schedule timeline."
      )
    ).toBeTruthy();
  });

  it("renders a single unified command bar without duplicate file controls and folds intro copy into About this step", async () => {
    await renderStudio();

    const bar = screen.getByTestId("study-repository-bar");
    expect(
      within(bar).getAllByRole("combobox", { name: "Active study" })
    ).toHaveLength(1);
    expect(screen.queryByRole("combobox", { name: "Study" })).toBeNull();
    expect(screen.queryByTestId("study-repository-links")).toBeNull();
    expect(
      within(bar).getAllByTestId("study-repository-revision")
    ).toHaveLength(1);
    expect(within(bar).getAllByRole("button", { name: "Undo" })).toHaveLength(
      1
    );
    expect(within(bar).getAllByRole("button", { name: "Redo" })).toHaveLength(
      1
    );
    expect(
      within(bar).getAllByRole("button", { name: /^Repository \(/ })
    ).toHaveLength(1);

    // Secondary file actions are grouped in the compact Study actions menu.
    expect(
      screen.queryByRole("button", { name: "Import (.usdm / .study.json)" })
    ).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: /Study actions/ }));
    expect(
      within(bar).getAllByRole("button", {
        name: "Import (.usdm / .study.json)",
      })
    ).toHaveLength(1);
    expect(
      within(bar).getAllByRole("button", { name: "Export USDM (.usdm.json)" })
    ).toHaveLength(1);
    expect(
      within(bar).getAllByRole("button", {
        name: "Export workspace (.study.json)",
      })
    ).toHaveLength(1);
    expect(
      within(bar).getAllByRole("button", { name: "New blank study" })
    ).toHaveLength(1);

    // Overview copy and ADR 0074 link are folded inside the ClinicalJourneyNav disclosure.
    const aboutToggle = screen.getByRole("button", { name: /About this step/ });
    expect(aboutToggle.getAttribute("aria-expanded")).toBe("false");
    const controlledIds = (aboutToggle.getAttribute("aria-controls") ?? "")
      .trim()
      .split(/\s+/);
    expect(controlledIds).toHaveLength(2);
    const [stepsList, detailsPanel] = controlledIds.map((id) =>
      document.getElementById(id)
    );
    expect(stepsList?.tagName).toBe("OL");
    expect(stepsList?.className).toContain("hidden sm:flex");
    expect(detailsPanel?.className.split(" ")).toContain("hidden");
    expect(
      within(detailsPanel!).getByRole("link", {
        name: "Architecture design note",
      })
    ).toBeTruthy();

    fireEvent.click(aboutToggle);
    expect(aboutToggle.getAttribute("aria-expanded")).toBe("true");
    expect(detailsPanel?.className.split(" ")).not.toContain("hidden");
  });

  it("jumps from Randomization Study metadata stage to Design Inspector when clicking Edit study metadata", async () => {
    await renderStudio();
    selectStudioTab(/05.*Randomization/i);
    const randArea = within(
      await screen.findByRole("region", { name: "Randomization work area" })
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
    fireEvent.click(
      randArea.getByRole("button", { name: "Edit study metadata" })
    );

    const designTab = screen.getByRole("tab", { name: /01.*Design/i });
    expect(designTab.getAttribute("aria-selected")).toBe("true");
    const inspector = screen.getByRole("region", { name: "Study metadata" });
    expect(
      within(inspector).getByRole("textbox", { name: "Protocol ID" })
    ).toBeTruthy();
  });

  it("has no axe violations across all five tabs", async () => {
    const { container } = await renderStudio();
    const tabChecks: readonly {
      readonly pattern: RegExp;
      readonly awaitReady: () => Promise<unknown>;
    }[] = [
      {
        pattern: /01.*Design/i,
        awaitReady: () =>
          screen.findByRole("region", { name: "Study metadata" }),
      },
      {
        pattern: /02.*Schedule/i,
        awaitReady: () =>
          screen.findByRole("grid", { name: "Schedule of activities" }),
      },
      {
        pattern: /03.*Narrative/i,
        awaitReady: () =>
          screen.findByRole("group", { name: "Add an eligibility criterion" }),
      },
      {
        pattern: /04.*Analysis intent/i,
        awaitReady: () =>
          screen.findByRole("group", { name: "Add an analysis population" }),
      },
      {
        pattern: /05.*Randomization/i,
        awaitReady: () =>
          screen.findByRole("region", { name: "Randomization work area" }),
      },
    ];
    for (const { pattern, awaitReady } of tabChecks) {
      selectStudioTab(pattern);
      await awaitReady();
      const results = await axe.run(container, {
        rules: { region: { enabled: false } },
      });
      expect(results.violations).toEqual([]);
    }
  }, 20_000);
});
