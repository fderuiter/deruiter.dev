import fs from "fs";
import path from "path";
import ts from "typescript";
import type { DiagnosticCheckResult } from "./doctor";
import {
  DEAD_CODE_INTERNAL_EXPORT_BASELINE,
  DEAD_CODE_INTERNAL_EXPORT_CEILING,
} from "./dead-code-baseline";
import { colors, formatHeader } from "./utils";
import { shouldSkipWorkspaceDirectory } from "./workspace-config";

export interface ExportItem {
  name: string;
  kind:
    "function" | "const" | "type" | "interface" | "class" | "enum" | "default";
  filePath: string;
  line: number;
}

export interface DeadCodeReport {
  totalScannedFiles: number;
  totalExports: number;
  totalUnusedExports: number;
  totalOrphanedFiles: number;
  unusedExports: ExportItem[];
  orphanedFiles: string[];
  staleBaselineEntries?: string[];
  baselineCount?: number;
  baselineCeiling?: number;
}

export interface DeadCodeScanOptions {
  limit?: number;
  filter?: string;
  baseline?: readonly string[];
  baselineCeiling?: number;
}

function findSourceFiles(
  workspaceRoot: string,
  dir: string,
  extensions: string[] = [".ts", ".tsx"]
): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        !shouldSkipWorkspaceDirectory(workspaceRoot, fullPath) &&
        ![
          "node_modules",
          ".git",
          ".next",
          "dist",
          "coverage",
          ".agents",
          ".claude",
          "scratch",
          "tmp",
        ].includes(entry.name)
      ) {
        results.push(...findSourceFiles(workspaceRoot, fullPath, extensions));
      }
    } else if (
      extensions.includes(path.extname(entry.name)) &&
      !entry.name.endsWith(".d.ts")
    ) {
      results.push(fullPath);
    }
  }

  return results;
}

/**
 * Checks if a file is an entrypoint by framework convention.
 */
function isConventionEntrypoint(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const base = path.basename(normalized);

  // Next.js App Router convention files
  if (
    [
      "page.tsx",
      "layout.tsx",
      "route.ts",
      "loading.tsx",
      "error.tsx",
      "not-found.tsx",
      "sitemap.ts",
      "robots.ts",
      "manifest.ts",
      "opengraph-image.tsx",
      "twitter-image.tsx",
      "icon.tsx",
      "apple-icon.tsx",
      "instrumentation.ts",
      "middleware.ts",
      "proxy.ts",
      "global-error.tsx",
      "template.tsx",
      "default.tsx",
    ].includes(base)
  ) {
    return true;
  }

  // Scripts, configs, tests, seeds, setup files
  if (
    normalized.includes("/scripts/") ||
    normalized.includes("/__tests__/") ||
    normalized.includes("/prisma/") ||
    base.includes(".config.") ||
    base.startsWith("sentry.") ||
    base === "vitest.setup.ts"
  ) {
    return true;
  }

  return false;
}

/**
 * Checks if a file is a declaration-only type contract module (`types/`).
 */
function isTypeContractFile(filePath: string, workspaceRoot?: string): boolean {
  const normalized = workspaceRoot
    ? path.relative(workspaceRoot, filePath).replace(/\\/g, "/")
    : filePath.replace(/\\/g, "/");
  return normalized.startsWith("types/") || normalized.includes("/types/");
}

/**
 * Checks if a file is an intentional TypeDoc barrel entrypoint (`lib/*\/index.ts`)
 * as configured in `typedoc.json`.
 */
function isBarrelEntrypoint(filePath: string, workspaceRoot?: string): boolean {
  const normalized = workspaceRoot
    ? path.relative(workspaceRoot, filePath).replace(/\\/g, "/")
    : filePath.replace(/\\/g, "/");
  return /(?:^|\/)lib\/[^/]+\/index\.tsx?$/.test(normalized);
}

/**
 * Checks if a file resides under `lib/` or `hooks/`.
 */
