"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { projectStudyAnalysisIntent } from "@/lib/study-workspace/analysis";
import { projectStudyNarrative } from "@/lib/study-workspace/narrative";
import type { StudyWorkspace } from "@/lib/study-workspace/types";
import { formatWorkbenchError } from "@/components/clinical/workbench-error";
import {
  STUDY_LINEAGE_PROTOCOL_VERSION,
  type EndpointLineageContext,
  type EndpointLineageTarget,
  type ResolvedStudyLineage,
  type StudyLineageCommand,
  type StudyLineageHost,
  type StudyLineageResponse,
} from "./lineage-protocol";

/** Either an in-memory pipeline context or a serializable worker chain map. */
export type StudyPipelineLineage =
  EndpointLineageContext | ResolvedStudyLineage;

interface UseStudyPipelineLineageOptions {
  readonly studyId: string;
  readonly workspace: StudyWorkspace;
  readonly enabled: boolean;
  readonly explicitLineage?: StudyPipelineLineage | null;
}

interface UseStudyPipelineLineageResult {
  readonly lineage: StudyPipelineLineage | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly retry: () => void;
}

function collectEndpointTargets(
  workspace: StudyWorkspace
): readonly EndpointLineageTarget[] {
  const byId = new Map<string, EndpointLineageTarget>();
  const narrative = projectStudyNarrative(workspace);
  for (const objective of narrative.objectives) {
    for (const endpoint of objective.endpoints) {
      if (!endpoint.id) continue;
      byId.set(endpoint.id, {
        id: endpoint.id,
        name: endpoint.name,
        text: endpoint.text,
        levelDecode: endpoint.level?.decode,
        purpose: endpoint.purpose,
      });
    }
  }
  const analysis = projectStudyAnalysisIntent(workspace);
  for (const estimand of analysis.estimands) {
    const id = estimand.variableOfInterestId;
    if (!id || byId.has(id)) continue;
    byId.set(id, {
      id,
      name: estimand.endpointName ?? id,
    });
  }
  return [...byId.values()];
}

function createLineageWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("./lineage.worker.ts", import.meta.url));
  } catch {
    return null;
  }
}

/**
 * Derives six-stage endpoint lineage off the main thread for the active study
 * revision. Results are cached by `${studyId}:${workspace.revision.id}`, stale
 * responses are dropped by monotonic `sequenceId`, and worker-less contexts or
 * pre-response `worker.onerror` failures fall back asynchronously to the shared
 * `lineage-host.ts` module without blocking tab paint.
 */
