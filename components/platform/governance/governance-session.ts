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
  type LineageNode,
  type LineageStage,
  type PlatformLineage,
  type Warehouse,
} from "@/lib/clinical-platform";
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  DEMO_301_STUDY,
  runPipeline,
  type PipelineRun,
} from "@/lib/study-data";
import type { PlatformStudyInput } from "../study-context";
import {
  getOrBuildPlatformWarehouse,
  type PlatformWarehouseCache,
} from "../study-warehouse";
import type { DqScenarioEffect } from "./DataQuality";
import type {
  GovernanceContentPayload,
  GovernanceRequest,
  GovernanceResult,
  LineagePreview,
} from "./protocol";

const PREVIEW_PER_STAGE_CAP = 6;

function buildLineagePreview(lineage: PlatformLineage): LineagePreview {
  const stageCounts: Record<LineageStage, number> = {
    collected: 0,
    sdtm: 0,
    adam: 0,
    bronze: 0,
    silver: 0,
    gold: 0,
    metric: 0,
    measure: 0,
    report: 0,
  };
  const sampledNodes: LineageNode[] = [];
  for (const node of lineage.nodes) {
    const count = stageCounts[node.stage];
    stageCounts[node.stage] = count + 1;
    if (count < PREVIEW_PER_STAGE_CAP) {
      sampledNodes.push(node);
    }
  }
  const sampledIds = new Set(sampledNodes.map((node) => node.id));
  const sampledEdges = lineage.edges.filter(
    (edge) => sampledIds.has(edge.from) && sampledIds.has(edge.to)
  );
  return {
    graph: {
      nodes: sampledNodes,
      edges: sampledEdges,
    },
    totalNodes: lineage.nodes.length,
    stageCounts,
  };
}

function buildPlatformLineage(
  study?: PlatformStudyInput | null,
  cache: PlatformWarehouseCache = { key: null, warehouse: null }
): PlatformLineage {
  const { warehouse, resolved } = getOrBuildPlatformWarehouse(cache, study);
  const run = runPipeline(resolved.studyDefinition ?? DEMO_301_STUDY, {
    seed: resolved.isDefault ? DEFAULT_SEED : resolved.seed,
    nSubjects: DEFAULT_SUBJECT_COUNT,
  });
  const reports = [...REPORT_PACK, ...operationsReportSpecs(warehouse)];
  return platformLineage(run, reports);
}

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

function buildGovernanceBundle(
  study?: PlatformStudyInput | null,
  cache: PlatformWarehouseCache = { key: null, warehouse: null }
): {
  readonly payload: GovernanceContentPayload;
  readonly lineage: PlatformLineage;
} {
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
    lineage,
    payload: {
      catalog,
      lineagePreview: buildLineagePreview(lineage),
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
    },
  };
}

/**
 * Builds the governance catalog, data quality assessment, trend, seeded defect
 * effects, compact lineage preview, glossary, and stewardship findings for the
 * given study (defaulting to DEMO-301 R1).
 */
export function buildGovernanceContent(
  study?: PlatformStudyInput | null,
  cache: PlatformWarehouseCache = { key: null, warehouse: null }
): GovernanceContentPayload {
  return buildGovernanceBundle(study, cache).payload;
}

interface GovernanceSession {
  handle(request: GovernanceRequest): Promise<GovernanceResult>;
}

/** Creates a governance session caching the warehouse, payload, and full lineage by active study key. */
export function createGovernanceSession(): GovernanceSession {
  const cache: PlatformWarehouseCache = { key: null, warehouse: null };
  let payloadKey: string | null = null;
  let cachedPayload: GovernanceContentPayload | null = null;
  let lineageKey: string | null = null;
  let cachedLineage: PlatformLineage | null = null;

  return {
    async handle(request) {
      const { resolved } = getOrBuildPlatformWarehouse(cache, request.study);
      if (request.type === "lineage") {
        if (cachedLineage !== null && lineageKey === resolved.cacheKey) {
          return cachedLineage;
        }
        cachedLineage = buildPlatformLineage(request.study, cache);
        lineageKey = resolved.cacheKey;
        return cachedLineage;
      }
      if (cachedPayload !== null && payloadKey === resolved.cacheKey) {
        return cachedPayload;
      }
      const bundle = buildGovernanceBundle(request.study, cache);
      cachedPayload = bundle.payload;
      payloadKey = resolved.cacheKey;
      cachedLineage = bundle.lineage;
      lineageKey = resolved.cacheKey;
      return cachedPayload;
    },
  };
}
