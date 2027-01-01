"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import {
  DATA_QUALITY_RULES,
  GOVERNANCE_POLICIES,
} from "@/lib/clinical-platform/governance";
import type { PlatformLineage } from "@/lib/clinical-platform/types";
import { LineageView } from "../LineageView";
import { PlatformStudyBar, usePlatformActiveStudy } from "../PlatformStudyBar";
import { BusinessGlossary } from "./BusinessGlossary";
import { DataCatalog } from "./DataCatalog";
import { DataQuality } from "./DataQuality";
import { GovernancePolicies } from "./GovernancePolicies";
import { OpenLineageDownload } from "./OpenLineageDownload";
import { StewardshipModel } from "./StewardshipModel";
import { createGovernanceClient } from "./governance-client";
import type { GovernanceContentPayload } from "./protocol";

/**
 * Interactive client wrapper for /platform/governance. Renders the build-time
 * DEMO-301 R1 snapshot immediately with zero worker overhead, rebuilds catalog
 * and data quality checks in a Web Worker whenever another workspace study or
 * revision is active, and loads the full column lineage graph on demand when
 * the user searches, filters, expands, or inspects a node.
 */
export function GovernanceWorkspace({
  initialContent,
  repository,
}: {
  readonly initialContent: GovernanceContentPayload;
  readonly repository?: StudyRepositoryClient;
}) {
  const { studyInput, isDefault, studyKey, fallbackNotice } =
    usePlatformActiveStudy(repository);
  const [client] = useState(createGovernanceClient);
  const [dynamicResult, setDynamicResult] = useState<{
    key: string;
    content: GovernanceContentPayload;
  } | null>(null);
  const [dynamicError, setDynamicError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [governanceRetry, setGovernanceRetry] = useState(0);
  const [wantsFullLineage, setWantsFullLineage] = useState(false);
  const [fullLineageResult, setFullLineageResult] = useState<{
    key: string;
    graph: PlatformLineage;
  } | null>(null);
  const [lineageError, setLineageError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [lineageRetry, setLineageRetry] = useState(0);

  useEffect(() => () => client.dispose(), [client]);

  useEffect(() => {
    if (isDefault || studyInput === null) {
      return;
    }
    let live = true;
    void client.governance(studyInput).then(
      (content) => {
        if (live) {
          setDynamicResult({ key: studyKey, content });
          setDynamicError(null);
        }
      },
      (failure: unknown) => {
        if (live) {
          setDynamicError({
            key: studyKey,
            message: formatWorkbenchError(failure, {
              fallback:
                "Governance results could not be computed. Select Retry to try again.",
            }),
          });
        }
      }
    );
    return () => {
      live = false;
    };
  }, [client, governanceRetry, isDefault, studyInput, studyKey]);

  useEffect(() => {
    if (!wantsFullLineage) {
      return;
    }
    let live = true;
    void client.lineage(isDefault ? null : studyInput).then(
      (graph) => {
        if (live) {
          setFullLineageResult({ key: studyKey, graph });
          setLineageError(null);
        }
      },
      (failure: unknown) => {
        if (live) {
          setLineageError({
            key: studyKey,
            message: formatWorkbenchError(failure, {
              fallback:
                "Full column lineage could not be loaded. Select Retry to try again.",
            }),
          });
        }
      }
    );
    return () => {
      live = false;
    };
  }, [client, isDefault, lineageRetry, studyInput, studyKey, wantsFullLineage]);

  const handleRequestFullLineage = useCallback(() => {
    setWantsFullLineage(true);
  }, []);

  const handleRetryGovernance = useCallback(() => {
    setDynamicError(null);
    setGovernanceRetry((count) => count + 1);
  }, []);

  const handleRetryLineage = useCallback(() => {
    setLineageError(null);
    setLineageRetry((count) => count + 1);
  }, []);

  const error =
    !isDefault && dynamicError?.key === studyKey ? dynamicError.message : null;
  const content =
    !isDefault && dynamicResult?.key === studyKey
      ? dynamicResult.content
      : initialContent;
  const busy =
    !isDefault &&
    studyInput !== null &&
    dynamicResult?.key !== studyKey &&
    error === null;

  const activeFullLineage =
    fullLineageResult?.key === studyKey ? fullLineageResult.graph : null;
  const activeLineageError =
    lineageError?.key === studyKey ? lineageError.message : null;
  const isLoadingFullLineage =
    wantsFullLineage &&
    activeFullLineage === null &&
    activeLineageError === null;

  const catalogIdSet = useMemo(
    () => new Set(content.catalogIds),
    [content.catalogIds]
  );

  return (
    <div className="min-w-0" aria-busy={busy || undefined}>
      <PlatformStudyBar
        fallbackNotice={fallbackNotice}
        repository={repository}
      />
      <p role="status" className="sr-only">
        {busy
          ? "Rebuilding data catalog, lineage, and data quality checks for the active study."
          : "Showing governance catalog and data quality results."}
      </p>
      {error !== null && (
        <WorkbenchErrorBanner
          prefix="Governance results could not be computed for the active study: "
          message={error}
          onRetry={handleRetryGovernance}
        />
      )}
      <div className="space-y-16">
        <section aria-labelledby="catalog" className="min-w-0">
          <h2
            id="catalog"
            className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em]"
          >
            Data catalog
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            {content.productCount} data products and {content.metricCount}{" "}
            governed metrics. A product&apos;s quality score is the mean pass
            rate of the data quality rules that checked it, from the same
            assessment the quality tests run.
          </p>
          <div className="mt-6">
            <DataCatalog
              entries={content.catalog}
              reportTitles={content.reportTitles}
            />
          </div>
        </section>

        <section aria-labelledby="lineage" className="min-w-0">
          <h2
            id="lineage"
            className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em]"
          >
            Lineage
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            Column-level provenance tracing collected clinical variables through
            SDTM, medallion layers, semantic metrics, and regulatory reports.
            Search across columns, move with arrow keys, and press Enter to
            inspect downstream impact and accountable owners.
          </p>
          <div className="mt-6">
            {activeLineageError !== null && (
              <WorkbenchErrorBanner
                className="mb-4"
                prefix="Full column lineage could not be loaded: "
                message={activeLineageError}
                onRetry={handleRetryLineage}
              />
            )}
            <LineageView
              graph={activeFullLineage ?? content.lineagePreview.graph}
              totalNodeCount={
                activeFullLineage !== null
                  ? activeFullLineage.nodes.length
                  : content.lineagePreview.totalNodes
              }
              stageTotals={
                activeFullLineage !== null
                  ? undefined
                  : content.lineagePreview.stageCounts
              }
              isCompactPreview={activeFullLineage === null}
              isLoadingFullGraph={isLoadingFullLineage}
              onRequestFullGraph={handleRequestFullLineage}
            />
            <OpenLineageDownload
              loadGraph={() => client.lineage(isDefault ? null : studyInput)}
              dataCut={content.quality.dataCut}
            />
          </div>
        </section>

        <section aria-labelledby="quality" className="min-w-0">
          <h2
            id="quality"
            className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em]"
          >
            Data quality
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            {DATA_QUALITY_RULES.length} rules check the platform&apos;s data
            products and the Study Data Pipeline, each under one DAMA dimension,
            with a severity, a threshold and the steward who owns it. The same
            assessment gives each catalog entry its quality score.
          </p>
          <div className="mt-6">
            <DataQuality
              assessment={content.quality}
              trend={content.trend}
              issues={content.issues}
              effects={content.effects}
              rules={DATA_QUALITY_RULES}
              productNames={content.productNames}
              catalogIds={catalogIdSet}
            />
          </div>
        </section>

        <section aria-labelledby="glossary" className="min-w-0">
          <h2
            id="glossary"
            className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em]"
          >
            Business glossary
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            The terms the governed metrics are defined in, read from the
            site&apos;s one glossary, so a definition here matches the one in
            every tooltip. Sources are cited by reference.
          </p>
          <div className="mt-6">
            <BusinessGlossary
              entries={content.glossary}
              metricNames={content.metricNames}
            />
          </div>
        </section>

        <section aria-labelledby="stewardship" className="min-w-0">
          <h2
            id="stewardship"
            className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em]"
          >
            Stewardship
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            {content.findings.length === 0
              ? "The stewardship check passes: every role sits in exactly one domain, every product and metric has an owner and a steward from the same domain, and every decision has one accountable role."
              : `The stewardship check found ${content.findings.length} ${content.findings.length === 1 ? "problem" : "problems"}:`}
          </p>
          {content.findings.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-200">
              {content.findings.map((finding) => (
                <li
                  key={`${finding.rule}-${finding.subject}-${finding.message}`}
                >
                  {finding.message}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6">
            <StewardshipModel />
          </div>
        </section>

        <section aria-labelledby="policies" className="min-w-0">
          <h2
            id="policies"
            className="scroll-mt-24 text-2xl font-semibold tracking-[-0.02em]"
          >
            Policies
          </h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            {GOVERNANCE_POLICIES.length} policies, written as data so this page
            and the tests read the same rules. A rule applied in code names the
            platform function that applies it.
          </p>
          <div className="mt-6">
            <GovernancePolicies />
          </div>
        </section>
      </div>
    </div>
  );
}
