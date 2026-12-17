import { expect, test, type Locator, type Page } from "@playwright/test";
import { auditAndAssert } from "./helpers/axe-audit";

// #4016: the Clinical Study Studio randomization journey in a real browser.
// A visitor enters the Randomization view from clinical entry links, promotes
// a plan for the study, runs it, inspects and exports CSV/JSON, locally
// re-verifies the artifact JSON, runs and cancels Monte Carlo QA, hands off
// the plan to /study-data, sees stale evidence after a revision change, checks
// 200% zoom layout and WCAG 2.2 AA compliance, and recovers after a reload.
// Role and visible-text locators only; the plan is synthetic.

const STUDIO_RANDOMIZATION = "/study-studio#view=randomization";

function workArea(page: Page): Locator {
  return page.getByRole("region", { name: "Randomization work area" });
}

function stage(area: Locator, title: string): Locator {
  return area
    .getByRole("navigation", { name: "Randomization stages" })
    .getByRole("button", { name: new RegExp(`${title}$`) });
}

/** Opens the view, acknowledges the notice and promotes a ready plan. */
async function promotedPlan(page: Page): Promise<Locator> {
  await page.goto(STUDIO_RANDOMIZATION);
  const area = workArea(page);
  await expect(area).toBeVisible({ timeout: 60_000 });
  await area.getByRole("checkbox").first().check();
  await stage(area, "Review").click();
  await expect(async () => {
    await area
      .getByRole("button", { name: "Promote to a plan for this study" })
      .click();
    await expect(
      area.getByRole("combobox", { name: "Working on" })
    ).toHaveValue("RandomizationPlan_1");
  }).toPass({ timeout: 15_000 });
  // Promotion leaves the seed behind, so the plan needs one of its own.
  await stage(area, "Mechanics").click();
  await area.getByRole("button", { name: "Generate a seed" }).click();
  await stage(area, "Review").click();
  await expect(area.getByText(/^Ready to run/)).toBeVisible();
  return area;
}

async function run(area: Locator): Promise<void> {
  await expect(async () => {
    await area.getByRole("button", { name: /^Run( again)?$/ }).click();
    await expect(area.getByText(/allocations generated/)).toBeVisible({
      timeout: 10_000,
    });
  }).toPass({ timeout: 30_000 });
}

