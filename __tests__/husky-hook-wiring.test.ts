// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const workspaceRoot = path.resolve(__dirname, "..");
const readHook = (name: string): string =>
  fs.readFileSync(path.join(workspaceRoot, ".husky", name), "utf8");

/**
 * A validator that exists but is invoked by nothing passes every unit test it
 * has. These assertions run the hooks themselves, so the wiring is what is
 * under test rather than the function behind it.
 */
describe("Husky hook wiring", () => {
  describe("branch naming (pre-push)", () => {
    it("rejects stitch/feat/example via direct CLI execution of validate-branch.ts", () => {
      const result = spawnSync(
        process.execPath,
        [
          path.join(workspaceRoot, "node_modules/tsx/dist/cli.mjs"),
          path.join(workspaceRoot, "scripts/validate-branch.ts"),
          "stitch/feat/example",
        ],
        {
          cwd: workspaceRoot,
          encoding: "utf-8",
          env: { ...process.env, ALLOW_DANGEROUS_GIT: "0" },
        }
      );
      expect(result.status).toBe(1);
      expect(`${result.stdout}${result.stderr}`).toContain(
        "Git branch validation failed"
      );
    });

    it("validates the name before the protected-branch guard reads stdin", () => {
      const hook = readHook("pre-push");
      expect(hook.indexOf("validate-branch")).toBeGreaterThan(-1);
      expect(hook.indexOf("validate-branch")).toBeLessThan(
        hook.indexOf("refs/heads/main")
      );
    });

    it("keeps the force-push and direct-push guards intact", () => {
      const hook = readHook("pre-push");
      expect(hook).toContain("refs/heads/main");
      expect(hook).toContain("ALLOW_DANGEROUS_GIT");
    });

    it("includes whole-project typecheck and boundary enforcement", () => {
      const hook = readHook("pre-push");
      expect(hook).toContain("npm run typecheck");
      expect(hook).toContain("npm run lint:boundaries");
    });
  });

  describe("branch naming advisory (post-checkout)", () => {
    it("warns without blocking, because renaming is free at creation", () => {
      const hook = readHook("post-checkout");
      expect(hook).toContain("validate-branch.ts --warn");
      // git passes the branch flag as the third argument; a file checkout is
      // not a branch change and must stay silent.
      expect(hook).toContain('"${3:-0}" != "1"');
    });
  });

  describe("pre-commit ordering and guardrails", () => {
    it("runs validate-commit first as the primary security guardrail", () => {
      const hook = readHook("pre-commit");
      expect(hook.indexOf("scripts/validate-commit.ts")).toBeGreaterThan(-1);
      expect(hook.indexOf("scripts/validate-commit.ts")).toBeLessThan(
        hook.indexOf("lint-staged")
      );
    });

    it("runs early fail-fast checks in order before test:staged and audit:security", () => {
      const hook = readHook("pre-commit");
      expect(hook.indexOf("typecheck")).toBeGreaterThan(-1);
      expect(hook.indexOf("lint:boundaries")).toBeGreaterThan(-1);
      expect(hook.indexOf("check-docs-drift")).toBeGreaterThan(-1);
      expect(hook.indexOf("test:staged")).toBeGreaterThan(-1);
      expect(hook.indexOf("audit:security")).toBeGreaterThan(-1);

      expect(hook.indexOf("lint-staged")).toBeLessThan(
        hook.indexOf("typecheck")
      );
      expect(hook.indexOf("typecheck")).toBeLessThan(
        hook.indexOf("lint:boundaries")
      );
      expect(hook.indexOf("lint:boundaries")).toBeLessThan(
        hook.indexOf("check-docs-drift")
      );
      expect(hook.indexOf("check-docs-drift")).toBeLessThan(
        hook.indexOf("test:staged")
      );
      expect(hook.indexOf("test:staged")).toBeLessThan(
        hook.indexOf("audit:security")
      );
      expect(hook).not.toContain("--fail-on-warning");
      expect(hook).not.toContain("--severity=moderate");
    });
  });

  describe("pre-commit secret scanner enforcement", () => {
    let repo: string;

    beforeAll(() => {
      repo = fs.mkdtempSync(path.join(os.tmpdir(), "hook-commit-"));
      const git = (...args: string[]) =>
        spawnSync("git", args, { cwd: repo, encoding: "utf-8" });
      git("init", "-q");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      git("config", "commit.gpgsign", "false");
      fs.writeFileSync(path.join(repo, "seed.txt"), "seed\n");
      git("add", "seed.txt");
      git("commit", "-qm", "chore: seed");
    });

    afterAll(() => {
      fs.rmSync(repo, { recursive: true, force: true });
    });

    const runValidateCommit = (customEnv: Record<string, string> = {}) => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        GIT_DIR: path.join(repo, ".git"),
        GIT_WORK_TREE: repo,
        ...customEnv,
      };
      delete env.GIT_INDEX_FILE;
      delete env.GIT_PREFIX;
      delete env.VITEST;
      return spawnSync(
        process.execPath,
        [
          path.join(workspaceRoot, "node_modules/tsx/dist/cli.mjs"),
          path.join(workspaceRoot, "scripts/validate-commit.ts"),
        ],
        {
          cwd: workspaceRoot,
          encoding: "utf-8",
          env,
        }
      );
    };

    it("blocks staged alternative lockfiles", () => {
      fs.writeFileSync(path.join(repo, "yarn.lock"), "lockfile content\n");
      spawnSync("git", ["add", "yarn.lock"], { cwd: repo });
      const result = runValidateCommit();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Alternative lockfile detected");
      spawnSync("git", ["rm", "-f", "yarn.lock"], { cwd: repo });
    });

    it("blocks staged files containing secret credentials", () => {
      fs.writeFileSync(
        path.join(repo, "config.ts"),
        'const dbUrl = "postgresql://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/portfolio_prod";\n'
      );
      spawnSync("git", ["add", "config.ts"], { cwd: repo });
      const result = runValidateCommit();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Sensitive information or credential pattern detected"
      );
      spawnSync("git", ["rm", "-f", "config.ts"], { cwd: repo });
    });

    it("blocks when credential is staged but worktree file has placeholder (partial staging)", () => {
      fs.writeFileSync(
        path.join(repo, "config.ts"),
        'const dbUrl = "postgresql://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/portfolio_prod";\n'
      );
      spawnSync("git", ["add", "config.ts"], { cwd: repo });
      fs.writeFileSync(
        path.join(repo, "config.ts"),
        'const dbUrl = "placeholder";\n'
      );
      const result = runValidateCommit();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Sensitive information or credential pattern detected"
      );
      spawnSync("git", ["rm", "-f", "config.ts"], { cwd: repo });
    });

    it("blocks when credential is staged but worktree file is deleted (missing worktree file)", () => {
      fs.writeFileSync(
        path.join(repo, "config.ts"),
        'const dbUrl = "postgresql://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/portfolio_prod";\n'
      );
      spawnSync("git", ["add", "config.ts"], { cwd: repo });
      fs.rmSync(path.join(repo, "config.ts"));
      const result = runValidateCommit();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Sensitive information or credential pattern detected"
      );
      spawnSync("git", ["rm", "-f", "config.ts"], { cwd: repo });
    });

    it("passes when clean content is staged even if worktree file has unstaged credentials", () => {
      fs.writeFileSync(
        path.join(repo, "config.ts"),
        'const dbUrl = "placeholder";\n'
      );
      spawnSync("git", ["add", "config.ts"], { cwd: repo });
      fs.writeFileSync(
        path.join(repo, "config.ts"),
        'const dbUrl = "postgresql://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/portfolio_prod";\n'
      );
      const result = runValidateCommit();
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Pre-Commit validation passed");
      spawnSync("git", ["rm", "-f", "config.ts"], { cwd: repo });
    });

    it.each(["café.ts", "tab\tname.ts", "line\nname.ts", " spaced.ts "])(
      "preserves the exact staged pathname %j",
      (file) => {
        fs.writeFileSync(path.join(repo, file), "const harmless = 1;\n");
        spawnSync("git", ["add", "--", file], { cwd: repo });
        try {
          const result = runValidateCommit();
          expect(result.status).toBe(0);
          expect(result.stdout).toContain("Pre-Commit validation passed");
        } finally {
          spawnSync("git", ["rm", "-f", "--", file], { cwd: repo });
        }
      }
    );

    it("scans numeric-colon filenames without interpreting them as Git stage selectors", () => {
      const files = ["config.ts", "0:config.ts"];
      fs.writeFileSync(
        path.join(repo, files[0]),
        'const dbUrl = "placeholder";\n'
      );
      fs.writeFileSync(
        path.join(repo, files[1]),
        'const dbUrl = "postgresql://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/portfolio_prod";\n'
      );
      spawnSync("git", ["add", "--", ...files], { cwd: repo });
      try {
        const result = runValidateCommit();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
          "Sensitive information or credential pattern detected"
        );
        expect(result.stderr).toContain("0:config.ts");
      } finally {
        spawnSync("git", ["rm", "-f", "--", ...files], { cwd: repo });
      }
    });

    it("fails closed on an oversized index read without printing indexed contents", () => {
      const file = "oversized.ts";
      const marker = "UNTRUSTED_INDEX_BYTES_MARKER";
      fs.writeFileSync(
        path.join(repo, file),
        marker + "x".repeat(11 * 1024 * 1024)
      );
      spawnSync("git", ["add", "--", file], { cwd: repo });
      try {
        const result = runValidateCommit();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("Failed to read staged content");
        // Boolean assertion keeps even a failing regression's diagnostics
        // from reproducing the untrusted indexed payload.
        expect(`${result.stdout}${result.stderr}`.includes(marker)).toBe(false);
      } finally {
        spawnSync("git", ["rm", "-f", "--", file], { cwd: repo });
      }
    });

    it("fails closed if index enumeration fails", () => {
      const result = runValidateCommit({
        GIT_DIR: path.join(repo, ".invalid_git_dir"),
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Failed to enumerate staged files");
    });
  });
});
