import { standardCitation } from "@/lib/clinical-standards";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { CRFForm, StudyProtocol, CRFField, ExportPdfOptions } from "../types";
import { getStudyBranding } from "./branding-defaults";
import { consultationUrl, sdtmTargetFor } from "./export-annotations";
import {
  DEFAULT_DOCUMENT_SELECT_OPTIONS,
  prepareExportContext,
  type PreparedExportContext,
  resolveDocumentFieldOptions,
} from "./export-common";

/**
 * jspdf-autotable's plugin attaches `lastAutoTable` to the jsPDF instance at
 * runtime, but the library ships no type augmentation for it.
 */
interface JsPDFWithAutoTable extends jsPDF {
  lastAutoTable: { finalY: number };
}

/**
 * Converts Hex string to RGB tuple for jsPDF.
 */
function hexToRgb(
  hex?: string,
  fallback: [number, number, number] = [2, 132, 199]
): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.replace(/^#/, "");
  const normalized =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(normalized, 16);
  if (isNaN(num)) return fallback;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Formats response mock text for PDF table.
 */
function formatResponseMock(
  field: CRFField,
  context: PreparedExportContext
): string {
  const resolvedOptions = resolveDocumentFieldOptions(context, field);

  if (field.dataType === "radio" || field.dataType === "single_select") {
    const opts = resolvedOptions || DEFAULT_DOCUMENT_SELECT_OPTIONS;
    return opts.map((o) => `( ) ${o.label} [${o.code}]`).join("   ");
  }

  if (field.dataType === "multi_select" || field.dataType === "checkbox") {
    const opts = resolvedOptions;
    if (opts && opts.length > 0) {
      return opts.map((o) => `[ ] ${o.label} [${o.code}]`).join("   ");
    }
    return "[ ] Yes     [ ] No";
  }

  if (field.dataType === "calculated") {
    return `[Derived Formula: ${field.calculationFormula || "f(x)"}]`;
  }

  if (field.dataType === "precision_date") {
    const nullFlavorText = field.allowNullFlavor ? "  [ND] [NA] [UNK]" : "";
    return `[ YYYY - MM - DD ]${field.allowPartial ? " (Partial Allowed)" : ""}${nullFlavorText}`;
  }

  if (field.dataType === "repeating_table") {
    return "[Repeating Log Matrix - Multiple rows collected]";
  }

  return `_______________________ ${field.unit ? `(${field.unit})` : ""}`;
}

type RgbTuple = readonly [number, number, number];
type FontStyle = "normal" | "bold" | "italic";

interface DirectTableColumn {
  width: number;
  fontStyle?: FontStyle;
  textColor?: RgbTuple;
  fillColor?: RgbTuple;
}

interface DirectTableOptions {
  startY: number;
  margin: number;
  topY: number;
  bottomLimit: number;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  columns: readonly DirectTableColumn[];
  theme: "grid" | "striped";
  headerStyle: {
    fillColor: RgbTuple;
    textColor: RgbTuple;
    fontSize: number;
    lineColor?: RgbTuple;
    lineWidth?: number;
  };
  bodyStyle: {
    fontSize: number;
    cellPadding: number;
    textColor: RgbTuple;
    lineColor?: RgbTuple;
    lineWidth?: number;
    alternateRowFillColor?: RgbTuple;
  };
}

/**
 * Tracks active jsPDF graphics/text state within a page so operators are
 * emitted only when values actually change. Reset on every `doc.addPage()`.
 */
class PdfDrawState {
  private fontStyle: FontStyle | null = null;
  private fontSize: number | null = null;
  private textColor: RgbTuple | null = null;
  private fillColor: RgbTuple | null = null;
  private drawColor: RgbTuple | null = null;
  private lineWidth: number | null = null;

  constructor(private readonly doc: jsPDF) {}

  reset(): void {
    this.fontStyle = null;
    this.fontSize = null;
    this.textColor = null;
    this.fillColor = null;
    this.drawColor = null;
    this.lineWidth = null;
  }

  setFont(style: FontStyle, size: number): void {
    if (this.fontStyle !== style) {
      this.doc.setFont("helvetica", style);
      this.fontStyle = style;
    }
    if (this.fontSize !== size) {
      this.doc.setFontSize(size);
      this.fontSize = size;
    }
  }

  setTextColor(color: RgbTuple): void {
    const cur = this.textColor;
    if (
      cur === null ||
      cur[0] !== color[0] ||
      cur[1] !== color[1] ||
      cur[2] !== color[2]
    ) {
      this.doc.setTextColor(color[0], color[1], color[2]);
      this.textColor = color;
    }
  }

  setFillColor(color: RgbTuple): void {
    const cur = this.fillColor;
    if (
      cur === null ||
      cur[0] !== color[0] ||
      cur[1] !== color[1] ||
      cur[2] !== color[2]
    ) {
      this.doc.setFillColor(color[0], color[1], color[2]);
      this.fillColor = color;
    }
  }

  setStroke(color: RgbTuple, width: number): void {
    const cur = this.drawColor;
    if (
      cur === null ||
      cur[0] !== color[0] ||
      cur[1] !== color[1] ||
      cur[2] !== color[2]
    ) {
      this.doc.setDrawColor(color[0], color[1], color[2]);
      this.drawColor = color;
    }
    if (this.lineWidth !== width) {
      this.doc.setLineWidth(width);
      this.lineWidth = width;
    }
  }
}

const DEFAULT_LINE_HEIGHT_FACTOR = 1.15;
const TEXT_ASCENT_RATIO = 0.78;
/** Conservative upper bound for widest Helvetica WinAnsi glyph width / em. */
const MAX_GLYPH_WIDTH_RATIO = 1.05;

/**
 * Wraps cell text to fit within `maxWidth` (mm). Uses a fast path that avoids
 * `doc.splitTextToSize` whenever a line has no newline and fits on one line.
 * Caller must ensure the target font style and size are active on `doc`.
 */
function wrapCellText(
  doc: jsPDF,
  state: PdfDrawState,
  fontStyle: FontStyle,
  fontSize: number,
  text: string,
  maxWidth: number,
  fontSizeMm: number
): string | string[] {
  if (text.length === 0) return "";

  const fastCharLimit = maxWidth / (fontSizeMm * MAX_GLYPH_WIDTH_RATIO);

  if (!text.includes("\n")) {
    if (text.length <= fastCharLimit) {
      return text;
    }
    state.setFont(fontStyle, fontSize);
    if (doc.getTextWidth(text) <= maxWidth) {
      return text;
    }
    const wrapped = doc.splitTextToSize(text, maxWidth) as string[];
    return wrapped.length === 1 ? wrapped[0]! : wrapped;
  }

  const paragraphs = text.split("\n");
  const lines: string[] = [];
  let fontSynced = false;
  for (let i = 0; i < paragraphs.length; i++) {
    const para = paragraphs[i]!;
    if (para.length === 0 || para.length <= fastCharLimit) {
      lines.push(para);
    } else {
      if (!fontSynced) {
        state.setFont(fontStyle, fontSize);
        fontSynced = true;
      }
      if (doc.getTextWidth(para) <= maxWidth) {
        lines.push(para);
      } else {
        const wrapped = doc.splitTextToSize(para, maxWidth) as string[];
        for (let j = 0; j < wrapped.length; j++) {
          lines.push(wrapped[j]!);
        }
      }
    }
  }
  return lines.length === 1 ? lines[0]! : lines;
}

/**
 * Direct fixed-column jsPDF table renderer for high-volume CRF sections and
 * SDTM appendices. Emits minimal graphics-state operators and paginates with
 * repeating headers, including clean splitting of cells taller than one page.
 */
function renderDirectTable(doc: jsPDF, options: DirectTableOptions): number {
  const {
    margin,
    topY,
    bottomLimit,
    headers,
    rows,
    columns,
    theme,
    headerStyle,
    bodyStyle,
  } = options;

  const scaleFactor = doc.internal.scaleFactor;
  const pad = bodyStyle.cellPadding;
  const pad2 = pad * 2;
  const colCount = columns.length;

  const colXs = new Array<number>(colCount);
  const colTextWidths = new Array<number>(colCount);
  let totalWidth = 0;
  for (let c = 0; c < colCount; c++) {
    colXs[c] = margin + totalWidth;
    const width = columns[c]!.width;
    colTextWidths[c] = Math.max(1, width - pad2);
    totalWidth += width;
  }

  const headerFontSizeMm = headerStyle.fontSize / scaleFactor;
  const headerLineHeight = headerFontSizeMm * DEFAULT_LINE_HEIGHT_FACTOR;
  const headerAscent = headerFontSizeMm * TEXT_ASCENT_RATIO;

  const bodyFontSizeMm = bodyStyle.fontSize / scaleFactor;
  const bodyLineHeight = bodyFontSizeMm * DEFAULT_LINE_HEIGHT_FACTOR;
  const bodyAscent = bodyFontSizeMm * TEXT_ASCENT_RATIO;

  const state = new PdfDrawState(doc);

  // Pre-wrap header labels once for reuse across continuation pages.
  const wrappedHeaders = new Array<string | string[]>(colCount);
  let headerMaxLines = 1;
  for (let c = 0; c < colCount; c++) {
    const wrapped = wrapCellText(
      doc,
      state,
      "bold",
      headerStyle.fontSize,
      headers[c] ?? "",
      colTextWidths[c]!,
      headerFontSizeMm
    );
    wrappedHeaders[c] = wrapped;
    const lineCount = Array.isArray(wrapped) ? wrapped.length : 1;
    if (lineCount > headerMaxLines) {
      headerMaxLines = lineCount;
    }
  }
  const headerHeight = headerMaxLines * headerLineHeight + pad2;

  const drawHeader = (y: number): number => {
    state.setFillColor(headerStyle.fillColor);
    doc.rect(margin, y, totalWidth, headerHeight, "F");

    if (
      theme === "grid" &&
      headerStyle.lineColor &&
      headerStyle.lineWidth !== undefined
    ) {
      state.setStroke(headerStyle.lineColor, headerStyle.lineWidth);
      for (let c = 0; c < colCount; c++) {
        doc.rect(colXs[c]!, y, columns[c]!.width, headerHeight, "S");
      }
    }

    state.setFont("bold", headerStyle.fontSize);
    state.setTextColor(headerStyle.textColor);
    const baselineY = y + pad + headerAscent;
    for (let c = 0; c < colCount; c++) {
      const content = wrappedHeaders[c]!;
      if (content.length > 0) {
        doc.text(content, colXs[c]! + pad, baselineY);
      }
    }

    return y + headerHeight;
  };

  const startContinuationPage = (): number => {
    doc.addPage();
    state.reset();
    return drawHeader(topY);
  };

  const drawRowBox = (y: number, height: number, rowIndex: number): void => {
    if (theme === "striped") {
      if (bodyStyle.alternateRowFillColor && rowIndex % 2 === 0) {
        state.setFillColor(bodyStyle.alternateRowFillColor);
        doc.rect(margin, y, totalWidth, height, "F");
      }
      return;
    }

    const lineColor = bodyStyle.lineColor;
    const lineWidth = bodyStyle.lineWidth;
    if (lineColor && lineWidth !== undefined) {
      state.setStroke(lineColor, lineWidth);
    }

    for (let c = 0; c < colCount; c++) {
      const col = columns[c]!;
      const x = colXs[c]!;
      if (col.fillColor) {
        state.setFillColor(col.fillColor);
        doc.rect(x, y, col.width, height, lineColor ? "FD" : "F");
      } else if (lineColor) {
        doc.rect(x, y, col.width, height, "S");
      }
    }
  };

  let currentY = options.startY;
  if (currentY + headerHeight > bottomLimit) {
    currentY = startContinuationPage();
  } else {
    currentY = drawHeader(currentY);
  }

  if (rows.length === 0) {
    return currentY;
  }

  const maxBodyHeight = Math.max(
    bodyLineHeight + pad2,
    bottomLimit - (topY + headerHeight)
  );
  const cellWrapped = new Array<string | string[]>(colCount);

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    let maxLines = 1;

    for (let c = 0; c < colCount; c++) {
      const col = columns[c]!;
      const wrapped = wrapCellText(
        doc,
        state,
        col.fontStyle ?? "normal",
        bodyStyle.fontSize,
        row[c] ?? "",
        colTextWidths[c]!,
        bodyFontSizeMm
      );
      cellWrapped[c] = wrapped;
      const lineCount = Array.isArray(wrapped) ? wrapped.length : 1;
      if (lineCount > maxLines) {
        maxLines = lineCount;
      }
    }

    const rowHeight = maxLines * bodyLineHeight + pad2;

    // Fast path: row fits on a single page (either current or fresh continuation).
    if (rowHeight <= maxBodyHeight) {
      if (currentY + rowHeight > bottomLimit) {
        currentY = startContinuationPage();
      }

      drawRowBox(currentY, rowHeight, r);

      const baselineY = currentY + pad + bodyAscent;
      for (let c = 0; c < colCount; c++) {
        const content = cellWrapped[c]!;
        if (content.length === 0) continue;
        const col = columns[c]!;
        state.setFont(col.fontStyle ?? "normal", bodyStyle.fontSize);
        state.setTextColor(col.textColor ?? bodyStyle.textColor);
        doc.text(content, colXs[c]! + pad, baselineY);
      }

      currentY += rowHeight;
      continue;
    }

    // Oversized cell path: split wrapped lines across pages cleanly.
    const cellLineArrays = cellWrapped.map((entry) =>
      Array.isArray(entry) ? entry : entry.length > 0 ? [entry] : []
    );
    let lineOffset = 0;

    while (lineOffset < maxLines) {
      let availHeight = bottomLimit - currentY;
      let fitLines = Math.floor((availHeight - pad2) / bodyLineHeight);

      if (fitLines < 1) {
        if (currentY > topY + headerHeight + 0.01) {
          currentY = startContinuationPage();
          availHeight = bottomLimit - currentY;
          fitLines = Math.max(
            1,
            Math.floor((availHeight - pad2) / bodyLineHeight)
          );
        } else {
          // Guarantee forward progress even on degenerate page geometry.
          fitLines = 1;
        }
      }

      const chunkLines = Math.min(fitLines, maxLines - lineOffset);
      const chunkHeight = chunkLines * bodyLineHeight + pad2;

      drawRowBox(currentY, chunkHeight, r);

      const baselineY = currentY + pad + bodyAscent;
      for (let c = 0; c < colCount; c++) {
        const colLines = cellLineArrays[c]!;
        if (lineOffset >= colLines.length) continue;
        const end = Math.min(lineOffset + chunkLines, colLines.length);
        const col = columns[c]!;
        state.setFont(col.fontStyle ?? "normal", bodyStyle.fontSize);
        state.setTextColor(col.textColor ?? bodyStyle.textColor);
        if (end - lineOffset === 1) {
          const singleLine = colLines[lineOffset]!;
          if (singleLine.length > 0) {
            doc.text(singleLine, colXs[c]! + pad, baselineY);
          }
        } else {
          doc.text(colLines.slice(lineOffset, end), colXs[c]! + pad, baselineY);
        }
      }

      currentY += chunkHeight;
      lineOffset += chunkLines;

      if (lineOffset < maxLines) {
        currentY = startContinuationPage();
      }
    }
  }

  return currentY;
}

