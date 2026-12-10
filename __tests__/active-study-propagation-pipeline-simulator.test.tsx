import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { ProtocolDriftGame } from "@/components/protocol-drift/ProtocolDriftGame";
import { ProtocolDriftWorkspaceBar } from "@/components/protocol-drift/ProtocolDriftWorkspaceBar";
import { useProtocolDriftStore } from "@/components/protocol-drift/store";
import { CNS_NEURO_PRESET, exportStudyToUsdmObject } from "@/lib/crf";
import {
  adaptUsdmScheduleToProtocolDrift,
  createProtocolDriftEngine,
  validateUsdmForProtocolDrift,
} from "@/lib/protocol-drift";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";
import { resetMockStorage } from "./helpers/storage-mock";

describe("Pipeline Simulator active study propagation", () => {
  beforeEach(() => {
    resetMockStorage("localStorage");
    resetMockStorage("sessionStorage");
    useProtocolDriftStore.getState().dispose();
  });

  afterEach(() => {
    useProtocolDriftStore.getState().dispose();
    cleanup();
  });

  it("drives ProtocolDriftEngine study ID, title, wave release days, and amendment timing from an adapted USDM schedule", () => {
    const schedule = adaptUsdmScheduleToProtocolDrift(TAVR_SAVR_USDM);
    expect(schedule.source).toBe("workspace");
    expect(schedule.studyId).toBe("DEV-2026-VALVE-RCT");

    const engine = createProtocolDriftEngine({
      seed: 101,
      schedule,
    });
    const view = engine.view();
    expect(view.studyId).toBe("DEV-2026-VALVE-RCT");
    expect(view.studyTitle).toBe(schedule.studyTitle);
    expect(view.schedule?.amendmentDay).toBe(schedule.amendmentDay);
    expect(view.schedule?.waves.map((w) => w.releaseDay)).toEqual(
      schedule.waves.map((w) => w.releaseDay)
    );
    expect(view.schedule?.visits.length).toBe(schedule.visits.length);
  });

  it("reinitializes ProtocolDriftGame and clears stale state when toggling between active workspace study and classic PD-101", async () => {
    const neuroUsdm = exportStudyToUsdmObject(CNS_NEURO_PRESET);
    const workspaceSchedule = adaptUsdmScheduleToProtocolDrift(neuroUsdm);
    const classicSchedule = adaptUsdmScheduleToProtocolDrift(neuroUsdm, {
      source: "pd-101",
    });

    const { rerender } = render(
      <ProtocolDriftGame schedule={workspaceSchedule} />
    );

    await waitFor(() => {
      expect(useProtocolDriftStore.getState().view?.studyId).toBe(
        workspaceSchedule.studyId
      );
    });
    expect(
      screen.getAllByText(new RegExp(workspaceSchedule.studyId)).length
    ).toBeGreaterThan(0);

    // Toggle to classic PD-101 preset: engine reinitializes and clears stale state.
    rerender(<ProtocolDriftGame schedule={classicSchedule} />);
    await waitFor(() => {
      expect(useProtocolDriftStore.getState().view?.studyId).toBe("PD-101");
    });
    expect(screen.getAllByText(/PD-101/).length).toBeGreaterThan(0);
  });

  it("shows an accessible fallback alert and falls back to PD-101 when the active workspace draft is incomplete", async () => {
    expect(
      validateUsdmForProtocolDrift({ study: { versions: [] } }).valid
    ).toBe(false);

    const brokenUsdm = structuredClone(
      exportStudyToUsdmObject(CNS_NEURO_PRESET)
    );
    const firstDesign = brokenUsdm.study?.versions?.[0]?.studyDesigns?.[0];
    if (firstDesign) {
      firstDesign.encounters = [];
    }

    const repository = createStudyRepositoryClient();
    await repository.initialize();
    await repository.activateOrImportUsdm("BROKEN-EMPTY-01", brokenUsdm);

    render(<ProtocolDriftWorkspaceBar repository={repository} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/PD-101/i);
    expect(alert.textContent).toMatch(/zero encounters/i);

    // Classic PD-101 preset button remains interactive.
    fireEvent.click(
      screen.getByRole("button", { name: "Classic PD-101 preset" })
    );
    expect(screen.getByText(/PD-101 — Phase II Orthostatic/)).toBeTruthy();

    repository.dispose();
  });
});
