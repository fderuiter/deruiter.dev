/**
 * Shared validation host for Clinical Study Studio (#3405). Runs USDM v4
 * schema validation (`validateUsdmV4Document`) and the ported CDISC CORE lens
 * rules (`runStudyLensRules`) behind a debounce timer, dropping stale runs by
 * `sequenceId`.
 *
 * Used directly by `validation.worker.ts` in the browser and callable directly
 * in worker-less environments (such as Vitest or restricted browser contexts)
 * so both paths share identical semantics.
 *
 * This module never imports any component, hook, or client that constructs
 * the worker (chunk cycle guard, AGENTS.md section 21, #853).
 */
import { validateUsdmV4Document } from "@/lib/clinical-standards";
import { runStudyLensRules } from "@/lib/study-workspace/lens";
import type { StudyLensFinding } from "@/lib/study-workspace/types";
import {
  STUDY_VALIDATION_PROTOCOL_VERSION,
  parseStudyValidationCommand,
  type StudyValidationResponse,
} from "./validation-protocol";

/** Default debounce delay (in milliseconds) before running validation. */
const DEFAULT_VALIDATION_DEBOUNCE_MS = 200;

/** Configuration options for {@link createStudyValidationHost}. */
interface StudyValidationHostOptions {
  /** Default debounce delay in milliseconds. Defaults to 200ms. */
  readonly debounceMs?: number;
  /** High-resolution clock for measuring elapsed validation time. */
  readonly now?: () => number;
  /** Optional schema validator override for deterministic testing. */
  readonly validateSchema?: (doc: unknown) => Promise<readonly string[]>;
  /** Optional lens runner override for deterministic testing. */
  readonly runLens?: (doc: unknown) => readonly StudyLensFinding[];
}

/** A host that receives validation commands and posts responses. */
interface StudyValidationHost {
  receive(data: unknown): void;
  /** Cancels any pending or active validation run and silences further output. */
  dispose(): void;
}

const defaultNow = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

/**
 * Creates a debounced USDM + CDISC CORE lens validation host. `post` delivers
 * each response: the worker passes `self.postMessage`, and a worker-less caller
 * passes its own receiver callback.
 */
export function createStudyValidationHost(
  post: (response: StudyValidationResponse) => void,
  options: StudyValidationHostOptions = {}
): StudyValidationHost {
  const defaultDebounceMs =
    options.debounceMs ?? DEFAULT_VALIDATION_DEBOUNCE_MS;
  const now = options.now ?? defaultNow;
  const validateSchema = options.validateSchema ?? validateUsdmV4Document;
  const runLens = options.runLens ?? runStudyLensRules;

  let activeSequenceId: number | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSequenceId: number | null = null;
  let disposed = false;

  const send = (response: StudyValidationResponse) => {
    if (!disposed) post(response);
  };

  const clearPendingTimer = (emitCanceled: boolean) => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (pendingSequenceId !== null) {
      const canceledId = pendingSequenceId;
      pendingSequenceId = null;
      if (emitCanceled) {
        send({
          protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId: canceledId,
        });
      }
    }
  };

  const execute = async (sequenceId: number, document: unknown) => {
    if (disposed || activeSequenceId !== sequenceId) {
      send({
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "canceled",
        sequenceId,
      });
      return;
    }

    const start = now();
    try {
      const schemaIssues = await validateSchema(document);
      if (disposed || activeSequenceId !== sequenceId) {
        send({
          protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId,
        });
        return;
      }

      const lensFindings = runLens(document);
      const elapsedMs = Math.max(0, now() - start);

      send({
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "result",
        sequenceId,
        schemaIssues,
        lensFindings,
        elapsedMs,
      });
    } catch (error) {
      if (disposed || activeSequenceId !== sequenceId) {
        send({
          protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId,
        });
        return;
      }
      const message =
        error instanceof Error ? error.message : "Validation failed.";
      send({
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "error",
        sequenceId,
        message,
      });
    }
  };

  return {
    receive(data) {
      if (disposed) return;

      const command = parseStudyValidationCommand(data);
      if (!command) {
        const rawSequence =
          typeof data === "object" &&
          data !== null &&
          Number.isSafeInteger((data as { sequenceId?: unknown }).sequenceId) &&
          (data as { sequenceId: number }).sequenceId >= 0
            ? (data as { sequenceId: number }).sequenceId
            : 0;
        send({
          protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
          kind: "error",
          sequenceId: rawSequence,
          message: "Invalid validation command.",
        });
        return;
      }

      if (command.kind === "cancel") {
        if (
          command.sequenceId === undefined ||
          command.sequenceId === activeSequenceId ||
          command.sequenceId === pendingSequenceId
        ) {
          clearPendingTimer(true);
          if (
            command.sequenceId === undefined ||
            command.sequenceId === activeSequenceId
          ) {
            activeSequenceId = null;
          }
        }
        return;
      }

      // Drop out-of-order validate commands older than an already accepted sequence.
      if (activeSequenceId !== null && command.sequenceId < activeSequenceId) {
        send({
          protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId: command.sequenceId,
        });
        return;
      }

      clearPendingTimer(true);
      activeSequenceId = command.sequenceId;

      const delayMs = command.debounceMs ?? defaultDebounceMs;
      if (delayMs <= 0) {
        void execute(command.sequenceId, command.document);
        return;
      }

      pendingSequenceId = command.sequenceId;
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        pendingSequenceId = null;
        void execute(command.sequenceId, command.document);
      }, delayMs);
    },

    dispose() {
      disposed = true;
      activeSequenceId = null;
      clearPendingTimer(false);
    },
  };
}
