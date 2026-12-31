#!/usr/bin/env node
/**
 * Production-safe postinstall hook.
 *
 * Runs `prisma generate` and `scripts/oss-credits.ts` during full development
 * and CI installs, and exits 0 cleanly when dev dependencies are omitted
 * (`npm ci --omit=dev`) or when local `prisma` and `tsx` binaries are absent.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const OSS_CREDITS_CACHE_DIR = ".next/cache/oss-credits";
const OSS_CREDITS_CACHE_MANIFEST = "manifest.json";
const OSS_CREDITS_CACHE_SCHEMA_VERSION = 1;
const OSS_CREDITS_FACTS_OUTPUT =
  "lib/oss-credits/internal/registry-facts.generated.json";

export const OSS_CREDITS_OUTPUTS = [
  "lib/oss-credits/internal/credits.generated.json",
  OSS_CREDITS_FACTS_OUTPUT,
  "public/third-party-notices.txt",
];

const OSS_CREDITS_HASH_FIXED_FILES = [
  "package-lock.json",
  "package.json",
  "scripts/oss-credits.ts",
  "scripts/oss-credits-fetch.ts",
  "lib/clinical-standards/profile.ts",
];

function isTruthyFlag(value) {
  return value === "1" || value === "true";
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidFactsStore(value) {
  return (
    isPlainObject(value) &&
    value.schemaVersion === 1 &&
    isPlainObject(value.packages) &&
    isPlainObject(value.texts)
  );
}

function hasAllOssCreditsOutputs(root) {
  return OSS_CREDITS_OUTPUTS.every((rel) =>
    fs.existsSync(path.join(root, rel))
  );
}

function collectTsFiles(root, dirRel, out) {
  const absDir = path.join(root, dirRel);
  if (!fs.existsSync(absDir)) {
    return;
  }
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  for (const entry of entries) {
    const childRel = `${dirRel}/${entry.name}`;
    if (entry.isDirectory()) {
      collectTsFiles(root, childRel, out);
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(childRel);
    }
  }
}

/**
 * Deterministically hashes all inputs that govern generated OSS credits outputs,
 * matching `.github/actions/setup-node-workspace/action.yml` and excluding
 * generated JSON files under `lib/oss-credits/internal/`.
 *
 * @param {string} [root]
 * @returns {string}
 */
