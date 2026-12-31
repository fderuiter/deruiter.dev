import { expect, test } from "@playwright/test";
import { waitForAnimationFrames } from "./helpers/settle";

const TRUSTED_TYPES_ROUTES = [
  "/",
  "/arcade/laser-loon",
  "/clinical/pipeline-simulator",
  "/study-data",
  "/platform/sql",
  "/neuro",
  "/case-studies",
] as const;

interface CspViolationRecord {
  effectiveDirective: string;
  violatedDirective: string;
  blockedURI: string;
  sample: string;
  sourceFile: string;
}

test.describe("Enforced Trusted Types CSP across interactive routes", () => {
  test("telemetry uses supported scripts without breaking homepage hydration", async ({
    page,
  }) => {
    const scriptPaths = [
      "/_vercel/insights/script.js",
      "/_vercel/speed-insights/script.js",
    ];
    for (const path of scriptPaths) {
      // Local candidate builds do not run Vercel's telemetry handlers.
      await page.route(`**${path}`, (route) =>
        route.fulfill({ contentType: "application/javascript", body: "" })
      );
    }

    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["content-security-policy"]).toContain(
      "require-trusted-types-for 'script'"
    );
    for (const path of scriptPaths) {
      await expect(page.locator(`head script[src="${path}"]`)).toHaveCount(1);
    }
    await expect(page.locator("#main-content article").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Something went wrong." })
    ).toHaveCount(0);
  });

  for (const route of TRUSTED_TYPES_ROUTES) {
    test(`serves enforced Trusted Types with zero violations on ${route}`, async ({
      page,
    }) => {
      const trustedTypesConsoleErrors: string[] = [];
      const pageErrors: string[] = [];

      await page.addInitScript(() => {
        const violations: CspViolationRecord[] = [];
        (
          window as unknown as { __cspViolations?: CspViolationRecord[] }
        ).__cspViolations = violations;
        document.addEventListener("securitypolicyviolation", (event) => {
          violations.push({
            effectiveDirective: event.effectiveDirective,
            violatedDirective: event.violatedDirective,
            blockedURI: event.blockedURI,
            sample: event.sample,
            sourceFile: event.sourceFile,
          });
        });
      });

      page.on("console", (message) => {
        if (message.type() === "error") {
          const text = message.text();
          if (/trusted\s*types|trustedhtml|trustedscript/i.test(text)) {
            trustedTypesConsoleErrors.push(text);
          }
        }
      });

      page.on("pageerror", (error) => {
        if (/trusted\s*types|trustedhtml|trustedscript/i.test(error.message)) {
          pageErrors.push(error.message);
        }
      });

      const response = await page.goto(route, {
        waitUntil: "domcontentloaded",
      });
      expect(response).not.toBeNull();
      expect(response!.status()).toBeLessThan(400);

      const csp = response!.headers()["content-security-policy"] ?? "";
      expect(csp).toContain("require-trusted-types-for 'script'");
      expect(csp).toContain("trusted-types");
      expect(csp).toContain("dompurify");
      expect(csp).toContain("portfolio-html");
      expect(csp).toContain("portfolio-mermaid");
      expect(csp).toContain("portfolio-script-url");
      expect(
        response!.headers()["content-security-policy-report-only"]
      ).toBeUndefined();

      // Wait for client hydration, telemetry scripts, and async effects to settle.
      await page.waitForLoadState("networkidle");
      await waitForAnimationFrames(page, 10);

      const violations = await page.evaluate(
        () =>
          (window as unknown as { __cspViolations?: CspViolationRecord[] })
            .__cspViolations ?? []
      );

      expect(
        trustedTypesConsoleErrors,
        `Trusted Types console errors on ${route}`
      ).toEqual([]);
      expect(pageErrors, `Trusted Types page errors on ${route}`).toEqual([]);
      expect(violations, `securitypolicyviolation events on ${route}`).toEqual(
        []
      );
    });
  }

  test("mounts CRFStudioContainer past CRFStudioSkeleton on /crf with zero Trusted Types violations", async ({
    page,
  }) => {
    const trustedTypesErrors: string[] = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /trusted\s*types|trustedhtml|trustedscript/i.test(message.text())
      ) {
        trustedTypesErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => {
      if (/trusted\s*types|trustedhtml|trustedscript/i.test(error.message)) {
        trustedTypesErrors.push(error.message);
      }
    });

    const response = await page.goto("/crf", {
      waitUntil: "domcontentloaded",
    });
    expect(response).not.toBeNull();
    expect(response!.status()).toBeLessThan(400);
    expect(response!.headers()["content-security-policy"] ?? "").toContain(
      "require-trusted-types-for 'script'"
    );

    await expect(page.getByTestId("crf-studio-skeleton")).toBeHidden({
      timeout: 30_000,
    });
    await waitForAnimationFrames(page, 6);
    expect(trustedTypesErrors).toEqual([]);
  });

  test("opens global CommandPalette dynamically with zero Trusted Types violations", async ({
    page,
  }) => {
    const trustedTypesErrors: string[] = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /trusted\s*types|trustedhtml|trustedscript/i.test(message.text())
      ) {
        trustedTypesErrors.push(message.text());
      }
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 6);

    await page.keyboard.press("Control+k");
    await expect(
      page.getByRole("dialog", { name: "Command Palette" })
    ).toBeVisible({ timeout: 15_000 });
    expect(trustedTypesErrors).toEqual([]);
  });

  test("starts SQL engine and enables Run on /platform/sql with zero Trusted Types violations", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const trustedTypesErrors: string[] = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /trusted\s*types|trustedhtml|trustedscript/i.test(message.text())
      ) {
        trustedTypesErrors.push(message.text());
      }
    });

    await page.goto("/platform/sql", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle");

    const startButton = page.getByRole("button", { name: "Start SQL engine" });
    await expect(startButton).toBeVisible({ timeout: 15_000 });
    await startButton.click();

    const runButton = page.getByRole("button", { name: /^Run$/i });
    await expect(runButton).toBeEnabled({ timeout: 60_000 });

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/Uncaught TypeError|TrustedScriptURL/i);
    expect(trustedTypesErrors).toEqual([]);
  });

  test("renders /study-data with zero raw Uncaught TypeError or TrustedScriptURL text", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/study-data", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle");
    await waitForAnimationFrames(page, 10);

    // Wait for the initial synthetic run to finish or settle.
    await expect(page.getByText(/Run \d+:/i)).toBeVisible({
      timeout: 45_000,
    });

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/Uncaught TypeError|TrustedScriptURL/i);
  });

  for (const { route, expectedHeading } of [
    { route: "/blog/does-not-exist", expectedHeading: "Blog post not found." },
    {
      route: "/case-studies/does-not-exist",
      expectedHeading: "Case study not found.",
    },
  ] as const) {
    test(`renders segment 404 boundary cleanly on ${route} under enforced Trusted Types`, async ({
      page,
    }) => {
      const trustedTypesConsoleErrors: string[] = [];
      const pageErrors: string[] = [];

      await page.addInitScript(() => {
        const violations: CspViolationRecord[] = [];
        (
          window as unknown as { __cspViolations?: CspViolationRecord[] }
        ).__cspViolations = violations;
        document.addEventListener("securitypolicyviolation", (event) => {
          violations.push({
            effectiveDirective: event.effectiveDirective,
            violatedDirective: event.violatedDirective,
            blockedURI: event.blockedURI,
            sample: event.sample,
            sourceFile: event.sourceFile,
          });
        });
      });

      page.on("console", (message) => {
        if (message.type() === "error") {
          const text = message.text();
          if (/trusted\s*types|trustedhtml|trustedscript/i.test(text)) {
            trustedTypesConsoleErrors.push(text);
          }
        }
      });

      page.on("pageerror", (error) => {
        pageErrors.push(error.message);
      });

      const response = await page.goto(route, {
        waitUntil: "domcontentloaded",
      });
      expect(response).not.toBeNull();
      expect(response!.status()).toBe(404);
      expect(response!.headers()["content-security-policy"] ?? "").toContain(
        "require-trusted-types-for 'script'"
      );

      await page.waitForLoadState("load");
      await waitForAnimationFrames(page, 10);

      await expect(
        page.getByRole("heading", { name: expectedHeading })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Something went wrong." })
      ).toHaveCount(0);

      const violations = await page.evaluate(
        () =>
          (window as unknown as { __cspViolations?: CspViolationRecord[] })
            .__cspViolations ?? []
      );

      expect(
        trustedTypesConsoleErrors,
        `Trusted Types console errors on ${route}`
      ).toEqual([]);
      expect(pageErrors, `page errors on ${route}`).toEqual([]);
      expect(violations, `securitypolicyviolation events on ${route}`).toEqual(
        []
      );
    });
  }
});
