import fs from "fs";
import path from "path";
import zlib from "zlib";
import type { DiagnosticCheckResult } from "./doctor";
import { colors, formatHeader } from "./utils";

export interface ChunkInfo {
  name: string;
  relativePath: string;
  rawBytes: number;
  gzipBytes: number;
  isInitial: boolean;
  phoneView?: string;
}

export interface BundleBudgetReport {
  isBuilt: boolean;
  totalChunks: number;
  totalRawBytes: number;
  totalGzipBytes: number;
  rootMainFilesGzipBytes?: number;
  initialSharedGzipBytes: number;
  chunks: ChunkInfo[];
  violations: string[];
}

export interface BundleBudgetOptions {
  limit?: number;
  filter?: string;
  strict?: boolean;
  maxPhoneViewChunkGzip?: number;
}

export const DEFAULT_BUDGETS = {
  maxRootMainFilesGzip: 220 * 1024, // 220 KB
  maxInitialSharedGzip: 400 * 1024, // 400 KB
  maxSingleChunkGzip: 350 * 1024, // 350 KB
  maxPhoneViewChunkGzip: 150 * 1024, // 150 KB
};

/**
 * Third-party chunks that are only ever loaded on demand and cannot be split
 * further, each with its own ceiling in place of `maxSingleChunkGzip`.
 * A chunk matches when it is not part of the initial bundle and its source
 * contains `marker`. Mermaid 12 lazy-loads the ELK layout engine (about
 * 430 kB gzip) only for `elk` layout diagrams (#1490).
 */
export const LAZY_VENDOR_CHUNK_BUDGETS: ReadonlyArray<{
  name: string;
  marker: string;
  maxGzip: number;
}> = [{ name: "elkjs", marker: "elk.alg.common", maxGzip: 500 * 1024 }];

/** A registered Arcade phone view discovered from workspace source. */
export interface PhoneViewModuleInfo {
  game: string;
  viewName: string;
  modulePath: string;
}

/**
 * Returns the gzip ceiling that applies to one chunk: a lazy vendor ceiling
 * when a non-initial chunk carries that vendor's marker, otherwise the
 * default single-chunk budget.
 */
export function chunkGzipBudget(source: string, isInitial: boolean): number {
  if (!isInitial) {
    const vendor = LAZY_VENDOR_CHUNK_BUDGETS.find((v) =>
      source.includes(v.marker)
    );
    if (vendor) return vendor.maxGzip;
  }
  return DEFAULT_BUDGETS.maxSingleChunkGzip;
}

const PHONE_VIEW_PATH_PATTERN =
  /components\/([a-z0-9-]+)\/views\/(PhoneView(?:\.[a-z]+)?)/i;
const PHONE_VIEW_CHUNK_NAME_PATTERN =
  /components[_-]([a-z0-9-]+)[_-]views[_-]PhoneView/i;
const PHONE_VIEW_SHORT_NAME_PATTERN =
  /(?:^|\/)([a-z0-9-]+)[_-]phone[_-]?view(?:[.-]|$)/i;
const SESSION_OR_ENGINE_CHUNK_PATTERN =
  /(?:^|\/)(?:[^/]*Session[^/]*|lib[_/](?:arcade|[a-z0-9-]+)[_/].*)\.(?:[cm]?js|tsx?)$/i;

/**
 * Discovers Arcade phone view modules wired under `components/<game>/views/PhoneView`
 * and lazy `phone:` imports inside `defineGameViews(...)` calls.
 */
