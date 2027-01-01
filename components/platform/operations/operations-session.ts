/**
 * The session the operations worker runs: it builds the default synthetic
 * portfolio's warehouse on the first request, keeps it, and answers every
 * request from it. It imports the engine through the public
 * `@/lib/clinical-platform` entry and never imports the module that
 * constructs the worker (chunk cycle guard, #853).
 *
 * Where Workers are unavailable (jsdom tests, very old browsers) the client
 * loads this same module on demand and runs it on the main thread.
 */
import {
  operationsDashboard,
  type OperationsDashboard,
} from "@/lib/clinical-platform";
import {
  getOrBuildPlatformWarehouse,
  type PlatformWarehouseCache,
} from "../study-warehouse";
import type { OperationsRequest } from "./protocol";

/** Answers dashboard requests over one warehouse. */
interface OperationsSession {
  handle(request: OperationsRequest): Promise<OperationsDashboard>;
}

/** Creates a session; the warehouse is built on the first request and rebuilt when the active study changes. */
export function createOperationsSession(): OperationsSession {
  const cache: PlatformWarehouseCache = { key: null, warehouse: null };
  return {
    async handle(request) {
      const { warehouse } = getOrBuildPlatformWarehouse(cache, request.study);
      return operationsDashboard(warehouse, request.scope);
    },
  };
}
