/**
 * Static R, Python, SAS and Stata renderers and their companion tests
 * (ticket #4012, RND-CODE-001, RND-CODE-002, RND-CODE-010).
 *
 * Injection safety: plan text never reaches a comment, an identifier or an
 * unescaped literal. Comments hold only fixed wording, hex digests,
 * integers and tokens checked against a narrow pattern. Every text value is
 * written as a string literal in which only letters, digits, space, dot,
 * dash and underscore appear as themselves; anything else is an escape:
 * Unicode escapes in Python, R and Stata, and a hex literal of the UTF-8
 * bytes in SAS. A quote, backslash, line break, dollar sign or backtick in
 * a label therefore can't end a string or start a macro.
 */

import type { RandomizationArtifact } from "../../../types";
import { RANDOMIZATION_EXPORT_USE_STATEMENT } from "../export-data";
import type { CodeTable, CodeTableValue } from "./table";

/** Version of the script layouts this module writes. */
export const RANDOMIZATION_CODE_GENERATOR_VERSION = 1 as const;

const SAFE_CHARACTER = /^[A-Za-z0-9 ._-]$/;
const SAFE_TOKEN = /^[A-Za-z0-9._:+-]{1,128}$/;

function hex(code: number, width: number): string {
  return code.toString(16).toUpperCase().padStart(width, "0");
}

/** A Python string literal with every unsafe character escaped. */
export function pythonString(value: string): string {
  let body = "";
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    body += SAFE_CHARACTER.test(ch)
      ? ch
      : code <= 0xffff
        ? `\\u${hex(code, 4)}`
        : `\\U${hex(code, 8)}`;
  }
  return `"${body}"`;
}

/** An R string literal; braces keep a following hex digit out of the escape. */
export function rString(value: string): string {
  let body = "";
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    body += SAFE_CHARACTER.test(ch)
      ? ch
      : code <= 0xffff
        ? `\\u{${hex(code, 4)}}`
        : `\\U{${hex(code, 8)}}`;
  }
  return `"${body}"`;
}

/** A SAS hex literal of the value's UTF-8 bytes, or a blank for "". */
export function sasString(value: string): string {
  if (value === "") return '" "';
  const bytes = new TextEncoder().encode(value);
  return `"${Array.from(bytes, (byte) => hex(byte, 2)).join("")}"x`;
}

/**
 * A Stata string expression. Safe text is a plain literal; anything else
 * goes through `ustrunescape`, so no `$`, backtick or quote is ever read.
 */
export function stataString(value: string): string {
  let body = "";
  let escaped = false;
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (SAFE_CHARACTER.test(ch)) {
      body += ch;
    } else {
      escaped = true;
      body += code <= 0xffff ? `\\u${hex(code, 4)}` : `\\U${hex(code, 8)}`;
    }
  }
  return escaped ? `ustrunescape("${body}")` : `"${body}"`;
}

/** A value safe to print in a comment, or a pointer to the manifest. */
export function token(value: string): string {
  return SAFE_TOKEN.test(value) ? value : "see manifest.json";
}

/** Fixed header lines, with no plan text in them. */
function headerLines(
  artifact: RandomizationArtifact,
  planDigest: string,
  language: string
): string[] {
  return [
    `Randomization schedule, static ${language} script.`,
    "This script carries the reviewed allocation rows as literal data.",
    "It does not re-implement the randomization engine and makes no claim",
    "of reproducing it independently. manifest.json holds the full identity.",
    `Content SHA-256: ${artifact.digest.hex}`,
    `Plan SHA-256: ${planDigest}`,
    `Algorithm: ${token(artifact.provenance.algorithmId)}`,
    `Rows: ${artifact.rows.length}`,
    `Generated: ${token(artifact.provenance.generatedAtIso)}`,
    `Generator version: ${RANDOMIZATION_CODE_GENERATOR_VERSION}`,
    RANDOMIZATION_EXPORT_USE_STATEMENT,
  ];
}

function wrap(text: string, width = 74): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Wrapped comment lines with a fixed prefix. */
export function commentBlock(lines: readonly string[], prefix: string): string {
  return lines
    .flatMap((line) => wrap(line))
    .map((line) => `${prefix}${line}`)
    .join("\n");
}

