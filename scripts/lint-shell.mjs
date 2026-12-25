#!/usr/bin/env node
/**
 * Repository ShellCheck runner (`npm run lint:shell`).
 *
 * Discovers and lints:
 * - All standalone `.sh` scripts under `scripts/` and `.claude/hooks/`
 * - All Git hook files directly under `.husky/` (excluding `_/` and dotfiles)
 * - All `bash` and `sh` `run:` blocks inside `.github/actions/ * /action.yml`
 *
 * Runs `shellcheck` with `-x` (`--external-sources`) from the repository root
 * so `# shellcheck source=...` directives and library headers are actively
 * verified, and fails closed whenever `shellcheck` is missing from `PATH`.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import yaml from "yaml";

const SKIP_DIRS = new Set([".git", "node_modules"]);
const ACTION_FILENAMES = ["action.yml", "action.yaml"];

/**
 * Normalizes a relative path to forward slashes for deterministic output and
 * cross-platform test assertions.
 *
 * @param {string} rootDir
 * @param {string} fullPath
 * @returns {string}
 */
function toRepoRelative(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join("/");
}

/**
 * Recursively collects files matching `predicate` under `dirPath`.
 *
 * @param {string} rootDir
 * @param {string} dirPath
 * @param {(entryName: string) => boolean} predicate
 * @param {string[]} out
 */
function walkFiles(rootDir, dirPath, predicate, out) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rootDir, fullPath, predicate, out);
    } else if (entry.isFile() && predicate(entry.name)) {
      out.push(toRepoRelative(rootDir, fullPath));
    }
  }
}

/**
 * Discovers all repository shell lint targets under `rootDir`.
 *
 * @param {string} rootDir
 * @returns {{ scripts: string[]; hooks: string[]; compositeActions: string[] }}
 */
export function discoverShellTargets(rootDir) {
  const scripts = [];
  walkFiles(
    rootDir,
    path.join(rootDir, "scripts"),
    (name) => name.endsWith(".sh"),
    scripts
  );
  walkFiles(
    rootDir,
    path.join(rootDir, ".claude", "hooks"),
    (name) => name.endsWith(".sh"),
    scripts
  );
  scripts.sort();

  const hooks = [];
  const huskyDir = path.join(rootDir, ".husky");
  if (fs.existsSync(huskyDir)) {
    for (const entry of fs.readdirSync(huskyDir, { withFileTypes: true })) {
      if (entry.isFile() && !entry.name.startsWith(".")) {
        hooks.push(toRepoRelative(rootDir, path.join(huskyDir, entry.name)));
      }
    }
  }
  hooks.sort();

  const compositeActions = [];
  const actionsDir = path.join(rootDir, ".github", "actions");
  if (fs.existsSync(actionsDir)) {
    const entries = fs
      .readdirSync(actionsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const actionDir = path.join(actionsDir, entry.name);
      for (const filename of ACTION_FILENAMES) {
        const candidate = path.join(actionDir, filename);
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          compositeActions.push(toRepoRelative(rootDir, candidate));
        }
      }
    }
  }
  compositeActions.sort();

  return { scripts, hooks, compositeActions };
}

/**
 * Resolves a GitHub Actions `shell:` value to a ShellCheck dialect (`bash` or
 * `sh`), or `null` for non-POSIX shells (e.g. `pwsh`, `python`, `cmd`).
 *
 * @param {unknown} rawShell
 * @returns {"bash" | "sh" | null}
 */
export function normalizeActionShell(rawShell) {
  if (typeof rawShell !== "string") return null;
  const trimmed = rawShell.trim();
  if (!trimmed) return null;

  const tokens = trimmed.split(/\s+/);
  let executable = path.posix.basename(tokens[0]);
  if (executable === "env" && tokens.length > 1) {
    executable = path.posix.basename(tokens[1]);
  }

  if (executable === "bash") return "bash";
  if (executable === "sh") return "sh";
  return null;
}

/**
 * Extracts `bash` and `sh` `run:` blocks from a composite action YAML file.
 *
 * @param {string} rootDir
 * @param {string} relPath
 * @returns {Array<{ actionPath: string; stepIndex: number; stepName: string; shell: "bash" | "sh"; script: string }>}
 */
export function extractCompositeActionShellBlocks(rootDir, relPath) {
  const fullPath = path.join(rootDir, relPath);
  const content = fs.readFileSync(fullPath, "utf8");
  const doc = yaml
    .parseDocument(content, { strict: true, uniqueKeys: true })
    .toJS();

  if (!doc || typeof doc !== "object") return [];
  const steps = doc.runs?.steps;
  if (!Array.isArray(steps)) return [];

  const blocks = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!step || typeof step !== "object" || typeof step.run !== "string") {
      continue;
    }
    const shell = normalizeActionShell(step.shell);
    if (!shell) continue;

    blocks.push({
      actionPath: relPath,
      stepIndex: i + 1,
      stepName:
        typeof step.name === "string" && step.name.trim()
          ? step.name.trim()
          : `step[${i + 1}]`,
      shell,
      script: step.run,
    });
  }

  return blocks;
}

