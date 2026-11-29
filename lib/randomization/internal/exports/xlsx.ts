/**
 * Workbook export of one randomization artifact (ticket #4011,
 * RND-EXPOR-002). A small, bounded SpreadsheetML writer over JSZip, which
 * the host already ships, rather than a new spreadsheet dependency.
 *
 * The workbook has two sheets. "Schema" holds the allocation table with a
 * frozen, filterable header row. "Audit & Configuration" holds the study,
 * provenance, methodology, limitations and use notice, every arm, site
 * (with its recruitment weight), factor and level, and, in a full
 * disclosure, the complete request as canonical JSON split across cells.
 * Every text value is an inline string, so a cell can never be read as a
 * formula and IDs keep their leading zeros. JSZip is imported on demand.
 */

import { clamp } from "@/lib/utils";
import type { RandomizationArtifact } from "../../types";
import { canonicalizeAuditValue } from "../integrity/canonical-digest";
import {
  RANDOMIZATION_USE_POLICY_VERSION,
  decideRandomizationExport,
  sanitizeDisplayLabel,
} from "../disclosure/policy";
import {
  buildScheduleTable,
  describeExportMetadata,
  randomizationExportFilename,
  type RandomizationExportInput,
  type RandomizationExportRefusal,
} from "./export-data";
import type { RandomizationDisclosureMetadata } from "../disclosure/policy";

/** Longest text a workbook cell holds (the SpreadsheetML limit). */
export const MAX_WORKBOOK_CELL_LENGTH = 32_767;

/** Characters of canonical JSON per audit cell, under the cell limit. */
const JSON_CHUNK = 30_000;

/** A prepared binary export, or the reason it was refused. */
export type PreparedRandomizationDocument =
  | {
      readonly allowed: true;
      readonly kind: "xlsx" | "pdf";
      readonly filename: string;
      readonly mimeType: string;
      readonly content: Uint8Array<ArrayBuffer>;
      readonly disclosure: RandomizationDisclosureMetadata;
    }
  | {
      readonly allowed: false;
      readonly kind: "xlsx" | "pdf";
      readonly code: RandomizationExportRefusal;
    };

type Cell = string | number | null;

// Characters XML 1.0 does not allow, which a cell can't hold.
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;

function xmlText(value: string): string {
  return value
    .replace(XML_ILLEGAL, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Column letters for a zero-based index: 0 is A, 26 is AA. */
export function columnName(index: number): string {
  let name = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function cellXml(value: Cell, ref: string, style: number): string {
  const s = style > 0 ? ` s="${style}"` : "";
  if (value === null) return `<c r="${ref}"${s}/>`;
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${ref}"${s}><v>${value}</v></c>`;
  }
  const text = Array.from(String(value))
    .slice(0, MAX_WORKBOOK_CELL_LENGTH)
    .join("");
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`;
}

interface SheetSpec {
  readonly rows: readonly (readonly Cell[])[];
  readonly widths: readonly number[];
  /** Freeze and filter the first row. */
  readonly header: boolean;
}

function sheetXml(sheet: SheetSpec): string {
  const columns = Math.max(1, ...sheet.rows.map((row) => row.length));
  const last = `${columnName(columns - 1)}${Math.max(1, sheet.rows.length)}`;
  const view = sheet.header
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
  const cols = sheet.widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
    )
    .join("");
  const rows = sheet.rows
    .map((row, r) => {
      const style = sheet.header && r === 0 ? 1 : 2;
      const cells = row
        .map((value, c) => cellXml(value, `${columnName(c)}${r + 1}`, style))
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  const filter = sheet.header ? `<autoFilter ref="A1:${last}"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="A1:${last}"/>${view}<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${rows}</sheetData>${filter}</worksheet>`;
}

const SHEET_NAMES = ["Schema", "Audit & Configuration"] as const;

function workbookXml(): string {
  const sheets = SHEET_NAMES.map(
    (name, index) =>
      `<sheet name="${xmlText(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
  ).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

// Style 0 default, 1 bold header, 2 text cells that wrap at the top.
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function chunks(text: string, size: number): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size)
    parts.push(text.slice(i, i + size));
  return parts.length > 0 ? parts : [""];
}

