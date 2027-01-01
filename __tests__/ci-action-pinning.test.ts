// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import yaml from "yaml";

interface WorkflowStep {
  name?: string;
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  shell?: string;
  run?: string;
}

interface ContainerConfig {
  image?: string;
}

interface WorkflowJob {
  uses?: string;
  if?: string;
  "runs-on"?: string;
  container?: string | ContainerConfig;
  services?: Record<string, string | ContainerConfig>;
  needs?: string | string[];
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  env?: Record<string, unknown>;
  "timeout-minutes"?: number;
  strategy?: {
    "fail-fast"?: boolean;
    matrix?: {
      language?: string[] | string;
    };
  };
  steps?: WorkflowStep[];
}

interface UsesReference {
  location: string;
  value: string;
  comment: string | null;
}

const SHA_PIN_PATTERN = /^[\w\-./]+@[a-f0-9]{40}$/i;
const GITHUB_OWNED_ACTION_PATTERN = /^(actions|github)\//;
const IMAGE_DIGEST_PATTERN = /^[\w.\-/]+:[\w.\-]+@sha256:[0-9a-f]{64}$/;

const parseYamlDocument = (content: string): yaml.Document.Parsed =>
  yaml.parseDocument(content, {
    strict: true,
    uniqueKeys: true,
  });

const extractUsesReference = (
  node: unknown,
  location: string
): UsesReference | null => {
  if (!yaml.isScalar(node) || typeof node.value !== "string") {
    return null;
  }
  return {
    location,
    value: node.value.trim(),
    comment: node.comment ?? null,
  };
};

const collectStepsUses = (
  stepsNode: unknown,
  prefix: string,
  refs: UsesReference[]
): void => {
  if (!yaml.isSeq(stepsNode)) return;
  stepsNode.items.forEach((stepNode, index) => {
    if (!yaml.isMap(stepNode)) return;
    const stepNameNode = stepNode.get("name", true);
    const stepLabel =
      yaml.isScalar(stepNameNode) && typeof stepNameNode.value === "string"
        ? stepNameNode.value
        : `step[${index}]`;
    const ref = extractUsesReference(
      stepNode.get("uses", true),
      `${prefix} -> ${stepLabel}`
    );
    if (ref) refs.push(ref);
  });
};

const collectWorkflowUses = (doc: yaml.Document.Parsed): UsesReference[] => {
  const refs: UsesReference[] = [];
  const jobsNode = doc.get("jobs", true);
  if (!yaml.isMap(jobsNode)) return refs;

  for (const pair of jobsNode.items) {
    const jobId = yaml.isScalar(pair.key)
      ? String(pair.key.value)
      : String(pair.key);
    const jobNode = pair.value;
    if (!yaml.isMap(jobNode)) continue;

    const jobUses = extractUsesReference(
      jobNode.get("uses", true),
      `job:${jobId}`
    );
    if (jobUses) refs.push(jobUses);

    collectStepsUses(jobNode.get("steps", true), `job:${jobId}`, refs);
  }

  return refs;
};

const collectActionUses = (doc: yaml.Document.Parsed): UsesReference[] => {
  const refs: UsesReference[] = [];
  collectStepsUses(doc.getIn(["runs", "steps"], true), "runs", refs);
  return refs;
};

const findUnpinnedUses = (refs: UsesReference[]): string[] => {
  const unpinned: string[] = [];
  for (const ref of refs) {
    if (ref.value.startsWith("./")) continue;
    const trimmedComment = ref.comment?.trim();
    const hasValidComment =
      trimmedComment === undefined || /^\S+$/.test(trimmedComment);
    if (!SHA_PIN_PATTERN.test(ref.value) || !hasValidComment) {
      unpinned.push(
        ref.comment !== null
          ? `${ref.location}: ${ref.value} #${ref.comment}`
          : `${ref.location}: ${ref.value}`
      );
    }
  }
  return unpinned;
};

const findDisallowedUses = (refs: UsesReference[]): string[] => {
  const disallowed: string[] = [];
  for (const ref of refs) {
    if (ref.value.startsWith("./")) continue;
    if (!GITHUB_OWNED_ACTION_PATTERN.test(ref.value)) {
      disallowed.push(`${ref.location}: ${ref.value}`);
    }
  }
  return disallowed;
};

const extractImageFromConfig = (
  config: string | ContainerConfig | undefined
): string | null => {
  if (typeof config === "string") return config.trim();
  if (config && typeof config.image === "string") return config.image.trim();
  return null;
};

const collectWorkflowImages = (doc: WorkflowDocument): string[] => {
  const images: string[] = [];
  for (const job of Object.values(doc.jobs ?? {})) {
    const containerImage = extractImageFromConfig(job.container);
    if (containerImage !== null) images.push(containerImage);

    for (const service of Object.values(job.services ?? {})) {
      const serviceImage = extractImageFromConfig(service);
      if (serviceImage !== null) images.push(serviceImage);
    }
  }
  return images;
};

const findUnpinnedImages = (images: string[]): string[] =>
  images.filter((image) => !IMAGE_DIGEST_PATTERN.test(image));