/** Everything a renderer needs. */
export interface CodeRenderInput {
  readonly artifact: RandomizationArtifact;
  readonly table: CodeTable;
  readonly planDigest: string;
  /** Longest text value in UTF-8 bytes, for SAS and Stata widths. */
  readonly longestUtf8Bytes: number;
}

/** The primary script and its companion test for one language. */
export interface RenderedCode {
  readonly script: string;
  readonly companion: string;
}

function pythonValue(value: CodeTableValue): string {
  if (value === null) return "None";
  return typeof value === "number" ? String(value) : pythonString(value);
}

function pythonTuple(values: readonly string[]): string {
  return values.length === 1 ? `(${values[0]},)` : `(${values.join(", ")})`;
}

/** Python 3.8 or later, standard library only. */
export function renderPython(input: CodeRenderInput): RenderedCode {
  const { artifact, table, planDigest } = input;
  const columns = table.columns.map((column) => pythonString(column.name));
  const integers = table.columns
    .filter((column) => column.type === "integer")
    .map((column) => pythonString(column.name));
  const script = [
    "# -*- coding: utf-8 -*-",
    commentBlock(headerLines(artifact, planDigest, "Python"), "# "),
    "#",
    "# Usage: python3 randomization_schedule.py [output.csv]",
    "# Writes the rows as CSV, byte for byte the same as test_data.csv.",
    "",
    "import csv",
    "import sys",
    "",
    `CONTENT_SHA256 = ${pythonString(artifact.digest.hex)}`,
    `PLAN_SHA256 = ${pythonString(planDigest)}`,
    `PLAN_ID = ${pythonString(artifact.request.id)}`,
    `PLAN_NAME = ${pythonString(artifact.request.name)}`,
    `ROW_COUNT = ${artifact.rows.length}`,
    "",
    `COLUMNS = ${pythonTuple(columns)}`,
    `INTEGER_COLUMNS = frozenset(${integers.length ? `{${integers.join(", ")}}` : ""})`,
    "",
    "# (column, factor id, factor code, factor label)",
    "FACTORS = (",
    ...table.factors.map(
      (factor) =>
        `    ${pythonTuple([factor.column, factor.factorId, factor.code, factor.label].map(pythonString))},`
    ),
    ")",
    "# (column, level id, level code, level label)",
    "LEVELS = (",
    ...table.factors.flatMap((factor) =>
      factor.levels.map(
        (level) =>
          `    ${pythonTuple([factor.column, level.id, level.code, level.label].map(pythonString))},`
      )
    ),
    ")",
    "# (arm code, arm label)",
    "ARMS = (",
    ...table.arms.map(
      (arm) => `    ${pythonTuple([arm.code, arm.label].map(pythonString))},`
    ),
    ")",
    "# (site code, site label)",
    "SITES = (",
    ...table.sites.map(
      (site) => `    ${pythonTuple([site.code, site.label].map(pythonString))},`
    ),
    ")",
    "",
    "ROWS = (",
    ...table.rows.map((row) => `    ${pythonTuple(row.map(pythonValue))},`),
    ")",
    "",
    "",
    "def write_csv(path):",
    '    with open(path, "w", newline="", encoding="utf-8") as handle:',
    '        writer = csv.writer(handle, lineterminator="\\r\\n")',
    "        writer.writerow(COLUMNS)",
    "        for row in ROWS:",
    '            writer.writerow(["" if value is None else value for value in row])',
    "",
    "",
    'if __name__ == "__main__":',
    '    write_csv(sys.argv[1] if len(sys.argv) > 1 else "randomization_schedule_output.csv")',
    "",
  ].join("\n");

  const companion = [
    "# -*- coding: utf-8 -*-",
    "# Companion test for randomization_schedule.py.",
    "# Usage: python3 test_randomization.py",
    "# Compares every row and column, in order, with test_data.csv and checks",
    "# the row count exactly. Exits with status 1 on any difference.",
    "",
    "import csv",
    "import os",
    "import sys",
    "",
    "HERE = os.path.dirname(os.path.abspath(__file__))",
    "sys.path.insert(0, HERE)",
    "",
    "import randomization_schedule as schedule  # noqa: E402",
    "",
    "",
    "def parse(column, value):",
    "    if column in schedule.INTEGER_COLUMNS:",
    '        return None if value == "" else int(value)',
    "    return value",
    "",
    "",
    "def main():",
    '    path = os.path.join(HERE, "test_data.csv")',
    '    with open(path, newline="", encoding="utf-8") as handle:',
    "        records = list(csv.reader(handle))",
    "    header, body = tuple(records[0]), records[1:]",
    "    failures = []",
    "    if header != schedule.COLUMNS:",
    '        failures.append("header differs")',
    "    if len(body) != len(schedule.ROWS) or len(body) != schedule.ROW_COUNT:",
    '        failures.append("expected %d rows, script has %d" % (len(body), len(schedule.ROWS)))',
    "    for index, (expected, actual) in enumerate(zip(body, schedule.ROWS), start=1):",
    "        if len(expected) != len(schedule.COLUMNS):",
    '            failures.append("row %d has %d columns" % (index, len(expected)))',
    "            continue",
    "        parsed = tuple(parse(c, v) for c, v in zip(schedule.COLUMNS, expected))",
    "        if parsed != actual:",
    '            failures.append("row %d differs" % index)',
    "    if failures:",
    "        for failure in failures[:20]:",
    '            print("FAIL: " + failure)',
    "        sys.exit(1)",
    '    print("OK: %d rows match test_data.csv" % len(body))',
    "",
    "",
    'if __name__ == "__main__":',
    "    main()",
    "",
  ].join("\n");
  return { script, companion };
}

