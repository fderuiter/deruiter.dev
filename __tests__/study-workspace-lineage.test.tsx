/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  EndpointLineage,
  createEndpointLineageContext,
  resolveEndpointLineageChain,
  resolveStudyPipelineLineage,
  type EndpointLineageContext,
} from "@/components/study-workspace/EndpointLineage";
import { StudyAnalysisPanel } from "@/components/study-workspace/StudyAnalysisPanel";
import type { StudyApplyFn } from "@/components/study-workspace/StudyDesignGrid";
import { StudyNarrativePanel } from "@/components/study-workspace/StudyNarrativePanel";
import {
  DEFAULT_SEED,
  DEMO_301_STUDY,
  DEMO_301_USDM,
  buildTlfOutputs,
  createLineageIndex,
  runPipeline,
} from "@/lib/study-data";
import {
  TAVR_SAVR_USDM,
  createBlankStudyWorkspace,
  importUsdmStudy,
  type StudyWorkspace,
} from "@/lib/study-workspace";

afterEach(cleanup);

const noopApply: StudyApplyFn = () => true;

const EXPECTED_DEMO_301_ENDPOINTS = [
  {
    id: "endpoint_sysbp_cfb_w12",
    name: "SYSBP change at Week 12",
    activity: "Vital signs",
    crf: "VS.VSORRES",
    sdtm: "VS.VSSTRESN",
    adam: "ADVS",
    ars: "Table 14.2.1",
  },
  {
    id: "endpoint_tte_ae_disc",
    name: "Time to first TEAE leading to discontinuation",
    activity: "Adverse events",
    crf: "AE.AESTDTC",
    sdtm: "AE.AESTDTC",
    adam: "ADTTE",
    ars: "Figure 14.2.2",
  },
  {
    id: "endpoint_teae_incidence",
    name: "TEAE incidence",
    activity: "Adverse events",
    crf: "AE.AEDECOD",
    sdtm: "AE.AEDECOD",
    adam: "ADAE",
    ars: "Table 14.3.1",
  },
] as const;

let demoWorkspace: StudyWorkspace;
let tavrWorkspace: StudyWorkspace;
let blankWorkspace: StudyWorkspace;
let demoLineage: EndpointLineageContext;

beforeAll(async () => {
  const demoResult = await importUsdmStudy({ document: DEMO_301_USDM });
  if (demoResult.status !== "ok") {
    throw new Error("DEMO-301 study failed to import.");
  }
  demoWorkspace = demoResult.workspace;

  const tavrResult = await importUsdmStudy({ document: TAVR_SAVR_USDM });
  if (tavrResult.status !== "ok") {
    throw new Error("TAVR reference study failed to import.");
  }
  tavrWorkspace = tavrResult.workspace;
  blankWorkspace = (await createBlankStudyWorkspace()).workspace;

  const run = runPipeline(DEMO_301_STUDY, {
    seed: DEFAULT_SEED,
    nSubjects: 40,
  });
  const outputs = buildTlfOutputs(DEMO_301_STUDY, run);
  // Confirm createLineageIndex builds directly from public exports.
  const directIndex = createLineageIndex(DEMO_301_STUDY, run, outputs);
  expect(typeof directIndex.trace).toBe("function");
  demoLineage = createEndpointLineageContext(DEMO_301_STUDY, run, outputs);
});