interface WorkflowDocument {
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  env?: Record<string, unknown>;
  concurrency?: Record<string, unknown>;
  jobs?: Record<string, WorkflowJob>;
}

describe("GitHub Actions SHA Pinning & Dependabot Verification", () => {
  const workflowDir = path.join(process.cwd(), ".github/workflows");
  const dependabotPath = path.join(process.cwd(), ".github/dependabot.yml");

  const workflowFiles = fs
    .readdirSync(workflowDir)
    .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"));

  const parseWorkflowDocument = (file: string): yaml.Document.Parsed => {
    const content = fs.readFileSync(path.join(workflowDir, file), "utf8");
    return parseYamlDocument(content);
  };

  const parseWorkflow = (file: string): WorkflowDocument =>
    parseWorkflowDocument(file).toJS() as WorkflowDocument;

  it("finds workflow files to inspect", () => {
    expect(workflowFiles.length).toBeGreaterThan(0);
  });

  it.each(workflowFiles)(
    "%s parses cleanly under strict YAML rules with unique keys",
    (file) => {
      const doc = parseWorkflow(file);
      expect(doc.jobs).toBeDefined();
    }
  );

  it.each(workflowFiles)(
    "%s pins all external actions to full 40-character commit SHAs with inline comments",
    (file) => {
      const doc = parseWorkflowDocument(file);
      const unpinnedActions = findUnpinnedUses(collectWorkflowUses(doc));
      expect(unpinnedActions).toEqual([]);
    }
  );

  it.each(workflowFiles)(
    "%s uses only GitHub-owned external actions (actions/* or github/*)",
    (file) => {
      const doc = parseWorkflowDocument(file);
      const disallowed = findDisallowedUses(collectWorkflowUses(doc));
      expect(disallowed).toEqual([]);
    }
  );

  it.each(workflowFiles)(
    "%s pins every container and service image by sha256 digest",
    (file) => {
      const doc = parseWorkflow(file);
      const unpinned = findUnpinnedImages(collectWorkflowImages(doc));
      expect(unpinned).toEqual([]);
    }
  );

  it.each(workflowFiles)(
    "%s declares explicit token permissions and concurrency controls",
    (file) => {
      const content = fs.readFileSync(path.join(workflowDir, file), "utf8");
      expect(content).toMatch(/^permissions:/m);
      expect(content).toMatch(/^\s*concurrency:/m);
    }
  );

  it.each(workflowFiles)(
    "%s disables credential persistence on every actions/checkout step",
    (file) => {
      const doc = parseWorkflow(file);
      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (step.uses?.startsWith("actions/checkout@")) {
            expect(
              step.with?.["persist-credentials"],
              `${file} -> ${jobId} -> ${step.name ?? "checkout"}`
            ).toBe(false);
          }
        }
      }
    }
  );

  it.each(workflowFiles)(
    "%s keys every npm setup-node cache explicitly to package-lock.json",
    (file) => {
      const doc = parseWorkflow(file);
      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (
            step.uses?.startsWith("actions/setup-node@") &&
            step.with?.cache === "npm"
          ) {
            expect(
              step.with?.["cache-dependency-path"],
              `${file} -> ${jobId} -> ${step.name ?? "setup-node"}`
            ).toBe("package-lock.json");
          }
        }
      }
    }
  );

  it.each(workflowFiles)(
    "%s never interpolates untrusted inputs, event payloads, or dynamic outputs directly inside run: shell scripts",
    (file) => {
      const doc = parseWorkflow(file);
      const unsafeExpressions: string[] = [];

      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (!step.run) continue;
          for (const match of step.run.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
            const expr = match[1].trim();
            // Only static integer matrix.shard and fixed-enum needs.<job>.result
            // are allowed inside run: blocks; all inputs, event fields, refs,
            // SHAs, step/job outputs, vars, and secrets must pass via env:.
            const isSafeStaticExpr =
              expr === "matrix.shard" ||
              /^needs\.[a-z0-9-]+\.result$/.test(expr);
            if (!isSafeStaticExpr) {
              unsafeExpressions.push(
                `${jobId} -> ${step.name ?? "run"}: \${{ ${expr} }}`
              );
            }
          }
        }
      }

      expect(unsafeExpressions).toEqual([]);
    }
  );

  it.each(workflowFiles)(
    "%s never combines setup-node-workspace with repository write grants or BOT_PR_APP_PRIVATE_KEY in the same job",
    (file) => {
      const doc = parseWorkflow(file);
      const violations: string[] = [];

      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        const steps = job.steps ?? [];
        const usesSetupNodeWorkspace = steps.some(
          (step) => step.uses === "./.github/actions/setup-node-workspace"
        );
        if (!usesSetupNodeWorkspace) continue;

        const effectivePermissions = job.permissions ?? doc.permissions ?? {};
        if (effectivePermissions.contents === "write") {
          violations.push(`${jobId}: contents: write`);
        }
        if (effectivePermissions["pull-requests"] === "write") {
          violations.push(`${jobId}: pull-requests: write`);
        }
        const usesBotPrKey = steps.some((step) =>
          JSON.stringify(step).includes("BOT_PR_APP_PRIVATE_KEY")
        );
        if (usesBotPrKey) {
          violations.push(`${jobId}: BOT_PR_APP_PRIVATE_KEY`);
        }
      }

      expect(violations).toEqual([]);
    }
  );

  it.each(workflowFiles)(
    "%s never binds secrets.* expressions in workflow-level or job-level env:",
    (file) => {
      const doc = parseWorkflow(file);
      const secretEnvPattern = /\$\{\{[\s\S]*\bsecrets\./;
      const violations: string[] = [];

      for (const [key, value] of Object.entries(doc.env ?? {})) {
        if (secretEnvPattern.test(String(value))) {
          violations.push(`workflow.env.${key}`);
        }
      }

      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        for (const [key, value] of Object.entries(job.env ?? {})) {
          if (secretEnvPattern.test(String(value))) {
            violations.push(`job:${jobId}.env.${key}`);
          }
        }
      }

      expect(violations).toEqual([]);
    }
  );

  it("isolates read-only setup jobs from write-privileged PR jobs in standards-watch.yml and cdisc-library-sync.yml", () => {
    const standardsWatch = parseWorkflow("standards-watch.yml");
    expect(standardsWatch.jobs?.watch?.permissions).toEqual({
      contents: "read",
    });
    expect(standardsWatch.jobs?.watch?.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uses: "./.github/actions/setup-node-workspace",
        }),
      ])
    );
    expect(standardsWatch.jobs?.["watch-pr"]?.needs).toBe("watch");
    expect(standardsWatch.jobs?.["watch-pr"]?.permissions).toEqual({
      contents: "write",
      "pull-requests": "write",
      issues: "write",
    });
    expect(
      (standardsWatch.jobs?.["watch-pr"]?.steps ?? []).some(
        (step) => step.uses === "./.github/actions/setup-node-workspace"
      )
    ).toBe(false);

    const cdiscSync = parseWorkflow("cdisc-library-sync.yml");
    expect(cdiscSync.jobs?.sync?.permissions).toEqual({ contents: "read" });
    expect(cdiscSync.jobs?.sync?.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uses: "./.github/actions/setup-node-workspace",
        }),
      ])
    );
    expect(cdiscSync.jobs?.["sync-pr"]?.needs).toBe("sync");
    expect(cdiscSync.jobs?.["sync-pr"]?.permissions).toEqual({
      contents: "write",
      "pull-requests": "write",
      issues: "write",
    });
    expect(
      (cdiscSync.jobs?.["sync-pr"]?.steps ?? []).some(
        (step) => step.uses === "./.github/actions/setup-node-workspace"
      )
    ).toBe(false);
  });

  it("scopes WAREHOUSE_DATABASE_URL to database steps only in dsql-load.yml", () => {
    const dsqlLoad = parseWorkflow("dsql-load.yml");
    expect(dsqlLoad.permissions).toEqual({ contents: "read" });
    const loadJob = dsqlLoad.jobs?.load;
    expect(loadJob?.env).toBeUndefined();
    const stepsWithSecret = (loadJob?.steps ?? [])
      .filter((step) =>
        Object.values(step.env ?? {}).some((value) =>
          String(value).includes("secrets.WAREHOUSE_DATABASE_URL")
        )
      )
      .map((step) => step.name);
    expect(stepsWithSecret).toEqual([
      "Check configuration",
      "Load, check parity and write the manifest",
    ]);
  });

  it("scopes every weekly-train.yml job to explicit least-privilege permissions with empty top-level permissions", () => {
    const doc = parseWorkflow("weekly-train.yml");
    expect(doc.permissions).toEqual({});
    expect(doc.jobs?.gate?.permissions).toEqual({
      contents: "read",
      checks: "read",
      actions: "read",
      issues: "write",
    });
    expect(doc.jobs?.["rc-build"]?.permissions).toEqual({ contents: "read" });
    expect(doc.jobs?.["rc-browser"]?.permissions).toEqual({ contents: "read" });
    expect(doc.jobs?.["rc-browser-report"]?.permissions).toEqual({
      contents: "read",
    });
    expect(doc.jobs?.["rc-failed"]?.permissions).toEqual({ issues: "write" });
    expect(doc.jobs?.["attest-release"]?.permissions).toEqual({
      contents: "read",
      "id-token": "write",
      attestations: "write",
    });
    expect(doc.jobs?.train?.permissions).toEqual({
      contents: "write",
      issues: "write",
    });
    expect(doc.jobs?.train?.needs).toContain("rc-browser-report");
    expect(doc.jobs?.train?.needs).toContain("attest-release");
    expect(doc.jobs?.probe?.permissions).toEqual({ contents: "read" });
    expect(doc.jobs?.publish?.permissions).toEqual({ contents: "write" });
    expect(doc.jobs?.["hold-after-probe"]?.permissions).toEqual({
      issues: "write",
    });
  });

  it.each([
    "cdisc-library-sync.yml",
    "scheduled-security-audit.yml",
    "standards-watch.yml",
  ])(
    "%s keeps top-level permissions read-only and scopes write grants to the job",
    (file) => {
      const doc = parseWorkflow(file);
      expect(doc.permissions).toEqual({ contents: "read" });
    }
  );

  it("consolidates the monthly overrides-audit job inside scheduled-security-audit.yml", () => {
    expect(fs.existsSync(path.join(workflowDir, "overrides-audit.yml"))).toBe(
      false
    );
    const doc = parseWorkflow("scheduled-security-audit.yml");
    expect(doc.jobs?.["scheduled-security-audit"]?.permissions).toEqual({
      contents: "read",
      issues: "write",
    });
    expect(doc.jobs?.["overrides-audit"]?.permissions).toEqual({
      contents: "read",
      issues: "write",
    });
  });

  it("has dependabot.yml configured for github-actions with weekly schedule", () => {
    expect(fs.existsSync(dependabotPath)).toBe(true);
    const content = fs.readFileSync(dependabotPath, "utf8");
    expect(content).toContain('package-ecosystem: "github-actions"');
    expect(content).toContain('interval: "weekly"');
  });

  it("has dependabot.yml grouping npm patch and minor updates and ignoring majors (#2511)", () => {
    const content = fs.readFileSync(dependabotPath, "utf8");
    expect(content).toContain('package-ecosystem: "npm"');
    expect(content).toContain('"version-update:semver-major"');
    expect(content).toMatch(/npm-minor-and-patch:[\s\S]*"minor"[\s\S]*"patch"/);
  });

  it("groups npm security updates apart from version updates and lets releases age first", () => {
    const content = fs.readFileSync(dependabotPath, "utf8");
    expect(content).toMatch(/npm-security:\n\s+applies-to: security-updates/);
    expect(content).toMatch(
      /playwright:\n\s+patterns:\n\s+- "@playwright\/test"/
    );
    expect(content).toMatch(
      /cooldown:\n\s+default-days: 7\n\s+semver-patch-days: 3/
    );
  });

  it("skips only markdownlint-cli 0.50.0, whose re2js and argparse fail the audits (SECURITY.md)", () => {
    const content = fs.readFileSync(dependabotPath, "utf8");
    expect(content).toMatch(
      /- dependency-name: "markdownlint-cli"\n\s+versions: \["0\.50\.0"\]/
    );
  });
});

