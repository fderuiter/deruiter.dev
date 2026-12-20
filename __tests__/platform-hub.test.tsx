import { existsSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PLATFORM_CAPABILITIES,
  capabilityStatus,
  platformLiveCoverageLabel,
} from "@/app/platform/capabilities";
import PlatformPage from "@/app/platform/page";
import { PUBLIC_ROUTE_REGISTRY } from "@/lib/public-routes";
import { ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";

describe("Clinical Data Platform hub", () => {
  it("maps all thirteen ADR 0066 capabilities to reachable evidence", () => {
    const publicPaths = new Set<string>(
      PUBLIC_ROUTE_REGISTRY.map((entry) => entry.path)
    );
    expect(PLATFORM_CAPABILITIES).toHaveLength(13);
    expect(
      new Set(PLATFORM_CAPABILITIES.map((capability) => capability.id)).size
    ).toBe(13);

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
        } else if (evidence.kind === "artifact") {
          expect(evidence.href).toMatch(
            /^https:\/\/github\.com\/fderuiter\/deruiter\.dev\/blob\/main\/adr\//
          );
        } else {
          expect(evidence.kind).toBe("planned");
          expect(evidence.label).toMatch(/^Planned: /);
        }
      }
      expect(capabilityStatus(capability)).toBe(
        capability.evidence.some(
          (evidence) =>
            evidence.kind === "route" && !evidence.href.startsWith("/arcade/")
        )
          ? "Live demo"
          : "In progress"
      );
    }
  });

  it("never counts an arcade game as live control evidence and labels it as an Arcade game", () => {
    const regulations = PLATFORM_CAPABILITIES.find(
      (capability) => capability.id === "regulations"
    );
    if (!regulations) throw new Error("regulations capability missing");
    const arcadeLink = regulations.evidence.find(
      (link) => link.kind === "route" && link.href.startsWith("/arcade/")
    );
    expect(arcadeLink).toBeDefined();
    expect(arcadeLink?.label).toContain("Arcade game");
    expect(capabilityStatus(regulations)).toBe("In progress");
  });

  it("renders the architecture, dynamic live coverage, split sections, and planned status badges", () => {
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
    expect(html).toContain("Clinical Trial Chaos (Arcade game)");
    expect(html).toContain("Upcoming capabilities in active design");

    const liveIdx = html.indexOf("Live capabilities");
    const plannedIdx = html.indexOf("Planned capabilities");
    expect(liveIdx).toBeGreaterThan(-1);
    expect(plannedIdx).toBeGreaterThan(liveIdx);

    // Internal routes use right arrow without target="_blank".
    expect(html).toMatch(
      /href="\/platform\/sql"[^>]*><span>Query workbench \(SQL Workbench\)<\/span><span aria-hidden="true">→<\/span><\/a>/
    );
    expect(html).not.toMatch(/href="\/platform\/sql"[^>]*target="_blank"/);

    // Planned capabilities render as non-clickable plain-language status badges with zero GitHub issue links.
    expect(html).not.toContain(
      "https://github.com/fderuiter/deruiter.dev/issues/"
    );
    expect(html).toContain(">Planned: Warehouse</span>");
    expect(html).toContain(">Planned: Controls matrix</span>");
    expect(ROUTE_METADATA_CONFIGS.platform.path).toBe("/platform");
  });
});
