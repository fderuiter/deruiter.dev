import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import ts from "typescript";

/** Relative path to the committed CI inputs manifest. */
export const CI_INPUTS_MANIFEST_RELATIVE_PATH =
  "config/ci-inputs.generated.json";

/** Relative path to the frozen CDISC CORE Python constraints file. */
export const STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH =
  "scripts/study-data-core-constraints.txt";

/** Relative path to the generated pip manifest for Dependabot and Dependency Graph. */
export const PYTHON_REQUIREMENTS_RELATIVE_PATH = "scripts/requirements.txt";

/** Relative path to the hash-pinned pip-audit lockfile. */
export const PIP_AUDIT_REQUIREMENTS_RELATIVE_PATH =
  "scripts/pip-audit-requirements.txt";

/** Relative path to the pinned R CRAN lockfile audited against OSV. */
export const R_RENV_LOCKFILE_RELATIVE_PATH = "scripts/r/renv.lock";

/** Entrypoint script for CDISC CORE validation and findings recording. */
export const STUDY_DATA_CORE_ENTRYPOINT = "scripts/study-data-core.ts";

/** Entrypoint scripts for dependency, license, override, and security auditing. */
export const SECURITY_AUDIT_ENTRYPOINTS = [
  "scripts/deps-fix.ts",
  "scripts/license-audit.ts",
  "scripts/overrides-audit.ts",
  "scripts/r-renv-audit.ts",
  "scripts/security-audit.ts",
  "scripts/triage-security-issue.ts",
] as const;

/** Static non-module inputs that require running live security audits on a PR. */
export const STATIC_SECURITY_AUDIT_INPUTS = [
  ".github/dependabot.yml",
  ".github/workflows/ci.yml",
  ".github/workflows/neon-backup.yml",
  ".github/workflows/scheduled-security-audit.yml",
  ".github/workflows/study-data-core.yml",
  "SECURITY.md",
  "config/license-policy.json",
  "config/license-policy.schema.json",
  "config/security-audit-ignore.json",
  "infra/docker/postgres/Dockerfile",
  "package-lock.json",
  "package.json",
  "scripts/ci-run-policy.mjs",
  PIP_AUDIT_REQUIREMENTS_RELATIVE_PATH,
  PYTHON_REQUIREMENTS_RELATIVE_PATH,
  R_RENV_LOCKFILE_RELATIVE_PATH,
  STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH,
] as const;

/** Entrypoint scripts for R lockfile validation and Python/R randomization parity. */
export const RANDOMIZATION_PARITY_ENTRYPOINTS = [
  "scripts/r-renv-audit.ts",
  "scripts/randomization-code-parity.ts",
] as const;

/** Static non-module inputs that require running randomization code parity on a PR. */
export const STATIC_RANDOMIZATION_PARITY_INPUTS = [
  ".github/workflows/ci.yml",
  CI_INPUTS_MANIFEST_RELATIVE_PATH,
  "package-lock.json",
  "package.json",
  "scripts/ci-run-policy.mjs",
  R_RENV_LOCKFILE_RELATIVE_PATH,
] as const;

/** Directory prefixes whose any added or modified file triggers randomization code parity. */
export const RANDOMIZATION_PARITY_PREFIXES = [
  "lib/randomization/",
  "scripts/r/",
] as const;

/** Package directories under `lib/` collapsed to `<dir>/**` in `study-data-core.yml`. */
const COLLAPSED_STUDY_DATA_PACKAGES = [
  "lib/clinical-standards",
  "lib/crf",
  "lib/randomization",
  "lib/study-data",
  "lib/utils",
] as const;

/** Base Next.js build input globs hashed by CI webpack cache keys. */
const BASE_NEXTJS_BUILD_GLOBS = [
  "app/**",
  "assets/**",
  "components/**",
  "hooks/**",
  "lib/**",
  "prisma/**",
  "public/**",
  "types/**",
  "*.config.*",
  "instrumentation*.ts",
  "openapi.json",
  "package.json",
  "proxy.ts",
  "tsconfig.json",
  "typedoc.json",
] as const;

/** Engine or component path tokens per arcade game slug beyond slug/route defaults. */
const EXTRA_GAME_TOKENS_BY_SLUG: Readonly<Record<string, readonly string[]>> = {
  "clinical-chaos": ["clinical-?(?:trial-)?chaos"],
  "for-better-or-bulk": ["for-?better-?or-?bulk"],
  "garmin-watch": ["garmin-?watch", "^lib/garmin[-/]"],
  "laser-loon": ["laser-?loon"],
  "meme-vault": ["meme-vault", "^lib/meme-"],
  "patty-drive-thru": ["patty-?drive-?thru"],
  "protocol-drift": ["protocol-?drift", "pipeline-simulator"],
  "quasi-puzzler": ["quasi-?perfect", "quasi-puzzler"],
  "retro-labyrinth": ["retro-?labyrinth", "RetroLabyrinth", "^lib/dungeon/"],
  "study-director": ["study-?director"],
  "trial-and-error": ["trial-and-error"],
  "working-with-duck": ["working-?with-?duck"],
};

interface ParsedArcadeRegistryGame {
  readonly slug: string;
  readonly name: string;
  readonly route: string;
}

/** One arcade game's generated grep rule in `config/ci-inputs.generated.json`. */
export interface GeneratedArcadeGameRule {
  readonly slug: string;
  readonly name: string;
  readonly route: string;
  readonly pattern: string;
  readonly flags: string;
  readonly specFiles: readonly string[];
  readonly helperFiles: readonly string[];
}

