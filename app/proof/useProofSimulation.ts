"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TheoremId } from "@/lib/proof";
import type { TerminalLog } from "@/components/proof/ProofTerminalConsole";
import { makeLogId } from "./useProofSession";

/** A worker that reports nothing for this long is presumed stuck and restarted. */
export const SIMULATION_WATCHDOG_MS = 5000;

/** Progress lines are batched into the terminal at most this often. */
export const SIMULATION_FLUSH_MS = 100;

interface SimulationProgress {
  step: number;
  total: number;
  log: string;
}

interface SimulationRequest {
  mode: "normal" | "loop";
  theoremId: TheoremId;
  customFormulas?: string[];
  sandboxSteps?: string[];
}

interface ProofSimulationOptions {
  appendLogs: (...logs: TerminalLog[]) => void;
  announce: (text: string) => void;
}

/** A buffered progress line and the attempt that produced it. */
interface PendingLog {
  readonly requestId: number;
  readonly log: TerminalLog;
}

/**
 * Runs the proof simulation in a Web Worker. Progress lines are batched into
 * the terminal, a watchdog restarts a worker that goes silent, and replies to
 * a request that has since been aborted are ignored.
 *
 * Each buffered line carries its attempt (#3800). When an attempt finishes or
 * fails, its lines are written before the final line and progress stays
 * cleared. When it is aborted, timed out or replaced, its unwritten lines are
 * dropped, so they never show as the next attempt's output.
 */