export function useStudyPipelineLineage({
  studyId,
  workspace,
  enabled,
  explicitLineage,
}: UseStudyPipelineLineageOptions): UseStudyPipelineLineageResult {
  const revisionId = workspace.revision.id;
  const cacheKey = `${studyId}:${revisionId}`;
  const shouldDerive = explicitLineage === undefined && enabled;

  const [resolvedByKey, setResolvedByKey] = useState<
    Readonly<Record<string, ResolvedStudyLineage>>
  >({});
  const [errorByKey, setErrorByKey] = useState<
    Readonly<Record<string, string>>
  >({});
  const [retryNonce, setRetryNonce] = useState(0);

  const workerRef = useRef<Worker | null>(null);
  const workerUnavailableRef = useRef(false);
  const workerRespondedRef = useRef(false);
  const inThreadHostRef = useRef<StudyLineageHost | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextSequenceIdRef = useRef(1);
  const activeSequenceIdRef = useRef<number | null>(null);
  const pendingCommandRef = useRef<{
    readonly key: string;
    readonly command: Extract<StudyLineageCommand, { kind: "resolve" }>;
  } | null>(null);
  const mountedRef = useRef(true);

  const cachedLineage = resolvedByKey[cacheKey];
  const currentError = errorByKey[cacheKey] ?? null;

  const retry = useCallback(() => {
    setErrorByKey((prev) => {
      if (!(cacheKey in prev)) return prev;
      const next = { ...prev };
      delete next[cacheKey];
      return next;
    });
    setRetryNonce((n) => n + 1);
  }, [cacheKey]);

  const endpoints = useMemo(
    () =>
      shouldDerive && !cachedLineage && !currentError
        ? collectEndpointTargets(workspace)
        : [],
    [shouldDerive, cachedLineage, currentError, workspace]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeSequenceIdRef.current = null;
      pendingCommandRef.current = null;
      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      if (workerRef.current) {
        workerRef.current.onmessage = null;
        workerRef.current.onerror = null;
        workerRef.current.terminate();
        workerRef.current = null;
      }
      if (inThreadHostRef.current) {
        inThreadHostRef.current.dispose();
        inThreadHostRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!shouldDerive || cachedLineage || currentError) return;

    const sequenceId = nextSequenceIdRef.current++;
    activeSequenceIdRef.current = sequenceId;

    const command: Extract<StudyLineageCommand, { kind: "resolve" }> = {
      protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
      kind: "resolve",
      sequenceId,
      studyId,
      revisionId,
      usdm: workspace.usdm,
      selection: workspace.selection,
      endpoints,
    };
    pendingCommandRef.current = { key: cacheKey, command };

    const handleResponse = (
      response: StudyLineageResponse,
      expectedKey: string
    ) => {
      if (!mountedRef.current) return;
      if (response.sequenceId !== activeSequenceIdRef.current) return;
      if (response.kind === "canceled") return;

      pendingCommandRef.current = null;
      if (response.kind === "error") {
        const formatted = formatWorkbenchError(response.message, {
          fallback:
            "Pipeline lineage could not be derived right now. Select Retry to try again.",
        });
        setErrorByKey((prev) =>
          prev[expectedKey] === formatted
            ? prev
            : { ...prev, [expectedKey]: formatted }
        );
        return;
      }

      const resolved = response.lineage;
      setErrorByKey((prev) => {
        if (!(expectedKey in prev)) return prev;
        const next = { ...prev };
        delete next[expectedKey];
        return next;
      });
      setResolvedByKey((prev) =>
        prev[expectedKey] === resolved
          ? prev
          : { ...prev, [expectedKey]: resolved }
      );
    };

    const runInThreadAsync = (
      targetKey: string,
      targetCommand: Extract<StudyLineageCommand, { kind: "resolve" }>
    ) => {
      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current);
      }
      // Schedule on a macrotask so the skeleton paints before in-thread derivation.
      fallbackTimerRef.current = setTimeout(() => {
        fallbackTimerRef.current = null;
        if (
          !mountedRef.current ||
          activeSequenceIdRef.current !== targetCommand.sequenceId
        ) {
          return;
        }
        void import("./lineage-host")
          .then(({ createStudyLineageHost }) => {
            if (
              !mountedRef.current ||
              activeSequenceIdRef.current !== targetCommand.sequenceId
            ) {
              return;
            }
            if (!inThreadHostRef.current) {
              inThreadHostRef.current = createStudyLineageHost((response) => {
                const pending = pendingCommandRef.current;
                if (!pending) return;
                handleResponse(response, pending.key);
              });
            }
            inThreadHostRef.current.receive(targetCommand);
          })
          .catch(() => {
            handleResponse(
              {
                protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
                kind: "error",
                sequenceId: targetCommand.sequenceId,
                message: "Lineage host failed to load.",
              },
              targetKey
            );
          });
      }, 0);
    };

    const detachWorker = () => {
      const released = workerRef.current;
      workerRef.current = null;
      if (released) {
        released.onmessage = null;
        released.onerror = null;
        released.terminate();
      }
    };

    const ensureWorker = (): Worker | null => {
      if (workerUnavailableRef.current) return null;
      if (workerRef.current) return workerRef.current;
      const created = createLineageWorker();
      if (!created) {
        workerUnavailableRef.current = true;
        return null;
      }
      workerRef.current = created;
      workerRespondedRef.current = false;

      created.onmessage = (event: MessageEvent<StudyLineageResponse>) => {
        if (workerRef.current !== created) return;
        workerRespondedRef.current = true;
        const pending = pendingCommandRef.current;
        if (!pending) return;
        handleResponse(event.data, pending.key);
      };

      created.onerror = (event) => {
        event.preventDefault();
        if (workerRef.current !== created) return;
        const pending = pendingCommandRef.current;
        if (!workerRespondedRef.current) {
          // Worker never delivered a message (e.g., CSP or script load error):
          // fall back asynchronously to the in-thread host and replay.
          workerUnavailableRef.current = true;
          detachWorker();
          if (pending) {
            runInThreadAsync(pending.key, pending.command);
          }
          return;
        }
        detachWorker();
        if (pending) {
          handleResponse(
            {
              protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
              kind: "error",
              sequenceId: pending.command.sequenceId,
              message: event.message || "The lineage worker failed.",
            },
            pending.key
          );
        }
      };

      return created;
    };

    const worker = ensureWorker();
    if (worker) {
      try {
        worker.postMessage(command);
      } catch {
        workerUnavailableRef.current = true;
        detachWorker();
        runInThreadAsync(cacheKey, command);
      }
    } else {
      runInThreadAsync(cacheKey, command);
    }

    return () => {
      if (activeSequenceIdRef.current === sequenceId) {
        activeSequenceIdRef.current = null;
      }
      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      const cancelCommand: StudyLineageCommand = {
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "cancel",
        sequenceId,
      };
      if (workerRef.current) {
        try {
          workerRef.current.postMessage(cancelCommand);
        } catch {
          // Ignore cancel errors on torn-down workers.
        }
      }
      if (inThreadHostRef.current) {
        inThreadHostRef.current.receive(cancelCommand);
      }
    };
  }, [
    shouldDerive,
    cachedLineage,
    currentError,
    retryNonce,
    cacheKey,
    studyId,
    revisionId,
    workspace.usdm,
    workspace.selection,
    endpoints,
  ]);

  if (explicitLineage !== undefined) {
    return { lineage: explicitLineage, loading: false, error: null, retry };
  }

  if (!enabled) {
    return { lineage: null, loading: false, error: null, retry };
  }

  if (cachedLineage) {
    return { lineage: cachedLineage, loading: false, error: null, retry };
  }

  if (currentError) {
    return { lineage: null, loading: false, error: currentError, retry };
  }

  return { lineage: null, loading: true, error: null, retry };
}
