import fs from "node:fs";
import path from "node:path";
import type { DiagnosticCheckResult } from "../doctor";

const CHECK_ID = "architecture-agent-skills";
const CHECK_NAME = "Agent Skills Closure & Catalog Integrity";

const REPO_BACKTICK_PATH_PREFIX =
  /^(?:\.agents\/|\.claude\/|docs\/|adr\/|scripts\/|app\/|components\/|hooks\/|types\/|prisma\/|__tests__\/|\.github\/|\.husky\/|infra\/|config\/|public\/|assets\/|(?:\.\/)?references\/)/u;

const IGNORED_GENERATED_DOC_PREFIXES = [
  "docs/reference/api",
  "docs/reference/api/",
];

export interface ParsedSkillFrontmatter {
  hasFrontmatter: boolean;
  name?: string;
  description?: string;
  license?: string;
  author?: string;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parses top-level YAML frontmatter fields and nested metadata.author from a
 * SKILL.md document without pulling external YAML parsers into DX Doctor.
 */
export function parseSkillFrontmatter(content: string): ParsedSkillFrontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(content);
  if (!match) {
    return { hasFrontmatter: false };
  }

  const lines = match[1].split(/\r?\n/u);
  let name: string | undefined;
  let description: string | undefined;
  let license: string | undefined;
  let topAuthor: string | undefined;
  let metadataAuthor: string | undefined;
  let inMetadata = false;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (/^\S/u.test(line)) {
      inMetadata = false;
      const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/u.exec(line);
      if (!kv) continue;
      const [, key, rawVal] = kv;
      if (key === "metadata" && !rawVal.trim()) {
        inMetadata = true;
        continue;
      }
      const val = unquoteYamlScalar(rawVal);
      if (key === "name" && val) name = val;
      else if (key === "description" && val) description = val;
      else if (key === "license" && val) license = val;
      else if (key === "author" && val) topAuthor = val;
    } else if (inMetadata) {
      const nestedKv = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/u.exec(line);
      if (nestedKv && nestedKv[1] === "author") {
        const val = unquoteYamlScalar(nestedKv[2]);
        if (val) metadataAuthor = val;
      }
    }
  }

  return {
    hasFrontmatter: true,
    name,
    description,
    license,
    author: metadataAuthor ?? topAuthor,
  };
}

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/u);
  const kept: string[] = [];
  let activeChar: "`" | "~" | null = null;
  let activeLen = 0;

  for (const line of lines) {
    if (activeChar === null) {
      const open = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
      if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
        activeChar = open[1][0] as "`" | "~";
        activeLen = open[1].length;
        kept.push("");
        continue;
      }
      kept.push(line);
    } else {
      const close = new RegExp(
        `^ {0,3}${activeChar}{${activeLen},}[ \\t]*$`,
        "u"
      );
      if (close.test(line)) {
        activeChar = null;
        activeLen = 0;
      }
      kept.push("");
    }
  }

  return kept.join("\n");
}

function listMarkdownFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listMarkdownFilesRecursive(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(fullPath);
    }
  }
  return out.sort();
}

