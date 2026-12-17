// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const workflowDir = path.join(process.cwd(), ".github/workflows");
const read = (file: string) =>
  fs.readFileSync(path.join(workflowDir, file), "utf8");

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
    expect(studyDataCore).toContain(
      "group: study-data-core-${{ github.event.pull_request.number || github.ref }}"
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
    expect(codeql).toContain(
      "group: codeql-${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}"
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
