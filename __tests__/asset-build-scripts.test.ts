// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateBrandIcons } from "../scripts/generate-brand-icons";
import { generateTheme, renderDesignManifest } from "../scripts/generate-theme";
import { designManifest } from "../lib/design-manifest";
import { FORMATTING_EXCLUDED_ARTIFACTS } from "../lib/dx/generated-artifacts";

const workspaceRoot = process.cwd();
const tsxCli = path.join(workspaceRoot, "node_modules/tsx/dist/cli.mjs");
const standaloneScript = path.join(
  workspaceRoot,
  "scripts/build-standalone-engine.ts"
);
const trackedOutputs = [...FORMATTING_EXCLUDED_ARTIFACTS];

describe("asset generation and staging workflow", () => {
  let temporaryRoot: string;
  let sourceSnapshots: Map<string, Buffer>;

  beforeAll(() => {
    temporaryRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "portfolio-assets-test-")
    );
    sourceSnapshots = new Map(
      trackedOutputs.map((relativePath) => [
        relativePath,
        fs.readFileSync(path.join(workspaceRoot, relativePath)),
      ])
    );
  });

  afterAll(() => {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it("generates deterministic icon and theme outputs outside the workspace without public duplicates", async () => {
    const iconOutputRoot = path.join(temporaryRoot, "icons");
    const themeOutputPath = path.join(
      temporaryRoot,
      "theme",
      "design-manifest.ts"
    );

    await generateBrandIcons({
      sourceRoot: workspaceRoot,
      outputRoot: iconOutputRoot,
    });
    const firstTheme = generateTheme({
      sourceRoot: workspaceRoot,
      outputPath: themeOutputPath,
    });
    const firstIcon = fs.readFileSync(
      path.join(iconOutputRoot, "app/favicon.ico")
    );

    await generateBrandIcons({
      sourceRoot: workspaceRoot,
      outputRoot: iconOutputRoot,
    });
    const secondTheme = generateTheme({
      sourceRoot: workspaceRoot,
      outputPath: themeOutputPath,
    });
    const secondIcon = fs.readFileSync(
      path.join(iconOutputRoot, "app/favicon.ico")
    );

    expect(firstTheme).toBe(secondTheme);
    expect(renderDesignManifest(workspaceRoot)).toBe(firstTheme);
    expect(firstIcon.equals(secondIcon)).toBe(true);
    expect(fs.existsSync(path.join(iconOutputRoot, "app/icon.svg"))).toBe(true);
    expect(
      fs.existsSync(path.join(iconOutputRoot, "public/icon-maskable-512.png"))
    ).toBe(true);
    expect(fs.existsSync(path.join(iconOutputRoot, "public/favicon.svg"))).toBe(
      false
    );
    expect(fs.existsSync(path.join(iconOutputRoot, "public/favicon.ico"))).toBe(
      false
    );
  });

  it("builds a single standalone bundle in an isolated directory and leaves no failed output", () => {
    const outputDir = path.join(temporaryRoot, "standalone");
    const build = (directory: string, maxSizeBytes?: number) =>
      execFileSync(
        process.execPath,
        [
          tsxCli,
          standaloneScript,
          "--source-root",
          workspaceRoot,
          "--output-dir",
          directory,
          ...(maxSizeBytes ? ["--max-size-bytes", String(maxSizeBytes)] : []),
        ],
        { cwd: workspaceRoot, stdio: "pipe" }
      );
    build(outputDir);
    const firstBuild = fs.readFileSync(
      path.join(outputDir, "garmin-engine.js")
    );

    build(outputDir);
    expect(
      fs
        .readFileSync(path.join(outputDir, "garmin-engine.js"))
        .equals(firstBuild)
    ).toBe(true);
    expect(fs.existsSync(path.join(outputDir, "monkey-c-mayhem.js"))).toBe(
      false
    );

    const rejectedOutputDir = path.join(temporaryRoot, "rejected-standalone");
    expect(() => build(rejectedOutputDir, 1)).toThrow();
    expect(fs.existsSync(rejectedOutputDir)).toBe(false);
  });

  it("preserves all tracked generator destinations during validation", () => {
    for (const [relativePath, snapshot] of sourceSnapshots) {
      expect(
        fs.readFileSync(path.join(workspaceRoot, relativePath)).equals(snapshot)
      ).toBe(true);
    }
  });

  it("regenerates the committed design manifest byte for byte", () => {
    const committedPath = path.join(workspaceRoot, "lib/design-manifest.ts");
    const committed = fs.readFileSync(committedPath, "utf8");
    const regenerated = generateTheme({
      sourceRoot: workspaceRoot,
      outputPath: path.join(temporaryRoot, "committed-parity-manifest.ts"),
    });

    expect(regenerated).toBe(committed);
  });

  it("annotates generated tokens with the CSS variable they compile from", () => {
    const regenerated = generateTheme({
      sourceRoot: workspaceRoot,
      outputPath: path.join(temporaryRoot, "annotated-manifest.ts"),
    });

    expect(regenerated).toContain("/** Original CSS Variable: --background */");
    expect(regenerated).toContain(
      "/** Original CSS Variable: --layout-masonry-padding-with-stats */"
    );
    expect(regenerated).toContain(
      "/** Original CSS Variable: --breakpoint-2xl */"
    );
    expect(regenerated).toContain("/** Font stack for sans-serif */");
  });

  it("exports strongly typed runtime design tokens", () => {
    expect(designManifest.colors.background).toBeDefined();
    expect(designManifest.typography.fonts.sans).toContain(
      "var(--font-atkinson)"
    );
    expect(designManifest.typography.fonts.heading).toContain(
      "var(--font-lexend)"
    );
    expect(designManifest.motion.springs).toBeDefined();
  });

  it("runs formatting before linting, covers .mts, .cts, and .md files, and skips generated artifacts", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lintStagedConfig = require("../lint-staged.config.cjs") as Record<
      string,
      (files: string[]) => string[]
    >;
    const commands = lintStagedConfig["*"]([
      "/repo/components/Example File.tsx",
      "/repo/vitest.config.mts",
      "/repo/config/custom.cts",
      "/repo/public/icon-maskable-512.png",
      "/repo/lib/design-manifest.ts",
      "/repo/app/icon.svg",
      "/repo/docs/guide.md",
    ]);

    expect(commands).toHaveLength(3);
    expect(commands[0]).toContain("prettier");
    expect(commands[0]).toContain("Example File.tsx");
    expect(commands[0]).toContain("vitest.config.mts");
    expect(commands[0]).toContain("custom.cts");
    expect(commands[0]).toContain("guide.md");
    expect(commands[0]).not.toContain("icon-maskable-512.png");
    expect(commands[0]).not.toContain("design-manifest.ts");
    expect(commands[0]).not.toContain("icon.svg");
    expect(commands[1]).toContain("eslint --fix");
    expect(commands[1]).toContain("--max-warnings=0");
    expect(commands[1]).toContain("Example File.tsx");
    expect(commands[1]).toContain("vitest.config.mts");
    expect(commands[1]).toContain("custom.cts");
    expect(commands[1]).not.toContain("design-manifest.ts");
    expect(commands[1]).not.toContain("guide.md");
    expect(commands[2]).toContain("markdownlint");
    expect(commands[2]).toContain("guide.md");
    expect(commands[2]).not.toContain("Example File.tsx");
    expect(commands[2]).not.toContain("design-manifest.ts");
    expect(commands).not.toContain("npm run lint:readme");
  });

  it("appends npm run lint:readme once when root docs or docs/assets SVGs are staged", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lintStagedConfig = require("../lint-staged.config.cjs") as Record<
      string,
      (files: string[]) => string[]
    >;

    const matchedCases = [
      ["/repo/README.md"],
      ["C:\\repo\\CONTRIBUTING.md"],
      [path.join(workspaceRoot, "SECURITY.md")],
      ["/repo/docs/assets/architecture.svg"],
      ["C:\\repo\\docs\\assets\\banner.svg"],
      ["docs/assets/diagram.svg"],
    ];

    for (const files of matchedCases) {
      const commands = lintStagedConfig["*"](files);
      expect(
        commands.filter((command) => command === "npm run lint:readme")
      ).toHaveLength(1);
    }

    const multiFileCommands = lintStagedConfig["*"]([
      "/repo/README.md",
      "C:\\repo\\CONTRIBUTING.md",
      "/repo/SECURITY.md",
      "/repo/docs/assets/architecture.svg",
    ]);
    expect(multiFileCommands[0]).toContain("prettier");
    expect(multiFileCommands[1]).toContain("markdownlint");
    expect(multiFileCommands[1]).toContain("README.md");
    expect(multiFileCommands[1]).toContain("CONTRIBUTING.md");
    expect(multiFileCommands[1]).toContain("SECURITY.md");
    expect(multiFileCommands[1]).not.toContain("architecture.svg");
    expect(multiFileCommands[2]).toBe("npm run lint:readme");
    expect(
      multiFileCommands.filter((command) => command === "npm run lint:readme")
    ).toHaveLength(1);

    const unrelatedCommands = lintStagedConfig["*"]([
      "/repo/docs/guide.md",
      "/repo/docs/README.md",
      path.join(workspaceRoot, "docs/agents/invariants/README.md"),
      "/repo/app/icon.svg",
    ]);
    expect(unrelatedCommands).not.toContain("npm run lint:readme");
  });

  it("reports unused eslint-disable directives in eslint.config.mjs", async () => {
    const { default: eslintConfig } =
      (await import("../eslint.config.mjs")) as {
        default: Array<{
          linterOptions?: { reportUnusedDisableDirectives?: unknown };
        }>;
      };
    const setting = eslintConfig
      .filter(
        (block) =>
          block.linterOptions?.reportUnusedDisableDirectives !== undefined
      )
      .at(-1)?.linterOptions?.reportUnusedDisableDirectives;
    expect(["warn", "error"]).toContain(setting);
  });

  it("keeps test setup non-mutating", () => {
    const packageJson = JSON.parse(
      fs.readFileSync(path.join(workspaceRoot, "package.json"), "utf8")
    );
    expect(packageJson.scripts.pretest).toBe("prisma generate");
  });
});
