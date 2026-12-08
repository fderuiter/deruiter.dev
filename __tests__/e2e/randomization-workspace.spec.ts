import { expect, test, type Locator, type Page } from "@playwright/test";

// #4016: the Clinical Study Studio randomization journey in a real browser.
// A visitor opens the Randomization view from a link, promotes a plan for
// the study, runs it, inspects and exports the schedule, sees the results
// go stale when the plan changes, and finds the plan again after a reload.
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
  });
}