/** The rows of the "Audit & Configuration" sheet. */
export function buildAuditRows(
  artifact: RandomizationArtifact,
  input: RandomizationExportInput,
  disclosure: RandomizationDisclosureMetadata
): readonly (readonly Cell[])[] {
  const request = artifact.request;
  const full = disclosure.disclosure === "full";
  const rows: Cell[][] = [["Section", "Item", "Value"]];
  for (const entry of describeExportMetadata(
    artifact,
    input.study,
    disclosure
  )) {
    rows.push([entry.section, entry.key, entry.value]);
  }
  rows.push(["Use", "Use policy version", RANDOMIZATION_USE_POLICY_VERSION]);
  request.arms.forEach((arm, index) => {
    rows.push([
      "Arms",
      `${sanitizeDisplayLabel(arm.code)} - ${sanitizeDisplayLabel(arm.label)}`,
      `id ${arm.id}, ratio ${arm.allocationRatio}, reduced ${artifact.reducedRatios[index]}`,
    ]);
  });
  for (const site of request.sites) {
    rows.push([
      "Sites",
      `${sanitizeDisplayLabel(site.code)} - ${sanitizeDisplayLabel(site.label)}`,
      `id ${site.id}, recruitment weight ${site.recruitmentWeight}`,
    ]);
  }
  for (const factor of request.factors) {
    rows.push([
      "Factors",
      sanitizeDisplayLabel(factor.label),
      factor.levels
        .map(
          (level) =>
            `${sanitizeDisplayLabel(level.label)} (${level.id}${level.expectedProportion !== undefined ? `, expected ${level.expectedProportion}` : ""})`
        )
        .join("; "),
    ]);
  }
  rows.push([
    "Caps",
    "Strategy and scope",
    `${request.caps.strategy}, ${request.caps.capScope}`,
  ]);
  if (full) {
    const parts = chunks(canonicalizeAuditValue(request), JSON_CHUNK);
    parts.forEach((part, index) => {
      rows.push([
        "Complete inputs",
        `Request as canonical JSON, part ${index + 1} of ${parts.length}`,
        part,
      ]);
    });
    rows.push([
      "Complete inputs",
      "Companion file",
      "The JSON interchange export carries the same request with the rows and digest, and can be verified.",
    ]);
  } else {
    rows.push([
      "Complete inputs",
      "Request",
      "Not included in a masked presentation: the full request and seed can rebuild every assignment.",
    ]);
  }
  return rows;
}

function widthsFor(rows: readonly (readonly Cell[])[], max: number): number[] {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  return Array.from({ length: columns }, (_, c) => {
    const longest = rows
      .slice(0, 200)
      .reduce(
        (widest, row) => Math.max(widest, String(row[c] ?? "").length),
        0
      );
    return clamp(longest + 2, 10, max);
  });
}

/**
 * Builds the workbook after checking it against the export gate. The same
 * artifact, study and gate give the same bytes: every ZIP entry carries the
 * artifact's generation time.
 */
export async function prepareRandomizationWorkbook(
  input: RandomizationExportInput
): Promise<PreparedRandomizationDocument> {
  const decision = decideRandomizationExport({ kind: "xlsx", ...input.gate });
  if (!decision.allowed) {
    return { allowed: false, kind: "xlsx", code: decision.code };
  }
  const { artifact } = input;
  const disclosure = decision.metadata;
  const table = buildScheduleTable(artifact, disclosure);
  const schema: SheetSpec = {
    rows: [table.header, ...table.rows],
    widths: widthsFor([table.header, ...table.rows], 40),
    header: true,
  };
  const auditRows = buildAuditRows(artifact, input, disclosure);
  const audit: SheetSpec = {
    rows: auditRows,
    widths: [18, 40, 100],
    header: true,
  };

  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const date = new Date(artifact.provenance.generatedAtIso);
  const options = { date, createFolders: false };
  zip.file("[Content_Types].xml", CONTENT_TYPES, options);
  zip.file("_rels/.rels", ROOT_RELS, options);
  zip.file("xl/workbook.xml", workbookXml(), options);
  zip.file("xl/_rels/workbook.xml.rels", WORKBOOK_RELS, options);
  zip.file("xl/styles.xml", STYLES, options);
  zip.file("xl/worksheets/sheet1.xml", sheetXml(schema), options);
  zip.file("xl/worksheets/sheet2.xml", sheetXml(audit), options);
  const generated = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const content = new Uint8Array(generated);
  return {
    allowed: true,
    kind: "xlsx",
    filename: randomizationExportFilename(artifact, "xlsx", disclosure),
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    content,
    disclosure,
  };
}