/** One shared device-suite selection rule in `config/ci-inputs.generated.json`. */
export interface GeneratedDeviceSuiteRule {
  readonly id: string;
  readonly grepTitles: readonly string[];
  readonly pattern: string;
  readonly flags: string;
}

/** Discovered Playwright device spec metadata and selection rules. */
export interface GeneratedArcadeDeviceInputs {
  readonly tabletTestMatch: readonly string[];
  readonly phoneTestMatch: readonly string[];
  readonly specFiles: readonly string[];
  readonly discoveredTitles: readonly string[];
  readonly unmappedSpecTitles: readonly string[];
  readonly kitTitles: readonly string[];
  readonly standbyTitle: string;
  readonly siteChromeTitle: string;
  readonly suiteRules: readonly GeneratedDeviceSuiteRule[];
  readonly games: readonly GeneratedArcadeGameRule[];
}

/** Complete deterministic CI inputs manifest written to `config/ci-inputs.generated.json`. */
export interface CiInputsManifest {
  readonly schemaVersion: 1;
  readonly studyDataCore: {
    readonly entrypoint: string;
    readonly transitiveModules: readonly string[];
    readonly workflowPaths: readonly string[];
    readonly scopePattern: string;
  };
  readonly securityAudit: {
    readonly entrypoints: readonly string[];
    readonly transitiveModules: readonly string[];
    readonly inputs: readonly string[];
  };
  readonly randomizationParity: {
    readonly entrypoints: readonly string[];
    readonly transitiveModules: readonly string[];
    readonly prefixes: readonly string[];
    readonly inputs: readonly string[];
  };
  readonly build: {
    readonly entrypoints: readonly string[];
    readonly buildScripts: readonly string[];
    readonly transitiveModules: readonly string[];
    readonly nextjsHashFiles: readonly string[];
    readonly nextjsCacheKey: string;
  };
  readonly arcadeDevice: GeneratedArcadeDeviceInputs;
}

const RESOLVABLE_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
] as const;

const INDEX_EXTENSIONS = [
  "/index.ts",
  "/index.tsx",
  "/index.mts",
  "/index.js",
  "/index.mjs",
  "/index.cjs",
] as const;

const PARSEABLE_CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);

