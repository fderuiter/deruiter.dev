// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import yaml from "yaml";

const workflowDir = path.join(process.cwd(), ".github/workflows");
const read = (file: string) =>
  fs.readFileSync(path.join(workflowDir, file), "utf8");

interface WorkflowConcurrency {
  group?: string;
  "cancel-in-progress"?: boolean | string;
}

interface ParsedWorkflow {
  name?: string;
  on?: string | string[] | Record<string, unknown>;
  concurrency?: string | WorkflowConcurrency;
}

interface ActionsContext {
  workflow: string;
  ref: string;
  event_name: string;
  run_id: string;
  event: {
    schedule?: string;
    pull_request?: {
      number?: string;
    };
  };
}

function getTriggerNames(on: ParsedWorkflow["on"]): string[] {
  if (!on) return [];
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  return Object.keys(on);
}

function splitTopLevel(expr: string, operator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let start = 0;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "'") {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (ch === "(") {
      depth++;
      continue;
    }
    if (ch === ")") {
      depth--;
      continue;
    }
    if (depth === 0 && expr.slice(i, i + operator.length) === operator) {
      parts.push(expr.slice(start, i).trim());
      i += operator.length - 1;
      start = i + 1;
    }
  }

  parts.push(expr.slice(start).trim());
  return parts;
}

function resolveGithubProperty(pathStr: string, ctx: ActionsContext): string {
  const segments = pathStr.split(".");
  if (segments[0] !== "github") {
    throw new Error(
      `Unsupported context reference in test evaluator: ${pathStr}`
    );
  }
  let current: unknown = ctx;
  for (let i = 1; i < segments.length; i++) {
    if (current && typeof current === "object" && segments[i] in current) {
      current = (current as Record<string, unknown>)[segments[i]];
    } else {
      return "";
    }
  }
  return current == null ? "" : String(current);
}

function evaluateActionsExpr(
  rawExpr: string,
  ctx: ActionsContext
): string | boolean {
  const expr = rawExpr.trim();

  const orParts = splitTopLevel(expr, "||");
  if (orParts.length > 1) {
    let last: string | boolean = "";
    for (const part of orParts) {
      last = evaluateActionsExpr(part, ctx);
      if (last) return last;
    }
    return last;
  }

  const andParts = splitTopLevel(expr, "&&");
  if (andParts.length > 1) {
    let last: string | boolean = true;
    for (const part of andParts) {
      last = evaluateActionsExpr(part, ctx);
      if (!last) return last;
    }
    return last;
  }

  const eqParts = splitTopLevel(expr, "==");
  if (eqParts.length === 2) {
    return (
      String(evaluateActionsExpr(eqParts[0], ctx)) ===
      String(evaluateActionsExpr(eqParts[1], ctx))
    );
  }

  const neqParts = splitTopLevel(expr, "!=");
  if (neqParts.length === 2) {
    return (
      String(evaluateActionsExpr(neqParts[0], ctx)) !==
      String(evaluateActionsExpr(neqParts[1], ctx))
    );
  }

  if (expr.startsWith("'") && expr.endsWith("'")) {
    return expr.slice(1, -1);
  }

  if (expr.startsWith("format(") && expr.endsWith(")")) {
    const args = splitTopLevel(expr.slice("format(".length, -1), ",");
    const template = String(evaluateActionsExpr(args[0], ctx));
    const values = args
      .slice(1)
      .map((arg) => String(evaluateActionsExpr(arg, ctx)));
    return template.replace(/\{(\d+)\}/g, (_match, indexStr: string) => {
      const idx = Number(indexStr);
      return values[idx] ?? "";
    });
  }

  if (expr.startsWith("github.")) {
    return resolveGithubProperty(expr, ctx);
  }

  throw new Error(`Unsupported GitHub Actions expression: ${expr}`);
}

function evaluateConcurrencyGroup(
  template: string,
  ctx: ActionsContext
): string {
  return template.replace(/\$\{\{([\s\S]*?)\}\}/g, (_match, inner: string) =>
    String(evaluateActionsExpr(inner, ctx))
  );
}

