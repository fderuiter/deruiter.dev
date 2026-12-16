/**
 * Shared HTML escaping and semantic table rendering for study-data artifacts.
 *
 * Plain string cells are escaped by default; only explicitly branded
 * {@link SafeHtml} values are emitted verbatim.
 */

const SAFE_HTML_BRAND: unique symbol = Symbol("study-data.safe-html");

/** Trusted HTML fragment produced from already-escaped inputs. */
export interface SafeHtml {
  readonly [SAFE_HTML_BRAND]: true;
  readonly html: string;
}

/** Cell value accepted by {@link renderHtmlTable}. */
export type HtmlTableCell = string | SafeHtml;

/** Escapes text for HTML element content and quoted attribute values. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Brands a pre-escaped HTML fragment so {@link renderHtmlTable} emits it verbatim. */
export function safeHtml(html: string): SafeHtml {
  return {
    [SAFE_HTML_BRAND]: true,
    html,
  };
}

function isSafeHtml(cell: HtmlTableCell): cell is SafeHtml {
  return typeof cell === "object" && cell !== null && SAFE_HTML_BRAND in cell;
}

/**
 * Renders a semantic HTML table, escaping caption, column headings, and plain
 * string cells by default while preserving branded {@link SafeHtml} cells.
 */
export function renderHtmlTable(
  caption: string,
  headings: readonly string[],
  rows: readonly (readonly HtmlTableCell[])[]
): string {
  const head = headings
    .map((heading) => `<th scope="col">${escapeHtml(heading)}</th>`)
    .join("");
  const body = rows
    .map(
      (cells) =>
        `<tr>${cells
          .map(
            (cell) =>
              `<td>${isSafeHtml(cell) ? cell.html : escapeHtml(cell)}</td>`
          )
          .join("")}</tr>`
    )
    .join("\n");
  return `<table>\n<caption>${escapeHtml(caption)}</caption>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${body}\n</tbody>\n</table>`;
}
