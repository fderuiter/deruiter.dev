// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import yaml from "yaml";
import { TYPECHECK_BUDGET_ARGS } from "../scripts/typecheck-budget";

interface ParsedWorkflowOrAction {
  jobs?: Record<
    string,
    {
      steps?: Array<{
        run?: unknown;
      }>;
    }
  >;
  runs?: {
    steps?: Array<{
      run?: unknown;
    }>;
  };
}

const ENV_ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELL_COMMAND_PREFIX_KEYWORDS = new Set([
  "then",
  "do",
  "else",
  "elif",
  "if",
  "while",
  "until",
  "!",
]);

const extractRunScriptsFromYaml = (content: string): string[] => {
  const doc = yaml
    .parseDocument(content, {
      strict: true,
      uniqueKeys: true,
    })
    .toJS() as ParsedWorkflowOrAction | null;

  if (!doc || typeof doc !== "object") return [];

  const scripts: string[] = [];
  for (const job of Object.values(doc.jobs ?? {})) {
    for (const step of job?.steps ?? []) {
      if (typeof step?.run === "string") {
        scripts.push(step.run);
      }
    }
  }
  for (const step of doc.runs?.steps ?? []) {
    if (typeof step?.run === "string") {
      scripts.push(step.run);
    }
  }
  return scripts;
};

const findClosingCommandSub = (script: string, startIndex: number): number => {
  let depth = 1;
  let inSingle = false;
  let inDouble = false;

  for (let i = startIndex; i < script.length; i += 1) {
    const ch = script[i];
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '"') {
        inDouble = false;
      } else if (ch === "$" && script[i + 1] === "(") {
        depth += 1;
        i += 1;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return script.length;
};

const extractShellCommands = (script: string): string[][] => {
  const commands: string[][] = [];
  let currentTokens: string[] = [];
  let token = "";
  let hasToken = false;
  let inSingle = false;
  let inDouble = false;
  const pendingHeredocs: Array<{ delimiter: string; stripTabs: boolean }> = [];

  const flushToken = () => {
    if (hasToken) {
      currentTokens.push(token);
      token = "";
      hasToken = false;
    }
  };

  const flushCommand = () => {
    flushToken();
    if (currentTokens.length === 0) return;

    let start = 0;
    while (start < currentTokens.length) {
      const candidate = currentTokens[start];
      if (
        SHELL_COMMAND_PREFIX_KEYWORDS.has(candidate) ||
        ENV_ASSIGNMENT_PATTERN.test(candidate)
      ) {
        start += 1;
      } else {
        break;
      }
    }

    if (start < currentTokens.length) {
      commands.push(currentTokens.slice(start));
    }
    currentTokens = [];
  };

  for (let i = 0; i < script.length; i += 1) {
    const ch = script[i];

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        token += ch;
        hasToken = true;
      }
      continue;
    }

    if (inDouble) {
      if (ch === "\\" && i + 1 < script.length) {
        if (script[i + 1] === "\n") {
          i += 1;
          continue;
        }
        if (script[i + 1] === "\r" && script[i + 2] === "\n") {
          i += 2;
          continue;
        }
        token += script[i + 1];
        hasToken = true;
        i += 1;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
        hasToken = true;
        continue;
      }
      if (ch === "$" && script[i + 1] === "(" && script[i + 2] === "(") {
        const end = script.indexOf("))", i + 3);
        const closeIndex = end === -1 ? script.length : end + 1;
        token += script.slice(i, closeIndex + 1);
        hasToken = true;
        i = closeIndex;
        continue;
      }
      if (ch === "$" && script[i + 1] === "(") {
        const closeIndex = findClosingCommandSub(script, i + 2);
        const nested = script.slice(i + 2, closeIndex);
        commands.push(...extractShellCommands(nested));
        token += script.slice(i, closeIndex + 1);
        hasToken = true;
        i = closeIndex;
        continue;
      }
      token += ch;
      hasToken = true;
      continue;
    }

    if (ch === "\\") {
      if (script[i + 1] === "\n") {
        i += 1;
        continue;
      }
      if (script[i + 1] === "\r" && script[i + 2] === "\n") {
        i += 2;
        continue;
      }
      if (i + 1 < script.length) {
        token += script[i + 1];
        hasToken = true;
        i += 1;
      }
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      hasToken = true;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      hasToken = true;
      continue;
    }

    if (ch === "#" && !hasToken) {
      const nl = script.indexOf("\n", i);
      if (nl === -1) break;
      i = nl - 1;
      continue;
    }

    if (ch === "$" && script[i + 1] === "(" && script[i + 2] === "(") {
      const end = script.indexOf("))", i + 3);
      const closeIndex = end === -1 ? script.length : end + 1;
      token += script.slice(i, closeIndex + 1);
      hasToken = true;
      i = closeIndex;
      continue;
    }

    if (ch === "$" && script[i + 1] === "(") {
      const closeIndex = findClosingCommandSub(script, i + 2);
      const nested = script.slice(i + 2, closeIndex);
      commands.push(...extractShellCommands(nested));
      token += script.slice(i, closeIndex + 1);
      hasToken = true;
      i = closeIndex;
      continue;
    }

    if (ch === "<" && script[i + 1] === "<" && script[i + 2] !== "<") {
      flushToken();
      let j = i + 2;
      let stripTabs = false;
      if (script[j] === "-") {
        stripTabs = true;
        j += 1;
      }
      while (j < script.length && (script[j] === " " || script[j] === "\t")) {
        j += 1;
      }
      let delimiter = "";
      while (j < script.length && !/[\s;|&()]/.test(script[j])) {
        if (script[j] !== "'" && script[j] !== '"' && script[j] !== "\\") {
          delimiter += script[j];
        }
        j += 1;
      }
      if (delimiter.length > 0) {
        pendingHeredocs.push({ delimiter, stripTabs });
      }
      i = j - 1;
      continue;
    }

    if (ch === "\n") {
      flushCommand();
      while (pendingHeredocs.length > 0) {
        const heredoc = pendingHeredocs.shift();
        if (!heredoc) break;
        while (i + 1 < script.length) {
          const lineStart = i + 1;
          const nextNl = script.indexOf("\n", lineStart);
          const lineEnd = nextNl === -1 ? script.length : nextNl;
          const rawLine = script.slice(lineStart, lineEnd).replace(/\r$/, "");
          const comparable = heredoc.stripTabs
            ? rawLine.replace(/^\t+/, "")
            : rawLine;
          i = nextNl === -1 ? script.length : nextNl;
          if (comparable === heredoc.delimiter) {
            break;
          }
        }
      }
      continue;
    }

    if (ch === "\r" || ch === " " || ch === "\t") {
      flushToken();
      continue;
    }

    if (ch === ">" && script[i + 1] === "&") {
      flushToken();
      i += 1;
      continue;
    }

    if (
      (ch === "&" && script[i + 1] === "&") ||
      (ch === "|" && script[i + 1] === "|")
    ) {
      flushCommand();
      i += 1;
      continue;
    }

    if (ch === ";" || ch === "|" || ch === "&" || ch === "(" || ch === ")") {
      flushCommand();
      continue;
    }

    token += ch;
    hasToken = true;
  }

  flushCommand();
  return commands;
};

