import { test, expect, type Page } from "@playwright/test";
import { auditAndAssert, saveResult } from "./helpers/axe-audit";
import { settleSimulatorStep, waitForVisualSettle } from "./helpers/settle";

test.describe("Continuous Accessibility (a11y) & WCAG 2.1 AA Audit Suite", () => {
  test.beforeEach(async ({ page }) => {
    // Emulate reduced motion to disable JS transitions/animations
    await page.emulateMedia({ reducedMotion: "reduce" });

    // Inject the global test flag so components enable deterministic testing behaviors
    await page.addInitScript(() => {
      (
        window as unknown as { __PLAYWRIGHT_TEST__?: boolean }
      ).__PLAYWRIGHT_TEST__ = true;
    });

    // Disable CSS animations for consistent layout scanning
    await page.addStyleTag({
      content: `
        *, *::before, *::after {
          transition: none !important;
          animation: none !important;
        }
      `,
    });
  });

  test("Audit: Default Landing Page State", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.waitForFunction(() => {
      const elements = Array.from(document.querySelectorAll(".text-\\[9px\\]"));
      return (
        elements.length > 0 &&
        elements.every((el) => !el.textContent?.includes("MEASURING..."))
      );
    });
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Default Landing Page State");
  });

  test("Audit: Interactive Project Filtering Tab State", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await page.waitForFunction(() => {
      const elements = Array.from(document.querySelectorAll(".text-\\[9px\\]"));
      return (
        elements.length > 0 &&
        elements.every((el) => !el.textContent?.includes("MEASURING..."))
      );
    });

    const filterBtn = page.locator('button:has-text("TypeScript")');
    if (await filterBtn.isVisible()) {
      await filterBtn.click();
      await waitForVisualSettle(page);
    }

    await auditAndAssert(
      page,
      testInfo,
      "Interactive State: TypeScript Filter"
    );
  });

  test("Audit: Active Command Palette Search State", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await page.waitForFunction(
      () => typeof window.__openSearch === "function",
      { timeout: 15000 }
    );

    await page.evaluate(() => {
      if (typeof window.__openSearch === "function") {
        window.__openSearch();
      }
    });

    const combobox = page.locator('[role="combobox"]');
    await expect(combobox).toBeVisible();

    await combobox.fill("TypeScript");
    await expect(combobox).toHaveValue("TypeScript");
    await waitForVisualSettle(page);

    await auditAndAssert(
      page,
      testInfo,
      "Interactive State: Active Command Palette"
    );
  });

  test("Audit: Command Palette Focus Restoration", async ({
    page,
  }, testInfo) => {
    // The 404 page never reaches "networkidle": background telemetry keeps
    // requests in flight (#928). Wait on the DOM and on hydration instead.
    await page.goto("/this-is-not-found", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => typeof window.__openSearch === "function",
      { timeout: 15000 }
    );

    const searchBtn = page.getByRole("button", { name: "Search Site" });
    await expect(searchBtn).toBeVisible();

    const combobox = page.locator('[role="combobox"]');
    await expect(async () => {
      await searchBtn.focus();
      await expect(searchBtn).toBeFocused();
      await searchBtn.click();
      await expect(combobox).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 15000 });
    await expect(combobox).toBeFocused();

    await auditAndAssert(page, testInfo, "Command Palette Focus State");

    await page.keyboard.press("Escape");
    await expect(combobox).not.toBeVisible();

    const isFocused = await searchBtn.evaluate(
      (el) => document.activeElement === el
    );
    expect(
      isFocused,
      "Keyboard focus did not return to the calling button when the modal closed"
    ).toBe(true);
  });

  test("Audit: Mobile Navigation Focus Trap", async ({ page }, testInfo) => {
    const isMobile =
      page.viewportSize()?.width && page.viewportSize()!.width < 768;
    if (!isMobile) {
      saveResult(
        testInfo.project.name,
        "Mobile Navigation Focus Trap",
        [],
        page.url()
      );
      return;
    }

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const menuTrigger = page.locator('[aria-label="Open navigation menu"]');
    if (await menuTrigger.isVisible()) {
      await menuTrigger.click();

      const menuContainer = page.locator("#mobile-navigation");
      await expect(menuContainer).toBeVisible();

      // The trap moves focus in once the drawer mounts.
      await expect
        .poll(() =>
          page.evaluate(
            () => !!document.activeElement?.closest("#mobile-navigation")
          )
        )
        .toBe(true);

      await auditAndAssert(page, testInfo, "Mobile Navigation Open State");

      // Tab trapping test
      let focusEscaped = false;
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate(() => {
          return !!document.activeElement?.closest("#mobile-navigation");
        });
        if (!inside) {
          focusEscaped = true;
          break;
        }
      }
      expect(
        focusEscaped,
        "Focus escaped the open mobile menu during Tab navigation"
      ).toBe(false);
    }
  });

  test("Audit: CRF Studio & CDISC Form Designer", async ({
    page,
  }, testInfo) => {
    await page.goto("/crf");
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("text=CRF Studio", { timeout: 15000 });

    await auditAndAssert(page, testInfo, "CRF Studio Default State");
  });

  test("Audit: CRF Studio Clinical Light Mode Across All Modes & Wizard", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90000);
    await page.goto("/crf#theme=light");
    await page.waitForLoadState("networkidle");
    const studioRoot = page.locator('[data-studio-theme="light"]');
    await expect(studioRoot).toBeVisible({ timeout: 15000 });
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "CRF Studio Light Mode: designer");

    const modeChecks: Array<{
      mode: "grid" | "matrix" | "rules" | "edc" | "acrf" | "export";
      readySelector: string;
    }> = [
      { mode: "grid", readySelector: 'h2:has-text("Active Form Grid")' },
      {
        mode: "matrix",
        readySelector:
          'h2:has-text("Protocol Visit Schedule Matrix (Schedule of Assessments)")',
      },
      {
        mode: "rules",
        readySelector: 'h2:has-text("Logic Dependency DAG & AST Rule Studio")',
      },
      { mode: "edc", readySelector: 'h2:has-text("Live EDC data entry")' },
      {
        mode: "acrf",
        readySelector:
          'h2:has-text("Visual Annotated CRF (aCRF) Submission Studio")',
      },
      {
        mode: "export",
        readySelector:
          'h2:has-text("CDISC Standards & Interoperability Exporter")',
      },
    ];

    for (const { mode, readySelector } of modeChecks) {
      await page.evaluate((nextMode) => {
        window.location.hash = `theme=light&mode=${nextMode}`;
      }, mode);
      await expect(page.locator(readySelector).first()).toBeVisible({
        timeout: 15000,
      });
      await expect(studioRoot).toBeVisible();
      await waitForVisualSettle(page);
      await auditAndAssert(page, testInfo, `CRF Studio Light Mode: ${mode}`);
    }

    // Return to designer in light mode and open WorkflowWizardModal
    await page.evaluate(() => {
      window.location.hash = "theme=light";
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await expect(
      page.locator('[data-studio-canvas="true"]:visible').first()
    ).toBeVisible({
      timeout: 15000,
    });
    await page.keyboard.press("F1");
    await expect(page.locator("#wizard-title")).toBeVisible({
      timeout: 15000,
    });
    await waitForVisualSettle(page);
    await auditAndAssert(
      page,
      testInfo,
      "CRF Studio Light Mode: WorkflowWizardModal"
    );
  });

  /**
   * The field manual fades in under framer-motion, which drives opacity through
   * inline style rather than a CSS animation, so the injected `animation: none`
   * reset does not stop it. Scanning mid-fade measures a partially transparent
   * foreground and reports a false contrast failure, so wait for the dialog and
   * its ancestors to reach full opacity first. Decorative descendants with a
   * deliberate opacity (the ambient gradient wash) are intentionally not waited
   * on, since they never settle at 1.
   */
  async function waitForDialogFadeIn(page: Page) {
    await page.waitForFunction(
      () => {
        const dialog = document.querySelector('[role="dialog"]');
        if (!dialog) return false;
        let node: Element | null = dialog;
        while (node) {
          if (Number(window.getComputedStyle(node).opacity) < 1) return false;
          node = node.parentElement;
        }
        return true;
      },
      undefined,
      { timeout: 10000 }
    );

    // framer-motion drives the entrance through inline style, so the ancestor
    // walk above can report 1 while descendants are still interpolating. Wait
    // for the dialog's inline styles to stop changing before the scan.
    await waitForVisualSettle(page, { root: '[role="dialog"]' });
  }

  test("Audit: Patrol Shift Intro, Briefing, Map Hub & Field Manual", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60000);
    await page.goto("/patrol");
    await page.waitForLoadState("networkidle");
    await page.waitForSelector('[data-testid="patrol-shift-container"]', {
      timeout: 15000,
    });

    // 1. INTRO
    await page.waitForSelector('[data-testid="patrol-intro-screen"]', {
      timeout: 15000,
    });
    await auditAndAssert(page, testInfo, "Patrol Shift Intro Screen");

    // 2. Field manual — reachable at any point, and must trap focus cleanly.
    await expect(async () => {
      await page
        .getByRole("button", { name: /Open Field Manual for Patrol Shift/i })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await waitForDialogFadeIn(page);
    await auditAndAssert(page, testInfo, "Patrol Shift Field Manual Modal");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // 3. BRIEFING
    await expect(async () => {
      await page.getByRole("button", { name: /Begin Shift Briefing/i }).click();
      await expect(
        page.locator('[data-testid="patrol-briefing-screen"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await auditAndAssert(page, testInfo, "Patrol Shift Briefing Screen");

    // 4. MOUNTAIN MAP HUB
    await expect(async () => {
      await page
        .getByRole("button", { name: /Depart Base \/ Open Mountain/i })
        .click();
      await expect(
        page.locator('[data-testid="patrol-mountain-map"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await auditAndAssert(page, testInfo, "Patrol Shift Mountain Map Hub");
  });

  test("Audit: Patrol Shift Dispatch, Scene, Transport & Debrief", async ({
    page,
  }, testInfo) => {
    await page.goto("/patrol");
    await page.waitForLoadState("networkidle");
    await page.waitForSelector('[data-testid="patrol-shift-container"]', {
      timeout: 15000,
    });

    await expect(async () => {
      await page
        .getByRole("button", { name: /Skip Intro|Resume Shift/i })
        .click();
      await expect(
        page.locator('[data-testid="patrol-mountain-map"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });

    await expect(async () => {
      await page
        .getByRole("button", { name: /Standby on Hill \/ Await Dispatch/i })
        .click();
      await expect(
        page.getByRole("button", { name: /Acknowledge & Respond/i })
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await auditAndAssert(page, testInfo, "Patrol Shift Dispatch Overlay");

    // SCENE (OEC)
    await expect(async () => {
      await page
        .getByRole("button", { name: /Acknowledge & Respond/i })
        .click();
      await expect(
        page.locator('[data-testid="patrol-scene-interaction"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await auditAndAssert(page, testInfo, "Patrol Shift Scene Interaction");
  });

  test("Audit: Patrol Shift OET step-through accessibility fallback", async ({
    page,
  }, testInfo) => {
    await page.goto("/patrol");
    await page.waitForLoadState("networkidle");
    await page.waitForSelector('[data-testid="patrol-shift-container"]', {
      timeout: 15000,
    });

    await expect(async () => {
      await page
        .getByRole("button", { name: /Skip Intro|Resume Shift/i })
        .click();
      await expect(
        page.locator('[data-testid="patrol-mountain-map"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });

    await expect(async () => {
      await page
        .getByRole("button", { name: /Standby on Hill \/ Await Dispatch/i })
        .click();
      await page
        .getByRole("button", { name: /Acknowledge & Respond/i })
        .click();
      await expect(
        page.locator('[data-testid="patrol-scene-interaction"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000 });

    await expect(async () => {
      await page
        .getByRole("button", { name: /Stabilize & Prepare Toboggan/i })
        .click();
      await expect(
        page.locator('[data-testid="patrol-oet-canvas"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });

    // Step-through must be a real, auditable alternative path to the real-time
    // descent, not a documented intention (Issue #756).
    await expect(async () => {
      await page.getByRole("button", { name: /Step-Through Mode/i }).click();
      await expect(
        page.locator('[data-testid="oet-a11y-step-controls"]')
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });

    await auditAndAssert(page, testInfo, "Patrol Shift OET Step-Through Mode");
  });

  test("Audit: Logical Proof Workspace", async ({ page }, testInfo) => {
    await page.goto("/proof", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("button", { name: /Share/i }).first()
    ).toBeEnabled({ timeout: 15000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({
      timeout: 15000,
    });
    await waitForVisualSettle(page);

    await auditAndAssert(
      page,
      testInfo,
      "Logical Proof Workspace Default State"
    );
  });

  test("Audit: Incident Commander Simulator Route & Step Transitions", async ({
    page,
  }, testInfo) => {
    await page.goto("/simulator");
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("text=1. Choose Your Architecture Bias", {
      timeout: 15000,
    });

    // 1. Initial / Default Stage 1 Audit
    await settleSimulatorStep(page);
    await auditAndAssert(
      page,
      testInfo,
      "Incident Commander Simulator Default State"
    );

    // 2. Interactive Step Transition: Stage 2 (Live Incident Commander Triage)
    const stage1Option = page
      .locator('button:has-text("Systems Rigor & Fault Isolation")')
      .or(
        page.locator('button:has-text("Interface Clarity & Human Ergonomics")')
      )
      .first();
    if (await stage1Option.isVisible()) {
      await stage1Option.click();
      await page.waitForSelector(
        "text=2. Live Incident Commander: Production Latency Spike",
        { timeout: 10000 }
      );
      await settleSimulatorStep(page);
      await auditAndAssert(
        page,
        testInfo,
        "Incident Commander Simulator Step 2 Triage State"
      );

      // 3. Interactive Step Transition: Stage 3 (Systems Review)
      const stage2Option = page
        .locator('button:has-text("Engage Distributed Circuit Breaker")')
        .or(page.locator('button:has-text("Scale Neon Read-Replicas")'))
        .first();
      if (await stage2Option.isVisible()) {
        await stage2Option.click();
        await page.waitForSelector("text=3. Code Review Speed Challenge", {
          timeout: 10000,
        });
        await settleSimulatorStep(page);
        await auditAndAssert(
          page,
          testInfo,
          "Incident Commander Simulator Step 3 Review State"
        );

        // 4. Final Architectural Archetype evaluation
        await page
          .locator('button:has-text("Enforce Exhaustive Idempotency Keys")')
          .first()
          .click();
        await page.waitForSelector("text=Decision stats", { timeout: 10000 });
        await settleSimulatorStep(page);
        await auditAndAssert(
          page,
          testInfo,
          "Incident Commander Simulator Archetype Result State"
        );
      }
    }
  });

  test("Audit: Neuroimaging Route - Default State (Component-Aware Loading)", async ({
    page,
  }, testInfo) => {
    await page.goto("/neuro");
    await page.waitForLoadState("networkidle");

    // Component-aware synchronization: Wait for dynamic skeleton placeholder to detach before auditing
    const skeleton = page.locator('[data-testid="brain-3d-skeleton"]');
    await skeleton.waitFor({ state: "detached", timeout: 30000 });

    await auditAndAssert(page, testInfo, "Neuroimaging Studio Default State");
  });

  test("Audit: Neuroimaging Route - Interactive Slice Viewing & Sub-states", async ({
    page,
  }, testInfo) => {
    await page.goto("/neuro");
    await page.waitForLoadState("networkidle");

    // Component-aware synchronization: Wait for dynamic skeleton placeholder to detach
    const skeleton = page.locator('[data-testid="brain-3d-skeleton"]');
    await skeleton.waitFor({ state: "detached", timeout: 30000 });

    // Interact with Multi-Planar Slice Viewer tools or view modes
    const toolBtn = page
      .locator('button:has-text("Voxel Paint Brush")')
      .or(page.locator('button:has-text("Control Point")'))
      .first();
    if (await toolBtn.isVisible()) {
      await toolBtn.click();
      await waitForVisualSettle(page);
    }

    await auditAndAssert(
      page,
      testInfo,
      "Neuroimaging Studio Interactive Slice Viewing State"
    );
  });

  test("Audit: Consultation & Schedule Page", async ({ page }, testInfo) => {
    await page.goto("/schedule");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Schedule Page Default State");
  });

  test("Audit: Study Data Pipeline run, viewers and lineage", async ({
    page,
  }, testInfo) => {
    // Six full-page scans of a page with several large tables.
    test.setTimeout(120_000);
    await page.goto("/study-data");
    await expect(page.getByText(/^Run 1: /)).toBeVisible({ timeout: 60_000 });
    await waitForVisualSettle(page);
    await auditAndAssert(page, testInfo, "Study Data Pipeline Default State");

    const lineage = page.locator('section[aria-labelledby="lineage-title"]');
    await expect(async () => {
      await page
        .getByRole("button", {
          name: "Trace an example: the Week 12 mean, Placebo",
        })
        .click();
      await expect(lineage.getByRole("status")).toContainText("Tracing", {
        timeout: 5_000,
      });
    }).toPass({ timeout: 15_000 });
    await auditAndAssert(page, testInfo, "Study Data Pipeline Lineage State");

    for (const tab of [
      "Datasets",
      "Conformance",
      "Define-XML",
      "Study definition",
    ]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tab", { name: tab })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await auditAndAssert(page, testInfo, `Study Data Pipeline ${tab} Tab`);
    }
  });

  test("Audit: Wedding Archive", async ({ page }, testInfo) => {
    await page.goto("/wedding");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Wedding Archive Default State");
  });

  test("Audit: Case Study Deep-Dive Reader", async ({ page }, testInfo) => {
    await page.goto("/case-studies/clinical-data-mapper");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Case Study Reader State");
  });

  test("Audit: Arcade Hub & Game Suite", async ({ page }, testInfo) => {
    await page.goto("/arcade");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Hub Default State");
  });

  test("Audit: Arcade Game - Clinical Chaos", async ({ page }, testInfo) => {
    await page.goto("/arcade/clinical-chaos");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Clinical Chaos");
  });

  test("Audit: Arcade Game - Garmin Watch Simulator", async ({
    page,
  }, testInfo) => {
    await page.goto("/arcade/garmin-watch");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Garmin Watch");
  });

  test("Audit: Arcade Game - Laser Loon", async ({ page }, testInfo) => {
    await page.goto("/arcade/laser-loon");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Laser Loon");
  });

  test("Audit: Arcade Game - Quasi-Perfect Puzzler", async ({
    page,
  }, testInfo) => {
    await page.goto("/arcade/quasi-puzzler");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Quasi Puzzler");
  });

  test("Audit: Arcade Game - Retro Labyrinth", async ({ page }, testInfo) => {
    await page.goto("/arcade/retro-labyrinth");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Retro Labyrinth");
  });

  test("Audit: Arcade Game - Working With Duck", async ({ page }, testInfo) => {
    await page.goto("/arcade/working-with-duck");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Working With Duck");
  });

  test("Audit: Arcade Game - Patty's Drive-Thru", async ({
    page,
  }, testInfo) => {
    await page.goto("/arcade/patty-drive-thru");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: Patty's Drive-Thru");
  });

  test("Audit: Arcade Game - For Better or Bulk", async ({
    page,
  }, testInfo) => {
    await page.goto("/arcade/for-better-or-bulk");
    await page.waitForLoadState("networkidle");
    await waitForVisualSettle(page);

    await auditAndAssert(page, testInfo, "Arcade Game: For Better or Bulk");
  });
});

/**
 * Shift+Tabs from the end of the site footer back up the page, as a keyboard
 * reader returning to the content does, and lists every focused control that
 * the browser leaves under the fixed navbar (#2325, WCAG 2.2 SC 2.4.11).
 * Controls inside a fixed or sticky box are skipped, the navbar's own links
 * among them, and so are controls taller than the room under the navbar. It
 * stops once focus reaches the navbar.
 */
async function shiftTabUnderNavbar(
  page: Page,
  presses: number
): Promise<{ checked: number; offenders: string[] }> {
  await page.locator("footer").last().locator("a[href], button").last().focus();
  const offenders: string[] = [];
  let checked = 0;
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Shift+Tab");
    const result = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return { kind: "skip" as const };
      const header = document.querySelector("body header");
      if (header?.contains(el)) return { kind: "navbar" as const };
      for (let n: Element | null = el; n; n = n.parentElement) {
        const position = getComputedStyle(n).position;
        if (position === "fixed" || position === "sticky") {
          return { kind: "skip" as const };
        }
      }
      const navBottom = header?.getBoundingClientRect().bottom ?? 0;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0)
        return { kind: "skip" as const };
      if (rect.height > window.innerHeight - navBottom) {
        return { kind: "skip" as const };
      }
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 48);
      return rect.top < navBottom - 1
        ? {
            kind: "under" as const,
            text: `${el.tagName.toLowerCase()} "${name}" top ${Math.round(rect.top)} < navbar bottom ${Math.round(navBottom)}`,
          }
        : { kind: "clear" as const };
    });
    if (result.kind === "navbar") break;
    if (result.kind === "skip") continue;
    checked++;
    if (result.kind === "under") offenders.push(result.text);
  }
  return { checked, offenders };
}

test.describe("Shift+Tab back from the footer clears the fixed navbar (#2325)", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "Desktop keyboard journey; the touch cabinets have their own checks"
    );
    // Reduced motion makes every scroll instant, so each read is final.
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("Protocol Drift workbench at 1280", async ({ page }) => {
    test.setTimeout(120000);
    // /arcade/protocol-drift redirects here.
    await page.goto("/clinical/pipeline-simulator");
    const briefing = page.getByRole("dialog", { name: /Trial Briefing/ });
    await expect(briefing).toBeVisible({ timeout: 60000 });
    await briefing.getByLabel(/Full study/).check();
    await briefing.getByRole("button", { name: /accept assignment/i }).click();
    await expect(briefing).toBeHidden();
    for (const kind of ["SourceIngest", "ExtractField", "CDISCSink"]) {
      await page
        .getByRole("button", { name: new RegExp(`add ${kind} `, "i") })
        .click();
    }

    const { checked, offenders } = await shiftTabUnderNavbar(page, 80);
    expect(checked, "Shift+Tab reached page controls").toBeGreaterThan(10);
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  test("Long case study page at 1280", async ({ page }) => {
    await page.goto("/case-studies/clinical-data-mapper");
    await page.waitForLoadState("networkidle");

    const { checked, offenders } = await shiftTabUnderNavbar(page, 80);
    expect(checked, "Shift+Tab reached page controls").toBeGreaterThan(5);
    expect(offenders, offenders.join("\n")).toEqual([]);
  });
});

test.describe("Dyslexia Mode pre-hydration envelope unwrap & monospace token", () => {
  test("applies data-font-mode before hydration on reload and remaps monospace chrome and blog prose", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "Desktop Chromium check for computed font families"
    );

    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");

    // Default mode: --font-mono elements resolve to Geist Mono.
    const defaultFonts = await page.evaluate(() => {
      const rootFontMode =
        document.documentElement.getAttribute("data-font-mode");
      const kbd = document.querySelector(".kbd-badge");
      const navMono = document.querySelector("header .font-mono");
      const footerMono = document.querySelector("footer .font-mono");
      return {
        rootFontMode,
        kbd: kbd ? getComputedStyle(kbd).fontFamily : "",
        navMono: navMono ? getComputedStyle(navMono).fontFamily : "",
        footerMono: footerMono ? getComputedStyle(footerMono).fontFamily : "",
      };
    });

    expect(defaultFonts.rootFontMode).toBeNull();
    expect(defaultFonts.navMono.toLowerCase()).toContain("geist");
    expect(defaultFonts.footerMono.toLowerCase()).toContain("geist");
    if (defaultFonts.kbd) {
      expect(defaultFonts.kbd.toLowerCase()).toContain("geist");
    }

    // Enable Dyslexia Mode via the UI control (persists StorageEnvelope via safeStorage).
    const footerToggle = page.getByRole("button", {
      name: /Enable Dyslexia Mode \(OpenDyslexic font\)/i,
    });
    await footerToggle.click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-font-mode",
      "opendyslexic"
    );

    // Record the earliest attribute state observed during document parsing on reload.
    await page.addInitScript(() => {
      const snapshots: Array<string | null> = [];
      (
        window as unknown as { __fontModeSnapshots?: Array<string | null> }
      ).__fontModeSnapshots = snapshots;
      document.addEventListener(
        "DOMContentLoaded",
        () => {
          snapshots.push(
            document.documentElement.getAttribute("data-font-mode")
          );
        },
        { once: true }
      );
    });

    await page.reload({ waitUntil: "domcontentloaded" });

    // Pre-hydration check: inline <head> script must have set data-font-mode before DOMContentLoaded.
    const preHydrationState = await page.evaluate(() => {
      return {
        current: document.documentElement.getAttribute("data-font-mode"),
        snapshots:
          (window as unknown as { __fontModeSnapshots?: Array<string | null> })
            .__fontModeSnapshots ?? [],
      };
    });
    expect(preHydrationState.current).toBe("opendyslexic");
    expect(preHydrationState.snapshots[0]).toBe("opendyslexic");

    // Open PreferencesMenu and verify computed font-family across chrome elements.
    const prefsBtn = page.getByRole("button", {
      name: /Open navigation preferences/i,
    });
    await prefsBtn.click();

    const dyslexicChromeFonts = await page.evaluate(() => {
      const kbd = document.querySelector(".kbd-badge");
      const navMono = document.querySelector("header .font-mono");
      const footerMono = document.querySelector("footer .font-mono");
      const prefsMono = document.querySelector('[role="menu"] .font-mono');
      const specBadge = document.querySelector(".spec-badge");
      const rootMonoToken = getComputedStyle(document.documentElement)
        .getPropertyValue("--font-mono")
        .trim();
      return {
        rootMonoToken,
        kbd: kbd ? getComputedStyle(kbd).fontFamily : "",
        navMono: navMono ? getComputedStyle(navMono).fontFamily : "",
        footerMono: footerMono ? getComputedStyle(footerMono).fontFamily : "",
        prefsMono: prefsMono ? getComputedStyle(prefsMono).fontFamily : "",
        specBadge: specBadge ? getComputedStyle(specBadge).fontFamily : "",
      };
    });

    expect(dyslexicChromeFonts.rootMonoToken.toLowerCase()).toContain(
      "opendyslexic"
    );
    expect(dyslexicChromeFonts.navMono.toLowerCase()).toContain("opendyslexic");
    expect(dyslexicChromeFonts.footerMono.toLowerCase()).toContain(
      "opendyslexic"
    );
    if (dyslexicChromeFonts.kbd) {
      expect(dyslexicChromeFonts.kbd.toLowerCase()).toContain("opendyslexic");
    }
    if (dyslexicChromeFonts.prefsMono) {
      expect(dyslexicChromeFonts.prefsMono.toLowerCase()).toContain(
        "opendyslexic"
      );
    }
    if (dyslexicChromeFonts.specBadge) {
      expect(dyslexicChromeFonts.specBadge.toLowerCase()).toContain(
        "opendyslexic"
      );
    }

    // Verify .blog-prose inline code and pre blocks follow --font-mono in Dyslexia Mode.
    await page.goto("/blog/oxidizemath-when-the-paper-is-part-of-the-build", {
      waitUntil: "domcontentloaded",
    });
    const blogProseFonts = await page.evaluate(() => {
      const inlineCode = document.querySelector(".blog-prose :not(pre) > code");
      const preBlock = document.querySelector(".blog-prose pre");
      return {
        attr: document.documentElement.getAttribute("data-font-mode"),
        inlineCode: inlineCode ? getComputedStyle(inlineCode).fontFamily : "",
        preBlock: preBlock ? getComputedStyle(preBlock).fontFamily : "",
      };
    });
    expect(blogProseFonts.attr).toBe("opendyslexic");
    expect(blogProseFonts.inlineCode.toLowerCase()).toContain("opendyslexic");
    expect(blogProseFonts.preBlock.toLowerCase()).toContain("opendyslexic");

    // Verify expired envelope leaves data-font-mode unset without errors.
    await page.evaluate(() => {
      localStorage.setItem(
        "portfolio-font-mode",
        JSON.stringify({
          value: "opendyslexic",
          lastAccessedAt: Date.now() - 10_000,
          expiresAt: Date.now() - 1_000,
          isExpirable: true,
        })
      );
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    const expiredAttr = await page.evaluate(() =>
      document.documentElement.getAttribute("data-font-mode")
    );
    expect(expiredAttr).toBeNull();
  });
});
