/**
 * Messages between Clinical Study Studio and its validation worker or
 * direct main-thread host (#3405). Every request carries a monotonically
 * increasing `sequenceId` so stale runs are canceled and dropped.
 */
import type { StudyLensFinding } from "@/lib/study-workspace";

/** Version of this message protocol. A mismatch is rejected by the host. */
export const STUDY_VALIDATION_PROTOCOL_VERSION = 1 as const;

/** Commands sent from the studio client to the validation host or worker. */
export type StudyValidationCommand =
  | {
      readonly protocolVersion: typeof STUDY_VALIDATION_PROTOCOL_VERSION;
      readonly kind: "validate";
      readonly sequenceId: number;
      readonly document: unknown;
      /** Optional debounce override in milliseconds (0 runs immediately). */
      readonly debounceMs?: number;
    }
  | {
      readonly protocolVersion: typeof STUDY_VALIDATION_PROTOCOL_VERSION;
      readonly kind: "cancel";
      readonly sequenceId?: number;
    };

/** Responses posted from the validation host or worker back to the client. */
export type StudyValidationResponse =
  | {
      readonly protocolVersion: typeof STUDY_VALIDATION_PROTOCOL_VERSION;
      readonly kind: "result";
      readonly sequenceId: number;
      readonly schemaIssues: readonly string[];
      readonly lensFindings: readonly StudyLensFinding[];
      readonly elapsedMs: number;
    }
  | {
      readonly protocolVersion: typeof STUDY_VALIDATION_PROTOCOL_VERSION;
      readonly kind: "canceled";
      readonly sequenceId: number;
    }
  | {
      readonly protocolVersion: typeof STUDY_VALIDATION_PROTOCOL_VERSION;
      readonly kind: "error";
      readonly sequenceId: number;
      readonly message: string;
    };

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validates an untrusted message payload arriving at the validation host.
 * Returns `null` when the payload does not conform to the protocol.
 */
export function parseStudyValidationCommand(
  data: unknown
): StudyValidationCommand | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (record.protocolVersion !== STUDY_VALIDATION_PROTOCOL_VERSION) {
    return null;
  }

  if (record.kind === "validate") {
    if (!isNonNegativeSafeInteger(record.sequenceId)) return null;
    if (
      record.debounceMs !== undefined &&
      (typeof record.debounceMs !== "number" ||
        !Number.isFinite(record.debounceMs) ||
        record.debounceMs < 0)
    ) {
      return null;
    }
    return {
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: record.sequenceId,
      document: record.document,
      ...(record.debounceMs !== undefined
        ? { debounceMs: record.debounceMs }
        : {}),
    };
  }

  if (record.kind === "cancel") {
    if (
      record.sequenceId !== undefined &&
      !isNonNegativeSafeInteger(record.sequenceId)
    ) {
      return null;
    }
    return {
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "cancel",
      ...(record.sequenceId !== undefined
        ? { sequenceId: record.sequenceId }
        : {}),
    };
  }

  return null;
}
