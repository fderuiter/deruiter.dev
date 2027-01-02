import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as barrel from "@/lib/clinical-platform";
import * as explore from "@/lib/clinical-platform/explore";
import * as governance from "@/lib/clinical-platform/governance";
import * as lineage from "@/lib/clinical-platform/lineage";
import * as reporting from "@/lib/clinical-platform/reporting";
import * as strategy from "@/lib/clinical-platform/strategy";
import * as workbench from "@/lib/clinical-platform/workbench";

describe("lib/clinical-platform depth-2 entry points", () => {
  it("exports governance constants and search helpers matching the barrel", () => {
    expect(governance.GOVERNANCE_POLICIES).toBe(barrel.GOVERNANCE_POLICIES);
    expect(governance.GOVERNANCE_DECISIONS).toBe(barrel.GOVERNANCE_DECISIONS);
    expect(governance.GOVERNANCE_DOMAINS).toBe(barrel.GOVERNANCE_DOMAINS);
    expect(governance.STEWARDSHIP_ROLES).toBe(barrel.STEWARDSHIP_ROLES);
    expect(governance.stewardshipDomainOf).toBe(barrel.stewardshipDomainOf);
    expect(governance.dataCatalogFacets).toBe(barrel.dataCatalogFacets);
    expect(governance.searchDataCatalog).toBe(barrel.searchDataCatalog);
    expect(governance.searchBusinessGlossary).toBe(
      barrel.searchBusinessGlossary
    );
    expect(governance.DATA_QUALITY_RULES).toBe(barrel.DATA_QUALITY_RULES);
  });

  it("exports lineage traversal and OpenLineage helpers matching the barrel", () => {
    expect(lineage.LINEAGE_STAGES).toBe(barrel.LINEAGE_STAGES);
    expect(lineage.lineageImpact).toBe(barrel.lineageImpact);
    expect(lineage.lineageUpstream).toBe(barrel.lineageUpstream);
    expect(lineage.OPENLINEAGE_PRODUCER).toBe(barrel.OPENLINEAGE_PRODUCER);
    expect(lineage.toOpenLineageEvents).toBe(barrel.toOpenLineageEvents);
  });

  it("exports SQL workbench helpers and constants matching the barrel", () => {
    expect(workbench.WORKBENCH_ENGINE_SETTINGS).toBe(
      barrel.WORKBENCH_ENGINE_SETTINGS
    );
    expect(workbench.checkWorkbenchSql).toBe(barrel.checkWorkbenchSql);
    expect(workbench.workbenchResultCsv).toBe(barrel.workbenchResultCsv);
    expect(workbench.workbenchResultJson).toBe(barrel.workbenchResultJson);
    expect(workbench.workbenchResultParquet).toBe(
      barrel.workbenchResultParquet
    );
    expect(workbench.MAX_WORKBENCH_STORAGE_BYTES).toBe(
      barrel.MAX_WORKBENCH_STORAGE_BYTES
    );
    expect(workbench.mergeWorkbenchHydratedDatasets).toBe(
      barrel.mergeWorkbenchHydratedDatasets
    );
    expect(workbench.parseWorkbenchDataset).toBe(barrel.parseWorkbenchDataset);
    expect(workbench.sanitizeDatasetTableName).toBe(
      barrel.sanitizeDatasetTableName
    );
    expect(workbench.workbenchDatasetLoad).toBe(barrel.workbenchDatasetLoad);
    expect(workbench.workbenchDatasetTable).toBe(barrel.workbenchDatasetTable);
    expect(workbench.workbenchHydratedDataset).toBe(
      barrel.workbenchHydratedDataset
    );
    expect(workbench.WORKBENCH_BUNDLE_FORMAT).toBe(
      barrel.WORKBENCH_BUNDLE_FORMAT
    );
    expect(workbench.WORKBENCH_BUNDLE_MAX_BYTES).toBe(
      barrel.WORKBENCH_BUNDLE_MAX_BYTES
    );
    expect(workbench.WORKBENCH_BUNDLE_MAX_TABS).toBe(
      barrel.WORKBENCH_BUNDLE_MAX_TABS
    );
    expect(workbench.WORKBENCH_BUNDLE_VERSION).toBe(
      barrel.WORKBENCH_BUNDLE_VERSION
    );
    expect(workbench.WORKBENCH_HASH_MAX_LENGTH).toBe(
      barrel.WORKBENCH_HASH_MAX_LENGTH
    );
    expect(workbench.decodeWorkbenchPermalink).toBe(
      barrel.decodeWorkbenchPermalink
    );
    expect(workbench.encodeWorkbenchPermalink).toBe(
      barrel.encodeWorkbenchPermalink
    );
    expect(workbench.parseWorkbenchBundle).toBe(barrel.parseWorkbenchBundle);
    expect(workbench.serializeWorkbenchBundle).toBe(
      barrel.serializeWorkbenchBundle
    );
  });

  it("exports exploration helpers and constants matching the barrel", () => {
    expect(explore.EXPLORATION_AUDIENCE).toBe(barrel.EXPLORATION_AUDIENCE);
    expect(explore.EXPLORATION_OWNER).toBe(barrel.EXPLORATION_OWNER);
    expect(explore.EXPLORATION_PURPOSE).toBe(barrel.EXPLORATION_PURPOSE);
    expect(explore.EXPLORATION_REFRESH_SLA_HOURS).toBe(
      barrel.EXPLORATION_REFRESH_SLA_HOURS
    );
    expect(explore.EXPLORATION_VERSION).toBe(barrel.EXPLORATION_VERSION);
    expect(explore.EXPLORER_MAX_BARS).toBe(barrel.EXPLORER_MAX_BARS);
    expect(explore.EXPLORER_MAX_DIMENSIONS).toBe(
      barrel.EXPLORER_MAX_DIMENSIONS
    );
    expect(explore.EXPLORER_VISUALS).toBe(barrel.EXPLORER_VISUALS);
    expect(explore.checkExploration).toBe(barrel.checkExploration);
    expect(explore.explorationChoices).toBe(barrel.explorationChoices);
    expect(explore.explorationSpec).toBe(barrel.explorationSpec);
    expect(explore.explorerMetrics).toBe(barrel.explorerMetrics);
    expect(explore.normalizeExploration).toBe(barrel.normalizeExploration);
    expect(explore.startExploration).toBe(barrel.startExploration);
    expect(explore.suggestVisual).toBe(barrel.suggestVisual);
    expect(explore.EXPLORATION_HASH_MAX_LENGTH).toBe(
      barrel.EXPLORATION_HASH_MAX_LENGTH
    );
    expect(explore.decodeExploration).toBe(barrel.decodeExploration);
    expect(explore.encodeExploration).toBe(barrel.encodeExploration);
    expect(explore.explorationCsv).toBe(barrel.explorationCsv);
    expect(explore.promotionSteps).toBe(barrel.promotionSteps);
    expect(explore.METRIC_DIMENSIONS).toBe(barrel.METRIC_DIMENSIONS);
  });

  it("exports reporting constants and catalog helpers matching the barrel", () => {
    expect(reporting.NO_METRIC_ROWS).toBe(barrel.NO_METRIC_ROWS);
    expect(reporting.NO_METRIC_VALUE).toBe(barrel.NO_METRIC_VALUE);
    expect(reporting.formatMetricValue).toBe(barrel.formatMetricValue);
    expect(reporting.reportTelemetrySlug).toBe(barrel.reportTelemetrySlug);
    expect(reporting.searchReportCatalog).toBe(barrel.searchReportCatalog);
    expect(reporting.PORTFOLIO_FORECAST_ASSUMPTIONS).toBe(
      barrel.PORTFOLIO_FORECAST_ASSUMPTIONS
    );
    expect(reporting.PORTFOLIO_WHAT_IF_LIMITS).toBe(
      barrel.PORTFOLIO_WHAT_IF_LIMITS
    );
    expect(reporting.PORTFOLIO_RISK_THRESHOLDS).toBe(
      barrel.PORTFOLIO_RISK_THRESHOLDS
    );
  });

  it("exports strategy studio helpers matching the barrel", () => {
    expect(strategy.scoreVendors).toBe(barrel.scoreVendors);
    expect(strategy.sensitivity).toBe(barrel.sensitivity);
    expect(strategy.cashFlow).toBe(barrel.cashFlow);
    expect(strategy.tornado).toBe(barrel.tornado);
    expect(strategy.planRoadmap).toBe(barrel.planRoadmap);
    expect(strategy.decisionMemo).toBe(barrel.decisionMemo);
  });
});

