/* eslint-disable */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

console.log("--- Starting Post-Build Conditional Migration Build Pipeline ---");

// 0. Load local environment files before deciding anything is missing.
//
// npm does not read .env files, so `npm run build` starts with none of them in
// process.env. Next would load them itself, but this script spawns it with
// `env: process.env`, and a variable already present in the environment beats
// any .env file -- so the offline dummy below would win over a perfectly good
// .env.local and the build would silently produce fallback content.
//
// prisma.config.ts already does exactly this for the same reason.
// Never under test. A test that deletes DATABASE_URL to exercise the offline
// fallback would otherwise have it repopulated from the developer's real
// .env.local, and any assertion on the value would print a live production
// credential into the failure output. lib/env.ts special-cases VITEST for the
// same reason.
try {
  if (process.env.VITEST) {
    throw new Error("skipped under test");
  }
  const dotenv = require("dotenv");
  if (fs.existsSync(".env.local")) {
    dotenv.config({ path: ".env.local" });
  } else {
    dotenv.config();
  }
} catch (err) {
  if (!process.env.VITEST) {
    console.warn(
      "Could not load local environment files; continuing with the ambient environment.",
      err && err.message
    );
  }
}

// 0.5. Production Configuration Preflight (#989)
//
// Only on Vercel's production build, and before step 1: the dummy
// DATABASE_URL and CRON_SECRET below would otherwise hide a missing value and
// ship a build that fails at request time. Local, CI and preview builds skip
// it. It reports variable names, never values.
const {
  runVercelProductionPreflight,
  shouldRunPreflight,
  verifyUpstashCredentials,
} = require("./vercel-production-preflight");
// 0.6. Preview Isolation Preflight (ADR 0071)
//
// Only on Vercel's preview build. It fails the build when the Preview scope
// holds a production credential or names the production Neon endpoint, before
// any step below could connect with it.
const { runVercelPreviewPreflight } = require("./vercel-preview-preflight");
// Heap cap, in MB, for every Node process the build starts. Vercel's Hobby
// build machine has 8 GB and 2 cores; the webpack compile's resident memory
// runs well above its heap, so a larger cap trades a heap failure for the
// machine killing the build. Change it only with a measured Vercel-shaped
// build (docs/how-to/release-and-deploy.md#build-memory).
const BUILD_HEAP_MB = 3072;

// Bounded timeout for the best-effort production blog sync step so transient
// Neon or Upstash Redis slowdowns never stall or block a production deploy.
const BLOG_SYNC_TIMEOUT_MS = 60_000;

// Node accepts the flag with dashes or underscores, and Vercel's NODE_OPTIONS
// used underscores (2026-10-28), so both spellings are replaced.
const HEAP_FLAG = /^--max[-_]old[-_]space[-_]size(=|$)/;

function withBuildHeapCap(nodeOptions) {
  const kept = (nodeOptions || "")
    .split(/\s+/)
    .filter((flag) => flag && !HEAP_FLAG.test(flag));
  return [...kept, `--max-old-space-size=${BUILD_HEAP_MB}`].join(" ");
}

function isPrismaClientFresh(cwd) {
  const schemaPath = path.join(cwd, "prisma", "schema.prisma");
  const clientPath = path.join(cwd, "app", "generated", "prisma", "client.ts");
  try {
    const schemaStat = fs.statSync(schemaPath);
    const clientStat = fs.statSync(clientPath);
    return (
      clientStat.isFile() &&
      clientStat.size > 0 &&
      clientStat.mtimeMs >= schemaStat.mtimeMs
    );
  } catch {
    return false;
  }
}

function formatSeconds(ms) {
  return `${(ms / 1000).toFixed(2)}s`;
}

