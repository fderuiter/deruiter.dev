import { test, expect, type Page } from "@playwright/test";
import { ARCADE_REGISTRY } from "../../lib/arcade/registry";
import { auditAndAssert, saveResult } from "./helpers/axe-audit";
import { shiftTabUnderNavbar } from "./helpers/focus-not-obscured";
import { settleSimulatorStep, waitForVisualSettle } from "./helpers/settle";

test.describe("Continuous Accessibility (a11y) & WCAG 2.2 AA Audit Suite", () => {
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

        // Under prefers-reduced-motion: reduce, MotionConfig disables spatial
        // transforms on the result card and the SVG gauge renders immediately
        // without an 800ms stroke-dashoffset sweep.
        const reducedMotionState = await page.evaluate(() => {
          const resultSection = document.querySelector<HTMLElement>(
            'section[aria-labelledby="simulator-result-heading"]'
          );
          const gaugeCircle = resultSection?.querySelector<SVGCircleElement>(
            'svg circle[stroke="#f59e0b"]'
          );
          return {
            transform: resultSection
              ? window.getComputedStyle(resultSection).transform
              : null,
            strokeDashoffset: gaugeCircle
              ? Number.parseFloat(
                  window.getComputedStyle(gaugeCircle).strokeDashoffset
                )
              : null,
          };
        });
        expect(reducedMotionState.transform).toBe("none");
        expect(reducedMotionState.strokeDashoffset).not.toBeNull();
        expect(reducedMotionState.strokeDashoffset!).toBeLessThanOrEqual(1);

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

    // Under prefers-reduced-motion: reduce, Brain3DViewer must start stationary
    // with AUTOROTATE OFF while still allowing explicit user opt-in.
    const autoRotateBtn = page.getByRole("button", {
      name: /AUTOROTATE (ON|OFF)/i,
    });
    await expect(autoRotateBtn).toBeVisible();
    await expect(autoRotateBtn).toContainText("AUTOROTATE OFF");
    await expect(autoRotateBtn).toHaveAttribute("aria-pressed", "false");

    await autoRotateBtn.click();
    await expect(autoRotateBtn).toContainText("AUTOROTATE ON");
    await expect(autoRotateBtn).toHaveAttribute("aria-pressed", "true");

    await autoRotateBtn.click();
    await expect(autoRotateBtn).toContainText("AUTOROTATE OFF");
    await expect(autoRotateBtn).toHaveAttribute("aria-pressed", "false");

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

  for (const game of ARCADE_REGISTRY) {
    test(`Audit: Arcade Game - ${game.name}`, async ({ page }, testInfo) => {
      test.slow();
      await page.goto(game.route, { waitUntil: "load" });
      await expect(page.locator("main h1").first()).toBeVisible();

      const launchBtn = page.getByRole("button", { name: /Launch Cabinet/i });
      if (
        (await launchBtn.count()) > 0 &&
        (await launchBtn.first().isVisible())
      ) {
        await expect(async () => {
          if (await launchBtn.first().isVisible()) {
            await launchBtn.first().click();
          }
          await expect(launchBtn).toHaveCount(0, { timeout: 2000 });
        }).toPass({ timeout: 20000 });
        await expect(
          page.locator('canvas, button[aria-label*="Fullscreen"]').first()
        ).toBeVisible({ timeout: 15000 });
      }

      await waitForVisualSettle(page);
      await auditAndAssert(page, testInfo, `Arcade Game: ${game.name}`);
    });
  }
});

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

  const REPRESENTATIVE_TEMPLATES = [
    { name: "Homepage", route: "/", minChecked: 5 },
    { name: "Platform hub", route: "/platform", minChecked: 5 },
    { name: "Clinical overview", route: "/clinical", minChecked: 5 },
    { name: "Blog index", route: "/blog", minChecked: 5 },
    { name: "Contact page", route: "/contact", minChecked: 3 },
    {
      name: "Long case study page",
      route: "/case-studies/clinical-data-mapper",
      minChecked: 5,
    },
  ] as const;

  for (const template of REPRESENTATIVE_TEMPLATES) {
    test(`${template.name} at 1280`, async ({ page }) => {
      await page.goto(template.route, { waitUntil: "load" });
      await expect(page.locator("main h1").first()).toBeVisible();
      await waitForVisualSettle(page);

      const { checked, offenders } = await shiftTabUnderNavbar(page, 80);
      expect(checked, "Shift+Tab reached page controls").toBeGreaterThanOrEqual(
        template.minChecked
      );
      expect(offenders, offenders.join("\n")).toEqual([]);
    });
  }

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
      name: /Dyslexia Mode — Enable OpenDyslexic font/i,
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
      const prose = document.querySelector(".blog-prose");
      if (!prose) {
        return {
          attr: document.documentElement.getAttribute("data-font-mode"),
          inlineCode: "",
          preBlock: "",
        };
      }
      let inlineCode = prose.querySelector(":not(pre) > code");
      let preBlock = prose.querySelector("pre");
      const mounted: Element[] = [];
      if (!inlineCode) {
        const p = document.createElement("p");
        const code = document.createElement("code");
        code.textContent = "probe";
        p.appendChild(code);
        prose.appendChild(p);
        mounted.push(p);
        inlineCode = code;
      }
      if (!preBlock) {
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        code.textContent = "probe";
        pre.appendChild(code);
        prose.appendChild(pre);
        mounted.push(pre);
        preBlock = pre;
      }
      const result = {
        attr: document.documentElement.getAttribute("data-font-mode"),
        inlineCode: getComputedStyle(inlineCode).fontFamily,
        preBlock: getComputedStyle(preBlock).fontFamily,
      };
      for (const el of mounted) el.remove();
      return result;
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

  test("Audit: Global Navigation Overlays WCAG 2.2 AA (SC 2.4.11, 2.4.3, 1.4.13, 2.5.3)", async ({
    page,
  }) => {
    const viewportWidth = page.viewportSize()?.width ?? 1280;
    await page.goto("/", { waitUntil: "load" });
    await page.waitForFunction(
      () => typeof window.__openSearch === "function",
      { timeout: 15000 }
    );

    // 1. CommandPalette keyboard scroll visibility (SC 2.4.11)
    await page.evaluate(() => window.__openSearch?.());
    const combobox = page.locator('[role="combobox"]');
    await expect(combobox).toBeVisible();
    await combobox.focus();

    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("ArrowDown");
    }
    const boundsDown = await page.evaluate(() => {
      const list = document.getElementById("palette-results-list");
      const activeId = document
        .querySelector('[role="combobox"]')
        ?.getAttribute("aria-activedescendant");
      const active = activeId ? document.getElementById(activeId) : null;
      if (!list || !active) return null;
      const lr = list.getBoundingClientRect();
      const ar = active.getBoundingClientRect();
      return {
        listTop: lr.top,
        listBottom: lr.bottom,
        itemTop: ar.top,
        itemBottom: ar.bottom,
      };
    });
    expect(boundsDown).not.toBeNull();
    expect(boundsDown!.itemTop).toBeGreaterThanOrEqual(boundsDown!.listTop - 1);
    expect(boundsDown!.itemBottom).toBeLessThanOrEqual(
      boundsDown!.listBottom + 1
    );

    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("ArrowUp");
    }
    const boundsUp = await page.evaluate(() => {
      const list = document.getElementById("palette-results-list");
      const activeId = document
        .querySelector('[role="combobox"]')
        ?.getAttribute("aria-activedescendant");
      const active = activeId ? document.getElementById(activeId) : null;
      if (!list || !active) return null;
      const lr = list.getBoundingClientRect();
      const ar = active.getBoundingClientRect();
      return {
        listTop: lr.top,
        listBottom: lr.bottom,
        itemTop: ar.top,
        itemBottom: ar.bottom,
      };
    });
    expect(boundsUp).not.toBeNull();
    expect(boundsUp!.itemTop).toBeGreaterThanOrEqual(boundsUp!.listTop - 1);
    expect(boundsUp!.itemBottom).toBeLessThanOrEqual(boundsUp!.listBottom + 1);

    await page.keyboard.press("Escape");
    await expect(combobox).not.toBeVisible();

    // 2. Footer Dyslexia Label in Name (SC 2.5.3)
    const footerDyslexia = page.getByRole("button", {
      name: /Dyslexia Mode — Enable OpenDyslexic font/i,
    });
    await footerDyslexia.scrollIntoViewIfNeeded();
    await footerDyslexia.click();
    await expect(
      page.getByRole("button", {
        name: /Dyslexia: ON — Disable OpenDyslexic font/i,
      })
    ).toBeVisible();
    // Toggle back off so subsequent checks see clean state
    await page
      .getByRole("button", {
        name: /Dyslexia: ON — Disable OpenDyslexic font/i,
      })
      .click();

    if (viewportWidth >= 1280) {
      // 3. Desktop PreferencesMenu Tab order, layered Escape (SC 1.4.13 / 2.4.3), and Label in Name (SC 2.5.3)
      const prefsTrigger = page.getByRole("button", {
        name: /Open navigation preferences/i,
      });
      await expect(async () => {
        await prefsTrigger.focus();
        await prefsTrigger.click();
        await expect(page.locator("#navigation-preferences")).toBeVisible({
          timeout: 3000,
        });
      }).toPass({ timeout: 15000 });

      await page.keyboard.press("Tab");
      const storyBtn = page
        .locator("#navigation-preferences")
        .getByRole("button", { name: "STORY" });
      await expect(storyBtn).toBeFocused();

      // First Escape closes only the tooltip; menu stays open and focus stays on STORY
      await page.keyboard.press("Escape");
      await expect(page.locator("#navigation-preferences")).toBeVisible();
      await expect(storyBtn).toBeFocused();

      // Second Escape closes PreferencesMenu and returns focus to trigger
      await page.keyboard.press("Escape");
      await expect(page.locator("#navigation-preferences")).toHaveCount(0);
      await expect(prefsTrigger).toBeFocused();
    } else {
      // 4. Mobile drawer inert background isolation + close button + focus restoration (SC 2.4.3)
      const openBtn = page.getByRole("button", {
        name: "Open navigation menu",
      });
      await expect(async () => {
        await openBtn.click();
        await expect(page.locator("#mobile-navigation")).toBeVisible({
          timeout: 3000,
        });
      }).toPass({ timeout: 15000 });

      const inertWhileOpen = await page.evaluate(() => {
        const header = document.querySelector("header");
        const main = document.getElementById("main-content");
        const footer = document.querySelector("footer");
        return {
          headerInert: header?.inert ?? false,
          headerHidden: header?.getAttribute("aria-hidden"),
          mainInert: main?.inert ?? false,
          mainHidden: main?.getAttribute("aria-hidden"),
          footerInert: footer?.inert ?? false,
          footerHidden: footer?.getAttribute("aria-hidden"),
        };
      });
      expect(inertWhileOpen).toEqual({
        headerInert: true,
        headerHidden: "true",
        mainInert: true,
        mainHidden: "true",
        footerInert: true,
        footerHidden: "true",
      });

      const closeBtn = page
        .locator("#mobile-navigation")
        .getByRole("button", { name: "Close navigation menu" });
      await expect(closeBtn).toBeVisible();
      await closeBtn.click();

      await expect(page.locator("#mobile-navigation")).toHaveCount(0);
      const inertAfterClose = await page.evaluate(() => {
        const header = document.querySelector("header");
        const main = document.getElementById("main-content");
        const footer = document.querySelector("footer");
        return {
          headerInert: header?.inert ?? false,
          headerHidden: header?.getAttribute("aria-hidden"),
          mainInert: main?.inert ?? false,
          mainHidden: main?.getAttribute("aria-hidden"),
          footerInert: footer?.inert ?? false,
          footerHidden: footer?.getAttribute("aria-hidden"),
        };
      });
      expect(inertAfterClose).toEqual({
        headerInert: false,
        headerHidden: null,
        mainInert: false,
        mainHidden: null,
        footerInert: false,
        footerHidden: null,
      });
      await expect(openBtn).toBeFocused();
    }
  });
});