describe("EndpointLineage with DEMO-301 pipeline lineage graph", () => {
  it("resolves a complete six-stage chain for every DEMO-301 primary and secondary endpoint", () => {
    const endpoints = DEMO_301_STUDY.design.objectives.flatMap(
      (objective) => objective.endpoints
    );
    expect(endpoints.map((ep) => ep.id)).toEqual(
      EXPECTED_DEMO_301_ENDPOINTS.map((ep) => ep.id)
    );

    for (const expected of EXPECTED_DEMO_301_ENDPOINTS) {
      const def = endpoints.find((ep) => ep.id === expected.id);
      expect(def).toBeDefined();
      const chain = resolveEndpointLineageChain(
        {
          id: def!.id,
          name: def!.name,
          text: def!.text,
          levelDecode: def!.level.decode,
          purpose: def!.purpose,
        },
        demoLineage
      );
      expect(chain.status).toBe("complete");
      expect(chain.stages.map((s) => s.id)).toEqual([
        "endpoint",
        "activity",
        "crf",
        "sdtm",
        "adam",
        "ars",
      ]);
      expect(chain.stages.every((s) => s.status === "linked")).toBe(true);

      const byId = Object.fromEntries(chain.stages.map((s) => [s.id, s]));
      expect(byId.endpoint.value).toBe(expected.name);
      expect(byId.activity.value).toContain(expected.activity);
      expect(byId.crf.value).toContain(expected.crf);
      expect(byId.sdtm.value).toContain(expected.sdtm);
      expect(byId.adam.value).toContain(expected.adam);
      expect(byId.ars.value).toContain(expected.ars);
    }
  });

  it("renders complete lineage chains beside every endpoint in StudyNarrativePanel without mutating workspace", () => {
    const snapshotBefore = JSON.stringify(demoWorkspace);
    render(
      <StudyNarrativePanel
        workspace={demoWorkspace}
        apply={noopApply}
        pipelineLineage={demoLineage}
      />
    );

    for (const expected of EXPECTED_DEMO_301_ENDPOINTS) {
      const region = screen.getByRole("region", {
        name: `Pipeline lineage for ${expected.name}`,
      });
      expect(within(region).getByText("Complete 6-stage chain")).toBeTruthy();
      const list = within(region).getByRole("list", {
        name: `Six-stage lineage chain for ${expected.name}`,
      });
      const items = within(list).getAllByRole("listitem");
      expect(items).toHaveLength(6);
      expect(within(items[0]).getByText(expected.name)).toBeTruthy();
      expect(
        within(items[1]).getByText(new RegExp(expected.activity))
      ).toBeTruthy();
      expect(within(items[2]).getByText(new RegExp(expected.crf))).toBeTruthy();
      expect(
        within(items[3]).getByText(new RegExp(expected.sdtm))
      ).toBeTruthy();
      expect(
        within(items[4]).getByText(new RegExp(expected.adam))
      ).toBeTruthy();
      expect(within(items[5]).getByText(new RegExp(expected.ars))).toBeTruthy();

      const link = within(region).getByRole("link", {
        name: "Inspect in Study Data Pipeline",
      });
      expect(link.getAttribute("href")).toBe("/study-data");
    }

    expect(JSON.stringify(demoWorkspace)).toBe(snapshotBefore);
  });

  it("renders complete lineage chains beside estimand target endpoints in StudyAnalysisPanel", () => {
    const snapshotBefore = JSON.stringify(demoWorkspace);
    render(
      <StudyAnalysisPanel
        workspace={demoWorkspace}
        apply={noopApply}
        pipelineLineage={demoLineage}
      />
    );

    // DEMO-301 defines estimands targeting endpoint_sysbp_cfb_w12 and endpoint_tte_ae_disc.
    for (const expected of EXPECTED_DEMO_301_ENDPOINTS.slice(0, 2)) {
      const region = screen.getByRole("region", {
        name: `Pipeline lineage for ${expected.name}`,
      });
      expect(within(region).getByText("Complete 6-stage chain")).toBeTruthy();
      expect(within(region).getByText(new RegExp(expected.ars))).toBeTruthy();
    }

    expect(JSON.stringify(demoWorkspace)).toBe(snapshotBefore);
  });

  it("supports keyboard navigation across the six-stage ordered list", () => {
    const first = EXPECTED_DEMO_301_ENDPOINTS[0];
    render(
      <EndpointLineage
        endpoint={{
          id: first.id,
          name: first.name,
          levelDecode: "Primary Endpoint",
        }}
        lineage={demoLineage}
      />
    );

    const list = screen.getByRole("list", {
      name: `Six-stage lineage chain for ${first.name}`,
    });
    const buttons = within(list).getAllByRole("button");
    expect(buttons).toHaveLength(6);
    expect(buttons[0].getAttribute("tabindex")).toBe("0");
    expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    expect(buttons[1].getAttribute("tabindex")).toBe("-1");

    buttons[0].focus();
    fireEvent.keyDown(buttons[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons[1].getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(buttons[1], { key: "End" });
    expect(document.activeElement).toBe(buttons[5]);
    expect(buttons[5].getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(buttons[5], { key: "ArrowLeft" });
    expect(document.activeElement).toBe(buttons[4]);

    fireEvent.keyDown(buttons[4], { key: "Home" });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("renders a clear fallback state when a study has no pipeline run", () => {
    expect(resolveStudyPipelineLineage("tavr-savr", tavrWorkspace)).toBeNull();
    expect(resolveStudyPipelineLineage("blank", blankWorkspace)).toBeNull();

    render(
      <StudyNarrativePanel
        workspace={tavrWorkspace}
        apply={noopApply}
        pipelineLineage={null}
      />
    );

    const fallbackNotices = screen.getAllByText(
      /No pipeline run recorded for this study yet/i
    );
    expect(fallbackNotices.length).toBeGreaterThan(0);

    const links = screen.getAllByRole("link", {
      name: "Run in Study Data Pipeline",
    });
    expect(links[0].getAttribute("href")).toBe("/study-data");
  });

  it("handles newly added or unlinked endpoints and RangeError from LineageIndex.trace cleanly", () => {
    render(
      <EndpointLineage
        endpoint={{
          id: "endpoint_custom_qol",
          name: "Quality of life score at Week 24",
          text: "Change in patient-reported quality of life index at Week 24.",
          levelDecode: "Exploratory Endpoint",
        }}
        lineage={demoLineage}
      />
    );

    expect(screen.getByText("Partial lineage")).toBeTruthy();
    expect(screen.getAllByText("Missing")).toHaveLength(5);

    const throwingContext: EndpointLineageContext = {
      ...demoLineage,
      lineageIndex: {
        trace: () => {
          throw new RangeError("Unknown origin");
        },
        displayOf: () => undefined,
      },
    };
    const chain = resolveEndpointLineageChain(
      {
        id: "endpoint_sysbp_cfb_w12",
        name: "SYSBP change at Week 12",
      },
      throwingContext
    );
    expect(chain.status).toBe("partial");
    expect(chain.stages).toHaveLength(6);
  });

  it("uses IntentLink and public @/lib/study-data exports without importing next/link or internals", () => {
    const sourcePath = path.resolve(
      process.cwd(),
      "components/study-workspace/EndpointLineage.tsx"
    );
    const source = fs.readFileSync(sourcePath, "utf8");
    expect(source).toContain("@/components/ui/IntentLink");
    expect(source).toContain("@/lib/study-data");
    expect(source).not.toMatch(/from\s+["']next\/link["']/);
    expect(source).not.toMatch(/lib\/study-data\/internal/);
  });
});