export function discoverPhoneViewModules(
  workspaceRoot: string
): PhoneViewModuleInfo[] {
  const componentsDir = path.join(workspaceRoot, "components");
  if (!fs.existsSync(componentsDir)) {
    return [];
  }

  const discovered = new Map<string, PhoneViewModuleInfo>();
  const register = (game: string, modulePath: string): void => {
    const normalized = modulePath
      .replace(/\\/g, "/")
      .replace(/\.(tsx?|jsx?)$/, "");
    if (!discovered.has(game)) {
      discovered.set(game, {
        game,
        viewName: `${game}/PhoneView`,
        modulePath: normalized,
      });
    }
  };

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!/\.(tsx?|jsx?)$/.test(entry.name)) continue;

      const relPath = path
        .relative(workspaceRoot, fullPath)
        .replace(/\\/g, "/");
      const directMatch = PHONE_VIEW_PATH_PATTERN.exec(relPath);
      if (directMatch && directMatch[1] !== "arcade") {
        register(directMatch[1], relPath);
      }

      if (
        relPath.startsWith("components/arcade/") &&
        relPath.endsWith(".tsx")
      ) {
        const content = fs.readFileSync(fullPath, "utf-8");
        if (!content.includes("defineGameViews")) continue;
        const phoneImportPattern =
          /\bphone\s*:\s*\(\)\s*=>[\s\S]{0,160}?import\(\s*["']([^"']+)["']\s*\)/g;
        let match: RegExpExecArray | null;
        while ((match = phoneImportPattern.exec(content)) !== null) {
          const specifier = match[1].replace(/^@\//, "");
          const viewMatch = PHONE_VIEW_PATH_PATTERN.exec(specifier);
          if (viewMatch && viewMatch[1] !== "arcade") {
            register(viewMatch[1], specifier);
          }
        }
      }
    }
  };

  walk(componentsDir);
  return Array.from(discovered.values());
}

function loadPhoneViewManifestMap(nextDir: string): Map<string, string> {
  const chunkToView = new Map<string, string>();
  const loadablePath = path.join(nextDir, "react-loadable-manifest.json");
  if (!fs.existsSync(loadablePath)) {
    return chunkToView;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(loadablePath, "utf-8")) as Record<
      string,
      { id?: string | number; files?: string[] }
    >;
    for (const [key, entry] of Object.entries(raw)) {
      const match = PHONE_VIEW_PATH_PATTERN.exec(key.replace(/\\/g, "/"));
      if (!match || match[1] === "arcade") continue;
      const viewName = `${match[1]}/PhoneView`;
      for (const file of entry.files ?? []) {
        chunkToView.set(normalizeNextRelativePath(file), viewName);
      }
    }
  } catch {
    // Ignore malformed loadable manifest
  }
  return chunkToView;
}

function detectPhoneViewFromSourceMap(chunkFilePath: string): string | null {
  const mapPath = `${chunkFilePath}.map`;
  if (!fs.existsSync(mapPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(mapPath, "utf-8")) as {
      sources?: unknown;
    };
    if (!Array.isArray(parsed.sources)) return null;
    for (const src of parsed.sources) {
      if (typeof src !== "string") continue;
      const normalized = src.replace(/\\/g, "/");
      const match = PHONE_VIEW_PATH_PATTERN.exec(normalized);
      if (match && match[1] !== "arcade") {
        return `${match[1]}/PhoneView`;
      }
    }
  } catch {
    // Ignore malformed sourcemap
  }
  return null;
}

/**
 * Identifies whether a non-initial JS chunk belongs to an Arcade phone view
 * (excluding shared session and engine chunks). Returns the view name
 * (`<game>/PhoneView`) or `null` when the chunk is not a phone view chunk.
 */
export function detectPhoneViewChunk(
  chunkRelativePath: string,
  source: string,
  isInitial: boolean,
  options: {
    manifestMap?: ReadonlyMap<string, string>;
    knownViews?: ReadonlyArray<PhoneViewModuleInfo>;
    sourceMapView?: string | null;
  } = {}
): string | null {
  if (isInitial) return null;
  const normalizedPath = normalizeNextRelativePath(chunkRelativePath);
  if (!normalizedPath.endsWith(".js")) return null;

  const manifestView = options.manifestMap?.get(normalizedPath);
  if (manifestView) return manifestView;

  if (options.sourceMapView) return options.sourceMapView;

  const chunkNameMatch = PHONE_VIEW_CHUNK_NAME_PATTERN.exec(normalizedPath);
  if (chunkNameMatch && chunkNameMatch[1] !== "arcade") {
    return `${chunkNameMatch[1]}/PhoneView`;
  }

  const shortNameMatch = PHONE_VIEW_SHORT_NAME_PATTERN.exec(normalizedPath);
  if (shortNameMatch && shortNameMatch[1] !== "arcade") {
    return `${shortNameMatch[1]}/PhoneView`;
  }

  if (SESSION_OR_ENGINE_CHUNK_PATTERN.test(normalizedPath)) {
    return null;
  }

  const sourcePathMatch = PHONE_VIEW_PATH_PATTERN.exec(source);
  if (sourcePathMatch && sourcePathMatch[1] !== "arcade") {
    return `${sourcePathMatch[1]}/PhoneView`;
  }

  if (options.knownViews) {
    for (const view of options.knownViews) {
      if (source.includes(view.modulePath)) {
        return view.viewName;
      }
    }
  }

  return null;
}

