/**
 * Connects the /platform/explore page to the explorer engine. In a browser
 * the engine runs in a Web Worker, created on the first request so it loads
 * outside the route's shell bundle. Where Workers are unavailable (jsdom
 * tests, very old browsers) the same session module is loaded on demand and
 * runs on the main thread.
 */
import type { Exploration, ExplorationResult } from "@/lib/clinical-platform";
import type { PlatformStudyInput } from "../study-context";
import { createWorkerRpcClient } from "../worker-rpc";
import { createTrustedWorker } from "@/lib/trusted-types";
import type { ExploreRequest, ExploreResponse } from "./protocol";

/** Asynchronous handle to the explorer engine. */
interface ExploreClient {
  /** The result of one exploration. */
  explore(
    exploration: Exploration,
    study?: PlatformStudyInput | null
  ): Promise<ExplorationResult>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createExploreClient(): ExploreClient {
  const rpc = createWorkerRpcClient<
    ExploreRequest,
    ExplorationResult,
    ExploreResponse
  >({
    createWorker: () =>
      createTrustedWorker(new URL("./explore.worker.ts", import.meta.url)),
    loadSession: () =>
      import("./explore-session").then((module) => {
        const session = module.createExploreSession();
        return (request) => session.handle(request);
      }),
    workerErrorMessage: "The explorer worker failed.",
    disposedErrorMessage: "The explorer was closed.",
  });

  return {
    explore(exploration, study) {
      return rpc.send((id) => ({
        id,
        type: "explore",
        exploration,
        ...(study ? { study } : {}),
      }));
    },
    dispose() {
      rpc.dispose();
    },
  };
}
