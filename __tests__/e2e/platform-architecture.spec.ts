import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { WCAG_22_AA_TAGS } from "./helpers/axe-audit";
import { settleFooterTicker } from "./helpers/footer-ticker";

async function overflowingElements(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll("main *")]
      .filter((element) => {
        let parent = element.parentElement;
        while (parent && parent !== document.body) {
          if (
            ["auto", "scroll", "hidden", "clip"].includes(
              getComputedStyle(parent).overflowX
            )
          )
            return false;
          parent = parent.parentElement;
        }
        return element.getBoundingClientRect().right > width + 1;
      })
      .map((element) => element.tagName);
  });
}

for (const width of [320, 375, 768, 1440]) {
  test(`architecture views pass axe at ${width}px (#3558)`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/platform/architecture");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Platform architecture views",
      })
    ).toBeVisible();
    for (const view of ["Conceptual", "Logical", "Physical"]) {
      await expect(async () => {
        await page.getByText(view, { exact: true }).click();
        await expect(
          page.getByRole("heading", { name: `${view} view` })
        ).toBeVisible();
      }).toPass({ timeout: 15000 });
      for (const notation of ["No notation", "UML", "BPMN"]) {
        await page.getByText(notation, { exact: true }).click();
        await expect(page.locator("[data-mermaid-diagram] svg")).toBeVisible({
          timeout: 15000,
        });
        expect(await overflowingElements(page)).toEqual([]);
        await settleFooterTicker(page);
        const audit = await new AxeBuilder({ page })
          .withTags([...WCAG_22_AA_TAGS])
          .analyze();
        expect(
          audit.violations.filter((v) =>
            ["critical", "serious", "moderate"].includes(v.impact ?? "")
          ),
          `${view} / ${notation}`
        ).toEqual([]);
      }
    }
    const screenshotPath = testInfo.outputPath(`architecture-${width}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await testInfo.attach(`architecture-${width}`, {
      path: screenshotPath,
      contentType: "image/png",
    });
  });
}

test("arrow keys move between the views (#3558)", async ({ page }) => {
  await page.goto("/platform/architecture");
  const conceptual = page.getByRole("radio", { name: "Conceptual" });
  await expect(async () => {
    await conceptual.focus();
    await expect(conceptual).toBeFocused();
  }).toPass({ timeout: 15000 });
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Logical" })).toBeChecked();
  await expect(
    page.getByRole("heading", { name: "Logical view" })
  ).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Physical" })).toBeChecked();
  await expect(page.getByText("Aurora DSQL cluster").first()).toBeVisible();
  await expect(page.getByText("Proposed, not provisioned")).toBeVisible();
});
