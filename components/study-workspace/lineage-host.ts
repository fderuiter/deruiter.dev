/**
 * Shared endpoint lineage host for Clinical Study Studio. Runs
 * `prepareStudyHandoff`, `runPipeline`, `buildTlfOutputs`, and
 * `createLineageIndex` from `@/lib/study-data` against a live USDM document
 * and resolves every endpoint's six-stage chain into a serializable map.
 *
 * Used directly by `lineage.worker.ts` in the browser and loaded asynchronously
 * on the main thread when Workers are unavailable or fail before responding.
 *
 * This module never imports any component, hook, or client that constructs
 * the worker (chunk cycle guard, AGENTS.md section 21, #853).
 */
import {
  DEFAULT_SEED,
  DEFAULT_SUBJECT_COUNT,
  StudyDefinitionError,
  buildTlfOutputs,
  createLineageIndex,
  prepareStudyHandoff,
  runPipeline,
  type PipelineRun,
  type StudyDefinition,
  type TlfOutputs,
} from "@/lib/study-data";
import {
  STUDY_LINEAGE_PROTOCOL_VERSION,
  parseStudyLineageCommand,
  resolveEndpointLineageChain,
  type EndpointLineageChain,
  type EndpointLineageContext,
  type EndpointLineageTarget,
  type ResolvedStudyLineage,
  type StudyLineageCommand,
  type StudyLineageHost,
  type StudyLineageResponse,
} from "./lineage-protocol";

export {
  STUDY_LINEAGE_PROTOCOL_VERSION,
  type StudyLineageCommand,
  type StudyLineageResponse,
};

/** Configuration options for {@link createStudyLineageHost}. */
interface StudyLineageHostOptions {
  /** Optional synthetic subject count override (defaults to `DEFAULT_SUBJECT_COUNT`). */
  readonly nSubjects?: number;
  /** Optional deterministic seed override (defaults to `DEFAULT_SEED`). */
  readonly seed?: number;
}

/**
 * Builds a read-only `EndpointLineageContext` from public `@/lib/study-data`
 * pipeline artifacts using `createLineageIndex`.
 */
export function createEndpointLineageContext(
  definition: StudyDefinition,
  run: PipelineRun,
  outputs: TlfOutputs
): EndpointLineageContext {
  return {
    studyId: definition.studyId,
    definition,
    run,
    outputs,
    lineageIndex: createLineageIndex(definition, run, outputs),
  };
}

function deriveStudyLineage(
  command: Extract<StudyLineageCommand, { kind: "resolve" }>,
  options: StudyLineageHostOptions
): ResolvedStudyLineage {
  let definition: StudyDefinition;
  try {
    const handoff = prepareStudyHandoff(command.usdm, command.selection);
    definition = handoff.definition;
  } catch (error) {
    if (error instanceof StudyDefinitionError) {
      return {
        studyId: command.studyId,
        revisionId: command.revisionId,
        status: "no-run",
        chains: {},
      };
    }
    return {
      studyId: command.studyId,
      revisionId: command.revisionId,
      status: "no-run",
      chains: {},
    };
  }

  try {
    const run = runPipeline(definition, {
      seed: options.seed ?? DEFAULT_SEED,
      nSubjects: options.nSubjects ?? DEFAULT_SUBJECT_COUNT,
    });
    const outputs = buildTlfOutputs(definition, run);
    const context = createEndpointLineageContext(definition, run, outputs);

    const targetsById = new Map<string, EndpointLineageTarget>();
    for (const objective of definition.design.objectives) {
      for (const ep of objective.endpoints) {
        targetsById.set(ep.id, {
          id: ep.id,
          name: ep.name,
          text: ep.text,
          levelDecode: ep.level.decode,
          purpose: ep.purpose,
        });
      }
    }
    for (const ep of command.endpoints) {
      if (ep.id) {
        targetsById.set(ep.id, ep);
      }
    }

    const chains: Record<string, EndpointLineageChain> = {};
    for (const [endpointId, target] of targetsById) {
      chains[endpointId] = resolveEndpointLineageChain(target, context);
    }

    return {
      studyId: command.studyId,
      revisionId: command.revisionId,
      status: "ready",
      chains,
    };
  } catch {
    return {
      studyId: command.studyId,
      revisionId: command.revisionId,
      status: "no-run",
      chains: {},
    };
  }
}

/**
 * Creates an endpoint lineage derivation host. `post` delivers each
 * serializable response: the worker passes `self.postMessage`, and a
 * worker-less caller passes its own receiver callback.
 */
export function createStudyLineageHost(
  post: (response: StudyLineageResponse) => void,
  options: StudyLineageHostOptions = {}
): StudyLineageHost {
  let activeSequenceId: number | null = null;
  let disposed = false;

  const send = (response: StudyLineageResponse) => {
    if (!disposed) post(response);
  };

  return {
    receive(data) {
      if (disposed) return;

      const command = parseStudyLineageCommand(data);
      if (!command) {
        const rawSequence =
          typeof data === "object" &&
          data !== null &&
          Number.isSafeInteger((data as { sequenceId?: unknown }).sequenceId) &&
          (data as { sequenceId: number }).sequenceId >= 0
            ? (data as { sequenceId: number }).sequenceId
            : 0;
        send({
          protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
          kind: "error",
          sequenceId: rawSequence,
          message: "Invalid lineage command.",
        });
        return;
      }

      if (command.kind === "cancel") {
        if (
          command.sequenceId === undefined ||
          command.sequenceId === activeSequenceId
        ) {
          activeSequenceId = null;
        }
        return;
      }

      if (activeSequenceId !== null && command.sequenceId < activeSequenceId) {
        send({
          protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId: command.sequenceId,
        });
        return;
      }

      activeSequenceId = command.sequenceId;
      const lineage = deriveStudyLineage(command, options);

      if (disposed || activeSequenceId !== command.sequenceId) {
        send({
          protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId: command.sequenceId,
        });
        return;
      }

      send({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: command.sequenceId,
        lineage,
      });
    },

    dispose() {
      disposed = true;
      activeSequenceId = null;
    },
  };
}
