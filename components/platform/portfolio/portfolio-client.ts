/**
 * Connects the /platform/portfolio page to the dashboard engine. In a
 * browser the engine runs in a Web Worker, created on the first request so
 * it loads outside the route's shell bundle. Where Workers are unavailable
 * (jsdom tests, very old browsers) the same session module is loaded on
 * demand and runs on the main thread.
 */
import type {
  EnrollmentWhatIf,
  PortfolioDashboard,
  PortfolioForecast,
} from "@/lib/clinical-platform";
import { createPlatformWorkerClient } from "../worker-rpc-client";
import type {
  PortfolioRequest,
  PortfolioResponse,
  PortfolioResult,
} from "./protocol";

/** Asynchronous handle to the dashboard engine. */
interface PortfolioClient {
  /** The portfolio dashboard. */
  dashboard(): Promise<PortfolioDashboard>;
  /** One study's enrollment forecast, with sites added by a what-if or without. */
  forecast(
    studyId: string,
    whatIf: EnrollmentWhatIf | null
  ): Promise<PortfolioForecast>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createPortfolioClient(): PortfolioClient {
  let inThread: Promise<{
    handle(request: PortfolioRequest): Promise<PortfolioResult>;
  }> | null = null;
  const rpc = createPlatformWorkerClient<
    PortfolioRequest,
    PortfolioResponse,
    PortfolioResult
  >({
    createWorker: () =>
      new Worker(new URL("./portfolio.worker.ts", import.meta.url)),
    runInThread(request) {
      inThread ??= import("./portfolio-session").then((module) =>
        module.createPortfolioSession()
      );
      return inThread.then((session) => session.handle(request));
    },
    readValue: (response) => response.result,
    workerErrorMessage: "The dashboard worker failed.",
    closedErrorMessage: "The dashboard was closed.",
  });

  return {
    dashboard() {
      return rpc.request((id) => ({
        id,
        type: "dashboard",
      })) as Promise<PortfolioDashboard>;
    },
    forecast(studyId, whatIf) {
      return rpc.request((id) => ({
        id,
        type: "forecast",
        studyId,
        whatIf,
      })) as Promise<PortfolioForecast>;
    },
    dispose: rpc.dispose,
  };
}
