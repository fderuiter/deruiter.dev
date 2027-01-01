"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { useStudioHashParams } from "@/hooks/useStudioHashParams";
import type {
  OperationsDashboard as Dashboard,
  OperationsScope,
  OperationsSectionId,
} from "@/lib/clinical-platform/types";
import { PlatformStudyBar, usePlatformActiveStudy } from "../PlatformStudyBar";
import { createOperationsClient } from "./operations-client";
import { OperationsView } from "./OperationsView";

const SECTION_IDS: readonly OperationsSectionId[] = [
  "enrollment",
  "activation",
  "data-management",
  "quality",
  "risk",
  "milestones",
];

function scopeOf(params: Record<string, string>): OperationsScope {
  const scope: { -readonly [K in keyof OperationsScope]: string } = {};
  if (params.study) scope.study = params.study;
  if (params.country) scope.country = params.country;
  if (params.site) scope.site = params.site;
  if (params.runby) scope.runBy = params.runby;
  return scope;
}

function viewOf(params: Record<string, string>): OperationsSectionId | null {
  const view = params.view as OperationsSectionId | undefined;
  return view !== undefined && SECTION_IDS.includes(view) ? view : null;
}

/**
 * The /platform/operations dashboard. The scope and the section live in the
 * URL hash (`#study=DEMO-302&country=DE&view=quality`), so every view has
 * an address and Back walks the drill-down. The dashboard is computed in a
 * Web Worker from the synthetic portfolio; nothing is fetched and no
 * database is woken (ADR 0066).
 */
export function OperationsDashboard({
  repository,
}: {
  readonly repository?: StudyRepositoryClient;
} = {}) {
  const { studyInput, studyKey, fallbackNotice } =
    usePlatformActiveStudy(repository);
  const { params, setParams } = useStudioHashParams();
  const previousStudyKeyRef = useRef(studyKey);

  useEffect(() => {
    if (previousStudyKeyRef.current === studyKey) return;
    previousStudyKeyRef.current = studyKey;
    setParams({ study: null, country: null, site: null }, { replace: true });
  }, [setParams, studyKey]);
  const scope = useMemo(() => scopeOf(params), [params]);
  const view = viewOf(params);
  const scopeKey = JSON.stringify(scope);
  const requestKey = `${scopeKey}|${studyKey}`;
  const [client] = useState(createOperationsClient);
  const [retryCount, setRetryCount] = useState(0);
  const attemptKey = `${requestKey}|${retryCount}`;
  const [result, setResult] = useState<{
    key: string;
    dashboard: Dashboard | null;
    error: string | null;
  } | null>(null);

  useEffect(() => () => client.dispose(), [client]);

  useEffect(() => {
    let live = true;
    client.dashboard(JSON.parse(scopeKey) as OperationsScope, studyInput).then(
      (dashboard) => {
        if (live) setResult({ key: attemptKey, dashboard, error: null });
      },
      (error: unknown) => {
        if (live) {
          setResult((previous) => ({
            key: attemptKey,
            dashboard: previous?.dashboard ?? null,
            error: formatWorkbenchError(error, {
              fallback:
                "The operations dashboard could not be computed. Select Retry to try again.",
            }),
          }));
        }
      }
    );
    return () => {
      live = false;
    };
  }, [attemptKey, client, scopeKey, studyInput]);

  const handleRetry = useCallback(() => {
    setRetryCount((count) => count + 1);
  }, []);

  const onView = useCallback(
    (next: OperationsSectionId) => setParams({ view: next }, { replace: true }),
    [setParams]
  );
  const onRunBy = useCallback(
    (runBy: string) => setParams({ runby: runBy || null }),
    [setParams]
  );

  const dashboard = result?.dashboard ?? null;
  const activeError = result?.key === attemptKey ? result.error : null;
  const busy = result === null || result.key !== attemptKey;

  return (
    <div className="min-w-0">
      <PlatformStudyBar
        fallbackNotice={fallbackNotice}
        repository={repository}
      />
      <p role="status" className="sr-only">
        {busy
          ? "Computing the dashboard from the synthetic portfolio."
          : dashboard === null
            ? ""
            : `Showing the ${dashboard.crumbs.at(-1)?.label ?? "portfolio"} dashboard.`}
      </p>
      {activeError && (
        <WorkbenchErrorBanner
          prefix="The dashboard could not be computed: "
          message={activeError}
          onRetry={handleRetry}
        />
      )}
      {dashboard === null ? (
        !activeError && (
          <div
            aria-hidden="true"
            className="space-y-4"
            data-testid="operations-loading"
          >
            <div className="min-h-6 w-1/3 motion-safe:animate-pulse bg-white/[0.06]" />
            <div className="min-h-24 motion-safe:animate-pulse bg-white/[0.04]" />
            <div className="min-h-64 motion-safe:animate-pulse bg-white/[0.04]" />
          </div>
        )
      ) : (
        <OperationsView
          dashboard={dashboard}
          view={view}
          onView={onView}
          onRunBy={onRunBy}
          busy={busy}
        />
      )}
    </div>
  );
}
