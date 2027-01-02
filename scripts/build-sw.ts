import { getManifest } from "@serwist/build";
import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

/**
 * Exclusions preserved from the former @serwist/next configuration:
 * - source maps (*.map)
 * - Next.js manifest JS files (manifest*.js)
 * - DuckDB WebAssembly binaries and worker bundles (#2633)
 */
const NEXT_STATIC_EXCLUDE_PATTERNS: readonly RegExp[] = [
  /\.map$/,
  /^manifest.*\.js$/,
  /^\/_next\/static\/(?:chunks\/)?manifest.*\.js$/,
  /^\/_next\/static\/media\/(?:duckdb-|(?:parquet|json)\.duckdb_extension\.)/,
  /^\/_next\/static\/chunks\/duckdb-/,
  /duckdb-.*\.(?:wasm|worker\.js)$/,
];

const PUBLIC_GLOB_PATTERNS = ["*", "!(videos)/**/*"];

const PUBLIC_GLOB_IGNORES = [
  "swe-worker-*.js",
  "swe-worker-*.js.map",
  "sw.js",
  "sw.js.map",
  "**/*.map",
  "videos/**",
];

export interface ServiceWorkerBuildOptions {
  rootDir?: string;
  swSrc?: string;
  swDest?: string;
}

export interface ServiceWorkerBuildResult {
  swDest: string;
  manifestCount: number;
  bytes: number;
}

function normalizeManifestUrl(url: string): string {
  return url
    .replace("/_next//static/image", "/_next/static/image")
    .replace("/_next//static/media", "/_next/static/media")
    .replace(/\[/g, "%5B")
    .replace(/\]/g, "%5D")
    .replace(/@/g, "%40");
}

function isExcludedStaticUrl(url: string): boolean {
  const staticRelative = url.replace(/^\/_next\//, "");
  return NEXT_STATIC_EXCLUDE_PATTERNS.some(
    (pattern) => pattern.test(url) || pattern.test(staticRelative)
  );
}

/**
 * Builds `public/sw.js` after `next build --turbopack` using `@serwist/build`
 * to generate the precache manifest and `esbuild` to bundle `app/sw.ts`.
 * Never emits `public/sw.js.map`.
 */
export async function buildServiceWorker({
  rootDir = process.cwd(),
  swSrc = "app/sw.ts",
  swDest = "public/sw.js",
}: ServiceWorkerBuildOptions = {}): Promise<ServiceWorkerBuildResult> {
  const resolvedSrc = path.isAbsolute(swSrc)
    ? swSrc
    : path.join(rootDir, swSrc);
  const resolvedDest = path.isAbsolute(swDest)
    ? swDest
    : path.join(rootDir, swDest);
  const nextStaticDir = path.join(rootDir, ".next", "static");
  const publicDir = path.join(rootDir, "public");
  const destDir = path.dirname(resolvedDest);
  const destBase = path.basename(resolvedDest);

  if (!fs.existsSync(nextStaticDir)) {
    throw new Error(
      `[BUILD ERROR] Expected Next.js static output at ${nextStaticDir} before compiling the service worker.`
    );
  }

  // Remove any previous service worker artifacts (including stray .map files).
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(destDir)) {
    if (
      entry === destBase ||
      entry === `${destBase}.map` ||
      /^swe-worker-.*\.js(?:\.map)?$/.test(entry)
    ) {
      fs.rmSync(path.join(destDir, entry), { force: true });
    }
  }

  const staticManifest = await getManifest({
    globDirectory: nextStaticDir,
    globPatterns: ["**/*"],
    globIgnores: [
      "**/*.map",
      "**/manifest*.js",
      "media/duckdb-*",
      "media/parquet.duckdb_extension.*",
      "media/json.duckdb_extension.*",
      "chunks/duckdb-*",
    ],
    modifyURLPrefix: { "": "/_next/static/" },
    maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
    manifestTransforms: [
      (entries) => ({
        manifest: entries
          .map((entry) => ({
            ...entry,
            url: normalizeManifestUrl(entry.url),
          }))
          .filter((entry) => !isExcludedStaticUrl(entry.url)),
        warnings: [],
      }),
    ],
  });

  const publicEntries = fs.existsSync(publicDir)
    ? ((
        await getManifest({
          globDirectory: publicDir,
          globPatterns: PUBLIC_GLOB_PATTERNS,
          globIgnores: PUBLIC_GLOB_IGNORES,
          modifyURLPrefix: { "": "/" },
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          manifestTransforms: [
            (entries) => ({
              manifest: entries.map((entry) => ({
                ...entry,
                url: normalizeManifestUrl(entry.url),
              })),
              warnings: [],
            }),
          ],
        })
      ).manifestEntries ?? [])
    : [];

  const manifestEntries = [
    ...(staticManifest.manifestEntries ?? []),
    ...publicEntries,
  ];

  await esbuild.build({
    entryPoints: [resolvedSrc],
    outfile: resolvedDest,
    absWorkingDir: rootDir,
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    target: ["es2020"],
    sourcemap: false,
    define: {
      "self.__SW_MANIFEST": JSON.stringify(manifestEntries),
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
  });

  // Defensive check: never leave a source map alongside public/sw.js.
  const mapPath = `${resolvedDest}.map`;
  if (fs.existsSync(mapPath)) {
    fs.rmSync(mapPath, { force: true });
  }

  const stat = fs.statSync(resolvedDest);
  console.log(
    `✓ Service worker compiled to ${path.relative(rootDir, resolvedDest)} (${stat.size} bytes, ${manifestEntries.length} precache manifest entries)`
  );

  return {
    swDest: resolvedDest,
    manifestCount: manifestEntries.length,
    bytes: stat.size,
  };
}

if (
  require.main === module ||
  (process.argv[1] && process.argv[1].includes("build-sw"))
) {
  buildServiceWorker().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
