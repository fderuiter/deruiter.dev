/**
 * Lazy entry point for the Word exporter. The studio loads it with a
 * dynamic `import()` so its document library stays out of the CRF route's
 * first bundle; it is not re-exported from the package index for the same
 * reason.
 *
 * In browser environments where Web Workers are available, DOCX generation is
 * offloaded to `internal/export-docx-worker.ts` using zero-copy ArrayBuffer
 * transfers, falling back seamlessly to in-process generation when Workers are
 * unavailable or fail.
 */

import { logger } from "@/lib/logger";
import {
  ANNOTATED_COL_WIDTH_1,
  ANNOTATED_COL_WIDTH_2,
  ANNOTATED_COL_WIDTH_3,
  SDTM_COL_WIDTH_1,
  SDTM_COL_WIDTH_2,
  SDTM_COL_WIDTH_3,
  SDTM_COL_WIDTH_4,
  SDTM_COL_WIDTH_5,
  SDTM_COL_WIDTH_6,
  STANDARD_COL_WIDTH_1,
  STANDARD_COL_WIDTH_2,
  TABLE_WIDTH_DXA,
  TOC_COL_WIDTH_1,
  TOC_COL_WIDTH_2,
  TOC_COL_WIDTH_3,
  TOC_COL_WIDTH_4,
  TOC_COL_WIDTH_5,
  generateStudyDocx as generateStudyDocxInProcess,
  generateStudyDocxArrayBuffer,
} from "./internal/export-docx";
import type {
  ExportDocxWorkerRequest,
  ExportDocxWorkerResponse,
} from "./internal/export-docx-worker";
import type { CRFForm, ExportDocxOptions, StudyProtocol } from "./types";

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export {
  ANNOTATED_COL_WIDTH_1,
  ANNOTATED_COL_WIDTH_2,
  ANNOTATED_COL_WIDTH_3,
  SDTM_COL_WIDTH_1,
  SDTM_COL_WIDTH_2,
  SDTM_COL_WIDTH_3,
  SDTM_COL_WIDTH_4,
  SDTM_COL_WIDTH_5,
  SDTM_COL_WIDTH_6,
  STANDARD_COL_WIDTH_1,
  STANDARD_COL_WIDTH_2,
  TABLE_WIDTH_DXA,
  TOC_COL_WIDTH_1,
  TOC_COL_WIDTH_2,
  TOC_COL_WIDTH_3,
  TOC_COL_WIDTH_4,
  TOC_COL_WIDTH_5,
  generateStudyDocxArrayBuffer,
};
export {
  handleExportDocxWorkerMessage,
  processExportDocxWorkerRequest,
  registerExportDocxWorker,
  type ExportDocxWorkerErrorResponse,
  type ExportDocxWorkerRequest,
  type ExportDocxWorkerResponse,
  type ExportDocxWorkerSuccessResponse,
  type ExportDocxWorkerTarget,
} from "./internal/export-docx-worker";

interface PendingDocxRequest {
  settle: (response: ExportDocxWorkerResponse | null) => void;
}

let workerInstance: Worker | null = null;
let requestCounter = 0;
const pendingRequests = new Map<string, PendingDocxRequest>();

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
function retireDocxExportWorker(failed: Worker): void {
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

function getDocxExportWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    return null;
  }

  if (!workerInstance) {
    try {
      const worker = new Worker(
        new URL("./internal/export-docx-worker.ts", import.meta.url)
      );
      worker.onmessage = (event: MessageEvent<ExportDocxWorkerResponse>) => {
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
        logger.warn("DOCX export Web Worker error:", err);
        retireDocxExportWorker(worker);
      };
      worker.onmessageerror = (err) => {
        logger.warn("DOCX export Web Worker messageerror:", err);
        retireDocxExportWorker(worker);
      };
      workerInstance = worker;
    } catch {
      workerInstance = null;
    }
  }

  return workerInstance;
}

/**
 * Generates a complete Microsoft Word (.docx) document representing a study or
 * selected forms. Offloads XML generation and ZIP packing to a Web Worker when
 * available in the browser, falling back to in-process generation in Node/SSR
 * or on worker failure.
 */
export async function generateStudyDocx(
  study: StudyProtocol,
  options: ExportDocxOptions
): Promise<Blob> {
  const worker = getDocxExportWorker();
  if (!worker) {
    return generateStudyDocxInProcess(study, options);
  }

  return new Promise<Blob>((resolve, reject) => {
    const requestId = `docx_req_${++requestCounter}`;
    let settled = false;

    const settle = (response: ExportDocxWorkerResponse | null) => {
      if (settled) return;
      settled = true;

      if (!response) {
        void generateStudyDocxInProcess(study, options).then(resolve, reject);
        return;
      }

      if ("errorMessage" in response) {
        reject(
          reconstructWorkerError(response.errorName, response.errorMessage)
        );
        return;
      }

      resolve(new Blob([response.buffer], { type: DOCX_MIME_TYPE }));
    };

    pendingRequests.set(requestId, { settle });

    const request: ExportDocxWorkerRequest = {
      id: requestId,
      study,
      options,
    };

    try {
      worker.postMessage(request);
    } catch (err) {
      logger.warn("DOCX export Web Worker postMessage failed:", err);
      retireDocxExportWorker(worker);
    }
  });
}

/**
 * Convenience helper to export a single form to docx.
 */
export async function generateFormDocx(
  form: CRFForm,
  study: StudyProtocol,
  options: Partial<ExportDocxOptions> = {}
): Promise<Blob> {
  return generateStudyDocx(study, {
    mode: options.mode || "blank",
    scope: "single",
    selectedFormIds: [form.id],
    includeTableOfContents: false,
    includeSdtmAppendix: options.includeSdtmAppendix || false,
    branding: options.branding,
  });
}
