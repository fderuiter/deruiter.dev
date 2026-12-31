// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OSS_CREDITS_CACHE_DIR,
  OSS_CREDITS_OUTPUTS,
  computeOssCreditsInputHash,
  restoreOssCreditsCache,
  runPostinstall,
  saveOssCreditsCache,
  shouldSkipOssCredits,
  shouldSkipPostinstall,
} from "../scripts/postinstall.mjs";

const tempDirs: string[] = [];

const SAMPLE_CREDITS = `${JSON.stringify({ schemaVersion: 1, packages: [] }, null, 2)}\n`;
const SAMPLE_FACTS = `${JSON.stringify(
  {
    schemaVersion: 1,
    packages: {
      "example@1.0.0": {
        integrity: "sha512-abc",
        homepage: null,
        repository: null,
        author: "Example",
        licenses: [],
        notices: [],
      },
    },
    texts: {},
  },
  null,
  2
)}\n`;
const SAMPLE_NOTICES = "Third-party notices\n";

function writeFile(root: string, rel: string, content: string): void {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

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

function seedOssCreditsInputs(root: string): void {
  writeFile(root, "package-lock.json", '{"lockfileVersion":3}\n');
  writeFile(root, "package.json", '{"name":"fixture","version":"1.0.0"}\n');
  writeFile(root, "scripts/oss-credits.ts", "export const credits = 1;\n");
  writeFile(root, "scripts/oss-credits-fetch.ts", "export const fetchV = 1;\n");
  writeFile(root, "lib/oss-credits/presets.ts", "export const presets = 1;\n");
  writeFile(
    root,
    "lib/oss-credits/internal/build.ts",
    "export const build = 1;\n"
  );
  writeFile(
    root,
    "lib/clinical-standards/profile.ts",
    "export const profile = 1;\n"
  );
}

function writeOssCreditsOutputs(
  root: string,
  outputs: readonly string[] = OSS_CREDITS_OUTPUTS
): void {
  const sampleByRel: Record<string, string> = {
    "lib/oss-credits/internal/credits.generated.json": SAMPLE_CREDITS,
    "lib/oss-credits/internal/registry-facts.generated.json": SAMPLE_FACTS,
    "public/third-party-notices.txt": SAMPLE_NOTICES,
  };
  for (const rel of outputs) {
    writeFile(root, rel, sampleByRel[rel] ?? "{}\n");
  }
}

function removeOssCreditsOutputs(root: string): void {
  for (const rel of OSS_CREDITS_OUTPUTS) {
    fs.rmSync(path.join(root, rel), { force: true });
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

describe("Vercel OSS credits cache in .next/cache/oss-credits", () => {
  it("computes a deterministic input hash sensitive to generator sources and lockfile, ignoring generated JSON", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(root);

    const baseline = computeOssCreditsInputHash(root);
    expect(baseline).toMatch(/^[a-f0-9]{64}$/);
    expect(computeOssCreditsInputHash(root)).toBe(baseline);

    // Generated JSON under lib/oss-credits/internal/ must not perturb the hash.
    writeOssCreditsOutputs(root);
    expect(computeOssCreditsInputHash(root)).toBe(baseline);

    // Changing any tracked input must invalidate the hash.
    const trackedMutations: Array<[string, string]> = [
      ["package-lock.json", '{"lockfileVersion":3,"packages":{"a":{}}}\n'],
      ["package.json", '{"name":"fixture","version":"1.0.1"}\n'],
      ["scripts/oss-credits.ts", "export const credits = 2;\n"],
      ["scripts/oss-credits-fetch.ts", "export const fetchV = 2;\n"],
      ["lib/oss-credits/presets.ts", "export const presets = 2;\n"],
      ["lib/oss-credits/internal/build.ts", "export const build = 2;\n"],
      ["lib/clinical-standards/profile.ts", "export const profile = 2;\n"],
    ];

    for (const [rel, mutated] of trackedMutations) {
      const mutatedRoot = makeFakeRoot(["prisma", "tsx"]);
      seedOssCreditsInputs(mutatedRoot);
      writeFile(mutatedRoot, rel, mutated);
      expect(
        computeOssCreditsInputHash(mutatedRoot),
        `expected hash change when ${rel} changes`
      ).not.toBe(baseline);
    }
  });

  it("restores all three files and skips scripts/oss-credits.ts on an exact Vercel cache hit", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(root);
    writeOssCreditsOutputs(root);

    const inputHash = computeOssCreditsInputHash(root);
    expect(saveOssCreditsCache(root, inputHash)).toBe(true);

    const manifestPath = path.join(
      root,
      OSS_CREDITS_CACHE_DIR,
      "manifest.json"
    );
    expect(JSON.parse(fs.readFileSync(manifestPath, "utf8"))).toEqual({
      schemaVersion: 1,
      inputHash,
    });

    // Simulate a fresh Vercel install where gitignored outputs are absent.
    removeOssCreditsOutputs(root);
    expect(shouldSkipOssCredits({ root, env: { VERCEL: "1" } })).toBe(true);
    expect(shouldSkipOssCredits({ root, env: { VERCEL: "true" } })).toBe(true);

    const exec = vi.fn();
    runPostinstall(root, { VERCEL: "1" }, { exec, platform: "linux" });

    // Prisma generate ran, but scripts/oss-credits.ts was skipped.
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith(
      path.join(root, "node_modules", ".bin", "prisma"),
      ["generate"],
      { cwd: root, stdio: "inherit" }
    );

    expect(
      fs.readFileSync(
        path.join(root, "lib/oss-credits/internal/credits.generated.json"),
        "utf8"
      )
    ).toBe(SAMPLE_CREDITS);
    expect(
      fs.readFileSync(
        path.join(
          root,
          "lib/oss-credits/internal/registry-facts.generated.json"
        ),
        "utf8"
      )
    ).toBe(SAMPLE_FACTS);
    expect(
      fs.readFileSync(path.join(root, "public/third-party-notices.txt"), "utf8")
    ).toBe(SAMPLE_NOTICES);
  });

  it("invalidates cache when package-lock.json or lib/oss-credits/presets.ts changes, seeds registry-facts, and refreshes cache after generation", () => {
    for (const [changedFile, updatedContent] of [
      ["package-lock.json", '{"lockfileVersion":3,"packages":{"b":{}}}\n'],
      ["lib/oss-credits/presets.ts", "export const presets = 2;\n"],
    ] as const) {
      const root = makeFakeRoot(["prisma", "tsx"]);
      seedOssCreditsInputs(root);
      writeOssCreditsOutputs(root);

      const oldHash = computeOssCreditsInputHash(root);
      expect(saveOssCreditsCache(root, oldHash)).toBe(true);

      // Simulate dependency or preset change on next Vercel deploy.
      removeOssCreditsOutputs(root);
      writeFile(root, changedFile, updatedContent);
      const newHash = computeOssCreditsInputHash(root);
      expect(newHash).not.toBe(oldHash);
      expect(shouldSkipOssCredits({ root, env: { VERCEL: "1" } })).toBe(false);

      const updatedCredits = `${JSON.stringify({ schemaVersion: 1, packages: ["updated"] }, null, 2)}\n`;
      let sawSeededFactsDuringGen = false;

      const exec = vi.fn((cmd: string, args: readonly string[]) => {
        if (args.includes(path.join(root, "scripts", "oss-credits.ts"))) {
          const factsPath = path.join(
            root,
            "lib/oss-credits/internal/registry-facts.generated.json"
          );
          sawSeededFactsDuringGen =
            fs.existsSync(factsPath) &&
            fs.readFileSync(factsPath, "utf8") === SAMPLE_FACTS;
          writeFile(
            root,
            "lib/oss-credits/internal/credits.generated.json",
            updatedCredits
          );
          writeFile(
            root,
            "lib/oss-credits/internal/registry-facts.generated.json",
            SAMPLE_FACTS
          );
          writeFile(root, "public/third-party-notices.txt", SAMPLE_NOTICES);
        }
      });

      runPostinstall(root, { VERCEL: "1" }, { exec, platform: "linux" });

      expect(sawSeededFactsDuringGen).toBe(true);
      expect(exec).toHaveBeenCalledTimes(2);
      expect(exec.mock.calls[1]?.[1]).toEqual([
        "--import",
        "tsx",
        path.join(root, "scripts", "oss-credits.ts"),
      ]);

      // Cache manifest and files are updated for the new input hash.
      const manifest = JSON.parse(
        fs.readFileSync(
          path.join(root, OSS_CREDITS_CACHE_DIR, "manifest.json"),
          "utf8"
        )
      );
      expect(manifest).toEqual({ schemaVersion: 1, inputHash: newHash });
      expect(
        fs.readFileSync(
          path.join(root, OSS_CREDITS_CACHE_DIR, "credits.generated.json"),
          "utf8"
        )
      ).toBe(updatedCredits);
    }
  });

  it("seeds registry-facts.generated.json only when absent and valid", () => {
    const root = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(root);
    writeOssCreditsOutputs(root);
    expect(saveOssCreditsCache(root, "stale-hash")).toBe(true);

    // When target facts file already exists, do not overwrite it.
    const existingFacts = `${JSON.stringify({ schemaVersion: 1, packages: { existing: {} }, texts: {} })}\n`;
    removeOssCreditsOutputs(root);
    writeFile(
      root,
      "lib/oss-credits/internal/registry-facts.generated.json",
      existingFacts
    );
    expect(restoreOssCreditsCache(root, "new-hash")).toEqual({
      restored: false,
      seededFacts: false,
    });
    expect(
      fs.readFileSync(
        path.join(
          root,
          "lib/oss-credits/internal/registry-facts.generated.json"
        ),
        "utf8"
      )
    ).toBe(existingFacts);

    // When target facts file is absent, seed it from cache.
    fs.rmSync(
      path.join(root, "lib/oss-credits/internal/registry-facts.generated.json")
    );
    expect(restoreOssCreditsCache(root, "new-hash")).toEqual({
      restored: false,
      seededFacts: true,
    });
    expect(
      fs.readFileSync(
        path.join(
          root,
          "lib/oss-credits/internal/registry-facts.generated.json"
        ),
        "utf8"
      )
    ).toBe(SAMPLE_FACTS);
  });

  it("falls back cleanly without throwing on corrupt, missing, empty, or unreadable cache entries", () => {
    // 1. Corrupt manifest.json still seeds valid registry-facts.generated.json
    const corruptManifestRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(corruptManifestRoot);
    writeOssCreditsOutputs(corruptManifestRoot);
    const hash = computeOssCreditsInputHash(corruptManifestRoot);
    saveOssCreditsCache(corruptManifestRoot, hash);
    removeOssCreditsOutputs(corruptManifestRoot);
    writeFile(
      corruptManifestRoot,
      `${OSS_CREDITS_CACHE_DIR}/manifest.json`,
      "{ not-valid-json"
    );
    expect(
      shouldSkipOssCredits({ root: corruptManifestRoot, env: { VERCEL: "1" } })
    ).toBe(false);
    expect(restoreOssCreditsCache(corruptManifestRoot, hash)).toEqual({
      restored: false,
      seededFacts: true,
    });

    // 2. Corrupt registry-facts.generated.json is never seeded
    const corruptFactsRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(corruptFactsRoot);
    writeOssCreditsOutputs(corruptFactsRoot);
    saveOssCreditsCache(corruptFactsRoot, hash);
    removeOssCreditsOutputs(corruptFactsRoot);
    writeFile(
      corruptFactsRoot,
      `${OSS_CREDITS_CACHE_DIR}/registry-facts.generated.json`,
      "{ broken"
    );
    expect(restoreOssCreditsCache(corruptFactsRoot, hash)).toEqual({
      restored: false,
      seededFacts: false,
    });
    expect(
      fs.existsSync(
        path.join(
          corruptFactsRoot,
          "lib/oss-credits/internal/registry-facts.generated.json"
        )
      )
    ).toBe(false);

    // 3. Empty cached file rejects exact hit
    const emptyFileRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(emptyFileRoot);
    writeOssCreditsOutputs(emptyFileRoot);
    saveOssCreditsCache(emptyFileRoot, hash);
    removeOssCreditsOutputs(emptyFileRoot);
    writeFile(
      emptyFileRoot,
      `${OSS_CREDITS_CACHE_DIR}/third-party-notices.txt`,
      ""
    );
    expect(
      shouldSkipOssCredits({ root: emptyFileRoot, env: { VERCEL: "1" } })
    ).toBe(false);
    expect(restoreOssCreditsCache(emptyFileRoot, hash)).toEqual({
      restored: false,
      seededFacts: true,
    });

    // 4. Missing cached file rejects exact hit
    const missingFileRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(missingFileRoot);
    writeOssCreditsOutputs(missingFileRoot);
    saveOssCreditsCache(missingFileRoot, hash);
    removeOssCreditsOutputs(missingFileRoot);
    fs.rmSync(
      path.join(
        missingFileRoot,
        OSS_CREDITS_CACHE_DIR,
        "credits.generated.json"
      )
    );
    expect(
      shouldSkipOssCredits({ root: missingFileRoot, env: { VERCEL: "1" } })
    ).toBe(false);

    // 5. Filesystem error (cache path blocked by a regular file) falls back cleanly
    const fsErrorRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(fsErrorRoot);
    writeFile(fsErrorRoot, OSS_CREDITS_CACHE_DIR, "not-a-directory");
    expect(restoreOssCreditsCache(fsErrorRoot, hash)).toEqual({
      restored: false,
      seededFacts: false,
    });
    expect(saveOssCreditsCache(fsErrorRoot, hash)).toBe(false);

    const exec = vi.fn((_cmd: string, args: readonly string[]) => {
      if (args.includes(path.join(fsErrorRoot, "scripts", "oss-credits.ts"))) {
        writeOssCreditsOutputs(fsErrorRoot);
      }
    });
    expect(() =>
      runPostinstall(fsErrorRoot, { VERCEL: "1" }, { exec, platform: "linux" })
    ).not.toThrow();
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it("keeps local (non-Vercel) and CI (SKIP_OSS_CREDITS, OSS_CREDITS_CACHED) behavior unchanged", () => {
    // Local install ignores .next/cache/oss-credits and runs scripts/oss-credits.ts
    const localRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(localRoot);
    writeOssCreditsOutputs(localRoot);
    const hash = computeOssCreditsInputHash(localRoot);
    saveOssCreditsCache(localRoot, hash);
    removeOssCreditsOutputs(localRoot);

    const localExec = vi.fn();
    runPostinstall(localRoot, {}, { exec: localExec, platform: "linux" });
    expect(localExec).toHaveBeenCalledTimes(2);
    expect(localExec.mock.calls[1]?.[1]).toEqual([
      "--import",
      "tsx",
      path.join(localRoot, "scripts", "oss-credits.ts"),
    ]);

    // SKIP_OSS_CREDITS=1 skips scripts/oss-credits.ts even when VERCEL=1 without restoring cache
    const skipRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(skipRoot);
    writeOssCreditsOutputs(skipRoot);
    saveOssCreditsCache(skipRoot, computeOssCreditsInputHash(skipRoot));
    removeOssCreditsOutputs(skipRoot);

    const skipExec = vi.fn();
    runPostinstall(
      skipRoot,
      { SKIP_OSS_CREDITS: "1", VERCEL: "1" },
      { exec: skipExec, platform: "linux" }
    );
    expect(skipExec).toHaveBeenCalledTimes(1);
    expect(
      fs.existsSync(
        path.join(skipRoot, "lib/oss-credits/internal/credits.generated.json")
      )
    ).toBe(false);

    // OSS_CREDITS_CACHED=1 skips when all outputs exist, runs when absent
    const ciRoot = makeFakeRoot(["prisma", "tsx"]);
    seedOssCreditsInputs(ciRoot);
    const ciExecMiss = vi.fn();
    runPostinstall(
      ciRoot,
      { OSS_CREDITS_CACHED: "1" },
      { exec: ciExecMiss, platform: "linux" }
    );
    expect(ciExecMiss).toHaveBeenCalledTimes(2);

    writeOssCreditsOutputs(ciRoot);
    const ciExecHit = vi.fn();
    runPostinstall(
      ciRoot,
      { OSS_CREDITS_CACHED: "1" },
      { exec: ciExecHit, platform: "linux" }
    );
    expect(ciExecHit).toHaveBeenCalledTimes(1);
  });
});
