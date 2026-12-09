/**
 * Fetches the SQL workbench's warehouse load. In a browser the warehouse is
 * built in a Web Worker, created on the first request so it loads only once
 * the visitor starts the engine. Where Workers are unavailable (jsdom tests,
 * very old browsers) the same session module is loaded on demand and runs
 * on the main thread.
 */
import type { WorkbenchLoad } from "@/lib/clinical-platform";
import { createWorkerRpcClient } from "../worker-rpc";
import type { SqlDataRequest, SqlDataResponse } from "./protocol";

/** Asynchronous handle to the warehouse load. */
interface SqlDataClient {
  /** The gold tables as CSV and the statements that load them. */
  load(): Promise<WorkbenchLoad>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createSqlDataClient(): SqlDataClient {
  const rpc = createWorkerRpcClient<
    SqlDataRequest,
    WorkbenchLoad,
    SqlDataResponse
  >({
    createWorker: () =>
      new Worker(new URL("./sql-data.worker.ts", import.meta.url)),
    loadSession: () =>
      import("./sql-data-session").then((module) => {
        const session = module.createSqlDataSession();
        return () => session.load();
      }),
    workerErrorMessage: "The data worker failed.",
    disposedErrorMessage: "The workbench was closed.",
    parseResponse: (response) =>
      response.ok
        ? { id: response.id, ok: true, result: response.load }
        : response,
  });

  return {
    load() {
      return rpc.send((id) => ({ id, type: "load" }));
    },
    dispose() {
      rpc.dispose();
    },
  };
}
