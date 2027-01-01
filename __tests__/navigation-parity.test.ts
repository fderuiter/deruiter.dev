// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  PRIMARY_NAV,
  SITE_NAV_TAXONOMY,
  getAllTaxonomyHrefs,
  getBreadcrumbTrail,
  getBreadcrumbTrailSchema,
  getNavGroup,
  getNavGroupForHref,
  getAllNavHrefs,
} from "@/lib/navigation";
import {
  buildLlmsManifests,
  LLMS_BASE_URL,
} from "../scripts/generate-llms-txt";

vi.mock("@/lib/prisma", () => ({ default: {}, prisma: {} }));
vi.mock("@/lib/services/case-study", () => ({
  ListPublishedCaseStudiesHandler: class {
    async execute() {
      return { success: true as const, data: [] };
    }
  },
  ListCaseStudyListItemsHandler: class {
    async execute() {
      return { success: true as const, data: [] };
    }
  },
}));
vi.mock("@/lib/blog", () => ({ getAllPublishedBlogPosts: async () => [] }));

// Phase N3 (#1848): the footer, palette, sitemap, llms.txt and breadcrumbs all
// follow the groups in lib/navigation.ts.
describe("navigation groups for pages (#1848)", () => {
  it("names the group a page belongs to", () => {
    expect(getNavGroupForHref("/arcade/laser-loon")?.id).toBe("arcade");
    expect(getNavGroupForHref("/merch")?.id).toBe("about");
    expect(getNavGroupForHref("/clinical/pipeline-simulator")?.id).toBe(
      "clinical"
    );
    expect(getNavGroupForHref("/crf")?.id).toBe("clinical");
    expect(getNavGroupForHref("/proof")?.id).toBe("labs");
    expect(getNavGroupForHref("/stack")?.id).toBe("about");
    expect(getNavGroupForHref("/#about")?.id).toBe("about");
    expect(getNavGroupForHref("/case-studies/4glory")?.id).toBe("writing");
    expect(getNavGroupForHref("/contact")?.id).toBe("contact");
    expect(getNavGroupForHref("/offline")).toBeUndefined();
    expect(getNavGroupForHref("")).toBeUndefined();
  });

  it("gives every navigation href a group", () => {
    for (const href of [...getAllNavHrefs(), ...getAllTaxonomyHrefs()]) {
      if (href.startsWith("http")) continue;
      expect(getNavGroupForHref(href), href).toBeDefined();
    }
  });
});

describe("breadcrumb trails (#1848, #2952)", () => {
  it("names the menu group, then the page by its menu entry", () => {
    expect(getBreadcrumbTrail("/crf")).toEqual([
      { label: "Clinical", href: "/clinical" },
      { label: "Case report form designer (CRF Studio)" },
    ]);
    expect(getBreadcrumbTrail("/simulator")).toEqual([
      { label: "Labs", href: "/labs" },
      { label: "Incident Simulator" },
    ]);
    expect(getBreadcrumbTrail("/stack")).toEqual([
      { label: "About", href: "/#about" },
      { label: "Under the Hood" },
    ]);
  });

  it("adds the index page a path extends", () => {
    expect(getBreadcrumbTrail("/platform/operations")).toEqual([
      { label: "Clinical", href: "/clinical" },
      { label: "Clinical Data Platform", href: "/platform" },
      { label: "Operations Dashboards" },
    ]);
    expect(getBreadcrumbTrail("/wedding")).toEqual([
      { label: "About", href: "/#about" },
      { label: "Our Wedding" },
    ]);
    expect(getBreadcrumbTrail("/merch")).toEqual([
      { label: "About", href: "/#about" },
      { label: "Laser Loon Merch (soon)" },
    ]);
    expect(getBreadcrumbTrail("/arcade/clinical-chaos")).toEqual([
      { label: "Clinical", href: "/clinical" },
      { label: "Arcade Hub", href: "/arcade" },
      { label: "Clinical Trial Chaos" },
    ]);
    expect(getBreadcrumbTrail("/blog/some-post", "Some Post")).toEqual([
      { label: "Blog", href: "/blog" },
      { label: "Some Post" },
    ]);
  });

  it("links the arcade hub once, through the Arcade group", () => {
    expect(getBreadcrumbTrail("/arcade/quasi-puzzler")).toEqual([
      { label: "Arcade", href: "/arcade" },
      { label: "Quasi-Perfect Puzzler" },
    ]);
    // Labs lists this one (#3152).
    expect(getBreadcrumbTrail("/arcade/garmin-watch")).toEqual([
      { label: "Labs", href: "/labs" },
      { label: "Arcade Hub", href: "/arcade" },
      { label: "Monkey C Mayhem" },
    ]);
    expect(getBreadcrumbTrail("/arcade")).toEqual([{ label: "Arcade" }]);
  });

  it("gives phone-sized variants the trail of the page they mirror", () => {
    expect(getBreadcrumbTrail("/m/proof")).toEqual(
      getBreadcrumbTrail("/proof")
    );
  });

  it("never links a group crumb to the page it is on", () => {
    expect(getBreadcrumbTrail("/clinical")).toEqual([{ label: "Clinical" }]);
    expect(getBreadcrumbTrail("/labs")).toEqual([{ label: "Labs" }]);
    expect(getBreadcrumbTrail("/blog")).toEqual([{ label: "Blog" }]);
    expect(getBreadcrumbTrail("/")).toEqual([]);
  });

  it("leaves out Writing, which has no overview page", () => {
    expect(getBreadcrumbTrail("/case-studies/4glory", "4Glory")).toEqual([
      { label: "Case Studies", href: "/case-studies" },
      { label: "4Glory" },
    ]);
  });

  it("gives the JSON-LD the same trail, Home first", () => {
    expect(getBreadcrumbTrailSchema("/neuro")).toEqual([
      { name: "Home", url: "/" },
      { name: "Labs", url: "/labs" },
      { name: "NeuroRecon Studio", url: "/neuro" },
    ]);
  });
});

