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
});
