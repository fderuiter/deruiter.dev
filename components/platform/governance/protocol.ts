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
  PlatformLineage,
} from "@/lib/clinical-platform";
import type { PlatformStudyInput } from "../study-context";
import type { DqScenarioEffect } from "./DataQuality";

/** Serialisable governance payload rendered by the /platform/governance page. */
export interface GovernanceContentPayload {
  readonly catalog: readonly DataCatalogEntry[];
  readonly lineage: PlatformLineage;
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

/** A request for governance catalog and data quality results. */
export interface GovernanceRequest {
  readonly id: number;
  readonly type: "governance";
  readonly study?: PlatformStudyInput | null;
}

/** The worker's answer to one request. */
export type GovernanceResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly result: GovernanceContentPayload;
    }
  | { readonly id: number; readonly ok: false; readonly error: string };