const root = process.cwd();

const GOVERNANCE_ISOLATED_ENTRYPOINTS = [
  "lib/clinical-platform/governance.ts",
  "lib/clinical-platform/lineage.ts",
  "components/platform/governance/GovernanceWorkspace.tsx",
];

const FORBIDDEN_STATIC_REACH_TARGETS = new Set([
  "lib/study-data/index.ts",
  "lib/randomization/index.ts",
  "lib/clinical-platform/internal/portfolio/pipeline.ts",
  "lib/clinical-platform/internal/warehouse/schema.ts",
]);

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function extractStaticSpecifiers(source: string): string[] {
  const cleaned = stripComments(source);
  const specifiers: string[] = [];

  const importPattern =
    /^\s*import\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/gm;
  for (const match of cleaned.matchAll(importPattern)) {
    specifiers.push(match[1]);
  }

  const exportPattern =
    /^\s*export\s+(?!type\b)[\s\S]*?\s+from\s+["']([^"']+)["']/gm;
  for (const match of cleaned.matchAll(exportPattern)) {
    specifiers.push(match[1]);
  }

  return specifiers;
}

function resolveLocalModule(
  fromRelPath: string,
  specifier: string
): string | null {
  let basePath: string;
  if (specifier.startsWith("@/")) {
    basePath = path.join(root, specifier.slice(2));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    basePath = path.resolve(
      path.dirname(path.join(root, fromRelPath)),
      specifier
    );
  } else {
    return null;
  }

  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.jsx`,
    `${basePath}.mjs`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
    path.join(basePath, "index.js"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.relative(root, candidate).replace(/\\/g, "/");
    }
  }
  return null;
}

function findForbiddenStaticReachPaths(entrypoints: string[]): string[] {
  const violations: string[] = [];
  const visited = new Set<string>();

  function walk(relPath: string, trail: string[]) {
    if (visited.has(relPath)) return;
    visited.add(relPath);

    const fullPath = path.join(root, relPath);
    if (!fs.existsSync(fullPath)) return;

    const source = fs.readFileSync(fullPath, "utf8");
    for (const specifier of extractStaticSpecifiers(source)) {
      const resolved = resolveLocalModule(relPath, specifier);
      if (!resolved) continue;

      if (FORBIDDEN_STATIC_REACH_TARGETS.has(resolved)) {
        violations.push([...trail, resolved].join(" -> "));
        continue;
      }

      walk(resolved, [...trail, resolved]);
    }
  }

  for (const entry of entrypoints) {
    walk(entry, [entry]);
  }

  return violations;
}

describe("lib/clinical-platform governance and lineage static reachability", () => {
  it("does not statically reach study-data, randomization, portfolio pipeline, or warehouse schema from governance, lineage, or GovernanceWorkspace", () => {
    const violations = findForbiddenStaticReachPaths(
      GOVERNANCE_ISOLATED_ENTRYPOINTS
    );
    expect(violations).toEqual([]);
  });
});
