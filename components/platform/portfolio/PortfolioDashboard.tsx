"use client";

import { useCallback, useEffect, useState } from "react";
import { WorkbenchErrorBanner } from "@/components/clinical/WorkbenchErrorBanner";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import type {
  EnrollmentWhatIf,
  PortfolioDashboard as Dashboard,
} from "@/lib/clinical-platform/types";
import { PlatformStudyBar, usePlatformActiveStudy } from "../PlatformStudyBar";
import type { PlatformStudyInput } from "../study-context";
import { createPortfolioClient } from "./portfolio-client";
import { PortfolioView } from "./PortfolioView";

interface LoadedPortfolio {
  readonly studyKey: string;
  readonly studyInput: PlatformStudyInput | null;
  readonly dashboard: Dashboard;
}

interface PortfolioError {
  readonly studyKey: string;
  readonly message: string;
}

/**
 * The /platform/portfolio dashboard. It is computed in a Web Worker from
 * the synthetic portfolio; nothing is fetched and no database is woken
 * (ADR 0066).
 */
export function PortfolioDashboard({
  repository,
}: {
  readonly repository?: StudyRepositoryClient;
} = {}) {
  const { studyInput, studyKey, fallbackNotice } =
    usePlatformActiveStudy(repository);
  const [client] = useState(createPortfolioClient);
  const [retryCount, setRetryCount] = useState(0);
  const [loaded, setLoaded] = useState<LoadedPortfolio | null>(null);
  const [error, setError] = useState<PortfolioError | null>(null);

  useEffect(() => () => client.dispose(), [client]);

  useEffect(() => {
    let live = true;
    const requestedStudyKey = studyKey;
    const requestedStudyInput = studyInput;
    client.dashboard(requestedStudyInput).then(
      (result) => {
        if (live) {
          setLoaded({
            studyKey: requestedStudyKey,
            studyInput: requestedStudyInput,
            dashboard: result,
          });
          setError(null);
        }
      },
      (failure: unknown) => {
        if (live) {
          setError({
            studyKey: requestedStudyKey,
            message: formatWorkbenchError(failure, {
              fallback:
                "The portfolio dashboard could not be computed. Select Retry to try again.",
            }),
          });
        }
      }
    );
    return () => {
      live = false;
    };
  }, [client, retryCount, studyInput, studyKey]);

  const handleRetry = useCallback(() => {
    setError(null);
    setRetryCount((count) => count + 1);
  }, []);

  const activeLoaded =
    loaded !== null && loaded.studyKey === studyKey ? loaded : null;
  const activeError =
    error !== null && error.studyKey === studyKey ? error.message : null;
  const loadedStudyInput = activeLoaded?.studyInput ?? null;

  const onWhatIf = useCallback(
    (studyId: string, whatIf: EnrollmentWhatIf | null) =>
      client.forecast(studyId, whatIf, loadedStudyInput),
    [client, loadedStudyInput]
  );

  return (
    <div className="min-w-0">
      <PlatformStudyBar
        fallbackNotice={fallbackNotice}
        repository={repository}
      />
      <p role="status" className="sr-only">
        {activeLoaded === null
          ? activeError === null
            ? "Computing the portfolio dashboard from the synthetic portfolio."
            : ""
          : "Showing the portfolio dashboard."}
      </p>
      {activeError !== null && (
        <WorkbenchErrorBanner
          prefix="The dashboard could not be computed: "
          message={activeError}
          onRetry={handleRetry}
        />
      )}
      {activeLoaded === null ? (
        activeError === null && (
          <div
            aria-hidden="true"
            className="space-y-4"
            data-testid="portfolio-loading"
          >
            <div className="min-h-6 w-1/3 motion-safe:animate-pulse bg-white/[0.06]" />
            <div className="min-h-80 motion-safe:animate-pulse bg-white/[0.04]" />
            <div className="min-h-64 motion-safe:animate-pulse bg-white/[0.04]" />
          </div>
        )
      ) : (
        <PortfolioView
          key={activeLoaded.studyKey}
          dashboard={activeLoaded.dashboard}
          onWhatIf={onWhatIf}
        />
      )}
    </div>
  );
}
