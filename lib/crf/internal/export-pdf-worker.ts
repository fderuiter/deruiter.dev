/**
 * Web Worker for Offloading Compressed CRF PDF Generation.
 * Renders the study PDF via jsPDF + jspdf-autotable into a compressed
 * ArrayBuffer and transfers it back to the main thread with zero copy.
 */

// Import the internal PDF builder directly, never "../export-pdf": that module
// constructs this worker, so reaching it from here would make the worker's
// chunk start itself, a cycle between webpack runtime chunks (#853).
import { generateStudyPdfArrayBuffer } from "./export-pdf";
import type { ExportPdfOptions, StudyProtocol } from "../types";

/** Request payload dispatched to the PDF export Web Worker. */
export interface ExportPdfWorkerRequest {
  id: string;
  study: StudyProtocol;
  options: ExportPdfOptions;
}

/** Success response carrying the rendered PDF bytes as a transferable ArrayBuffer. */
export interface ExportPdfWorkerSuccessResponse {
  id: string;
  buffer: ArrayBuffer;
}

/** Error response carrying structured error details for main-thread reconstruction. */
export interface ExportPdfWorkerErrorResponse {
  id: string;
  errorName: string;
  errorMessage: string;
}

/** Union of responses posted by the PDF export Web Worker. */
export type ExportPdfWorkerResponse =
  ExportPdfWorkerSuccessResponse | ExportPdfWorkerErrorResponse;

/** Message target used to receive rendered PDF buffers and transferables. */
export interface ExportPdfWorkerTarget extends EventTarget {
  postMessage(
    message: ExportPdfWorkerResponse,
    transfer?: Transferable[]
  ): void;
}

function getDefaultPdfWorkerTarget(): ExportPdfWorkerTarget {
  const target = typeof self !== "undefined" ? self : globalThis;
  return target as unknown as ExportPdfWorkerTarget;
}

/**
 * Core handler processing a single ExportPdfWorkerRequest and producing either
 * a transferable PDF ArrayBuffer or a structured error response.
 */
export function processExportPdfWorkerRequest(req: ExportPdfWorkerRequest): {
  response: ExportPdfWorkerResponse;
  transferables: Transferable[];
} {
  try {
    const buffer = generateStudyPdfArrayBuffer(req.study, req.options);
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
export function handleExportPdfWorkerMessage(
  event: MessageEvent<ExportPdfWorkerRequest>,
  target: ExportPdfWorkerTarget = getDefaultPdfWorkerTarget()
): void {
  if (!event.data || typeof event.data !== "object") return;
  const { response, transferables } = processExportPdfWorkerRequest(event.data);
  target.postMessage(response, transferables);
}

/**
 * Registers the PDF export worker message listener on a target event scope
 * (defaulting to self/globalThis).
 */
export function registerExportPdfWorker(
  target: ExportPdfWorkerTarget = getDefaultPdfWorkerTarget()
): () => void {
  const listener = (event: Event) => {
    handleExportPdfWorkerMessage(
      event as MessageEvent<ExportPdfWorkerRequest>,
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
  registerExportPdfWorker(getDefaultPdfWorkerTarget());
}