const {
  captureSourceState,
  cleanEphemeralSentryTunnel,
  clearBuildProvenance,
  writeBuildProvenance,
} = require("./build-provenance");
async function runBuildPipeline() {
  const pipelineStartMs = performance.now();
  const phaseTimings = [];

  async function runPhase(label, fn) {
    const startMs = performance.now();
    let skipped = false;
    await fn(() => {
      skipped = true;
    });
    const elapsedMs = performance.now() - startMs;
    phaseTimings.push({ label, elapsedMs, skipped });
    const suffix = skipped ? " (skipped)" : "";
    console.log(`[timing] ${label}: ${formatSeconds(elapsedMs)}${suffix}`);
  }

  const buildCwd = process.cwd();
  const hadSentryTunnelBeforeBuild = fs.existsSync(
    path.join(buildCwd, "app", "sentry-tunnel")
  );
  // Build provenance (#1769): note the source state before any phase can
  // rewrite a file, and drop the previous build's record so a build that
  // fails part-way can never be mistaken for a finished one.
  const sourceBeforeBuild = captureSourceState();
  clearBuildProvenance();

  await runPhase("Phase 0: Preflight", async () => {
    if (!runVercelProductionPreflight(process.env)) {
      process.exit(1);
    }
    if (!runVercelPreviewPreflight(process.env)) {
      process.exit(1);
    }

    if (shouldRunPreflight(process.env)) {
      console.log("Checking Upstash REST authentication...");
      const upstashCheck = await verifyUpstashCredentials(process.env);
      if (!upstashCheck.ok) {
        console.error(
          `Production configuration preflight failed: ${upstashCheck.name} ${upstashCheck.reason}.`
        );
        process.exit(1);
      }
      console.log("Upstash REST authentication passed.");
    }
  });

  // 1. Connection String & Secret Fallback for Offline/Local Compilation
  if (!process.env.DATABASE_URL) {
    console.warn(
      "No DATABASE_URL found, and no .env.local supplied one. Using a dummy " +
        "connection string for offline compilation: every database-backed page " +
        "will be generated from static fallbacks rather than real data."
    );
    const userPass = "dummy:dummy";
    const hostPort = "localhost:5432";
    const dbName = "dummy";
    process.env.DATABASE_URL =
      `postgres` + `ql://` + userPass + "@" + hostPort + "/" + dbName;
  }
  if (!process.env.DIRECT_URL) {
    process.env.DIRECT_URL = process.env.DATABASE_URL;
  }
  if (!process.env.CRON_SECRET) {
    console.log(
      "No CRON_SECRET found. Setting dummy CRON_SECRET for offline compilation."
    );
    process.env.CRON_SECRET = "dummy-secret-for-compilation";
  }
  // The build sets its own heap cap rather than inheriting one, so Vercel,
  // CI's Vercel-shaped build and a laptop all compile under the same limit.
  // An inherited cap is what hid the 2026-10-28 out-of-memory failure: CI and
  // local builds ran with 4096 MB while Vercel's compile died near 3.4 GB.
  process.env.NODE_OPTIONS = withBuildHeapCap(process.env.NODE_OPTIONS);
  console.log(
    `Node heap cap for this build: ${BUILD_HEAP_MB} MB (NODE_OPTIONS=${process.env.NODE_OPTIONS})`
  );
  if (!process.env.NODE_OPTIONS.includes("--no-warnings")) {
    process.env.NODE_OPTIONS =
      `${process.env.NODE_OPTIONS} --no-warnings`.trim();
  }
  process.env.WS_NO_BUFFER_UTIL = "1";
  process.env.WS_NO_UTF_8_VALIDATE = "1";
  process.env.SKIP_DB_HEALTH_CHECK = "true";
  // Bound glibc malloc arena fragmentation across Node/libuv/SWC worker threads
  // on Linux build machines (Vercel & GitHub Actions) without affecting output.
  if (!process.env.MALLOC_ARENA_MAX) {
    process.env.MALLOC_ARENA_MAX = "2";
  }

  // Helper function to run a step and exit if it fails
  function runStep(command, rawArgs, env = process.env) {
    // Only ever execute the locked, locally installed binary; bare `npx` may
    // otherwise resolve and run a different version from the npm registry.
    const args = command === "npx" ? ["--no-install", ...rawArgs] : rawArgs;
    console.log(`Executing: ${command} ${args.join(" ")}`);
    const result = spawnSync(command, args, {
      stdio: "inherit",
      shell: true,
      env,
    });
    if (result.status !== 0) {
      console.error(
        `Error: Command "${command} ${args.join(" ")}" failed with exit code ${result.status}`
      );
      process.exit(result.status ?? 1);
    }
  }

  // 2. Client Generation & Pre-Build Specifications (Phase 1)
  await runPhase("Phase 1: Prisma Client Generation", (markSkipped) => {
    if (isPrismaClientFresh(buildCwd)) {
      console.log(
        "\n--- Phase 1: Prisma Client already fresh on disk; skipping prisma generate ---"
      );
      markSkipped();
      return;
    }
    console.log("\n--- Phase 1: Generating Prisma Client ---");
    runStep("npx", ["prisma", "generate"]);
  });

  await runPhase("Phase 1.2: OpenAPI Specification", () => {
    console.log(
      "\n--- Phase 1.2: Verifying & Generating OpenAPI Specification ---"
    );
    runStep("npx", ["tsx", "scripts/generate-openapi.ts"]);
  });

  await runPhase("Phase 1.3: Terminology Glossary", () => {
    console.log(
      "\n--- Phase 1.3: Verifying Terminology Glossary & Template Compiler Integrity ---"
    );
    runStep("npx", ["tsx", "scripts/verify-terms.ts"]);
  });

  // 2.6. Type Checking Phase (Phase 1.4). Runs before migrations so a type
  // error never touches the database, and in its own process because inside
  // `next build` the checker started while the build still held ~5.7 GB of
  // webpack state, which with tsc's ~2.7 GB overran Vercel's 8 GB machine
  // (#2100). next.config.ts skips Next's own check, so this phase is the
  // build's type gate. Since ADR 0072 it runs the TypeScript 7 compiler,
  // which peaked at about 3.0 GB resident here against 3.3 GB for 6.0.
  // Invoked directly (instead of `npm run typecheck`) so npm's `pretypecheck`
  // hook does not trigger a duplicate `prisma generate` after Phase 1.
  await runPhase("Phase 1.4: Type Checking", () => {
    console.log("\n--- Phase 1.4: Type Checking (Standalone Process) ---");
    // Clear `.next/types` before `next typegen` so a rebuild over an existing
    // `.next/` cannot fail on stale route types (such as a downloaded build's
    // Sentry tunnel stub or a deleted route) that `next typegen` does not prune.
    fs.rmSync(path.join(buildCwd, ".next", "types"), {
      recursive: true,
      force: true,
    });
    runStep("npx", ["next", "typegen"]);
    runStep("node", [
      "node_modules/@typescript/native/bin/tsc",
      "--noEmit",
      "--checkers",
      "2",
    ]);
  });

  // 3. Pre-Build Offline Migration Validation (Phase 1.5)
  await runPhase("Phase 1.5: Offline Migration Validation", () => {
    console.log(
      "\n--- Phase 1.5: Offline Migration Integrity and Safety Validation ---"
    );
    runStep("npm", ["run", "check:migrations"]);
  });

  // 3.2. Production Migrations (Phase 1.6, ADR 0049)
  //
  // Vercel's production build of `main` is the only release path, so it applies
  // pending migrations before compiling anything. Only a build running on Vercel
  // for the production environment migrates: preview builds share the same Neon
  // credentials, and CI and local builds must stay offline. Migrations need the
  // unpooled endpoint (see prisma.config.ts), which the Neon integration
  // provisions as DATABASE_URL_UNPOOLED. A failure here stops the build, so
  // nothing is promoted over a schema it was not built against.
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production") {
    await runPhase("Phase 1.6: Production Migrations", () => {
      console.log("\n--- Phase 1.6: Applying Production Migrations ---");
      const migrationUrl = process.env.DATABASE_URL_UNPOOLED;
      if (!migrationUrl) {
        console.error(
          "Error: DATABASE_URL_UNPOOLED is not set. Production migrations need the " +
            "unpooled Neon endpoint; reconnect the Neon integration in Vercel."
        );
        process.exit(1);
      }
      runStep("npx", ["prisma", "migrate", "deploy"], {
        ...process.env,
        DIRECT_URL: migrationUrl,
      });
    });

    // 3.3. Production Blog Sync (Phase 1.7)
    //
    // Synchronize bundled Git blog posts into Neon right after migrations so
    // editorial rewrites and new posts reach readers and Systems Dispatch
    // immediately on deploy. Guarded by a bounded timeout and fail-safe
    // warning so transient Neon or Upstash Redis issues never block a release.
    if (process.env.DATABASE_URL) {
      await runPhase("Phase 1.7: Production Blog Sync", () => {
        console.log("\n--- Phase 1.7: Syncing Git Blog Posts to Neon ---");
        const syncArgs = [
          "--no-install",
          "tsx",
          "scripts/sync-blog-posts.ts",
          "--commit",
        ];
        console.log(`Executing: npx ${syncArgs.join(" ")}`);
        const result = spawnSync("npx", syncArgs, {
          stdio: "inherit",
          shell: true,
          env: process.env,
          timeout: BLOG_SYNC_TIMEOUT_MS,
        });
        if (result.error || result.status !== 0) {
          const isTimeout = result.error && result.error.code === "ETIMEDOUT";
          const detail = isTimeout
            ? `timed out after ${BLOG_SYNC_TIMEOUT_MS}ms`
            : result.error
              ? result.error.message
              : `exited with code ${result.status ?? "unknown"}`;
          console.warn(
            `Warning: Production blog sync ${detail}; continuing build so transient database or Redis errors do not block deploys.`
          );
        }
      });
    }
  }

  // 3.5. Documentation Compilation Phase (Phase 1.8)
  //
  // Skipped on Vercel: the TypeDoc reference in docs/ is never served, CI's
  // drift check already verifies it on the same commit, and the prebuild step
  // has written the llms.txt files compile-docs would regenerate. On Vercel it
  // cost about a minute per deploy and rewrote pages nobody ships.
  await runPhase("Phase 1.8: Documentation Compilation", (markSkipped) => {
    if (process.env.VERCEL === "1") {
      console.log(
        "\n--- Phase 1.8: Documentation compilation skipped on Vercel (CI checks it) ---"
      );
      markSkipped();
    } else {
      console.log(
        "\n--- Phase 1.8: Strictly Compiling and Verifying Documentation ---"
      );
      runStep("npm", ["run", "compile-docs"]);
    }
  });

  // 4. Application Compilation Phase (Phase 2)
  // Under VERCEL=1, @sentry/nextjs writes an untracked app/sentry-tunnel/route.js
  // during `next build` (assuming Vercel discards the checkout afterwards) and
  // Next.js emits .next/types/app/sentry-tunnel/route.ts importing it. Clean both
  // up immediately after `next build` (even on failure) so the checkout stays
  // clean for writeBuildProvenance() and downstream jobs that download .next/
  // without app/sentry-tunnel do not fail typecheck with TS2307.
  await runPhase("Phase 2: Frontend Compilation (next build)", () => {
    console.log("\n--- Phase 2: Compiling Frontend Application ---");
    const cleanupSentryTunnel = () =>
      cleanEphemeralSentryTunnel(hadSentryTunnelBeforeBuild, buildCwd);
    process.once("exit", cleanupSentryTunnel);
    try {
      runStep("npx", ["next", "build", "--turbopack"]);
    } finally {
      process.removeListener("exit", cleanupSentryTunnel);
      cleanupSentryTunnel();
    }
  });

  // 4.2. Post-Build Service Worker Compilation Phase (Phase 2.2)
  // Compiles app/sw.ts into public/sw.js with the precache manifest from
  // .next/static and public/ after Turbopack finishes, without emitting
  // public/sw.js.map.
  await runPhase("Phase 2.2: Service Worker Compilation (Serwist)", () => {
    console.log(
      "\n--- Phase 2.2: Compiling Service Worker (Post-Build Serwist) ---"
    );
    runStep("npx", ["tsx", "scripts/build-sw.ts"]);
  });

  // 4.5. Standalone Engine Asset Target Compilation & Budget Validation Phase (Phase 2.5)
  // Runs after `next build` because Next's distDir cleanup removes custom
  // subdirectories under `.next/` before compiling.
  await runPhase("Phase 2.5: Standalone Engine Build", () => {
    console.log(
      "\n--- Phase 2.5: Compiling & Verifying Standalone Engine Asset Target ---"
    );
    runStep("npx", ["tsx", "scripts/build-standalone-engine.ts"]);
  });

  // 5. Build Provenance (Phase 3, #1769): lets `bench:pages --assert` reuse
  // this build instead of rebuilding, but only when the record proves a clean
  // build of the exact revision it is about to measure.
  await runPhase("Phase 3: Build Provenance", () => {
    writeBuildProvenance(sourceBeforeBuild);
  });

  const totalElapsedMs = performance.now() - pipelineStartMs;
  console.log("\n--- Build Timing Summary ---");
  for (const entry of phaseTimings) {
    const suffix = entry.skipped ? " (skipped)" : "";
    console.log(`  ${entry.label}: ${formatSeconds(entry.elapsedMs)}${suffix}`);
  }
  console.log(`  Total: ${formatSeconds(totalElapsedMs)}`);

  console.log("\n--- Build Pipeline Completed Successfully! ---");
  process.exit(0);
}

const buildPipeline = runBuildPipeline();
if (require.main === module) {
  buildPipeline.catch(() => {
    console.error("Build pipeline failed before completing.");
    process.exit(1);
  });
} else {
  module.exports = buildPipeline;
}
