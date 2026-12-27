import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PUBLIC_ROUTE_REGISTRY } from "../../lib/public-routes";
import { WCAG_22_AA_TAGS } from "./helpers/axe-audit";
import { settleFooterTicker } from "./helpers/footer-ticker";

/**
 * Accessibility of the whole Clinical Data Platform (#3216): an axe scan of
 * every /platform route in the public registry, and one journey walked with
 * the keyboard alone, from the operations drill-down to the lineage graph.
 */

const PLATFORM_ROUTES = PUBLIC_ROUTE_REGISTRY.filter(
  ({ path }) => path === "/platform" || path.startsWith("/platform/")
);
const BLOCKING = ["critical", "serious", "moderate"];

/** Presses Tab until the target has focus. */
async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 160; presses++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("the target never took focus from the keyboard");
}

for (const { path, name } of PLATFORM_ROUTES) {
  test(`${name} (${path}) has no blocking axe violations`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0, {
      timeout: 60_000,
    });
    // The footer ticker's cross-fade would read as a contrast failure (#952).
    await settleFooterTicker(page);
    const { violations } = await new AxeBuilder({ page })
      .withTags([...WCAG_22_AA_TAGS])
      .analyze();
    expect(
      violations
        .filter((v) => BLOCKING.includes(v.impact ?? ""))
        .map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) }))
    ).toEqual([]);
  });
}

test("a keyboard alone goes from the operations drill-down through the lineage graph", async ({
  page,
}) => {
  test.slow();
  await page.goto("/platform/operations");
  const level = page
    .getByRole("navigation", { name: "Dashboard level" })
    .locator('[aria-current="page"]');
  await expect(level).toHaveText("Portfolio", { timeout: 60_000 });

  const study = page
    .getByRole("navigation", { name: "Studies" })
    .getByRole("link", { name: /DEMO-302/ });
  await expect(async () => {
    await tabTo(page, study);
    await page.keyboard.press("Enter");
    await expect(level).toHaveText("DEMO-302", { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  await page.goto("/platform/governance");
  const graph = page.getByRole("group", { name: /^Column lineage graph/ });
  const nodes = graph.locator("[data-lineage-node-id]");
  // The graph is one tab stop: the node that holds it.
  const entry = graph.locator('[data-lineage-node-id][tabindex="0"]');
  const focused = graph.locator("[data-lineage-node-id]:focus");
  await expect(entry).toHaveCount(1, { timeout: 60_000 });
  // The data catalog before it has close to 200 tab stops, so a keyboard user
  // jumps to the section from the page's own contents list.
  const jump = page
    .getByRole("navigation", { name: "On this page" })
    .locator('a[href="#lineage"]');
  await tabTo(page, jump);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#lineage$/);
  await tabTo(page, entry);

  const first = await nodes.first().getAttribute("data-lineage-node-id");
  await expect(async () => {
    await page.keyboard.press("Home");
    await expect(focused).toHaveAttribute("data-lineage-node-id", first!, {
      timeout: 2_000,
    });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.press("ArrowDown");
  await expect(focused).not.toHaveAttribute("data-lineage-node-id", first!);
  await page.keyboard.press("ArrowUp");
  await expect(focused).toHaveAttribute("data-lineage-node-id", first!);
  await page.keyboard.press("ArrowRight");
  await expect(focused).not.toHaveAttribute("data-lineage-node-id", first!);

  const chosen = await focused.getAttribute("data-lineage-node-id");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: `Impact for ${chosen}` })
  ).toBeVisible();
  await expect(focused).toHaveAttribute("aria-pressed", "true");
});
