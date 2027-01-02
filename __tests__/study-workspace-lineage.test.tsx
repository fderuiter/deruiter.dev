/**
 * @vitest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createStudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { StudyDataWorkbench } from "@/components/study-data/StudyDataWorkbench";
import {
  toDefinitionCounts,
  toScheduleDesign,
} from "@/components/study-data/schedule-design";
import {
  EndpointLineage,
  resolveEndpointLineageChain,
  type EndpointLineageContext,
} from "@/components/study-workspace/EndpointLineage";
import {
  STUDY_LINEAGE_PROTOCOL_VERSION,
  createEndpointLineageContext,
  createStudyLineageHost,
  type StudyLineageCommand,
  type StudyLineageResponse,
} from "@/components/study-workspace/lineage-host";
import { StudyAnalysisPanel } from "@/components/study-workspace/StudyAnalysisPanel";
import type { StudyApplyFn } from "@/components/study-workspace/StudyDesignGrid";
import { StudyNarrativePanel } from "@/components/study-workspace/StudyNarrativePanel";
import { StudyStudioWorkspace } from "@/components/study-workspace/StudyStudioWorkspace";
import { useStudyPipelineLineage } from "@/components/study-workspace/useStudyPipelineLineage";
import {
  DEFAULT_SEED,
  DEMO_301_STUDY,
  DEMO_301_USDM,
  SUBJECT_COUNT_LIMITS,
  buildTlfOutputs,
  createLineageIndex,
  runPipeline,
} from "@/lib/study-data";
import {
  STUDY_ENDPOINT_LEVELS,
  TAVR_SAVR_USDM,
  addStudyEndpoint,
  applyStudyEdit,
  createBlankStudyWorkspace,
  emptyStudyEditHistory,
  importUsdmStudy,
  projectStudyNarrative,
  type StudyWorkspace,
} from "@/lib/study-workspace";

class FakeLineageWorker {
  static instances: FakeLineageWorker[] = [];
  onmessage: ((event: MessageEvent<StudyLineageResponse>) => void) | null =
    null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly posted: StudyLineageCommand[] = [];
  terminated = false;

  constructor() {
    FakeLineageWorker.instances.push(this);
  }

  postMessage(command: StudyLineageCommand) {
    this.posted.push(command);
  }

  terminate() {
    this.terminated = true;
  }

  reply(response: StudyLineageResponse) {
    this.onmessage?.(
      fromPartial<MessageEvent<StudyLineageResponse>>({ data: response })
    );
  }

  fail(message = "Worker script blocked") {
    const preventDefault = vi.fn();
    const event = fromPartial<ErrorEvent>({ message, preventDefault });
    this.onerror?.(event);
    return { preventDefault };
  }
}

function useFakeLineageWorker() {
  FakeLineageWorker.instances = [];
  vi.stubGlobal("Worker", FakeLineageWorker);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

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

  it("renders complete lineage chains beside every endpoint in StudyNarrativePanel with min-h-11 encoded links without mutating workspace", () => {
    const snapshotBefore = JSON.stringify(demoWorkspace);
    render(
      <StudyNarrativePanel
        studyId="DEMO-301"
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
      expect(link.getAttribute("href")).toBe(
        `/study-data?study=DEMO-301&endpoint=${encodeURIComponent(expected.id)}`
      );
      expect(link.className).toContain("min-h-11");
      expect(link.className).toContain("inline-flex");
    }

    expect(JSON.stringify(demoWorkspace)).toBe(snapshotBefore);
  });

  it("renders complete lineage chains beside estimand target endpoints in StudyAnalysisPanel", () => {
    const snapshotBefore = JSON.stringify(demoWorkspace);
    render(
      <StudyAnalysisPanel
        studyId="DEMO-301"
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
      const link = within(region).getByRole("link", {
        name: "Inspect in Study Data Pipeline",
      });
      expect(link.getAttribute("href")).toBe(
        `/study-data?study=DEMO-301&endpoint=${encodeURIComponent(expected.id)}`
      );
      expect(link.className).toContain("min-h-11");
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
        studyId="DEMO-301"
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

  it("renders a clear fallback state with min-h-11 URL-encoded handoff links when a study has no pipeline run", () => {
    render(
      <StudyNarrativePanel
        studyId="STUDY 1/A&B"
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
    expect(links[0].className).toContain("min-h-11");
    expect(links[0].className).toContain("inline-flex");
    const href = links[0].getAttribute("href") ?? "";
    expect(href).toMatch(/^\/study-data\?study=STUDY\+1%2FA%26B&endpoint=/);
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
        studyId="DEMO-301"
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

  it("renders a reserved-height aria-busy skeleton while lineage derivation is loading", () => {
    render(
      <EndpointLineage
        endpoint={{
          id: "endpoint_sysbp_cfb_w12",
          name: "SYSBP change at Week 12",
        }}
        studyId="DEMO-301"
        lineage={null}
        loading
      />
    );

    const region = screen.getByRole("region", {
      name: "Pipeline lineage for SYSBP change at Week 12",
    });
    expect(region.getAttribute("aria-busy")).toBe("true");
    expect(within(region).getByText("Deriving lineage…")).toBeTruthy();
  });

  it("uses IntentLink and public @/lib/study-data exports without importing next/link, internals, or worker cycles", () => {
    const endpointSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "components/study-workspace/EndpointLineage.tsx"
      ),
      "utf8"
    );
    expect(endpointSource).toContain("@/components/ui/IntentLink");
    expect(endpointSource).toContain("@/lib/study-data");
    expect(endpointSource).toContain("./lineage-protocol");
    expect(endpointSource).not.toMatch(/from\s+["']\.\/lineage-host["']/);
    expect(endpointSource).not.toMatch(/from\s+["']next\/link["']/);
    expect(endpointSource).not.toMatch(/lib\/study-data\/internal/);

    const hookSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "components/study-workspace/useStudyPipelineLineage.ts"
      ),
      "utf8"
    );
    expect(hookSource).toContain("./lineage-protocol");
    expect(hookSource).not.toMatch(/from\s+["']\.\/lineage-host["']/);

    const protocolSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "components/study-workspace/lineage-protocol.ts"
      ),
      "utf8"
    );
    expect(protocolSource).not.toMatch(
      /import\s+(?!type\b)[^;]*from\s+["']@\/lib\/(study-data|clinical-standards)["']/
    );
    expect(protocolSource).not.toContain("DEFAULT_LINEAGE_LIMIT");

    const hostSource = fs.readFileSync(
      path.resolve(process.cwd(), "components/study-workspace/lineage-host.ts"),
      "utf8"
    );
    expect(hostSource).toContain("@/lib/study-data");
    expect(hostSource).not.toMatch(/lib\/study-data\/internal/);
    expect(hostSource).not.toMatch(/from\s+["']\.\/Study/);
    expect(hostSource).not.toMatch(/from\s+["']\.\/useStudy/);
    expect(hostSource).not.toMatch(/from\s+["']\.\/EndpointLineage/);

    const workerSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "components/study-workspace/lineage.worker.ts"
      ),
      "utf8"
    );
    expect(workerSource).toContain("./lineage-host");
    expect(workerSource).not.toMatch(/from\s+["']react["']/);
    expect(workerSource).not.toMatch(/from\s+["']\.\/Study/);
    expect(workerSource).not.toMatch(/from\s+["']\.\/useStudy/);
    expect(workerSource).not.toMatch(/from\s+["']\.\/EndpointLineage/);
  });
});

describe("Study lineage worker host and useStudyPipelineLineage", () => {
  it("resolves live USDM studies and falls back cleanly for unsupported/blank studies without mutating workspace", () => {
    const tavrSnapshot = JSON.stringify(tavrWorkspace);
    const blankSnapshot = JSON.stringify(blankWorkspace);
    const responses: StudyLineageResponse[] = [];
    const host = createStudyLineageHost((res) => responses.push(res), {
      nSubjects: 12,
    });

    const tavrEndpoints = projectStudyNarrative(
      tavrWorkspace
    ).objectives.flatMap((obj) =>
      obj.endpoints.map((ep) => ({
        id: ep.id,
        name: ep.name,
        text: ep.text,
        levelDecode: ep.level?.decode,
        purpose: ep.purpose,
      }))
    );

    host.receive({
      protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
      kind: "resolve",
      sequenceId: 1,
      studyId: "tavr-savr",
      revisionId: tavrWorkspace.revision.id,
      usdm: tavrWorkspace.usdm,
      selection: tavrWorkspace.selection,
      endpoints: tavrEndpoints,
    });

    host.receive({
      protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
      kind: "resolve",
      sequenceId: 2,
      studyId: "blank",
      revisionId: blankWorkspace.revision.id,
      usdm: blankWorkspace.usdm,
      selection: blankWorkspace.selection,
      endpoints: [],
    });

    expect(responses).toHaveLength(2);
    expect(responses[0].kind).toBe("result");
    if (responses[0].kind === "result") {
      expect(["ready", "no-run"]).toContain(responses[0].lineage.status);
    }
    expect(responses[1]).toMatchObject({
      kind: "result",
      sequenceId: 2,
      lineage: {
        studyId: "blank",
        revisionId: blankWorkspace.revision.id,
        status: "no-run",
        chains: {},
      },
    });
    expect(JSON.stringify(tavrWorkspace)).toBe(tavrSnapshot);
    expect(JSON.stringify(blankWorkspace)).toBe(blankSnapshot);
    host.dispose();
  });

  it("shows aria-busy skeleton on Narrative tab switch without synchronous pipeline execution and updates when worker replies", async () => {
    useFakeLineageWorker();
    const repository = createStudyRepositoryClient();
    await repository.initialize();

    render(<StudyStudioWorkspace repository={repository} />);

    const studySelect = await screen.findByLabelText("Active study");
    fireEvent.change(studySelect, { target: { value: "DEMO-301" } });

    const narrativeTab = await screen.findByRole("tab", {
      name: /Narrative/i,
    });
    // Design tab is active initially: no lineage worker should be created yet.
    expect(FakeLineageWorker.instances).toHaveLength(0);

    fireEvent.click(narrativeTab);

    // Immediately renders loading skeleton while worker request is in flight.
    const busyRegions = await screen.findAllByRole("region", {
      name: /Pipeline lineage for/i,
    });
    expect(busyRegions.length).toBeGreaterThan(0);
    expect(busyRegions[0].getAttribute("aria-busy")).toBe("true");
    expect(FakeLineageWorker.instances).toHaveLength(1);

    const [worker] = FakeLineageWorker.instances;
    const resolveCmd = worker.posted.find((cmd) => cmd.kind === "resolve");
    expect(resolveCmd).toBeDefined();
    if (!resolveCmd || resolveCmd.kind !== "resolve") {
      throw new Error("Expected resolve command");
    }
    expect(resolveCmd.studyId).toBe("DEMO-301");
    const firstEndpoint = resolveCmd.endpoints[0];
    expect(firstEndpoint).toBeDefined();

    // Respond with a resolved chain map from the worker.
    const demoChain = resolveEndpointLineageChain(
      {
        id: firstEndpoint.id,
        name: firstEndpoint.name,
      },
      demoLineage
    );
    act(() => {
      worker.reply({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: resolveCmd.sequenceId,
        lineage: {
          studyId: resolveCmd.studyId,
          revisionId: resolveCmd.revisionId,
          status: "ready",
          chains: {
            [firstEndpoint.id]: demoChain,
          },
        },
      });
    });

    await waitFor(() => {
      const region = screen.getByRole("region", {
        name: `Pipeline lineage for ${firstEndpoint.name}`,
      });
      expect(region.getAttribute("aria-busy")).toBeNull();
      expect(within(region).getByText("Complete 6-stage chain")).toBeTruthy();
    });

    repository.dispose();
  });

  it("recomputes lineage on live workspace edits and drops stale worker responses by sequenceId", () => {
    useFakeLineageWorker();

    function HookHarness({
      workspace,
    }: {
      readonly workspace: StudyWorkspace;
    }) {
      const { lineage, loading } = useStudyPipelineLineage({
        studyId: "DEMO-301",
        workspace,
        enabled: true,
      });
      return (
        <div
          data-testid="hook-state"
          data-loading={String(loading)}
          data-revision={
            lineage && "revisionId" in lineage ? lineage.revisionId : ""
          }
          data-chain-count={
            lineage && "chains" in lineage
              ? String(Object.keys(lineage.chains).length)
              : "0"
          }
        />
      );
    }

    const { rerender } = render(<HookHarness workspace={demoWorkspace} />);
    const [worker] = FakeLineageWorker.instances;
    const firstResolve = worker.posted.find((cmd) => cmd.kind === "resolve");
    expect(firstResolve?.kind).toBe("resolve");
    if (!firstResolve || firstResolve.kind !== "resolve") {
      throw new Error("Expected first resolve command");
    }

    // Edit workspace to produce a new revision before first worker response arrives.
    const firstObjectiveId =
      projectStudyNarrative(demoWorkspace).objectives[0].id;
    const editedWorkspace = applyStudyEdit(
      demoWorkspace,
      emptyStudyEditHistory(),
      addStudyEndpoint(demoWorkspace, {
        objectiveId: firstObjectiveId,
        name: "Custom biomarker at Week 8",
        levelCode: STUDY_ENDPOINT_LEVELS[0].code,
        purpose: "Exploratory",
        text: "Change in custom biomarker at Week 8.",
      })
    ).workspace;
    expect(editedWorkspace.revision.id).not.toBe(demoWorkspace.revision.id);

    rerender(<HookHarness workspace={editedWorkspace} />);
    const resolveCommands = worker.posted.filter(
      (cmd) => cmd.kind === "resolve"
    );
    expect(resolveCommands).toHaveLength(2);
    const secondResolve = resolveCommands[1];
    expect(secondResolve.sequenceId).toBeGreaterThan(firstResolve.sequenceId);

    // Deliver stale response for first sequenceId — must be dropped.
    act(() => {
      worker.reply({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: firstResolve.sequenceId,
        lineage: {
          studyId: "DEMO-301",
          revisionId: demoWorkspace.revision.id,
          status: "ready",
          chains: {},
        },
      });
    });

    const stateNode = screen.getByTestId("hook-state");
    expect(stateNode.getAttribute("data-loading")).toBe("true");
    expect(stateNode.getAttribute("data-revision")).toBe("");

    // Deliver fresh response for second sequenceId — must be accepted.
    act(() => {
      worker.reply({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: secondResolve.sequenceId,
        lineage: {
          studyId: "DEMO-301",
          revisionId: editedWorkspace.revision.id,
          status: "ready",
          chains: {
            endpoint_sysbp_cfb_w12: resolveEndpointLineageChain(
              { id: "endpoint_sysbp_cfb_w12", name: "SYSBP change at Week 12" },
              demoLineage
            ),
          },
        },
      });
    });

    expect(stateNode.getAttribute("data-loading")).toBe("false");
    expect(stateNode.getAttribute("data-revision")).toBe(
      editedWorkspace.revision.id
    );
    expect(stateNode.getAttribute("data-chain-count")).toBe("1");
  });

  it("falls back asynchronously to the in-thread host when worker.onerror fires before the first reply", async () => {
    useFakeLineageWorker();

    function FallbackHarness() {
      const { lineage, loading } = useStudyPipelineLineage({
        studyId: "DEMO-301",
        workspace: demoWorkspace,
        enabled: true,
      });
      return (
        <div
          data-testid="fallback-state"
          data-loading={String(loading)}
          data-status={lineage && "status" in lineage ? lineage.status : ""}
          data-has-sysbp={
            lineage &&
            "chains" in lineage &&
            lineage.chains.endpoint_sysbp_cfb_w12?.status === "complete"
              ? "true"
              : "false"
          }
        />
      );
    }

    render(<FallbackHarness />);
    expect(
      screen.getByTestId("fallback-state").getAttribute("data-loading")
    ).toBe("true");

    const [worker] = FakeLineageWorker.instances;
    let errorEvent: { preventDefault: ReturnType<typeof vi.fn> } | undefined;
    act(() => {
      errorEvent = worker.fail("CSP blocked worker");
    });
    expect(errorEvent?.preventDefault).toHaveBeenCalled();
    expect(worker.terminated).toBe(true);

    await waitFor(
      () => {
        const node = screen.getByTestId("fallback-state");
        expect(node.getAttribute("data-loading")).toBe("false");
        expect(node.getAttribute("data-status")).toBe("ready");
        expect(node.getAttribute("data-has-sysbp")).toBe("true");
      },
      { timeout: 30_000 }
    );
  }, 35_000);

  it("surfaces worker error responses in EndpointLineage with Retry without caching no-run and re-dispatches on Retry", async () => {
    useFakeLineageWorker();
    const repository = createStudyRepositoryClient();
    await repository.initialize();

    render(<StudyStudioWorkspace repository={repository} />);

    const studySelect = await screen.findByLabelText("Active study");
    fireEvent.change(studySelect, { target: { value: "DEMO-301" } });

    const narrativeTab = await screen.findByRole("tab", {
      name: /Narrative/i,
    });
    fireEvent.click(narrativeTab);

    await screen.findAllByRole("region", {
      name: /Pipeline lineage for/i,
    });
    const [worker] = FakeLineageWorker.instances;
    const firstResolve = worker.posted.find((cmd) => cmd.kind === "resolve");
    if (!firstResolve || firstResolve.kind !== "resolve") {
      throw new Error("Expected initial resolve command");
    }

    // Worker returns an error response instead of a result.
    act(() => {
      worker.reply({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "error",
        sequenceId: firstResolve.sequenceId,
        message: "Lineage host failed to load.",
      });
    });

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0].textContent).toContain("Pipeline lineage failed:");
    expect(alerts[0].textContent).toContain("Lineage host failed to load.");
    expect(
      screen.queryByText(/No pipeline run recorded for this study yet/i)
    ).toBeNull();

    const retryButtons = screen.getAllByRole("button", { name: "Retry" });
    expect(retryButtons[0].className).toContain("min-h-12");

    // Clicking Retry clears the error and dispatches a fresh resolve command.
    fireEvent.click(retryButtons[0]);

    await waitFor(() => {
      const resolveCommands = worker.posted.filter(
        (cmd) => cmd.kind === "resolve"
      );
      expect(resolveCommands).toHaveLength(2);
    });

    const secondResolve = worker.posted.filter(
      (cmd) => cmd.kind === "resolve"
    )[1];
    if (!secondResolve || secondResolve.kind !== "resolve") {
      throw new Error("Expected retried resolve command");
    }
    const firstEndpoint = secondResolve.endpoints[0];
    const demoChain = resolveEndpointLineageChain(
      { id: firstEndpoint.id, name: firstEndpoint.name },
      demoLineage
    );

    act(() => {
      worker.reply({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: secondResolve.sequenceId,
        lineage: {
          studyId: secondResolve.studyId,
          revisionId: secondResolve.revisionId,
          status: "ready",
          chains: {
            [firstEndpoint.id]: demoChain,
          },
        },
      });
    });

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      const region = screen.getByRole("region", {
        name: `Pipeline lineage for ${firstEndpoint.name}`,
      });
      expect(within(region).getByText("Complete 6-stage chain")).toBeTruthy();
    });

    repository.dispose();
  });

  it("surfaces post-response worker.onerror as error state and spawns a fresh worker on retry", () => {
    useFakeLineageWorker();

    function ErrorRetryHarness({
      workspace,
    }: {
      readonly workspace: StudyWorkspace;
    }) {
      const { lineage, loading, error, retry } = useStudyPipelineLineage({
        studyId: "DEMO-301",
        workspace,
        enabled: true,
      });
      return (
        <div>
          <div
            data-testid="error-harness"
            data-loading={String(loading)}
            data-status={lineage && "status" in lineage ? lineage.status : ""}
            data-error={error ?? ""}
          />
          <button type="button" onClick={retry}>
            Retry lineage
          </button>
        </div>
      );
    }

    const { rerender } = render(
      <ErrorRetryHarness workspace={demoWorkspace} />
    );
    const [firstWorker] = FakeLineageWorker.instances;
    const firstResolve = firstWorker.posted.find(
      (cmd) => cmd.kind === "resolve"
    );
    if (!firstResolve || firstResolve.kind !== "resolve") {
      throw new Error("Expected first resolve command");
    }

    // Complete first resolve so workerRespondedRef becomes true.
    act(() => {
      firstWorker.reply({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: firstResolve.sequenceId,
        lineage: {
          studyId: "DEMO-301",
          revisionId: demoWorkspace.revision.id,
          status: "ready",
          chains: {},
        },
      });
    });

    // Edit workspace to trigger a second resolve on the same worker, then crash it.
    const firstObjectiveId =
      projectStudyNarrative(demoWorkspace).objectives[0].id;
    const editedWorkspace = applyStudyEdit(
      demoWorkspace,
      emptyStudyEditHistory(),
      addStudyEndpoint(demoWorkspace, {
        objectiveId: firstObjectiveId,
        name: "Biomarker at Week 4",
        levelCode: STUDY_ENDPOINT_LEVELS[0].code,
        purpose: "Exploratory",
        text: "Change in biomarker at Week 4.",
      })
    ).workspace;

    rerender(<ErrorRetryHarness workspace={editedWorkspace} />);
    act(() => {
      firstWorker.fail("Uncaught TypeError: Cannot read properties of null");
    });

    const node = screen.getByTestId("error-harness");
    expect(node.getAttribute("data-loading")).toBe("false");
    expect(node.getAttribute("data-status")).toBe("");
    expect(node.getAttribute("data-error")).not.toBe("");
    expect(node.getAttribute("data-error")).not.toMatch(/TypeError/);

    // Clicking retry spawns a fresh worker and dispatches a new resolve command.
    fireEvent.click(screen.getByRole("button", { name: "Retry lineage" }));
    expect(FakeLineageWorker.instances).toHaveLength(2);
    const secondWorker = FakeLineageWorker.instances[1];
    expect(secondWorker.posted.some((cmd) => cmd.kind === "resolve")).toBe(
      true
    );
  });
});

describe("StudyDataWorkbench query parameter arrival context", () => {
  it("reads study and endpoint query parameters on arrival and preserves context", async () => {
    window.history.replaceState(
      null,
      "",
      "/study-data?study=DEMO-301&endpoint=endpoint_sysbp_cfb_w12"
    );
    const repository = createStudyRepositoryClient();

    render(
      <StudyDataWorkbench
        design={toScheduleDesign(DEMO_301_STUDY)}
        definitionCounts={toDefinitionCounts(DEMO_301_STUDY)}
        limits={SUBJECT_COUNT_LIMITS}
        defaults={{ seed: 301, nSubjects: 12 }}
        repository={repository}
      />
    );

    const contextBanner = await screen.findByTestId(
      "study-data-arrival-context"
    );
    expect(contextBanner.textContent).toContain("DEMO-301");
    expect(contextBanner.textContent).toContain("endpoint_sysbp_cfb_w12");

    repository.dispose();
  }, 30_000);
});
