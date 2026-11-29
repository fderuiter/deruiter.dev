/**
 * R helpers shared by the static companion test and the dynamic R script
 * (tickets #4012, #4013). R reads and writes text through the session
 * locale, so a C or POSIX locale mangles UTF-8, and `read.csv` turns a
 * quoted CRLF into LF. These helpers work on raw bytes instead: a value is
 * written out as its UTF-8 bytes and quoted the way `buildTestDataCsv`
 * quotes it, so the comparison with test_data.csv is byte for byte and
 * doesn't depend on the locale.
 */

function hex(byte: number): string {
  return `0x${byte.toString(16).padStart(2, "0")}`;
}

/** An R raw vector holding a value's UTF-8 bytes; no text reaches the script. */
export function rRaw(value: string): string {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length === 0) return "raw(0)";
  return `as.raw(c(${Array.from(bytes, hex).join(", ")}))`;
}

/** R functions that build RFC 4180 CSV bytes, CRLF line endings, no BOM. */
export const R_CSV_HELPERS = [
  "csv_quote <- function(bytes) {",
  "  special <- bytes == as.raw(0x22) | bytes == as.raw(0x2c) |",
  "    bytes == as.raw(0x0d) | bytes == as.raw(0x0a)",
  "  if (!any(special)) return(bytes)",
  "  quotes <- which(bytes == as.raw(0x22))",
  "  if (length(quotes) > 0L) bytes <- bytes[sort(c(seq_along(bytes), quotes))]",
  "  c(as.raw(0x22), bytes, as.raw(0x22))",
  "}",
  "",
  "csv_line <- function(fields) {",
  '  parts <- vector("list", 2L * length(fields))',
  "  for (k in seq_along(fields)) {",
  "    parts[[2L * k - 1L]] <- if (k > 1L) as.raw(0x2c) else raw(0)",
  "    parts[[2L * k]] <- csv_quote(fields[[k]])",
  "  }",
  "  c(do.call(c, parts), as.raw(c(0x0d, 0x0a)))",
  "}",
  "",
  "csv_bytes <- function(lines) do.call(c, lines)",
].join("\n");
