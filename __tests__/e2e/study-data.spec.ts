import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const RUN_TIMEOUT = 60_000;

async function waitForRun(page: Page) {
  await expect(page.getByText(/^Run 1: 90 subjects, seed 301/)).toBeVisible({
    timeout: RUN_TIMEOUT,
  });
}

async function overflowingElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    return [...document.querySelectorAll("main *")]
      .filter((element) => {
        // Content inside a horizontal scroll container is reachable by
        // scrolling that container; only the page itself must not overflow.
        let parent = element.parentElement;
        while (parent && parent.tagName !== "MAIN") {
          const { overflowX } = window.getComputedStyle(parent);
          if (overflowX === "auto" || overflowX === "scroll") return false;
          parent = parent.parentElement;
        }
        return element.getBoundingClientRect().right > viewportWidth + 1;
      })
      .map((element) => element.tagName.toLowerCase());
  });
}

async function seriousViolations(page: Page) {
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return audit.violations.filter((violation) =>
    ["critical", "serious", "moderate"].includes(violation.impact ?? "")
  );
}

for (const width of [320, 375, 768, 1440]) {
  test(`study data pipeline is accessible and contained at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/study-data");

    await expect(
      page.getByRole("heading", { level: 1, name: "Study Data Pipeline" })
    ).toBeVisible();
    await waitForRun(page);
    await expect(
      page.getByRole("list", { name: "Pipeline stages" }).getByRole("listitem")
    ).toHaveCount(7);

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      )
    ).toBe(false);
    expect(await overflowingElements(page)).toEqual([]);
    expect(await seriousViolations(page)).toEqual([]);

    const screenshotPath = testInfo.outputPath(`study-data-${width}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await testInfo.attach(`study-data-${width}`, {
      path: screenshotPath,
      contentType: "image/png",
    });
  });
}

test("a table cell traces back to the protocol, and the trace stays accessible", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/study-data");
  await waitForRun(page);

  const lineage = page.locator('section[aria-labelledby="lineage-title"]');
  await expect(async () => {
    await page
      .getByRole("button", {
        name: "Trace an example: the Week 12 mean, Placebo",
      })
      .click();
    await expect(lineage.getByRole("status")).toContainText(
      "Table 14.2.1 · Week 12",
      { timeout: 5_000 }
    );
  }).toPass({ timeout: 15_000 });

  await expect(
    page.getByRole("heading", { name: "Lineage explorer" })
  ).toBeFocused();
  await expect(
    lineage.getByRole("button", { name: /^Trace forward: VS .*Vital signs/i })
  ).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  // Keyboard: open the first table cell that shows a result and trace it.
  const grid = page.getByRole("grid").first();
  const cell = grid.locator("td[data-ars-results]").first();
  await cell.focus();
  await page.keyboard.press("Enter");
  await expect(lineage.getByRole("status")).toContainText("Tracing Table", {
    timeout: 15_000,
  });
  await expect(cell).toHaveAttribute("aria-selected", "true");
});

test("recorded suggestion review keeps keyboard focus, passes axe at mobile and desktop, persists across reload and study switch", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/study-data", { waitUntil: "load" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Study Data Pipeline" })
  ).toBeVisible();
  await waitForRun(page);

  const section = page.getByTestId("recorded-suggestions-section");
  await section.scrollIntoViewIfNeeded();

  // Select row 1 (DM.SRCID) and accept it at mobile 390x844
  const activeReview = section.getByTestId("active-suggestion-review");
  await expect(activeReview).toContainText("DM.SRCID");
  await expect(async () => {
    await activeReview.getByRole("button", { name: /^Accept$/i }).click();
    await expect(section.getByTestId("review-status-counts")).toContainText(
      "Accepted: 1",
      { timeout: 3_000 }
    );
  }).toPass({ timeout: 15_000 });

  // Zero scrollable-region-focusable (and zero serious+) axe violations at 390x844
  const mobileViolations = await seriousViolations(page);
  expect(
    mobileViolations.filter((v) => v.id === "scrollable-region-focusable")
  ).toEqual([]);
  expect(mobileViolations).toEqual([]);

  // Switch to desktop 1280x800 and test keyboard raw row button + filtered queue focus
  await page.setViewportSize({ width: 1280, height: 800 });

  // Focus raw column button DM.CONSENTDTC and activate with Enter
  const rawTable = section.getByRole("table", {
    name: /Recorded SDTM mapping suggestions/i,
  });
  const consentButton = rawTable.getByRole("button", {
    name: "DM.CONSENTDTC",
  });
  await consentButton.focus();
  await page.keyboard.press("Enter");
  await expect(consentButton).toHaveAttribute("aria-pressed", "true");
  await expect(activeReview).toContainText("DM.CONSENTDTC");

  // Filter queue to Accepted -> grid keeps a tabIndex="0" cell and detail panel shows DM.SRCID
  const filterGroup = section.getByRole("group", {
    name: /Filter review queue by status/i,
  });
  await filterGroup.getByRole("button", { name: /^Accepted \(1\)$/i }).click();
  const queueGrid = section.getByRole("grid", {
    name: /Suggestion review queue/i,
  });
  await expect(queueGrid.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(activeReview).toContainText("DM.SRCID");

  // Show all again and accept 6 more rows (total 7 accepted) so the accepted table overflows vertically at 1280x800
  await filterGroup.getByRole("button", { name: /^All \(/i }).click();
  const rowsToAccept = [
    "DM.USUBJID",
    "DM.SITEID",
    "DM.COUNTRY",
    "DM.CONSENTDTC",
    "DM.AGE",
    "DM.SEX",
  ];
  for (const col of rowsToAccept) {
    await rawTable.getByRole("button", { name: col }).click();
    await expect(activeReview).toContainText(col);
    await activeReview.getByRole("button", { name: /^Accept$/i }).click();
  }
  await expect(section.getByTestId("review-status-counts")).toContainText(
    "Accepted: 7"
  );

  // Zero scrollable-region-focusable (and zero serious+) axe violations at 1280x800
  const desktopViolations = await seriousViolations(page);
  expect(
    desktopViolations.filter((v) => v.id === "scrollable-region-focusable")
  ).toEqual([]);
  expect(desktopViolations).toEqual([]);

  // Reload the page and confirm Accepted: 7 persists
  await page.reload({ waitUntil: "load" });
  await waitForRun(page);
  await expect(
    page
      .getByTestId("recorded-suggestions-section")
      .getByTestId("review-status-counts")
  ).toContainText("Accepted: 7");

  // Switch study to TAVR-SAVR-001 -> honest empty state + Switch to DEMO-301 restores Accepted: 7
  const studySelect = page.getByLabel(/Active study/i).first();
  await studySelect.selectOption("tavr-savr");
  const emptyState = page.getByTestId("recorded-suggestions-empty");
  await expect(emptyState).toBeVisible();
  await expect(emptyState).toContainText("TAVR-SAVR-001");
  await expect(
    page.getByTestId("recorded-suggestions-section")
  ).not.toContainText(
    "One committed suggestion per raw collected column in TAVR-SAVR-001"
  );

  await emptyState.getByRole("button", { name: /Switch to DEMO-301/i }).click();
  await expect(
    page
      .getByTestId("recorded-suggestions-section")
      .getByTestId("review-status-counts")
  ).toContainText("Accepted: 7");
});
