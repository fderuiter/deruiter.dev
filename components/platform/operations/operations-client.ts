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
import type { PlatformStudyInput } from "../study-context";
import { createWorkerRpcClient } from "../worker-rpc";
import { createTrustedWorker } from "@/lib/trusted-types";
import type { OperationsRequest, OperationsResponse } from "./protocol";

/** Asynchronous handle to the dashboard engine. */
interface OperationsClient {
  /** The dashboard at a scope. */
  dashboard(
    scope: OperationsScope,
    study?: PlatformStudyInput | null
  ): Promise<OperationsDashboard>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createOperationsClient(): OperationsClient {
  const rpc = createWorkerRpcClient<
    OperationsRequest,
    OperationsDashboard,
    OperationsResponse
  >({
    createWorker: () =>
      createTrustedWorker(new URL("./operations.worker.ts", import.meta.url)),
    loadSession: () =>
      import("./operations-session").then((module) => {
        const session = module.createOperationsSession();
        return (request) => session.handle(request);
      }),
    workerErrorMessage: "The dashboard worker failed.",
    disposedErrorMessage: "The dashboard was closed.",
  });

  return {
    dashboard(scope, study) {
      return rpc.send((id) => ({
        id,
        type: "dashboard",
        scope,
        ...(study ? { study } : {}),
      }));
    },
    dispose() {
      rpc.dispose();
    },
  };
}