const findBareProjectBinaryCommands = (
  script: string,
  binaries: readonly string[]
): string[] => {
  const binarySet = new Set(binaries);
  const offenders: string[] = [];
  for (const tokens of extractShellCommands(script)) {
    if (binarySet.has(tokens[0])) {
      offenders.push(tokens.join(" "));
    }
  }
  return offenders;
};

const findUnpinnedNpxCommands = (script: string): string[] => {
  const offenders: string[] = [];
  for (const tokens of extractShellCommands(script)) {
    if (tokens[0] === "npx" && tokens[1] !== "--no-install") {
      offenders.push(tokens.join(" "));
    }
  }
  return offenders;
};

/**
 * A GitHub Actions `run:` step is a plain shell; unlike an `npm run` script it
 * does not put `node_modules/.bin` on PATH. A bare `tsc` therefore resolves to
 * whatever the runner image happens to ship globally rather than the compiler
 * pinned in package-lock.json, so the gate silently stops checking the code
 * against the toolchain the project actually uses.
 *
 * That is not hypothetical: CI once failed a typecheck on a lib.dom change
 * absent from the pinned TypeScript, an error no lockfile-faithful install
 * could reproduce.
 */
describe("CI Workflow Toolchain Pinning", () => {
  const workflowDir = path.join(process.cwd(), ".github/workflows");

  /** Binaries supplied by devDependencies, never by the runner image. */
  const projectBinaries = [
    "tsc",
    "eslint",
    "vitest",
    "prisma",
    "next",
    "playwright",
    "depcruise",
    "markdownlint",
    "tsx",
    "typedoc",
    "prettier",
    "stryker",
    "husky",
    "lint-staged",
    "concurrently",
  ];

  const workflowFiles = fs
    .readdirSync(workflowDir)
    .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"));

  const actionsDir = path.join(process.cwd(), ".github/actions");
  const compositeActionFiles = fs.existsSync(actionsDir)
    ? fs
        .readdirSync(actionsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) => {
          const dir = path.join(actionsDir, entry.name);
          return ["action.yml", "action.yaml"]
            .filter((file) => fs.existsSync(path.join(dir, file)))
            .map((file) => `.github/actions/${entry.name}/${file}`);
        })
        .sort()
    : [];

  const ciYamlFiles = [
    ...workflowFiles.map((file) => `.github/workflows/${file}`),
    ...compositeActionFiles,
  ];

  it("finds workflow files to inspect", () => {
    expect(workflowFiles.length).toBeGreaterThan(0);
    expect(compositeActionFiles).toContain(
      ".github/actions/setup-node-workspace/action.yml"
    );
  });

  it.each(ciYamlFiles)(
    "%s invokes project binaries through npm or npx, never bare",
    (relPath) => {
      const content = fs.readFileSync(
        path.join(process.cwd(), relPath),
        "utf8"
      );
      const offenders = extractRunScriptsFromYaml(content).flatMap((script) =>
        findBareProjectBinaryCommands(script, projectBinaries)
      );

      expect(offenders).toEqual([]);
    }
  );

  it.each(ciYamlFiles)(
    "%s passes --no-install to every executed npx command so workflows never fetch unpinned packages",
    (relPath) => {
      const content = fs.readFileSync(
        path.join(process.cwd(), relPath),
        "utf8"
      );
      const unpinnedNpx = extractRunScriptsFromYaml(content).flatMap((script) =>
        findUnpinnedNpxCommands(script)
      );

      expect(unpinnedNpx).toEqual([]);
    }
  );

  describe("YAML run extraction and shell command-position scanner", () => {
    it("catches bare project binaries in unnamed - run: steps, env-prefixed commands, chained statements, and command substitutions", () => {
      const syntheticWorkflow = `
jobs:
  check:
    steps:
      - run: prettier --check .
      - run: |
          CI=true stryker run
          echo "starting" && husky
          false || lint-staged
          echo ok; concurrently "npm:a" "npm:b"
          cat list.txt | eslint --stdin
          if [ -f package.json ]; then tsc --noEmit; fi
          for f in a b; do vitest run "$f"; done
          VERSION=$(prettier --version)
          echo "$(tsx scripts/check.ts)"
`;
      const offenders = extractRunScriptsFromYaml(syntheticWorkflow).flatMap(
        (script) => findBareProjectBinaryCommands(script, projectBinaries)
      );

      expect(offenders).toEqual([
        "prettier --check .",
        "stryker run",
        "husky",
        "lint-staged",
        "concurrently npm:a npm:b",
        "eslint --stdin",
        "tsc --noEmit",
        "vitest run $f",
        "prettier --version",
        "tsx scripts/check.ts",
      ]);
    });

    it("catches unpinned npx in unnamed - run: steps, env-prefixed commands, chained statements, and command substitutions", () => {
      const syntheticAction = `
runs:
  using: composite
  steps:
    - run: npx tsx scripts/a.ts
    - run: |
        NODE_ENV=test npx vitest run
        echo ok && npx prettier --check .
        OUT="$(npx tsx scripts/b.ts)"
        npx --no-install tsx scripts/ok.ts
`;
      const unpinnedNpx = extractRunScriptsFromYaml(syntheticAction).flatMap(
        (script) => findUnpinnedNpxCommands(script)
      );

      expect(unpinnedNpx).toEqual([
        "npx tsx scripts/a.ts",
        "npx vitest run",
        "npx prettier --check .",
        "npx tsx scripts/b.ts",
      ]);
    });

    it("ignores shell comments, quoted string arguments, variable assignments, and heredocs", () => {
      const safeWorkflow = `
jobs:
  safe:
    steps:
      - run: |
          # tsc --noEmit && npx tsx scripts/commented.ts
          echo "npx tsx scripts/study-data-core.ts record"
          echo 'prettier --check . && stryker run'
          next="1.2.3"
          if [ "$major" -eq 0 ]; then next="0.$((minor + 1)).0"; fi
          body=$(cat <<EOF
          The next weekly run; prettier and npx tsx in prose.
          EOF
          )
          npm run lint && npx --no-install prettier --check .
`;
      const scripts = extractRunScriptsFromYaml(safeWorkflow);
      expect(
        scripts.flatMap((s) =>
          findBareProjectBinaryCommands(s, projectBinaries)
        )
      ).toEqual([]);
      expect(scripts.flatMap((s) => findUnpinnedNpxCommands(s))).toEqual([]);
    });
  });

  it("runs the typecheck gate through the pinned compiler", () => {
    const ciPath = path.join(workflowDir, "ci.yml");
    const ci = fs.readFileSync(ciPath, "utf8");
    const typeCheckStep = ci
      .split("- name:")
      .find((section) => section.includes("Type Check"));

    expect(typeCheckStep).toBeDefined();
    expect(typeCheckStep).toContain("npm run typecheck");
    expect(typeCheckStep).not.toMatch(/^\s*tsc\s/m);

    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    // `next typegen` first, so the check covers the generated route types that
    // Next's own in-build checker used to (#2100). The compiler is TypeScript 7
    // by its explicit path: `.bin/tsc` can link to the TypeScript 6 copy that
    // ESLint, TypeDoc and Next.js load as a library (ADR 0072).
    expect(pkg.scripts.typecheck).toBe(
      "next typegen && node node_modules/@typescript/native/bin/tsc --noEmit --checkers 2"
    );
  });

  /**
   * ADR 0072: TypeScript 7 ships no JavaScript API until 7.1, so `typescript`
   * stays the 6.0 compatibility package for every tool that imports it, and
   * the TypeScript 7 compiler sits beside it under an alias. Swapping either
   * one silently breaks linting, TypeDoc and the Next.js build, or puts the
   * type check back on TypeScript 6.
   */
  it("pins TypeScript 7 as the compiler and TypeScript 6 as the library", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    ) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies["@typescript/native"]).toMatch(
      /^npm:typescript@\^7\./
    );
    expect(pkg.devDependencies.typescript).toMatch(
      /^npm:@typescript\/typescript6@\^6\./
    );
  });

  /**
   * The 6.0 compatibility package ships no tsserver, so VS Code's built-in
   * TypeScript support (the fallback when the TypeScript 7 extension is off,
   * and the only host for the Next.js language service plugin) needs the
   * real 6.0 install it re-exports.
   */
  it("points the editor fallback at a TypeScript 6 install with a tsserver", () => {
    const settings = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), ".vscode/settings.json"), "utf8")
    ) as Record<string, string>;
    const tsdk = settings["typescript.tsdk"];
    expect(tsdk).toBe("node_modules/@typescript/old/lib");
    expect(fs.existsSync(path.join(process.cwd(), tsdk, "tsserver.js"))).toBe(
      true
    );
  });

  it("never runs a bare tsc from a package script", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    const bare = Object.entries(pkg.scripts).filter(([, script]) =>
      /(^|[\s"&|;])tsc(\s|"|$)/.test(script)
    );
    expect(bare).toEqual([]);
  });

  /**
   * #2014, #2743, ADR 0072: CI checks the whole program cold and fails when
   * the compiler reports more memory than the budget, so growth fails the
   * pull request before it reaches the production build's type-check phase.
   * The TypeScript 7 compiler is a Go binary, so a V8 heap flag no longer
   * bounds it; the budget reads the compiler's own "Memory used" figure.
   */
  it("runs a cold typecheck in CI under a memory budget", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts["typecheck:budget"]).toBe(
      "next typegen && tsx scripts/typecheck-budget.ts"
    );

    expect(TYPECHECK_BUDGET_ARGS).toEqual(
      expect.arrayContaining([
        "--incremental",
        "false",
        "--extendedDiagnostics",
      ])
    );
    const checkers = TYPECHECK_BUDGET_ARGS.indexOf("--checkers");
    expect(TYPECHECK_BUDGET_ARGS[checkers + 1]).toBe("2");

    const ci = fs.readFileSync(path.join(workflowDir, "ci.yml"), "utf8");
    const typeCheckStep = ci
      .split("- name:")
      .find((section) => section.includes("Type Check"));
    expect(typeCheckStep).toContain("npm run typecheck:budget");
  });

  /**
   * #1771: the browser jobs run in the official Playwright image instead of
   * downloading browsers. The image's browsers must be the ones the locked
   * @playwright/test drives, so a Dependabot bump of either one fails here
   * until the other follows.
   */
  describe("Playwright container image (#1771)", () => {
    const lock = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package-lock.json"), "utf8")
    ) as { packages: Record<string, { version?: string }> };
    const locked = lock.packages["node_modules/@playwright/test"]?.version;
    const imagePattern =
      /image: mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:[0-9a-f]{64}$/gm;

    it("finds the locked @playwright/test version", () => {
      expect(locked).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it.each(workflowFiles)(
      "%s uses an image tag equal to the locked @playwright/test version",
      (file) => {
        const content = fs.readFileSync(path.join(workflowDir, file), "utf8");
        for (const match of content.matchAll(imagePattern)) {
          expect(match[1]).toBe(locked);
        }
        expect(content).not.toMatch(
          /mcr\.microsoft\.com\/playwright:(?!v[\d.]+-noble@sha256:)/
        );
      }
    );

    it("runs every ci.yml job that drives a browser inside that image", () => {
      const ci = fs.readFileSync(path.join(workflowDir, "ci.yml"), "utf8");
      const lines = ci.split("\n");
      const headers = lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => /^ {2}[a-z][a-z0-9-]*:$/.test(line));
      const browserJobs = headers
        .map(({ line, index }, i) => ({
          job: line.trim().replace(/:$/, ""),
          block: lines
            .slice(index, headers[i + 1]?.index ?? lines.length)
            .join("\n"),
        }))
        .filter(({ block }) =>
          /playwright test|bench:pages|test:ci:shard/.test(block)
        );
      expect(browserJobs.map(({ job }) => job).sort()).toEqual(
        [
          "bench-gate",
          "cross-device-matrix",
          "device-gate",
          "heavy-gate",
          "unit-gate",
        ].sort()
      );
      for (const { job, block } of browserJobs) {
        expect(block, job).toMatch(imagePattern);
        expect(block, job).toMatch(/options: --user 1001 --ipc=host/);
        expect(block, job).toMatch(/runs-on: ubuntu-latest/);
      }
    });
  });

  describe("Postgres 17 container digest parity & Dependabot coverage", () => {
    const postgresDockerfile = fs.readFileSync(
      path.join(process.cwd(), "infra/docker/postgres/Dockerfile"),
      "utf8"
    );
    const canonicalMatch = postgresDockerfile.match(
      /^FROM\s+(postgres:17@sha256:[0-9a-f]{64})\s*$/m
    );
    const canonicalPin = canonicalMatch?.[1] ?? "";
    const postgresPinPattern = /postgres:17@sha256:[0-9a-f]{64}/g;

    it("pins postgres:17 by SHA-256 digest in infra/docker/postgres/Dockerfile", () => {
      expect(canonicalPin).toMatch(/^postgres:17@sha256:[0-9a-f]{64}$/);
    });

    it.each([
      ".github/workflows/ci.yml",
      ".github/workflows/neon-backup.yml",
      "scripts/migration-replay.ts",
    ])("enforces postgres:17 digest parity in %s", (relPath) => {
      const content = fs.readFileSync(
        path.join(process.cwd(), relPath),
        "utf8"
      );
      const pins = [...content.matchAll(postgresPinPattern)].map((m) => m[0]);
      expect(pins.length).toBeGreaterThan(0);
      for (const pin of pins) {
        expect(pin).toBe(canonicalPin);
      }
      expect(content).not.toMatch(/postgres:17(?!@sha256:[0-9a-f]{64})/);
      // Guard against unauthenticated Docker Hub 429 pull rate limits on shared
      // GitHub Actions runners by requiring the mirror.gcr.io/library prefix.
      const mirroredPins = [
        ...content.matchAll(
          /mirror\.gcr\.io\/library\/postgres:17@sha256:[0-9a-f]{64}/g
        ),
      ];
      expect(mirroredPins.length).toBe(pins.length);
    });

    it("tracks github-actions, docker, pip, nextjs (@next/env), and duckdb-wasm in .github/dependabot.yml", () => {
      const dependabot = fs.readFileSync(
        path.join(process.cwd(), ".github/dependabot.yml"),
        "utf8"
      );
      expect(dependabot).toMatch(/package-ecosystem:\s*"github-actions"/);
      expect(dependabot).toMatch(
        /package-ecosystem:\s*"docker"[\s\S]*?directory:\s*"\/infra\/docker\/postgres"/
      );
      expect(dependabot).toMatch(
        /package-ecosystem:\s*"pip"[\s\S]*?directory:\s*"\/scripts"/
      );
      expect(dependabot).toMatch(
        /package-ecosystem:\s*"pip"\s*\n\s*directory:\s*"\/scripts"\s*\n\s*open-pull-requests-limit:\s*0/
      );
      expect(dependabot).toMatch(
        /nextjs:\s*\n\s*patterns:\s*\n\s*-\s*"next"\s*\n\s*-\s*"@next\/env"\s*\n\s*-\s*"eslint-config-next"/
      );
      expect(dependabot).toMatch(
        /duckdb-wasm:\s*\n\s*patterns:\s*\n\s*-\s*"@duckdb\/duckdb-wasm"/
      );
    });
  });
});
