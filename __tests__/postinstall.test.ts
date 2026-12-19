// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  OSS_CREDITS_OUTPUTS,
  shouldSkipOssCredits,
  shouldSkipPostinstall,
} from "../scripts/postinstall.mjs";

const tempDirs: string[] = [];

function makeFakeRoot(withBins: readonly string[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "postinstall-test-"));
  tempDirs.push(root);
  const binDir = path.join(root, "node_modules", ".bin");
  fs.mkdirSync(binDir, { recursive: true });
  for (const name of withBins) {
    fs.writeFileSync(path.join(binDir, name), "#!/bin/sh\n");
  }
  return root;
}

function writeOssCreditsOutputs(
  root: string,
  outputs: readonly string[] = OSS_CREDITS_OUTPUTS
): void {
  for (const rel of outputs) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "{}\n");
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("production-safe postinstall and prisma.config.ts", () => {
  it("skips postinstall when npm_config_omit includes dev", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    expect(
      shouldSkipPostinstall({
        root,
        platform: "linux",
        env: { npm_config_omit: "dev" },
      })
    ).toBe(true);
    expect(
      shouldSkipPostinstall({
        root,
        platform: "linux",
        env: { npm_config_omit: "optional, dev" },
      })
    ).toBe(true);
  });

  it("skips postinstall when prisma or tsx binaries are absent", () => {
    expect(
      shouldSkipPostinstall({
        root: makeFakeRoot(["prisma"]),
        platform: "linux",
        env: {},
      })
    ).toBe(true);
    expect(
      shouldSkipPostinstall({
        root: makeFakeRoot(["tsx"]),
        platform: "linux",
        env: {},
      })
    ).toBe(true);
  });

  it("runs postinstall when dev binaries exist and dev is not omitted", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    expect(
      shouldSkipPostinstall({
        root,
        platform: "linux",
        env: { npm_config_omit: "optional" },
      })
    ).toBe(false);
  });

  it("loads env files in prisma.config.ts via process.loadEnvFile without dotenv", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "prisma.config.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/\bdotenv\b/);
    expect(source).toContain("process.loadEnvFile");
    expect(source).toContain("fs.existsSync");
  });

  it("does not skip oss-credits by default during local installs", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    writeOssCreditsOutputs(root);
    expect(shouldSkipOssCredits({ root, env: {} })).toBe(false);
  });

  it("skips oss-credits when SKIP_OSS_CREDITS is enabled", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    expect(shouldSkipOssCredits({ root, env: { SKIP_OSS_CREDITS: "1" } })).toBe(
      true
    );
    expect(
      shouldSkipOssCredits({ root, env: { SKIP_OSS_CREDITS: "true" } })
    ).toBe(true);
  });

  it("skips oss-credits when OSS_CREDITS_CACHED is enabled and all generated files exist, but fails safe if any file is missing", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    expect(
      shouldSkipOssCredits({ root, env: { OSS_CREDITS_CACHED: "true" } })
    ).toBe(false);

    writeOssCreditsOutputs(root, OSS_CREDITS_OUTPUTS.slice(0, 2));
    expect(
      shouldSkipOssCredits({ root, env: { OSS_CREDITS_CACHED: "true" } })
    ).toBe(false);

    writeOssCreditsOutputs(root);
    expect(
      shouldSkipOssCredits({ root, env: { OSS_CREDITS_CACHED: "true" } })
    ).toBe(true);
    expect(
      shouldSkipOssCredits({ root, env: { OSS_CREDITS_CACHED: "1" } })
    ).toBe(true);
  });

  it("skips oss-credits on Vercel (VERCEL=1|true) when all generated files exist, and falls back if any file is missing", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    expect(shouldSkipOssCredits({ root, env: { VERCEL: "1" } })).toBe(false);

    writeOssCreditsOutputs(root);
    expect(shouldSkipOssCredits({ root, env: { VERCEL: "1" } })).toBe(true);
    expect(shouldSkipOssCredits({ root, env: { VERCEL: "true" } })).toBe(true);

    for (const rel of OSS_CREDITS_OUTPUTS) {
      const missingRoot = makeFakeRoot(["prisma", "tsx"]);
      writeOssCreditsOutputs(
        missingRoot,
        OSS_CREDITS_OUTPUTS.filter((item) => item !== rel)
      );
      expect(
        shouldSkipOssCredits({ root: missingRoot, env: { VERCEL: "1" } }),
        `expected fallback when ${rel} is missing`
      ).toBe(false);
    }
  });
});