/**
 * Builds the compressed jsPDF document instance for a study or selected forms.
 */
function buildStudyPdfDocument(
  study: StudyProtocol,
  options: ExportPdfOptions
): jsPDF {
  const context = prepareExportContext(study, options);
  const formsToInclude = context.forms;

  const branding = options.branding || getStudyBranding(study);
  const isAnnotated = options.mode === "annotated";
  const primaryRgb = hexToRgb(branding.primaryColor, [2, 132, 199]);
  const accentRgb = hexToRgb(branding.accentColor, [14, 165, 233]);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const MIN_SECTION_CLEARANCE = 40;
  let currentY = 20;

  // 1. Cover Page
  // Brand Logo if provided
  if (branding.logoBase64) {
    try {
      doc.addImage(
        branding.logoBase64,
        "PNG",
        pageWidth / 2 - 25,
        currentY,
        50,
        15
      );
      currentY += 22;
    } catch {
      // If image format fails, continue gracefully
      currentY += 5;
    }
  }

  // Sponsor Organization Name
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text(branding.organizationName.toUpperCase(), pageWidth / 2, currentY, {
    align: "center",
  });
  currentY += 10;

  // Title
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  const titleText = isAnnotated
    ? "REGULATORY SUBMISSION aCRF BOOK"
    : "CLINICAL CASE REPORT FORM BOOK";
  doc.text(titleText, pageWidth / 2, currentY, { align: "center" });
  currentY += 8;

  // Study Name
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(51, 65, 85);
  const splitStudyName = doc.splitTextToSize(
    study.studyName,
    pageWidth - margin * 2 - 10
  );
  doc.text(splitStudyName, pageWidth / 2, currentY, { align: "center" });
  currentY += splitStudyName.length * 6 + 6;

  // Metadata Table
  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin },
    theme: "plain",
    styles: { fontSize: 9, cellPadding: 2, textColor: [30, 41, 59] },
    body: [
      [
        {
          content: `Protocol Number: ${study.protocolNumber}`,
          styles: { fontStyle: "bold" },
        },
        { content: `Sponsor: ${study.sponsor}`, styles: { fontStyle: "bold" } },
      ],
      [
        { content: `Study Phase: ${study.phase}` },
        { content: `Version: v${study.version}` },
      ],
      [
        { content: `Therapeutic Area: ${study.therapeuticArea}` },
        {
          content: `Date: ${study.lastModified || new Date().toISOString().slice(0, 10)}`,
        },
      ],
    ],
  });

  currentY = (doc as JsPDFWithAutoTable).lastAutoTable.finalY + 8;

  // Confidentiality Notice Box
  if (branding.confidentialityNotice) {
    autoTable(doc, {
      startY: currentY,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        fontSize: 8,
        cellPadding: 4,
        fillColor: [248, 250, 252],
        textColor: [71, 85, 105],
        fontStyle: "italic",
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      head: [
        [
          {
            content: "CONFIDENTIALITY NOTICE",
            styles: {
              fontStyle: "bold",
              textColor: [100, 116, 139],
              fillColor: [241, 245, 249],
            },
          },
        ],
      ],
      body: [[branding.confidentialityNotice]],
    });

    // Page Break after Cover
    doc.addPage();
  }

  // 2. Table of Contents (if multi-form and enabled)
  if (options.includeTableOfContents !== false && formsToInclude.length > 1) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text("Table of Contents & Domain Index", margin, 20);

    const tocRows = formsToInclude.map((f, idx) => [
      `${idx + 1}`,
      f.domain,
      f.name,
      `${f.sections.length}`,
      `${f.sections.flatMap((s) => s.fields).length}`,
    ]);

    autoTable(doc, {
      startY: 25,
      margin: { left: margin, right: margin },
      head: [["#", "Domain", "Form Name", "Sections", "Fields"]],
      body: tocRows,
      theme: "striped",
      headStyles: {
        fillColor: [primaryRgb[0], primaryRgb[1], primaryRgb[2]],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 9,
      },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      columnStyles: {
        0: { cellWidth: 10 },
        1: { cellWidth: 20, fontStyle: "bold" },
        2: { cellWidth: "auto" },
        3: { cellWidth: 20, halign: "center" },
        4: { cellWidth: 20, halign: "center" },
      },
    });

    doc.addPage();
  }

  // 3. Render Forms & Sections
  const usableWidth = pageWidth - margin * 2;
  const tableTopY = 16;
  const tableBottomLimit = pageHeight - 16;
  const sectionHeaders: readonly string[] = isAnnotated
    ? ["Question / Variable Prompt", "Clinical Value Blank", "SDTM / aCRF Tag"]
    : ["Question / Variable Prompt", "Clinical Value / Observations"];
  const sectionColumns: readonly DirectTableColumn[] = isAnnotated
    ? [
        { width: 60, fontStyle: "bold" },
        { width: usableWidth - 105, fontStyle: "normal" },
        {
          width: 45,
          fontStyle: "bold",
          textColor: accentRgb,
          fillColor: [248, 250, 252],
        },
      ]
    : [
        { width: 70, fontStyle: "bold" },
        { width: usableWidth - 70, fontStyle: "normal" },
      ];
  const sectionHeaderStyle = {
    fillColor: [241, 245, 249] as const,
    textColor: [15, 23, 42] as const,
    fontSize: 8,
    lineColor: [203, 213, 225] as const,
    lineWidth: 0.1,
  };
  const sectionBodyStyle = {
    fontSize: 8,
    cellPadding: 2.5,
    textColor: [30, 41, 59] as const,
    lineColor: [226, 232, 240] as const,
    lineWidth: 0.1,
  };

  formsToInclude.forEach((form, fIdx) => {
    if (fIdx > 0) {
      doc.addPage();
    }

    // Form Title
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text(`[${form.domain}] ${form.name}`, margin, 18);

    if (form.description) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(form.description, margin, 23);
    }

    let startY = form.description ? 28 : 24;

    form.sections.forEach((sec) => {
      if (startY > pageHeight - margin - MIN_SECTION_CLEARANCE) {
        doc.addPage();
        startY = 24;
      }

      // Section Header Banner
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(`Section: ${sec.title}`, margin, startY);
      startY += 3;

      const tableData = sec.fields.map((field) => {
        const reqStar = field.required ? " *" : "";
        const desc = field.description ? `\n${field.description}` : "";
        const promptCol = `${field.label}${reqStar}\n[${field.variableName} • ${field.dataType}]${desc}`;
        const valCol = formatResponseMock(field, context);

        if (isAnnotated) {
          const sdtmTarget = sdtmTargetFor(field, form.domain);
          const isDerived = field.dataType === "calculated";
          const core =
            field.cdashMetadata?.core || (field.required ? "HR" : "O");
          const annotCol = `${sdtmTarget}\n[${isDerived ? "Derived" : "CRF"}] [${core}]`;
          return [promptCol, valCol, annotCol];
        }

        return [promptCol, valCol];
      });

      const finalY = renderDirectTable(doc, {
        startY,
        margin,
        topY: tableTopY,
        bottomLimit: tableBottomLimit,
        headers: sectionHeaders,
        rows: tableData,
        columns: sectionColumns,
        theme: "grid",
        headerStyle: sectionHeaderStyle,
        bodyStyle: sectionBodyStyle,
      });

      startY = finalY + 8;
    });
  });

  // 4. SDTM Appendix (if enabled)
  if (options.includeSdtmAppendix) {
    doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text("Appendix: CDISC SDTM Mapping Specification", margin, 20);

    const sdtmRows: string[][] = [];
    formsToInclude.forEach((f) => {
      f.sections.forEach((sec) => {
        sec.fields.forEach((field) => {
          sdtmRows.push([
            f.domain,
            field.variableName,
            field.label,
            sdtmTargetFor(field, f.domain),
            field.dataType === "calculated" ? "Derived" : "CRF",
            field.cdashMetadata?.core || (field.required ? "HR" : "O"),
          ]);
        });
      });
    });

    const sdtmWidthScale = usableWidth / 182;
    const sdtmColumns: readonly DirectTableColumn[] = [
      { width: 16 * sdtmWidthScale },
      { width: 28 * sdtmWidthScale },
      { width: 56 * sdtmWidthScale },
      { width: 48 * sdtmWidthScale },
      { width: 18 * sdtmWidthScale },
      { width: 16 * sdtmWidthScale },
    ];

    renderDirectTable(doc, {
      startY: 25,
      margin,
      topY: tableTopY,
      bottomLimit: tableBottomLimit,
      headers: [
        "Domain",
        "Variable",
        "CDASH Label",
        "SDTM Target",
        "Origin",
        "Core",
      ],
      rows: sdtmRows,
      columns: sdtmColumns,
      theme: "striped",
      headerStyle: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontSize: 8,
      },
      bodyStyle: {
        fontSize: 7.5,
        cellPadding: 2,
        textColor: [30, 41, 59],
        alternateRowFillColor: [245, 245, 245],
      },
    });
  }

  // 5. Header and Footer stamping across all pages
  const totalPages = doc.getNumberOfPages();
  const headerLeft = `${branding.organizationName} • ${study.protocolNumber} (${study.phase})`;
  const headerRight = branding.headerText || "CONFIDENTIAL";
  const consultationSuffix =
    options.includeConsultationLink === false
      ? ""
      : ` • Schedule Consultation: ${consultationUrl()}`;
  const footerLeft = `${branding.footerText || "CRF Studio"} • CDISC ${standardCitation("CDASHIG")}${consultationSuffix}`;
  const showPageNumbers = branding.showPageNumbers !== false;

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);

    // Running Header
    doc.text(headerLeft, margin, 9);
    doc.text(headerRight, pageWidth - margin, 9, {
      align: "right",
    });
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.1);
    doc.line(margin, 11, pageWidth - margin, 11);

    // Running Footer
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.text(footerLeft, margin, pageHeight - 7);
    if (showPageNumbers) {
      doc.text(
        `Page ${i} of ${totalPages}`,
        pageWidth - margin,
        pageHeight - 7,
        {
          align: "right",
        }
      );
    }
  }

  return doc;
}

/**
 * Generates a high-fidelity compressed PDF document as an `ArrayBuffer` so
 * Web Workers can transfer the PDF bytes without intermediate `Blob` copies.
 */
export function generateStudyPdfArrayBuffer(
  study: StudyProtocol,
  options: ExportPdfOptions
): ArrayBuffer {
  return buildStudyPdfDocument(study, options).output("arraybuffer");
}

/**
 * Generates a high-fidelity PDF document representing a study or selected forms.
 *
 * @param study - StudyProtocol definition
 * @param options - Export options. `all` includes every form; `single` includes the form matching
 *   the first `selectedFormIds` entry; `selected` includes matching requested forms in study order.
 *   Those scopes throw a `RangeError` if `selectedFormIds` is missing or empty, if the first ID
 *   does not resolve for `single`, or if no IDs resolve for `selected`.
 * @returns Promise resolving to binary Blob
 */
export async function generateStudyPdf(
  study: StudyProtocol,
  options: ExportPdfOptions
): Promise<Blob> {
  return buildStudyPdfDocument(study, options).output("blob");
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
