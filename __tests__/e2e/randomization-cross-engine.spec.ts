import { expect, test, type Locator, type Page } from "@playwright/test";

// RND-QUALI-003 (#4016): the same versioned request gives the same ordered
// rows in every browser engine. CI runs this spec in Chromium and in the
// WebKit and Android device projects, and each must reproduce the content
// digest pinned below. The digest covers the ordered schedule, so a changed
// row, order or engine version changes it. Firefox has no project in this
// repository and isn't covered.

const STUDIO_RANDOMIZATION = "/study-studio#view=randomization";

/** A fixed, synthetic seed so every engine runs the same request. */
const SEED = "CrossEngineCheck0001";

/**
 * The content digest of the default exploration plan run with SEED.
 * Recorded from a Chromium run; a change here is a change to the schedule.
 */
const EXPECTED_DIGEST =
  "e2b055dae82d42c3341834fdd6cd4aaed87697870ee9b454af1532bd51fc8647";

function workArea(page: Page): Locator {
  return page.getByRole("region", { name: "Randomization work area" });
}

function stage(area: Locator, title: string): Locator {
  return area
    .getByRole("navigation", { name: "Randomization stages" })
    .getByRole("button", { name: new RegExp(`${title}$`) });
}

test("the default plan with a fixed seed has the same content digest in every engine", async ({
  page,
}) => {
  test.slow();
  await page.goto(STUDIO_RANDOMIZATION);
  const area = workArea(page);
  await expect(area).toBeVisible({ timeout: 60_000 });
  await area.getByRole("checkbox").first().check();

  await stage(area, "Mechanics").click();
  const seed = area.getByLabel(/^Seed/);
  await seed.fill(SEED);
  await seed.blur();
  await stage(area, "Review").click();
  await expect(area.getByText(/^Ready to run/)).toBeVisible();

  await expect(async () => {
    await area.getByRole("button", { name: /^Run( again)?$/ }).click();
    await expect(area.getByText(/^16 of 16 allocations generated/)).toBeVisible(
      { timeout: 10_000 }
    );
  }).toPass({ timeout: 30_000 });

  const digest = await area
    .locator("[data-digest]")
    .first()
    .getAttribute("data-digest");
  expect(digest).toBe(EXPECTED_DIGEST);
});