function rVector(
  values: readonly CodeTableValue[],
  type: "string" | "integer"
): string {
  if (values.length === 0)
    return type === "integer" ? "integer(0)" : "character(0)";
  const items = values.map((value) =>
    value === null
      ? type === "integer"
        ? "NA_integer_"
        : "NA_character_"
      : typeof value === "number"
        ? `${value}L`
        : rString(value)
  );
  return `c(\n    ${items.join(",\n    ")}\n  )`;
}

/** R 4.0 or later, base R only. */
export function renderR(input: CodeRenderInput): RenderedCode {
  const { artifact, table, planDigest } = input;
  const vectors = table.columns.map(
    (entry, index) =>
      `  ${entry.name} = ${rVector(
        table.rows.map((row) => row[index]),
        entry.type
      )}`
  );
  const frame = (
    name: string,
    fields: Record<string, readonly string[]>
  ): string =>
    `${name} <- data.frame(\n${Object.entries(fields)
      .map(([key, values]) => `  ${key} = ${rVector(values, "string")}`)
      .join(",\n")},\n  stringsAsFactors = FALSE\n)`;
  const script = [
    commentBlock(headerLines(artifact, planDigest, "R"), "# "),
    "#",
    '# Usage: source("randomization_schedule.R", encoding = "UTF-8")',
    "# Creates the data frame randomization_schedule and its code lists.",
    "",
    `randomization_content_sha256 <- ${rString(artifact.digest.hex)}`,
    `randomization_plan_sha256 <- ${rString(planDigest)}`,
    `randomization_plan_id <- ${rString(artifact.request.id)}`,
    `randomization_plan_name <- ${rString(artifact.request.name)}`,
    `randomization_row_count <- ${artifact.rows.length}L`,
    "",
    frame("randomization_factors", {
      Column: table.factors.map((factor) => factor.column),
      FactorID: table.factors.map((factor) => factor.factorId),
      FactorCode: table.factors.map((factor) => factor.code),
      FactorLabel: table.factors.map((factor) => factor.label),
    }),
    "",
    frame("randomization_levels", {
      Column: table.factors.flatMap((f) => f.levels.map(() => f.column)),
      LevelID: table.factors.flatMap((f) => f.levels.map((l) => l.id)),
      LevelCode: table.factors.flatMap((f) => f.levels.map((l) => l.code)),
      LevelLabel: table.factors.flatMap((f) => f.levels.map((l) => l.label)),
    }),
    "",
    frame("randomization_arms", {
      Code: table.arms.map((arm) => arm.code),
      Label: table.arms.map((arm) => arm.label),
    }),
    "",
    frame("randomization_sites", {
      Code: table.sites.map((site) => site.code),
      Label: table.sites.map((site) => site.label),
    }),
    "",
    "randomization_schedule <- data.frame(",
    `${vectors.join(",\n")},`,
    "  stringsAsFactors = FALSE",
    ")",
    "",
  ].join("\n");

  const integerColumns = table.columns
    .filter((entry) => entry.type === "integer")
    .map((entry) => rString(entry.name));
  const companion = [
    "# Companion test for randomization_schedule.R.",
    "# Usage: Rscript test_randomization.R",
    "# Compares every row and column, in order, with test_data.csv and checks",
    "# the row count exactly. Stops with an error on any difference.",
    "",
    'source("randomization_schedule.R", encoding = "UTF-8")',
    "",
    "expected <- read.csv(",
    '  "test_data.csv",',
    '  colClasses = "character",',
    "  na.strings = character(0),",
    '  fileEncoding = "UTF-8",',
    "  check.names = FALSE,",
    "  stringsAsFactors = FALSE",
    ")",
    `for (name in c(${integerColumns.join(", ")})) {`,
    "  values <- expected[[name]]",
    '  expected[[name]] <- as.integer(ifelse(values == "", NA, values))',
    "}",
    "",
    "failures <- character(0)",
    "if (!identical(names(expected), names(randomization_schedule))) {",
    '  failures <- c(failures, "header differs")',
    "}",
    "if (nrow(expected) != nrow(randomization_schedule) ||",
    "    nrow(expected) != randomization_row_count) {",
    "  failures <- c(failures, sprintf(",
    '    "expected %d rows, script has %d",',
    "    nrow(expected), nrow(randomization_schedule)",
    "  ))",
    "} else {",
    "  for (name in names(randomization_schedule)) {",
    "    a <- randomization_schedule[[name]]",
    "    e <- expected[[name]]",
    "    if (is.character(a)) a <- enc2utf8(a)",
    "    if (is.character(e)) e <- enc2utf8(e)",
    "    if (!identical(a, e)) {",
    '      failures <- c(failures, sprintf("column %s differs", name))',
    "    }",
    "  }",
    "}",
    "if (length(failures) > 0) {",
    '  stop(paste("FAIL:", failures, collapse = "\\n"))',
    "}",
    'cat(sprintf("OK: %d rows match test_data.csv\\n", nrow(expected)))',
    "",
  ].join("\n");
  return { script, companion };
}