describe("GitHub Actions Least-Privilege & Expression Hardening", () => {
  const workflowDir = path.join(process.cwd(), ".github/workflows");
  const readWorkflow = (file: string) =>
    fs.readFileSync(path.join(workflowDir, file), "utf8");

  it.each([
    "ci.yml",
    "study-data-core.yml",
    "synthetic-probes.yml",
    "scheduled-security-audit.yml",
  ])(
    "%s sets persist-credentials: false on every actions/checkout step",
    (file) => {
      const content = readWorkflow(file);
      const steps = content.split(/\n\s+-\s+name:\s+/).slice(1);
      const checkouts = steps.filter((step) =>
        step.includes("uses: actions/checkout@")
      );
      expect(checkouts.length).toBeGreaterThan(0);
      for (const step of checkouts) {
        expect(step).toContain("persist-credentials: false");
      }
    }
  );

  it("synthetic-probes.yml configures concurrency, validates target_url, and avoids ${{ }} inside run blocks", () => {
    const content = readWorkflow("synthetic-probes.yml");
    expect(content).toContain(
      "group: synthetic-probes-${{ github.event_name }}-${{ github.ref }}"
    );
    expect(content).toContain(
      "cancel-in-progress: ${{ github.event_name != 'workflow_call' }}"
    );
    expect(content).toContain("PROBE_TARGET: ${{ steps.target.outputs.url }}");

    const lines = content.split("\n");
    let inRun = false;
    let runIndent = 0;
    const interpolatedLines: string[] = [];
    lines.forEach((line, index) => {
      const runMatch = line.match(/^(\s*(?:-\s+)?)run:\s*(.*)$/);
      if (runMatch) {
        const rest = runMatch[2];
        if (rest === "|" || rest === ">" || rest === "|-" || rest === ">-") {
          inRun = true;
          runIndent = line.indexOf("run:");
        } else {
          inRun = false;
          if (rest.includes("${{")) {
            interpolatedLines.push(`${index + 1}: ${line.trim()}`);
          }
        }
        return;
      }
      if (inRun) {
        if (line.trim() === "") return;
        const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
        if (indent <= runIndent) {
          inRun = false;
        } else if (line.includes("${{")) {
          interpolatedLines.push(`${index + 1}: ${line.trim()}`);
        }
      }
    });
    expect(interpolatedLines).toEqual([]);
  });

  it("scheduled-security-audit.yml configures concurrency and scopes issues: write to the job", () => {
    const content = readWorkflow("scheduled-security-audit.yml");
    expect(content).toContain(
      "group: scheduled-security-audit-${{ github.event.schedule || github.event_name }}-${{ github.ref }}"
    );
    expect(content).toContain("cancel-in-progress: true");
    const header = content.slice(0, content.indexOf("\njobs:\n"));
    expect(header).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(header).not.toContain("issues: write");
    const job = content.slice(content.indexOf("\njobs:\n"));
    expect(job).toMatch(
      /^ {4}permissions:\n {6}contents: read\n {6}issues: write$/m
    );
  });
});