test.describe("Live Regions, Post-Commit Form Error Focus & Telemetry Muting", () => {
  test("Audit: Live Regions, Post-Commit Form Error Focus & LaserLoon Telemetry Muting", async ({
    page,
  }, testInfo) => {
    // 1. ContactForm post-commit invalid-field focus + aria-describedby
    await page.goto("/contact", { waitUntil: "domcontentloaded" });
    const submitBtn = page.getByRole("button", { name: /Send Message/i });
    await expect(submitBtn).toBeVisible();

    const nameInput = page.locator("#contact_name");
    await nameInput.evaluate((el) => {
      const win = window as unknown as {
        __contactFocusSnapshot?: {
          ariaInvalid: string | null;
          ariaDescribedBy: string | null;
        };
      };
      el.addEventListener(
        "focus",
        () => {
          win.__contactFocusSnapshot = {
            ariaInvalid: el.getAttribute("aria-invalid"),
            ariaDescribedBy: el.getAttribute("aria-describedby"),
          };
        },
        { once: true }
      );
    });

    await submitBtn.click();
    await expect(nameInput).toBeFocused();
    const focusSnapshot = await page.evaluate(
      () =>
        (
          window as unknown as {
            __contactFocusSnapshot?: {
              ariaInvalid: string | null;
              ariaDescribedBy: string | null;
            };
          }
        ).__contactFocusSnapshot
    );
    expect(focusSnapshot).toEqual({
      ariaInvalid: "true",
      ariaDescribedBy: "name_error",
    });
    await auditAndAssert(page, testInfo, "ContactForm Validation Error State");

    // 2. CommandPalette persistent in-dialog StatusRegion (not blocked by inert root)
    await page.waitForFunction(
      () => typeof window.__openSearch === "function",
      {
        timeout: 15000,
      }
    );
    await page.evaluate(() => {
      window.__openSearch?.();
    });
    const dialog = page.getByRole("dialog", { name: "Command Palette" });
    await expect(dialog).toBeVisible();
    const statusRegion = dialog.getByTestId("command-palette-status");
    await expect(statusRegion).toHaveAttribute("role", "status");
    await expect(statusRegion).toHaveAttribute("aria-live", "polite");

    const combobox = dialog.getByRole("combobox");
    await combobox.fill("zzzz-no-match-999");
    await expect(statusRegion).toContainText(
      'No outcomes match "zzzz-no-match-999".'
    );
    await combobox.fill("schedule");
    await expect(statusRegion).toContainText(/search results? for "schedule"/);
    await auditAndAssert(
      page,
      testInfo,
      "CommandPalette In-Dialog Live Region"
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // 3. Schedule page persistent agenda summary StatusRegion
    await page.goto("/schedule", { waitUntil: "domcontentloaded" });
    const agendaStatus = page
      .locator('[role="status"]')
      .filter({ hasText: "Agenda Summary" })
      .first();
    await expect(agendaStatus).toBeVisible();
    await expect(agendaStatus).toHaveAttribute("aria-live", "polite");
    await auditAndAssert(page, testInfo, "Schedule Agenda Live Region");

    // 4. LaserLoon telemetry <output> nodes stay muted with aria-live="off"
    await page.goto("/arcade/laser-loon", { waitUntil: "domcontentloaded" });
    const launchBtn = page.getByRole("button", { name: /Launch Cabinet/i });
    if (await launchBtn.isVisible()) {
      await expect(async () => {
        await launchBtn.click();
        await expect(page.locator("output").first()).toBeAttached({
          timeout: 3000,
        });
      }).toPass({ timeout: 15000 });
    }
    const outputStates = await page.evaluate(() =>
      Array.from(document.querySelectorAll("output")).map((el) => ({
        htmlFor: el.getAttribute("for"),
        ariaLive: el.getAttribute("aria-live"),
      }))
    );
    expect(outputStates.length).toBeGreaterThanOrEqual(9);
    for (const item of outputStates) {
      expect(item.ariaLive).toBe("off");
    }
  });
});

test.describe("SkipToContent 320px Reflow (WCAG 2.2 SC 1.4.10)", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("keeps both focused SkipToContent controls inside a 320px viewport with zero horizontal overflow", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "Desktop Chromium check for 320px keyboard reflow"
    );

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("main h1").first()).toBeVisible({
      timeout: 15000,
    });

    const dyslexiaBtn = page.getByRole("button", {
      name: /Dyslexia Font/i,
    });
    const skipLink = page.getByRole("link", {
      name: "Skip to main content",
    });

    await page.keyboard.press("Tab");
    await expect(dyslexiaBtn).toBeFocused();
    await expect(dyslexiaBtn).toBeVisible();

    const dyslexiaBox = await dyslexiaBtn.boundingBox();
    expect(dyslexiaBox).not.toBeNull();
    expect(dyslexiaBox!.x).toBeGreaterThanOrEqual(0);
    expect(dyslexiaBox!.x + dyslexiaBox!.width).toBeLessThanOrEqual(320);

    const overflowAfterFirstTab = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(overflowAfterFirstTab).toBeLessThanOrEqual(320);

    await page.keyboard.press("Tab");
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeVisible();

    const skipBox = await skipLink.boundingBox();
    expect(skipBox).not.toBeNull();
    expect(skipBox!.x).toBeGreaterThanOrEqual(0);
    expect(skipBox!.x + skipBox!.width).toBeLessThanOrEqual(320);

    const overflowAfterSecondTab = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(overflowAfterSecondTab).toBeLessThanOrEqual(320);
  });
});
