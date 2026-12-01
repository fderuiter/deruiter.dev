/**
 * Connects the /platform/operations page to the dashboard engine. In a
 * browser the engine runs in a Web Worker, created on the first request so
 * it loads outside the route's shell bundle. Where Workers are unavailable
 * (jsdom tests, very old browsers) the same session module is loaded on
 * demand and runs on the main thread.
 */
import type {
  OperationsDashboard,
  OperationsScope,
} from "@/lib/clinical-platform";
import { createPlatformWorkerClient } from "../worker-rpc-client";
import type { OperationsRequest, OperationsResponse } from "./protocol";

/** Asynchronous handle to the dashboard engine. */
interface OperationsClient {
  /** The dashboard at a scope. */
  dashboard(scope: OperationsScope): Promise<OperationsDashboard>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createOperationsClient(): OperationsClient {
  let inThread: Promise<{
    handle(request: OperationsRequest): Promise<OperationsDashboard>;
  }> | null = null;
  const rpc = createPlatformWorkerClient<
    OperationsRequest,
    OperationsResponse,
    OperationsDashboard
  >({
    createWorker: () =>
      new Worker(new URL("./operations.worker.ts", import.meta.url)),
    runInThread(request) {
      inThread ??= import("./operations-session").then((module) =>
        module.createOperationsSession()
      );
      return inThread.then((session) => session.handle(request));
    },
    readValue: (response) => response.result,
    workerErrorMessage: "The dashboard worker failed.",
    closedErrorMessage: "The dashboard was closed.",
  });

  return {
    dashboard(scope) {
      return rpc.request((id) => ({
        id,
        type: "dashboard",
        scope,
      }));
    },
    dispose: rpc.dispose,
  };
}
