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
import { createWorkerRpcClient } from "../worker-rpc";
import { createTrustedWorker } from "@/lib/trusted-types";
import type { PlatformStudyInput } from "../study-context";
import type {
  PortfolioRequest,
  PortfolioResponse,
  PortfolioResult,
} from "./protocol";

/** Asynchronous handle to the dashboard engine. */
interface PortfolioClient {
  /** The portfolio dashboard. */
  dashboard(study?: PlatformStudyInput | null): Promise<PortfolioDashboard>;
  /** One study's enrollment forecast, with sites added by a what-if or without. */
  forecast(
    studyId: string,
    whatIf: EnrollmentWhatIf | null,
    study?: PlatformStudyInput | null
  ): Promise<PortfolioForecast>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createPortfolioClient(): PortfolioClient {
  const rpc = createWorkerRpcClient<
    PortfolioRequest,
    PortfolioResult,
    PortfolioResponse
  >({
    createWorker: () =>
      createTrustedWorker(new URL("./portfolio.worker.ts", import.meta.url)),
    loadSession: () =>
      import("./portfolio-session").then((module) => {
        const session = module.createPortfolioSession();
        return (request) => session.handle(request);
      }),
    workerErrorMessage: "The dashboard worker failed.",
    disposedErrorMessage: "The dashboard was closed.",
  });

  return {
    dashboard(study) {
      return rpc.send((id) => ({
        id,
        type: "dashboard",
        ...(study ? { study } : {}),
      })) as Promise<PortfolioDashboard>;
    },
    forecast(studyId, whatIf, study) {
      return rpc.send((id) => ({
        id,
        type: "forecast",
        studyId,
        whatIf,
        ...(study ? { study } : {}),
      })) as Promise<PortfolioForecast>;
    },
    dispose() {
      rpc.dispose();
    },
  };
}