/**
 * Executes ShellCheck across all discovered standalone scripts, Git hooks, and
 * composite action `run:` blocks.
 *
 * @param {{
 *   rootDir?: string;
 *   shellcheckBin?: string;
 *   spawn?: typeof spawnSync;
 *   stdout?: { write: (chunk: string) => void };
 *   stderr?: { write: (chunk: string) => void };
 * }} [options]
 * @returns {{
 *   exitCode: number;
 *   targets: { scripts: string[]; hooks: string[]; compositeActions: string[] };
 *   actionBlocksChecked: number;
 * }}
 */
export function lintShellRepository(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const shellcheckBin = options.shellcheckBin ?? "shellcheck";
  const spawn = options.spawn ?? spawnSync;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  const targets = discoverShellTargets(rootDir);
  const standaloneFiles = [...targets.scripts, ...targets.hooks];
  const actionBlocks = targets.compositeActions.flatMap((relPath) =>
    extractCompositeActionShellBlocks(rootDir, relPath)
  );

  // Fail closed when `shellcheck` is not installed on PATH.
  const versionCheck = spawn(shellcheckBin, ["--version"], {
    cwd: rootDir,
    encoding: "utf8",
  });
  if (versionCheck.error) {
    const code = /** @type {NodeJS.ErrnoException} */ (versionCheck.error).code;
    if (code === "ENOENT") {
      stderr.write(
        `lint:shell: '${shellcheckBin}' binary not found on PATH. Install ShellCheck (e.g. 'apt-get install shellcheck' or 'brew install shellcheck') and re-run 'npm run lint:shell'.\n`
      );
    } else {
      stderr.write(
        `lint:shell: failed to execute '${shellcheckBin}': ${versionCheck.error.message}\n`
      );
    }
    return {
      exitCode: 1,
      targets,
      actionBlocksChecked: 0,
    };
  }
  if (versionCheck.status !== 0) {
    stderr.write(
      `lint:shell: '${shellcheckBin} --version' exited with status ${versionCheck.status ?? "unknown"}.\n`
    );
    if (versionCheck.stderr) stderr.write(versionCheck.stderr);
    return {
      exitCode: versionCheck.status || 1,
      targets,
      actionBlocksChecked: 0,
    };
  }

  let failed = false;

  if (standaloneFiles.length > 0) {
    const result = spawn(shellcheckBin, ["-x", "--", ...standaloneFiles], {
      cwd: rootDir,
      encoding: "utf8",
    });
    if (result.error) {
      stderr.write(
        `lint:shell: failed to run '${shellcheckBin}': ${result.error.message}\n`
      );
      return {
        exitCode: 1,
        targets,
        actionBlocksChecked: 0,
      };
    }
    if (result.stdout) stdout.write(result.stdout);
    if (result.stderr) stderr.write(result.stderr);
    if (result.status !== 0) {
      failed = true;
    }
  }

  let actionBlocksChecked = 0;
  for (const block of actionBlocks) {
    actionBlocksChecked += 1;
    const result = spawn(shellcheckBin, ["-x", "-s", block.shell, "-"], {
      cwd: rootDir,
      encoding: "utf8",
      input: block.script,
    });
    if (result.error) {
      stderr.write(
        `lint:shell: failed to run '${shellcheckBin}' on ${block.actionPath} (${block.stepName}): ${result.error.message}\n`
      );
      return {
        exitCode: 1,
        targets,
        actionBlocksChecked,
      };
    }
    if (result.status !== 0) {
      failed = true;
      const label = `${block.actionPath} [step ${block.stepIndex}: ${block.stepName}]`;
      const formattedStdout = (result.stdout ?? "").replace(
        /^In - line /gm,
        `In ${label} line `
      );
      if (formattedStdout) {
        stdout.write(formattedStdout);
      } else {
        stderr.write(`lint:shell: ShellCheck failed for ${label}\n`);
      }
      if (result.stderr) stderr.write(result.stderr);
    }
  }

  if (failed) {
    return {
      exitCode: 1,
      targets,
      actionBlocksChecked,
    };
  }

  stdout.write(
    `lint:shell: passed (${targets.scripts.length} scripts, ${targets.hooks.length} hooks, ${targets.compositeActions.length} composite actions / ${actionBlocksChecked} shell blocks)\n`
  );
  return {
    exitCode: 0,
    targets,
    actionBlocksChecked,
  };
}

/**
 * CLI entrypoint.
 */
export function main() {
  const { exitCode } = lintShellRepository();
  process.exitCode = exitCode;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}