function isLibOrHooksFile(filePath: string, workspaceRoot?: string): boolean {
  const normalized = workspaceRoot
    ? path.relative(workspaceRoot, filePath).replace(/\\/g, "/")
    : filePath.replace(/\\/g, "/");
  return (
    normalized.startsWith("lib/") ||
    normalized.startsWith("hooks/") ||
    normalized.includes("/lib/") ||
    normalized.includes("/hooks/")
  );
}

function isDeadCodeBaselineFile(
  filePath: string,
  workspaceRoot?: string
): boolean {
  const normalized = workspaceRoot
    ? path.relative(workspaceRoot, filePath).replace(/\\/g, "/")
    : filePath.replace(/\\/g, "/");
  return (
    normalized === "lib/dx/dead-code-baseline.ts" ||
    normalized.endsWith("/lib/dx/dead-code-baseline.ts")
  );
}

const NOT_SEEN = Symbol("NOT_SEEN");
const MULTIPLE_FILES = Symbol("MULTIPLE_FILES");
type ReferenceState = string | typeof NOT_SEEN | typeof MULTIPLE_FILES;

function buildReferenceIndexes(
  fileContents: Map<string, string>,
  workspaceRoot: string,
  wantedIdentifiers: ReadonlySet<string>,
  wantedKebabs: ReadonlySet<string>
): {
  identifierIndex: Map<string, ReferenceState>;
  kebabIndex: Map<string, ReferenceState>;
} {
  const identifierIndex = new Map<string, ReferenceState>();
  for (const token of wantedIdentifiers) {
    identifierIndex.set(token, NOT_SEEN);
  }

  const kebabIndex = new Map<string, ReferenceState>();
  for (const token of wantedKebabs) {
    kebabIndex.set(token, NOT_SEEN);
  }

  const tokenRegex = /[A-Za-z0-9_$]+/g;
  const kebabRegex = /[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)+/g;
  const hasWantedIdentifiers = identifierIndex.size > 0;
  const hasWantedKebabs = kebabIndex.size > 0;

  for (const [filePath, content] of fileContents.entries()) {
    // Do not let the baseline allowlist file count as a reference to the symbols it lists.
    if (isDeadCodeBaselineFile(filePath, workspaceRoot)) {
      continue;
    }

    if (hasWantedIdentifiers) {
      const tokens = content.match(tokenRegex);
      if (tokens) {
        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i];
          const existing = identifierIndex.get(token);
          if (
            existing !== undefined &&
            existing !== filePath &&
            existing !== MULTIPLE_FILES
          ) {
            identifierIndex.set(
              token,
              existing === NOT_SEEN ? filePath : MULTIPLE_FILES
            );
          }
        }
      }
    }

    if (hasWantedKebabs && content.includes("-")) {
      const kebabs = content.match(kebabRegex);
      if (kebabs) {
        for (let i = 0; i < kebabs.length; i++) {
          const token = kebabs[i];
          const existing = kebabIndex.get(token);
          if (
            existing !== undefined &&
            existing !== filePath &&
            existing !== MULTIPLE_FILES
          ) {
            kebabIndex.set(
              token,
              existing === NOT_SEEN ? filePath : MULTIPLE_FILES
            );
          }
        }
      }
    }
  }

  return { identifierIndex, kebabIndex };
}

function isTokenReferencedElsewhere(
  index: Map<string, ReferenceState>,
  token: string,
  selfFilePath: string
): boolean {
  const ref = index.get(token);
  return (
    ref === MULTIPLE_FILES ||
    (ref !== undefined && ref !== NOT_SEEN && ref !== selfFilePath)
  );
}

function isRuntimeExport(item: ExportItem): boolean {
  return item.kind !== "type" && item.kind !== "interface";
}

function formatBaselineKey(workspaceRoot: string, item: ExportItem): string {
  const relPath = path
    .relative(workspaceRoot, item.filePath)
    .replace(/\\/g, "/");
  return `${relPath}:${item.name}`;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const modifiers = ts.getModifiers(node);
  return Boolean(modifiers?.some((mod) => mod.kind === kind));
}

