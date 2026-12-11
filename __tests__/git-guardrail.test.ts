// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const workspaceRoot = path.resolve(__dirname, "..");

describe("Git Safety Guardrail Interceptor (scripts/git-guardrail.sh)", () => {
  describe("Claude Code PreToolUse Hook Configuration", () => {
    it('configures "onFailure": "block" on the PreToolUse Bash hook in .claude/settings.json', () => {
      const settingsPath = path.join(workspaceRoot, ".claude", "settings.json");
      const settings = JSON.parse(fs.readFileSync(settingsPath, "utf-8")) as {
        hooks?: {
          PreToolUse?: Array<{
            matcher?: string;
            hooks?: Array<{ command?: string; onFailure?: string }>;
          }>;
        };
      };
      const bashEntry = settings.hooks?.PreToolUse?.find(
        (entry) => entry.matcher === "Bash"
      );
      const hook = bashEntry?.hooks?.find((h) =>
        h.command?.includes("block-dangerous-git.sh")
      );
      expect(hook).toBeDefined();
      expect(hook?.onFailure).toBe("block");
    });
  });
});
