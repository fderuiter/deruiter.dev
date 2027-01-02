// @vitest-environment node
/* eslint-disable */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import child_process from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

// Everything the production preflight (scripts/vercel-production-preflight.js)
// requires, with fake values, so production-path tests reach the steps they
// exercise. The preflight's own cases live in vercel-production-preflight.test.ts.
function setProductionConfig() {
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "production";
  process.env.DATABASE_URL = "postgresql://pooled.neon.test/db";
  process.env.DATABASE_URL_UNPOOLED = "postgresql://unpooled.neon.test/db";
  process.env.CRON_SECRET = "cron-fake";
  process.env.UPSTASH_REDIS_REST_URL = "https://cache.upstash.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "tok-fake";
  process.env.NODE_OPTIONS = "--experimental-require-module";
}

describe("build.js script execution", () => {
  let originalEnv: NodeJS.ProcessEnv;
  let exitMock: any;
  let spawnSpy: any;
  let cwdSpy: any;
  let tempCwd: string;

  it("never invokes optional headroom probing during a production build", async () => {
    setProductionConfig();
    delete process.env.VERCEL_TOKEN;
    const execSpy = vi.spyOn(child_process, "execFileSync");
    try {
      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 0"
      );
      expect(execSpy).not.toHaveBeenCalled();
    } finally {
      execSpy.mockRestore();
    }
  });

  beforeEach(() => {
    // Clear require cache for scripts/build.js so it executes on each require call
    delete require.cache[require.resolve("../scripts/build.js")];

    originalEnv = { ...process.env };
    tempCwd = fs.mkdtempSync(path.join(os.tmpdir(), "build-test-cwd-"));
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tempCwd);
    exitMock = vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`Process exited with code ${code}`);
    });
    spawnSpy = vi
      .spyOn(child_process, "spawnSync")
      .mockImplementation(() => ({ status: 0 }) as any);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ result: "PONG" }),
      }))
    );
  });

  afterEach(() => {
    process.env = originalEnv;
    cwdSpy.mockRestore();
    fs.rmSync(tempCwd, { recursive: true, force: true });
    exitMock.mockRestore();
    spawnSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("runs generate, check:migrations, and next build offline without prisma migrate deploy", async () => {
    process.env.VERCEL_ENV = "preview";
    process.env.DATABASE_URL = "postgresql://db:5432";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    // It should have called prisma generate, check:migrations, and next build
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "generate"],
      expect.any(Object)
    );
    expect(spawnSpy).toHaveBeenCalledWith(
      "npm",
      ["run", "check:migrations"],
      expect.any(Object)
    );
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "next", "build", "--turbopack"],
      expect.any(Object)
    );
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "tsx", "scripts/build-sw.ts"],
      expect.any(Object)
    );

    // It MUST NOT execute live migration deploy
    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "migrate", "deploy"],
      expect.any(Object)
    );

    // It should exit with 0
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it("replaces an inherited heap cap with the build's own, so every environment compiles under one limit", async () => {
    process.env.VERCEL_ENV = "preview";
    process.env.NODE_OPTIONS =
      "--experimental-require-module --max-old-space-size=8192";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    const nextBuild = spawnSpy.mock.calls.find((c: any[]) =>
      c[1].includes("next")
    );
    const flags = String(nextBuild[2].env.NODE_OPTIONS).split(/\s+/);
    expect(flags).toContain("--experimental-require-module");
    expect(
      flags.filter((f: string) => f.startsWith("--max-old-space-size"))
    ).toEqual(["--max-old-space-size=3072"]);
  });

  it("replaces the underscore spelling of the heap flag that Vercel's NODE_OPTIONS used", async () => {
    process.env.VERCEL_ENV = "preview";
    process.env.NODE_OPTIONS =
      "--max_old_space_size=8192 --experimental-require-module";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    const nextBuild = spawnSpy.mock.calls.find((c: any[]) =>
      c[1].includes("next")
    );
    const flags = String(nextBuild[2].env.NODE_OPTIONS).split(/\s+/);
    expect(flags).toContain("--experimental-require-module");
    expect(
      flags.filter((f: string) => /^--max[-_]old[-_]space[-_]size/.test(f))
    ).toEqual(["--max-old-space-size=3072"]);
    expect(nextBuild[2].env.MALLOC_ARENA_MAX).toBe("2");
  });

  it("compiles the TypeDoc reference outside Vercel and skips it on Vercel, where CI already checks it", async () => {
    const compilesDocs = () =>
      spawnSpy.mock.calls.some(
        (c: any[]) => c[0] === "npm" && c[1].includes("compile-docs")
      );

    process.env.VERCEL_ENV = "preview";
    delete process.env.VERCEL;
    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );
    expect(compilesDocs()).toBe(true);

    delete require.cache[require.resolve("../scripts/build.js")];
    spawnSpy.mockClear();
    setProductionConfig();
    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );
    expect(compilesDocs()).toBe(false);
  });

  it("type-checks in its own phase before migrations and before next build (#2100)", async () => {
    process.env.VERCEL_ENV = "preview";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    const calls = spawnSpy.mock.calls.map(
      (c: any[]) => `${c[0]} ${c[1].join(" ")}`
    );
    const typegenIndex = calls.indexOf("npx --no-install next typegen");
    const tscIndex = calls.indexOf(
      "node node_modules/@typescript/native/bin/tsc --noEmit --checkers 2"
    );
    expect(typegenIndex).toBeGreaterThan(-1);
    expect(tscIndex).toBe(typegenIndex + 1);
    // Must not invoke `npm run typecheck`, which would trigger `pretypecheck`
    // (`prisma generate`) a redundant time.
    expect(calls).not.toContain("npm run typecheck");
    expect(tscIndex).toBeLessThan(
      calls.findIndex((c: string) => c.includes("check:migrations"))
    );
    expect(tscIndex).toBeLessThan(
      calls.findIndex((c: string) => c.includes("next build"))
    );
  });

  it("clears stale .next/types before running standalone typecheck so rebuilds over an existing .next/ cannot fail on deleted routes", async () => {
    process.env.VERCEL_ENV = "preview";
    const staleRouteType = path.join(
      tempCwd,
      ".next",
      "types",
      "app",
      "sentry-tunnel",
      "route.ts"
    );
    const preservedCacheFile = path.join(
      tempCwd,
      ".next",
      "cache",
      "webpack.pack"
    );
    fs.mkdirSync(path.dirname(staleRouteType), { recursive: true });
    fs.writeFileSync(
      staleRouteType,
      "import * as entry from '../../../../app/sentry-tunnel/route.js'\n"
    );
    fs.mkdirSync(path.dirname(preservedCacheFile), { recursive: true });
    fs.writeFileSync(preservedCacheFile, "cached\n");

    let typesClearedBeforeTypecheck = false;
    spawnSpy.mockImplementation((cmd: string, args: string[]) => {
      if (cmd === "npx" && args.includes("next") && args.includes("typegen")) {
        typesClearedBeforeTypecheck = !fs.existsSync(
          path.join(tempCwd, ".next", "types")
        );
      }
      return { status: 0 } as any;
    });

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    expect(typesClearedBeforeTypecheck).toBe(true);
    expect(fs.existsSync(preservedCacheFile)).toBe(true);
  });

  it("never executes prisma migrate deploy off Vercel, even if VERCEL_ENV is production", async () => {
    delete (process.env as any).VERCEL;
    process.env.VERCEL_ENV = "production";
    process.env.DATABASE_URL = "postgresql://db:5432";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    // It should have called prisma generate, generate-openapi, check:migrations, and then next build
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "generate"],
      expect.any(Object)
    );
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "tsx", "scripts/generate-openapi.ts"],
      expect.any(Object)
    );
    expect(spawnSpy).toHaveBeenCalledWith(
      "npm",
      ["run", "check:migrations"],
      expect.any(Object)
    );
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "next", "build", "--turbopack"],
      expect.any(Object)
    );

    // It MUST NOT execute live migration deploy in static compilation
    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "migrate", "deploy"],
      expect.any(Object)
    );

    // Verify ordering: check:migrations happens BEFORE next build
    const calls = spawnSpy.mock.calls.map(
      (c: any[]) => `${c[0]} ${c[1].join(" ")}`
    );
    const checkMigrationsIndex = calls.findIndex((c: string) =>
      c.includes("check:migrations")
    );
    const nextBuildIndex = calls.findIndex((c: string) =>
      c.includes("next build")
    );

    expect(checkMigrationsIndex).toBeGreaterThan(-1);
    expect(nextBuildIndex).toBeGreaterThan(checkMigrationsIndex);

    // It should exit with 0
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it("applies migrations on Vercel production builds, through the unpooled endpoint, before next build", async () => {
    setProductionConfig();

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    const calls = spawnSpy.mock.calls.map(
      (c: any[]) => `${c[0]} ${c[1].join(" ")}`
    );
    const migrateIndex = calls.indexOf(
      "npx --no-install prisma migrate deploy"
    );
    expect(migrateIndex).toBeGreaterThan(
      calls.indexOf("npm run check:migrations")
    );
    expect(
      calls.indexOf("npx --no-install next build --turbopack")
    ).toBeGreaterThan(migrateIndex);
    expect(spawnSpy.mock.calls[migrateIndex][2].env.DIRECT_URL).toBe(
      "postgresql://unpooled.neon.test/db"
    );
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it("does not migrate from a Vercel preview build", async () => {
    process.env.VERCEL = "1";
    process.env.VERCEL_ENV = "preview";
    process.env.DATABASE_URL_UNPOOLED = "postgresql://unpooled.example/db";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "migrate", "deploy"],
      expect.any(Object)
    );
  });

  it("stops a Vercel production build whose configuration fails the preflight before any step runs", async () => {
    setProductionConfig();
    delete (process.env as any).CRON_SECRET;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 1"
    );

    expect(exitMock).toHaveBeenCalledWith(1);
    // Nothing ran: no client generation, no migration, no compile, and the
    // offline dummy CRON_SECRET was never substituted for the missing one.
    expect(spawnSpy).not.toHaveBeenCalled();
    expect(process.env.CRON_SECRET).toBeUndefined();
    expect(errorSpy.mock.calls.flat().join("\n")).toContain(
      "CRON_SECRET is not set"
    );
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("fails a Vercel production build that has no unpooled endpoint", async () => {
    setProductionConfig();
    delete (process.env as any).DATABASE_URL_UNPOOLED;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 1"
    );

    expect(exitMock).toHaveBeenCalledWith(1);
    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "next", "build", "--turbopack"],
      expect.any(Object)
    );
    errorSpy.mockRestore();
  });

  it("sets dummy DATABASE_URL and DIRECT_URL if none are provided", async () => {
    process.env.VERCEL_ENV = "preview";
    delete (process.env as any).DATABASE_URL;
    delete (process.env as any).DIRECT_URL;

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    expect(process.env.DATABASE_URL).toBe(
      "postgresql://dummy:dummy@localhost:5432/dummy"
    );
    expect(process.env.DIRECT_URL).toBe(
      "postgresql://dummy:dummy@localhost:5432/dummy"
    );

    // Guard against credential leakage. scripts/build.js loads .env.local so a
    // local production build reaches the real database (issue #859), but it must
    // never do so under test: this assertion would otherwise print a live
    // connection string into the failure output.
    expect(process.env.DATABASE_URL).not.toContain("neon.tech");
    expect(process.env.DATABASE_URL).toContain("dummy");
  });

  it("fails immediately if a build step fails", async () => {
    process.env.VERCEL_ENV = "preview";

    // Mock spawnSync to fail on prisma generate (the first call)
    spawnSpy.mockImplementationOnce(() => ({ status: 123 }) as any);

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 123"
    );

    // It should have tried prisma generate
    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "generate"],
      expect.any(Object)
    );

    // It should NOT have tried next build
    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "next", "build"],
      expect.any(Object)
    );

    // It should exit with the failed code (123)
    expect(exitMock).toHaveBeenCalledWith(123);
  });

  it("stops before migration and redacts a rejected Upstash token", async () => {
    setProductionConfig();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 401 }))
    );

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 1"
    );

    expect(exitMock).toHaveBeenCalledWith(1);
    expect(spawnSpy).not.toHaveBeenCalled();
    const output = errorSpy.mock.calls.flat().join("\n");
    expect(output).toContain("UPSTASH_REDIS_REST_TOKEN was rejected");
    expect(output).not.toContain("tok-fake");
    errorSpy.mockRestore();
  });

  it("removes ephemeral app/sentry-tunnel and .next/types/app/sentry-tunnel created during VERCEL=1 next build, even on failure", async () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "build-sentry-tunnel-")
    );
    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tempDir);
    try {
      process.env.VERCEL = "1";
      delete (process.env as any).VERCEL_ENV;
      process.env.DATABASE_URL =
        "postgresql://dummy:dummy@127.0.0.1:59999/dummy";

      let sawCleanTreeDuringStandalone = false;
      spawnSpy.mockImplementation((cmd: string, args: string[]) => {
        if (cmd === "npx" && args.includes("next") && args.includes("build")) {
          fs.mkdirSync(path.join(tempDir, "app", "sentry-tunnel"), {
            recursive: true,
          });
          fs.writeFileSync(
            path.join(tempDir, "app", "sentry-tunnel", "route.js"),
            "export { POST } from '@sentry/nextjs/tunnel';\n"
          );
          fs.mkdirSync(
            path.join(tempDir, ".next", "types", "app", "sentry-tunnel"),
            { recursive: true }
          );
          fs.writeFileSync(
            path.join(
              tempDir,
              ".next",
              "types",
              "app",
              "sentry-tunnel",
              "route.ts"
            ),
            "import * as entry from '../../../../app/sentry-tunnel/route.js'\n"
          );
        }
        if (
          cmd === "npx" &&
          args.includes("scripts/build-standalone-engine.ts")
        ) {
          sawCleanTreeDuringStandalone =
            !fs.existsSync(path.join(tempDir, "app", "sentry-tunnel")) &&
            !fs.existsSync(
              path.join(tempDir, ".next", "types", "app", "sentry-tunnel")
            );
        }
        return { status: 0 } as any;
      });

      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 0"
      );
      expect(sawCleanTreeDuringStandalone).toBe(true);

      // Also cleans up when `next build` exits non-zero after writing the route.
      delete require.cache[require.resolve("../scripts/build.js")];
      spawnSpy.mockImplementation((cmd: string, args: string[]) => {
        if (cmd === "npx" && args.includes("next") && args.includes("build")) {
          fs.mkdirSync(path.join(tempDir, "app", "sentry-tunnel"), {
            recursive: true,
          });
          fs.mkdirSync(
            path.join(tempDir, ".next", "types", "app", "sentry-tunnel"),
            { recursive: true }
          );
          return { status: 2 } as any;
        }
        return { status: 0 } as any;
      });

      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 2"
      );
      expect(fs.existsSync(path.join(tempDir, "app", "sentry-tunnel"))).toBe(
        false
      );
      expect(
        fs.existsSync(
          path.join(tempDir, ".next", "types", "app", "sentry-tunnel")
        )
      ).toBe(false);
    } finally {
      cwdSpy.mockRestore();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("skips Phase 1 prisma generate when a fresh generated client already exists on disk", async () => {
    setProductionConfig();
    const schemaPath = path.join(tempCwd, "prisma", "schema.prisma");
    const clientPath = path.join(
      tempCwd,
      "app",
      "generated",
      "prisma",
      "client.ts"
    );
    fs.mkdirSync(path.dirname(schemaPath), { recursive: true });
    fs.mkdirSync(path.dirname(clientPath), { recursive: true });
    fs.writeFileSync(
      schemaPath,
      'generator client { provider = "prisma-client" }\n'
    );
    fs.writeFileSync(clientPath, "export class PrismaClient {}\n");
    const earlier = new Date("2026-01-01T00:00:00Z");
    const later = new Date("2026-01-01T00:01:00Z");
    fs.utimesSync(schemaPath, earlier, earlier);
    fs.utimesSync(clientPath, later, later);

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 0"
      );

      expect(spawnSpy).not.toHaveBeenCalledWith(
        "npx",
        ["--no-install", "prisma", "generate"],
        expect.any(Object)
      );
      expect(spawnSpy).not.toHaveBeenCalledWith(
        "npm",
        ["run", "typecheck"],
        expect.any(Object)
      );
      const output = logSpy.mock.calls.flat().join("\n");
      expect(output).toContain("skipping prisma generate");
      expect(output).toContain("Phase 1: Prisma Client Generation:");
      expect(output).toContain("(skipped)");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("regenerates Prisma client in Phase 1 when the generated client is older than prisma/schema.prisma", async () => {
    process.env.VERCEL_ENV = "preview";
    const schemaPath = path.join(tempCwd, "prisma", "schema.prisma");
    const clientPath = path.join(
      tempCwd,
      "app",
      "generated",
      "prisma",
      "client.ts"
    );
    fs.mkdirSync(path.dirname(schemaPath), { recursive: true });
    fs.mkdirSync(path.dirname(clientPath), { recursive: true });
    fs.writeFileSync(
      schemaPath,
      'generator client { provider = "prisma-client" }\n'
    );
    fs.writeFileSync(clientPath, "export class PrismaClient {}\n");
    const older = new Date("2026-01-01T00:00:00Z");
    const newer = new Date("2026-01-01T00:05:00Z");
    fs.utimesSync(clientPath, older, older);
    fs.utimesSync(schemaPath, newer, newer);

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    expect(spawnSpy).toHaveBeenCalledWith(
      "npx",
      ["--no-install", "prisma", "generate"],
      expect.any(Object)
    );
  });

  it("prints per-phase wall-clock timings and a total duration summary", async () => {
    setProductionConfig();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 0"
      );

      const output = logSpy.mock.calls.flat().join("\n");
      expect(output).toMatch(
        /\[timing\] Phase 1: Prisma Client Generation: \d+\.\d{2}s/
      );
      expect(output).toMatch(
        /\[timing\] Phase 1\.4: Type Checking: \d+\.\d{2}s/
      );
      expect(output).toMatch(
        /\[timing\] Phase 2: Frontend Compilation \(next build\): \d+\.\d{2}s/
      );
      expect(output).toContain("--- Build Timing Summary ---");
      expect(output).toMatch(/Total: \d+\.\d{2}s/);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("syncs Git blog posts on Vercel production builds after migrations and before next build with a bounded timeout", async () => {
    setProductionConfig();

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    const calls = spawnSpy.mock.calls.map(
      (c: any[]) => `${c[0]} ${c[1].join(" ")}`
    );
    const migrateIndex = calls.indexOf(
      "npx --no-install prisma migrate deploy"
    );
    const syncIndex = calls.indexOf(
      "npx --no-install tsx scripts/sync-blog-posts.ts --commit"
    );
    const nextBuildIndex = calls.indexOf(
      "npx --no-install next build --turbopack"
    );

    expect(syncIndex).toBeGreaterThan(migrateIndex);
    expect(nextBuildIndex).toBeGreaterThan(syncIndex);
    expect(spawnSpy.mock.calls[syncIndex][2].timeout).toBeGreaterThan(0);
    expect(exitMock).toHaveBeenCalledWith(0);
  });

  it("skips scripts/sync-blog-posts.ts on preview and local builds", async () => {
    // Vercel preview build
    process.env.VERCEL = "1";
    process.env.VERCEL_ENV = "preview";
    process.env.DATABASE_URL = "postgresql://preview.neon.test/db";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );
    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "tsx", "scripts/sync-blog-posts.ts", "--commit"],
      expect.any(Object)
    );

    // Local / CI build (even with VERCEL_ENV=production)
    delete require.cache[require.resolve("../scripts/build.js")];
    spawnSpy.mockClear();
    delete (process.env as any).VERCEL;
    process.env.VERCEL_ENV = "production";
    process.env.DATABASE_URL = "postgresql://local.test/db";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );
    expect(spawnSpy).not.toHaveBeenCalledWith(
      "npx",
      ["--no-install", "tsx", "scripts/sync-blog-posts.ts", "--commit"],
      expect.any(Object)
    );
  });

  it("warns and continues a production build when blog sync exits non-zero", async () => {
    setProductionConfig();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    spawnSpy.mockImplementation((cmd: string, args: string[]) => {
      if (cmd === "npx" && args.includes("scripts/sync-blog-posts.ts")) {
        return { status: 1 } as any;
      }
      return { status: 0 } as any;
    });

    try {
      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 0"
      );

      expect(spawnSpy).toHaveBeenCalledWith(
        "npx",
        ["--no-install", "next", "build", "--turbopack"],
        expect.any(Object)
      );
      expect(warnSpy.mock.calls.flat().join("\n")).toContain(
        "Production blog sync exited with code 1"
      );
      expect(exitMock).toHaveBeenCalledWith(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("warns and continues a production build when blog sync times out", async () => {
    setProductionConfig();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const timeoutErr = Object.assign(new Error("spawnSync npx ETIMEDOUT"), {
      code: "ETIMEDOUT",
    });
    spawnSpy.mockImplementation((cmd: string, args: string[]) => {
      if (cmd === "npx" && args.includes("scripts/sync-blog-posts.ts")) {
        return { status: null, error: timeoutErr } as any;
      }
      return { status: 0 } as any;
    });

    try {
      await expect(require("../scripts/build.js")).rejects.toThrow(
        "Process exited with code 0"
      );

      expect(spawnSpy).toHaveBeenCalledWith(
        "npx",
        ["--no-install", "next", "build", "--turbopack"],
        expect.any(Object)
      );
      expect(warnSpy.mock.calls.flat().join("\n")).toContain(
        "Production blog sync timed out after"
      );
      expect(exitMock).toHaveBeenCalledWith(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("invokes next build --turbopack followed immediately by the post-build Serwist compilation step", async () => {
    process.env.VERCEL_ENV = "preview";

    await expect(require("../scripts/build.js")).rejects.toThrow(
      "Process exited with code 0"
    );

    const calls = spawnSpy.mock.calls.map(
      (c: any[]) => `${c[0]} ${c[1].join(" ")}`
    );
    const turbopackIndex = calls.indexOf(
      "npx --no-install next build --turbopack"
    );
    const serwistIndex = calls.indexOf(
      "npx --no-install tsx scripts/build-sw.ts"
    );
    const standaloneIndex = calls.indexOf(
      "npx --no-install tsx scripts/build-standalone-engine.ts"
    );

    expect(turbopackIndex).toBeGreaterThan(-1);
    expect(serwistIndex).toBe(turbopackIndex + 1);
    expect(standaloneIndex).toBeGreaterThan(serwistIndex);
    expect(calls).not.toContain("npx --no-install next build --webpack");
  });
});
