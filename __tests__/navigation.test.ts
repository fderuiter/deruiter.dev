// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PLATFORM_TOOL_ITEMS,
  PRIMARY_NAV,
  SITE_NAV_TAXONOMY,
  filterNavItems,
  getAllNavHrefs,
  getAllNavItems,
  getAllTaxonomyHrefs,
  getAllTaxonomyItems,
  getNavGroup,
  getNavGroupForHref,
  getNavHref,
  getPrimaryNavLinkCount,
  getTaxonomyNavGroup,
  isNavGroupActive,
  isNavMenu,
} from "@/lib/navigation";
import { ARCADE_GAME_ROUTES, ARCADE_REGISTRY } from "@/lib/arcade";
import { CLINICAL_JOURNEY } from "@/lib/clinical-journey";
import { MERCH_STORE_STATUS } from "@/lib/merch-data";
import { PUBLIC_ROUTE_REGISTRY } from "@/lib/public-routes";
import nextConfig from "../next.config";

// Pages that are reached through something other than a menu entry.
// The wordmark links home, and the offline page is a service worker fallback.
const NOT_NAVIGATION = new Set(["/", "/offline"]);

describe("navigation structure (#1842, #2952)", () => {
  it("has exactly the six top bar items, in order", () => {
    expect(PRIMARY_NAV.map((g) => g.label)).toEqual([
      "Clinical",
      "Labs",
      "Arcade",
      "Writing",
      "About",
      "Contact",
    ]);
  });

  it("makes every item a menu except Contact", () => {
    expect(PRIMARY_NAV.filter(isNavMenu).map((g) => g.id)).toEqual([
      "clinical",
      "labs",
      "arcade",
      "writing",
      "about",
    ]);
  });

  it("curates PRIMARY_NAV to 24 links or fewer and excludes platform sub-tools, clinical-chaos, wedding, and unlaunched merch", () => {
    expect(getPrimaryNavLinkCount()).toBeLessThanOrEqual(24);
    const curatedHrefs = new Set(getAllNavHrefs());
    const clinicalHrefs = getNavGroup("clinical").sections.flatMap((s) =>
      s.items.map((i) => i.href)
    );
    expect(clinicalHrefs).toContain("/platform");
    expect(clinicalHrefs.some((href) => href.startsWith("/platform/"))).toBe(
      false
    );
    expect(clinicalHrefs).not.toContain("/arcade/clinical-chaos");
    expect(curatedHrefs.has("/wedding")).toBe(false);
    if (MERCH_STORE_STATUS !== "live") {
      expect(curatedHrefs.has("/merch")).toBe(false);
    }
  });

  it("lists games only under Arcade in the full route taxonomy, matching the hub registry", () => {
    const hrefs = getTaxonomyNavGroup("arcade")
      .sections.flatMap((s) => s.items)
      .map((i) => i.href);
    expect(hrefs[0]).toBe("/arcade");
    // Meme Vault is listed under Labs, not Arcade (#3151).
    expect(hrefs.slice(1).sort()).toEqual([...ARCADE_GAME_ROUTES].sort());
    expect(hrefs).not.toContain("/arcade/meme-vault");
    expect(hrefs).not.toContain("/merch");
    expect(hrefs).not.toContain("/clinical/pipeline-simulator");
  });

  it("lists the clinical journey's pages in journey order in curated nav and keeps platform tools in the full taxonomy", () => {
    const [journey, evidence] = getNavGroup("clinical").sections;
    const pages = CLINICAL_JOURNEY.filter(
      (step) => !step.href.startsWith("/case-studies/")
    );
    expect(journey.items.map((i) => i.href)).toEqual(pages.map((s) => s.href));
    expect(journey.items.map((i) => i.title)).toEqual(
      pages.map((s) => s.title)
    );
    expect(journey.items.map((i) => i.step)).toEqual([1, 2, 3, 4, 5]);
    expect(journey.items[0]?.href).toBe("/study-studio");
    expect(journey.items[0]?.subtitle.toLowerCase()).not.toContain(
      "in development"
    );
    expect(evidence.label).toBe("Evidence");
    expect(evidence.items.map((i) => i.href)).toEqual([
      "/clinical/standards",
      "/clinical/ai-governance",
    ]);

    const tools = getTaxonomyNavGroup("clinical").sections.find(
      (s) => s.id === "platform-tools"
    );
    expect(tools?.label).toBe("Platform tools");
    expect(tools?.items).toEqual(PLATFORM_TOOL_ITEMS);
    expect(tools?.items.every((i) => i.href.startsWith("/platform/"))).toBe(
      true
    );
  });

  it("keeps Clinical Trial Chaos under Clinical in the full route taxonomy (#3153)", () => {
    const practice = getTaxonomyNavGroup("clinical").sections.find(
      (s) => s.id === "practice"
    );
    expect(practice?.items.map((i) => i.href)).toEqual([
      "/arcade/clinical-chaos",
    ]);
    const everywhere = getAllTaxonomyItems().map((i) => i.href);
    expect(
      everywhere.filter((href) => href === "/arcade/clinical-chaos")
    ).toHaveLength(1);
    expect(getNavGroupForHref("/arcade/clinical-chaos")?.id).toBe("clinical");
  });

  it("puts the studios and non-clinical simulators under Labs", () => {
    expect(
      getNavGroup("labs").sections.flatMap((s) => s.items.map((i) => i.href))
    ).toEqual(["/proof", "/neuro", "/simulator", "/patrol"]);
    expect(
      getTaxonomyNavGroup("labs").sections.flatMap((s) =>
        s.items.map((i) => i.href)
      )
    ).toEqual([
      "/proof",
      "/neuro",
      "/simulator",
      "/patrol",
      "/arcade/garmin-watch",
      "/arcade/meme-vault",
    ]);
  });

  it("lists each registry Labs game once, under Labs only in the full route taxonomy (#3150)", () => {
    const labsGames = ARCADE_REGISTRY.filter(
      (game) => game.listing === "labs"
    ).map((game) => game.route);
    expect(labsGames).toEqual(["/arcade/garmin-watch", "/arcade/meme-vault"]);
    const everywhere = getAllTaxonomyItems().map((i) => i.href);
    for (const route of labsGames) {
      expect(everywhere.filter((href) => href === route)).toHaveLength(1);
      expect(getNavGroupForHref(route)?.id).toBe("labs");
    }
  });

  it("gives Clinical and Labs an overview page of their own", () => {
    for (const id of ["clinical", "labs"] as const) {
      const group = getNavGroup(id);
      expect(group.overviewLabel).toBeTruthy();
      expect(
        PUBLIC_ROUTE_REGISTRY.map((r) => r.path),
        group.href
      ).toContain(group.href);
    }
  });

  it("groups Blog and Case Studies under Writing, with featured write-ups in the full taxonomy", () => {
    const curatedHrefs = getNavGroup("writing").sections.flatMap((s) =>
      s.items.map((i) => i.href)
    );
    expect(curatedHrefs).toEqual(["/blog", "/case-studies"]);

    const taxonomyHrefs = getTaxonomyNavGroup("writing").sections.flatMap((s) =>
      s.items.map((i) => i.href)
    );
    expect(taxonomyHrefs).toEqual([
      "/blog",
      "/case-studies",
      "/work/laser-loon",
      "/case-studies/designing-for-my-brother",
    ]);
    expect(getNavGroup("writing").noBreadcrumb).toBe(true);
  });

  it("puts the curated site pages under About and retains archive/store entries in the full taxonomy", () => {
    const curatedItems = getNavGroup("about").sections[0].items;
    const curatedById = Object.fromEntries(curatedItems.map((i) => [i.id, i]));
    expect(curatedById.stack.href).toBe("/stack");
    expect(curatedById.credits.href).toBe("/acknowledgments");
    expect(curatedById.schedule.href).toBe("/schedule");
    expect(curatedById.wedding).toBeUndefined();
    if (MERCH_STORE_STATUS !== "live") {
      expect(curatedById.merch).toBeUndefined();
    }

    const taxonomyItems = getTaxonomyNavGroup("about").sections[0].items;
    const byId = Object.fromEntries(taxonomyItems.map((i) => [i.id, i]));
    expect(byId.wedding.href).toBe("/wedding");
    expect(byId.merch.href).toBe("/merch");
    expect(byId.github.external).toBe(true);
    expect(byId.github.href.startsWith("https://")).toBe(true);
  });

  it("keeps primary hubs reachable in two clicks: bar, then menu", () => {
    for (const group of PRIMARY_NAV) {
      if (isNavMenu(group)) {
        expect(getAllNavItems().length).toBeGreaterThan(0);
      }
    }
    const reachable = new Set(getAllNavHrefs());
    for (const href of [
      "/clinical",
      "/study-studio",
      "/crf",
      "/clinical/pipeline-simulator",
      "/study-data",
      "/platform",
      "/labs",
      "/arcade",
      "/blog",
      "/case-studies",
      "/schedule",
      "/stack",
      "/acknowledgments",
      "/contact",
    ]) {
      expect(reachable.has(href), href).toBe(true);
    }
  });

  it("gives unique ids and hrefs to menu items in both curated nav and full taxonomy", () => {
    for (const items of [getAllNavItems(), getAllTaxonomyItems()]) {
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
      expect(new Set(items.map((i) => i.href)).size).toBe(items.length);
    }
  });

  it("hides items by reading mode and swaps phone variants", () => {
    const sims = getNavGroup("labs").sections[0].items;
    expect(
      filterNavItems(sims, "behind-the-scenes").map((i) => i.href)
    ).toEqual(["/proof", "/neuro", "/patrol"]);
    expect(filterNavItems(sims, "professional")).toHaveLength(sims.length);
    const patrol = sims.find((i) => i.id === "patrol-shift")!;
    expect(getNavHref(patrol, "mobile")).toBe("/m/patrol");
    expect(getNavHref(patrol, "desktop")).toBe("/patrol");
  });

  it("marks the right group current", () => {
    const current = (p: string) =>
      PRIMARY_NAV.filter((g) => isNavGroupActive(g, p)).map((g) => g.id);
    expect(current("/arcade/study-director")).toEqual(["arcade"]);
    expect(current("/arcade/meme-vault")).toEqual(["labs"]);
    expect(current("/arcade/clinical-chaos")).toEqual(["clinical"]);
    expect(current("/merch")).toEqual(["about"]);
    expect(current("/wedding")).toEqual(["about"]);
    expect(current("/clinical/pipeline-simulator")).toEqual(["clinical"]);
    expect(current("/clinical/ai-governance")).toEqual(["clinical"]);
    expect(current("/platform/portfolio")).toEqual(["clinical"]);
    expect(current("/clinical")).toEqual(["clinical"]);
    expect(current("/m/crf")).toEqual(["clinical"]);
    expect(current("/patrol")).toEqual(["labs"]);
    expect(current("/labs")).toEqual(["labs"]);
    expect(current("/stack")).toEqual(["about"]);
    expect(current("/case-studies/equipose-randomization")).toEqual([
      "writing",
    ]);
    expect(current("/work/laser-loon")).toEqual(["writing"]);
    expect(current("/blog/some-post")).toEqual(["writing"]);
    expect(current("/contact")).toEqual(["contact"]);
    expect(current("/")).toEqual([]);
  });

  it("covers every first-class public route in SITE_NAV_TAXONOMY", () => {
    expect(SITE_NAV_TAXONOMY.map((g) => g.id)).toEqual(
      PRIMARY_NAV.map((g) => g.id)
    );
    const reachable = new Set(getAllTaxonomyHrefs());
    const missing = PUBLIC_ROUTE_REGISTRY.map((r) => r.path).filter(
      (p) =>
        !reachable.has(p) &&
        !NOT_NAVIGATION.has(p) &&
        // Phone variants are reached through their desktop item's mobileHref.
        !p.startsWith("/m/") &&
        // Individual case studies and posts hang off their Writing indexes.
        !p.startsWith("/case-studies/") &&
        !p.startsWith("/blog/")
    );
    expect(
      missing,
      `routes in no navigation group: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("links every phone variant it names to a registered route", () => {
    const registered = new Set<string>(
      PUBLIC_ROUTE_REGISTRY.map((r) => r.path)
    );
    for (const item of getAllTaxonomyItems()) {
      if (item.mobileHref) {
        expect(registered.has(item.mobileHref), item.mobileHref).toBe(true);
      }
    }
  });

  it("is covered by the command palette", () => {
    const palette = fs.readFileSync(
      path.join(process.cwd(), "lib/command-palette/static-navs.ts"),
      "utf8"
    );
    const internal = getAllTaxonomyItems().filter((i) => !i.external);
    const missing = internal
      .map((i) => i.href)
      // Anchors on the home page are reached by the palette's "About" entry.
      .filter((href) => !href.startsWith("/#"))
      .filter((href) => !palette.includes(`"${href}"`));
    expect(missing, `palette is missing: ${missing.join(", ")}`).toEqual([]);
  });
});

describe("Protocol Drift redirect (#1841)", () => {
  it("permanently redirects the old arcade URL to the simulator", async () => {
    const redirects = await nextConfig.redirects?.();
    const rule = redirects?.find((r) => r.source === "/arcade/protocol-drift");
    expect(rule?.destination).toBe("/clinical/pipeline-simulator");
    expect(rule?.permanent).toBe(true);
  });

  it("permanently redirects the old simulator URL to the Clinical route (#3167)", async () => {
    const redirects = await nextConfig.redirects?.();
    const rule = redirects?.find((r) => r.source === "/protocol-drift");
    expect(rule?.destination).toBe("/clinical/pipeline-simulator");
    expect(rule?.permanent).toBe(true);
  });

  it("serves the page only from the Clinical folder", () => {
    const exists = (dir: string) =>
      fs.existsSync(path.join(process.cwd(), dir));
    expect(exists("app/arcade/protocol-drift")).toBe(false);
    expect(exists("app/protocol-drift")).toBe(false);
    expect(exists("app/clinical/pipeline-simulator/page.tsx")).toBe(true);
  });
});
