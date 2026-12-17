/**
 * README style and integrity check (#4285). Run with `npm run lint:readme`.
 *
 * markdownlint covers Markdown syntax and `check-docs-drift` covers relative
 * Markdown links across the docs. This check covers what neither does for the
 * public front page:
 *
 * - dash punctuation (em dash, en dash, their HTML entities, and a spaced
 *   double hyphen in prose) in README.md, CONTRIBUTING.md, SECURITY.md and
 *   the SVGs under docs/assets/;
 * - filler vocabulary in the same files' prose, outside code;
 * - README image and link targets, in Markdown and in HTML `src`, `srcset`
 *   and `href` attributes, that point at missing files;
 * - README in-page `#anchor` links with no matching heading;
 * - images without alt text, more than two GitHub alerts or two in a row,
 *   more than five badges, deprecated `#gh-dark-mode-only` fragments, tags
 *   GitHub strips, placeholders, and `npm run` commands with no script.
 *
 * External URLs are checked by the scheduled link check in
 * `.github/workflows/readme-maintenance.yml`, not here, so this stays offline
 * and deterministic.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** One problem found in one file. */
export interface ReadmeLintFinding {
  file: string;
  line: number;
  message: string;
}

/** Files held to the prose rules, relative to the repository root. */
export const PROSE_FILES = ["README.md", "CONTRIBUTING.md", "SECURITY.md"];

/** Directory whose SVGs are held to the prose rules. */
export const SVG_DIR = "docs/assets";

/**
 * Filler words and phrases the README avoids. Matched case-insensitively on
 * word boundaries, outside code spans, code blocks and URLs.
 */
export const BANNED_TERMS: readonly string[] = [
  "delve",
  "seamless",
  "seamlessly",
  "elevate",
  "unlock",
  "empower",
  "supercharge",
  "revolutionize",
  "game-changer",
  "cutting-edge",
  "robust",
  "comprehensive",
  "streamline",
  "streamlined",
  "foster",
  "holistic",
  "harness",
  "pivotal",
  "testament",
  "landscape",
  "realm",
  "embark",
  "endeavor",
  "effortless",
  "effortlessly",
  "next-generation",
  "blazing-fast",
  "battle-tested",
  "look no further",
  "in today's fast-paced world",
  "bridging the gap",
  "designed with",
  "we're excited",
  "we're thrilled",
];

/** Dash punctuation patterns banned in prose (and literal dashes in code). */
export const DASH_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\u2014/, "an em dash (U+2014)"],
  [/\u2013/, "an en dash (U+2013)"],
  [/&mdash;|&#8212;|&#x2014;/i, "an HTML em dash entity"],
  [/&ndash;|&#8211;|&#x2013;/i, "an HTML en dash entity"],
  [/(^|\s)--(\s|$)/, "a double hyphen as a dash"],
];

const MAX_ALERTS = 2;
const MAX_BADGES = 5;

/** Turns a heading into the anchor GitHub generates for it. */
export function githubSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/**
 * Returns each line with fenced code blocks blanked out, inline code spans
 * removed and URLs removed, so prose rules never fire on code or links.
 */
export function proseLines(text: string): string[] {
  let inFence = false;
  return text.split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return "";
    }
    if (inFence) return "";
    return line
      .replace(/`[^`]*`/g, "")
      .replace(/\]\([^)]*\)/g, "]")
      .replace(/(src|srcset|href)="[^"]*"/g, "")
      .replace(/https?:\/\/\S+/g, "");
  });
}

function stripPreservingNewlines(match: string): string {
  return match.replace(/[^\n]/g, "");
}

/**
 * Returns each line of an HTML fragment with `<pre>` blocks, `<code>`
 * elements, HTML tags, and URLs stripped while preserving line numbers and
 * normalizing HTML apostrophe entities to `'`.
 */
export function htmlProseLines(html: string): string[] {
  return html
    .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, stripPreservingNewlines)
    .replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, stripPreservingNewlines)
    .replace(/<[^>]+>/g, (match) =>
      match.includes("\n") ? stripPreservingNewlines(match) : " "
    )
    .replace(/https?:\/\/\S+/g, "")
    .replace(/&#(?:0*39|x0*27);|&apos;/gi, "'")
    .split("\n");
}

/** Text content of an SVG's `text`, `title` and `desc` elements, per line. */
export function svgTextLines(svg: string): string[] {
  return svg.split("\n").map((line) => {
    const parts = [
      ...line.matchAll(/<(text|tspan|title|desc)\b[^>]*>([^<]*)/g),
    ];
    return parts.map((m) => m[2]).join(" ");
  });
}

