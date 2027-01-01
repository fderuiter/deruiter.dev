/**
 * The session the explorer's worker runs: it builds the default synthetic
 * portfolio's warehouse on the first request, keeps it, and runs every
 * exploration over it. It imports the engine through the public
 * `@/lib/clinical-platform` entry and never imports the module that
 * constructs the worker (chunk cycle guard, #853).
 *
 * Where Workers are unavailable (jsdom tests, very old browsers) the client
 * loads this same module on demand and runs it on the main thread.
 */
import {
  runExploration,
  type ExplorationResult,
} from "@/lib/clinical-platform";
import {
  getOrBuildPlatformWarehouse,
  type PlatformWarehouseCache,
} from "../study-warehouse";
import type { ExploreRequest } from "./protocol";

/** Runs explorations over one warehouse. */
interface ExploreSession {
  handle(request: ExploreRequest): Promise<ExplorationResult>;
}

/** Creates a session; the warehouse is built on the first request and rebuilt when the active study changes. */
export function createExploreSession(): ExploreSession {
  const cache: PlatformWarehouseCache = { key: null, warehouse: null };
  return {
    async handle(request) {
      const { warehouse } = getOrBuildPlatformWarehouse(cache, request.study);
      return runExploration(warehouse, request.exploration);
    },
  };
}