describe("llms.txt sections (#1848)", () => {
  const { llms } = buildLlmsManifests();

  const sectionOf = (routePath: string): string | undefined => {
    let heading: string | undefined;
    for (const line of llms.split("\n")) {
      if (line.startsWith("## ")) heading = line.slice(3);
      if (line.includes(`(${LLMS_BASE_URL}${routePath})`)) return heading;
    }
    return undefined;
  };

  it("has one section per top bar item, in top bar order", () => {
    const headings = llms
      .split("\n")
      .filter((line) => line.startsWith("## "))
      .map((line) => line.slice(3));
    expect(headings).toEqual([
      ...PRIMARY_NAV.map((group) => group.label),
      "Mobile and utility routes",
      "Optional",
    ]);
  });

  it("lists the clinical pages under Clinical and the studios under Labs", () => {
    expect(sectionOf("/clinical/pipeline-simulator")).toBe("Clinical");
    expect(sectionOf("/crf")).toBe("Clinical");
    expect(sectionOf("/clinical")).toBe("Clinical");
    expect(sectionOf("/proof")).toBe("Labs");
    expect(sectionOf("/arcade/laser-loon")).toBe("Arcade");
    expect(sectionOf("/merch")).toBe("About");
    expect(sectionOf("/stack")).toBe("About");
    expect(sectionOf("/schedule")).toBe("About");
    expect(sectionOf("/case-studies")).toBe("Writing");
    expect(sectionOf("/work/laser-loon")).toBe("Writing");
    expect(sectionOf("/blog")).toBe("Writing");
    expect(sectionOf("/m/crf")).toBe("Mobile and utility routes");
  });

  it("places each taxonomy page under its own group", () => {
    for (const group of SITE_NAV_TAXONOMY) {
      for (const section of group.sections) {
        for (const item of section.items) {
          if (item.external || item.href.includes("#")) continue;
          expect(sectionOf(item.href), item.href).toBe(
            getNavGroup(group.id).label
          );
        }
      }
    }
  });
});

describe("sitemap priorities (#1848)", () => {
  it("rates the Clinical and Labs menu pages as flagship and keeps phone variants lower", async () => {
    const { default: sitemap } = await import("@/app/sitemap");
    const entries = await sitemap();
    const priority = (routePath: string) =>
      entries.find((entry) => new URL(entry.url).pathname === routePath)
        ?.priority;

    for (const flagship of [
      "/crf",
      "/proof",
      "/neuro",
      "/patrol",
      "/simulator",
      "/clinical/pipeline-simulator",
    ]) {
      expect(priority(flagship), flagship).toBe(0.9);
    }
    expect(priority("/m/crf")).toBe(0.8);
    expect(priority("/merch")).toBe(0.4);
    expect(priority("/acknowledgments")).toBe(0.5);
  });
});
