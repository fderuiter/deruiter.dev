/**
 * Web Worker for Offloading CRF DOCX Generation.
 * Builds the study Word (.docx) document via `docx` into an ArrayBuffer and
 * transfers it back to the main thread with zero copy.
 */

// Import the internal DOCX builder directly, never "../export-docx": that module
// constructs this worker, so reaching it from here would make the worker's
// chunk start itself, a cycle between webpack runtime chunks (#853).
import { generateStudyDocxArrayBuffer } from "./export-docx";
import type { ExportDocxOptions, StudyProtocol } from "../types";

/** Request payload dispatched to the DOCX export Web Worker. */
export interface ExportDocxWorkerRequest {
  id: string;
  study: StudyProtocol;
  options: ExportDocxOptions;
}

/** Success response carrying the rendered DOCX bytes as a transferable ArrayBuffer. */
export interface ExportDocxWorkerSuccessResponse {
  id: string;
  buffer: ArrayBuffer;
}

/** Error response carrying structured error details for main-thread reconstruction. */
export interface ExportDocxWorkerErrorResponse {
  id: string;
  errorName: string;
  errorMessage: string;
}

/** Union of responses posted by the DOCX export Web Worker. */
export type ExportDocxWorkerResponse =
  ExportDocxWorkerSuccessResponse | ExportDocxWorkerErrorResponse;

/** Message target used to receive rendered DOCX buffers and transferables. */
export interface ExportDocxWorkerTarget extends EventTarget {
  postMessage(
    message: ExportDocxWorkerResponse,
    transfer?: Transferable[]
  ): void;
}

function getDefaultDocxWorkerTarget(): ExportDocxWorkerTarget {
  const target = typeof self !== "undefined" ? self : globalThis;
  return target as unknown as ExportDocxWorkerTarget;
}

/**
 * Core handler processing a single ExportDocxWorkerRequest and producing either
 * a transferable DOCX ArrayBuffer or a structured error response.
 */
export async function processExportDocxWorkerRequest(
  req: ExportDocxWorkerRequest
): Promise<{
  response: ExportDocxWorkerResponse;
  transferables: Transferable[];
}> {
  try {
    const buffer = await generateStudyDocxArrayBuffer(req.study, req.options);
    return {
      response: {
        id: req.id,
        buffer,
      },
      transferables: [buffer],
    };
  } catch (err) {
    const errorName = err instanceof Error ? err.name : "Error";
    const errorMessage = err instanceof Error ? err.message : String(err);
    return {
      response: {
        id: req.id,
        errorName,
        errorMessage,
      },
      transferables: [],
    };
  }
}

/**
 * Event listener callback that handles incoming MessageEvent requests and posts
 * worker responses with zero-copy ArrayBuffer transfers.
 */
export async function handleExportDocxWorkerMessage(
  event: MessageEvent<ExportDocxWorkerRequest>,
  target: ExportDocxWorkerTarget = getDefaultDocxWorkerTarget()
): Promise<void> {
  if (!event.data || typeof event.data !== "object") return;
  const { response, transferables } = await processExportDocxWorkerRequest(
    event.data
  );
  target.postMessage(response, transferables);
}

/**
 * Registers the DOCX export worker message listener on a target event scope
 * (defaulting to self/globalThis).
 */
export function registerExportDocxWorker(
  target: ExportDocxWorkerTarget = getDefaultDocxWorkerTarget()
): () => void {
  const listener = (event: Event) => {
    void handleExportDocxWorkerMessage(
      event as MessageEvent<ExportDocxWorkerRequest>,
      target
    );
  };
  target.addEventListener("message", listener);
  return () => {
    target.removeEventListener("message", listener);
  };
}

if (
  typeof self !== "undefined" &&
  typeof (self as unknown as { importScripts?: unknown }).importScripts ===
    "function"
) {
  registerExportDocxWorker(getDefaultDocxWorkerTarget());
}
