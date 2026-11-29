/**
 * Lazy entry point for the randomization workbook and PDF report (#4011).
 * The work area loads it with a dynamic `import()`, so JSZip and jsPDF stay
 * out of the Studio's first bundle and out of the worker; the package index
 * does not re-export it for the same reason.
 */
export {
  MAX_WORKBOOK_CELL_LENGTH,
  buildAuditRows,
  columnName,
  prepareRandomizationWorkbook,
} from "./internal/exports/xlsx";
export type { PreparedRandomizationDocument } from "./internal/exports/xlsx";
export {
  pdfFooterText,
  prepareRandomizationPdf,
  toPdfText,
} from "./internal/exports/pdf";
