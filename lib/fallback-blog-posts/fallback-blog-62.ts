import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-62",
  slug: "yaml-ast-and-shell-tokenization-in-ci-contract-tests",
  title:
    "Parsing YAML ASTs and POSIX shell commands in GitHub Actions contract tests",
  dek: "Why line-prefix regexes miss unpinned actions, container images, and bare CLI invocations in workflow files, how strict yaml.parseDocument traversal and a lightweight shell command-position scanner close those gaps, and when indentation-based job slicing is still good enough.",
  pillar: "agent-first-dx",
  tags: "agents, ci, github-actions, yaml, ast, shell, supply-chain, testing, security",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-20T12:00:00.000Z"),
  updated_at: new Date("2026-12-20T12:00:00.000Z"),
  body: `
<p>Line-based regular expressions are a convenient way to start testing GitHub Actions workflows, and a reliable way to miss real supply-chain regressions once a repository grows. Earlier, in <a href="/blog/ast-dead-code-scanner-and-ratcheted-export-baseline">Replacing a regex dead-code scanner with ts.createSourceFile and a 271-export ratchet</a>, I hit the same wall on TypeScript exports: regexes cannot distinguish syntax from strings, comments, or nested structures. In <a href="/blog/polyglot-ci-hash-pinned-python-caches-and-release-train-hardening">Hardening polyglot CI</a>, I covered hash-pinned Python installs, config-hashed caches, and release-train gates. The remaining blind spot lived inside the workflow contract tests themselves.</p>
<p>Across 16 workflow files under <code>.github/workflows/</code> and 2 local composite actions (<code>setup-node-workspace</code> and <code>workflow-security-lint</code>) under <code>.github/actions/</code>, our Vitest contract suites originally scanned raw text with line-prefix patterns. Those regexes worked when every step carried a <code>- name:</code> line above <code>uses:</code>, every container image sat on an unquoted <code>image:</code> line, and every shell command started at the beginning of a line inside a <code>run:</code> block. The moment a contributor or one of our coding agents wrote a valid GitHub Actions construct outside that narrow formatting convention, the test silently passed.</p>
<p>In commit <code>49e494e2</code> (PR #4449, 694 insertions and 166 deletions across three CI test files), I replaced the fragile line matching in <code>__tests__/ci-action-pinning.test.ts</code> and <code>__tests__/ci-toolchain-pinning.test.ts</code> with strict YAML AST parsing via <code>yaml</code> 2.9.1 and a small POSIX shell command-position scanner, while leaving the structural job-graph assertions in <code>__tests__/ci-execution-policy.test.ts</code> on an indentation-based job slicer after expanding its file discovery to both <code>.yml</code> and <code>.yaml</code>. Every pattern below is standalone and maps directly onto any Vitest or Jest workflow contract suite.</p>

<h2>Where line-prefix regexes fail on real GitHub Actions YAML</h2>
<p>GitHub Actions YAML allows several legal shapes for the exact same security-sensitive field. Two primary external references explain why missing even one of those shapes matters:</p>
<ul>
  <li>The <a href="https://docs.github.com/en/actions/reference/security/secure-use">GitHub Docs Secure use reference</a> instructs teams to pin third-party actions and reusable workflows to full-length 40-character commit SHAs rather than mutable tags, and to pass untrusted <code>\${{ }}</code> expressions through intermediate <code>env:</code> bindings instead of interpolating them directly into shell scripts.</li>
  <li>The <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md#pinned-dependencies">OpenSSF Scorecard Pinned-Dependencies check</a> requires workflow actions, container images, and package installs in build and release pipelines to resolve to explicit cryptographic hashes rather than mutable version tags or ranges.</li>
</ul>
<p>A line-prefix regex check only enforces those rules on the narrow subset of YAML formatting its author happened to imagine. In practice, five valid GitHub Actions constructs slip right past raw text matching:</p>
<ol>
  <li>Unnamed sequence steps written as <code>- uses: third-party/action@v1</code> or <code>- run: prettier --check .</code> omit the usual <code>- name:</code> header, so a regex expecting whitespace before <code>uses:</code> or splitting on <code>- name:</code> misses the step completely.</li>
  <li>Job-level reusable workflows use <code>uses:</code> directly under a workflow job map instead of inside <code>steps:</code>. A matcher scoped to step indentation skips external reusable workflow calls.</li>
  <li>Container and service images can be written in map form (<code>container: { image: "postgres:17" }</code>), with quotes, with trailing comments (<code>image: postgres:17 # temporary override</code>), or in string shorthand (<code>container: node:22-alpine</code>). A line regex looking for unquoted <code>image:</code> lines misses shorthand strings and mishandles comments.</li>
  <li>Shell commands inside <code>run:</code> blocks rarely stay at column zero. Environment prefixes (<code>CI=true stryker run</code>), logical chains (<code>echo ok &amp;&amp; npx prettier --check .</code>), pipes, subshells, compound keywords (<code>if ...; then tsc --noEmit; fi</code>), and nested command substitutions (<code>VERSION=$(prettier --version)</code>) all place an executable in command position without starting a new line.</li>
  <li>Plain JavaScript objects produced by <code>yaml.parse()</code> discard YAML comments. If your policy also verifies the inline version comment beside a 40-character SHA pin (for example <code># v6.0.2</code>), converting straight to plain JS throws away the very metadata you need to inspect.</li>
</ol>
<p>On top of missed bypasses, raw text scans also produce false positives whenever a workflow mentions a tool name inside a shell comment, a quoted <code>echo</code> string, or a heredoc body used to generate release notes or issue comments. Once a security test fires false alarms on prose inside a heredoc, people start adding ad-hoc exclusions that weaken the check further.</p>

<h2>Strict YAML AST traversal and scalar comment checks</h2>
<p>To inspect both structure and inline comments without losing strict syntax validation, <code>__tests__/ci-action-pinning.test.ts</code> parses every workflow and composite action through the <a href="https://github.com/eemeli/yaml/blob/main/docs/04_documents.md">eemeli/yaml Document API</a> in <code>yaml</code> 2.9.1. Calling <code>yaml.parseDocument</code> with <code>strict: true</code> and <code>uniqueKeys: true</code> enforces YAML 1.2 specification rules, rejects duplicate mapping keys that can hide a shadowed field from reviewers, and returns a CST-backed AST where every scalar node preserves its trailing comment on <code>node.comment</code>.</p>
<p>Here is the core AST extraction pipeline in <code>__tests__/ci-action-pinning.test.ts</code>:</p>

<pre><code class="language-ts">const SHA_PIN_PATTERN = /^[\w\-./]+@[a-f0-9]{40}$/i;
const GITHUB_OWNED_ACTION_PATTERN = /^(actions|github)\//;
const IMAGE_DIGEST_PATTERN = /^[\w.\-/]+:[\w.\-]+@sha256:[0-9a-f]{64}$/;

const parseYamlDocument = (content: string): yaml.Document.Parsed =&gt;
  yaml.parseDocument(content, {
    strict: true,
    uniqueKeys: true,
  });

const extractUsesReference = (
  node: unknown,
  location: string
): UsesReference | null =&gt; {
  if (!yaml.isScalar(node) || typeof node.value !== "string") {
    return null;
  }
  return {
    location,
    value: node.value.trim(),
    comment: node.comment ?? null,
  };
};</code></pre>

<p>The second argument to <code>map.get(key, true)</code> and <code>doc.getIn(["runs", "steps"], true)</code> is the small detail that makes this work. Passing <code>keepScalar = true</code> returns the underlying <code>Scalar</code> AST node instead of unwrapping it into a plain JavaScript string, so <code>node.comment</code> stays attached. From there, three short helpers walk every legal <code>uses:</code> location in both workflows and composite actions:</p>

<pre><code class="language-ts">const collectStepsUses = (
  stepsNode: unknown,
  prefix: string,
  refs: UsesReference[]
): void =&gt; {
  if (!yaml.isSeq(stepsNode)) return;
  stepsNode.items.forEach((stepNode, index) =&gt; {
    if (!yaml.isMap(stepNode)) return;
    const stepNameNode = stepNode.get("name", true);
    const stepLabel =
      yaml.isScalar(stepNameNode) &amp;&amp; typeof stepNameNode.value === "string"
        ? stepNameNode.value
        : \`step[\${index}]\`;
    const ref = extractUsesReference(
      stepNode.get("uses", true),
      \`\${prefix} -&gt; \${stepLabel}\`
    );
    if (ref) refs.push(ref);
  });
};

const collectWorkflowUses = (doc: yaml.Document.Parsed): UsesReference[] =&gt; {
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
      \`job:\${jobId}\`
    );
    if (jobUses) refs.push(jobUses);

    collectStepsUses(jobNode.get("steps", true), \`job:\${jobId}\`, refs);
  }

  return refs;
};

const collectActionUses = (doc: yaml.Document.Parsed): UsesReference[] =&gt; {
  const refs: UsesReference[] = [];
  collectStepsUses(doc.getIn(["runs", "steps"], true), "runs", refs);
  return refs;
};</code></pre>

<p>Notice what this traversal gives you automatically. Unnamed <code>- uses:</code> steps receive deterministic labels like <code>job:build -&gt; step[0]</code> or <code>runs -&gt; step[0]</code> instead of disappearing. Job-level reusable workflows are collected alongside step-level actions under <code>job:&lt;id&gt;</code>. Local actions and local reusable workflows starting with <code>./</code> are skipped explicitly inside <code>findUnpinnedUses</code> and <code>findDisallowedUses</code> rather than by accident.</p>
<p>Inline comment validation becomes equally direct. <code>findUnpinnedUses</code> checks that every non-local reference matches <code>SHA_PIN_PATTERN</code> and that any trailing comment on the scalar is a single non-whitespace token (such as <code>v6.0.2</code>), rejecting multi-word comments like <code># two words</code> that break automated tooling conventions:</p>

<pre><code class="language-ts">const findUnpinnedUses = (refs: UsesReference[]): string[] =&gt; {
  const unpinned: string[] = [];
  for (const ref of refs) {
    if (ref.value.startsWith("./")) continue;
    const trimmedComment = ref.comment?.trim();
    const hasValidComment =
      trimmedComment === undefined || /^\S+$/.test(trimmedComment);
    if (!SHA_PIN_PATTERN.test(ref.value) || !hasValidComment) {
      unpinned.push(
        ref.comment !== null
          ? \`\${ref.location}: \${ref.value} #\${ref.comment}\`
          : \`\${ref.location}: \${ref.value}\`
      );
    }
  }
  return unpinned;
};</code></pre>

<p>For container and service images, comments are not part of the policy, so <code>doc.toJS()</code> is the right abstraction. Converting the strictly parsed document to a typed <code>WorkflowDocument</code> strips quotes and YAML comments cleanly before <code>extractImageFromConfig</code> and <code>collectWorkflowImages</code> inspect both string shorthand and object <code>{ image }</code> forms:</p>

<pre><code class="language-ts">const extractImageFromConfig = (
  config: string | ContainerConfig | undefined
): string | null =&gt; {
  if (typeof config === "string") return config.trim();
  if (config &amp;&amp; typeof config.image === "string") return config.image.trim();
  return null;
};

const collectWorkflowImages = (doc: WorkflowDocument): string[] =&gt; {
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

const findUnpinnedImages = (images: string[]): string[] =&gt;
  images.filter((image) =&gt; !IMAGE_DIGEST_PATTERN.test(image));</code></pre>

<p>The same parsed document also backs the rest of <code>__tests__/ci-action-pinning.test.ts</code>: verifying <code>persist-credentials: false</code> on every <code>actions/checkout</code> step, verifying <code>cache-dependency-path: package-lock.json</code> on every npm <code>actions/setup-node</code> step, and scanning every <code>step.run</code> string for untrusted <code>\${{ }}</code> expressions outside the small static allowlist (<code>matrix.shard</code> and <code>needs.&lt;job&gt;.result</code>), matching GitHub's Secure use rule on intermediate <code>env:</code> variables.</p>

<h2>Extracting run scripts and tokenizing POSIX shell command positions</h2>
<p>YAML AST parsing solves the outer document boundary, yet a GitHub Actions <code>run:</code> scalar is still an opaque shell script string. In <code>__tests__/ci-toolchain-pinning.test.ts</code>, we enforce two toolchain invariants across all 16 workflows and both composite actions:</p>
<ul>
  <li>No workflow or composite action may invoke a project-local devDependency binary bare (<code>tsc</code>, <code>eslint</code>, <code>vitest</code>, <code>prisma</code>, <code>next</code>, <code>playwright</code>, <code>depcruise</code>, <code>markdownlint</code>, <code>tsx</code>, <code>typedoc</code>, <code>prettier</code>, <code>stryker</code>, <code>husky</code>, <code>lint-staged</code>, or <code>concurrently</code>). Unlike <code>npm run</code>, a GitHub Actions <code>run:</code> step does not put <code>node_modules/.bin</code> on <code>PATH</code>, so a bare <code>tsc</code> resolves to whatever global compiler the hosted runner image happens to ship. That bug already bit us once when CI failed typechecking on a <code>lib.dom</code> delta absent from our pinned TypeScript version.</li>
  <li>Every <code>npx</code> invocation must pass <code>--no-install</code> as its first argument so CI never fetches an unpinned package from the npm registry at runtime.</li>
</ul>
<p>The first step is pulling every <code>run:</code> string out of both workflow jobs and composite actions using the same strict YAML parser:</p>

<pre><code class="language-ts">const extractRunScriptsFromYaml = (content: string): string[] =&gt; {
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
};</code></pre>

<p>Once you have the exact shell text from YAML (with block-scalar chomping, indentation stripping, and unnamed <code>- run:</code> steps already resolved by the YAML parser), you need to find every command in command position without bringing in a native bash parser binary. <code>extractShellCommands</code> in <code>__tests__/ci-toolchain-pinning.test.ts</code> solves this in about 230 lines of dependency-free TypeScript by scanning character by character and tracking POSIX shell quoting and statement boundaries.</p>
<p>When a command boundary arrives (newline, <code>&amp;&amp;</code>, <code>||</code>, <code>;</code>, <code>|</code>, <code>&amp;</code>, <code>(</code>, or <code>)</code>), <code>flushCommand</code> trims leading shell prefix keywords and inline environment assignments before recording the command token array:</p>

<pre><code class="language-ts">const ENV_ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*=/;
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

const flushCommand = () =&gt; {
  flushToken();
  if (currentTokens.length === 0) return;

  let start = 0;
  while (start &lt; currentTokens.length) {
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

  if (start &lt; currentTokens.length) {
    commands.push(currentTokens.slice(start));
  }
  currentTokens = [];
};</code></pre>

<p>Four details separate a toy tokenizer from one that holds up on real GitHub Actions scripts:</p>
<ul>
  <li>Quoting and escapes: single quotes disable all expansion until the next <code>'</code>, double quotes preserve whitespace inside a single token while still recognizing backslash escapes, line continuations, and command substitutions, and unquoted <code>#</code> starts a comment only when <code>!hasToken</code> (at a token boundary, not inside a flag or URL fragment).</li>
  <li>Arithmetic expansion versus command substitution: both inside double quotes and outside quotes, the scanner checks for <code>$((</code> before <code>$(</code>. Arithmetic expressions like <code>next="0.$((minor + 1)).0"</code> are consumed verbatim up to <code>))</code>, while <code>$(...)</code> calls <code>findClosingCommandSub</code> (which tracks nested parentheses and inner quotes) and recurses into <code>extractShellCommands(nested)</code> so <code>VERSION=$(prettier --version)</code> and <code>OUT="$(npx tsx scripts/b.ts)"</code> surface their inner commands.</li>
  <li>Heredoc body skipping: when the scanner sees <code>&lt;&lt;</code> (and not a here-string <code>&lt;&lt;&lt;</code>), it parses the optional tab-stripping <code>-</code> flag and unquoted delimiter (<code>EOF</code>, <code>'EOF'</code>, or <code>"EOF"</code>) and queues it in <code>pendingHeredocs</code>. At the next newline, after flushing the command line itself, it consumes every subsequent line until the matching delimiter appears. Prose inside a <code>cat &lt;&lt;EOF</code> block never triggers a false positive, even if it contains semicolons or tool names like <code>prettier</code> or <code>npx tsx</code>.</li>
  <li>File descriptor redirections: <code>&gt;&amp;</code> is consumed as a token separator rather than a background <code>&amp;</code> command boundary, so idioms like <code>2&gt;&amp;1</code> do not split a single command into two fragments.</li>
</ul>
<p>With command extraction cleanly separated from policy rules, the two checkers at the bottom of the helper block stay five lines each:</p>

<pre><code class="language-ts">const findBareProjectBinaryCommands = (
  script: string,
  binaries: readonly string[]
): string[] =&gt; {
  const binarySet = new Set(binaries);
  const offenders: string[] = [];
  for (const tokens of extractShellCommands(script)) {
    if (binarySet.has(tokens[0])) {
      offenders.push(tokens.join(" "));
    }
  }
  return offenders;
};

const findUnpinnedNpxCommands = (script: string): string[] =&gt; {
  const offenders: string[] = [];
  for (const tokens of extractShellCommands(script)) {
    if (tokens[0] === "npx" &amp;&amp; tokens[1] !== "--no-install") {
      offenders.push(tokens.join(" "));
    }
  }
  return offenders;
};</code></pre>

<p>That separation matters when a new rule arrives. Checking for unpinned <code>pip install</code> flags or banned global CLIs requires another six-line predicate over <code>extractShellCommands(script)</code> instead of inventing a new multi-line regex.</p>

<h2>Proving your parser with synthetic negative and false-positive tests</h2>
<p>Testing a workflow parser only against the live <code>.github/workflows/</code> directory has a subtle flaw: when all live workflows are clean, a broken parser that returns an empty array passes every single assertion. Commit <code>49e494e2</code> paired both parser refactors with dedicated synthetic regression blocks that feed deliberately broken and deliberately tricky YAML directly into the helpers.</p>
<p>In <code>__tests__/ci-action-pinning.test.ts</code> (lines 833 to 919), the <code>YAML AST Pinning Helper Regression Checks</code> block verifies unnamed <code>- uses:</code> steps in both workflows and composite actions, job-level reusable workflows (exempting <code>./</code> while catching unpinned tags, non-GitHub owners, and multi-word inline comments), and quoted, trailing-comment, and shorthand container or service images:</p>

<pre><code class="language-ts">it("catches job-level unpinned or non-GitHub uses: while exempting local reusable workflows", () =&gt; {
  const workflowDoc = parseYamlDocument(\`
jobs:
  local-reuse:
    uses: ./.github/workflows/synthetic-probes.yml
  external-unpinned:
    uses: actions/reusable-workflow/.github/workflows/ci.yml@v1
  external-third-party:
    uses: third-party/reusable/.github/workflows/ci.yml@\${validSha} # v1.0.0
  external-bad-comment:
    uses: actions/reusable/.github/workflows/ci.yml@\${validSha} # two words
\`);
  const refs = collectWorkflowUses(workflowDoc);
  expect(findUnpinnedUses(refs)).toEqual([
    "job:external-unpinned: actions/reusable-workflow/.github/workflows/ci.yml@v1",
    \`job:external-bad-comment: actions/reusable/.github/workflows/ci.yml@\${validSha} # two words\`,
  ]);
  expect(findDisallowedUses(refs)).toEqual([
    \`job:external-third-party: third-party/reusable/.github/workflows/ci.yml@\${validSha}\`,
  ]);
});

it("catches quoted, trailing-comment, and shorthand container/service images without sha256 digests", () =&gt; {
  const workflow = parseYamlDocument(\`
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
    container: "mcr.microsoft.com/playwright:v1.65.1-noble@sha256:\${validDigest}" # pinned
    services:
      postgres:
        image: mirror.gcr.io/library/postgres:17@sha256:\${validDigest} # pinned
\`).toJS() as WorkflowDocument;

  const images = collectWorkflowImages(workflow);
  expect(images).toHaveLength(5);
  expect(findUnpinnedImages(images)).toEqual([
    "postgres:17",
    "postgres:17",
    "node:22-alpine",
  ]);
});</code></pre>

<p>In <code>__tests__/ci-toolchain-pinning.test.ts</code> (lines 447 to 532), the <code>YAML run extraction and shell command-position scanner</code> block tests both sides of the contract: every bypass construct must be caught, and every benign shell construct must produce zero offenders:</p>

<pre><code class="language-ts">it("catches bare project binaries in unnamed - run: steps, env-prefixed commands, chained statements, and command substitutions", () =&gt; {
  const syntheticWorkflow = \`
jobs:
  check:
    steps:
      - run: prettier --check .
      - run: |
          CI=true stryker run
          echo "starting" &amp;&amp; husky
          false || lint-staged
          echo ok; concurrently "npm:a" "npm:b"
          cat list.txt | eslint --stdin
          if [ -f package.json ]; then tsc --noEmit; fi
          for f in a b; do vitest run "$f"; done
          VERSION=$(prettier --version)
          echo "$(tsx scripts/check.ts)"
\`;
  const offenders = extractRunScriptsFromYaml(syntheticWorkflow).flatMap(
    (script) =&gt; findBareProjectBinaryCommands(script, projectBinaries)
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

it("ignores shell comments, quoted string arguments, variable assignments, and heredocs", () =&gt; {
  const safeWorkflow = \`
jobs:
  safe:
    steps:
      - run: |
          # tsc --noEmit &amp;&amp; npx tsx scripts/commented.ts
          echo "npx tsx scripts/study-data-core.ts record"
          echo 'prettier --check . &amp;&amp; stryker run'
          next="1.2.3"
          if [ "$major" -eq 0 ]; then next="0.$((minor + 1)).0"; fi
          body=$(cat &lt;&lt;EOF
          The next weekly run; prettier and npx tsx in prose.
          EOF
          )
          npm run lint &amp;&amp; npx --no-install prettier --check .
\`;
  const scripts = extractRunScriptsFromYaml(safeWorkflow);
  expect(
    scripts.flatMap((s) =&gt; findBareProjectBinaryCommands(s, projectBinaries))
  ).toEqual([]);
  expect(scripts.flatMap((s) =&gt; findUnpinnedNpxCommands(s))).toEqual([]);
});</code></pre>

<p>If you adopt this pattern in your own repository, write those synthetic fixtures before touching the live workflow assertions. Every time someone discovers a new shell idiom (such as a subshell inside a pipeline or a tab-indented <code>&lt;&lt;-EOF</code> heredoc), add one line to the synthetic fixture first so the scanner stays honest across future refactors.</p>

<h2>AST parsing versus indentation-based job slicing: honest trade-offs</h2>
<p>Not every CI contract suite in this repository moved to <code>yaml.parseDocument</code> in PR #4449. <code>__tests__/ci-execution-policy.test.ts</code> still uses an indentation-based helper, <code>parseWorkflowJobs</code> (lines 39 to 90), which finds the top-level <code>jobs:</code> line, slices up to the next top-level key, splits job blocks on two-space-indented headers matching <code>/^ {2}[a-zA-Z0-9_-]+:\s*(?:#.*)?$/</code>, and extracts fields like <code>timeout-minutes</code>, <code>runs-on</code>, and <code>needs</code> from four-space-indented lines. In commit <code>49e494e2</code>, the only edit to <code>__tests__/ci-execution-policy.test.ts</code> was a one-line fix at line 1104 so workflow discovery checks both <code>.yml</code> and <code>.yaml</code> files instead of silently ignoring <code>.yaml</code> workflows.</p>
<p>That split is intentional rather than unfinished boilerplate. Both approaches carry real engineering trade-offs:</p>

<table>
  <thead>
    <tr>
      <th>Dimension</th>
      <th>Strict YAML AST + shell scanner (<code>ci-action-pinning</code>, <code>ci-toolchain-pinning</code>)</th>
      <th>Indentation-based job slicing (<code>ci-execution-policy</code>)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Dependency boundary</td>
      <td>Uses direct devDependency <code>yaml</code> 2.9.1 with TypeScript types and strict YAML 1.2 Document API.</td>
      <td>Zero parser dependency (originally written when only transitive <code>js-yaml</code> existed for ESLint overrides).</td>
    </tr>
    <tr>
      <td>Security bypass resistance</td>
      <td>High: catches unnamed steps, job-level <code>uses:</code>, quoted or shorthand images, duplicate keys, env-prefixed and chained shell commands, and nested <code>$(...)</code>.</td>
      <td>Formatting-coupled: assumes 2-space job headers, 4-space fields, and exact indentation for <code>permissions:</code> and step separators.</td>
    </tr>
    <tr>
      <td>Maintenance cost</td>
      <td>Higher upfront code (~230 lines for shell tokenization plus synthetic test fixtures), low ongoing churn when workflow formatting changes.</td>
      <td>Small helper (~40 lines for <code>parseWorkflowJobs</code>), brittle whenever Prettier or a contributor reformats a YAML list or moves a key.</td>
    </tr>
    <tr>
      <td>Best fit and migration priority</td>
      <td>Priority 1 for supply-chain and security boundaries where a formatting variation is an actual bypass (action SHAs, container digests, shell command execution, expression injection).</td>
      <td>Acceptable temporarily for internal execution-graph invariants on one well-formatted <code>ci.yml</code> (runner tier, shard counts, <code>merge-gate</code> verdict wiring), then migrate incrementally once <code>yaml</code> is already in <code>devDependencies</code>.</td>
    </tr>
  </tbody>
</table>

<p>There is one caveat to keep in mind with our custom shell scanner as well. <code>extractShellCommands</code> handles POSIX quoting, comments, pipes, logical chains, subshells, compound keywords, environment prefixes, arithmetic expansions, heredocs, and recursive <code>$(...)</code> substitutions, which covers the shell subset that appears in real GitHub Actions workflows. It intentionally does not implement legacy backtick command substitution or full bash parameter-expansion grammar. That boundary is deliberate: keeping the scanner pure TypeScript keeps CI contract tests running in milliseconds under Vitest without installing a native parser binary, while <code>actionlint</code> and <code>shellcheck</code> run alongside it as separate static analyzers on every workflow edit.</p>

<h2>Practical migration order for your own CI test suite</h2>
<p>If your repository already has regex-based workflow tests and coding agents or engineers edit <code>.github/workflows/</code> regularly, you do not need a big-bang rewrite to close the highest-risk gaps:</p>
<ol>
  <li>Audit file discovery first. Make sure every workflow test scans both <code>.yml</code> and <code>.yaml</code> files under <code>.github/workflows/</code> and discovers composite actions under <code>.github/actions/*/action.{yml,yaml}</code>.</li>
  <li>Migrate security-critical pinning suites to <code>yaml.parseDocument(content, { strict: true, uniqueKeys: true })</code>. Use <code>keepScalar = true</code> wherever inline comments are part of the policy, and <code>doc.toJS()</code> everywhere else.</li>
  <li>Replace line-based <code>run:</code> regexes with YAML <code>run</code> extraction plus a command-position scanner that respects quotes, comments, heredocs, and nested <code>$(...)</code> substitutions.</li>
  <li>Pair every parser helper with synthetic negative tests (unnamed steps, job-level <code>uses:</code>, shorthand images, chained commands) and synthetic false-positive tests (comments, quoted strings, arithmetic expansions, heredoc prose).</li>
  <li>Leave low-risk formatting checks on simpler helpers until they actually cause churn, or share one small YAML loader across suites once <code>yaml</code> is already a direct devDependency.</li>
</ol>
<p>Workflow contract tests only protect your pipeline when they fail on the same syntax GitHub Actions actually executes. Parsing YAML as a strict document AST and scanning shell scripts by command position turns fragile text assertions into real syntactic contracts that stay fast, offline, and hard to bypass accidentally.</p>
`,
};
