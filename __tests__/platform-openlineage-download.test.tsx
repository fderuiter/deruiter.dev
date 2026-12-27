import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { OpenLineageDownload } from "@/components/platform/governance/OpenLineageDownload";
import {
  DEFAULT_PORTFOLIO_SEED,
  buildWarehouse,
  generatePortfolio,
  platformLineage,
  toOpenLineageEvents,
  type OpenLineageRunEvent,
} from "@/lib/clinical-platform";
import { downloadFile } from "@/lib/download";
import { DEMO_301_STUDY, runPipeline } from "@/lib/study-data";
import { validateOpenLineage } from "./helpers/openlineage-schema";

vi.mock("@/lib/download", () => ({ downloadFile: vi.fn(() => true) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const NAME = /Download OpenLineage events \(JSON\)/;
const { asOf } = buildWarehouse(
  generatePortfolio({ seed: DEFAULT_PORTFOLIO_SEED })
);
const graph = platformLineage(
  runPipeline(DEMO_301_STUDY, { seed: 7, nSubjects: 8 }),
  []
);

describe("OpenLineage download (#3212)", () => {
  it("downloads every run event as schema-valid JSON, dated at the data cut", async () => {
    render(
      <OpenLineageDownload loadGraph={async () => graph} dataCut={asOf} />
    );
    fireEvent.click(screen.getByRole("button", { name: NAME }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));

    const [data, fileName, options] = vi.mocked(downloadFile).mock.calls[0];
    expect(fileName).toBe("openlineage-run-events.json");
    expect(options).toEqual({ mimeType: "application/json" });
    const events = JSON.parse(data as string) as OpenLineageRunEvent[];
    expect(events.length).toBeGreaterThan(0);
    expect(events).toEqual(toOpenLineageEvents(graph, `${asOf}T00:00:00Z`));
    for (const event of events) {
      expect(validateOpenLineage("runEvent", event), event.job.name).toEqual(
        []
      );
    }
  });

  it("says so and downloads nothing when the lineage cannot load, then retries", async () => {
    const loadGraph = vi
      .fn()
      .mockRejectedValueOnce(new Error("worker failed"))
      .mockResolvedValueOnce(graph);
    render(<OpenLineageDownload loadGraph={loadGraph} dataCut={asOf} />);
    fireEvent.click(screen.getByRole("button", { name: NAME }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /could not be built/
    );
    expect(downloadFile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: NAME }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