interface CompositeActionDocument {
  name?: string;
  inputs?: Record<string, { default?: string }>;
  runs?: {
    using?: string;
    steps?: WorkflowStep[];
  };
}

describe("GitHub Composite Actions SHA Pinning & Hardening", () => {
  const actionsDir = path.join(process.cwd(), ".github/actions");

  const compositeActionFiles = fs.existsSync(actionsDir)
    ? fs
        .readdirSync(actionsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) => {
          const dir = path.join(actionsDir, entry.name);
          return ["action.yml", "action.yaml"]
            .filter((file) => fs.existsSync(path.join(dir, file)))
            .map((file) => `${entry.name}/${file}`);
        })
        .sort()
    : [];

  const parseActionDocument = (relPath: string): yaml.Document.Parsed => {
    const content = fs.readFileSync(path.join(actionsDir, relPath), "utf8");
    return parseYamlDocument(content);
  };

  const parseAction = (relPath: string): CompositeActionDocument =>
    parseActionDocument(relPath).toJS() as CompositeActionDocument;

  it("discovers composite actions under .github/actions", () => {
    expect(compositeActionFiles).toContain("setup-node-workspace/action.yml");
    expect(compositeActionFiles).toContain("workflow-security-lint/action.yml");
  });

  it.each(compositeActionFiles)(
    "%s parses cleanly under strict YAML rules as a composite action",
    (relPath) => {
      const doc = parseAction(relPath);
      expect(doc.runs?.using).toBe("composite");
      expect(Array.isArray(doc.runs?.steps)).toBe(true);
      expect(doc.runs?.steps?.length).toBeGreaterThan(0);
    }
  );

  it.each(compositeActionFiles)(
    "%s pins all external actions to full 40-character commit SHAs with inline comments",
    (relPath) => {
      const doc = parseActionDocument(relPath);
      const unpinnedActions = findUnpinnedUses(collectActionUses(doc));
      expect(unpinnedActions).toEqual([]);
    }
  );

  it.each(compositeActionFiles)(
    "%s uses only GitHub-owned external actions (actions/* or github/*)",
    (relPath) => {
      const doc = parseActionDocument(relPath);
      const disallowed = findDisallowedUses(collectActionUses(doc));
      expect(disallowed).toEqual([]);
    }
  );

  it.each(compositeActionFiles)(
    "%s disables credential persistence on any checkout and keys npm setup-node cache to package-lock.json",
    (relPath) => {
      const doc = parseAction(relPath);
      for (const step of doc.runs?.steps ?? []) {
        if (step.uses?.startsWith("actions/checkout@")) {
          expect(
            step.with?.["persist-credentials"],
            `${relPath} -> ${step.name ?? "checkout"}`
          ).toBe(false);
        }
        if (
          step.uses?.startsWith("actions/setup-node@") &&
          step.with?.cache === "npm"
        ) {
          expect(
            step.with?.["cache-dependency-path"],
            `${relPath} -> ${step.name ?? "setup-node"}`
          ).toBe("package-lock.json");
        }
      }
    }
  );

  it.each(compositeActionFiles)(
    "%s never interpolates ${{ }} expressions directly inside run: shell scripts",
    (relPath) => {
      const doc = parseAction(relPath);
      const unsafeExpressions: string[] = [];

      for (const step of doc.runs?.steps ?? []) {
        if (!step.run) continue;
        for (const match of step.run.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
          unsafeExpressions.push(
            `${step.name ?? "run"}: \${{ ${match[1].trim()} }}`
          );
        }
      }

      expect(unsafeExpressions).toEqual([]);
    }
  );
});

