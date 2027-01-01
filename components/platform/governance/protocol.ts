/**
 * Messages between the /platform/governance page and its worker. The worker
 * rebuilds the catalog, data quality assessment, lineage, and stewardship
 * checks when a non-default workspace study is active; default DEMO-301 R1
 * uses the build-time snapshot without waking the worker.
 */
import type {
  BusinessGlossaryEntry,
  DataCatalogEntry,
  DqAssessment,
  DqIssue,
  DqTrendPoint,
  GovernanceFinding,
  LineageStage,
  PlatformLineage,
} from "@/lib/clinical-platform/types";
import type { PlatformStudyInput } from "../study-context";
import type { DqScenarioEffect } from "./DataQuality";

/** Compact preview of the column lineage graph serialized in the initial RSC payload. */
export interface LineagePreview {
  readonly graph: PlatformLineage;
  readonly totalNodes: number;
  readonly stageCounts: Readonly<Record<LineageStage, number>>;
}

/** Serialisable governance payload rendered by the /platform/governance page. */
export interface GovernanceContentPayload {
  readonly catalog: readonly DataCatalogEntry[];
  readonly lineagePreview: LineagePreview;
  readonly quality: DqAssessment;
  readonly trend: readonly DqTrendPoint[];
  readonly issues: readonly DqIssue[];
  readonly effects: readonly DqScenarioEffect[];
  readonly productNames: Readonly<Record<string, string>>;
  readonly catalogIds: readonly string[];
  readonly glossary: readonly BusinessGlossaryEntry[];
  readonly findings: readonly GovernanceFinding[];
  readonly reportTitles: Readonly<Record<string, string>>;
  readonly metricNames: Readonly<Record<string, string>>;
  readonly productCount: number;
  readonly metricCount: number;
}

/** A request for governance catalog, data quality, or full column lineage results. */
export type GovernanceRequest =
  | {
      readonly id: number;
      readonly type: "governance";
      readonly study?: PlatformStudyInput | null;
    }
  | {
      readonly id: number;
      readonly type: "lineage";
      readonly study?: PlatformStudyInput | null;
    };

/** Result payload returned by the governance worker. */
export type GovernanceResult = GovernanceContentPayload | PlatformLineage;

/** The worker's answer to one request. */
export type GovernanceResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly result: GovernanceResult;
    }
  | { readonly id: number; readonly ok: false; readonly error: string };