describe("cancel-closed-pr-ci workflow (#1389)", () => {
  const ci = read("ci.yml");
  const cancel = read("cancel-closed-pr-ci.yml");

  it("runs only when a pull request into main closes", () => {
    expect(cancel).toMatch(/pull_request:\s*\n\s*types: \[closed\]/);
    expect(cancel).toMatch(/branches: \["main"\]/);
    expect(cancel).not.toMatch(/^\s*push:/m);
  });

  it("joins the same concurrency group as the PR's CI Pipeline runs", () => {
    const workflowName = ci.match(/^name:\s*(.+)$/m)?.[1].trim();
    expect(workflowName).toBe("CI Pipeline");
    expect(ci).toMatch(
      /^\s+group: \$\{\{ github\.event_name == 'workflow_dispatch' && format\('ci-\{0\}-dispatch-\{1\}', github\.workflow, github\.run_id\) \|\| format\('ci-\{0\}-\{1\}', github\.workflow, github\.event\.pull_request\.number \|\| github\.ref\) \}\}$/m
    );
    expect(ci).toContain(
      "format('ci-{0}-{1}', github.workflow, github.event.pull_request.number || github.ref)"
    );
    expect(cancel).toContain(
      `group: ci-${workflowName}-\${{ github.event.pull_request.number }}`
    );
    expect(cancel).toMatch(/cancel-in-progress: true/);
  });

  it("skips its only job so it never waits for a runner (#1492)", () => {
    const jobs = cancel.slice(cancel.indexOf("\njobs:"));
    expect(jobs).toMatch(/^\s+if: false$/m);
    expect(jobs.match(/^  [\w-]+:$/gm)).toHaveLength(1);
  });

  it("holds no permissions", () => {
    expect(cancel).toMatch(/^permissions: \{\}$/m);
  });
});

describe("cancel-closed-pr-study-data-core workflow", () => {
  const studyDataCore = read("study-data-core.yml");
  const cancel = read("cancel-closed-pr-study-data-core.yml");

  it("runs only when a pull request closes without branch or push triggers", () => {
    expect(studyDataCore).toMatch(/^\s*pull_request:\s*$/m);
    expect(cancel).toMatch(/pull_request:\s*\n\s*types: \[closed\]/);
    expect(cancel).not.toMatch(/^\s*branches:/m);
    expect(cancel).not.toMatch(/^\s*push:/m);
  });

  it("joins the same concurrency group as the PR's Study Data CORE runs", () => {
    expect(studyDataCore).toMatch(
      /^\s+group: \$\{\{ github\.event_name == 'workflow_dispatch' && format\('study-data-core-dispatch-\{0\}', github\.run_id\) \|\| github\.event_name == 'schedule' && format\('study-data-core-schedule-\{0\}', github\.ref\) \|\| format\('study-data-core-\{0\}', github\.event\.pull_request\.number \|\| github\.ref\) \}\}$/m
    );
    expect(studyDataCore).toContain(
      "format('study-data-core-{0}', github.event.pull_request.number || github.ref)"
    );
    expect(cancel).toContain(
      "group: study-data-core-${{ github.event.pull_request.number }}"
    );
    expect(cancel).toMatch(/cancel-in-progress: true/);
  });

  it("skips its only job on ubuntu-slim with a 1-minute timeout and static run step", () => {
    const jobs = cancel.slice(cancel.indexOf("\njobs:"));
    expect(jobs.match(/^  [\w-]+:$/gm)).toHaveLength(1);
    expect(jobs).toMatch(/^\s+if: false$/m);
    expect(jobs).toMatch(/^\s+runs-on: ubuntu-slim$/m);
    expect(jobs).toMatch(/^\s+timeout-minutes: 1$/m);
    const runMatch = jobs.match(/^\s+run:\s*(.+)$/m);
    expect(runMatch).not.toBeNull();
    expect(runMatch?.[1]).not.toContain("${{");
  });

  it("holds no permissions", () => {
    expect(cancel).toMatch(/^permissions: \{\}$/m);
  });
});

describe("cancel-closed-pr-codeql workflow", () => {
  const codeql = read("codeql.yml");
  const cancel = read("cancel-closed-pr-codeql.yml");

  it("runs only when a pull request into main closes", () => {
    expect(cancel).toMatch(/pull_request:\s*\n\s*types: \[closed\]/);
    expect(cancel).toMatch(/branches: \["main"\]/);
    expect(cancel).not.toMatch(/^\s*push:/m);
  });

  it("joins the same concurrency group as the PR's CodeQL runs", () => {
    const workflowName = codeql.match(/^name:\s*(.+)$/m)?.[1].trim();
    expect(workflowName).toBe("CodeQL");
    expect(codeql).toMatch(
      /^\s+group: \$\{\{ github\.event_name == 'workflow_dispatch' && format\('codeql-\{0\}-dispatch-\{1\}', github\.workflow, github\.run_id\) \|\| github\.event_name == 'schedule' && format\('codeql-\{0\}-schedule-\{1\}', github\.workflow, github\.ref\) \|\| format\('codeql-\{0\}-\{1\}', github\.workflow, github\.event\.pull_request\.number \|\| github\.ref\) \}\}$/m
    );
    expect(codeql).toContain(
      "format('codeql-{0}-{1}', github.workflow, github.event.pull_request.number || github.ref)"
    );
    expect(cancel).toContain(
      `group: codeql-${workflowName}-\${{ github.event.pull_request.number }}`
    );
    expect(cancel).toMatch(/cancel-in-progress: true/);
  });

  it("skips its only job so it never waits for a runner", () => {
    const jobs = cancel.slice(cancel.indexOf("\njobs:"));
    expect(jobs).toMatch(/^\s+if: false$/m);
    expect(jobs).toMatch(/^\s+timeout-minutes: 1$/m);
    expect(jobs.match(/^  [\w-]+:$/gm)).toHaveLength(1);
  });

  it("holds no permissions", () => {
    expect(cancel).toMatch(/^permissions: \{\}$/m);
  });
});

