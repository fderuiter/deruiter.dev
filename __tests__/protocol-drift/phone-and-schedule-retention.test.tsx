// @vitest-environment jsdom
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ProtocolDriftGame } from "@/components/protocol-drift/ProtocolDriftGame";
import { DebriefModal } from "@/components/protocol-drift/Modals";
import { useProtocolDriftSession } from "@/components/protocol-drift/useProtocolDriftSession";
import { useProtocolDriftStore } from "@/components/protocol-drift/store";
import { CNS_NEURO_PRESET, exportStudyToUsdmObject } from "@/lib/crf";
import {
  adaptUsdmScheduleToProtocolDrift,
  createProtocolDriftEngine,
  minuteAt,
  type Scorecard,
} from "@/lib/protocol-drift";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";
import { installFlowMocks } from "./ui-helpers";

vi.mock("@/lib/audio", () => ({
  getSoundEngine: () => ({ isSoundAllowed: () => false, playTone: vi.fn() }),
}));

function makeMinimalScorecard(): Scorecard {
  return {
    score: 100,
    assisted: false,
    trialDurationDays: 28,
    queryRestraintRatio: 1,
    queryRestraintLabel: "Gold Standard Auditor",
    queriesSent: 2,
    evidenceLinkedQueries: 2,
    goodwill: { "SITE-A": 90, "SITE-B": 85, "SITE-C": 88 },
    meanGoodwill: 87.7,
    badges: [],
    integrityPassed: true,
    chipCount: 4,
    wireCount: 4,
    rejectedCommands: 0,
    fabricatedBits: 0,
    efficiency: [],
    efficiencyScore: 0,
    medals: 0,
  };
}

describe("useProtocolDriftSession.init schedule retention", () => {
  afterEach(() => {
    useProtocolDriftSession.getState().dispose();
  });

  it("retains runSchedule when schedule is undefined, clears it on null, and replaces it on a new schedule", async () => {
    const tavrSchedule = adaptUsdmScheduleToProtocolDrift(TAVR_SAVR_USDM);
    const neuroSchedule = adaptUsdmScheduleToProtocolDrift(
      exportStudyToUsdmObject(CNS_NEURO_PRESET)
    );

    const session = useProtocolDriftSession.getState();

    // 1. Initialize with workspace schedule
    await session.init("full", 101, tavrSchedule);
    expect(useProtocolDriftSession.getState().view?.studyId).toBe(
      "DEV-2026-VALVE-RCT"
    );

    // 2. Re-init without schedule (undefined) retains active workspace schedule
    await session.init("full");
    expect(useProtocolDriftSession.getState().view?.studyId).toBe(
      "DEV-2026-VALVE-RCT"
    );
    expect(useProtocolDriftSession.getState().view?.seed).toBe(101);

    // 3. Re-init with a new seed and undefined schedule retains active workspace schedule
    await session.init("full", 777);
    expect(useProtocolDriftSession.getState().view?.studyId).toBe(
      "DEV-2026-VALVE-RCT"
    );
    expect(useProtocolDriftSession.getState().view?.seed).toBe(777);

    // 4. Re-init with a new adapted schedule replaces the active schedule
    await session.init("full", undefined, neuroSchedule);
    expect(useProtocolDriftSession.getState().view?.studyId).toBe(
      neuroSchedule.studyId
    );

    // 5. Explicit null clears the active schedule back to classic PD-101
    await session.init("full", undefined, null);
    expect(useProtocolDriftSession.getState().view?.studyId).toBe("PD-101");
  });
});