function sasValue(value: CodeTableValue): string {
  if (value === null) return ".";
  return typeof value === "number" ? String(value) : sasString(value);
}

/** SAS 9.4 with a UTF-8 session encoding. Syntax is checked, not run. */
export function renderSas(input: CodeRenderInput): RenderedCode {
  const { artifact, table, planDigest } = input;
  const width = Math.max(1, input.longestUtf8Bytes);
  const encoder = new TextEncoder();
  const columnWidth = (index: number) =>
    table.rows.reduce((longest, row) => {
      const value = row[index];
      return typeof value === "string"
        ? Math.max(longest, encoder.encode(value).length)
        : longest;
    }, 1);
  const strings = table.columns
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.type === "string");
  const integers = table.columns.filter((entry) => entry.type === "integer");
  const lengths = [
    `  length ${strings.map(({ entry, index }) => `${entry.name} $ ${columnWidth(index)}`).join(" ")};`,
    integers.length
      ? `  length ${integers.map((entry) => `${entry.name} 8`).join(" ")};`
      : "",
  ].filter(Boolean);
  const header = headerLines(artifact, planDigest, "SAS").flatMap((line) =>
    wrap(line)
  );
  const script = [
    "/*",
    ...header.map((line) => ` * ${line}`),
    " *",
    " * Run in a SAS session whose encoding is UTF-8 (sas -encoding utf8).",
    " * Text is written as hex literals of its UTF-8 bytes. SAS ignores",
    " * trailing blanks, so a value that ends in spaces compares without them.",
    " */",
    "",
    "data randomization_schedule;",
    ...lengths,
    ...table.rows.map(
      (row) =>
        `  ${table.columns
          .map((entry, index) => `${entry.name} = ${sasValue(row[index])};`)
          .join(" ")} output;`
    ),
    "  stop;",
    "run;",
    "",
    "data randomization_factors;",
    `  length Column $ 32 FactorID FactorCode FactorLabel $ ${width};`,
    ...table.factors.map(
      (factor) =>
        `  Column = ${sasString(factor.column)}; FactorID = ${sasString(factor.factorId)}; FactorCode = ${sasString(factor.code)}; FactorLabel = ${sasString(factor.label)}; output;`
    ),
    "  stop;",
    "run;",
    "",
    "data randomization_arms;",
    `  length Code Label $ ${width};`,
    ...table.arms.map(
      (arm) =>
        `  Code = ${sasString(arm.code)}; Label = ${sasString(arm.label)}; output;`
    ),
    "  stop;",
    "run;",
    "",
  ].join("\n");

  const companion = [
    "/*",
    " * Companion test for randomization_schedule.sas.",
    " * Usage: sas -encoding utf8 -sysin test_randomization.sas",
    " * Reads test_data.csv and compares it with the script's data set, row by",
    " * row and column by column, including the row count. A value holding a",
    " * line break can't be read by this DSD reader.",
    " */",
    "",
    '%include "randomization_schedule.sas";',
    "",
    "data expected;",
    ...lengths,
    '  infile "test_data.csv" dsd firstobs=2 encoding="utf-8" lrecl=1048576 truncover termstr=crlf;',
    `  input ${table.columns
      .map((entry) =>
        entry.type === "string" ? `${entry.name} $` : entry.name
      )
      .join(" ")};`,
    "run;",
    "",
    "proc compare base=randomization_schedule compare=expected error;",
    "run;",
    "",
    "%macro check_randomization;",
    "  %if &sysinfo ne 0 %then %put ERROR: randomization_schedule differs from test_data.csv.;",
    "  %else %put NOTE: randomization_schedule matches test_data.csv.;",
    "%mend check_randomization;",
    "%check_randomization",
    "",
  ].join("\n");
  return { script, companion };
}

