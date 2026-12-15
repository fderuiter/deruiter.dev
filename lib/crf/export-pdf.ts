/**
 * Lazy entry point for the PDF exporter. The studio loads it with a
 * dynamic `import()` so its document library stays out of the CRF route's
 * first bundle; it is not re-exported from the package index for the same
 * reason.
 *
 * In browser environments where Web Workers are available, PDF generation is
 * offloaded to `internal/export-pdf-worker.ts` using zero-copy ArrayBuffer
 * transfers, falling back seamlessly to in-process generation when Workers are
 * unavailable or fail.
 */

import { logger } from "@/lib/logger";
import { createTrustedWorker } from "@/lib/trusted-types";
import {
  generateStudyPdf as generateStudyPdfInProcess,
  generateStudyPdfArrayBuffer,
} from "./internal/export-pdf";
import type {
  ExportPdfWorkerRequest,
  ExportPdfWorkerResponse,
} from "./internal/export-pdf-worker";
import type { CRFForm, ExportPdfOptions, StudyProtocol } from "./types";

export { generateStudyPdfArrayBuffer };
export {
  handleExportPdfWorkerMessage,
  processExportPdfWorkerRequest,
  registerExportPdfWorker,
  type ExportPdfWorkerErrorResponse,
  type ExportPdfWorkerRequest,
  type ExportPdfWorkerResponse,
  type ExportPdfWorkerSuccessResponse,
  type ExportPdfWorkerTarget,
} from "./internal/export-pdf-worker";

interface PendingPdfRequest {
  settle: (response: ExportPdfWorkerResponse | null) => void;
}

let workerInstance: Worker | null = null;
let requestCounter = 0;
const pendingRequests = new Map<string, PendingPdfRequest>();

function reconstructWorkerError(
  errorName: string,
  errorMessage: string
): Error {
  if (errorName === "RangeError") {
    return new RangeError(errorMessage);
  }
  if (errorName === "TypeError") {
    return new TypeError(errorMessage);
  }
  const error = new Error(errorMessage);
  error.name = errorName || "Error";
  return error;
}

/**
 * Settles every in-flight request with the in-process fallback and retires
 * `failed`, if it is still the installed worker, so the next request starts a
 * fresh one.
 */
function retirePdfExportWorker(failed: Worker): void {
  const waiting = [...pendingRequests.values()];
  pendingRequests.clear();
  if (workerInstance === failed) {
    workerInstance = null;
    failed.terminate?.();
  }
  for (const request of waiting) {
    request.settle(null);
  }
}

function getPdfExportWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    return null;
  }

  if (!workerInstance) {
    try {
      const worker = createTrustedWorker(
        new URL("./internal/export-pdf-worker.ts", import.meta.url)
      );
      worker.onmessage = (event: MessageEvent<ExportPdfWorkerResponse>) => {
        if (workerInstance !== worker) return;
        const data = event.data;
        if (!data || typeof data !== "object" || !data.id) return;
        const request = pendingRequests.get(data.id);
        if (request) {
          pendingRequests.delete(data.id);
          request.settle(data);
        }
      };
      worker.onerror = (err) => {
        logger.warn("PDF export Web Worker error:", err);
        retirePdfExportWorker(worker);
      };
      worker.onmessageerror = (err) => {
        logger.warn("PDF export Web Worker messageerror:", err);
        retirePdfExportWorker(worker);
      };
      workerInstance = worker;
    } catch {
      workerInstance = null;
    }
  }

  return workerInstance;
}

/**
 * Generates a high-fidelity compressed PDF document representing a study or
 * selected forms. Offloads rendering to a Web Worker when available in the
 * browser, falling back to in-process generation in Node/SSR or on worker
 * failure.
 */
export async function generateStudyPdf(
  study: StudyProtocol,
  options: ExportPdfOptions
): Promise<Blob> {
  const worker = getPdfExportWorker();
  if (!worker) {
    return generateStudyPdfInProcess(study, options);
  }

  return new Promise<Blob>((resolve, reject) => {
    const requestId = `pdf_req_${++requestCounter}`;
    let settled = false;

    const settle = (response: ExportPdfWorkerResponse | null) => {
      if (settled) return;
      settled = true;

      if (!response) {
        void generateStudyPdfInProcess(study, options).then(resolve, reject);
        return;
      }

      if ("errorMessage" in response) {
        reject(
          reconstructWorkerError(response.errorName, response.errorMessage)
        );
        return;
      }

      resolve(new Blob([response.buffer], { type: "application/pdf" }));
    };

    pendingRequests.set(requestId, { settle });

    const request: ExportPdfWorkerRequest = {
      id: requestId,
      study,
      options,
    };

    try {
      worker.postMessage(request);
    } catch (err) {
      logger.warn("PDF export Web Worker postMessage failed:", err);
      retirePdfExportWorker(worker);
    }
  });
}

/**
 * Convenience helper to export a single form to PDF.
 */
export async function generateFormPdf(
  form: CRFForm,
  study: StudyProtocol,
  options: Partial<ExportPdfOptions> = {}
): Promise<Blob> {
  return generateStudyPdf(study, {
    mode: options.mode || "blank",
    scope: "single",
    selectedFormIds: [form.id],
    includeTableOfContents: false,
    includeSdtmAppendix: options.includeSdtmAppendix || false,
    branding: options.branding,
  });
}