for (const width of [375, 1440]) {
  test.describe(`randomization journey at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("opens the Randomization view from a link and moves between areas by keyboard", async ({
      page,
    }) => {
      await page.goto(STUDIO_RANDOMIZATION);
      const tab = page.getByRole("tab", { name: /Randomization/ });
      await expect(tab).toHaveAttribute("aria-selected", "true", {
        timeout: 60_000,
      });
      await expect(workArea(page)).toBeVisible();
      await tab.focus();
      await page.keyboard.press("ArrowLeft");
      await expect(
        page.getByRole("tab", { name: /Analysis intent/ })
      ).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveURL(/#view=analysis$/);
      await page.goBack();
      await expect(tab).toHaveAttribute("aria-selected", "true");
    });

    test("promotes, runs, inspects and exports a plan without sending it anywhere", async ({
      page,
    }) => {
      test.slow();
      const sent: string[] = [];
      page.on("request", (request) => {
        sent.push(`${request.url()} ${request.postData() ?? ""}`);
      });
      const area = await promotedPlan(page);
      const seed = await (async () => {
        await stage(area, "Mechanics").click();
        const value = await area.getByLabel(/^Seed/).inputValue();
        await stage(area, "Review").click();
        return value;
      })();
      expect(seed.length).toBeGreaterThan(0);

      await run(area);
      await expect(
        area.getByText(/^16 of 16 allocations generated/)
      ).toBeVisible();
      // A header row and one row per allocation.
      await expect(
        area.getByRole("table").first().getByRole("row")
      ).toHaveCount(17);

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        area.getByRole("button", { name: "Download CSV" }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/-masked-schedule\.csv$/);

      // Nothing about the plan left the browser.
      expect(sent.filter((line) => line.includes(seed))).toEqual([]);
    });

    test("marks results stale when the plan changes, and keeps the plan across a reload", async ({
      page,
    }) => {
      test.slow();
      const area = await promotedPlan(page);
      await run(area);

      await stage(area, "Mechanics").click();
      await area.getByRole("button", { name: "Generate a seed" }).click();
      await stage(area, "Review").click();
      await expect(area.getByRole("alert")).toContainText(
        /These results are stale/
      );

      await page.reload();
      const reloaded = workArea(page);
      await expect(reloaded).toBeVisible({ timeout: 60_000 });
      await expect(
        page.getByRole("tab", { name: /Randomization/ })
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        reloaded
          .getByRole("combobox", { name: "Working on" })
          .getByRole("option", { name: "Randomization plan 1" })
      ).toBeAttached();
      // A run is never stored; the visitor runs the recovered plan again.
      await expect(reloaded.getByText(/allocations generated/)).toHaveCount(0);
    });

    test("runs and cancels Monte Carlo QA, exports artifact JSON and re-verifies it locally", async ({
      page,
    }) => {
      test.slow();
      const area = await promotedPlan(page);
      await run(area);

      // Unmask via Biostatistician persona and acknowledge full disclosure so
      // artifact JSON export is allowed, then locally re-verify the download.
      const disclosure = area.getByTestId("randomization-disclosure-controls");
      await disclosure.getByLabel("Persona").selectOption("Biostatistician");
      await area
        .getByLabel(
          "I understand this export reveals or can rebuild every treatment assignment."
        )
        .check();

      const [jsonDownload] = await Promise.all([
        page.waitForEvent("download"),
        area.getByRole("button", { name: "Download artifact JSON" }).click(),
      ]);
      expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/);
      const artifactPath = await jsonDownload.path();
      expect(artifactPath).toBeTruthy();

      const verifySection = page.locator(
        'section[aria-labelledby="randomization-verify"]'
      );
      await verifySection
        .getByLabel(/^Artifact file/)
        .setInputFiles(artifactPath!);
      await expect(verifySection.getByRole("status")).toContainText(
        /Verified\. The digest matches/,
        { timeout: 30_000 }
      );
      await expect(
        verifySection.getByText("Integrity (content digest): Pass")
      ).toBeVisible();
      await expect(
        verifySection.getByText("Regeneration (every row and field): Pass")
      ).toBeVisible();

      // Run a short Monte Carlo QA job and verify its descriptive report.
      const qaPanel = area.getByTestId("randomization-simulation-panel");
      const repsInput = qaPanel.getByLabel(/^Repetitions/);
      await repsInput.fill("5");
      await qaPanel.getByRole("button", { name: "Run QA" }).click();
      await expect(qaPanel.getByRole("status")).toContainText(
        "QA run complete.",
        { timeout: 30_000 }
      );
      const qaReport = qaPanel.getByTestId("randomization-simulation-report");
      await expect(qaReport).toContainText("Attempted 5 · succeeded 5");

      // Scale up to a larger minimization workload in exploration mode so a
      // mid-run Cancel is observable without racing IndexedDB revision saves.
      await area
        .getByRole("combobox", { name: "Working on" })
        .selectOption("exploration");
      await stage(area, "Arms and method").click();
      await area.getByRole("radio", { name: /Minimization/ }).check();
      await stage(area, "Mechanics").click();
      await area.getByRole("button", { name: "Generate a seed" }).click();
      const targetInput = area.getByLabel("Enrollment target");
      await targetInput.fill("2000");
      await targetInput.blur();
      const cohortInput = area.getByLabel("Virtual cohort size");
      await cohortInput.fill("2000");
      await cohortInput.blur();
      await stage(area, "Caps").click();
      const unstratifiedCap = area.getByLabel("Cap for Unstratified");
      await unstratifiedCap.fill("2000");
      await unstratifiedCap.blur();
      await stage(area, "Review").click();
      await expect(area.getByText(/^Ready to run/)).toBeVisible();

      const cancelQaPanel = area.getByTestId("randomization-simulation-panel");
      await cancelQaPanel.getByLabel(/^Repetitions/).fill("200");
      await cancelQaPanel.getByRole("button", { name: "Run QA" }).click();
      const cancelBtn = cancelQaPanel.getByRole("button", { name: "Cancel" });
      await expect(cancelBtn).toBeEnabled({ timeout: 10_000 });
      await cancelBtn.click();
      await expect(cancelQaPanel.getByRole("status")).toContainText(
        "QA run canceled. No result was kept.",
        { timeout: 15_000 }
      );
    });

    test("keeps 200% zoom layout free of horizontal overflow and passes WCAG 2.2 AA", async ({
      page,
    }, testInfo) => {
      test.slow();
      await page.goto(STUDIO_RANDOMIZATION);
      const area = workArea(page);
      await expect(area).toBeVisible({ timeout: 60_000 });

      await auditAndAssert(page, testInfo, `randomization-initial-${width}px`);

      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(
        overflow,
        `Horizontal overflow of ${overflow}px at ${width}px with 200% text scaling`
      ).toBeLessThanOrEqual(1);
    });
  });
}

test.describe("integrated clinical entry links and /study-data handoff", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("navigates from /clinical and /study-data directly to /study-studio#view=randomization", async ({
    page,
  }) => {
    await page.goto("/clinical");
    const clinicalLink = page
      .locator('a[href="/study-studio#view=randomization"]')
      .first();
    await expect(clinicalLink).toBeVisible({ timeout: 30_000 });
    await clinicalLink.click();
    await expect(page).toHaveURL(/\/study-studio#view=randomization$/);
    await expect(
      page.getByRole("tab", { name: /Randomization/ })
    ).toHaveAttribute("aria-selected", "true", { timeout: 60_000 });
    await expect(workArea(page)).toBeVisible();

    await page.goto("/study-data");
    const studyDataLink = page
      .locator('a[href="/study-studio#view=randomization"]')
      .first();
    await expect(studyDataLink).toBeVisible({ timeout: 30_000 });
    await studyDataLink.click();
    await expect(page).toHaveURL(/\/study-studio#view=randomization$/);
    await expect(
      page.getByRole("tab", { name: /Randomization/ })
    ).toHaveAttribute("aria-selected", "true", { timeout: 60_000 });
    await expect(workArea(page)).toBeVisible();
  });

  test("hands off a promoted plan to /study-data and surfaces staleness after a revision change", async ({
    page,
  }, testInfo) => {
    test.slow();
    await page.goto(STUDIO_RANDOMIZATION);
    const activeStudy = page.getByRole("combobox", { name: "Active study" });
    await expect(activeStudy).toBeVisible({ timeout: 60_000 });
    await activeStudy.selectOption("DEMO-301");
    await expect(activeStudy).toHaveValue("DEMO-301");

    const area = workArea(page);
    await expect(area).toBeVisible({ timeout: 60_000 });
    await area.getByRole("checkbox").first().check();
    await stage(area, "Review").click();
    await expect(async () => {
      await area
        .getByRole("button", { name: "Promote to a plan for this study" })
        .click();
      await expect(
        area.getByRole("combobox", { name: "Working on" })
      ).toHaveValue("RandomizationPlan_1");
    }).toPass({ timeout: 15_000 });
    await stage(area, "Mechanics").click();
    const blockSizes = area.getByLabel(/^Block sizes/);
    await blockSizes.fill("3, 6");
    await blockSizes.blur();
    await area.getByRole("button", { name: "Generate a seed" }).click();
    await stage(area, "Review").click();
    await expect(area.getByText(/^Ready to run/)).toBeVisible();

    await run(area);
    await auditAndAssert(page, testInfo, "randomization-post-run-1440px");

    // Navigate to /study-data and allocate the pipeline with the promoted plan.
    await page.goto("/study-data");
    const allocationSelect = page.getByLabel("Allocation");
    await expect(allocationSelect).toBeVisible({ timeout: 60_000 });
    await expect(
      allocationSelect.getByRole("option", {
        name: /Study Studio plan: Randomization plan 1/,
      })
    ).toBeAttached({ timeout: 30_000 });
    await allocationSelect.selectOption({
      label: "Study Studio plan: Randomization plan 1",
    });

    // Map any synthetic site not auto-matched by SITEID to the first plan site.
    const siteFieldset = page.getByRole("group", {
      name: "Plan site for each synthetic site",
    });
    if (await siteFieldset.isVisible()) {
      const siteSelects = siteFieldset.locator("select");
      const count = await siteSelects.count();
      for (let i = 0; i < count; i++) {
        const select = siteSelects.nth(i);
        if ((await select.inputValue()) === "") {
          await select.selectOption({ index: 1 });
        }
      }
    }

    await page.getByRole("button", { name: "Run pipeline" }).click();
    await expect(page.getByText(/Allocated by Study Studio plan/)).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByText(/Plan digest/)).toBeVisible();

    const initialNotice = await page
      .getByTestId("study-data-workspace-notice")
      .textContent();
    expect(initialNotice).toBeTruthy();

    // Return to Study Studio, run the plan, then advance the study revision
    // and verify stale evidence in Studio plus the new revision in /study-data.
    await page.goto(STUDIO_RANDOMIZATION);
    const studioArea = workArea(page);
    await expect(studioArea).toBeVisible({ timeout: 60_000 });
    await studioArea
      .getByRole("combobox", { name: "Working on" })
      .selectOption("RandomizationPlan_1");
    await stage(studioArea, "Review").click();
    await run(studioArea);

    await stage(studioArea, "Mechanics").click();
    await studioArea.getByRole("button", { name: "Generate a seed" }).click();
    await stage(studioArea, "Review").click();
    await expect(studioArea.getByRole("alert")).toContainText(
      /These results are stale/
    );

    await page.goto("/study-data");
    const updatedNotice = page.getByTestId("study-data-workspace-notice");
    await expect(updatedNotice).toBeVisible({ timeout: 60_000 });
    await expect(updatedNotice).not.toHaveText(initialNotice!);
  });
});
