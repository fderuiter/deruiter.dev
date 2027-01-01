/**
 * Clinical Data Platform: main-thread SQL workbench helpers and constants.
 *
 * Focused depth-2 entry point for the browser SQL workbench UI, notebook
 * storage, and DuckDB-WASM client adapter without importing warehouse or
 * portfolio generators.
 */
export {
  WORKBENCH_ENGINE_SETTINGS,
  checkWorkbenchSql,
} from "./internal/workbench/guard";
export {
  workbenchResultCsv,
  workbenchResultJson,
  workbenchResultParquet,
} from "./internal/workbench/output";
export {
  MAX_WORKBENCH_STORAGE_BYTES,
  mergeWorkbenchHydratedDatasets,
  parseWorkbenchDataset,
  sanitizeDatasetTableName,
  workbenchDatasetLoad,
  workbenchDatasetTable,
  workbenchHydratedDataset,
} from "./internal/workbench/datasets";
export {
  WORKBENCH_BUNDLE_FORMAT,
  WORKBENCH_BUNDLE_MAX_BYTES,
  WORKBENCH_BUNDLE_MAX_TABS,
  WORKBENCH_BUNDLE_VERSION,
  WORKBENCH_HASH_MAX_LENGTH,
  decodeWorkbenchPermalink,
  encodeWorkbenchPermalink,
  parseWorkbenchBundle,
  serializeWorkbenchBundle,
} from "./internal/workbench/notebook";
