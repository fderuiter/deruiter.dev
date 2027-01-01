/**
 * The session the SQL workbench's data worker runs: it builds the default
 * synthetic portfolio's warehouse once and turns its gold tables into the
 * engine's load. It imports the platform through the public
 * `@/lib/clinical-platform` entry and never imports the module that
 * constructs the worker (chunk cycle guard, #853).
 *
 * Where Workers are unavailable (jsdom tests, very old browsers) the client
 * loads this same module on demand and runs it on the main thread.
 */
import {
  dataContracts,
  dataProducts,
  workbenchLoad,
  workbenchQueries,
  workbenchSchema,
  type WorkbenchLoad,
} from "@/lib/clinical-platform";
import { DEFAULT_SEED, DEMO_301_STUDY, runPipeline } from "@/lib/study-data";
import type { PlatformStudyInput } from "../study-context";
import {
  getOrBuildPlatformWarehouse,
  type PlatformWarehouseCache,
} from "../study-warehouse";
import type { SqlSchemaResult } from "./protocol";

/** Builds the warehouse load and schema metadata, caching per active study key. */
interface SqlDataSession {
  load(study?: PlatformStudyInput | null): Promise<WorkbenchLoad>;
  schema?(study?: PlatformStudyInput | null): Promise<SqlSchemaResult>;
}

/** Creates a session; the warehouse is built on the first request and rebuilt when the active study changes. */
export function createSqlDataSession(): SqlDataSession {
  const cache: PlatformWarehouseCache = { key: null, warehouse: null };
  let loadKey: string | null = null;
  let cachedLoad: WorkbenchLoad | null = null;
  let schemaKey: string | null = null;
  let cachedSchema: SqlSchemaResult | null = null;

  return {
    async load(study) {
      const { warehouse, resolved } = getOrBuildPlatformWarehouse(cache, study);
      if (cachedLoad !== null && loadKey === resolved.cacheKey) {
        return cachedLoad;
      }
      cachedLoad = workbenchLoad(warehouse);
      loadKey = resolved.cacheKey;
      return cachedLoad;
    },
    async schema(study) {
      const { warehouse, resolved } = getOrBuildPlatformWarehouse(cache, study);
      if (cachedSchema !== null && schemaKey === resolved.cacheKey) {
        return cachedSchema;
      }
      const run = runPipeline(resolved.studyDefinition ?? DEMO_301_STUDY, {
        seed: resolved.isDefault ? DEFAULT_SEED : resolved.seed,
        nSubjects: 24,
      });
      cachedSchema = {
        tables: workbenchSchema(
          dataProducts(run),
          dataContracts(run),
          warehouse
        ),
        queries: workbenchQueries(warehouse.asOf),
      };
      schemaKey = resolved.cacheKey;
      return cachedSchema;
    },
  };
}
