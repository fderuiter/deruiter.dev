import { existsSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PLATFORM_CAPABILITIES,
  platformLiveCoverageLabel,
} from "@/app/platform/capabilities";
import PlatformPage from "@/app/platform/page";
import { PUBLIC_ROUTE_REGISTRY } from "@/lib/public-routes";
import { ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";

describe("Clinical Data Platform hub", () => {
  it("links every shown capability to evidence a visitor can open", () => {
    const publicPaths = new Set<string>(
      PUBLIC_ROUTE_REGISTRY.map((entry) => entry.path)
    );
    expect(
      new Set(PLATFORM_CAPABILITIES.map((capability) => capability.id)).size
    ).toBe(PLATFORM_CAPABILITIES.length);

    for (const capability of PLATFORM_CAPABILITIES) {
      expect(capability.evidence.length, capability.id).toBeGreaterThan(0);
      for (const evidence of capability.evidence) {
        if (evidence.kind === "route") {
          expect(publicPaths.has(evidence.href), evidence.href).toBe(true);
          expect(
            existsSync(
              path.resolve(process.cwd(), `app${evidence.href}/page.tsx`)
            ),
            evidence.href
          ).toBe(true);
        } else {
          expect(evidence.href).toMatch(
            /^https:\/\/github\.com\/fderuiter\/deruiter\.dev\/blob\/main\/adr\//
          );
        }
      }
      // An arcade game or a decision record alone is not a live capability.
      expect(
        capability.evidence.some(
          (evidence) =>
            evidence.kind === "route" && !evidence.href.startsWith("/arcade/")
        ),
        capability.id
      ).toBe(true);
    }
  });

  it("renders the architecture, the live coverage and no planned items", () => {
    const html = renderToStaticMarkup(<PlatformPage />);
    expect(html).toContain("Clinical Data Platform");
    expect(html).toContain("Bronze");
    expect(html).toContain("Semantic");
    expect(html).toContain("Synthetic data for demonstration");
    expect(html).toContain("Designed to these controls");
    expect(html).toContain('href="/crf"');
    expect(html).toContain('href="/study-data"');
    expect(html).toContain(platformLiveCoverageLabel());
    expect(html).not.toContain("ARCHITECTURE IN PROGRESS");
    expect(html).not.toMatch(/planned|upcoming/i);

    // Internal routes use right arrow without target="_blank".
    expect(html).toMatch(
      /href="\/platform\/sql"[^>]*><span>Query workbench \(SQL Workbench\)<\/span><span aria-hidden="true">→<\/span><\/a>/
    );
    expect(html).not.toMatch(/href="\/platform\/sql"[^>]*target="_blank"/);

    expect(html).not.toContain(
      "https://github.com/fderuiter/deruiter.dev/issues/"
    );
    expect(ROUTE_METADATA_CONFIGS.platform.path).toBe("/platform");
  });
});
