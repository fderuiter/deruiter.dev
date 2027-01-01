/**
 * Clinical Data Platform: main-thread reporting constants and catalog helpers.
 *
 * Focused depth-2 entry point for client report views, catalogs, and forecast
 * assumptions without importing warehouse or portfolio generators.
 */
export {
  NO_METRIC_ROWS,
  NO_METRIC_VALUE,
  formatMetricValue,
} from "./internal/reporting/format";
export {
  reportTelemetrySlug,
  searchReportCatalog,
  type ReportCatalogOptions,
} from "./internal/reporting/catalog";
export {
  PORTFOLIO_FORECAST_ASSUMPTIONS,
  PORTFOLIO_WHAT_IF_LIMITS,
} from "./internal/reporting/portfolio-forecast";
export { PORTFOLIO_RISK_THRESHOLDS } from "./internal/reporting/portfolio-risk";
