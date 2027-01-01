/**
 * Worker-only helper for building and caching a Clinical Data Platform
 * portfolio warehouse for the active workspace study.
 *
 * Kept separate from `study-context.ts` so main-thread UI modules can resolve
 * active study metadata without pulling `buildWarehouse` and
 * `generatePortfolio` into client page chunks.
 */
import {
  buildWarehouse,
  generatePortfolio,
  type Warehouse,
} from "@/lib/clinical-platform";
import { DEFAULT_PORTFOLIO_SEED } from "@/lib/clinical-platform/presets";
import {
  resolvePlatformStudy,
  type PlatformStudyInput,
  type ResolvedPlatformStudy,
} from "./study-context";

/** Single-entry cache for a worker session's active portfolio warehouse. */
export interface PlatformWarehouseCache {
  key: string | null;
  warehouse: Warehouse | null;
}

/** Returns the cached warehouse for `input`, rebuilding only when the study key changes. */
export function getOrBuildPlatformWarehouse(
  cache: PlatformWarehouseCache,
  input: PlatformStudyInput | null | undefined,
  baseSeed: number = DEFAULT_PORTFOLIO_SEED
): { readonly warehouse: Warehouse; readonly resolved: ResolvedPlatformStudy } {
  const resolved = resolvePlatformStudy(input, baseSeed);
  if (cache.warehouse !== null && cache.key === resolved.cacheKey) {
    return { warehouse: cache.warehouse, resolved };
  }
  const warehouse = buildWarehouse(
    generatePortfolio({
      seed: resolved.seed,
      ...(resolved.studyDefinition
        ? { studyDefinition: resolved.studyDefinition }
        : {}),
    })
  );
  cache.key = resolved.cacheKey;
  cache.warehouse = warehouse;
  return { warehouse, resolved };
}