/**
 * Resolves the gzip budget and optional phone view name for a single chunk.
 */
export function resolveChunkBudget(
  chunkRelativePath: string,
  source: string,
  isInitial: boolean,
  options: {
    manifestMap?: ReadonlyMap<string, string>;
    knownViews?: ReadonlyArray<PhoneViewModuleInfo>;
    sourceMapView?: string | null;
    maxPhoneViewChunkGzip?: number;
  } = {}
): { budget: number; phoneViewName: string | null } {
  const phoneViewName = detectPhoneViewChunk(
    chunkRelativePath,
    source,
    isInitial,
    options
  );
  if (phoneViewName) {
    return {
      budget:
        options.maxPhoneViewChunkGzip ?? DEFAULT_BUDGETS.maxPhoneViewChunkGzip,
      phoneViewName,
    };
  }
  return {
    budget: chunkGzipBudget(source, isInitial),
    phoneViewName: null,
  };
}

function normalizeNextRelativePath(relPath: string): string {
  return relPath.replace(/\\/g, "/").replace(/^\/+/, "");
}

function collectPrerenderedAppHtmlFiles(appServerDir: string): string[] {
  if (!fs.existsSync(appServerDir)) {
    return [];
  }
  const htmlFiles: string[] = [];
  const walk = (dir: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.endsWith(".html") &&
        !entry.name.startsWith("_")
      ) {
        htmlFiles.push(fullPath);
      }
    }
  };
  walk(appServerDir);
  return htmlFiles;
}

function extractHtmlInitialJsChunks(
  html: string,
  polyfillChunks: ReadonlySet<string>
): Set<string> {
  const chunks = new Set<string>();
  const scriptTagPattern = /<script\b([^>]*)>/gi;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = scriptTagPattern.exec(html)) !== null) {
    const attrs = tagMatch[1] ?? "";
    if (/\bnomodule\b/i.test(attrs)) {
      continue;
    }
    const srcMatch =
      /\bsrc=(?:"\/_next\/(static\/chunks\/[^"?\s>]+\.js)(?:\?[^"]*)?"|'\/_next\/(static\/chunks\/[^'?\s>]+\.js)(?:\?[^']*)?')/i.exec(
        attrs
      );
    const chunkPath = srcMatch?.[1] ?? srcMatch?.[2];
    if (chunkPath) {
      const normalized = normalizeNextRelativePath(chunkPath);
      if (!polyfillChunks.has(normalized)) {
        chunks.add(normalized);
      }
    }
  }
  return chunks;
}

function findSharedAppRouterHtmlChunks(
  nextDir: string,
  polyfillChunks: ReadonlySet<string>
): Set<string> {
  const appServerDir = path.join(nextDir, "server", "app");
  const htmlFiles = collectPrerenderedAppHtmlFiles(appServerDir);
  let shared: Set<string> | null = null;
  for (const htmlFile of htmlFiles) {
    const html = fs.readFileSync(htmlFile, "utf-8");
    const pageChunks = extractHtmlInitialJsChunks(html, polyfillChunks);
    if (pageChunks.size === 0) {
      continue;
    }
    if (shared === null) {
      shared = pageChunks;
    } else {
      for (const chunk of Array.from(shared)) {
        if (!pageChunks.has(chunk)) {
          shared.delete(chunk);
        }
      }
    }
  }
  return shared ?? new Set<string>();
}

/**
 * Inspects .next build output chunks and evaluates gzip sizes and budget limits.
 */