describe("multi-trigger workflow concurrency isolation", () => {
  const mainTriggers = ["push", "schedule", "workflow_dispatch"] as const;

  it("isolates push, schedule, and workflow_dispatch runs on refs/heads/main whenever cancel-in-progress is enabled", () => {
    const workflowFiles = fs
      .readdirSync(workflowDir)
      .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
      .sort();

    expect(workflowFiles.length).toBeGreaterThan(0);

    for (const file of workflowFiles) {
      const doc = yaml
        .parseDocument(read(file), { strict: true, uniqueKeys: true })
        .toJS() as ParsedWorkflow;

      if (!doc.concurrency || typeof doc.concurrency === "string") continue;
      const cancelInProgress = doc.concurrency["cancel-in-progress"];
      if (cancelInProgress === false || cancelInProgress == null) continue;

      const triggers = getTriggerNames(doc.on);
      const activeMainTriggers = mainTriggers.filter((trigger) =>
        triggers.includes(trigger)
      );
      if (activeMainTriggers.length < 2) continue;

      const groupTemplate = doc.concurrency.group;
      expect(
        groupTemplate,
        `${file} must define concurrency.group`
      ).toBeTruthy();

      const resolvedByTrigger = new Map<string, string>();
      for (const trigger of activeMainTriggers) {
        const group = evaluateConcurrencyGroup(groupTemplate!, {
          workflow: doc.name ?? file,
          ref: "refs/heads/main",
          event_name: trigger,
          run_id: "123456",
          event: trigger === "schedule" ? { schedule: "0 6 * * *" } : {},
        });
        expect(
          group.trim().length,
          `${file} (${trigger}) resolved to an empty concurrency group`
        ).toBeGreaterThan(0);
        resolvedByTrigger.set(trigger, group);
      }

      const uniqueGroups = new Set(resolvedByTrigger.values());
      expect(
        uniqueGroups.size,
        `${file} has colliding main concurrency groups across triggers: ${JSON.stringify(Object.fromEntries(resolvedByTrigger))}`
      ).toBe(activeMainTriggers.length);
    }
  });

  it("isolates concurrent workflow_dispatch runs and preserves PR group parity for codeql, study-data-core, and mutation-weekly", () => {
    const parse = (file: string) =>
      yaml
        .parseDocument(read(file), { strict: true, uniqueKeys: true })
        .toJS() as ParsedWorkflow;

    for (const file of [
      "codeql.yml",
      "study-data-core.yml",
      "mutation-weekly.yml",
    ]) {
      const doc = parse(file);
      const groupTemplate = (doc.concurrency as WorkflowConcurrency).group!;
      const run1 = evaluateConcurrencyGroup(groupTemplate, {
        workflow: doc.name ?? file,
        ref: "refs/heads/main",
        event_name: "workflow_dispatch",
        run_id: "111111",
        event: {},
      });
      const run2 = evaluateConcurrencyGroup(groupTemplate, {
        workflow: doc.name ?? file,
        ref: "refs/heads/main",
        event_name: "workflow_dispatch",
        run_id: "222222",
        event: {},
      });
      expect(run1).not.toBe(run2);
    }

    const codeqlDoc = parse("codeql.yml");
    const cancelCodeqlDoc = parse("cancel-closed-pr-codeql.yml");
    const prCtx: ActionsContext = {
      workflow: codeqlDoc.name ?? "CodeQL",
      ref: "refs/pull/42/merge",
      event_name: "pull_request",
      run_id: "999999",
      event: { pull_request: { number: "42" } },
    };
    expect(
      evaluateConcurrencyGroup(
        (codeqlDoc.concurrency as WorkflowConcurrency).group!,
        prCtx
      )
    ).toBe(
      evaluateConcurrencyGroup(
        (cancelCodeqlDoc.concurrency as WorkflowConcurrency).group!,
        prCtx
      )
    );

    const coreDoc = parse("study-data-core.yml");
    const cancelCoreDoc = parse("cancel-closed-pr-study-data-core.yml");
    const corePrCtx: ActionsContext = {
      workflow: coreDoc.name ?? "Study Data CDISC CORE",
      ref: "refs/pull/42/merge",
      event_name: "pull_request",
      run_id: "999999",
      event: { pull_request: { number: "42" } },
    };
    expect(
      evaluateConcurrencyGroup(
        (coreDoc.concurrency as WorkflowConcurrency).group!,
        corePrCtx
      )
    ).toBe(
      evaluateConcurrencyGroup(
        (cancelCoreDoc.concurrency as WorkflowConcurrency).group!,
        corePrCtx
      )
    );
  });
});