function extractReferencedSkills(
  strippedMarkdown: string,
  canonicalSkills: ReadonlySet<string>
): Set<string> {
  const referenced = new Set<string>();

  // Slash invocations such as /triage, /wayfinder, or `/setup-matt-pocock-skills`
  for (const match of strippedMarkdown.matchAll(
    /(?<![A-Za-z0-9_.:/-])\/([a-z][a-z0-9-]*)(?![A-Za-z0-9_/-])/gu
  )) {
    const candidate = match[1];
    if (canonicalSkills.has(candidate)) {
      referenced.add(candidate);
    }
  }

  // Skill tool invocations such as `call the Skill tool twice, for "grilling" and "domain-modeling"`
  for (const clauseMatch of strippedMarkdown.matchAll(
    /\bSkill tool\b[^.\n]*/gu
  )) {
    const clause = clauseMatch[0];
    for (const quoted of clause.matchAll(/["'`]([a-z][a-z0-9-]*)["'`]/gu)) {
      const candidate = quoted[1];
      if (canonicalSkills.has(candidate)) {
        referenced.add(candidate);
      }
    }
  }

  // Backticked `<name> skill` prose references such as ``see the `code-review` skill``
  for (const match of strippedMarkdown.matchAll(
    /`([a-z][a-z0-9-]*)`\s+skill\b/gu
  )) {
    const candidate = match[1];
    if (canonicalSkills.has(candidate)) {
      referenced.add(candidate);
    }
  }

  return referenced;
}

function isIgnoredGeneratedDocPath(cleanSpan: string): boolean {
  const normalized = cleanSpan.replace(/\/+$/u, "");
  return IGNORED_GENERATED_DOC_PREFIXES.some(
    (prefix) =>
      normalized === prefix.replace(/\/+$/u, "") ||
      normalized.startsWith(`${prefix.replace(/\/+$/u, "")}/`)
  );
}

function validateMarkdownPathsAndLinks(
  root: string,
  filePath: string,
  strippedMarkdown: string,
  details: string[]
): void {
  const relFile = path.relative(root, filePath).replace(/\\/gu, "/");
  const fileDir = path.dirname(filePath);

  // Validate repo-anchored backticked paths
  for (const match of strippedMarkdown.matchAll(/(?<!`)`([^`\n]+)`(?!`)/gu)) {
    const rawSpan = match[1].trim();
    if (!rawSpan || /\s/u.test(rawSpan)) continue;
    if (/[*<>{}$|[\]]/u.test(rawSpan)) continue;
    if (rawSpan.startsWith("~") || rawSpan.startsWith("@")) continue;
    if (/^[a-z][a-z0-9+.-]*:/iu.test(rawSpan)) continue;

    const cleanSpan = rawSpan.split("#")[0].split("?")[0].trim();
    if (!cleanSpan || !REPO_BACKTICK_PATH_PREFIX.test(cleanSpan)) continue;
    if (isIgnoredGeneratedDocPath(cleanSpan)) continue;

    const isSkillLocalRef =
      cleanSpan.startsWith("references/") ||
      cleanSpan.startsWith("./references/");
    const resolvedCandidates = isSkillLocalRef
      ? [path.resolve(fileDir, cleanSpan)]
      : [path.resolve(root, cleanSpan), path.resolve(fileDir, cleanSpan)];

    if (!resolvedCandidates.some((candidate) => fs.existsSync(candidate))) {
      details.push(
        `${relFile}: backticked path '${rawSpan}' does not exist in workspace`
      );
    }
  }

  // Validate path-like markdown link labels against their relative URL targets
  for (const match of strippedMarkdown.matchAll(/\[([^\]]+)\]\(([^)]+)\)/gu)) {
    const label = match[1].trim().replace(/^`+|`+$/gu, "");
    const rawUrl = match[2].trim();
    if (!label || !rawUrl) continue;
    if (rawUrl.startsWith("#") || rawUrl.startsWith("//")) continue;
    if (/^[a-z][a-z0-9+.-]*:/iu.test(rawUrl)) continue;
    if (!label.includes("/") || /\s/u.test(label)) continue;
    if (label.startsWith("~") || label.startsWith("@")) continue;
    if (/[*<>{}$|[\]]/u.test(label)) continue;

    const cleanLabel = label.split("#")[0].split("?")[0].trim();
    const cleanUrl = rawUrl.split("#")[0].split("?")[0].trim();
    if (!cleanLabel || !cleanUrl) continue;

    const targetAbs = path.normalize(
      cleanUrl.startsWith("/")
        ? path.resolve(root, cleanUrl.slice(1))
        : path.resolve(fileDir, cleanUrl)
    );
    const labelRelAbs = path.normalize(path.resolve(fileDir, cleanLabel));
    const labelRootAbs = path.normalize(
      path.resolve(root, cleanLabel.replace(/^\/+/u, ""))
    );

    if (targetAbs !== labelRelAbs && targetAbs !== labelRootAbs) {
      details.push(
        `${relFile}: markdown link label '${label}' does not match target '${rawUrl}'`
      );
    }
  }
}

/**
 * Read-only DX Doctor check verifying canonical `.agents/skills/` frontmatter,
 * `.claude/skills/` relative symlink integrity and transitive sub-skill closure,
 * and concrete backticked paths and path-like link labels across `.agents/skills/`
 * and `docs/agents/`.
 *
 * Kept strictly read-only (`fixable: false`) so checkouts on Windows with
 * `core.symlinks = false` never have plain-text link placeholders written.
 */
export function checkAgentSkillsIntegrity(root: string): DiagnosticCheckResult {
  const agentsSkillsDir = path.join(root, ".agents", "skills");
  const claudeSkillsDir = path.join(root, ".claude", "skills");
  const docsAgentsDir = path.join(root, "docs", "agents");

  if (
    !fs.existsSync(agentsSkillsDir) &&
    !fs.existsSync(claudeSkillsDir) &&
    !fs.existsSync(docsAgentsDir)
  ) {
    return {
      id: CHECK_ID,
      name: CHECK_NAME,
      category: "architecture",
      status: "pass",
      message: "No agent skill directories configured in workspace.",
      fixable: false,
    };
  }

  const details: string[] = [];
  const canonicalSkills = new Set<string>();
  const apacheFirstPartySkills: string[] = [];

  if (fs.existsSync(agentsSkillsDir)) {
    const entries = fs
      .readdirSync(agentsSkillsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const skill = entry.name;
      canonicalSkills.add(skill);
      const skillMdPath = path.join(agentsSkillsDir, skill, "SKILL.md");
      const relSkillMd = `.agents/skills/${skill}/SKILL.md`;

      if (!fs.existsSync(skillMdPath)) {
        details.push(`${relSkillMd}: missing SKILL.md`);
        continue;
      }

      const content = fs.readFileSync(skillMdPath, "utf8");
      const fm = parseSkillFrontmatter(content);
      if (!fm.hasFrontmatter) {
        details.push(`${relSkillMd}: missing YAML frontmatter block`);
        continue;
      }
      if (!fm.name) {
        details.push(`${relSkillMd}: missing 'name' in frontmatter`);
      } else if (fm.name !== skill) {
        details.push(
          `${relSkillMd}: frontmatter name '${fm.name}' does not match folder '${skill}'`
        );
      }
      if (!fm.description) {
        details.push(`${relSkillMd}: missing 'description' in frontmatter`);
      }
      if (!fm.license) {
        details.push(`${relSkillMd}: missing 'license' in frontmatter`);
      } else if (fm.license === "Apache-2.0") {
        apacheFirstPartySkills.push(skill);
      }
      if (!fm.author) {
        details.push(
          `${relSkillMd}: missing 'author' (or 'metadata.author') in frontmatter`
        );
      }
    }
  }

  const noticePath = path.join(root, "NOTICE");
  if (apacheFirstPartySkills.length > 0 && fs.existsSync(noticePath)) {
    const noticeContent = fs.readFileSync(noticePath, "utf8");
    if (!noticeContent.includes(".agents/skills/")) {
      details.push(
        `NOTICE: must cover first-party Apache-2.0 skills (${apacheFirstPartySkills.join(", ")}) in .agents/skills/`
      );
    }
  }

  const bridgedSkills = new Set<string>();
  if (fs.existsSync(claudeSkillsDir)) {
    const entries = fs
      .readdirSync(claudeSkillsDir)
      .sort((a, b) => a.localeCompare(b));

    for (const skill of entries) {
      const linkPath = path.join(claudeSkillsDir, skill);
      const relLinkPath = `.claude/skills/${skill}`;
      const stat = fs.lstatSync(linkPath);
      const expectedRel = `../../.agents/skills/${skill}`;

      let actualRel: string | null = null;
      if (stat.isSymbolicLink()) {
        actualRel = fs.readlinkSync(linkPath).replace(/\\/gu, "/");
      } else if (stat.isFile()) {
        // Supports Windows checkouts with core.symlinks = false
        actualRel = fs
          .readFileSync(linkPath, "utf8")
          .trim()
          .replace(/\\/gu, "/");
      } else {
        details.push(
          `${relLinkPath}: expected relative symlink '${expectedRel}', found non-link directory`
        );
        continue;
      }

      if (actualRel !== expectedRel) {
        details.push(
          `${relLinkPath}: symlink target '${actualRel}' must be '${expectedRel}'`
        );
        continue;
      }

      const targetSkillMd = path.resolve(
        path.dirname(linkPath),
        actualRel,
        "SKILL.md"
      );
      if (!fs.existsSync(targetSkillMd)) {
        details.push(
          `${relLinkPath}: target '${expectedRel}/SKILL.md' does not exist`
        );
        continue;
      }

      bridgedSkills.add(skill);
      canonicalSkills.add(skill);
    }
  }

  // Verify transitive cross-skill closure across bridged skills and docs/agents/
  const closureSources: Array<{ skillOwner?: string; filePath: string }> = [];
  for (const bridged of bridgedSkills) {
    const bridgedDir = path.join(agentsSkillsDir, bridged);
    for (const mdFile of listMarkdownFilesRecursive(bridgedDir)) {
      closureSources.push({ skillOwner: bridged, filePath: mdFile });
    }
  }
  for (const mdFile of listMarkdownFilesRecursive(docsAgentsDir)) {
    closureSources.push({ filePath: mdFile });
  }

  for (const { skillOwner, filePath } of closureSources) {
    const raw = fs.readFileSync(filePath, "utf8");
    const stripped = stripFencedCodeBlocks(raw);
    const referenced = extractReferencedSkills(stripped, canonicalSkills);
    const relFile = path.relative(root, filePath).replace(/\\/gu, "/");

    for (const targetSkill of referenced) {
      if (targetSkill === skillOwner) continue;
      if (!bridgedSkills.has(targetSkill)) {
        details.push(
          `${relFile}: invokes unbridged skill '${targetSkill}' (missing .claude/skills/${targetSkill} symlink)`
        );
      }
    }
  }

  // Validate backticked workspace paths and path-like link labels across all skills and docs/agents/
  const allCheckedMarkdown = [
    ...listMarkdownFilesRecursive(agentsSkillsDir),
    ...listMarkdownFilesRecursive(docsAgentsDir),
  ];
  for (const mdFile of allCheckedMarkdown) {
    const raw = fs.readFileSync(mdFile, "utf8");
    const stripped = stripFencedCodeBlocks(raw);
    validateMarkdownPathsAndLinks(root, mdFile, stripped, details);
  }

  if (details.length > 0) {
    return {
      id: CHECK_ID,
      name: CHECK_NAME,
      category: "architecture",
      status: "fail",
      message: `Detected ${details.length} agent skill closure, metadata, or path integrity issue(s).`,
      details,
      fixable: false,
    };
  }

  return {
    id: CHECK_ID,
    name: CHECK_NAME,
    category: "architecture",
    status: "pass",
    message: `Verified ${canonicalSkills.size} canonical skill(s), ${bridgedSkills.size} bridged .claude/skills symlink(s), transitive closure, and skill path references.`,
    fixable: false,
  };
}