export function inspectBundleChunks(
  workspaceRoot: string,
  options: BundleBudgetOptions = {}
): BundleBudgetReport {
  const nextDir = path.join(workspaceRoot, ".next");
  const buildManifestPath = path.join(nextDir, "build-manifest.json");

  if (!fs.existsSync(nextDir) || !fs.existsSync(buildManifestPath)) {
    return {
      isBuilt: false,
      totalChunks: 0,
      totalRawBytes: 0,
      totalGzipBytes: 0,
      rootMainFilesGzipBytes: 0,
      initialSharedGzipBytes: 0,
      chunks: [],
      violations: [],
    };
  }

  let buildManifest: {
    pages?: Record<string, string[]>;
    rootMainFiles?: string[];
    polyfillFiles?: string[];
  } = {};
  try {
    buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, "utf-8"));
  } catch {
    // Malformed manifest
  }

  const chunksDir = path.join(nextDir, "static", "chunks");
  let chunks: ChunkInfo[] = [];
  const violations: string[] = [];

  if (fs.existsSync(chunksDir)) {
    const findChunksRecursively = (dir: string): string[] => {
      const files: string[] = [];
      const list = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of list) {
        const full = path.join(dir, item.name);
        if (item.isDirectory()) {
          files.push(...findChunksRecursively(full));
        } else if (item.name.endsWith(".js") || item.name.endsWith(".css")) {
          files.push(full);
        }
      }
      return files;
    };

    const chunkFiles = findChunksRecursively(chunksDir);
    const knownViews = discoverPhoneViewModules(workspaceRoot);
    const phoneViewManifestMap = loadPhoneViewManifestMap(nextDir);

    const polyfillChunks = new Set(
      (buildManifest.polyfillFiles ?? []).map(normalizeNextRelativePath)
    );
    const rootMainChunks = new Set(
      (buildManifest.rootMainFiles ?? []).map(normalizeNextRelativePath)
    );
    const appHtmlSharedChunks = findSharedAppRouterHtmlChunks(
      nextDir,
      polyfillChunks
    );
    const legacyPagesRootChunks = new Set(
      (buildManifest.pages?.["/"] ?? []).map(normalizeNextRelativePath)
    );
    const hasAppRouterInitialSources =
      rootMainChunks.size > 0 || appHtmlSharedChunks.size > 0;

    let rootMainFilesGzip = 0;
    let initialSharedGzip = 0;
    let totalRaw = 0;
    let totalGzip = 0;

    for (const file of chunkFiles) {
      const relative = path.relative(nextDir, file);
      const normalizedRelative = normalizeNextRelativePath(relative);
      const rawContent = fs.readFileSync(file);
      const rawBytes = rawContent.length;
      const gzipBytes = zlib.gzipSync(rawContent).length;

      const isRootMain = rootMainChunks.has(normalizedRelative);
      if (isRootMain) {
        rootMainFilesGzip += gzipBytes;
      }

      const isInitial = hasAppRouterInitialSources
        ? isRootMain || appHtmlSharedChunks.has(normalizedRelative)
        : legacyPagesRootChunks.has(normalizedRelative) ||
          normalizedRelative.includes("webpack-") ||
          normalizedRelative.includes("main-");

      if (isInitial) {
        initialSharedGzip += gzipBytes;
      }

      totalRaw += rawBytes;
      totalGzip += gzipBytes;

      const sourceMapView = isInitial
        ? null
        : detectPhoneViewFromSourceMap(file);
      const { budget, phoneViewName } = resolveChunkBudget(
        normalizedRelative,
        rawContent.toString("utf-8"),
        isInitial,
        {
          manifestMap: phoneViewManifestMap,
          knownViews,
          sourceMapView,
          maxPhoneViewChunkGzip: options.maxPhoneViewChunkGzip,
        }
      );

      const chunkInfo: ChunkInfo = {
        name: path.basename(file),
        relativePath: relative,
        rawBytes,
        gzipBytes,
        isInitial,
        ...(phoneViewName ? { phoneView: phoneViewName } : {}),
      };

      if (gzipBytes > budget) {
        if (phoneViewName) {
          violations.push(
            `Arcade phone view '${phoneViewName}' chunk '${path.basename(file)}' (${(gzipBytes / 1024).toFixed(1)} kB gzip) exceeds maximum phone view budget of ${(budget / 1024).toFixed(0)} kB.`
          );
        } else {
          violations.push(
            `Chunk '${path.basename(file)}' (${(gzipBytes / 1024).toFixed(1)} kB gzip) exceeds maximum chunk budget of ${(budget / 1024).toFixed(0)} kB.`
          );
        }
      }

      chunks.push(chunkInfo);
    }

    if (rootMainFilesGzip > DEFAULT_BUDGETS.maxRootMainFilesGzip) {
      violations.push(
        `App Router rootMainFiles bundle (${(rootMainFilesGzip / 1024).toFixed(1)} kB gzip) exceeds maximum rootMainFiles budget of ${(DEFAULT_BUDGETS.maxRootMainFilesGzip / 1024).toFixed(0)} kB.`
      );
    }

    if (initialSharedGzip > DEFAULT_BUDGETS.maxInitialSharedGzip) {
      violations.push(
        `Initial shared bundle (${(initialSharedGzip / 1024).toFixed(1)} kB gzip) exceeds maximum initial budget of ${(DEFAULT_BUDGETS.maxInitialSharedGzip / 1024).toFixed(0)} kB.`
      );
    }

    // Sort descending by gzip size
    chunks.sort((a, b) => b.gzipBytes - a.gzipBytes);

    if (options.filter) {
      const f = options.filter.toLowerCase();
      chunks = chunks.filter((c) => c.name.toLowerCase().includes(f));
    }

    const totalCount = chunks.length;
    if (options.limit && options.limit > 0) {
      chunks = chunks.slice(0, options.limit);
    }

    return {
      isBuilt: true,
      totalChunks: totalCount,
      totalRawBytes: totalRaw,
      totalGzipBytes: totalGzip,
      rootMainFilesGzipBytes: rootMainFilesGzip,
      initialSharedGzipBytes: initialSharedGzip,
      chunks,
      violations,
    };
  }

  return {
    isBuilt: true,
    totalChunks: 0,
    totalRawBytes: 0,
    totalGzipBytes: 0,
    rootMainFilesGzipBytes: 0,
    initialSharedGzipBytes: 0,
    chunks: [],
    violations: [],
  };
}