function getLineNumber(sourceFile: ts.SourceFile, node: ts.Node): number {
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  );
}

function collectBindingIdentifiers(
  name: ts.BindingName,
  out: ts.Identifier[]
): void {
  if (ts.isIdentifier(name)) {
    out.push(name);
    return;
  }
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) {
      collectBindingIdentifiers(element.name, out);
    }
  }
}

function getScriptKind(filePath: string): ts.ScriptKind {
  if (filePath.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (filePath.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.(?:js|mjs|cjs)$/.test(filePath)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/**
 * Extract top-level exported symbols from TypeScript/TSX code using the
 * TypeScript compiler AST (`ts.createSourceFile`), ignoring template/string
 * literals and comments.
 */
export function extractExports(
  filePath: string,
  content: string
): ExportItem[] {
  if (!content.includes("export")) {
    return [];
  }

  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    false,
    getScriptKind(filePath)
  );

  // Map top-level local declarations to their kind so `export { foo }` resolves accurately.
  const localKinds = new Map<string, ExportItem["kind"]>();
  for (const stmt of sourceFile.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      localKinds.set(stmt.name.text, "function");
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        const ids: ts.Identifier[] = [];
        collectBindingIdentifiers(decl.name, ids);
        for (const id of ids) {
          localKinds.set(id.text, "const");
        }
      }
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      localKinds.set(stmt.name.text, "type");
    } else if (ts.isInterfaceDeclaration(stmt)) {
      localKinds.set(stmt.name.text, "interface");
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      localKinds.set(stmt.name.text, "class");
    } else if (ts.isEnumDeclaration(stmt)) {
      localKinds.set(stmt.name.text, "enum");
    }
  }

  const exports: ExportItem[] = [];
  const seen = new Set<string>();
  const pushExport = (item: ExportItem): void => {
    const key = `${item.name}:${item.kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    exports.push(item);
  };

  for (const stmt of sourceFile.statements) {
    // `export default expr;`
    if (ts.isExportAssignment(stmt)) {
      if (!stmt.isExportEquals) {
        pushExport({
          name: "default",
          kind: "default",
          filePath,
          line: getLineNumber(sourceFile, stmt),
        });
      }
      continue;
    }

    // Local `export { a, b as c }` (skip re-exports with `from "..."`)
    if (ts.isExportDeclaration(stmt)) {
      if (
        !stmt.moduleSpecifier &&
        stmt.exportClause &&
        ts.isNamedExports(stmt.exportClause)
      ) {
        for (const specifier of stmt.exportClause.elements) {
          const exportedName = specifier.name.text;
          const localName = specifier.propertyName?.text ?? exportedName;
          const kind: ExportItem["kind"] =
            exportedName === "default"
              ? "default"
              : stmt.isTypeOnly || specifier.isTypeOnly
                ? "type"
                : (localKinds.get(localName) ?? "const");
          pushExport({
            name: exportedName,
            kind,
            filePath,
            line: getLineNumber(sourceFile, specifier),
          });
        }
      }
      continue;
    }

    if (!hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) {
      continue;
    }

    // `export default function ...` / `export default class ...`
    if (hasModifier(stmt, ts.SyntaxKind.DefaultKeyword)) {
      pushExport({
        name: "default",
        kind: "default",
        filePath,
        line: getLineNumber(sourceFile, stmt),
      });
      continue;
    }

    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      pushExport({
        name: stmt.name.text,
        kind: "function",
        filePath,
        line: getLineNumber(sourceFile, stmt),
      });
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        const ids: ts.Identifier[] = [];
        collectBindingIdentifiers(decl.name, ids);
        for (const id of ids) {
          pushExport({
            name: id.text,
            kind: "const",
            filePath,
            line: getLineNumber(sourceFile, id),
          });
        }
      }
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      pushExport({
        name: stmt.name.text,
        kind: "type",
        filePath,
        line: getLineNumber(sourceFile, stmt),
      });
    } else if (ts.isInterfaceDeclaration(stmt)) {
      pushExport({
        name: stmt.name.text,
        kind: "interface",
        filePath,
        line: getLineNumber(sourceFile, stmt),
      });
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      pushExport({
        name: stmt.name.text,
        kind: "class",
        filePath,
        line: getLineNumber(sourceFile, stmt),
      });
    } else if (ts.isEnumDeclaration(stmt)) {
      pushExport({
        name: stmt.name.text,
        kind: "enum",
        filePath,
        line: getLineNumber(sourceFile, stmt),
      });
    }
  }

  return exports;
}

function resolveBaselineConfig(
  workspaceRoot: string,
  options: DeadCodeScanOptions
): { entries: readonly string[]; ceiling: number } {
  if (options.baseline !== undefined) {
    return {
      entries: options.baseline,
      ceiling: options.baselineCeiling ?? options.baseline.length,
    };
  }

  const repoBaselinePath = path.join(
    workspaceRoot,
    "lib",
    "dx",
    "dead-code-baseline.ts"
  );
  if (fs.existsSync(repoBaselinePath)) {
    return {
      entries: DEAD_CODE_INTERNAL_EXPORT_BASELINE,
      ceiling: options.baselineCeiling ?? DEAD_CODE_INTERNAL_EXPORT_CEILING,
    };
  }

  return {
    entries: [],
    ceiling: options.baselineCeiling ?? 0,
  };
}

/**
 * Scans the workspace for dead code and unreferenced exports.
 */
export function scanDeadCode(
  workspaceRoot: string,
  options: DeadCodeScanOptions = {}
): DeadCodeReport {
  const scanDirs = [
    "app",
    "components",
    "lib",
    "hooks",
    "types",
    "scripts",
    "__tests__",
  ];
  const allSourceFiles: string[] = [];

  for (const dir of scanDirs) {
    const fullDir = path.join(workspaceRoot, dir);
    allSourceFiles.push(...findSourceFiles(workspaceRoot, fullDir));
  }

  // Load all file contents into memory for fast matching
  const fileContents = new Map<string, string>();
  for (const f of allSourceFiles) {
    fileContents.set(f, fs.readFileSync(f, "utf-8"));
  }

  const allExports: ExportItem[] = [];
  const targetFilesToAnalyze = allSourceFiles.filter(
    (f) => !isConventionEntrypoint(f)
  );

  for (const f of targetFilesToAnalyze) {
    const content = fileContents.get(f) || "";
    const fileExports = extractExports(f, content);
    allExports.push(...fileExports);
  }

  const { entries: baselineEntries, ceiling: baselineCeiling } =
    resolveBaselineConfig(workspaceRoot, options);
  const baselineSet = new Set(baselineEntries);
  const matchedBaselineEntries = new Set<string>();

  const wantedIdentifiers = new Set<string>();
  const wantedKebabs = new Set<string>();
  const identifierPattern = /^[A-Za-z0-9_]+$/;
  const exportIdentifierPattern = /^[A-Za-z0-9_$]+$/;
  const kebabPattern = /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)+$/;

  for (const f of targetFilesToAnalyze) {
    if (
      isTypeContractFile(f, workspaceRoot) ||
      isBarrelEntrypoint(f, workspaceRoot)
    ) {
      continue;
    }
    const baseName = path.basename(f).replace(/\.[^/.]+$/, "");
    if (identifierPattern.test(baseName)) {
      wantedIdentifiers.add(baseName);
    } else if (kebabPattern.test(baseName)) {
      wantedKebabs.add(baseName);
    }
  }

  for (const exp of allExports) {
    if (
      isTypeContractFile(exp.filePath, workspaceRoot) ||
      isBarrelEntrypoint(exp.filePath, workspaceRoot)
    ) {
      continue;
    }
    if (
      isLibOrHooksFile(exp.filePath, workspaceRoot) &&
      !isRuntimeExport(exp)
    ) {
      continue;
    }
    if (exp.name === "default") {
      continue;
    }
    if (exportIdentifierPattern.test(exp.name)) {
      wantedIdentifiers.add(exp.name);
    }
  }

  const { identifierIndex, kebabIndex } = buildReferenceIndexes(
    fileContents,
    workspaceRoot,
    wantedIdentifiers,
    wantedKebabs
  );

  const isFileNameReferencedElsewhere = (
    filePath: string,
    baseName: string,
    fullBaseName: string
  ): boolean => {
    if (
      /^[A-Za-z0-9_]+$/.test(baseName) &&
      isTokenReferencedElsewhere(identifierIndex, baseName, filePath)
    ) {
      return true;
    }
    if (
      /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)+$/.test(baseName) &&
      isTokenReferencedElsewhere(kebabIndex, baseName, filePath)
    ) {
      return true;
    }
    for (const [otherFile, content] of fileContents.entries()) {
      if (
        otherFile === filePath ||
        isDeadCodeBaselineFile(otherFile, workspaceRoot)
      ) {
        continue;
      }
      if (content.includes(baseName) || content.includes(fullBaseName)) {
        return true;
      }
    }
    return false;
  };

  let unusedExports: ExportItem[] = [];
  let orphanedFiles: string[] = [];

  // 1. Check for orphaned non-entrypoint files (never imported or referenced)
  for (const f of targetFilesToAnalyze) {
    if (
      isTypeContractFile(f, workspaceRoot) ||
      isBarrelEntrypoint(f, workspaceRoot)
    ) {
      continue;
    }

    const fullBaseName = path.basename(f);
    const baseName = fullBaseName.replace(/\.[^/.]+$/, "");
    if (!isFileNameReferencedElsewhere(f, baseName, fullBaseName)) {
      orphanedFiles.push(f);
    }
  }

  // 2. Check for unused exports across app/, components/, lib/, and hooks/
  for (const exp of allExports) {
    if (
      isTypeContractFile(exp.filePath, workspaceRoot) ||
      isBarrelEntrypoint(exp.filePath, workspaceRoot)
    ) {
      continue;
    }

    const inLibOrHooks = isLibOrHooksFile(exp.filePath, workspaceRoot);
    if (inLibOrHooks && !isRuntimeExport(exp)) {
      continue;
    }

    if (exp.name === "default") {
      const fullBaseName = path.basename(exp.filePath);
      const baseName = fullBaseName.replace(/\.[^/.]+$/, "");
      if (
        !isFileNameReferencedElsewhere(exp.filePath, baseName, fullBaseName)
      ) {
        const key = formatBaselineKey(workspaceRoot, exp);
        if (inLibOrHooks && baselineSet.has(key)) {
          matchedBaselineEntries.add(key);
        } else {
          unusedExports.push(exp);
        }
      }
      continue;
    }

    let referenced = false;
    if (/^[A-Za-z0-9_$]+$/.test(exp.name)) {
      referenced = isTokenReferencedElsewhere(
        identifierIndex,
        exp.name,
        exp.filePath
      );
    } else {
      for (const [f, content] of fileContents.entries()) {
        if (f === exp.filePath || isDeadCodeBaselineFile(f, workspaceRoot)) {
          continue;
        }
        if (content.includes(exp.name)) {
          referenced = true;
          break;
        }
      }
    }

    if (!referenced) {
      const key = formatBaselineKey(workspaceRoot, exp);
      if (inLibOrHooks && baselineSet.has(key)) {
        matchedBaselineEntries.add(key);
      } else {
        unusedExports.push(exp);
      }
    }
  }

  const staleBaselineEntries = baselineEntries.filter(
    (entry) => !matchedBaselineEntries.has(entry)
  );

  // Apply filter if specified
  if (options.filter) {
    const filterLower = options.filter.toLowerCase();
    unusedExports = unusedExports.filter(
      (u) =>
        u.name.toLowerCase().includes(filterLower) ||
        u.filePath.toLowerCase().includes(filterLower)
    );
    orphanedFiles = orphanedFiles.filter((o) =>
      o.toLowerCase().includes(filterLower)
    );
  }

  const totalUnusedExports = unusedExports.length;
  const totalOrphanedFiles = orphanedFiles.length;

  // Apply limit if specified (Axis 4: Context Window Discipline)
  if (options.limit && options.limit > 0) {
    unusedExports = unusedExports.slice(0, options.limit);
    orphanedFiles = orphanedFiles.slice(0, options.limit);
  }

  return {
    totalScannedFiles: allSourceFiles.length,
    totalExports: allExports.length,
    totalUnusedExports,
    totalOrphanedFiles,
    unusedExports,
    orphanedFiles,
    ...(staleBaselineEntries.length > 0 ? { staleBaselineEntries } : {}),
    ...(baselineEntries.length > 0 || baselineCeiling > 0
      ? { baselineCount: baselineEntries.length, baselineCeiling }
      : {}),
  };
}

/**
 * Diagnostic check for Dead Code & Unused Exports in doctor.ts.
 */
export function checkDeadCode(
  root: string,
  options: DeadCodeScanOptions = {}
): DiagnosticCheckResult {
  const report = scanDeadCode(root, options);
  const staleEntries = report.staleBaselineEntries ?? [];
  const baselineCount = report.baselineCount ?? 0;
  const baselineCeiling = report.baselineCeiling ?? baselineCount;
  const ceilingExceeded = baselineCount > baselineCeiling;
  const issues = [...report.unusedExports, ...report.orphanedFiles];

  if (staleEntries.length > 0 || ceilingExceeded) {
    const details: string[] = [];

    if (ceilingExceeded) {
      details.push(
        `Baseline count (${baselineCount}) exceeds DEAD_CODE_INTERNAL_EXPORT_CEILING (${baselineCeiling}). Remove exports instead of raising the baseline.`
      );
    }

    for (const stale of staleEntries.slice(0, 10)) {
      details.push(`[stale baseline] ${stale}`);
    }
    if (staleEntries.length > 10) {
      details.push(`... and ${staleEntries.length - 10} more stale entries`);
    }

    for (const u of report.unusedExports.slice(0, 5)) {
      const relPath = path.relative(root, u.filePath);
      details.push(`${relPath}:${u.line} - [${u.kind}] ${u.name}`);
    }

    return {
      id: "dead-code-scanner",
      name: "Dead Code & Unused Export Scanner",
      category: "quality",
      status: "fail",
      message: ceilingExceeded
        ? `Dead-code baseline (${baselineCount}) exceeds ceiling (${baselineCeiling}).`
        : `Found ${staleEntries.length} stale dead-code baseline entry(ies) that must be removed to ratchet down the ceiling.`,
      details,
      remediation: {
        id: "dead-code-review",
        title: "Remove stale baseline entries and lower the baseline ceiling",
        command: "npm run dx dead-code",
        autoFixable: false,
        scope: "quality",
      },
    };
  }

  if (issues.length > 0) {
    const details: string[] = [];

    for (const u of report.unusedExports.slice(0, 10)) {
      const relPath = path.relative(root, u.filePath);
      details.push(`${relPath}:${u.line} - [${u.kind}] ${u.name}`);
    }

    for (const orphan of report.orphanedFiles.slice(0, 5)) {
      const relPath = path.relative(root, orphan);
      details.push(`[orphaned file] ${relPath}`);
    }

    if (issues.length > 10) {
      details.push(`... and ${issues.length - 10} more`);
    }

    return {
      id: "dead-code-scanner",
      name: "Dead Code & Unused Export Scanner",
      category: "quality",
      status: "warn",
      message: `Found ${report.totalUnusedExports} unreferenced export(s) and ${report.totalOrphanedFiles} orphaned file(s) across ${report.totalScannedFiles} source files.`,
      details,
      remediation: {
        id: "dead-code-review",
        title: "Review unused exports and orphaned files",
        command: "npm run dx dead-code",
        autoFixable: false,
        scope: "quality",
      },
    };
  }

  const baselineNote =
    baselineCount > 0
      ? ` (${baselineCount}/${baselineCeiling} tracked legacy internal exports baselined)`
      : "";

  return {
    id: "dead-code-scanner",
    name: "Dead Code & Unused Export Scanner",
    category: "quality",
    status: "pass",
    message: `All ${report.totalExports} analyzed exports across ${report.totalScannedFiles} files are active and referenced${baselineNote}.`,
  };
}

/**
 * Renders Dead Code Report adhering to Document-Driven CLI Output (design-cli-output)
 */
export function printDeadCodeDocument(
  report: DeadCodeReport,
  workspaceRoot: string,
  options: DeadCodeScanOptions = {}
): void {
  console.log(
    formatHeader(
      "DX DEAD CODE — AST & Export Scanner",
      "Static AST & Cross-Workspace Reference Analyzer"
    )
  );

  console.log(
    `### Scan Overview · ${report.totalScannedFiles} files scanned · ${report.totalExports} exports analyzed\n`
  );

  const staleEntries = report.staleBaselineEntries ?? [];

  if (
    report.totalUnusedExports === 0 &&
    report.totalOrphanedFiles === 0 &&
    staleEntries.length === 0
  ) {
    console.log(`### Codebase is Pristine\n`);
    console.log(
      `No orphaned files or unreferenced exports detected across ${report.totalScannedFiles} source files.`
    );
    if (report.baselineCount !== undefined && report.baselineCount > 0) {
      console.log(
        `Tracked legacy internal export baseline: ${report.baselineCount}/${report.baselineCeiling ?? report.baselineCount}.`
      );
    }
    console.log(`Next step: inspect production bundle performance:`);
    console.log(`\n  ${colors.brightGreen}npm run dx analyze${colors.reset}\n`);
    return;
  }

  if (report.unusedExports.length > 0) {
    console.log(
      `### Unreferenced Export Footprint · ${report.totalUnusedExports} item(s)`
    );
    for (const u of report.unusedExports) {
      const relPath = path.relative(workspaceRoot, u.filePath);
      const nameCol = u.name.padEnd(28);
      const kindCol = `[${u.kind}]`.padEnd(12);
      console.log(
        `  ${colors.bold}${nameCol}${colors.reset} ${colors.cyan}${kindCol}${colors.reset} · ${colors.dim}${relPath}:${u.line}${colors.reset}`
      );
    }
    if (options.limit && report.totalUnusedExports > options.limit) {
      console.log(
        `  ${colors.gray}... and ${report.totalUnusedExports - options.limit} more export(s) (use --limit to expand)${colors.reset}`
      );
    }
    console.log("");
  }

  if (report.orphanedFiles.length > 0) {
    console.log(
      `### Orphaned Source Files · ${report.totalOrphanedFiles} file(s)`
    );
    for (const f of report.orphanedFiles) {
      const relPath = path.relative(workspaceRoot, f);
      console.log(`  ${colors.yellow}• ${relPath}${colors.reset}`);
    }
    console.log("");
  }

  if (staleEntries.length > 0) {
    console.log(`### Stale Baseline Entries · ${staleEntries.length} item(s)`);
    for (const entry of staleEntries) {
      console.log(`  ${colors.yellow}• ${entry}${colors.reset}`);
    }
    console.log("");
  }

  console.log(`### What's Actionable\n`);
  console.log(`To resolve dead code:`);
  console.log(
    `1. Remove unused exports or private helpers from app/, components/, lib/, or hooks/`
  );
  console.log(
    `2. Remove stale entries from lib/dx/dead-code-baseline.ts and lower DEAD_CODE_INTERNAL_EXPORT_CEILING`
  );
  console.log(`\n  ${colors.brightGreen}npm run quality${colors.reset}\n`);

  console.log(`##### Metadata`);
  console.log(
    `*Total Exports: ${report.totalExports} · Unused: ${report.totalUnusedExports} · Orphaned Files: ${report.totalOrphanedFiles}*`
  );
}
