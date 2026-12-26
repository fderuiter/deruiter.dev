import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { StudyDataWorkbench } from "@/components/study-data/StudyDataWorkbench";
import { DEMO_301_STUDY, SUBJECT_COUNT_LIMITS } from "@/lib/study-data";

const coreLoaderState = vi.hoisted(() => ({
  calls: 0,
  shouldFail: true,
}));

vi.mock("@/lib/study-data/review", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/study-data/review")>();
  return {
    ...actual,
    loadRecordedCoreFindings: vi.fn(async () => {
      coreLoaderState.calls += 1;
      if (coreLoaderState.shouldFail) {
        throw new Error("Chunk load failed");
      }
      return actual.loadRecordedCoreFindings();
    }),
  };
});

const { design } = DEMO_301_STUDY;
const scheduleDesign = {
  studyId: DEMO_301_STUDY.studyId,
  title: DEMO_301_STUDY.title,
  phase: design.phase,
  blinding: design.blinding,
  arms: design.arms.map((arm) => ({ id: arm.id, name: arm.name })),
  visits: design.visits.map((visit) => ({
    id: visit.id,
    name: visit.name,
    visitNum: visit.visitNum,
    targetDay: visit.targetDay,
    windowBefore: visit.windowBefore,
    windowAfter: visit.windowAfter,
  })),
  activities: design.activities.map((activity) => ({
    id: activity.id,
    name: activity.name,
    domain: activity.domain,
    tests: activity.assessments.map((assessment) => assessment.testCode),
  })),
  schedule: design.schedule.map((cell) => ({
    visitId: cell.visitId,
    activityId: cell.activityId,
  })),
};

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  if (typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
  }
});

afterEach(() => {
  cleanup();
  coreLoaderState.calls = 0;
  coreLoaderState.shouldFail = true;
});

describe("StudyDataWorkbench CDISC CORE inline retry", () => {
  it("retries loadRecordedCoreFindings inline without reloading the page", async () => {
    render(
      <StudyDataWorkbench
        design={scheduleDesign}
        definitionCounts={{
          arms: design.arms.length,
          visits: design.visits.length,
          activities: design.activities.length,
          scheduled: design.schedule.length,
        }}
        limits={SUBJECT_COUNT_LIMITS}
        defaults={{ seed: 301, nSubjects: 30 }}
      />
    );

    await waitFor(
      () => expect(screen.getByText(/^Run 1: 30 subjects/)).toBeTruthy(),
      { timeout: 30_000 }
    );

    fireEvent.click(screen.getByRole("tab", { name: "Conformance" }));
    const heading = await screen.findByRole("heading", {
      name: "CDISC CORE on this run",
    });
    const section = heading.closest("section");
    if (!section) throw new Error("No CORE section");

    await waitFor(() =>
      expect(
        within(section).getByText(
          /The recorded CDISC CORE results could not be loaded\./
        )
      ).toBeTruthy()
    );
    expect(coreLoaderState.calls).toBe(1);

    coreLoaderState.shouldFail = false;
    fireEvent.click(within(section).getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(
        within(section).getByText(/only the local rules above/)
      ).toBeTruthy()
    );
    expect(coreLoaderState.calls).toBe(2);
  });

  it("queries and exports datasets and conformance findings via the worker session", async () => {
    const createObjectUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:study-data-test");
    const revokeObjectUrl = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    try {
      render(
        <StudyDataWorkbench
          design={scheduleDesign}
          definitionCounts={{
            arms: design.arms.length,
            visits: design.visits.length,
            activities: design.activities.length,
            scheduled: design.schedule.length,
          }}
          limits={SUBJECT_COUNT_LIMITS}
          defaults={{ seed: 301, nSubjects: 30 }}
        />
      );

      await waitFor(
        () => expect(screen.getByText(/^Run 1: 30 subjects/)).toBeTruthy(),
        { timeout: 30_000 }
      );

      fireEvent.click(screen.getByRole("tab", { name: "Datasets" }));
      const searchInput = await screen.findByLabelText("Search rows");
      fireEvent.change(searchInput, { target: { value: "DEMO-301" } });

      const exportFilteredDataset = await screen.findByRole("button", {
        name: "Export filtered CSV",
      });
      fireEvent.click(exportFilteredDataset);
      await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(1));

      const exportAllDataset = screen.getByRole("button", {
        name: "Export all CSV",
      });
      fireEvent.click(exportAllDataset);
      await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(2));

      fireEvent.click(screen.getByRole("tab", { name: "Conformance" }));
      const findingsSearch = await screen.findByLabelText("Search findings");
      fireEvent.change(findingsSearch, { target: { value: "SD" } });

      const exportFilteredFindings = await screen.findByRole("button", {
        name: "Export filtered CSV",
      });
      fireEvent.click(exportFilteredFindings);
      await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(3));

      const exportAllFindings = screen.getByRole("button", {
        name: "Export all CSV",
      });
      fireEvent.click(exportAllFindings);
      await waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(4));
      expect(clickSpy).toHaveBeenCalledTimes(4);
    } finally {
      createObjectUrl.mockRestore();
      revokeObjectUrl.mockRestore();
      clickSpy.mockRestore();
    }
  });
});
