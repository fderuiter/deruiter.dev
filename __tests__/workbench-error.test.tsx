import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import * as exploreClient from "@/components/platform/explore/explore-client";
import { Explorer } from "@/components/platform/explore/Explorer";
import * as operationsClient from "@/components/platform/operations/operations-client";
import { OperationsDashboard } from "@/components/platform/operations/OperationsDashboard";
import * as portfolioClient from "@/components/platform/portfolio/portfolio-client";
import { PortfolioDashboard } from "@/components/platform/portfolio/PortfolioDashboard";
import * as governanceClient from "@/components/platform/governance/governance-client";
import { buildGovernanceContent } from "@/components/platform/governance/governance-session";
import { GovernanceWorkspace } from "@/components/platform/governance/GovernanceWorkspace";
import * as pipelineClient from "@/components/study-data/pipeline-client";
import { StudyDataWorkbench } from "@/components/study-data/StudyDataWorkbench";
import { DEMO_301_STUDY, SUBJECT_COUNT_LIMITS } from "@/lib/study-data";
import { A11yProvider } from "@/components/providers/A11yProvider";
import { createStudyRepositoryClient } from "@/components/clinical/study-repository-client";

const RAW_TRUSTED_TYPES_ERROR = new TypeError(
  "Uncaught TypeError: Failed to execute 'importScripts' on 'WorkerGlobalScope': This document requires 'TrustedScriptURL' assignment."
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("formatWorkbenchError", () => {
  it("maps Trusted Types and TrustedScriptURL failures to plain-language copy", () => {
    const raw = new TypeError(
      "Uncaught TypeError: Failed to execute 'importScripts' on 'WorkerGlobalScope': This document requires 'TrustedScriptURL' assignment."
    );
    const formatted = formatWorkbenchError(raw);
    expect(formatted).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL|importScripts|WorkerGlobalScope/i
    );
    expect(formatted).toContain("Retry");
  });

  it("maps WorkerGlobalScope and worker startup errors to plain-language copy", () => {
    const formatted = formatWorkbenchError(
      new Error(
        "Failed to construct 'Worker': Script at 'https://deruiter.dev/x.js' cannot be accessed."
      )
    );
    expect(formatted).not.toMatch(/Failed to construct|https?:\/\//i);
    expect(formatted).toContain("Retry");
  });

  it("maps dynamic chunk loading errors to plain-language copy", () => {
    const formatted = formatWorkbenchError(
      new Error("ChunkLoadError: Loading chunk 42 failed.")
    );
    expect(formatted).not.toMatch(/ChunkLoadError|Loading chunk/i);
    expect(formatted).toContain("Retry");
  });

  it("hides raw JS runtime errors, stack traces, and URLs behind the fallback", () => {
    const customFallback =
      "The dashboard could not load. Select Retry to try again.";
    for (const raw of [
      new TypeError("Cannot read properties of undefined (reading 'rows')"),
      new Error(
        "Uncaught ReferenceError: foo is not defined\n    at bar (https://deruiter.dev/app.js:12:3)"
      ),
      new Error("   "),
      null,
      undefined,
    ]) {
      const formatted = formatWorkbenchError(raw, { fallback: customFallback });
      expect(formatted).toBe(customFallback);
      expect(formatted).not.toMatch(/TypeError|ReferenceError|https?:\/\//);
    }
  });

  it("preserves clean, short domain error messages", () => {
    expect(
      formatWorkbenchError(new Error("The engine did not start: out of memory"))
    ).toBe("The engine did not start: out of memory");
    expect(formatWorkbenchError("No such run.")).toBe("No such run.");
  });
});

describe("WorkbenchErrorBanner", () => {
  it("renders plain-language alert text and an accessible inline Retry button", () => {
    const onRetry = vi.fn();
    render(
      <WorkbenchErrorBanner
        prefix="The dashboard could not be computed: "
        message="The background engine could not start in this browser tab. Select Retry to try again."
        onRetry={onRetry}
      />
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(
      "The dashboard could not be computed: The background engine could not start in this browser tab. Select Retry to try again."
    );
    const retryButton = screen.getByRole("button", { name: "Retry" });
    expect(retryButton.className).toContain("min-h-12");
    fireEvent.click(retryButton);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("omits the Retry button when no onRetry callback is provided", () => {
    render(<WorkbenchErrorBanner message="Plain error message." />);
    expect(screen.getByRole("alert").textContent).toBe("Plain error message.");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

describe("clinical workbenches hide raw TrustedScriptURL errors and offer inline Retry", () => {
  it("Explorer renders plain-language error with inline Retry and retries on click", async () => {
    const explore = vi.fn().mockRejectedValue(RAW_TRUSTED_TYPES_ERROR);
    vi.spyOn(exploreClient, "createExploreClient").mockReturnValue({
      explore,
      dispose: vi.fn(),
    });

    render(<Explorer repository={createStudyRepositoryClient()} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL|importScripts/i
    );
    expect(document.body.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL/i
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(explore).toHaveBeenCalledTimes(2);
    });
  });

  it("OperationsDashboard renders plain-language error with inline Retry and retries on click", async () => {
    const dashboard = vi.fn().mockRejectedValue(RAW_TRUSTED_TYPES_ERROR);
    vi.spyOn(operationsClient, "createOperationsClient").mockReturnValue({
      dashboard,
      dispose: vi.fn(),
    });

    render(<OperationsDashboard repository={createStudyRepositoryClient()} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL|importScripts/i
    );
    expect(document.body.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL/i
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(dashboard).toHaveBeenCalledTimes(2);
    });
  });

  it("PortfolioDashboard renders plain-language error with inline Retry and retries on click", async () => {
    const dashboard = vi.fn().mockRejectedValue(RAW_TRUSTED_TYPES_ERROR);
    vi.spyOn(portfolioClient, "createPortfolioClient").mockReturnValue({
      dashboard,
      forecast: vi.fn(),
      dispose: vi.fn(),
    });

    render(<PortfolioDashboard repository={createStudyRepositoryClient()} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL|importScripts/i
    );
    expect(document.body.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL/i
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(dashboard).toHaveBeenCalledTimes(2);
    });
  });

  it("GovernanceWorkspace renders plain-language lineage error with inline Retry and retries on click", async () => {
    const lineage = vi.fn().mockRejectedValue(RAW_TRUSTED_TYPES_ERROR);
    vi.spyOn(governanceClient, "createGovernanceClient").mockReturnValue({
      governance: vi.fn(),
      lineage,
      dispose: vi.fn(),
    });

    render(
      <GovernanceWorkspace
        initialContent={buildGovernanceContent()}
        repository={createStudyRepositoryClient()}
      />
    );

    const lineageSearch = screen.getByPlaceholderText(
      /Column, dataset, stage, or owner/i
    );
    fireEvent.focus(lineageSearch);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL|importScripts/i
    );
    expect(document.body.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL/i
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(lineage).toHaveBeenCalledTimes(2);
    });
  });

  it("StudyDataWorkbench renders plain-language error with inline Retry and retries on click", async () => {
    const request = vi.fn().mockRejectedValue(RAW_TRUSTED_TYPES_ERROR);
    vi.spyOn(pipelineClient, "createPipelineClient").mockReturnValue({
      request,
      cancel: vi.fn(),
      dispose: vi.fn(),
      mode: () => "worker",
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

    render(
      <A11yProvider>
        <StudyDataWorkbench
          design={scheduleDesign}
          definitionCounts={{
            arms: design.arms.length,
            visits: design.visits.length,
            activities: design.activities.length,
            scheduled: design.schedule.length,
          }}
          defaults={{ seed: 301, nSubjects: 8 }}
          limits={SUBJECT_COUNT_LIMITS}
          repository={createStudyRepositoryClient()}
        />
      </A11yProvider>
    );

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.length).toBeGreaterThan(0);
    for (const alert of alerts) {
      expect(alert.textContent).not.toMatch(
        /Uncaught TypeError|TrustedScriptURL|importScripts/i
      );
    }
    expect(document.body.textContent).not.toMatch(
      /Uncaught TypeError|TrustedScriptURL/i
    );

    const retryButtons = screen.getAllByRole("button", { name: "Retry" });
    fireEvent.click(retryButtons[0]);
    await waitFor(() => {
      expect(request.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});