/**
 * Inspects the standalone Garmin engine bundle under `.next/standalone-engine/`
 * and enforces its 80 KB size ceiling.
 */
export function inspectStandaloneBundle(workspaceRoot: string): {
  exists: boolean;
  sizeBytes: number;
  violation?: string;
} {
  const targetPath = path.join(
    workspaceRoot,
    ".next",
    "standalone-engine",
    "garmin-engine.js"
  );
  if (!fs.existsSync(targetPath)) {
    return { exists: false, sizeBytes: 0 };
  }
  const stats = fs.statSync(targetPath);
  const maxBytes = 80 * 1024;
  let violation: string | undefined;
  if (stats.size > maxBytes) {
    violation = `Standalone JavaScript asset '.next/standalone-engine/garmin-engine.js' (${(stats.size / 1024).toFixed(1)} kB) exceeds maximum budget of 80.0 kB.`;
  }
  return { exists: true, sizeBytes: stats.size, violation };
}

/**
 * Diagnostic check for bundle performance budgets in doctor.ts.
 */
export function checkBundleBudgets(root: string): DiagnosticCheckResult {
  const report = inspectBundleChunks(root);
  const standaloneReport = inspectStandaloneBundle(root);

  if (standaloneReport.exists && standaloneReport.violation) {
    report.violations.push(standaloneReport.violation);
  }

  if (!report.isBuilt) {
    if (standaloneReport.violation) {
      return {
        id: "bundle-performance-budgets",
        name: "Production Bundle & Chunk Performance Budgets",
        category: "quality",
        status: "fail",
        message: `Standalone JS artifact exceeded defined 80KB size budget.`,
        details: [standaloneReport.violation],
      };
    }
    return {
      id: "bundle-performance-budgets",
      name: "Production Bundle & Chunk Performance Budgets",
      category: "quality",
      status: "pass",
      message:
        "No production build artifacts found (.next). Budget assertion active upon build.",
    };
  }

  if (report.violations.length > 0) {
    return {
      id: "bundle-performance-budgets",
      name: "Production Bundle & Chunk Performance Budgets",
      category: "quality",
      status: "fail",
      message: `${report.violations.length} bundle chunk(s) exceeded defined performance budgets.`,
      details: report.violations,
      remediation: {
        id: "bundle-optimize",
        title: "Analyze bundle chunks and split heavy modules",
        command: "npm run dx analyze",
        autoFixable: false,
        scope: "performance",
      },
    };
  }

  return {
    id: "bundle-performance-budgets",
    name: "Production Bundle & Chunk Performance Budgets",
    category: "quality",
    status: "pass",
    message: `All ${report.totalChunks} production chunks comply with performance budgets (Total Gzip: ${(report.totalGzipBytes / 1024).toFixed(1)} kB).`,
  };
}

