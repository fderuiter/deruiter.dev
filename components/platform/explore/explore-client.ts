/**
 * Connects the /platform/explore page to the explorer engine. In a browser
 * the engine runs in a Web Worker, created on the first request so it loads
 * outside the route's shell bundle. Where Workers are unavailable (jsdom
 * tests, very old browsers) the same session module is loaded on demand and
 * runs on the main thread.
 */
import type { Exploration, ExplorationResult } from "@/lib/clinical-platform";
import { createPlatformWorkerClient } from "../worker-rpc-client";
import type { ExploreRequest, ExploreResponse } from "./protocol";

/** Asynchronous handle to the explorer engine. */
interface ExploreClient {
  /** The result of one exploration. */
  explore(exploration: Exploration): Promise<ExplorationResult>;
  /** Releases the worker and rejects every pending request. */
  dispose(): void;
}

/** Creates the client. Nothing loads until the first request. */
export function createExploreClient(): ExploreClient {
  let inThread: Promise<{
    handle(request: ExploreRequest): Promise<ExplorationResult>;
  }> | null = null;
  const rpc = createPlatformWorkerClient<
    ExploreRequest,
    ExploreResponse,
    ExplorationResult
  >({
    createWorker: () =>
      new Worker(new URL("./explore.worker.ts", import.meta.url)),
    runInThread(request) {
      inThread ??= import("./explore-session").then((module) =>
        module.createExploreSession()
      );
      return inThread.then((session) => session.handle(request));
    },
    readValue: (response) => response.result,
    workerErrorMessage: "The explorer worker failed.",
    closedErrorMessage: "The explorer was closed.",
  });

  return {
    explore(exploration) {
      return rpc.request((id) => ({
        id,
        type: "explore",
        exploration,
      }));
    },
    dispose: rpc.dispose,
  };
}
