/**
 * @vitest-environment jsdom
 */

import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import axe from "axe-core";
import { LineageView } from "@/components/platform/LineageView";
import {
  buildGovernanceContent,
  createGovernanceSession,
} from "@/components/platform/governance/governance-session";
import {
  DEFAULT_PORTFOLIO_SEED,
  REPORT_PACK,
  buildWarehouse,
  generatePortfolio,
  lineageImpact,
  lineageUpstream,
  operationsReportSpecs,
  platformLineage,
  type PlatformLineage,
} from "@/lib/clinical-platform";
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  DEMO_301_STUDY,
  runPipeline,
} from "@/lib/study-data";

const warehouse = buildWarehouse(
  generatePortfolio({ seed: DEFAULT_PORTFOLIO_SEED })
);
const run = runPipeline(DEMO_301_STUDY, {
  seed: DEFAULT_SEED,
  nSubjects: DEFAULT_SUBJECT_COUNT,
});
const reports = [...REPORT_PACK, ...operationsReportSpecs(warehouse)];
const fullGraph = platformLineage(run, reports);

const COMPACT_GRAPH: PlatformLineage = {
  nodes: [
    {
      id: "raw.edc.visdat",
      stage: "collected",
      dataset: "raw.edc",
      field: "visdat",
      label: "EDC Visit Date",
      type: "DATE",
      method: "EDC eCRF entry",
      owners: ["Data Manager"],
    },
    {
      id: "sdtm.SV.SVSTDTC",
      stage: "sdtm",
      dataset: "sdtm.SV",
      field: "SVSTDTC",
      label: "Start Date of Visit",
      type: "ISO8601",
      method: "CDISC SDTM mapping",
      owners: ["Clinical Programmer"],
    },
    {
      id: "silver.edc_visit.visit_date",
      stage: "silver",
      dataset: "silver.edc_visit",
      field: "visit_date",
      label: "Cleaned Visit Date",
      type: "DATE",
      method: null,
      owners: ["Clinical Data Engineer"],
    },
    {
      id: "silver.edc_visit.site_id",
      stage: "silver",
      dataset: "silver.edc_visit",
      field: "site_id",
      label: "Site Identifier",
      type: "VARCHAR",
      method: null,
      owners: ["Clinical Data Engineer"],
    },
    {
      id: "gold.fct_visit.visit_date_key",
      stage: "gold",
      dataset: "gold.fct_visit",
      field: "visit_date_key",
      label: "Visit Date Surrogate Key",
      type: "INTEGER",
      method: null,
      owners: ["Analytics Engineer"],
    },
    {
      id: "semantic.metrics.visit_completion",
      stage: "metric",
      dataset: "semantic.metrics",
      field: "visit_completion",
      label: "Visit Completion Rate",
      type: null,
      method: null,
      owners: ["Biostatistician"],
    },
    {
      id: "reporting.reports.operations_summary",
      stage: "report",
      dataset: "reporting.reports",
      field: "operations_summary",
      label: "Operations Summary Report",
      type: null,
      method: null,
      owners: ["Operations Lead"],
    },
  ],
  edges: [
    {
      from: "raw.edc.visdat",
      to: "sdtm.SV.SVSTDTC",
      transformation: "iso-date",
    },
    {
      from: "sdtm.SV.SVSTDTC",
      to: "silver.edc_visit.visit_date",
      transformation: "date-shift",
    },
    {
      from: "silver.edc_visit.visit_date",
      to: "gold.fct_visit.visit_date_key",
      transformation: "surrogate-key",
    },
    {
      from: "gold.fct_visit.visit_date_key",
      to: "semantic.metrics.visit_completion",
      transformation: "measure",
    },
    {
      from: "semantic.metrics.visit_completion",
      to: "reporting.reports.operations_summary",
      transformation: "report",
    },
  ],
};

let resizeCallback: ResizeObserverCallback | null = null;

class MockResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resizeCallback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

async function triggerResize(width: number) {
  if (resizeCallback === null) {
    return;
  }
  await act(async () => {
    resizeCallback?.(
      [
        fromPartial<ResizeObserverEntry>({
          contentRect: {
            width,
            height: 400,
          },
          target: document.body,
        }),
      ],
      fromPartial<ResizeObserver>({})
    );
    await Promise.resolve();
  });
}

function renderedGraphNodeIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll("svg [data-lineage-node-id]")].map(
    (el) => el.getAttribute("data-lineage-node-id")!
  );
}

function renderedListNodeIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll("tbody tr[data-lineage-node-id]")].map(
    (el) => el.getAttribute("data-lineage-node-id")!
  );
}

async function axeViolations(container: HTMLElement) {
  const result = await axe.run(container, {
    runOnly: {
      type: "tag",
      values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
    },
  });
  return result.violations
    .filter((v) => ["critical", "serious", "moderate"].includes(v.impact ?? ""))
    .map((v) => `${v.id} (${v.impact})`);
}

beforeEach(() => {
  resizeCallback = null;
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    computed(element)
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LineageView", () => {
  it("wraps controls in a named search landmark, filters case-insensitively, and resets empty states", () => {
    const { container } = render(<LineageView graph={COMPACT_GRAPH} />);

    const landmark = container.querySelector(
      'search[aria-label="Column lineage"]'
    );
    expect(landmark).not.toBeNull();
    const form = landmark?.querySelector("form");
    expect(form).not.toBeNull();
    const submitEvent = createEvent.submit(form!);
    fireEvent(form!, submitEvent);
    expect(submitEvent.defaultPrevented).toBe(true);

    const searchInput = screen.getByRole("searchbox", {
      name: "Search column lineage",
    });

    // Search by owner (case-insensitive)
    fireEvent.change(searchInput, { target: { value: "BIOSTATISTICIAN" } });
    expect(renderedGraphNodeIds(container)).toEqual([
      "semantic.metrics.visit_completion",
    ]);
    expect(screen.getByRole("status").textContent).toContain("1 of 7 nodes");

    // Search by field/label
    fireEvent.change(searchInput, { target: { value: "visit_date" } });
    expect(renderedGraphNodeIds(container)).toEqual([
      "silver.edc_visit.visit_date",
      "gold.fct_visit.visit_date_key",
    ]);

    // Stage chip narrows further
    fireEvent.click(screen.getByRole("button", { name: /^Gold/ }));
    expect(renderedGraphNodeIds(container)).toEqual([
      "gold.fct_visit.visit_date_key",
    ]);

    // Empty state + reset button restores all nodes
    fireEvent.change(searchInput, { target: { value: "nonexistent_column" } });
    expect(
      screen.getByText(
        "No lineage nodes match your current search or stage filter."
      )
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Reset search and filters" })
    );
    expect(renderedGraphNodeIds(container)).toEqual(
      COMPACT_GRAPH.nodes.map((n) => n.id)
    );
    expect(screen.getByRole("status").textContent).toContain("7 of 7 nodes");
  });

  it("supports roving arrow-key focus and opens impact details on Enter and Space", () => {
    const { container } = render(<LineageView graph={COMPACT_GRAPH} />);
    const nodeEl = (id: string) =>
      container.querySelector<SVGGElement>(
        `svg [data-lineage-node-id="${id}"]`
      )!;

    const first = nodeEl("raw.edc.visdat");
    expect(first.getAttribute("tabindex")).toBe("0");
    first.focus();
    expect(document.activeElement).toBe(first);

    // ArrowRight moves across stage columns: collected -> sdtm -> silver
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(nodeEl("sdtm.SV.SVSTDTC"));

    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(nodeEl("silver.edc_visit.visit_date"));

    // ArrowDown moves within the Silver column to site_id
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(nodeEl("silver.edc_visit.site_id"));

    // ArrowUp moves back to visit_date
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(nodeEl("silver.edc_visit.visit_date"));

    // Enter selects the focused node and opens its impact panel
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });

    const impactRegion = screen.getByRole("region", {
      name: /Impact for silver\.edc_visit\.visit_date/,
    });
    const expectedImpact = lineageImpact(
      COMPACT_GRAPH,
      "silver.edc_visit.visit_date"
    );
    const expectedUpstream = lineageUpstream(
      COMPACT_GRAPH,
      "silver.edc_visit.visit_date"
    );

    // Metadata
    expect(impactRegion.textContent).toContain("silver.edc_visit");
    expect(impactRegion.textContent).toContain("visit_date");
    expect(impactRegion.textContent).toContain("DATE");
    expect(impactRegion.textContent).toContain("Clinical Data Engineer");

    // Downstream nodes grouped by hop
    for (const reach of expectedImpact.downstream) {
      expect(impactRegion.textContent).toContain(reach.id);
      expect(impactRegion.textContent).toContain(`Hop ${reach.distance}`);
    }

    // Accountable owners from impact.notify
    for (const notifyEntry of expectedImpact.notify) {
      expect(impactRegion.textContent).toContain(notifyEntry.owner);
    }

    // Upstream inputs from lineageUpstream
    for (const up of expectedUpstream) {
      expect(impactRegion.textContent).toContain(up.id);
    }

    // End jumps to last node and Space selects it
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(
      nodeEl("reporting.reports.operations_summary")
    );
    fireEvent.keyDown(document.activeElement!, { key: " " });
    expect(
      screen.getByRole("region", {
        name: /Impact for reporting\.reports\.operations_summary/,
      })
    ).toBeTruthy();

    // Home returns to first node
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(nodeEl("raw.edc.visdat"));

    // ArrowLeft at first column stays on first node without throwing
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(nodeEl("raw.edc.visdat"));
  });

  it("keeps graph view and list view synchronized under search and stage filters", () => {
    const { container } = render(<LineageView graph={fullGraph} />);

    const graphInitial = renderedGraphNodeIds(container);
    expect(graphInitial.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    const listInitial = renderedListNodeIds(container);
    expect(listInitial).toEqual(graphInitial);

    // Filter with search query and compare both views
    const searchInput = screen.getByRole("searchbox", {
      name: "Search column lineage",
    });
    fireEvent.change(searchInput, { target: { value: "visit_date" } });
    const listFiltered = renderedListNodeIds(container);
    expect(listFiltered.length).toBeGreaterThan(0);
    expect(listFiltered.length).toBeLessThan(fullGraph.nodes.length);

    fireEvent.click(screen.getByRole("button", { name: "Graph view" }));
    const graphFiltered = renderedGraphNodeIds(container);
    expect(graphFiltered).toEqual(listFiltered);

    // Selecting a node in list view opens the identical impact panel
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    const targetId = listFiltered[0];
    const row = container.querySelector<HTMLTableRowElement>(
      `tbody tr[data-lineage-node-id="${targetId}"]`
    )!;
    fireEvent.click(within(row).getByRole("button"));
    expect(
      screen.getByRole("region", {
        name: new RegExp(`Impact for ${targetId.replaceAll(".", "\\.")}`),
      })
    ).toBeTruthy();
  });

  it("uses fluid SVG sizing inside an @container wrapper without rigid minimum widths", () => {
    const { container } = render(<LineageView graph={COMPACT_GRAPH} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    const svgClass = svg!.getAttribute("class") ?? "";
    expect(svgClass).toContain("w-full");
    expect(svgClass).toContain("w-[100cqw]");
    expect(svgClass).not.toMatch(/min-w-\[/);
    expect(svg!.closest(".\\@container")).not.toBeNull();
    expect(svg!.querySelector("title")?.textContent).toContain(
      "Column lineage graph"
    );
    expect(svg!.querySelector("desc")?.textContent).toContain("arrow keys");
  });

  it("resets stale selection when the graph prop changes and drops the selected node", () => {
    const { container, rerender } = render(
      <LineageView graph={COMPACT_GRAPH} />
    );

    fireEvent.click(
      container.querySelector(
        'svg [data-lineage-node-id="silver.edc_visit.visit_date"]'
      )!
    );
    expect(
      screen.getByRole("region", {
        name: /Impact for silver\.edc_visit\.visit_date/,
      })
    ).toBeTruthy();

    const switchedStudyGraph: PlatformLineage = {
      nodes: [
        {
          id: "sdtm.DM.USUBJID",
          stage: "sdtm",
          dataset: "sdtm.DM",
          field: "USUBJID",
          label: "Unique Subject Identifier",
          type: "VARCHAR",
          method: null,
          owners: ["Clinical Programmer"],
        },
      ],
      edges: [],
    };

    rerender(<LineageView graph={switchedStudyGraph} />);
    expect(
      screen.queryByRole("region", {
        name: /Impact for silver\.edc_visit\.visit_date/,
      })
    ).toBeNull();
    expect(renderedGraphNodeIds(container)).toEqual(["sdtm.DM.USUBJID"]);
  });

  it("defaults to List view on narrow viewports and keeps 1:1 fluid SVG viewBox with WCAG 2.5.8 target sizes", async () => {
    const { container } = render(<LineageView graph={fullGraph} />);

    // Narrow 320px phone container (~288px inner width) defaults to List view.
    await triggerResize(288);
    expect(
      screen
        .getByRole("button", { name: "List view" })
        .getAttribute("aria-pressed")
    ).toBe("true");
    expect(container.querySelector("table")).not.toBeNull();

    // Switching explicitly to Graph view renders at 1:1 scale (viewBox width = 288, no rigid min width).
    fireEvent.click(screen.getByRole("button", { name: "Graph view" }));
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    const viewBoxParts = (svg!.getAttribute("viewBox") ?? "")
      .split(" ")
      .map(Number);
    expect(viewBoxParts[2]).toBe(288);

    // Every rendered node rect maintains 48px height (>= 24px WCAG 2.2 SC 2.5.8) and full readable column width.
    const nodeRects = [
      ...container.querySelectorAll("svg [data-lineage-node-id] rect"),
    ];
    expect(nodeRects.length).toBeGreaterThan(0);
    for (const rect of nodeRects) {
      expect(Number(rect.getAttribute("height"))).toBeGreaterThanOrEqual(48);
      expect(Number(rect.getAttribute("width"))).toBeGreaterThanOrEqual(200);
    }
  });

  it("keeps buildGovernanceContent RSC payload lean with a compact lineage preview and loads full lineage on demand", async () => {
    const payload = buildGovernanceContent();
    const serializedBytes = JSON.stringify(payload).length;
    expect(serializedBytes).toBeLessThan(200_000);
    expect(payload.lineagePreview.graph.nodes.length).toBeLessThanOrEqual(54);
    expect(payload.lineagePreview.totalNodes).toBe(fullGraph.nodes.length);

    const session = createGovernanceSession();
    const loadedLineage = await session.handle({ id: 1, type: "lineage" });
    expect("nodes" in loadedLineage && loadedLineage.nodes.length).toBe(
      fullGraph.nodes.length
    );

    const onRequestFullGraph = vi.fn();
    render(
      <LineageView
        graph={payload.lineagePreview.graph}
        totalNodeCount={payload.lineagePreview.totalNodes}
        stageTotals={payload.lineagePreview.stageCounts}
        isCompactPreview
        onRequestFullGraph={onRequestFullGraph}
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      `Showing ${payload.lineagePreview.graph.nodes.length} of ${fullGraph.nodes.length} matching (${fullGraph.nodes.length} total)`
    );
    fireEvent.focus(
      screen.getByRole("searchbox", { name: "Search column lineage" })
    );
    expect(onRequestFullGraph).toHaveBeenCalledTimes(1);
  });

  it("reports zero Critical, Serious, or Moderate WCAG 2.2 AA axe violations in graph and list views", async () => {
    const { container } = render(
      <main>
        <LineageView graph={COMPACT_GRAPH} />
      </main>
    );

    // Select a node so the impact panel is also audited
    fireEvent.click(
      container.querySelector(
        'svg [data-lineage-node-id="silver.edc_visit.visit_date"]'
      )!
    );
    expect(await axeViolations(container)).toEqual([]);

    // Switch to List view and audit again
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    const tableRegion = screen.getByRole("region", {
      name: "Column lineage table",
    });
    expect(tableRegion.getAttribute("tabindex")).toBe("0");
    expect(within(tableRegion).getByRole("table")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);

  it("includes every SVG node's visible text in order inside its accessible name (WCAG 2.5.3)", () => {
    const { container } = render(<LineageView graph={fullGraph} />);

    const assertVisibleTextInAccessibleName = () => {
      const nodes = [
        ...container.querySelectorAll<SVGGElement>(
          'svg g[role="button"][data-lineage-node-id]'
        ),
      ];
      expect(nodes.length).toBeGreaterThan(0);
      for (const node of nodes) {
        // Mirror axe-core visibleVirtual which joins sibling <text> contents
        // with "" rather than inserting whitespace between SVG text nodes.
        const visibleText = [...node.querySelectorAll("text")]
          .map((t) => t.textContent ?? "")
          .join("")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        const accessibleName = (node.getAttribute("aria-label") ?? "")
          .replace(/,/g, "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        expect(accessibleName).toContain(visibleText);
      }
    };

    assertVisibleTextInAccessibleName();

    // Select a node so Selected, Downstream, and Upstream subtitles are also verified
    const firstNode = container.querySelector<SVGGElement>(
      'svg g[role="button"][data-lineage-node-id]'
    )!;
    fireEvent.click(firstNode);
    assertVisibleTextInAccessibleName();
  });
});