export function useProofSimulation({
  appendLogs,
  announce,
}: ProofSimulationOptions) {
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationProgress, setSimulationProgress] =
    useState<SimulationProgress | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const workerUnavailableRef = useRef(false);
  const workerRespondedRef = useRef(false);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLogsRef = useRef<PendingLog[]>([]);
  const requestIdRef = useRef(0);
  /** The attempt whose progress may show, or null when none is running. */
  const activeRequestRef = useRef<number | null>(null);
  const activePayloadRef = useRef<
    (SimulationRequest & { requestId: number }) | null
  >(null);
  const initWorkerRef = useRef<() => void>(() => {});

  const cancelFallbackSimulation = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  /** Writes one attempt's buffered lines now, without touching progress. */
  const flushAttempt = useCallback(
    (requestId: number) => {
      const mine = pendingLogsRef.current.filter(
        (entry) => entry.requestId === requestId
      );
      pendingLogsRef.current = [];
      if (mine.length > 0) appendLogs(...mine.map((entry) => entry.log));
    },
    [appendLogs]
  );

  /** Ends the running attempt: no later batch may revive its progress. */
  const endAttempt = useCallback(() => {
    activeRequestRef.current = null;
    activePayloadRef.current = null;
    pendingLogsRef.current = [];
    cancelFallbackSimulation();
  }, [cancelFallbackSimulation]);

  const handleWatchdogTimeout = useCallback(() => {
    endAttempt();
    workerRef.current?.terminate();
    initWorkerRef.current();
    setIsSimulating(false);
    setSimulationProgress(null);
    clearWatchdog();
    appendLogs({
      id: makeLogId("out-timeout"),
      type: "error",
      text: "Background calculation terminated by watchdog: execution exceeded 5-second limit (potential infinite loop detected)",
    });
    announce(
      "Background calculation terminated by watchdog: execution exceeded 5-second limit."
    );
  }, [endAttempt, clearWatchdog, appendLogs, announce]);

  const resetWatchdog = useCallback(() => {
    clearWatchdog();
    watchdogRef.current = setTimeout(
      handleWatchdogTimeout,
      SIMULATION_WATCHDOG_MS
    );
  }, [clearWatchdog, handleWatchdogTimeout]);

  const handleSimulationMessage = useCallback(
    (
      message:
        | {
            type?: string;
            requestId?: number;
            log?: string;
            stepsCompleted?: number;
            message?: string;
          }
        | null
        | undefined
    ) => {
      if (!message) return;

      // Discard stale in-flight messages from previous request IDs
      if (message.requestId && message.requestId !== requestIdRef.current) {
        return;
      }

      resetWatchdog();

      if (message.type === "progress" && typeof message.log === "string") {
        pendingLogsRef.current.push({
          requestId: requestIdRef.current,
          log: { id: makeLogId("sim"), type: "output", text: message.log },
        });
        announce(`Simulation update: ${message.log}`);
      } else if (message.type === "done") {
        flushAttempt(requestIdRef.current);
        endAttempt();
        setIsSimulating(false);
        setSimulationProgress(null);
        clearWatchdog();
        appendLogs({
          id: makeLogId("sim-done"),
          type: "success",
          text: `✔ Background Simulation completed successfully with ${message.stepsCompleted} steps.`,
        });
        announce("Background proof simulation completed successfully.");
      } else if (message.type === "error") {
        flushAttempt(requestIdRef.current);
        endAttempt();
        setIsSimulating(false);
        setSimulationProgress(null);
        clearWatchdog();
        appendLogs({
          id: makeLogId("sim-err"),
          type: "error",
          text: `Background Simulation error: ${message.message}`,
        });
        announce(`Background proof simulation error: ${message.message}`);
      }
    },
    [
      clearWatchdog,
      resetWatchdog,
      appendLogs,
      announce,
      flushAttempt,
      endAttempt,
    ]
  );

  const runInThreadSimulation = useCallback(
    (payload: SimulationRequest & { requestId: number }) => {
      cancelFallbackSimulation();
      if (payload.mode === "loop") {
        // Avoid freezing the main thread; emit the boot notice and let the
        // existing 5-second watchdog terminate the simulated loop cleanly.
        handleSimulationMessage({
          type: "progress",
          requestId: payload.requestId,
          log: "Starting loop simulation: this will enter an infinite loop to test the 5s watchdog...",
        });
        return;
      }

      void import("./proof-worker")
        .then(({ resolveWorkerSimulationSteps }) => {
          if (activeRequestRef.current !== payload.requestId) return;
          let steps: string[];
          try {
            steps = resolveWorkerSimulationSteps(
              payload.theoremId,
              payload.customFormulas,
              payload.sandboxSteps
            );
          } catch (error) {
            handleSimulationMessage({
              type: "error",
              requestId: payload.requestId,
              message:
                error instanceof Error
                  ? error.message
                  : "Invalid custom proof.",
            });
            return;
          }

          let currentStep = 0;
          const next = () => {
            if (activeRequestRef.current !== payload.requestId) return;
            if (currentStep < steps.length) {
              handleSimulationMessage({
                type: "progress",
                requestId: payload.requestId,
                log: `[Step ${currentStep + 1}/${steps.length}] ${steps[currentStep]}`,
              });
              currentStep += 1;
              fallbackTimerRef.current = setTimeout(next, 200);
            } else {
              fallbackTimerRef.current = null;
              handleSimulationMessage({
                type: "done",
                requestId: payload.requestId,
                stepsCompleted: steps.length,
              });
            }
          };

          next();
        })
        .catch(() => {
          if (activeRequestRef.current !== payload.requestId) return;
          handleSimulationMessage({
            type: "error",
            requestId: payload.requestId,
            message: "The proof simulation engine could not start.",
          });
        });
    },
    [cancelFallbackSimulation, handleSimulationMessage]
  );

  const initWorker = useCallback(() => {
    if (
      typeof window === "undefined" ||
      typeof Worker === "undefined" ||
      workerUnavailableRef.current
    ) {
      return;
    }
    workerRef.current?.terminate();

    let worker: Worker;
    try {
      worker = new Worker(new URL("./proof-worker.ts", import.meta.url));
    } catch {
      workerUnavailableRef.current = true;
      workerRef.current = null;
      return;
    }

    workerRespondedRef.current = false;

    worker.onmessage = (event) => {
      if (workerRef.current !== worker) return;
      workerRespondedRef.current = true;
      handleSimulationMessage(event.data);
    };

    worker.onerror = (event) => {
      event.preventDefault?.();
      if (workerRef.current !== worker) return;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      workerRef.current = null;

      if (!workerRespondedRef.current) {
        workerUnavailableRef.current = true;
        const currentPayload = activePayloadRef.current;
        if (
          currentPayload &&
          currentPayload.requestId === activeRequestRef.current
        ) {
          runInThreadSimulation(currentPayload);
        }
        return;
      }

      handleSimulationMessage({
        type: "error",
        requestId: requestIdRef.current,
        message: "The simulation worker stopped unexpectedly.",
      });
    };

    workerRef.current = worker;
  }, [handleSimulationMessage, runInThreadSimulation]);

  useEffect(() => {
    initWorkerRef.current = initWorker;
  }, [initWorker]);

  useEffect(() => {
    initWorker();

    const flushInterval = setInterval(() => {
      if (pendingLogsRef.current.length === 0) return;
      const batch = pendingLogsRef.current;
      pendingLogsRef.current = [];
      const logsToAppend = batch.map((entry) => entry.log);
      appendLogs(...logsToAppend);
      // Only the running attempt's own lines may move its progress.
      const active = activeRequestRef.current;
      if (
        active === null ||
        batch.some((entry) => entry.requestId !== active)
      ) {
        return;
      }

      const stepLogs = logsToAppend.filter(
        (log) => log.type === "output" && log.text.includes("[Step")
      );
      const match = stepLogs.at(-1)?.text.match(/\[Step (\d+)\/(\d+)\] (.*)/);
      if (match) {
        setSimulationProgress({
          step: parseInt(match[1], 10),
          total: parseInt(match[2], 10),
          log: match[3],
        });
      }
    }, SIMULATION_FLUSH_MS);

    return () => {
      workerRef.current?.terminate();
      cancelFallbackSimulation();
      clearInterval(flushInterval);
      clearWatchdog();
    };
  }, [initWorker, cancelFallbackSimulation, clearWatchdog, appendLogs]);

  /** Cancels any running simulation; its late replies are ignored. */
  const abortSimulation = useCallback(() => {
    requestIdRef.current += 1;
    endAttempt();
    workerRef.current?.postMessage({ type: "ABORT" });
    setIsSimulating(false);
    setSimulationProgress(null);
    clearWatchdog();
  }, [clearWatchdog, endAttempt]);

  const startSimulation = useCallback(
    ({ mode, theoremId, customFormulas, sandboxSteps }: SimulationRequest) => {
      requestIdRef.current += 1;
      const requestId = requestIdRef.current;
      const payload = {
        requestId,
        mode,
        theoremId,
        customFormulas,
        sandboxSteps,
      };
      // A previous attempt's unwritten lines are not this attempt's output.
      pendingLogsRef.current = [];
      activeRequestRef.current = requestId;
      activePayloadRef.current = payload;
      setIsSimulating(true);
      setSimulationProgress({
        step: 1,
        total: sandboxSteps?.length ?? 10,
        log: "Booting Proof Simulation Engine...",
      });
      resetWatchdog();
      if (workerRef.current) {
        workerRef.current.postMessage({
          type: "START_SIMULATION",
          requestId,
          mode,
          theoremId,
          customFormulas,
          sandboxSteps,
        });
      } else if (workerUnavailableRef.current) {
        runInThreadSimulation(payload);
      }
    },
    [resetWatchdog, runInThreadSimulation]
  );

  return {
    isSimulating,
    simulationProgress,
    startSimulation,
    abortSimulation,
  };
}
