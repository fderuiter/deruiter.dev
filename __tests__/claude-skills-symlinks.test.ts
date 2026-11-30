// @vitest-environment node
/**
 * Verifies that all 18 shared project and operational skills in the active
 * transitive closure are linked into .claude/skills/, resolve cleanly to
 * canonical .agents/skills/<name> SKILL.md definitions with complete metadata,
 * keep @AGENTS.md as the single source of truth in CLAUDE.md, align governance
 * and path references, and fail DX Doctor on drift (#3500).
 */
import { describe, it, expect } from "vitest";
import cp from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkAgentSkillsIntegrity,
  parseSkillFrontmatter,
} from "@/lib/dx/doctor";

const LINKED_SKILLS = [
  "code-review",
  "codebase-design",
  "diagnosing-bugs",
  "domain-modeling",
  "grill-with-docs",
  "grilling",
  "humanizer",
  "improve-codebase-architecture",
  "prototype",
  "research",
  "resolving-merge-conflicts",
  "run-portfolio",
  "setup-matt-pocock-skills",
  "steward",
  "tdd",
  "to-tickets",
  "triage",
  "wayfinder",
] as const;

describe("claude skills symlinks and transitive closure (#3500)", () => {
  it("tracks all 18 linked skills with mode 120000 in the git index", () => {
    const output = cp
      .execSync("git ls-files -s .claude/skills", { encoding: "utf8" })
      .trim();

    for (const skill of LINKED_SKILLS) {
      const regex = new RegExp(
        `^120000\\s+[0-9a-f]{40}\\s+0\\s+\\.claude/skills/${skill}$`,
        "m"
      );
      expect(output).toMatch(regex);
    }

    const trackedEntries = output.split(/\r?\n/).filter(Boolean);
    expect(trackedEntries).toHaveLength(LINKED_SKILLS.length);
  });

  it("points each symlink to the corresponding .agents/skills/<name> directory", () => {
    const rootDir = process.cwd();

    for (const skill of LINKED_SKILLS) {
      const linkPath = path.join(rootDir, ".claude/skills", skill);
      expect(fs.existsSync(linkPath)).toBe(true);

      const stat = fs.lstatSync(linkPath);
      const targetRel = stat.isSymbolicLink()
        ? fs.readlinkSync(linkPath)
        : fs.readFileSync(linkPath, "utf8").trim();
      expect(targetRel).toBe(`../../.agents/skills/${skill}`);

      const targetAbs = path.resolve(path.dirname(linkPath), targetRel);
      expect(fs.existsSync(targetAbs)).toBe(true);

      const skillMdPath = path.join(targetAbs, "SKILL.md");
      expect(fs.existsSync(skillMdPath)).toBe(true);

      const skillContent = fs.readFileSync(skillMdPath, "utf8");
      expect(skillContent).toMatch(new RegExp(`^name:\\s*${skill}$`, "m"));
    }
  });

  it("declares name, description, license, and author across all 37 canonical skills", () => {
    const skillsDir = path.join(process.cwd(), ".agents/skills");
    const entries = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(entries).toHaveLength(37);

    for (const skill of entries) {
      const content = fs.readFileSync(
        path.join(skillsDir, skill, "SKILL.md"),
        "utf8"
      );
      const fm = parseSkillFrontmatter(content);
      expect(fm.hasFrontmatter, skill).toBe(true);
      expect(fm.name, skill).toBe(skill);
      expect(fm.description, skill).toBeTruthy();
      expect(fm.license, skill).toBeTruthy();
      expect(fm.author, skill).toBeTruthy();
    }

    for (const firstParty of ["run-portfolio", "steward"]) {
      const content = fs.readFileSync(
        path.join(skillsDir, firstParty, "SKILL.md"),
        "utf8"
      );
      const fm = parseSkillFrontmatter(content);
      expect(fm.license).toBe("Apache-2.0");
      expect(fm.author).toBe("Frederick de Ruiter");
    }
  });

  it("documents all 18 bridged skills across AGENTS.md and docs/agents/", () => {
    const rootDir = process.cwd();
    const agentsMd = fs.readFileSync(path.join(rootDir, "AGENTS.md"), "utf8");
    const skillFoldersMd = fs.readFileSync(
      path.join(rootDir, "docs/agents/skill-folders.md"),
      "utf8"
    );
    const domainMd = fs.readFileSync(
      path.join(rootDir, "docs/agents/domain.md"),
      "utf8"
    );
    const issueTrackerMd = fs.readFileSync(
      path.join(rootDir, "docs/agents/issue-tracker.md"),
      "utf8"
    );

    expect(skillFoldersMd).toContain(".agents/skills/");
    expect(skillFoldersMd).toContain(".claude/skills/");
    expect(skillFoldersMd).toContain("Claude Code");
    expect(skillFoldersMd).toContain("Antigravity");

    for (const skill of LINKED_SKILLS) {
      expect(agentsMd).toContain(`\`${skill}\``);
      expect(skillFoldersMd).toContain(`**\`${skill}\`**`);
    }

    expect(domainMd).toContain("/domain-modeling");
    expect(domainMd).toContain("/grill-with-docs");
    expect(domainMd).toContain("/improve-codebase-architecture");
    expect(issueTrackerMd).toContain("/wayfinder");
  });

  it("keeps @AGENTS.md as the single source of truth in CLAUDE.md without duplicating ## Agent skills", () => {
    const claudeMd = fs.readFileSync(
      path.join(process.cwd(), "CLAUDE.md"),
      "utf8"
    );
    expect(claudeMd).toContain("@AGENTS.md");
    expect(claudeMd).not.toContain("## Agent skills");
  });

  it("aligns skill governance, hook references, Dependabot groups, and ADR paths", () => {
    const rootDir = process.cwd();
    const read = (rel: string) =>
      fs.readFileSync(path.join(rootDir, rel), "utf8");

    const diagnosingBugs = read(".agents/skills/diagnosing-bugs/SKILL.md");
    expect(diagnosingBugs).not.toContain("scripts/hitl-loop.template.sh");
    expect(diagnosingBugs).toContain(
      ".agents/skills/diagnosing-bugs/references/hitl-loop.template.sh"
    );

    const setupSkill = read(".agents/skills/setup-matt-pocock-skills/SKILL.md");
    expect(setupSkill).toContain("@AGENTS.md");

    const toTickets = read(".agents/skills/to-tickets/SKILL.md");
    expect(toTickets).toContain("## Review notes");
    expect(toTickets).not.toContain("avoid specific file paths");

    const agentBrief = read(".agents/skills/triage/references/AGENT-BRIEF.md");
    expect(agentBrief).toContain("## Review notes");
    expect(agentBrief).not.toContain("**Don't** reference file paths");

    const steward = read(".agents/skills/steward/SKILL.md");
    expect(steward).toContain("`playwright`");
    expect(steward).toContain("`duckdb-wasm`");
    expect(steward).toContain("`docker`");
    expect(steward).toContain("npm run deps:fix");

    const guardrailsSkill = read(
      ".agents/skills/git-guardrails-claude-code/SKILL.md"
    );
    expect(guardrailsSkill).toContain(
      "[references/block-dangerous-git.sh](./references/block-dangerous-git.sh)"
    );

    const skillsReadme = read(".agents/skills/README.md");
    expect(skillsReadme).toContain("Apache License 2.0");
    expect(skillsReadme).toContain("run-portfolio");
    expect(skillsReadme).toContain("steward");
  });

  it("assigns type:chore alongside needs-triage in .github/ISSUE_TEMPLATE/task.yml", () => {
    const taskTemplate = fs.readFileSync(
      path.join(process.cwd(), ".github/ISSUE_TEMPLATE/task.yml"),
      "utf8"
    );
    expect(taskTemplate).toMatch(
      /^labels:\r?\n\s+-\s+type:chore\r?\n\s+-\s+needs-triage$/m
    );
  });

  describe("DX Doctor checkAgentSkillsIntegrity", () => {
    it("passes on the repository root and remains strictly read-only", () => {
      const result = checkAgentSkillsIntegrity(process.cwd());
      expect(result.status).toBe("pass");
      expect(result.fixable).toBe(false);
    });

    it("passes on an empty workspace with no skill directories", () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-empty-"));
      try {
        const result = checkAgentSkillsIntegrity(tempDir);
        expect(result.status).toBe("pass");
        expect(result.fixable).toBe(false);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it("supports Windows core.symlinks=false plain-text link placeholders", () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-win-"));
      try {
        const skillDir = path.join(tempDir, ".agents/skills/demo");
        const claudeDir = path.join(tempDir, ".claude/skills");
        fs.mkdirSync(skillDir, { recursive: true });
        fs.mkdirSync(claudeDir, { recursive: true });
        fs.writeFileSync(
          path.join(skillDir, "SKILL.md"),
          '---\nname: demo\ndescription: "Demo skill"\nlicense: Apache-2.0\nauthor: Frederick de Ruiter\n---\n\n# Demo\n'
        );
        fs.writeFileSync(
          path.join(tempDir, "NOTICE"),
          "Covers first-party skills in .agents/skills/.\n"
        );
        fs.writeFileSync(
          path.join(claudeDir, "demo"),
          "../../.agents/skills/demo\n"
        );

        const result = checkAgentSkillsIntegrity(tempDir);
        expect(result.status).toBe("pass");
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it("fails on unbridged cross-skill calls, broken backticked paths, mismatched link labels, missing frontmatter, and NOTICE omissions", () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-drift-"));
      try {
        const alphaDir = path.join(tempDir, ".agents/skills/alpha");
        const betaDir = path.join(tempDir, ".agents/skills/beta");
        const gammaDir = path.join(tempDir, ".agents/skills/gamma");
        const missingDir = path.join(tempDir, ".agents/skills/no-skill-md");
        const noFmDir = path.join(tempDir, ".agents/skills/no-frontmatter");
        const claudeDir = path.join(tempDir, ".claude/skills");
        const docsAgentsDir = path.join(tempDir, "docs/agents");

        for (const dir of [
          alphaDir,
          betaDir,
          gammaDir,
          missingDir,
          noFmDir,
          claudeDir,
          docsAgentsDir,
        ]) {
          fs.mkdirSync(dir, { recursive: true });
        }

        // alpha is bridged, invokes unbridged beta via Skill tool and gamma via `gamma` skill,
        // cites nonexistent `docs/adr/` and `references/missing.sh`, and has a mismatched link label
        fs.writeFileSync(
          path.join(alphaDir, "SKILL.md"),
          [
            "---",
            "name: alpha",
            "description: 'Alpha workflow'",
            "license: Apache-2.0",
            "metadata:",
            "  author: Frederick de Ruiter",
            "---",
            "",
            'Call the Skill tool with "beta" and see the `gamma` skill.',
            "Check `docs/adr/` and `references/missing.sh`, plus `docs/reference/api/` (ignored).",
            "Hook at [scripts/wrong.sh](./references/real.sh).",
            "```bash",
            "# fenced `scripts/ignored-in-fence.sh` and /beta ignored",
            "```",
          ].join("\n")
        );

        // beta has mismatched name and missing license/author
        fs.writeFileSync(
          path.join(betaDir, "SKILL.md"),
          "---\nname: wrong-name\n---\n\n# Beta\n"
        );

        // gamma is valid but unbridged, invoked via /gamma in docs/agents/
        fs.writeFileSync(
          path.join(gammaDir, "SKILL.md"),
          "---\nname: gamma\ndescription: Gamma\nlicense: MIT\nmetadata:\n  author: Matt Pocock\n---\n"
        );

        // no-frontmatter lacks YAML block
        fs.writeFileSync(
          path.join(noFmDir, "SKILL.md"),
          "# Missing frontmatter\n"
        );

        // NOTICE omits .agents/skills/
        fs.writeFileSync(path.join(tempDir, "NOTICE"), "Application source.\n");

        // docs/agents/ invokes /gamma
        fs.writeFileSync(
          path.join(docsAgentsDir, "guide.md"),
          "Run `/gamma` to start.\n"
        );

        // .claude/skills/: valid alpha symlink, wrong target symlink, dangling target, and physical directory
        fs.symlinkSync(
          "../../.agents/skills/alpha",
          path.join(claudeDir, "alpha")
        );
        fs.symlinkSync(
          "../../.agents/skills/alpha",
          path.join(claudeDir, "wrong-target")
        );
        fs.writeFileSync(
          path.join(claudeDir, "dangling"),
          "../../.agents/skills/dangling"
        );
        fs.mkdirSync(path.join(claudeDir, "physical-dir"));

        const result = checkAgentSkillsIntegrity(tempDir);
        expect(result.status).toBe("fail");
        expect(result.fixable).toBe(false);

        const joined = (result.details ?? []).join("\n");
        expect(joined).toContain("invokes unbridged skill 'beta'");
        expect(joined).toContain("invokes unbridged skill 'gamma'");
        expect(joined).toContain("backticked path 'docs/adr/' does not exist");
        expect(joined).toContain(
          "backticked path 'references/missing.sh' does not exist"
        );
        expect(joined).not.toContain("docs/reference/api/");
        expect(joined).not.toContain("ignored-in-fence.sh");
        expect(joined).toContain(
          "markdown link label 'scripts/wrong.sh' does not match target './references/real.sh'"
        );
        expect(joined).toContain("no-skill-md/SKILL.md: missing SKILL.md");
        expect(joined).toContain(
          "no-frontmatter/SKILL.md: missing YAML frontmatter block"
        );
        expect(joined).toContain(
          "frontmatter name 'wrong-name' does not match folder 'beta'"
        );
        expect(joined).toContain("beta/SKILL.md: missing 'description'");
        expect(joined).toContain("beta/SKILL.md: missing 'license'");
        expect(joined).toContain("beta/SKILL.md: missing 'author'");
        expect(joined).toContain(
          "NOTICE: must cover first-party Apache-2.0 skills"
        );
        expect(joined).toContain("wrong-target: symlink target");
        expect(joined).toContain("dangling: target");
        expect(joined).toContain("physical-dir: expected relative symlink");
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