describe("CI & Release Supply-Chain Controls", () => {
  const workflowDir = path.join(process.cwd(), ".github/workflows");
  const actionsDir = path.join(process.cwd(), ".github/actions");

  const parseWorkflow = (file: string): WorkflowDocument =>
    yaml
      .parseDocument(fs.readFileSync(path.join(workflowDir, file), "utf8"), {
        strict: true,
        uniqueKeys: true,
      })
      .toJS() as WorkflowDocument;

  const parseAction = (relPath: string): CompositeActionDocument =>
    yaml
      .parseDocument(fs.readFileSync(path.join(actionsDir, relPath), "utf8"), {
        strict: true,
        uniqueKeys: true,
      })
      .toJS() as CompositeActionDocument;

  it("enforces CodeQL Advanced Setup permissions, language matrix, concurrency, and timeouts in codeql.yml", () => {
    const codeqlPath = path.join(workflowDir, "codeql.yml");
    expect(fs.existsSync(codeqlPath)).toBe(true);

    const doc = parseWorkflow("codeql.yml");
    expect(doc.permissions).toEqual({});
    expect(doc.concurrency).toEqual({
      group:
        "${{ github.event_name == 'workflow_dispatch' && format('codeql-{0}-dispatch-{1}', github.workflow, github.run_id) || github.event_name == 'schedule' && format('codeql-{0}-schedule-{1}', github.workflow, github.ref) || format('codeql-{0}-{1}', github.workflow, github.event.pull_request.number || github.ref) }}",
      "cancel-in-progress": true,
    });

    const on = doc.on as {
      push?: { branches?: string[]; "paths-ignore"?: string[] };
      pull_request?: {
        branches?: string[];
        types?: string[];
        "paths-ignore"?: string[];
      };
      schedule?: Array<{ cron?: string }>;
      workflow_dispatch?: unknown;
    };
    expect(on.push?.branches).toContain("main");
    expect(on.pull_request?.branches).toContain("main");
    expect(on.pull_request?.types).toEqual([
      "opened",
      "synchronize",
      "reopened",
      "ready_for_review",
    ]);
    expect(on.pull_request?.["paths-ignore"]).toEqual(
      expect.arrayContaining(["docs/**", "adr/**", "**/*.md"])
    );
    expect(on.push?.["paths-ignore"]).toEqual(
      on.pull_request?.["paths-ignore"]
    );
    expect(Array.isArray(on.schedule)).toBe(true);
    expect(on.schedule?.length).toBeGreaterThan(0);
    expect("workflow_dispatch" in on).toBe(true);

    const scopeJob = doc.jobs?.scope;
    expect(scopeJob).toBeDefined();
    expect(scopeJob?.["runs-on"]).toBe("ubuntu-slim");
    expect(scopeJob?.["timeout-minutes"]).toBe(5);
    expect(scopeJob?.permissions).toEqual({
      contents: "read",
    });
    expect(scopeJob?.if).toBe(
      "${{ github.event_name != 'pull_request' || !github.event.pull_request.draft }}"
    );
    expect(scopeJob?.outputs).toEqual({
      languages: "${{ steps.scope.outputs.languages }}",
      has_languages: "${{ steps.scope.outputs.has_languages }}",
    });

    const scopeSteps = scopeJob?.steps ?? [];
    const scopeCheckoutStep = scopeSteps.find((s) =>
      s.uses?.startsWith("actions/checkout@")
    );
    expect(scopeCheckoutStep).toBeDefined();
    expect(scopeCheckoutStep?.if).toBe(
      "${{ github.event_name == 'pull_request' || github.event_name == 'push' }}"
    );
    expect(scopeCheckoutStep?.with?.["fetch-depth"]).toBe(2);
    expect(scopeCheckoutStep?.with?.["persist-credentials"]).toBe(false);

    const scopeRunStep = scopeSteps.find((s) => typeof s.run === "string");
    expect(scopeRunStep).toBeDefined();
    expect(scopeRunStep?.env).toEqual({
      EVENT_NAME: "${{ github.event_name }}",
      PR_HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
      PUSH_BEFORE: "${{ github.event.before }}",
    });
    expect(scopeRunStep?.run).toContain(
      'languages=\'["javascript-typescript","actions"]\''
    );
    expect(scopeRunStep?.run).toContain('has_languages="true"');

    const analyzeJob = doc.jobs?.analyze;
    expect(analyzeJob).toBeDefined();
    expect(analyzeJob?.needs).toBe("scope");
    expect(analyzeJob?.if).toBe(
      "${{ !cancelled() && needs.scope.outputs.has_languages == 'true' }}"
    );
    expect(analyzeJob?.permissions).toEqual({
      actions: "read",
      contents: "read",
      "security-events": "write",
    });
    expect(analyzeJob?.["timeout-minutes"]).toBe(45);
    expect(analyzeJob?.strategy?.["fail-fast"]).toBe(false);
    expect(analyzeJob?.strategy?.matrix?.language).toBe(
      "${{ fromJSON(needs.scope.outputs.languages) }}"
    );

    const steps = analyzeJob?.steps ?? [];
    const checkoutStep = steps.find((s) =>
      s.uses?.startsWith("actions/checkout@")
    );
    expect(checkoutStep?.with?.["persist-credentials"]).toBe(false);

    const initStep = steps.find((s) =>
      s.uses?.startsWith("github/codeql-action/init@")
    );
    expect(initStep).toBeDefined();
    expect(initStep?.with?.languages).toBe("${{ matrix.language }}");
    expect(initStep?.with?.["build-mode"]).toBe("none");

    const analyzeStep = steps.find((s) =>
      s.uses?.startsWith("github/codeql-action/analyze@")
    );
    expect(analyzeStep).toBeDefined();
    expect(analyzeStep?.with?.category).toBe(
      "/language:${{ matrix.language }}"
    );
  });

  it("verifies actionlint and zizmor binaries by SHA-256 and runs offline in workflow-security-lint composite action", () => {
    const actionPath = path.join(
      actionsDir,
      "workflow-security-lint/action.yml"
    );
    expect(fs.existsSync(actionPath)).toBe(true);

    const doc = parseAction("workflow-security-lint/action.yml");
    const steps = doc.runs?.steps ?? [];

    const cacheStep = steps.find((s) => s.uses?.startsWith("actions/cache@"));
    expect(cacheStep).toBeDefined();

    const installStep = steps.find(
      (s) => s.run?.includes("sha256sum -c") && s.env?.ACTIONLINT_SHA256
    );
    expect(installStep).toBeDefined();
    expect(installStep?.env?.ACTIONLINT_SHA256).toMatch(/^[a-f0-9]{64}$/);
    expect(installStep?.env?.ZIZMOR_SHA256).toMatch(/^[a-f0-9]{64}$/);
    expect(installStep?.run).toContain("--proto '=https' --tlsv1.2");

    const verifyBinStep = steps.find(
      (s) => s.run?.includes("sha256sum -c") && s.env?.ACTIONLINT_BIN_SHA256
    );
    expect(verifyBinStep).toBeDefined();
    expect(verifyBinStep?.if).toBeUndefined();
    expect(verifyBinStep?.env?.ACTIONLINT_BIN_SHA256).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyBinStep?.env?.ZIZMOR_BIN_SHA256).toMatch(/^[a-f0-9]{64}$/);

    const actionlintStep = steps.find(
      (s) =>
        s.run?.includes("/actionlint") &&
        !s.run?.includes("sha256sum -c") &&
        !s.env?.ACTIONLINT_SHA256
    );
    const zizmorStep = steps.find(
      (s) => s.run?.includes("zizmor") && s.run?.includes("--no-online-audits")
    );
    const shellcheckStep = steps.find((s) =>
      s.run?.includes("npm run lint:shell")
    );
    expect(actionlintStep).toBeDefined();
    expect(actionlintStep?.run).not.toMatch(/-shellcheck=/);
    expect(actionlintStep?.run).toContain("command -v shellcheck");
    expect(zizmorStep).toBeDefined();
    expect(shellcheckStep).toBeDefined();
    expect(shellcheckStep?.shell).toBe("bash");
  });

  it("wires workflow-security-lint into static-gate in ci.yml", () => {
    const doc = parseWorkflow("ci.yml");
    const staticSteps = doc.jobs?.["static-gate"]?.steps ?? [];
    const lintStep = staticSteps.find(
      (s) => s.uses === "./.github/actions/workflow-security-lint"
    );
    expect(lintStep).toBeDefined();
  });

  it("runs actions/dependency-review-action in security-gate aligned with license-policy.json and read-only permissions", () => {
    const doc = parseWorkflow("ci.yml");
    const securityGate = doc.jobs?.["security-gate"];
    expect(securityGate?.permissions).toEqual({ contents: "read" });

    const reviewStep = (securityGate?.steps ?? []).find((s) =>
      s.uses?.startsWith("actions/dependency-review-action@")
    );
    expect(reviewStep).toBeDefined();
    expect(reviewStep?.if).toContain("github.event_name == 'pull_request'");
    expect(reviewStep?.with?.["fail-on-severity"]).toBe("moderate");
    expect(reviewStep?.with?.["comment-summary-in-pr"]).toBe("never");

    const licensePolicy = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "config/license-policy.json"),
        "utf8"
      )
    ) as { allowedLicenses: string[] };
    const configuredLicenses = String(
      reviewStep?.with?.["allow-licenses"] ?? ""
    )
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .sort();
    expect(configuredLicenses).toEqual(
      [...licensePolicy.allowedLicenses].sort()
    );
  });

  it("generates CycloneDX SBOM, deterministic release bundle, and SHA256SUMS, attaches all three to drafted releases, and signs SLSA provenance in weekly-train.yml", () => {
    const doc = parseWorkflow("weekly-train.yml");

    const rcBuildSteps = doc.jobs?.["rc-build"]?.steps ?? [];
    const sbomStep = rcBuildSteps.find((s) =>
      s.run?.includes("npm sbom --sbom-format=cyclonedx")
    );
    expect(sbomStep).toBeDefined();
    expect(sbomStep?.run).toContain(
      "sha256sum release-bundle.tar.gz sbom.cdx.json > SHA256SUMS.txt"
    );

    const supplyChainUploadStep = rcBuildSteps.find(
      (s) =>
        s.uses?.startsWith("actions/upload-artifact@") &&
        s.with?.name === "release-supply-chain-artifacts"
    );
    expect(supplyChainUploadStep).toBeDefined();
    expect(String(supplyChainUploadStep?.with?.path ?? "")).toContain(
      "release-artifacts/release-bundle.tar.gz"
    );
    expect(String(supplyChainUploadStep?.with?.path ?? "")).toContain(
      "release-artifacts/sbom.cdx.json"
    );
    expect(String(supplyChainUploadStep?.with?.path ?? "")).toContain(
      "release-artifacts/SHA256SUMS.txt"
    );

    const attestJob = doc.jobs?.["attest-release"];
    expect(attestJob).toBeDefined();
    expect(attestJob?.["timeout-minutes"]).toBeGreaterThan(0);
    expect(attestJob?.permissions).toEqual({
      contents: "read",
      "id-token": "write",
      attestations: "write",
    });

    const attestStep = (attestJob?.steps ?? []).find((s) =>
      s.uses?.startsWith("actions/attest-build-provenance@")
    );
    expect(attestStep).toBeDefined();
    expect(String(attestStep?.with?.["subject-path"] ?? "")).toContain(
      "release-artifacts/release-bundle.tar.gz"
    );
    expect(String(attestStep?.with?.["subject-path"] ?? "")).toContain(
      "release-artifacts/sbom.cdx.json"
    );
    expect(String(attestStep?.with?.["subject-path"] ?? "")).toContain(
      "release-artifacts/SHA256SUMS.txt"
    );

    // Ensure no other job in weekly-train.yml holds id-token or attestations write.
    for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
      if (jobId === "attest-release") continue;
      expect(job.permissions?.["id-token"], jobId).toBeUndefined();
      expect(job.permissions?.attestations, jobId).toBeUndefined();
    }

    const trainSteps = doc.jobs?.train?.steps ?? [];
    const draftStep = trainSteps.find((s) =>
      s.run?.includes("gh release create")
    );
    expect(draftStep?.run).toContain(
      "release-bundle.tar.gz#release-bundle-${tag}.tar.gz"
    );
    expect(draftStep?.run).toContain("sbom.cdx.json#sbom-${tag}.cdx.json");
    expect(draftStep?.run).toContain("SHA256SUMS.txt#SHA256SUMS-${tag}.txt");
  });

  describe("Service worker source map in build artifacts (#4558)", () => {
    // The build does not emit public/sw.js.map, so `tar` fails on it by name.
    it.each(["weekly-train.yml", "ci.yml"])(
      "packages sw.js without naming its source map in %s",
      (file) => {
        const doc = parseWorkflow(file);
        const steps = Object.values(doc.jobs ?? {}).flatMap(
          (job) => job.steps ?? []
        );
        const inputs = steps.flatMap((step) => [
          step.run ?? "",
          String(step.with?.path ?? ""),
        ]);
        expect(inputs.some((input) => input.includes("public/sw.js"))).toBe(
          true
        );
        expect(
          inputs.filter((input) => input.includes("public/sw.js.map"))
        ).toEqual([]);
      }
    );
  });
});