/** Stata 16 or later. Syntax is checked, not run. */
export function renderStata(input: CodeRenderInput): RenderedCode {
  const { artifact, table, planDigest } = input;
  const generate = table.columns.map((entry) =>
    entry.type === "string"
      ? `generate strL ${entry.name} = ""`
      : `generate long ${entry.name} = .`
  );
  const replaces = table.rows.flatMap((row, rowIndex) =>
    table.columns.map((entry, index) => {
      const value = row[index];
      const expression =
        value === null
          ? "."
          : typeof value === "number"
            ? String(value)
            : stataString(value);
      return `replace ${entry.name} = ${expression} in ${rowIndex + 1}`;
    })
  );
  const script = [
    commentBlock(headerLines(artifact, planDigest, "Stata"), "* "),
    "*",
    '* Usage: do "randomization_schedule.do"',
    "* Text that isn't plain ASCII letters and digits goes through",
    "* ustrunescape. The factor, level, arm and site code lists are in",
    "* manifest.json.",
    "",
    "version 16",
    "clear",
    `set obs ${table.rows.length}`,
    ...generate,
    ...replaces,
    "",
  ].join("\n");

  const destring = table.columns
    .filter((entry) => entry.type === "integer")
    .map((entry) => entry.name);
  const companion = [
    "* Companion test for randomization_schedule.do.",
    '* Usage: do "test_randomization.do"',
    "* Compares every row and column with test_data.csv. cf stops with an",
    "* error when the row counts or any value differ.",
    "",
    "version 16",
    'do "randomization_schedule.do"',
    "tempfile actual",
    "save `actual'",
    "",
    'import delimited using "test_data.csv", clear varnames(1) case(preserve) stringcols(_all) encoding("utf-8") bindquote(strict)',
    ...(destring.length ? [`destring ${destring.join(" ")}, replace`] : []),
    "cf _all using `actual', all",
    'display "OK: rows match test_data.csv"',
    "",
  ].join("\n");
  return { script, companion };
}
