import { test, expect, type Page } from "@playwright/test";

// The top bar, its five menus and the mobile drawer (#1842 phase N1, #2952). Every
// click that depends on React having hydrated sits in a toPass block so it
// cannot land on static HTML that has no listeners yet.

async function openMenu(page: Page, name: string) {
  const trigger = page
    .getByRole("navigation", { name: "Main Navigation" })
    .getByRole("button", { name, exact: true });
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") {
      await trigger.click();
    }
    await expect(trigger).toHaveAttribute("aria-expanded", "true", {
      timeout: 1500,
    });
  }).toPass({ timeout: 15000 });
  return trigger;
}

test.describe("Top bar and menus on a wide screen", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("shows six items and no Systems menu or GitHub link", async ({
    page,
  }) => {
    await page.goto("/");
    const bar = page.getByRole("navigation", { name: "Main Navigation" });
    for (const menu of ["Clinical", "Labs", "Arcade", "Writing", "About"]) {
      await expect(
        bar.getByRole("button", { name: menu, exact: true })
      ).toBeVisible();
    }
    await expect(bar.getByRole("link", { name: "Contact" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Systems" })).toHaveCount(0);
    await expect(bar.getByRole("button", { name: "Simulators" })).toHaveCount(
      0
    );
    await expect(bar.getByRole("link", { name: /GitHub/ })).toHaveCount(0);
  });

  test("Arcade menu lists games only, moves with the arrow keys and returns focus on Escape", async ({
    page,
  }) => {
    await page.goto("/");
    const trigger = await openMenu(page, "Arcade");
    const panel = page.locator("#arcade-navigation");
    await expect(panel.getByRole("link", { name: /Arcade Hub/ })).toBeVisible();
    await expect(panel.getByRole("link", { name: /Laser Loon/ })).toBeVisible();
    await expect(
      panel.getByRole("link", { name: /Trial Data Pipeline Simulator/ })
    ).toHaveCount(0);
    await expect(panel.getByRole("link", { name: /Merch/ })).toHaveCount(0);
    // Meme Vault is listed under Labs taxonomy, not the Arcade menu (#3151).
    await expect(panel.getByRole("link", { name: /Meme Vault/ })).toHaveCount(
      0
    );

    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    await expect(panel.getByRole("link", { name: /Arcade Hub/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(panel.getByRole("link", { name: /Laser Loon/ })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(panel.getByRole("link", { name: /Arcade Hub/ })).toBeFocused();
    await page.keyboard.press("End");
    await expect(panel.getByRole("link", { name: /Laser Loon/ })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(panel.getByRole("link", { name: /Arcade Hub/ })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("Clinical menu lists the journey in order and opens the pipeline simulator", async ({
    page,
  }) => {
    await page.goto("/");
    await openMenu(page, "Clinical");
    const panel = page.locator("#clinical-navigation");
    await expect(
      panel.getByText("The journey, in order", { exact: true })
    ).toBeVisible();
    await expect(panel.getByText("Evidence", { exact: true })).toBeVisible();
    await expect(
      panel.getByText("Platform tools", { exact: true })
    ).toHaveCount(0);
    const journey = panel.getByRole("group", { name: "The journey, in order" });
    await expect(journey.getByRole("link")).toHaveText([
      /1\. Clinical Study Studio/,
      /2\. Case report form designer \(CRF Studio\)/,
      /3\. Trial Data Pipeline Simulator/,
      /4\. Study Data Pipeline/,
      /5\. Clinical Data Platform/,
    ]);
    await expect(
      panel.getByRole("link", { name: /The whole clinical journey/ })
    ).toHaveAttribute("href", "/clinical");
    await expect(async () => {
      await panel
        .getByRole("link", { name: /Trial Data Pipeline Simulator/ })
        .click();
      await expect(page).toHaveURL(/\/clinical\/pipeline-simulator$/, {
        timeout: 4000,
      });
    }).toPass({ timeout: 15000 });
    await expect(page.locator("h1")).toContainText(
      "Trial Data Pipeline Simulator"
    );
  });

  test("Labs menu holds the studios and non-clinical simulators", async ({
    page,
  }) => {
    await page.goto("/");
    await openMenu(page, "Labs");
    const panel = page.locator("#labs-navigation");
    for (const name of [
      /Proof Workspace/,
      /NeuroRecon Studio/,
      /Incident Simulator/,
      /Patrol Shift/,
    ]) {
      await expect(panel.getByRole("link", { name })).toBeVisible();
    }
    await expect(panel.getByRole("link", { name: /CRF Studio/ })).toHaveCount(
      0
    );
  });

  test("About menu holds the curated site pages and excludes archive/unlaunched links", async ({
    page,
  }) => {
    await page.goto("/");
    await openMenu(page, "About");
    const panel = page.locator("#about-navigation");
    await expect(
      panel.getByRole("link", { name: /About Fred/ })
    ).toHaveAttribute("href", "/#about");
    await expect(
      panel.getByRole("link", { name: /Office Hours/ })
    ).toHaveAttribute("href", "/schedule");
    await expect(
      panel.getByRole("link", { name: /Under the Hood/ })
    ).toHaveAttribute("href", "/stack");
    await expect(
      panel.getByRole("link", { name: /Open Source Credits/ })
    ).toHaveAttribute("href", "/acknowledgments");
    await expect(panel.getByRole("link", { name: /Our Wedding/ })).toHaveCount(
      0
    );
    await expect(panel.getByRole("link", { name: /Merch/ })).toHaveCount(0);
    const footerLinkedin = page
      .locator("footer")
      .getByRole("link", { name: /LinkedIn/ })
      .first();
    await expect(footerLinkedin).toHaveAttribute("target", "_blank");
    await expect(footerLinkedin).toHaveAttribute("rel", /noopener/);
  });

  test("the old Protocol Drift arcade URL redirects to the simulator", async ({
    page,
  }) => {
    const response = await page.goto("/arcade/protocol-drift");
    expect(response?.ok()).toBe(true);
    await expect(page).toHaveURL(/\/clinical\/pipeline-simulator$/);
    await expect(page.locator("h1")).toContainText(
      "Trial Data Pipeline Simulator"
    );
  });

  // The trophy cabinet further down still links Protocol Drift so its
  // achievements stay reachable; only the game cards must leave it out. Waiting
  // for a known card first keeps the zero count from passing before render.
  test("the arcade hub no longer lists Protocol Drift", async ({ page }) => {
    await page.goto("/arcade");
    const grid = page.getByTestId("arcade-games-grid");
    await expect(
      grid.locator('a[href="/arcade/laser-loon"]').first()
    ).toBeVisible();
    await expect(
      grid.locator(
        'a[href="/arcade/protocol-drift"], a[href="/clinical/pipeline-simulator"]'
      )
    ).toHaveCount(0);
  });
});

test.describe("Mobile drawer", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("folds Arcade and Clinical and closes on Escape", async ({ page }) => {
    await page.goto("/");
    const hamburger = page.locator('button[aria-controls="mobile-navigation"]');
    await expect(async () => {
      if ((await hamburger.getAttribute("aria-expanded")) !== "true") {
        await hamburger.click();
      }
      await expect(page.locator("#mobile-navigation")).toBeVisible({
        timeout: 1500,
      });
    }).toPass({ timeout: 15000 });

    const drawer = page.locator("#mobile-navigation");
    const arcade = drawer.getByRole("button", { name: /^Arcade/ });
    const sims = drawer.getByRole("button", { name: /^Clinical/ });
    await expect(arcade).toHaveAttribute("aria-expanded", "false");
    await expect(sims).toHaveAttribute("aria-expanded", "false");

    await arcade.click();
    await expect(arcade).toHaveAttribute("aria-expanded", "true");
    await expect(
      drawer.getByRole("link", { name: /Arcade Hub/ })
    ).toBeVisible();
    await expect(
      drawer.getByRole("link", { name: /Laser Loon/ })
    ).toBeVisible();

    await sims.click();
    await expect(
      drawer.getByRole("link", { name: /Trial Data Pipeline Simulator/ })
    ).toBeVisible();
    await expect(
      drawer.getByRole("link", { name: /The whole clinical journey/ })
    ).toBeVisible();

    // 48px minimum touch targets on the section buttons and links.
    for (const target of [
      arcade,
      sims,
      drawer.getByRole("link", { name: "Contact" }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(47.5);
    }

    // No horizontal overflow.
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  });
});
