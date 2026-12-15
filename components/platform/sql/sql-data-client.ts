/**
 * Fetches the SQL workbench's warehouse load. In a browser the warehouse is
 * built in a Web Worker, created on the first request so it loads only once
 * the visitor starts the engine. Where Workers are unavailable (jsdom tests,
 * very old browsers) the same session module is loaded on demand and runs
 * on the main thread.
 */
import type { WorkbenchLoad } from "@/lib/clinical-platform";
import type { PlatformStudyInput } from "../study-context";
import { createWorkerRpcClient } from "../worker-rpc";
import { createTrustedWorker } from "@/lib/trusted-types";
import type {
  SqlDataRequest,
  SqlDataResponse,
  SqlSchemaResult,
} from "./protocol";

type SqlDataResult = WorkbenchLoad | SqlSchemaResult;

/** Asynchronous handle to the warehouse load and schema metadata. */
interface SqlDataClient {
  /** The gold tables as CSV and the statements that load them. */
  load(study?: PlatformStudyInput | null): Promise<WorkbenchLoad>;
  /** Updated table schema and queries for a non-default workspace study. */
  schema(study?: PlatformStudyInput | null): Promise<SqlSchemaResult>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createSqlDataClient(): SqlDataClient {
  const rpc = createWorkerRpcClient<
    SqlDataRequest,
    SqlDataResult,
    SqlDataResponse
  >({
    createWorker: () =>
      createTrustedWorker(new URL("./sql-data.worker.ts", import.meta.url)),
    loadSession: () =>
      import("./sql-data-session").then((module) => {
        const session = module.createSqlDataSession();
        return (request) => {
          if (request.type === "schema" && session.schema) {
            return session.schema(request.study);
          }
          return session.load(request.study);
        };
      }),
    workerErrorMessage: "The data worker failed.",
    disposedErrorMessage: "The workbench was closed.",
    parseResponse: (response) => {
      if (!response.ok) return response;
      if ("schema" in response) {
        return { id: response.id, ok: true, result: response.schema };
      }
      return { id: response.id, ok: true, result: response.load };
    },
  });

  return {
    load(study) {
      return rpc.send((id) => ({
        id,
        type: "load",
        ...(study ? { study } : {}),
      })) as Promise<WorkbenchLoad>;
    },
    schema(study) {
      return rpc.send((id) => ({
        id,
        type: "schema",
        ...(study ? { study } : {}),
      })) as Promise<SqlSchemaResult>;
    },
    dispose() {
      rpc.dispose();
    },
  };
}