/**
 * Renders Bundle Budget Report adhering to Document-Driven CLI Output (design-cli-output)
 */
export function printBundleReport(
  report: BundleBudgetReport,
  options: BundleBudgetOptions = {}
): void {
  console.log(
    formatHeader(
      "DX BUNDLE ANALYZER — Production Chunk Guard",
      ".next/static/chunks • Gzip Performance Budgets"
    )
  );

  if (!report.isBuilt) {
    console.log(`### No Production Build Artifacts Found\n`);
    console.log(
      `To generate production chunks and evaluate performance budgets, run a production build:`
    );
    console.log(`\n  ${colors.brightGreen}npm run build${colors.reset}\n`);
    return;
  }

  console.log(
    `### Production Chunk Inventory · ${report.totalChunks} chunks · ${(report.totalGzipBytes / 1024).toFixed(1)} kB total gzip\n`
  );

  for (const chunk of report.chunks) {
    const nameCol =
      chunk.name.length > 40 ? chunk.name.slice(0, 37) + "..." : chunk.name;
    const rawKb = `${(chunk.rawBytes / 1024).toFixed(1)} kB raw`.padStart(13);
    const gzipKb = `${(chunk.gzipBytes / 1024).toFixed(1)} kB gzip`.padStart(
      15
    );
    const initBadge = chunk.isInitial
      ? `${colors.magenta}initial${colors.reset}`
      : `${colors.gray}async${colors.reset}`;

    console.log(
      `  ${colors.bold}${nameCol.padEnd(42)}${colors.reset} ${colors.cyan}${rawKb}${colors.reset} · ${colors.green}${gzipKb}${colors.reset} · ${initBadge}`
    );
  }

  if (options.limit && report.totalChunks > options.limit) {
    console.log(
      `  ${colors.gray}... and ${report.totalChunks - options.limit} more chunks (use --limit to expand)${colors.reset}`
    );
  }
  console.log("");

  if (report.violations.length > 0) {
    console.log(`### What's Actionable · Performance Budget Violations\n`);
    for (const v of report.violations) {
      console.log(`  ${colors.brightRed}✖ ${v}${colors.reset}`);
    }
    console.log(`\nTo remediate chunk budget violations:`);
    console.log(
      `1. Move heavy third-party libraries (e.g. three.js, jspdf) to dynamic imports (\`next/dynamic\`).`
    );
    console.log(`2. Audit shared component dependencies in package.json.`);
    console.log(`\n  ${colors.brightGreen}npm run quality${colors.reset}\n`);
  } else {
    console.log(`### All Performance Budgets Satisfied\n`);
    console.log(
      `Initial shared bundle (${(report.initialSharedGzipBytes / 1024).toFixed(1)} kB) is within ${(DEFAULT_BUDGETS.maxInitialSharedGzip / 1024).toFixed(0)} kB budget.`
    );
    console.log(`All individual chunk sizes comply with production SLAs.\n`);
  }

  console.log(`##### Metadata`);
  console.log(
    `*Initial Shared Gzip: ${(report.initialSharedGzipBytes / 1024).toFixed(1)} kB · Max Chunk Budget: ${(DEFAULT_BUDGETS.maxSingleChunkGzip / 1024).toFixed(0)} kB*`
  );
}
