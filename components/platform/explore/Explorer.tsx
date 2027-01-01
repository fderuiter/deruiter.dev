"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import type { StudyRepositoryClient } from "@/components/clinical/study-repository-client";
import {
  decodeExploration,
  encodeExploration,
} from "@/lib/clinical-platform/explore";
import type {
  Exploration,
  ExplorationResult,
} from "@/lib/clinical-platform/types";
import { PlatformStudyBar, usePlatformActiveStudy } from "../PlatformStudyBar";
import { createExploreClient } from "./explore-client";
import { ExplorerView, type HistoryMode } from "./ExplorerView";

/** Where a visitor with no link starts: subjects screened, study by study. */
const START: Exploration = {
  metricId: "subjects_screened",
  dimensions: ["study"],
  filters: [],
  visual: null,
};

// The exploration lives in the URL hash, which repeats keys (`by=study&by=
// month`), so it is read whole rather than through useStudioHashParams,
// which keeps one value per key.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}

const clientHash = () => window.location.hash;
const serverHash = () => "";

function writeHash(hash: string, mode: HistoryMode): void {
  const url = `${window.location.pathname}${window.location.search}#${hash}`;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
  for (const listener of listeners) listener();
}

/**
 * The /platform/explore self-service explorer. The exploration lives in the
 * URL hash (`#metric=subjects_screened&by=study`), so every exploration has
 * an address to share. Each one runs in a Web Worker over the synthetic
 * portfolio; nothing is fetched, nothing is stored on a server and no
 * database is woken (ADR 0066).
 */
export function Explorer({
  repository,
}: {
  readonly repository?: StudyRepositoryClient;
} = {}) {
  const { studyInput, studyKey, fallbackNotice } =
    usePlatformActiveStudy(repository);
  const hash = useSyncExternalStore(subscribe, clientHash, serverHash);
  const decoded = useMemo(
    () => (hash.replace(/^#/, "") === "" ? null : decodeExploration(hash)),
    [hash]
  );
  const exploration = decoded?.ok ? decoded.exploration : START;
  const key = encodeExploration(exploration);
  const requestKey = `${key}|${studyKey}`;
  const [client] = useState(createExploreClient);
  const [retryCount, setRetryCount] = useState(0);
  const attemptKey = `${requestKey}|${retryCount}`;
  const [answer, setAnswer] = useState<{
    key: string;
    result: ExplorationResult | null;
    error: string | null;
  } | null>(null);

  useEffect(() => () => client.dispose(), [client]);

  useEffect(() => {
    // An answer for an exploration the visitor has already changed is
    // dropped: the cleanup marks it stale before the next request goes.
    let live = true;
    client.explore(exploration, studyInput).then(
      (result) => {
        if (live) setAnswer({ key: attemptKey, result, error: null });
      },
      (error: unknown) => {
        if (live) {
          setAnswer((previous) => ({
            key: attemptKey,
            result: previous?.result ?? null,
            error: formatWorkbenchError(error, {
              fallback:
                "The exploration engine could not complete this request. Select Retry to try again.",
            }),
          }));
        }
      }
    );
    return () => {
      live = false;
    };
    // `exploration` is memoized on the hash, so it changes with `key`.
  }, [attemptKey, client, exploration, studyInput]);

  const handleRetry = useCallback(() => {
    setRetryCount((count) => count + 1);
  }, []);

  return (
    <div className="min-w-0">
      <PlatformStudyBar
        fallbackNotice={fallbackNotice}
        repository={repository}
      />
      <ExplorerView
        exploration={exploration}
        result={answer?.result ?? null}
        busy={answer === null || answer.key !== attemptKey}
        error={answer?.key === attemptKey ? answer.error : null}
        onRetry={handleRetry}
        linkError={decoded !== null && !decoded.ok ? decoded.error : null}
        hash={key}
        onChange={(next, mode) => writeHash(encodeExploration(next), mode)}
      />
    </div>
  );
}
