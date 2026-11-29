/**
 * PDF report of one randomization artifact (ticket #4011, RND-EXPOR-003).
 *
 * A4 portrait: a title, the use notice, study and provenance metadata,
 * the methodology and its limitations, then the allocation table, which
 * repeats its header on every page. Every page carries a footer with the
 * protocol, the page number and the start of the content digest. The
 * table's bottom margin leaves room for that footer, so rows never run
 * into it.
 *
 * Fonts: the report uses the PDF standard Helvetica font, which covers the
 * Windows-1252 character set. Any other character is written as "?", and
 * the report then says so and points to the CSV or workbook, which keep
 * the exact text. The PDF is not tagged for screen readers; the CSV,
 * workbook and on-screen table carry the same rows. jsPDF and
 * jspdf-autotable are imported on demand.
 */

import type { RandomizationArtifact } from "../../types";
import { decideRandomizationExport } from "../disclosure/policy";
import {
  buildScheduleTable,
  describeExportMetadata,
  randomizationExportFilename,
  type RandomizationExportInput,
} from "./export-data";
import type { PreparedRandomizationDocument } from "./xlsx";

const PAGE_MARGIN = 15;
const FOOTER_SPACE = 16;

// Windows-1252 characters above 0x7f that are not in Latin-1.
const CP1252_EXTRAS = new Set(Array.from("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"));

/**
 * Text the standard PDF font can draw: characters outside Windows-1252
 * become "?". Reports whether anything was replaced.
 */
export function toPdfText(value: string): {
  readonly text: string;
  readonly replaced: boolean;
} {
  let replaced = false;
  const text = Array.from(value.replace(/[\r\n\t]+/g, " "))
    .map((ch) => {
      const code = ch.codePointAt(0)!;
      if (
        (code >= 0x20 && code <= 0x7e) ||
        (code >= 0xa0 && code <= 0xff) ||
        CP1252_EXTRAS.has(ch)
      ) {
        return ch;
      }
      replaced = true;
      return "?";
    })
    .join("");
  return { text, replaced };
}

/** Footer text for one page. */
export function pdfFooterText(
  protocolId: string,
  page: number,
  pages: number,
  artifact: RandomizationArtifact
): string {
  const protocol =
    protocolId.trim() === "" ? "Protocol not stated" : protocolId;
  return `${protocol} | Page ${page} of ${pages} | SHA-256 ${artifact.digest.hex.slice(0, 16)}`;
}

/**
 * Builds the PDF report after checking it against the export gate. The
 * same artifact, study and gate give the same bytes: the document's
 * creation date is the artifact's generation time.
 */
export async function prepareRandomizationPdf(
  input: RandomizationExportInput
): Promise<PreparedRandomizationDocument> {
  const decision = decideRandomizationExport({ kind: "pdf", ...input.gate });
  if (!decision.allowed) {
    return { allowed: false, kind: "pdf", code: decision.code };
  }
  const { artifact, study } = input;
  const disclosure = decision.metadata;
  const [{ default: JsPdf }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  let replacedAny = false;
  const pdfText = (value: string | number | null): string => {
    if (value === null) return "";
    const { text, replaced } = toPdfText(String(value));
    replacedAny ||= replaced;
    return text;
  };

  const doc = new JsPdf({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.setCreationDate(new Date(artifact.provenance.generatedAtIso));
  doc.setFileId(artifact.digest.hex.slice(0, 32).toUpperCase());
  doc.setDocumentProperties({
    title: pdfText(`Randomization schedule: ${artifact.request.name}`),
    subject: "Synthetic randomization schedule",
    creator: "Clinical Study Studio",
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const textWidth = pageWidth - 2 * PAGE_MARGIN;
  const bottom = pageHeight - FOOTER_SPACE;
  let y = PAGE_MARGIN + 4;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottom) {
      doc.addPage();
      y = PAGE_MARGIN + 4;
    }
  };
  const heading = (text: string, size: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(pdfText(text), textWidth) as string[];
    const height = lines.length * size * 0.45;
    ensureSpace(height + 4);
    doc.text(lines, PAGE_MARGIN, y);
    y += height + 3;
  };
  const paragraph = (text: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    const lines = doc.splitTextToSize(pdfText(text), textWidth) as string[];
    for (const line of lines) {
      ensureSpace(4.5);
      doc.text(line, PAGE_MARGIN, y);
      y += 4.3;
    }
    y += 2;
  };
  const afterTable = () =>
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable
      .finalY;

  const metadata = describeExportMetadata(artifact, study, disclosure);
  heading("Randomization schedule", 16);
  paragraph(metadata.find((entry) => entry.section === "Use")?.value ?? "");

  heading("Study and provenance", 12);
  autoTable(doc, {
    startY: y,
    margin: { left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: FOOTER_SPACE },
    theme: "plain",
    styles: { fontSize: 8.5, cellPadding: 1.2, overflow: "linebreak" },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 52 } },
    body: metadata
      .filter(
        (entry) => entry.section === "Study" || entry.section === "Provenance"
      )
      .map((entry) => [pdfText(entry.key), pdfText(entry.value)]),
  });
  y = afterTable() + 6;

  heading("Methodology", 12);
  for (const entry of metadata.filter((e) => e.section === "Methodology")) {
    paragraph(entry.value);
  }
  heading("Limitations", 12);
  for (const entry of metadata.filter((e) => e.section === "Limitations")) {
    paragraph(entry.value);
  }

  const table = buildScheduleTable(artifact, disclosure);
  heading(`Allocations (${artifact.rows.length})`, 12);
  autoTable(doc, {
    startY: y,
    margin: { left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: FOOTER_SPACE },
    showHead: "everyPage",
    styles: { fontSize: 7.5, cellPadding: 1, overflow: "linebreak" },
    headStyles: { fillColor: [40, 44, 52], textColor: 255 },
    head: [table.header.map((cell) => pdfText(cell))],
    body:
      table.rows.length > 0
        ? table.rows.map((row) => row.map((cell) => pdfText(cell)))
        : [
            [
              {
                content: "No allocations were generated.",
                colSpan: table.header.length,
              },
            ],
          ],
  });
  y = afterTable() + 6;

  if (replacedAny) {
    paragraph(
      "Some characters can't be drawn in this PDF's font and are shown as ?. The CSV and workbook exports keep the exact text."
    );
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(
      pdfText(pdfFooterText(study.protocolId, page, pages, artifact)),
      PAGE_MARGIN,
      pageHeight - 8
    );
  }

  return {
    allowed: true,
    kind: "pdf",
    filename: randomizationExportFilename(artifact, "pdf", disclosure),
    mimeType: "application/pdf",
    content: new Uint8Array(doc.output("arraybuffer")),
    disclosure,
  };
}
