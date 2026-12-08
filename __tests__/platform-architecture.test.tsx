import { readdirSync } from "node:fs";
import path from "node:path";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ArchitectureViews from "@/app/platform/architecture/ArchitectureViews";
import PlatformArchitecturePage from "@/app/platform/architecture/page";
import {
  MEDALLION_LAYERS,
  PLATFORM_STAGES,
} from "@/lib/clinical-platform/presets";
import {
  ARCHITECTURE_EDGES,
  ARCHITECTURE_NODES,
  ARCHITECTURE_NOTATIONS,
  ARCHITECTURE_VIEWS,
  PROPOSED_RESOURCES,
  UNBUILT_STAGE_IDS,
  architectureMermaid,
  architectureView,
  notationTag,
} from "@/lib/platform-architecture";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async () => ({ svg: "<svg></svg>" })),
  },
}));

afterEach(cleanup);

describe("platform architecture data (#3558)", () => {
  it("draws the conceptual view from the medallion layers", () => {
    const names = architectureView("conceptual").nodes.map((n) => n.name);
    for (const layer of MEDALLION_LAYERS) expect(names).toContain(layer.label);
  });

  it("draws every built platform stage in the logical view, and only those", () => {
    const internal = path.resolve(
      process.cwd(),
      "lib/clinical-platform/internal"
    );
    // A stage folder holding only .gitkeep has no code yet.
    const hasCode = (id: string) =>
      readdirSync(path.join(internal, id)).some((f) => !f.startsWith("."));
    const built = PLATFORM_STAGES.filter((s) => hasCode(s.id)).map(
      (s) => s.label
    );
    const unbuilt = PLATFORM_STAGES.filter((s) => !hasCode(s.id)).map(
      (s) => s.id
    );
    expect(unbuilt).toEqual([...UNBUILT_STAGE_IDS]);
    const names = architectureView("logical").nodes.map((n) => n.name);
    for (const label of built) expect(names).toContain(label);
    for (const id of UNBUILT_STAGE_IDS) {
      expect(architectureView("logical").nodes.map((n) => n.id)).not.toContain(
        id
      );
    }
  });

  it("shows only the two ADR 0070 AWS resources in the physical view", () => {
    const physical = architectureView("physical");
    expect(physical.nodes.map((n) => n.name)).toEqual([
      "Aurora DSQL cluster",
      "DynamoDB table",
    ]);
    expect(physical.edges).toEqual([]);
    const proposed = PROPOSED_RESOURCES.map((r) => r.name);
    for (const name of proposed) {
      expect(physical.nodes.map((n) => n.name)).not.toContain(name);
    }
  });

  it("gives a node one name in every view it appears in", () => {
    const ids = ARCHITECTURE_NODES.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names = ARCHITECTURE_NODES.map((n) => n.name);
    expect(new Set(names).size).toBe(names.length);
    const shared = ARCHITECTURE_NODES.filter((n) => n.views.length > 1);
    expect(shared.length).toBeGreaterThan(0);
    for (const node of shared) {
      const appearances = node.views.map((view) =>
        architectureView(view).nodes.find((n) => n.id === node.id)!
      );
      expect(new Set(appearances.map((n) => n.name)).size).toBe(1);
    }
  });

  it("connects only nodes drawn in the edge's own view", () => {
    for (const edge of ARCHITECTURE_EDGES) {
      const ids = architectureView(edge.view).nodes.map((n) => n.id);
      expect(ids, `${edge.from} in ${edge.view}`).toContain(edge.from);
      expect(ids, `${edge.to} in ${edge.view}`).toContain(edge.to);
    }
    for (const node of ARCHITECTURE_NODES) {
      for (const host of node.hosts ?? []) {
        expect(ARCHITECTURE_NODES.map((n) => n.id)).toContain(host);
      }
    }
  });

  it("tags nodes per notation, leaving unsupported nodes untagged", () => {
    const conceptual = architectureView("conceptual");
    expect(conceptual.nodes.map((n) => notationTag(n, "none"))).toEqual(
      conceptual.nodes.map(() => null)
    );
    const gold = conceptual.nodes.find((n) => n.id === "gold")!;
    expect(notationTag(gold, "uml")).toBeNull();
    expect(notationTag(gold, "bpmn")).toBe("Data store");
    const source = architectureMermaid(conceptual, "bpmn");
    expect(source).toContain('n_gold["Data store Gold"]');
    expect(source).toContain('n_study_data_pipeline["Study Data Pipeline"]');
    for (const notation of ARCHITECTURE_NOTATIONS) {
      expect(notation.legend.split(/(?<=\.)\s/)).toHaveLength(1);
    }
  });
});

describe("platform architecture page (#3558)", () => {
  it("renders the template section name, the notice and no second navbar", () => {
    const html = renderToStaticMarkup(<PlatformArchitecturePage />);
    expect(html).toContain("Architecture Views");
    expect(html).toContain("Synthetic data for demonstration");
    expect(html).not.toContain('<nav aria-label="Main');
  });

  // Arrow keys between native radio buttons are the browser's; the e2e
  // spec checks them in Chromium.
  it("switches the diagram summary with the view toggle", () => {
    render(<ArchitectureViews />);
    const views = screen.getByRole("radiogroup", { name: "View" });
    const radios = within(views).getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(
      ARCHITECTURE_VIEWS.map((v) => v.id)
    );
    expect(
      (screen.getByRole("radio", { name: "Conceptual" }) as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(
      screen.getByRole("heading", { name: "Conceptual view" })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Logical" }));
    expect(screen.getByRole("heading", { name: "Logical view" })).toBeTruthy();
    expect(screen.getByText(/Catalogued but not built yet/)).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Physical" }));
    expect(
      (screen.getByRole("radio", { name: "Physical" }) as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(screen.getByRole("heading", { name: "Physical view" })).toBeTruthy();
    expect(screen.getByText("Aurora DSQL cluster")).toBeTruthy();
    expect(screen.getByText("Proposed, not provisioned")).toBeTruthy();
    expect(screen.getByText("Holds: Warehouse")).toBeTruthy();
  });

  it("shows notation tags with a one-sentence legend", () => {
    render(<ArchitectureViews />);
    expect(screen.queryByText(/In UML/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Logical" }));
    fireEvent.click(screen.getByRole("radio", { name: "UML" }));
    expect(screen.getByText(/In UML, «component» marks/)).toBeTruthy();
    expect(screen.getAllByText("«component»").length).toBeGreaterThan(0);
  });
});
