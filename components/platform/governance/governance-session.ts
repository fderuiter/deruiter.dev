/**
 * Pure governance builder and worker session for /platform/governance.
 * Reused at build time (for the default DEMO-301 R1 fast path) and inside the
 * governance Web Worker when another workspace study or revision is active.
 */
import {
  DQ_ISSUE_LOG,
  DQ_SCENARIOS,
  REPORT_PACK,
  applyDqScenario,
  assessDataQuality,
  businessGlossary,
  checkDataContracts,
  checkStewardship,
  contractData,
  dataCatalog,
  dataContracts,
  dataProducts,
  dataQualityTrend,
  dqIssues,
  operationsReportSpecs,
  platformLineage,
  type DqAssessment,
  type Warehouse,
} from "@/lib/clinical-platform";
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  DEMO_301_STUDY,
  runPipeline,
  type PipelineRun,
} from "@/lib/study-data";
import {
  getOrBuildPlatformWarehouse,
  type PlatformStudyInput,
  type PlatformWarehouseCache,
} from "../study-context";
import type { DqScenarioEffect } from "./DataQuality";
import type { GovernanceContentPayload, GovernanceRequest } from "./protocol";

function scenarioEffects(
  warehouse: Warehouse,
  run: PipelineRun,
  baseline: DqAssessment
): DqScenarioEffect[] {
  const before = new Map(baseline.results.map((r) => [r.ruleId, r]));
  return DQ_SCENARIOS.map((scenario) => {
    const after = new Map(
      assessDataQuality(
        applyDqScenario(warehouse, scenario.id),
        run
      ).results.map((r) => [r.ruleId, r])
    );
    return {
      scenario,
      rules: scenario.ruleIds.map((ruleId) => ({
        ruleId,
        failedBefore: before.get(ruleId)?.failed ?? 0,
        failedAfter: after.get(ruleId)?.failed ?? 0,
        status: after.get(ruleId)?.status ?? "not-applicable",
      })),
    };
  });
}

/**
 * Builds the governance catalog, data quality assessment, trend, seeded defect
 * effects, lineage, glossary, and stewardship findings for the given study
 * (defaulting to DEMO-301 R1).
 */
export function buildGovernanceContent(
  study?: PlatformStudyInput | null,
  cache: PlatformWarehouseCache = { key: null, warehouse: null }
): GovernanceContentPayload {
  const { warehouse, resolved } = getOrBuildPlatformWarehouse(cache, study);
  const run = runPipeline(resolved.studyDefinition ?? DEMO_301_STUDY, {
    seed: resolved.isDefault ? DEFAULT_SEED : resolved.seed,
    nSubjects: DEFAULT_SUBJECT_COUNT,
  });
  const products = dataProducts(run);
  const contracts = dataContracts(run);
  const reports = [...REPORT_PACK, ...operationsReportSpecs(warehouse)];
  const quality = assessDataQuality(warehouse, run);
  const lineage = platformLineage(run, reports);
  const catalog = dataCatalog({
    products,
    contracts,
    contractResults: checkDataContracts(
      contracts,
      contractData(warehouse, run),
      { loadedAt: warehouse.asOf }
    ),
    quality,
    lineage,
    reports,
  });
  return {
    catalog,
    lineage,
    quality,
    trend: dataQualityTrend(warehouse, run, DQ_ISSUE_LOG),
    issues: dqIssues(DQ_ISSUE_LOG),
    effects: scenarioEffects(warehouse, run, quality),
    productNames: Object.fromEntries(
      quality.byProduct.map((p) => [p.key, p.label])
    ),
    catalogIds: catalog.map((e) => e.id),
    glossary: businessGlossary(),
    findings: checkStewardship({ products }),
    reportTitles: Object.fromEntries(reports.map((r) => [r.id, r.title])),
    metricNames: Object.fromEntries(
      catalog.filter((e) => e.kind === "metric").map((e) => [e.id, e.name])
    ),
    productCount: catalog.filter((e) => e.kind === "product").length,
    metricCount: catalog.filter((e) => e.kind === "metric").length,
  };
}

interface GovernanceSession {
  handle(request: GovernanceRequest): Promise<GovernanceContentPayload>;
}

/** Creates a governance session caching the warehouse and payload by active study key. */
export function createGovernanceSession(): GovernanceSession {
  const cache: PlatformWarehouseCache = { key: null, warehouse: null };
  let payloadKey: string | null = null;
  let cachedPayload: GovernanceContentPayload | null = null;

  return {
    async handle(request) {
      const { resolved } = getOrBuildPlatformWarehouse(cache, request.study);
      if (cachedPayload !== null && payloadKey === resolved.cacheKey) {
        return cachedPayload;
      }
      cachedPayload = buildGovernanceContent(request.study, cache);
      payloadKey = resolved.cacheKey;
      return cachedPayload;
    },
  };
}
