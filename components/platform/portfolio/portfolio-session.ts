/**
 * The session the portfolio worker runs: it builds the default synthetic
 * portfolio's warehouse on the first request, keeps it, and answers every
 * request from it. It imports the engine through the public
 * `@/lib/clinical-platform` entry and never imports the module that
 * constructs the worker (chunk cycle guard, #853).
 *
 * Where Workers are unavailable (jsdom tests, very old browsers) the client
 * loads this same module on demand and runs it on the main thread.
 */
import { portfolioDashboard, portfolioForecast } from "@/lib/clinical-platform";
import {
  getOrBuildPlatformWarehouse,
  type PlatformWarehouseCache,
} from "../study-warehouse";
import type { PortfolioRequest, PortfolioResult } from "./protocol";

/** Answers portfolio requests over one warehouse. */
interface PortfolioSession {
  handle(request: PortfolioRequest): Promise<PortfolioResult>;
}

/** Creates a session; the warehouse is built on the first request and cached by active study key. */
export function createPortfolioSession(): PortfolioSession {
  const cache: PlatformWarehouseCache = { key: null, warehouse: null };
  return {
    async handle(request) {
      const { warehouse } = getOrBuildPlatformWarehouse(cache, request.study);
      return request.type === "forecast"
        ? portfolioForecast(warehouse, request.studyId, request.whatIf)
        : portfolioDashboard(warehouse);
    },
  };
}
