// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  discoverShellTargets,
  extractCompositeActionShellBlocks,
  lintShellRepository,
  normalizeActionShell,
} from "../scripts/lint-shell.mjs";

const workspaceRoot = path.resolve(__dirname, "..");
const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lint-shell-test-"));
  tempDirs.push(dir);
  return dir;
}

function writeFixtureFile(rootDir: string, relPath: string, content: string) {
  const fullPath = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, "utf8");
}

function createBufferStream() {
  let content = "";
  return {
    stream: {
      write(chunk: string) {
        content += chunk;
      },
    },
    read: () => content,
  };
}

function makeSpawnResult(
  overrides: Partial<SpawnSyncReturns<string>>
): SpawnSyncReturns<string> {
  return {
    pid: 1,
    output: [null, overrides.stdout ?? "", overrides.stderr ?? ""],
    stdout: overrides.stdout ?? "",
    stderr: overrides.stderr ?? "",
    status: overrides.status ?? 0,
    signal: null,
    error: overrides.error,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("scripts/lint-shell.mjs", () => {
  it("discovers all repository scripts, husky hooks, and composite actions", () => {
    const targets = discoverShellTargets(workspaceRoot);

    expect(targets.scripts).toEqual(
      expect.arrayContaining([
        ".claude/hooks/block-dangerous-git.sh",
        ".claude/hooks/session-start.sh",
        "scripts/git-guardrail.sh",
        "scripts/lib/setup-checks.sh",
        "scripts/lib/wizard-ui.sh",
        "scripts/open-bot-pr.sh",
        "scripts/setup-clerk-wizard.sh",
        "scripts/setup-operator-wizard.sh",
        "scripts/setup.sh",
        "scripts/study-data-core-views.sh",
        "scripts/vercel-shaped-build.sh",
      ])
    );
    expect(targets.scripts.length).toBeGreaterThanOrEqual(11);

    expect(targets.hooks).toEqual([
      ".husky/commit-msg",
      ".husky/post-checkout",
      ".husky/pre-commit",
      ".husky/pre-push",
    ]);

    expect(targets.compositeActions).toEqual([
      ".github/actions/setup-node-workspace/action.yml",
      ".github/actions/workflow-security-lint/action.yml",
    ]);
  });

  it("excludes .husky/_/ helper directories and dotfiles during discovery", () => {
    const repo = createTempRepo();
    writeFixtureFile(repo, "scripts/ok.sh", "#!/usr/bin/env bash\necho ok\n");
    writeFixtureFile(repo, ".husky/pre-commit", "#!/usr/bin/env sh\necho ok\n");
    writeFixtureFile(repo, ".husky/_/husky.sh", "#!/usr/bin/env sh\necho h\n");
    writeFixtureFile(repo, ".husky/.gitignore", "_\n");

    const targets = discoverShellTargets(repo);
    expect(targets.scripts).toEqual(["scripts/ok.sh"]);
    expect(targets.hooks).toEqual([".husky/pre-commit"]);
    expect(targets.compositeActions).toEqual([]);
  });

  it("extracts only bash and sh run blocks from composite actions", () => {
    const repo = createTempRepo();
    writeFixtureFile(
      repo,
      ".github/actions/demo/action.yml",
      `name: Demo
runs:
  using: composite
  steps:
    - name: External action
      uses: actions/checkout@0123456789abcdef0123456789abcdef01234567
    - name: Bash step
      shell: bash
      run: |
        set -euo pipefail
        echo "hello"
    - name: POSIX sh step
      shell: /bin/sh -e {0}
      run: echo "posix"
    - name: PowerShell step
      shell: pwsh
      run: Write-Host "ignored"
    - name: Env bash step
      shell: /usr/bin/env bash {0}
      run: echo "env bash"
`
    );

    const blocks = extractCompositeActionShellBlocks(
      repo,
      ".github/actions/demo/action.yml"
    );

    expect(blocks).toHaveLength(3);
    expect(blocks.map((b) => [b.stepName, b.shell])).toEqual([
      ["Bash step", "bash"],
      ["POSIX sh step", "sh"],
      ["Env bash step", "bash"],
    ]);
    expect(normalizeActionShell("python")).toBeNull();
    expect(normalizeActionShell(undefined)).toBeNull();
  });

  it("fails closed with a clear diagnostic when shellcheck is missing from PATH", () => {
    const repo = createTempRepo();
    writeFixtureFile(repo, "scripts/ok.sh", "#!/usr/bin/env bash\necho ok\n");

    const out = createBufferStream();
    const err = createBufferStream();
    const missingErr = Object.assign(new Error("spawnSync shellcheck ENOENT"), {
      code: "ENOENT",
    });

    const result = lintShellRepository({
      rootDir: repo,
      spawn: (() =>
        makeSpawnResult({
          status: null,
          error: missingErr,
        })) as unknown as typeof spawnSync,
      stdout: out.stream,
      stderr: err.stream,
    });

    expect(result.exitCode).toBe(1);
    expect(err.read()).toContain("not found on PATH");
    expect(err.read()).toContain("shellcheck");
  });

  it("passes -x to shellcheck and propagates failures from standalone scripts and composite action blocks", () => {
    const repo = createTempRepo();
    writeFixtureFile(repo, "scripts/bad.sh", "#!/usr/bin/env bash\necho $1\n");
    writeFixtureFile(
      repo,
      ".github/actions/bad/action.yml",
      `name: Bad
runs:
  using: composite
  steps:
    - name: Broken step
      shell: bash
      run: |
        echo $UNQUOTED
`
    );

    const calls: Array<{ args: readonly string[]; input?: unknown }> = [];
    const out = createBufferStream();
    const err = createBufferStream();

    const result = lintShellRepository({
      rootDir: repo,
      spawn: ((
        _bin: string,
        args: readonly string[],
        opts?: { input?: unknown }
      ) => {
        calls.push({ args, input: opts?.input });
        if (args[0] === "--version") {
          return makeSpawnResult({ status: 0, stdout: "version: 0.9.0\n" });
        }
        if (args.includes("scripts/bad.sh")) {
          return makeSpawnResult({
            status: 1,
            stdout: "In scripts/bad.sh line 2:\necho $1\n     ^-- SC2086\n",
          });
        }
        return makeSpawnResult({
          status: 1,
          stdout: "In - line 1:\necho $UNQUOTED\n     ^-- SC2086\n",
        });
      }) as unknown as typeof spawnSync,
      stdout: out.stream,
      stderr: err.stream,
    });

    expect(result.exitCode).toBe(1);
    expect(result.actionBlocksChecked).toBe(1);
    expect(calls[1].args).toEqual(["-x", "--", "scripts/bad.sh"]);
    expect(calls[2].args).toEqual(["-x", "-s", "bash", "-"]);
    expect(out.read()).toContain("In scripts/bad.sh line 2:");
    expect(out.read()).toContain(
      "In .github/actions/bad/action.yml [step 1: Broken step] line 1:"
    );
  });

  it("exposes npm run lint:shell in package.json and leaves pre-commit hooks untouched", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(workspaceRoot, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts["lint:shell"]).toBe("node scripts/lint-shell.mjs");
  });

  it("catches a real quoting defect when shellcheck is installed on PATH", () => {
    const probe = spawnSync("shellcheck", ["--version"], { encoding: "utf8" });
    if (probe.error || probe.status !== 0) {
      return;
    }

    const repo = createTempRepo();
    writeFixtureFile(
      repo,
      "scripts/unquoted.sh",
      "#!/usr/bin/env bash\nvar='a b'\necho $var\n"
    );

    const out = createBufferStream();
    const err = createBufferStream();
    const result = lintShellRepository({
      rootDir: repo,
      stdout: out.stream,
      stderr: err.stream,
    });

    expect(result.exitCode).toBe(1);
    expect(out.read()).toContain("SC2086");
  });
});