describe("YAML AST Pinning Helper Regression Checks", () => {
  const validSha = "0123456789abcdef0123456789abcdef01234567";
  const validDigest =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  it("catches unnamed - uses: steps in workflows and composite actions", () => {
    const workflowDoc = parseYamlDocument(`
jobs:
  build:
    steps:
      - uses: third-party/action@v1
      - uses: actions/checkout@${validSha} # v6.0.2
`);
    const workflowRefs = collectWorkflowUses(workflowDoc);
    expect(findUnpinnedUses(workflowRefs)).toEqual([
      "job:build -> step[0]: third-party/action@v1",
    ]);
    expect(findDisallowedUses(workflowRefs)).toEqual([
      "job:build -> step[0]: third-party/action@v1",
    ]);

    const actionDoc = parseYamlDocument(`
runs:
  using: composite
  steps:
    - uses: third-party/helper@v2
    - uses: ./local-helper
`);
    const actionRefs = collectActionUses(actionDoc);
    expect(findUnpinnedUses(actionRefs)).toEqual([
      "runs -> step[0]: third-party/helper@v2",
    ]);
    expect(findDisallowedUses(actionRefs)).toEqual([
      "runs -> step[0]: third-party/helper@v2",
    ]);
  });

  it("catches job-level unpinned or non-GitHub uses: while exempting local reusable workflows", () => {
    const workflowDoc = parseYamlDocument(`
jobs:
  local-reuse:
    uses: ./.github/workflows/synthetic-probes.yml
  external-unpinned:
    uses: actions/reusable-workflow/.github/workflows/ci.yml@v1
  external-third-party:
    uses: third-party/reusable/.github/workflows/ci.yml@${validSha} # v1.0.0
  external-bad-comment:
    uses: actions/reusable/.github/workflows/ci.yml@${validSha} # two words
`);
    const refs = collectWorkflowUses(workflowDoc);
    expect(findUnpinnedUses(refs)).toEqual([
      "job:external-unpinned: actions/reusable-workflow/.github/workflows/ci.yml@v1",
      `job:external-bad-comment: actions/reusable/.github/workflows/ci.yml@${validSha} # two words`,
    ]);
    expect(findDisallowedUses(refs)).toEqual([
      `job:external-third-party: third-party/reusable/.github/workflows/ci.yml@${validSha}`,
    ]);
  });

  it("catches quoted, trailing-comment, and shorthand container/service images without sha256 digests", () => {
    const workflow = parseYamlDocument(`
jobs:
  quoted-container:
    container:
      image: "postgres:17"
  commented-service:
    services:
      db:
        image: postgres:17 # temporary override
  shorthand-container:
    container: node:22-alpine
  pinned-all:
    container: "mcr.microsoft.com/playwright:v1.65.1-noble@sha256:${validDigest}" # pinned
    services:
      postgres:
        image: mirror.gcr.io/library/postgres:17@sha256:${validDigest} # pinned
`).toJS() as WorkflowDocument;

    const images = collectWorkflowImages(workflow);
    expect(images).toHaveLength(5);
    expect(findUnpinnedImages(images)).toEqual([
      "postgres:17",
      "postgres:17",
      "node:22-alpine",
    ]);
  });
});