describe("ProtocolDriftGame phone text-first mode & schedule transitions", () => {
  beforeAll(() => installFlowMocks());

  afterEach(() => {
    useProtocolDriftStore.getState().dispose();
    cleanup();
  });

  it("opens PipelineTextView by default in phone mode, supports adding chips, wiring, loading references, wave inspection, and toggling canvas", async () => {
    const tavrSchedule = adaptUsdmScheduleToProtocolDrift(TAVR_SAVR_USDM);
    render(<ProtocolDriftGame schedule={tavrSchedule} phoneMode />);

    // Briefing shows active study ID
    await screen.findByRole("dialog", {
      name: /Trial Briefing: Study DEV-2026-VALVE-RCT/,
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /accept assignment/i })
      );
    });

    // HeaderBar displays active study ID
    expect(screen.getByTestId("active-study-id").textContent).toContain(
      "Study DEV-2026-VALVE-RCT"
    );

    // PipelineTextView is open by default on phone
    const textView = screen.getByTestId("pipeline-text-view");
    expect(textView.hasAttribute("open")).toBe(true);

    // Canvas is collapsed by default and can be toggled open/closed
    const canvasToggle = screen.getByRole("button", {
      name: "Show interactive canvas",
    });
    expect(canvasToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("conservation-wall")).toBeNull();

    // Add two chips via PipelineTextView's accessible CHIP_SPECS control
    const chipSelect = screen.getByLabelText("Add chip");
    const addChipButton = screen.getByRole("button", { name: "Add chip" });

    await act(async () => {
      fireEvent.change(chipSelect, { target: { value: "SourceIngest" } });
    });
    await act(async () => {
      fireEvent.click(addChipButton);
    });

    await act(async () => {
      fireEvent.change(chipSelect, { target: { value: "ExtractField" } });
    });
    await act(async () => {
      fireEvent.click(addChipButton);
    });

    expect(useProtocolDriftStore.getState().nodes).toHaveLength(2);
    const [ingest, extract] = useProtocolDriftStore.getState().nodes;

    // Wire the two chips via PipelineTextView
    await act(async () => {
      fireEvent.change(screen.getByLabelText("From output"), {
        target: { value: `${ingest.id}::raw_entry` },
      });
      fireEvent.change(screen.getByLabelText("To input"), {
        target: { value: `${extract.id}::in` },
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    });
    expect(useProtocolDriftStore.getState().edges).toHaveLength(1);

    // Inspect waves section in PipelineTextView
    const wavesSection = screen.getByRole("region", { name: "Study waves" });
    expect(wavesSection.textContent).toContain("DEV-2026-VALVE-RCT");
    expect(wavesSection.textContent).toContain("Wave 1");

    // Load a reference pipeline
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Load a reference pipeline/), {
        target: { value: "tracer" },
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load" }));
    });
    expect(
      useProtocolDriftStore.getState().nodes.length
    ).toBeGreaterThanOrEqual(4);

    // Toggle interactive canvas open and back collapsed
    await act(async () => {
      fireEvent.click(canvasToggle);
    });
    expect(
      screen
        .getByRole("button", { name: "Hide interactive canvas" })
        .getAttribute("aria-expanded")
    ).toBe("true");
    expect(screen.getByTestId("conservation-wall")).toBeTruthy();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Hide interactive canvas" })
      );
    });
    expect(screen.queryByTestId("conservation-wall")).toBeNull();
  });

  it("preserves active workspace schedule when clicking Start the full study after tracer completion", async () => {
    const tavrSchedule = adaptUsdmScheduleToProtocolDrift(TAVR_SAVR_USDM);
    render(<ProtocolDriftGame schedule={tavrSchedule} phoneMode />);

    await screen.findByRole("dialog", {
      name: /Trial Briefing: Study DEV-2026-VALVE-RCT/,
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText(/Tracer bullet/));
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /accept assignment/i })
      );
    });

    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Load a reference pipeline/), {
        target: { value: "tracer" },
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Run Local Test" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Publish Revision" }));
    });
    await act(async () => {
      await useProtocolDriftStore
        .getState()
        .command({ type: "ADVANCE_TO", minute: minuteAt(14, 23, 59) });
    });

    const dialog = await screen.findByRole("dialog", {
      name: /Tracer Complete/,
    });

    // Click "Start the full study" inside WaveReviewModal
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Start the full study" })
    );

    await waitFor(() =>
      expect(useProtocolDriftStore.getState().snapshot?.fsmState).toBe("BRIEF")
    );
    expect(useProtocolDriftStore.getState().view?.studyId).toBe(
      "DEV-2026-VALVE-RCT"
    );
    expect(screen.getByTestId("active-study-id").textContent).toContain(
      "Study DEV-2026-VALVE-RCT"
    );
  });

  it("displays active study ID in DebriefModal and preserves workspace schedule on restart actions", async () => {
    const tavrSchedule = adaptUsdmScheduleToProtocolDrift(TAVR_SAVR_USDM);
    await useProtocolDriftStore.getState().init("full", 101, tavrSchedule);
    const engine = createProtocolDriftEngine({
      seed: 101,
      schedule: tavrSchedule,
    });
    const view = engine.view();

    render(
      <DebriefModal
        scorecard={makeMinimalScorecard()}
        view={view}
        onClose={vi.fn()}
      />
    );

    const studyLine = screen.getByTestId("debrief-study-id");
    expect(studyLine.textContent).toContain("Study DEV-2026-VALVE-RCT");
    expect(studyLine.textContent).toContain(tavrSchedule.studyTitle);

    // "Start a new study" keeps workspace schedule and seed
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Start a new study" })
      );
    });
    expect(useProtocolDriftStore.getState().view?.studyId).toBe(
      "DEV-2026-VALVE-RCT"
    );
    expect(useProtocolDriftStore.getState().view?.seed).toBe(101);

    // "Try another study" keeps workspace schedule and rotates seed
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Try another study" })
      );
    });
    expect(useProtocolDriftStore.getState().view?.studyId).toBe(
      "DEV-2026-VALVE-RCT"
    );
    expect(useProtocolDriftStore.getState().view?.seed).not.toBe(101);
  });
});