function bannedPattern(): RegExp {
  const escaped = BANNED_TERMS.map((t) =>
    t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  return new RegExp(`\\b(${escaped.join("|")})\\b`, "i");
}

/** Dash and vocabulary findings for prose already stripped of code. */
export function checkProse(
  file: string,
  lines: readonly string[],
  rawLines: readonly string[] = lines
): ReadmeLintFinding[] {
  const findings: ReadmeLintFinding[] = [];
  const banned = bannedPattern();
  lines.forEach((line, index) => {
    for (const [pattern, label] of DASH_PATTERNS) {
      // Literal dash characters are wrong even inside code; the spaced
      // double hyphen is only wrong in prose (CLI flags are fine).
      const subject = label.includes("double") ? line : rawLines[index];
      if (pattern.test(subject)) {
        findings.push({ file, line: index + 1, message: `Uses ${label}.` });
      }
    }
    const hit = line.match(banned);
    if (hit) {
      findings.push({
        file,
        line: index + 1,
        message: `Uses the filler term '${hit[1]}'. Say the concrete thing instead.`,
      });
    }
  });
  return findings;
}

function isLocalTarget(target: string): boolean {
  return (
    target.length > 0 &&
    !target.startsWith("#") &&
    !/^[a-z][a-z0-9+.-]*:/i.test(target) &&
    !target.startsWith("//")
  );
}

/** Every link or image target in Markdown and HTML attributes, with lines. */
export function extractTargets(
  text: string
): Array<{ target: string; line: number }> {
  const targets: Array<{ target: string; line: number }> = [];
  let inFence = false;
  text.split("\n").forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const stripped = line.replace(/`[^`]*`/g, "");
    for (const m of stripped.matchAll(
      /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g
    )) {
      targets.push({ target: m[1], line: index + 1 });
    }
    for (const m of stripped.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
      targets.push({ target: m[1], line: index + 1 });
    }
    for (const m of stripped.matchAll(/\bsrcset="([^"]+)"/g)) {
      for (const candidate of m[1].split(",")) {
        const url = candidate.trim().split(/\s+/)[0];
        if (url) targets.push({ target: url, line: index + 1 });
      }
    }
  });
  return targets;
}

/** Anchors defined by headings and explicit `id`/`name` attributes. */
export function collectAnchors(text: string): Set<string> {
  const anchors = new Set<string>();
  const counts = new Map<string, number>();
  let inFence = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const md = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    const html = line.match(/<h[1-6][^>]*>(.*?)<\/h[1-6]>/i);
    const heading = md?.[1] ?? html?.[1];
    if (heading) {
      const base = githubSlug(heading);
      const seen = counts.get(base) ?? 0;
      anchors.add(seen === 0 ? base : `${base}-${seen}`);
      counts.set(base, seen + 1);
    }
    for (const m of line.matchAll(/\b(?:id|name)="([^"]+)"/g)) {
      anchors.add(m[1]);
    }
  }
  return anchors;
}

/** README-only structure checks. */
export function checkReadmeStructure(
  root: string,
  file: string,
  text: string
): ReadmeLintFinding[] {
  const findings: ReadmeLintFinding[] = [];
  const lines = text.split("\n");
  const add = (line: number, message: string) =>
    findings.push({ file, line, message });

  for (const { target, line } of extractTargets(text)) {
    if (target.startsWith("#")) continue;
    if (!isLocalTarget(target)) continue;
    const clean = decodeURIComponent(target.split("#")[0].split("?")[0]);
    if (!fs.existsSync(path.resolve(root, path.dirname(file), clean))) {
      add(line, `Points at '${target}', which does not exist.`);
    }
  }

  const anchors = collectAnchors(text);
  for (const { target, line } of extractTargets(text)) {
    if (target.startsWith("#") && target.length > 1) {
      if (!anchors.has(decodeURIComponent(target.slice(1)))) {
        add(line, `Links to '${target}', but no heading makes that anchor.`);
      }
    }
  }

  let inFence = false;
  let alerts = 0;
  let lastAlertLine = -10;
  let badges = 0;
  lines.forEach((raw, index) => {
    const n = index + 1;
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const line = raw.replace(/`[^`]*`/g, "");
    for (const m of line.matchAll(/<img\b[^>]*>/gi)) {
      const alt = m[0].match(/\balt="([^"]*)"/i);
      if (!alt || alt[1].trim() === "") add(n, "An <img> has no alt text.");
    }
    for (const m of line.matchAll(/!\[([^\]]*)\]\(/g)) {
      if (m[1].trim() === "") add(n, "A Markdown image has no alt text.");
    }
    if (/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(line)) {
      alerts++;
      if (/^\s*>\s*$/.test(lines[index - 1] ?? "") || n - lastAlertLine <= 3) {
        add(n, "Two GitHub alerts sit back to back.");
      }
      lastAlertLine = n;
    }
    badges += (line.match(/img\.shields\.io|\/badge\.svg/g) ?? []).length;
    if (/#gh-(dark|light)-mode-only/.test(line)) {
      add(n, "Uses a deprecated #gh-*-mode-only fragment; use <picture>.");
    }
    if (/<(video|iframe|script|link|style)\b/i.test(line)) {
      add(n, "Uses a tag GitHub's sanitizer strips.");
    }
    if (/\bTODO\b|example\.com|your-username|lorem ipsum/i.test(line)) {
      add(n, "Contains a placeholder.");
    }
  });
  if (alerts > MAX_ALERTS) {
    add(1, `Has ${alerts} GitHub alerts; keep it to ${MAX_ALERTS}.`);
  }
  if (badges > MAX_BADGES) {
    add(1, `Has ${badges} badges; keep it to ${MAX_BADGES}.`);
  }

  let scripts: Record<string, string> = {};
  try {
    scripts =
      JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
        .scripts ?? {};
  } catch {
    // A missing package.json is reported by other checks.
  }
  lines.forEach((line, index) => {
    for (const m of line.matchAll(/\bnpm run ([a-z0-9:_-]+)/gi)) {
      if (!(m[1] in scripts)) {
        add(
          index + 1,
          `Runs 'npm run ${m[1]}', but package.json has no such script.`
        );
      }
    }
    for (const m of line.matchAll(
      /(?:^|[\s`(])\.?\/?(scripts\/[\w./-]+\.(?:sh|ts|js|mjs))(?![\w])/g
    )) {
      if (!fs.existsSync(path.join(root, m[1]))) {
        add(index + 1, `Mentions '${m[1]}', which does not exist.`);
      }
    }
  });

  return findings;
}

/** Runs every check against the repository at `root`. */
export function lintReadme(root: string): ReadmeLintFinding[] {
  const findings: ReadmeLintFinding[] = [];
  for (const file of PROSE_FILES) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) {
      findings.push({ file, line: 0, message: "File is missing." });
      continue;
    }
    const text = fs.readFileSync(full, "utf8");
    findings.push(...checkProse(file, proseLines(text), text.split("\n")));
    if (file === "README.md") {
      findings.push(...checkReadmeStructure(root, file, text));
    }
  }
  const svgDir = path.join(root, SVG_DIR);
  if (fs.existsSync(svgDir)) {
    for (const name of fs.readdirSync(svgDir).sort()) {
      if (!name.endsWith(".svg")) continue;
      const file = `${SVG_DIR}/${name}`;
      const svg = fs.readFileSync(path.join(svgDir, name), "utf8");
      findings.push(...checkProse(file, svgTextLines(svg), svg.split("\n")));
      if (!/<title\b/.test(svg)) {
        findings.push({ file, line: 1, message: "SVG has no <title>." });
      }
    }
  }
  return findings;
}

/** Every distinct http(s) URL in the README, outside code blocks. */
export function externalUrls(text: string): string[] {
  const urls = new Set<string>();
  for (const { target } of extractTargets(text)) {
    if (/^https?:\/\//i.test(target)) urls.add(target.replace(/&amp;/g, "&"));
  }
  for (const m of text.matchAll(/<(https?:\/\/[^>\s]+)>/g)) urls.add(m[1]);
  return [...urls].sort();
}

/** Hosts that only answer real browsers or local runs; skipped. */
const SKIPPED_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * Fetches each external README URL. A 404, 410 or a network failure is a
 * finding; rate limits and other server answers are only warnings, so a
 * flaky host can't fail the run.
 */
export async function checkExternalLinks(
  text: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ findings: ReadmeLintFinding[]; warnings: string[] }> {
  const findings: ReadmeLintFinding[] = [];
  const warnings: string[] = [];
  for (const url of externalUrls(text)) {
    if (SKIPPED_HOSTS.has(new URL(url).hostname)) continue;
    let status = 0;
    for (let attempt = 0; attempt < 3 && status === 0; attempt++) {
      try {
        let res = await fetchImpl(url, {
          method: "HEAD",
          redirect: "follow",
          signal: AbortSignal.timeout(15000),
        });
        if (res.status === 405 || res.status === 403) {
          res = await fetchImpl(url, {
            method: "GET",
            redirect: "follow",
            signal: AbortSignal.timeout(15000),
          });
        }
        status = res.status;
      } catch {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    if (status === 0 || status === 404 || status === 410) {
      findings.push({
        file: "README.md",
        line: 0,
        message: `External link ${url} ${status === 0 ? "did not answer" : `returned ${status}`}.`,
      });
    } else if (status >= 400) {
      warnings.push(`${url} returned ${status}.`);
    }
  }
  return { findings, warnings };
}

async function main(argv: readonly string[]): Promise<number> {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const findings = lintReadme(root);
  if (argv.includes("--external")) {
    const text = fs.readFileSync(path.join(root, "README.md"), "utf8");
    const external = await checkExternalLinks(text);
    findings.push(...external.findings);
    for (const w of external.warnings) console.warn(`warning: ${w}`);
  }
  for (const f of findings) {
    console.error(`${f.file}:${f.line}  ${f.message}`);
  }
  if (findings.length > 0) {
    console.error(`\nREADME lint failed with ${findings.length} finding(s).`);
    return 1;
  }
  console.log("README lint passed.");
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    }
  );
}
