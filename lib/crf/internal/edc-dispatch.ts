/**
 * Pure Part 11-style EDC simulation action dispatcher wrapper.
 */

import type {
  EdcSimulationAction,
  EdcSimulationActionInput,
  StudyProtocol,
} from "../types";
import {
  reduceEdcSimulationState,
  stampEdcSimulationAction,
} from "./edc-simulation-engine";

/**
 * Dispatches a pure Part 11-style `EdcSimulationActionInput` against `study.simulationState`,
 * stamping caller `timestamp` once at the dispatch boundary when omitted, and returns an updated `StudyProtocol`.
 */
export function dispatchEdcSimulationAction(
  study: StudyProtocol,
  action: EdcSimulationActionInput,
  nowIso = new Date().toISOString()
): StudyProtocol {
  const stampedAction: EdcSimulationAction = stampEdcSimulationAction(
    action,
    nowIso
  );
  const nextSim = reduceEdcSimulationState(
    study,
    study.simulationState,
    stampedAction
  );
  if (study.simulationState === nextSim) return study;
  return {
    ...study,
    simulationState: nextSim,
  };
}
