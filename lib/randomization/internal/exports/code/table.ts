/**
 * The static allocation table every generated script carries (ticket #4012,
 * RND-CODE-002, RND-CODE-012). It is read from the immutable
 * artifact as reviewed: nothing is regenerated, padded or cut.
 *
 * Columns: SubjectID, Site (site code), Treatment (arm code), BlockNumber,
 * BlockSize, StratumCode, then one FactorN column per stratification
 * factor in plan order, holding the level ID. Factor columns get positional
 * names, so two factors whose labels clean to the same name can't collide;
 * the mapping back to factor IDs, codes and labels travels with the table.
 * Text is kept exactly, with no trimming, label cleaning or truncation.
 */

import type { RandomizationArtifact } from "../../../types";

/** A table column and what it holds. */
export interface CodeTableColumn {
  readonly name: string;
  readonly type: "string" | "integer";
  readonly description: string;
  /** Set on FactorN columns. */
  readonly factorId?: string;
}

/** How one FactorN column maps back to the plan. */
export interface CodeFactorMapping {
  readonly column: string;
  readonly factorId: string;
  readonly code: string;
  readonly label: string;
  readonly levels: readonly {
    readonly id: string;
    readonly code: string;
    readonly label: string;
  }[];
}

/** One value of the table: text, an integer, or an empty block field. */
export type CodeTableValue = string | number | null;

/** The table and the code lists a script carries beside it. */
export interface CodeTable {
  readonly columns: readonly CodeTableColumn[];
  readonly rows: readonly (readonly CodeTableValue[])[];
  readonly factors: readonly CodeFactorMapping[];
  readonly arms: readonly { readonly code: string; readonly label: string }[];
  readonly sites: readonly { readonly code: string; readonly label: string }[];
}

/** Columns every table starts with, before the factor columns. */
export const CODE_TABLE_BASE_COLUMNS: readonly CodeTableColumn[] = [
  { name: "SubjectID", type: "string", description: "Subject ID" },
  { name: "Site", type: "string", description: "Site code" },
  { name: "Treatment", type: "string", description: "Treatment arm code" },
  {
    name: "BlockNumber",
    type: "integer",
    description: "Block number, empty for minimization",
  },
  {
    name: "BlockSize",
    type: "integer",
    description: "Block size, empty for minimization",
  },
  {
    name: "StratumCode",
    type: "string",
    description: "Stratum key the engine tracked the row under",
  },
];

/** The table for an artifact, in generated order. */
export function buildCodeTable(artifact: RandomizationArtifact): CodeTable {
  const request = artifact.request;
  const sites = new Map(request.sites.map((site) => [site.id, site]));
  const factors: CodeFactorMapping[] = request.factors.map((factor, index) => ({
    column: `Factor${index + 1}`,
    factorId: factor.id,
    code: factor.code,
    label: factor.label,
    levels: factor.levels.map((level) => ({
      id: level.id,
      code: level.code,
      label: level.label,
    })),
  }));
  const columns: CodeTableColumn[] = [
    ...CODE_TABLE_BASE_COLUMNS,
    ...factors.map((factor): CodeTableColumn => ({
      name: factor.column,
      type: "string",
      description: "Level ID of the mapped stratification factor",
      factorId: factor.factorId,
    })),
  ];
  const rows = artifact.rows.map((row) => [
    row.subjectId,
    sites.get(row.siteId)?.code ?? row.siteId,
    row.armCode,
    row.blockIndex,
    row.blockSize,
    row.stratumKey,
    ...request.factors.map((factor) => row.stratumLevels[factor.id] ?? ""),
  ]);
  return {
    columns,
    rows,
    factors,
    arms: request.arms.map((arm) => ({ code: arm.code, label: arm.label })),
    sites: request.sites.map((site) => ({
      code: site.code,
      label: site.label,
    })),
  };
}

// A NUL, or a UTF-16 surrogate without its pair.
const UNREPRESENTABLE =
  /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Whether one value has an exact UTF-8 form that every language can hold. */
export function isRepresentableCodeText(value: string): boolean {
  return !UNREPRESENTABLE.test(value);
}

/** Every text value of the table and its code lists. */
function allText(table: CodeTable): string[] {
  const text: string[] = [];
  for (const row of table.rows) {
    for (const value of row) if (typeof value === "string") text.push(value);
  }
  for (const factor of table.factors) {
    text.push(factor.factorId, factor.code, factor.label);
    for (const level of factor.levels) {
      text.push(level.id, level.code, level.label);
    }
  }
  for (const entry of [...table.arms, ...table.sites]) {
    text.push(entry.code, entry.label);
  }
  return text;
}

/**
 * Whether every value can be written exactly in all four languages: no
 * NUL, which R and SAS strings can't hold, and no unpaired surrogate, which
 * has no UTF-8 form. Also returns the longest value in UTF-8 bytes.
 */
export function checkCodeTableText(table: CodeTable): {
  readonly representable: boolean;
  readonly longestUtf8Bytes: number;
} {
  const encoder = new TextEncoder();
  let longest = 0;
  for (const value of allText(table)) {
    if (UNREPRESENTABLE.test(value)) {
      return { representable: false, longestUtf8Bytes: longest };
    }
    longest = Math.max(longest, encoder.encode(value).length);
  }
  return { representable: true, longestUtf8Bytes: longest };
}

/** One RFC 4180 field: quoted when it holds a comma, quote or line break. */
function csvField(value: CodeTableValue): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The exact companion fixture: a header row, then every row of the
 * artifact in generated order, UTF-8 with no byte order mark and CRLF line
 * endings. An empty block field is an empty cell.
 */
export function buildTestDataCsv(table: CodeTable): string {
  const lines = [
    table.columns.map((column) => csvField(column.name)).join(","),
    ...table.rows.map((row) => row.map(csvField).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