function toPosix(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface WorkspaceScanContext {
  readonly workspaceRoot: string;
  fileExists: (absPath: string) => boolean;
  readText: (absPath: string) => string;
  walkImports: (entrypoints: readonly string[]) => string[];
}

/**
 * Shared memoized scanner context so multiple graph walks over a single
 * workspace reuse `fs.statSync`, file reads, and module specifier scans.
 */
function createWorkspaceScanContext(
  workspaceRoot: string
): WorkspaceScanContext {
  const statCache = new Map<string, "file" | "dir" | "none">();
  const textCache = new Map<string, string>();
  const specifiersCache = new Map<string, string[]>();
  const resolutionCache = new Map<string, string | null>();

  const getKind = (absPath: string): "file" | "dir" | "none" => {
    const cached = statCache.get(absPath);
    if (cached) return cached;
    try {
      const stat = fs.statSync(absPath);
      const kind = stat.isFile() ? "file" : stat.isDirectory() ? "dir" : "none";
      statCache.set(absPath, kind);
      return kind;
    } catch {
      statCache.set(absPath, "none");
      return "none";
    }
  };

  const fileExists = (absPath: string): boolean => getKind(absPath) === "file";

  const readText = (absPath: string): string => {
    const cached = textCache.get(absPath);
    if (cached !== undefined) return cached;
    const content = fs.readFileSync(absPath, "utf8");
    textCache.set(absPath, content);
    return content;
  };

  const probeCandidate = (baseAbs: string): string | null => {
    if (/\.(m|c)?js$/.test(baseAbs) && getKind(baseAbs) !== "file") {
      const stripped = baseAbs.replace(/\.(m|c)?js$/, "");
      for (const tsExt of [".ts", ".tsx", ".mts", ".cts"]) {
        if (getKind(stripped + tsExt) === "file") {
          return stripped + tsExt;
        }
      }
    }

    for (const ext of RESOLVABLE_EXTENSIONS) {
      const candidate = baseAbs + ext;
      if (getKind(candidate) === "file") {
        return candidate;
      }
    }

    if (getKind(baseAbs) === "dir") {
      for (const idx of INDEX_EXTENSIONS) {
        const candidate = baseAbs + idx;
        if (getKind(candidate) === "file") {
          return candidate;
        }
      }
    }

    return null;
  };

  const resolveSpecifier = (
    specifier: string,
    fromAbsFile: string
  ): string | null => {
    if (
      !specifier ||
      specifier.startsWith("node:") ||
      (!specifier.startsWith(".") && !specifier.startsWith("@/"))
    ) {
      return null;
    }

    const cacheKey = `${fromAbsFile}\0${specifier}`;
    if (resolutionCache.has(cacheKey)) {
      return resolutionCache.get(cacheKey) ?? null;
    }

    const baseAbs = specifier.startsWith("@/")
      ? path.join(workspaceRoot, specifier.slice(2))
      : path.resolve(path.dirname(fromAbsFile), specifier);

    const resolvedAbs = probeCandidate(baseAbs);
    if (!resolvedAbs) {
      resolutionCache.set(cacheKey, null);
      return null;
    }

    const rel = toPosix(path.relative(workspaceRoot, resolvedAbs));
    if (rel.startsWith("..") || rel.startsWith("node_modules/")) {
      resolutionCache.set(cacheKey, null);
      return null;
    }

    resolutionCache.set(cacheKey, rel);
    return rel;
  };

  const getSpecifiers = (absPath: string): string[] => {
    const cached = specifiersCache.get(absPath);
    if (cached) return cached;
    const specs = extractModuleSpecifiers(readText(absPath));
    specifiersCache.set(absPath, specs);
    return specs;
  };

  const walkImports = (entrypoints: readonly string[]): string[] => {
    const visited = new Set<string>();
    const queue: string[] = entrypoints.map(toPosix);

    while (queue.length > 0) {
      const currentRel = queue.shift()!;
      if (visited.has(currentRel)) continue;

      const absPath = path.join(workspaceRoot, currentRel);
      if (!fileExists(absPath)) continue;
      visited.add(currentRel);

      const ext = path.extname(currentRel).toLowerCase();
      if (!PARSEABLE_CODE_EXTENSIONS.has(ext)) continue;

      for (const specifier of getSpecifiers(absPath)) {
        const targetRel = resolveSpecifier(specifier, absPath);
        if (targetRel && !visited.has(targetRel)) {
          queue.push(targetRel);
        }
      }
    }

    return [...visited].sort();
  };

  return {
    workspaceRoot,
    fileExists,
    readText,
    walkImports,
  };
}

/**
 * Extracts static/dynamic module specifiers (including JSON imports/requires)
 * from a JS/TS file using TypeScript's fast single-pass `preProcessFile` scanner.
 */
export function extractModuleSpecifiers(content: string): string[] {
  const info = ts.preProcessFile(content, true, true);
  const specifiers = new Set<string>();
  for (const imported of info.importedFiles) {
    if (imported.fileName) {
      specifiers.add(imported.fileName);
    }
  }
  for (const match of content.matchAll(
    /\b(?:require|import)\(\s*["']([^"']+\.json)["']\s*\)/g
  )) {
    specifiers.add(match[1]);
  }
  return [...specifiers];
}

/**
 * Walks transitive workspace imports from the given workspace-relative entrypoints.
 */
export function walkTransitiveImports(
  workspaceRoot: string,
  entrypoints: readonly string[]
): string[] {
  return createWorkspaceScanContext(workspaceRoot).walkImports(entrypoints);
}

/**
 * Converts a `study-data-core.yml` `push.paths` glob entry into the matching
 * `grep -qE '^(...)'` branch expected by `__tests__/study-data-core.test.ts`.
 */
export function workflowPathToScopeBranch(globPattern: string): string {
  if (globPattern.endsWith("/**")) {
    const prefix = globPattern.slice(0, -3);
    return `${escapeRegExp(prefix)}/`;
  }
  if (globPattern.endsWith("*")) {
    const prefix = globPattern.slice(0, -1);
    return escapeRegExp(prefix);
  }
  return `${escapeRegExp(globPattern)}$`;
}

function buildStudyDataCoreInputsWithContext(ctx: WorkspaceScanContext) {
  const transitiveModules = ctx.walkImports([STUDY_DATA_CORE_ENTRYPOINT]);

  const workflowPathsSet = new Set<string>([
    "scripts/study-data-core*",
    PYTHON_REQUIREMENTS_RELATIVE_PATH,
    ".github/workflows/study-data-core.yml",
  ]);

  for (const mod of transitiveModules) {
    if (mod.startsWith("scripts/study-data-core")) {
      continue;
    }
    const matchedPkg = COLLAPSED_STUDY_DATA_PACKAGES.find((pkg) =>
      mod.startsWith(`${pkg}/`)
    );
    if (matchedPkg) {
      workflowPathsSet.add(`${matchedPkg}/**`);
    } else {
      workflowPathsSet.add(mod);
    }
  }

  const workflowPaths = [...workflowPathsSet].sort();
  const scopePattern = `^(${workflowPaths.map(workflowPathToScopeBranch).join("|")})`;

  return {
    entrypoint: STUDY_DATA_CORE_ENTRYPOINT,
    transitiveModules,
    workflowPaths,
    scopePattern,
  };
}

/**
 * Collapses `study-data-core.ts` transitive modules into deterministic
 * `study-data-core.yml` `push.paths` entries and an identical `scope` pattern.
 */
export function buildStudyDataCoreInputs(workspaceRoot: string) {
  return buildStudyDataCoreInputsWithContext(
    createWorkspaceScanContext(workspaceRoot)
  );
}

function buildSecurityAuditInputsWithContext(ctx: WorkspaceScanContext) {
  const entrypoints = [...SECURITY_AUDIT_ENTRYPOINTS].sort();
  const transitiveModules = ctx.walkImports(entrypoints);
  const companionSchemas: string[] = [];
  for (const input of STATIC_SECURITY_AUDIT_INPUTS) {
    if (
      input.startsWith("config/") &&
      input.endsWith(".json") &&
      !input.endsWith(".schema.json")
    ) {
      const schemaRel = input.replace(/\.json$/, ".schema.json");
      if (ctx.fileExists(path.join(ctx.workspaceRoot, schemaRel))) {
        companionSchemas.push(schemaRel);
      }
    }
  }
  const inputs = Array.from(
    new Set([
      ...STATIC_SECURITY_AUDIT_INPUTS,
      ...companionSchemas,
      ...transitiveModules,
    ])
  ).sort();

  return {
    entrypoints,
    transitiveModules,
    inputs,
  };
}

/**
 * Derives `SECURITY_AUDIT_INPUTS` by unioning static dependency/policy inputs
 * with the full transitive module graph of all five audit scripts.
 */
export function buildSecurityAuditInputs(workspaceRoot: string) {
  return buildSecurityAuditInputsWithContext(
    createWorkspaceScanContext(workspaceRoot)
  );
}

function buildRandomizationParityInputsWithContext(ctx: WorkspaceScanContext) {
  const entrypoints = [...RANDOMIZATION_PARITY_ENTRYPOINTS].sort();
  const transitiveModules = ctx.walkImports(entrypoints);
  const prefixes = [...RANDOMIZATION_PARITY_PREFIXES].sort();
  const inputs = Array.from(
    new Set([...STATIC_RANDOMIZATION_PARITY_INPUTS, ...transitiveModules])
  ).sort();

  return {
    entrypoints,
    transitiveModules,
    prefixes,
    inputs,
  };
}

/**
 * Derives `RANDOMIZATION_PARITY_INPUTS` and directory prefixes by unioning
 * static workflow/policy/lockfile inputs with the transitive module graph of
 * the randomization parity and R renv audit scripts.
 */
export function buildRandomizationParityInputs(workspaceRoot: string) {
  return buildRandomizationParityInputsWithContext(
    createWorkspaceScanContext(workspaceRoot)
  );
}

/**
 * Tests whether a POSIX workspace-relative file path matches a simple CI glob
 * (`dir/**`, `*.config.*`, `instrumentation*.ts`, or exact path).
 */
export function matchesCiGlob(filePath: string, globPattern: string): boolean {
  const normalized = toPosix(filePath);
  if (globPattern.endsWith("/**")) {
    const dir = globPattern.slice(0, -3);
    return normalized.startsWith(`${dir}/`);
  }
  if (!globPattern.includes("*")) {
    return normalized === globPattern;
  }
  const regexBody = globPattern
    .split("*")
    .map((part) => escapeRegExp(part))
    .join("[^/]*");
  return new RegExp(`^${regexBody}$`).test(normalized);
}

function buildNextjsBuildInputsWithContext(ctx: WorkspaceScanContext) {
  const { workspaceRoot } = ctx;
  const scriptSeeds = new Set<string>();
  for (const seed of ["scripts/build.js", "scripts/vercel-shaped-build.sh"]) {
    if (ctx.fileExists(path.join(workspaceRoot, seed))) {
      scriptSeeds.add(seed);
    }
  }

  const packageJsonPath = path.join(workspaceRoot, "package.json");
  const pkgScripts: Record<string, string> = ctx.fileExists(packageJsonPath)
    ? ((
        JSON.parse(ctx.readText(packageJsonPath)) as {
          scripts?: Record<string, string>;
        }
      ).scripts ?? {})
    : {};

  const visitedNpmScripts = new Set<string>();
  const npmScriptQueue = ["prebuild", "build"];

  const enqueueNpmScript = (name: string) => {
    if (name && pkgScripts[name] && !visitedNpmScripts.has(name)) {
      npmScriptQueue.push(name);
    }
  };

  const buildJsPath = path.join(workspaceRoot, "scripts/build.js");
  if (ctx.fileExists(buildJsPath)) {
    const buildJsText = ctx.readText(buildJsPath);
    for (const match of buildJsText.matchAll(
      /runStep\(\s*["']npm["']\s*,\s*\[\s*["']run["']\s*,\s*["']([\w:-]+)["']/g
    )) {
      enqueueNpmScript(match[1]);
    }
    for (const match of buildJsText.matchAll(/scripts\/[\w./-]+/g)) {
      const candidate = match[0];
      if (ctx.fileExists(path.join(workspaceRoot, candidate))) {
        scriptSeeds.add(candidate);
      }
    }
  }

  const wrapperShPath = path.join(
    workspaceRoot,
    "scripts/vercel-shaped-build.sh"
  );
  if (ctx.fileExists(wrapperShPath)) {
    const wrapperText = ctx.readText(wrapperShPath);
    for (const match of wrapperText.matchAll(/npm\s+run\s+([\w:-]+)/g)) {
      enqueueNpmScript(match[1]);
    }
    for (const match of wrapperText.matchAll(/scripts\/[\w./-]+/g)) {
      const candidate = match[0];
      if (ctx.fileExists(path.join(workspaceRoot, candidate))) {
        scriptSeeds.add(candidate);
      }
    }
  }

  while (npmScriptQueue.length > 0) {
    const scriptName = npmScriptQueue.shift()!;
    if (visitedNpmScripts.has(scriptName)) continue;
    visitedNpmScripts.add(scriptName);
    const command = pkgScripts[scriptName] ?? "";
    for (const match of command.matchAll(/npm\s+run\s+([\w:-]+)/g)) {
      enqueueNpmScript(match[1]);
    }
    for (const match of command.matchAll(/scripts\/[\w./-]+/g)) {
      const candidate = match[0];
      if (ctx.fileExists(path.join(workspaceRoot, candidate))) {
        scriptSeeds.add(candidate);
      }
    }
  }

  const entrypoints = [...scriptSeeds].sort();
  const transitiveModules = ctx.walkImports(entrypoints);
  const buildScripts = transitiveModules
    .filter((file) => file.startsWith("scripts/"))
    .sort();

  const nextjsHashFiles: string[] = [...BASE_NEXTJS_BUILD_GLOBS];
  for (const mod of transitiveModules) {
    if (!nextjsHashFiles.some((glob) => matchesCiGlob(mod, glob))) {
      nextjsHashFiles.push(mod);
    }
  }

  const hashArgs = nextjsHashFiles.map((glob) => `'${glob}'`).join(", ");
  const nextjsCacheKey = `nextjs-\${{ hashFiles('package-lock.json') }}-\${{ hashFiles(${hashArgs}) }}`;

  return {
    entrypoints,
    buildScripts,
    transitiveModules,
    nextjsHashFiles,
    nextjsCacheKey,
  };
}

/**
 * Discovers all build scripts invoked by `package.json` (`prebuild`, `build`),
 * `scripts/build.js`, and `scripts/vercel-shaped-build.sh`, walks their
 * transitive imports, and builds the canonical Next.js `hashFiles` key.
 */
export function buildNextjsBuildInputs(workspaceRoot: string) {
  return buildNextjsBuildInputsWithContext(
    createWorkspaceScanContext(workspaceRoot)
  );
}

/**
 * Parses `{ slug, name, route }` entries from `lib/arcade/registry.ts` inside
 * `workspaceRoot` so workspace-isolated tests and Node scripts work directly.
 */
function readArcadeRegistryFromWorkspace(
  ctx: WorkspaceScanContext
): ParsedArcadeRegistryGame[] {
  const registryPath = path.join(ctx.workspaceRoot, "lib/arcade/registry.ts");
  if (!ctx.fileExists(registryPath)) {
    return [];
  }
  const sourceText = ctx.readText(registryPath);
  const sf = ts.createSourceFile(
    "lib/arcade/registry.ts",
    sourceText,
    ts.ScriptTarget.Latest,
    true
  );

  const entries: ParsedArcadeRegistryGame[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "ARCADE_REGISTRY" &&
      node.initializer
    ) {
      let expr: ts.Expression = node.initializer;
      while (
        ts.isAsExpression(expr) ||
        ts.isSatisfiesExpression(expr) ||
        ts.isParenthesizedExpression(expr)
      ) {
        expr = expr.expression;
      }
      if (ts.isArrayLiteralExpression(expr)) {
        for (const el of expr.elements) {
          if (!ts.isObjectLiteralExpression(el)) continue;
          let slug = "";
          let name = "";
          let route = "";
          for (const prop of el.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              ts.isIdentifier(prop.name) &&
              ts.isStringLiteralLike(prop.initializer)
            ) {
              if (prop.name.text === "slug") slug = prop.initializer.text;
              if (prop.name.text === "name") name = prop.initializer.text;
              if (prop.name.text === "route") route = prop.initializer.text;
            }
          }
          if (slug && name && route) {
            entries.push({ slug, name, route });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return entries;
}

function parsePlaywrightMatchPatterns(
  playwrightConfigText: string,
  constName: string,
  fallback: readonly RegExp[]
): RegExp[] {
  const declMatch = new RegExp(
    `const\\s+${constName}\\s*=\\s*\\[([\\s\\S]*?)\\]`,
    "m"
  ).exec(playwrightConfigText);
  if (!declMatch) {
    return [...fallback];
  }
  const regexes: RegExp[] = [];
  for (const lit of declMatch[1].matchAll(
    /\/((?:\\.|[^/\\\r\n])+)\/([gimsuy]*)/g
  )) {
    regexes.push(new RegExp(lit[1], lit[2]));
  }
  return regexes.length > 0 ? regexes : [...fallback];
}

function readStringOrTemplatePrefix(expr: ts.Expression): string | null {
  if (ts.isStringLiteralLike(expr)) {
    return expr.text;
  }
  if (ts.isTemplateExpression(expr)) {
    let result = expr.head.text;
    for (const span of expr.templateSpans) {
      result += `*${span.literal.text}`;
    }
    return result;
  }
  return null;
}

function readStandbyFitTemplate(ctx: WorkspaceScanContext): string {
  const helperPath = path.join(
    ctx.workspaceRoot,
    "__tests__",
    "e2e",
    "helpers",
    "standby-fit.ts"
  );
  if (!ctx.fileExists(helperPath)) {
    return "${name}'s standby card shows Launch Cabinet on a ${device} (#2890)";
  }
  const source = ctx.readText(helperPath);
  const match = /test\(\s*`([^`]+)`/.exec(source);
  return (
    match?.[1] ??
    "${name}'s standby card shows Launch Cabinet on a ${device} (#2890)"
  );
}

function extractSpecTopLevelTitles(
  ctx: WorkspaceScanContext,
  arcadeRegistry: readonly ParsedArcadeRegistryGame[],
  specRelPath: string,
  sourceText: string
): string[] {
  const sf = ts.createSourceFile(
    specRelPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true
  );
  const titles: string[] = [];

  const isPlaywrightTestCall = (
    node: ts.CallExpression,
    kind: "describe" | "test"
  ): boolean => {
    if (kind === "describe") {
      return (
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === "test" &&
        node.expression.name.text === "describe"
      );
    }
    return ts.isIdentifier(node.expression) && node.expression.text === "test";
  };

  const visitTopLevel = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      if (
        isPlaywrightTestCall(node, "describe") &&
        node.arguments.length >= 1
      ) {
        const title = readStringOrTemplatePrefix(node.arguments[0]);
        if (title) titles.push(title);
        return;
      }
      if (isPlaywrightTestCall(node, "test") && node.arguments.length >= 1) {
        const title = readStringOrTemplatePrefix(node.arguments[0]);
        if (title) titles.push(title);
        return;
      }
      if (ts.isIdentifier(node.expression)) {
        const callee = node.expression.text;
        if (callee === "describeStandbyCardFit" && node.arguments.length >= 1) {
          const device =
            readStringOrTemplatePrefix(node.arguments[0]) ?? "device";
          const template = readStandbyFitTemplate(ctx);
          for (const game of arcadeRegistry) {
            titles.push(
              template
                .replace(/\$\{name\}/g, game.name)
                .replace(/\$\{device\}/g, device)
            );
          }
          return;
        }
        if (/^describe[A-Z]/.test(callee) && node.arguments.length >= 1) {
          const title = readStringOrTemplatePrefix(node.arguments[0]);
          if (title) titles.push(title);
          return;
        }
      }
    }
    ts.forEachChild(node, visitTopLevel);
  };

  visitTopLevel(sf);
  return titles;
}

function buildArcadeDeviceInputsWithContext(
  ctx: WorkspaceScanContext
): GeneratedArcadeDeviceInputs {
  const { workspaceRoot } = ctx;
  const arcadeRegistry = readArcadeRegistryFromWorkspace(ctx);
  const playwrightConfigPath = path.join(workspaceRoot, "playwright.config.ts");
  const playwrightConfigText = ctx.fileExists(playwrightConfigPath)
    ? ctx.readText(playwrightConfigPath)
    : "";

  const tabletRegexes = parsePlaywrightMatchPatterns(
    playwrightConfigText,
    "TABLET_TEST_MATCH",
    [/tablet-kit\.spec\.ts$/, /-tablet\.spec\.ts$/]
  );
  const phoneRegexes = parsePlaywrightMatchPatterns(
    playwrightConfigText,
    "PHONE_TEST_MATCH",
    [/phone-kit\.spec\.ts$/, /-phone\.spec\.ts$/]
  );

  const e2eDir = path.join(workspaceRoot, "__tests__", "e2e");
  const allE2eSpecs: string[] = [];
  if (fs.existsSync(e2eDir)) {
    for (const entry of fs.readdirSync(e2eDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".spec.ts")) {
        const rel = `__tests__/e2e/${entry.name}`;
        if (
          tabletRegexes.some((re) => re.test(rel)) ||
          phoneRegexes.some((re) => re.test(rel))
        ) {
          allE2eSpecs.push(rel);
        }
      }
    }
  }
  allE2eSpecs.sort();

  const specGraphByFile = new Map<string, string[]>();
  const specTitlesByFile = new Map<string, string[]>();
  for (const specRel of allE2eSpecs) {
    const absSpec = path.join(workspaceRoot, specRel);
    const sourceText = ctx.readText(absSpec);
    specTitlesByFile.set(
      specRel,
      extractSpecTopLevelTitles(ctx, arcadeRegistry, specRel, sourceText)
    );
    specGraphByFile.set(specRel, ctx.walkImports([specRel]));
  }

  const kitSpecs = allE2eSpecs.filter((f) =>
    /\/(tablet-kit|phone-kit)\.spec\.ts$/.test(f)
  );
  const standbySpecs = allE2eSpecs.filter((f) =>
    /\/arcade-standby-(phone|tablet)\.spec\.ts$/.test(f)
  );
  const siteChromeSpecs = allE2eSpecs.filter((f) =>
    /\/site-chrome-touch-targets-phone\.spec\.ts$/.test(f)
  );

  const kitE2eFiles = new Set<string>(kitSpecs);
  for (const kitSpec of kitSpecs) {
    for (const dep of specGraphByFile.get(kitSpec) ?? []) {
      if (dep.startsWith("__tests__/e2e/")) {
        kitE2eFiles.add(dep);
      }
    }
  }

  const standbyE2eFiles = new Set<string>(standbySpecs);
  for (const standbySpec of standbySpecs) {
    for (const dep of specGraphByFile.get(standbySpec) ?? []) {
      if (dep.startsWith("__tests__/e2e/") && !kitE2eFiles.has(dep)) {
        standbyE2eFiles.add(dep);
      }
    }
  }

  const kitTitles = ["Tablet arcade kit", "Mobile arcade kit"] as const;
  const standbyTitle = "standby card shows Launch Cabinet";
  const siteChromeTitle = "site chrome touch targets on a phone";

  const games: GeneratedArcadeGameRule[] = arcadeRegistry.map((entry) => {
    const routeSegment =
      entry.route.replace(/^\/+/, "").split("/").pop() ?? entry.slug;
    const baseTokens = new Set<string>([
      escapeRegExp(entry.slug),
      escapeRegExp(routeSegment),
      ...(EXTRA_GAME_TOKENS_BY_SLUG[entry.slug] ?? []),
    ]);

    const gameSpecs = allE2eSpecs.filter((specFile) => {
      if (
        kitSpecs.includes(specFile) ||
        standbySpecs.includes(specFile) ||
        siteChromeSpecs.includes(specFile)
      ) {
        return false;
      }
      const titles = specTitlesByFile.get(specFile) ?? [];
      const matchesTitle = titles.some((t) => t.includes(entry.name));
      const matchesPath = [...baseTokens].some((tok) =>
        new RegExp(tok, "i").test(specFile)
      );
      return matchesTitle || matchesPath;
    });

    const helperFiles: string[] = [];
    for (const gs of gameSpecs) {
      for (const dep of specGraphByFile.get(gs) ?? []) {
        if (
          dep !== gs &&
          dep.startsWith("__tests__/e2e/") &&
          !kitE2eFiles.has(dep) &&
          !standbyE2eFiles.has(dep) &&
          !helperFiles.includes(dep)
        ) {
          helperFiles.push(dep);
          baseTokens.add(`^${escapeRegExp(dep)}$`);
        }
      }
      baseTokens.add(`^${escapeRegExp(gs)}$`);
    }

    helperFiles.sort();
    return {
      slug: entry.slug,
      name: entry.name,
      route: entry.route,
      pattern: [...baseTokens].join("|"),
      flags: "i",
      specFiles: gameSpecs,
      helperFiles,
    };
  });

  const policyAndMatrixFiles = [
    "playwright.config.ts",
    "scripts/ci-run-policy.mjs",
    CI_INPUTS_MANIFEST_RELATIVE_PATH,
  ];

  const sharedArcadePrefixes = ["components/arcade/", "lib/arcade/"];
  const sharedArcadeExact = [
    "app/arcade/arcade.css",
    "app/arcade/layout.tsx",
    "app/arcade/page.tsx",
    "lib/haptics.ts",
  ];

  const siteChromePrefixes = ["app/platform/", "components/platform/"];
  const siteChromeExact = [
    ...siteChromeSpecs,
    "app/globals.css",
    "app/layout.tsx",
    "components/Footer.tsx",
    "components/FooterStatusTicker.tsx",
    "components/Navbar.tsx",
    "components/ui/Breadcrumbs.tsx",
  ];

  const buildPathRegex = (
    prefixes: readonly string[],
    exactFiles: readonly string[]
  ): string => {
    const parts = [
      ...prefixes.map((p) => escapeRegExp(p)),
      ...exactFiles.map((f) => `${escapeRegExp(f)}$`),
    ].sort();
    return `^(${parts.join("|")})`;
  };

  const suiteRules: GeneratedDeviceSuiteRule[] = [
    {
      id: "policy-and-matrix",
      grepTitles: [...kitTitles, standbyTitle, siteChromeTitle],
      pattern: buildPathRegex([], policyAndMatrixFiles),
      flags: "",
    },
    {
      id: "arcade-shared-cabinet-and-hub",
      grepTitles: [...kitTitles, standbyTitle],
      pattern: buildPathRegex(sharedArcadePrefixes, sharedArcadeExact),
      flags: "",
    },
    {
      id: "arcade-kit-specs-and-helpers",
      grepTitles: [...kitTitles],
      pattern: buildPathRegex([], [...kitE2eFiles]),
      flags: "",
    },
    {
      id: "arcade-standby-specs-and-helpers",
      grepTitles: [standbyTitle],
      pattern: buildPathRegex([], [...standbyE2eFiles]),
      flags: "",
    },
    {
      id: "site-chrome-phone",
      grepTitles: [siteChromeTitle],
      pattern: buildPathRegex(siteChromePrefixes, siteChromeExact),
      flags: "",
    },
  ];

  const allSelectableTitleRegexes = [
    ...kitTitles.map((t) => new RegExp(escapeRegExp(t))),
    new RegExp(escapeRegExp(standbyTitle)),
    new RegExp(escapeRegExp(siteChromeTitle)),
    ...games.map((g) => new RegExp(escapeRegExp(g.name))),
  ];

  const discoveredTitles: string[] = [];
  const unmappedSpecTitles: string[] = [];

  for (const specRel of allE2eSpecs) {
    const titles = specTitlesByFile.get(specRel) ?? [];
    if (titles.length === 0) {
      unmappedSpecTitles.push(
        `${specRel}: <no top-level test or describe title found>`
      );
      continue;
    }
    for (const title of titles) {
      const qualified = `${specRel} :: ${title}`;
      discoveredTitles.push(qualified);
      const isMapped = allSelectableTitleRegexes.some((re) => re.test(title));
      if (!isMapped) {
        unmappedSpecTitles.push(qualified);
      }
    }
  }

  return {
    tabletTestMatch: tabletRegexes.map((re) => re.source),
    phoneTestMatch: phoneRegexes.map((re) => re.source),
    specFiles: allE2eSpecs,
    discoveredTitles,
    unmappedSpecTitles,
    kitTitles,
    standbyTitle,
    siteChromeTitle,
    suiteRules,
    games,
  };
}

/**
 * Scans `playwright.config.ts` and `__tests__/e2e/` device specs + helpers to
 * derive deterministic `arcadeDeviceGrep` rules and detect any unmapped titles.
 */
export function buildArcadeDeviceInputs(
  workspaceRoot: string
): GeneratedArcadeDeviceInputs {
  return buildArcadeDeviceInputsWithContext(
    createWorkspaceScanContext(workspaceRoot)
  );
}

/**
 * Generates the complete in-memory `CiInputsManifest` for a workspace.
 */
export function buildCiInputsManifest(workspaceRoot: string): CiInputsManifest {
  const ctx = createWorkspaceScanContext(workspaceRoot);
  return {
    schemaVersion: 1,
    studyDataCore: buildStudyDataCoreInputsWithContext(ctx),
    securityAudit: buildSecurityAuditInputsWithContext(ctx),
    randomizationParity: buildRandomizationParityInputsWithContext(ctx),
    build: buildNextjsBuildInputsWithContext(ctx),
    arcadeDevice: buildArcadeDeviceInputsWithContext(ctx),
  };
}

/**
 * Renders `config/ci-inputs.generated.json` deterministically with trailing newline.
 */
export function renderCiInputsManifest(manifest: CiInputsManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Renders `scripts/requirements.txt` deterministically from `scripts/study-data-core-constraints.txt`.
 */
export function renderPythonRequirementsFromConstraints(
  constraintsText: string
): string {
  const lines = constraintsText.replace(/\r\n/g, "\n").split("\n");
  const pins: string[] = [];
  let inContinuation = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    if (inContinuation || trimmed.startsWith("--hash=")) {
      pins.push(`    ${trimmed}`);
    } else {
      pins.push(trimmed);
    }
    inContinuation = trimmed.endsWith("\\");
  }

  return [
    "# Generated from scripts/study-data-core-constraints.txt by `npm run doctor:fix` (`scripts/generate-ci-inputs.ts`).",
    "# Provides a GitHub Dependency Graph and Dependabot-supported pip manifest for /scripts; do not edit by hand.",
    ...pins,
    "",
  ].join("\n");
}

/**
 * Synchronizes `on.push.paths` and `jobs.scope` grep pattern in `.github/workflows/study-data-core.yml`
 * in memory, returning the updated workflow YAML text.
 */
export function renderSyncedStudyDataCoreWorkflow(
  workflowYaml: string,
  manifest: CiInputsManifest
): string {
  const normalized = workflowYaml.replace(/\r\n/g, "\n");
  const pathsBlock = manifest.studyDataCore.workflowPaths
    .map((entry) => `      - "${entry}"`)
    .join("\n");

  let updated = normalized.replace(
    /( {2}push:\n {4}branches: \[main\]\n {4}paths:\n)(?: {6}- ".*"\n)+/,
    `$1${pathsBlock}\n`
  );

  updated = updated.replace(
    /grep -qE '\^\(.*\)'/,
    `grep -qE '${manifest.studyDataCore.scopePattern}'`
  );

  return updated;
}

/**
 * Lists tracked files in `workspaceRoot` via `git ls-files`, returning `null` if
 * `workspaceRoot` is not a git repository (for example, an isolated temp test dir).
 */
export function listGitTrackedFiles(workspaceRoot: string): string[] | null {
  if (!fs.existsSync(path.join(workspaceRoot, ".git"))) {
    return null;
  }
  try {
    const out = execFileSync("git", ["ls-files"], {
      cwd: workspaceRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

const TRACKED_BUILD_INPUT_PREFIXES = [
  "app/",
  "assets/",
  "components/",
  "hooks/",
  "lib/",
  "prisma/",
  "public/",
  "types/",
] as const;

const TRACKED_BUILD_ROOT_FILES = new Set([
  "instrumentation-client.ts",
  "instrumentation.ts",
  "openapi.json",
  "package.json",
  "proxy.ts",
  "tsconfig.json",
  "typedoc.json",
]);

/**
 * Returns any git-tracked build input file that is not covered by `manifest.build.nextjsHashFiles`.
 */
export function findUnhashedTrackedBuildInputs(
  workspaceRoot: string,
  manifest: CiInputsManifest
): string[] {
  const tracked = listGitTrackedFiles(workspaceRoot);
  const candidates = new Set<string>(manifest.build.transitiveModules);

  if (tracked) {
    for (const file of tracked) {
      const isDirInput = TRACKED_BUILD_INPUT_PREFIXES.some((prefix) =>
        file.startsWith(prefix)
      );
      const isRootConfig =
        !file.includes("/") &&
        (TRACKED_BUILD_ROOT_FILES.has(file) || /\.config\.[^/]+$/.test(file));
      if (isDirInput || isRootConfig) {
        candidates.add(file);
      }
    }
  }

  return [...candidates]
    .filter(
      (file) =>
        !manifest.build.nextjsHashFiles.some((glob) =>
          matchesCiGlob(file, glob)
        )
    )
    .sort();
}

export interface SyncCiInputsResult {
  readonly manifest: CiInputsManifest;
  readonly updatedFiles: string[];
}

/**
 * Writes `config/ci-inputs.generated.json`, `scripts/requirements.txt`, and
 * synchronized workflow globs/cache keys when out of date.
 */
export function syncCiInputsToDisk(
  workspaceRoot = path.resolve(__dirname, "..")
): SyncCiInputsResult {
  const manifest = buildCiInputsManifest(workspaceRoot);
  const updatedFiles: string[] = [];

  const writeIfChanged = (relPath: string, nextContent: string) => {
    const absPath = path.join(workspaceRoot, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const prevContent = fs.existsSync(absPath)
      ? fs.readFileSync(absPath, "utf8").replace(/\r\n/g, "\n")
      : null;
    if (prevContent !== nextContent) {
      fs.writeFileSync(absPath, nextContent, "utf8");
      updatedFiles.push(relPath);
    }
  };

  writeIfChanged(
    CI_INPUTS_MANIFEST_RELATIVE_PATH,
    renderCiInputsManifest(manifest)
  );

  const constraintsAbs = path.join(
    workspaceRoot,
    STUDY_DATA_CORE_CONSTRAINTS_RELATIVE_PATH
  );
  if (fs.existsSync(constraintsAbs)) {
    const constraintsText = fs.readFileSync(constraintsAbs, "utf8");
    writeIfChanged(
      PYTHON_REQUIREMENTS_RELATIVE_PATH,
      renderPythonRequirementsFromConstraints(constraintsText)
    );
  }

  const studyWorkflowRel = ".github/workflows/study-data-core.yml";
  const studyWorkflowAbs = path.join(workspaceRoot, studyWorkflowRel);
  if (fs.existsSync(studyWorkflowAbs)) {
    const current = fs.readFileSync(studyWorkflowAbs, "utf8");
    writeIfChanged(
      studyWorkflowRel,
      renderSyncedStudyDataCoreWorkflow(current, manifest)
    );
  }

  return { manifest, updatedFiles };
}

if (require.main === module) {
  const workspaceRoot = path.resolve(__dirname, "..");
  const { manifest, updatedFiles } = syncCiInputsToDisk(workspaceRoot);
  if (manifest.arcadeDevice.unmappedSpecTitles.length > 0) {
    console.error(
      `Unmapped Playwright device spec title(s):\n${manifest.arcadeDevice.unmappedSpecTitles.map((t) => `  - ${t}`).join("\n")}`
    );
    process.exitCode = 1;
  } else if (updatedFiles.length > 0) {
    console.log(
      `Synchronized CI input artifacts (${updatedFiles.length} file(s)): ${updatedFiles.join(", ")}`
    );
  } else {
    console.log("CI input artifacts are already up to date.");
  }
}