export function computeOssCreditsInputHash(root = ROOT) {
  const candidates = new Set();
  for (const rel of OSS_CREDITS_HASH_FIXED_FILES) {
    if (fs.existsSync(path.join(root, rel))) {
      candidates.add(rel);
    }
  }
  const tsFiles = [];
  collectTsFiles(root, "lib/oss-credits", tsFiles);
  for (const rel of tsFiles) {
    candidates.add(rel);
  }

  const sortedPaths = Array.from(candidates).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const hash = crypto.createHash("sha256");
  for (const rel of sortedPaths) {
    hash.update(rel);
    hash.update("\0");
    hash.update(fs.readFileSync(path.join(root, rel)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/**
 * Reads and validates a cached output file from `.next/cache/oss-credits`.
 *
 * @param {string} cacheDir
 * @param {string} rel
 * @returns {Buffer | null}
 */
function readValidCachedOutput(cacheDir, rel) {
  const cachedPath = path.join(cacheDir, path.basename(rel));
  const stat = fs.statSync(cachedPath);
  if (!stat.isFile() || stat.size === 0) {
    return null;
  }
  const content = fs.readFileSync(cachedPath);
  if (content.length === 0) {
    return null;
  }
  if (rel.endsWith(".json")) {
    const parsed = JSON.parse(content.toString("utf8"));
    if (rel === OSS_CREDITS_FACTS_OUTPUT) {
      if (!isValidFactsStore(parsed)) {
        return null;
      }
    } else if (!isPlainObject(parsed)) {
      return null;
    }
  }
  return content;
}

/**
 * Reads and validates all cached outputs when `manifest.json` matches `inputHash`.
 *
 * @param {string} root
 * @param {string} inputHash
 * @returns {Array<[string, Buffer]> | null}
 */
function readExactCachedOutputs(root, inputHash) {
  try {
    const cacheDir = path.join(root, OSS_CREDITS_CACHE_DIR);
    const manifestPath = path.join(cacheDir, OSS_CREDITS_CACHE_MANIFEST);
    const manifestRaw = fs.readFileSync(manifestPath, "utf8");
    const manifest = JSON.parse(manifestRaw);
    if (
      !isPlainObject(manifest) ||
      manifest.schemaVersion !== OSS_CREDITS_CACHE_SCHEMA_VERSION ||
      manifest.inputHash !== inputHash
    ) {
      return null;
    }

    /** @type {Array<[string, Buffer]>} */
    const entries = [];
    for (const rel of OSS_CREDITS_OUTPUTS) {
      const content = readValidCachedOutput(cacheDir, rel);
      if (!content) {
        return null;
      }
      entries.push([rel, content]);
    }
    return entries;
  } catch {
    return null;
  }
}

/**
 * Restores all three OSS credits outputs from `.next/cache/oss-credits` when
 * `manifest.json` matches `inputHash`. Otherwise, seeds
 * `lib/oss-credits/internal/registry-facts.generated.json` (if absent) from a
 * valid cached facts file so `scripts/oss-credits.ts` reuses unchanged packages.
 *
 * Never throws on corrupt JSON, partial/empty files, or filesystem errors.
 *
 * @param {string} [root]
 * @param {string} [inputHash]
 * @returns {{ restored: boolean; seededFacts: boolean }}
 */
export function restoreOssCreditsCache(
  root = ROOT,
  inputHash = computeOssCreditsInputHash(root)
) {
  const exactEntries = readExactCachedOutputs(root, inputHash);
  if (exactEntries) {
    try {
      for (const [rel, content] of exactEntries) {
        const targetPath = path.join(root, rel);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, content);
      }
      return { restored: true, seededFacts: false };
    } catch {
      return { restored: false, seededFacts: false };
    }
  }

  try {
    const targetFactsPath = path.join(root, OSS_CREDITS_FACTS_OUTPUT);
    if (fs.existsSync(targetFactsPath)) {
      return { restored: false, seededFacts: false };
    }
    const cacheDir = path.join(root, OSS_CREDITS_CACHE_DIR);
    const factsContent = readValidCachedOutput(
      cacheDir,
      OSS_CREDITS_FACTS_OUTPUT
    );
    if (!factsContent) {
      return { restored: false, seededFacts: false };
    }
    fs.mkdirSync(path.dirname(targetFactsPath), { recursive: true });
    fs.writeFileSync(targetFactsPath, factsContent);
    return { restored: false, seededFacts: true };
  } catch {
    return { restored: false, seededFacts: false };
  }
}

/**
 * Saves all three OSS credits outputs and `manifest.json` into
 * `.next/cache/oss-credits`. Never throws on filesystem errors.
 *
 * @param {string} [root]
 * @param {string} [inputHash]
 * @returns {boolean}
 */
export function saveOssCreditsCache(
  root = ROOT,
  inputHash = computeOssCreditsInputHash(root)
) {
  try {
    /** @type {Array<[string, Buffer]>} */
    const filesToSave = [];
    for (const rel of OSS_CREDITS_OUTPUTS) {
      const sourcePath = path.join(root, rel);
      const stat = fs.statSync(sourcePath);
      if (!stat.isFile() || stat.size === 0) {
        return false;
      }
      const content = fs.readFileSync(sourcePath);
      if (content.length === 0) {
        return false;
      }
      filesToSave.push([rel, content]);
    }

    const cacheDir = path.join(root, OSS_CREDITS_CACHE_DIR);
    fs.mkdirSync(cacheDir, { recursive: true });
    for (const [rel, content] of filesToSave) {
      fs.writeFileSync(path.join(cacheDir, path.basename(rel)), content);
    }
    const manifest = {
      schemaVersion: OSS_CREDITS_CACHE_SCHEMA_VERSION,
      inputHash,
    };
    fs.writeFileSync(
      path.join(cacheDir, OSS_CREDITS_CACHE_MANIFEST),
      `${JSON.stringify(manifest, null, 2)}\n`
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * True when npm is omitting devDependencies or required local dev binaries
 * (`prisma`, `tsx`) are not installed.
 *
 * @param {{ env?: Record<string, string | undefined>; root?: string; platform?: NodeJS.Platform }} [options]
 */
export function shouldSkipPostinstall(options = {}) {
  const env = options.env ?? process.env;
  const root = options.root ?? ROOT;
  const platform = options.platform ?? process.platform;

  const omitTokens = String(env.npm_config_omit ?? "")
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (omitTokens.includes("dev") || env.npm_config_production === "true") {
    return true;
  }

  const ext = platform === "win32" ? ".cmd" : "";
  const prismaBin = path.join(root, "node_modules", ".bin", `prisma${ext}`);
  const tsxBin = path.join(root, "node_modules", ".bin", `tsx${ext}`);
  return !fs.existsSync(prismaBin) || !fs.existsSync(tsxBin);
}

/**
 * True when OSS credits generation can be skipped cleanly during postinstall:
 * either explicitly disabled (`SKIP_OSS_CREDITS=1|true`), marked cached
 * (`OSS_CREDITS_CACHED=1|true`) with all outputs on disk, or running on Vercel
 * (`VERCEL=1|true`) with all generated outputs on disk or a valid matching
 * cache in `.next/cache/oss-credits`.
 *
 * @param {{ env?: Record<string, string | undefined>; root?: string }} [options]
 */
export function shouldSkipOssCredits(options = {}) {
  const env = options.env ?? process.env;
  const root = options.root ?? ROOT;

  if (isTruthyFlag(env.SKIP_OSS_CREDITS)) {
    return true;
  }
  if (isTruthyFlag(env.OSS_CREDITS_CACHED)) {
    return hasAllOssCreditsOutputs(root);
  }
  if (!isTruthyFlag(env.VERCEL)) {
    return false;
  }
  if (hasAllOssCreditsOutputs(root)) {
    return true;
  }
  try {
    const inputHash = computeOssCreditsInputHash(root);
    return readExactCachedOutputs(root, inputHash) !== null;
  } catch {
    return false;
  }
}

/**
 * @param {string} [root]
 * @param {Record<string, string | undefined>} [env]
 * @param {{ exec?: (command: string, args: readonly string[], options: { cwd: string; stdio: "inherit" }) => unknown; platform?: NodeJS.Platform }} [options]
 */
export function runPostinstall(root = ROOT, env = process.env, options = {}) {
  const exec = options.exec ?? execFileSync;
  const platform = options.platform ?? process.platform;

  if (shouldSkipPostinstall({ root, env, platform })) {
    console.log(
      "postinstall: dev dependencies omitted or absent; skipping prisma generate and oss-credits."
    );
    return;
  }

  const ext = platform === "win32" ? ".cmd" : "";
  const prismaBin = path.join(root, "node_modules", ".bin", `prisma${ext}`);
  exec(prismaBin, ["generate"], {
    cwd: root,
    stdio: "inherit",
  });

  if (
    isTruthyFlag(env.SKIP_OSS_CREDITS) ||
    (isTruthyFlag(env.OSS_CREDITS_CACHED) && hasAllOssCreditsOutputs(root))
  ) {
    console.log(
      "postinstall: cached oss-credits outputs present; skipping oss-credits fetch."
    );
    return;
  }

  const isVercel = isTruthyFlag(env.VERCEL);
  let vercelInputHash = null;
  if (isVercel) {
    if (hasAllOssCreditsOutputs(root)) {
      console.log(
        "postinstall: cached oss-credits outputs present; skipping oss-credits fetch."
      );
      return;
    }
    try {
      vercelInputHash = computeOssCreditsInputHash(root);
      const { restored, seededFacts } = restoreOssCreditsCache(
        root,
        vercelInputHash
      );
      if (restored) {
        console.log(
          "postinstall: restored oss-credits outputs from .next/cache/oss-credits; skipping oss-credits fetch."
        );
        return;
      }
      if (seededFacts) {
        console.log(
          "postinstall: seeded registry-facts.generated.json from .next/cache/oss-credits."
        );
      }
    } catch {
      vercelInputHash = null;
    }
  }

  exec(
    process.execPath,
    ["--import", "tsx", path.join(root, "scripts", "oss-credits.ts")],
    {
      cwd: root,
      stdio: "inherit",
    }
  );

  if (isVercel) {
    try {
      const hashToSave = vercelInputHash ?? computeOssCreditsInputHash(root);
      saveOssCreditsCache(root, hashToSave);
    } catch {
      // Cache persistence is best-effort and must not fail installation.
    }
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runPostinstall();
}
