import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-92",
  slug: "isolating-github-actions-bot-pr-jobs-and-step-scoped-secrets",
  title:
    "Isolating GitHub Actions bot-PR jobs and scoping database secrets to exact steps",
  dek: "How I split read-only Node workspace setup from write-privileged GitHub App PR creation across two scheduled workflows, scoped Neon database URLs to the exact steps that query Postgres, and locked both boundaries down with Vitest YAML contract tests.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, github-actions, ci-cd, least-privilege, secrets-management, vitest, supply-chain-security, owasp, slsa",
  published: true,
  reading_time_minutes: 19,
  hero_image_url: null,
  created_at: new Date("2026-12-26T00:15:00.000Z"),
  updated_at: new Date("2026-12-26T00:15:00.000Z"),
  body: `
<p>Scheduled maintenance workflows are quiet places for over-privileged credentials to accumulate. You start with one workflow that checks an upstream registry or queries a database, installs npm packages to run a TypeScript script, and then opens a pull request when a tracked JSON file changes. Putting all of those steps inside one runner feels convenient on day one. Months later, that single execution environment holds repository write grants, a GitHub App private key, and a full <code>npm ci</code> dependency tree in the same process space.</p>
<p>I already covered several adjacent CI controls in earlier posts on this site, including SHA-pinned actions in <a href="/blog/supply-chain-ci-for-coding-agents">Supply-chain CI controls for coding agents</a>, runner quotas in <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">Bounding GitHub Actions runner budgets for coding agents</a>, polyglot caching in <a href="/blog/polyglot-ci-hash-pinned-python-caches-and-release-train-hardening">Polyglot CI, hash-pinned Python caches, and release-train hardening</a>, and YAML AST expression parsing in <a href="/blog/yaml-ast-and-shell-tokenization-in-ci-contract-tests">YAML AST and shell tokenization in CI contract tests</a>. Those controls tighten what enters the runner and how shell inputs are parsed, yet they leave one structural gap open: what happens inside the runner if a third-party package, lifecycle script, or helper step executes alongside write tokens or database connection strings?</p>
<p>Commit <code>5216908bb</code> (PR #4512, merged December 22, 2026) closed that gap on <code>deruiter.dev</code> across six files: four workflows (<code>.github/workflows/standards-watch.yml</code>, <code>.github/workflows/cdisc-library-sync.yml</code>, <code>.github/workflows/dsql-load.yml</code>, and <code>.github/workflows/neon-backup.yml</code>) and two Vitest policy test suites (<code>__tests__/ci-action-pinning.test.ts</code> and <code>__tests__/neon-backup-workflow.test.ts</code>). This post walks through the threat model, the two-job split for automated bot pull requests, step-only secret scoping for database workflows, the automated YAML contract tests that keep maintainers and coding agents from regressing either boundary, and the operational trade-offs that come with the extra isolation.</p>

<h2>1. Threat model and primary-source grounding</h2>
<p>Before touching any YAML, I wanted the boundary rules grounded in primary security guidance rather than ad-hoc intuition. Four external references converge on the same two principles: keep default tokens read-only and isolate untrusted compute from privileged credentials.</p>
<p>First, the <a href="https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information">GitHub Docs Secure use reference</a> advises setting default <code>GITHUB_TOKEN</code> permissions to read access for repository contents and elevating write permissions only on individual jobs that require them, while passing secrets only to the exact commands that need them. Once a secret sits in workflow-level or job-level <code>env:</code>, every subsequent step in that runner inherits it in its environment, including package installers, cache restore helpers, and artifact upload actions that have no business seeing a database password or signing key.</p>
<p>Second, the <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md#token-permissions">OpenSSF Scorecard Token-Permissions check</a> classifies overly broad workflow tokens as High risk because a compromised build step can push malicious code additions or open privileged pull requests. Scorecard awards full credit when top-level workflow permissions stay read-only (or empty) and required write grants live strictly on the specific job that performs the write.</p>
<p>Third, the OWASP Top 10 CI/CD Security Risks catalog splits this blast radius into two explicit failure classes: <a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-02-Inadequate-Identity-And-Access-Management">CICD-SEC-02 (Inadequate Identity and Access Management)</a> covers over-privileged tokens and identities attached to build runners, while <a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-06-Insufficient-Credential-Hygiene">CICD-SEC-06 (Insufficient Credential Hygiene)</a> covers exposing secrets more broadly than the exact pipeline step that consumes them. Both risks show up whenever a workflow installs dependencies and opens pull requests inside the same job, or binds a database connection string at the job root.</p>
<p>Fourth, the <a href="https://slsa.dev/spec/v1.0/requirements#isolation-strength">SLSA v1.0 Isolation strength requirements</a> state that build steps should run in isolated environments that prevent them from accessing privileged platform credentials or signing secrets. Even in a small personal repository, splitting Node workspace setup from GitHub App token minting applies that same isolation pattern with standard GitHub Actions primitives.</p>
<p>Putting those four references together gave me two concrete invariants for all 16 workflows under <code>.github/workflows/</code>:</p>
<ul>
  <li>No job that runs <code>./.github/actions/setup-node-workspace</code> may hold <code>contents: write</code>, <code>pull-requests: write</code>, or access to <code>BOT_PR_APP_PRIVATE_KEY</code>.</li>
  <li>No workflow may bind <code>secrets.*</code> expressions inside workflow-level <code>env:</code> or job-level <code>env:</code>. Every secret binding must sit on the exact step that consumes it.</li>
</ul>

<h2>2. Two-job split: read-only compute and write-privileged bot-PR creation</h2>
<p>Two workflows in this repository refresh tracked clinical-standards metadata and open automated pull requests when upstream values move: <code>.github/workflows/standards-watch.yml</code> (scheduled weekly on Mondays at 07:41 UTC and manually dispatchable) and <code>.github/workflows/cdisc-library-sync.yml</code> (manual <code>workflow_dispatch</code> only). Both rely on <code>./.github/actions/setup-node-workspace</code>, a local composite action that configures Node, restores cached <code>node_modules</code> or falls back to <code>npm ci</code>, regenerates open-source notice files, runs <code>prisma generate</code>, and builds the design theme.</p>
<p>Running <code>setup-node-workspace</code> executes hundreds of third-party npm packages and repository scripts. Before commit <code>5216908bb</code>, the same job that ran <code>setup-node-workspace</code> also held <code>contents: write</code>, <code>pull-requests: write</code>, <code>issues: write</code>, and <code>secrets.BOT_PR_APP_PRIVATE_KEY</code> so it could call <code>scripts/open-bot-pr.sh</code> at the end. Any compromise during package restore, Prisma generation, or TypeScript execution would have had immediate access to a write-privileged GitHub App key.</p>
<p>Commit <code>5216908bb</code> split both workflows into two separate jobs with a narrow artifact handoff between them:</p>

<table>
  <thead>
    <tr>
      <th>Workflow</th>
      <th>Read-only compute job</th>
      <th>Write-privileged PR job</th>
      <th>Artifact handoff</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>.github/workflows/standards-watch.yml</code></td>
      <td><code>watch</code> (lines 34 to 94): <code>contents: read</code>, runs <code>setup-node-workspace</code> and <code>scripts/standards-watch.ts</code></td>
      <td><code>watch-pr</code> (lines 96 to 152): <code>contents/pull-requests/issues: write</code>, mints App token, runs <code>scripts/open-bot-pr.sh</code></td>
      <td><code>standards-watch-output</code> (<code>standards-latest.json</code> and <code>standards-watch.md</code>, 1-day retention)</td>
    </tr>
    <tr>
      <td><code>.github/workflows/cdisc-library-sync.yml</code></td>
      <td><code>sync</code> (lines 29 to 73): <code>contents: read</code>, runs <code>setup-node-workspace</code> and step-scoped <code>CDISC_LIBRARY_API_KEY</code></td>
      <td><code>sync-pr</code> (lines 75 to 130): <code>contents/pull-requests/issues: write</code>, mints App token, runs <code>scripts/open-bot-pr.sh</code></td>
      <td><code>cdisc-library-sync-output</code> (<code>adam-library-metadata.json</code> and <code>sync.txt</code>, 1-day retention)</td>
    </tr>
  </tbody>
</table>

<h3>Walking through standards-watch.yml</h3>
<p>At the top of <code>.github/workflows/standards-watch.yml</code> (lines 30 to 31), workflow-level permissions are pinned to <code>contents: read</code>. The upstream <code>watch</code> job (lines 34 to 94) declares the same <code>contents: read</code> scope, checks out <code>main</code> with <code>persist-credentials: false</code>, runs <code>./.github/actions/setup-node-workspace</code> (line 52), and executes <code>scripts/standards-watch.ts refresh</code> with <code>continue-on-error: true</code> (lines 54 to 59). That <code>continue-on-error</code> detail matters operationally: if one upstream registry times out while three others returned valid updates, the script still writes the partial update to <code>lib/clinical-standards/standards-latest.json</code> and <code>$RUNNER_TEMP/standards-watch.md</code>, stages both files, uploads the 1-day artifact, and only then exits non-zero in <code>Fail When a Source Could Not Be Read</code> (lines 90 to 94).</p>

<pre><code class="language-yaml"># .github/workflows/standards-watch.yml (lines 68-138, abbreviated)
      - name: Stage Standards Watch Artifact
        id: stage-artifact
        if: "!cancelled()"
        run: |
          if [ -f "$RUNNER_TEMP/standards-watch.md" ] &amp;&amp; [ -f "lib/clinical-standards/standards-latest.json" ]; then
            mkdir -p "$RUNNER_TEMP/standards-watch-artifact"
            cp lib/clinical-standards/standards-latest.json "$RUNNER_TEMP/standards-watch-artifact/standards-latest.json"
            cp "$RUNNER_TEMP/standards-watch.md" "$RUNNER_TEMP/standards-watch-artifact/standards-watch.md"
            echo "ready=true" &gt;&gt; "$GITHUB_OUTPUT"
          else
            echo "ready=false" &gt;&gt; "$GITHUB_OUTPUT"
          fi

      - name: Upload Standards Watch Artifact
        if: "!cancelled() &amp;&amp; steps.stage-artifact.outputs.ready == 'true'"
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: standards-watch-output
          path: \${{ runner.temp }}/standards-watch-artifact/
          if-no-files-found: error
          retention-days: 1

  watch-pr:
    name: Open Standards Watch Pull Request
    needs: watch
    if: "!cancelled() &amp;&amp; github.ref == 'refs/heads/main' &amp;&amp; (needs.watch.result == 'success' || needs.watch.result == 'failure')"
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
      pull-requests: write
      issues: write

    steps:
      - name: Checkout Code
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: main
          persist-credentials: false

      - name: Download Standards Watch Artifact
        id: download
        continue-on-error: true
        uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: standards-watch-output
          path: \${{ runner.temp }}/standards-watch-artifact

      - name: Fail If Expected Artifact Is Missing
        if: needs.watch.result == 'success' &amp;&amp; steps.download.outcome != 'success'
        run: |
          echo "::error::Expected standards-watch-output artifact was not downloaded."
          exit 1

      - name: Mint GitHub App Token
        id: app-token
        if: steps.download.outcome == 'success' &amp;&amp; vars.BOT_PR_APP_CLIENT_ID != ''
        uses: actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0
        with:
          client-id: \${{ vars.BOT_PR_APP_CLIENT_ID }}
          private-key: \${{ secrets.BOT_PR_APP_PRIVATE_KEY }}
          permission-contents: write
          permission-pull-requests: write
          permission-issues: write</code></pre>

<p>Notice what <code>watch-pr</code> does not do. It never invokes <code>setup-node-workspace</code>, never runs <code>npm ci</code>, and never executes any project TypeScript code. It checks out <code>main</code> with <code>persist-credentials: false</code>, downloads the two staged files via <code>actions/download-artifact</code>, fails explicitly if <code>watch</code> succeeded yet the expected artifact went missing (lines 122 to 126), mints a short-lived GitHub App installation token scoped strictly to <code>contents</code>, <code>pull-requests</code>, and <code>issues</code> write (no <code>actions</code> permission), copies the JSON file into <code>lib/clinical-standards/standards-latest.json</code>, and hands off to <code>scripts/open-bot-pr.sh</code>.</p>
<p>In forks where <code>vars.BOT_PR_APP_CLIENT_ID</code> is unset, <code>Mint GitHub App Token</code> skips cleanly and the final step falls back to <code>github.token</code> via <code>GH_TOKEN: \${{ steps.app-token.outputs.token || github.token }}</code> (line 142). Using a GitHub App token on the main repository is still essential because pull requests created with the default <code>GITHUB_TOKEN</code> do not trigger native <code>pull_request</code> workflows for <code>ci.yml</code> and <code>study-data-core.yml</code>, whereas a short-lived App installation token starts those required checks automatically.</p>

<h3>Mirroring the split in cdisc-library-sync.yml with step-scoped API keys</h3>
<p><code>.github/workflows/cdisc-library-sync.yml</code> follows the exact same <code>sync</code> (lines 29 to 73) and <code>sync-pr</code> (lines 75 to 130) split, with one extra credential boundary inside <code>sync</code>. Reading ADaMIG and ADaM OCCDS variable metadata from the CDISC Library API requires <code>CDISC_LIBRARY_API_KEY</code>. Rather than declaring that key at the job root where <code>actions/checkout</code>, <code>setup-node-workspace</code>, and <code>actions/upload-artifact</code> could read it, the workflow binds <code>CDISC_LIBRARY_API_KEY</code> strictly on the single step <code>Read ADaM Metadata From the CDISC Library</code> (lines 49 to 57), with <code>shell: bash</code> so <code>pipefail</code> catches a failed sync behind <code>tee</code>.</p>
<p>Because <code>cdisc-library-sync.yml</code> runs only on <code>workflow_dispatch</code> and guards both jobs with <code>if: github.ref == 'refs/heads/main'</code>, pull-request code never reaches <code>CDISC_LIBRARY_API_KEY</code>, and <code>sync</code> never sees <code>BOT_PR_APP_PRIVATE_KEY</code> or write grants. Once <code>sync</code> uploads <code>cdisc-library-sync-output</code> with <code>retention-days: 1</code> (lines 67 to 73), <code>sync-pr</code> downloads <code>adam-library-metadata.json</code> and <code>sync.txt</code> and delegates git operations to <code>scripts/open-bot-pr.sh</code>.</p>

<h3>Deterministic branch naming, superseding PR cleanup, and issue fallback</h3>
<p>Keeping the write job small works because all git and GitHub CLI logic lives in one auditable 84-line shell script, <code>scripts/open-bot-pr.sh</code> (lines 1 to 84). Instead of inventing timestamps or random suffixes for bot branches, the script hashes the regenerated file contents and guards against duplicate work:</p>

<pre><code class="language-bash"># scripts/open-bot-pr.sh (lines 35-83, abbreviated)
if [ -z "$(git status --porcelain -- "$@")" ]; then
  echo "Nothing has changed."
  exit 0
fi

hash="$(cat "$@" | sha256sum | cut -c1-10)"
branch="$prefix$hash"
if git ls-remote --exit-code --heads origin "$branch" &gt;/dev/null; then
  echo "$branch already records this change."
  exit 0
fi

# Commit and push as github-actions[bot], then close older PRs on the same prefix
while IFS= read -r old; do
  [ -n "$old" ] || continue
  gh pr close "$old" --delete-branch \\
    --comment "Superseded by $branch."
done &lt; &lt;(
  gh pr list --state open --json number,headRefName |
    jq -r --arg prefix "$prefix" '.[] | select(.headRefName | startswith($prefix)) | .number'
)

if ! gh pr create --base main --head "$branch" --title "$title" --body-file "$body"; then
  echo "::warning::Could not open a pull request; recording the change on an issue instead."
  echo &gt;&gt; "$body"
  echo "The change is committed on branch \\\`$branch\\\`; open a pull request from it to record it." &gt;&gt; "$body"
  issue=$(gh issue list --state open --search "in:title \\"$issue_title\\"" \\
    --json number --jq '.[0].number // empty')
  if [ -n "$issue" ]; then
    gh issue comment "$issue" --body-file "$body"
  else
    gh issue create --title "$issue_title" --body-file "$body"
  fi
fi</code></pre>

<p>Four details in <code>scripts/open-bot-pr.sh</code> make repeated scheduled runs predictable. First, if the downloaded artifact matches what is already committed on <code>main</code>, <code>git status --porcelain</code> exits zero immediately without pushing a branch. Second, computing the first 10 hex digits of <code>sha256sum</code> over the target files means two runs that observe the same upstream update converge on the exact same branch name (such as <code>chore/standards-watch-&lt;hash&gt;</code>), and <code>git ls-remote</code> skips duplicate pushes. Third, when a newer upstream release supersedes an older unmerged bot PR with the same prefix, the script closes the old PR and deletes its stale branch automatically. Fourth, if repository settings prevent Actions from opening pull requests (for example on a fork falling back to <code>github.token</code>), <code>gh pr create</code> falls back to commenting on or creating a single open issue instead of silently dropping the update.</p>

<h2>3. Step-scoped database secrets in warehouse load and Neon backup</h2>
<p>The second half of commit <code>5216908bb</code> addressed OWASP <code>CICD-SEC-06</code> in our two database workflows: <code>.github/workflows/dsql-load.yml</code> and <code>.github/workflows/neon-backup.yml</code>. Neither workflow needs repository write permissions, and neither needs a database URL present during setup, package installation, or artifact upload.</p>

<h3>dsql-load.yml: keeping WAREHOUSE_DATABASE_URL off checkout and npm install</h3>
<p><code>.github/workflows/dsql-load.yml</code> (lines 23 to 59) loads the clinical platform gold layer into the dedicated warehouse Neon project (never the production site <code>DATABASE_URL</code>) and verifies table parity. Top-level permissions are pinned to <code>contents: read</code> (lines 23 to 24), and both workflow-level and job-level <code>env:</code> blocks are omitted entirely.</p>
<p>The <code>load</code> job contains four steps in strict order: <code>Check configuration</code> (lines 34 to 41), <code>Checkout Code</code> (lines 43 to 46), <code>Setup Node Workspace</code> (lines 48 to 49), and <code>Load, check parity and write the manifest</code> (lines 51 to 58). <code>WAREHOUSE_DATABASE_URL</code> is bound only on <code>Check configuration</code> (line 36, to fail fast if the secret is missing before spending runner time on checkout and Node setup) and on <code>Load, check parity and write the manifest</code> (line 53, where <code>scripts/dsql-load.ts</code> connects to Postgres).</p>

<pre><code class="language-yaml"># .github/workflows/dsql-load.yml (lines 23-58)
permissions:
  contents: read

jobs:
  load:
    name: Load gold layer into the warehouse
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    timeout-minutes: 20

    steps:
      - name: Check configuration
        env:
          WAREHOUSE_DATABASE_URL: \${{ secrets.WAREHOUSE_DATABASE_URL }}
        run: |
          if [ -z "$WAREHOUSE_DATABASE_URL" ]; then
            echo "::error::Set the repository secret WAREHOUSE_DATABASE_URL to the warehouse Neon project's connection string (not the site's DATABASE_URL)."
            exit 1
          fi

      - name: Checkout Code
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false

      - name: Setup Node Workspace
        uses: ./.github/actions/setup-node-workspace

      - name: Load, check parity and write the manifest
        env:
          WAREHOUSE_DATABASE_URL: \${{ secrets.WAREHOUSE_DATABASE_URL }}
        run: |
          npx --no-install tsx scripts/dsql-load.ts \\
            --target postgres \\
            --summary "$GITHUB_STEP_SUMMARY" \\
            --out "$RUNNER_TEMP/warehouse-load.json"</code></pre>

<p>That step scoping keeps the warehouse connection string completely absent from the environment during <code>actions/checkout</code> and <code>./.github/actions/setup-node-workspace</code>. Even if an install hook or cache step tried to inspect environment variables during <code>npm ci</code>, <code>WAREHOUSE_DATABASE_URL</code> is not there.</p>

<h3>neon-backup.yml: empty permissions and zero secrets during apt-get or upload</h3>
<p><code>.github/workflows/neon-backup.yml</code> (lines 32 to 125) runs every Sunday at 17:00 UTC, two hours before the weekly release train, to capture a logical <code>pg_dump</code> of production using the read-only <code>backup_reader</code> role and encrypt it with <code>age</code> before uploading the ciphertext artifact. Because this workflow never even checks out repository code, it sets top-level <code>permissions: {}</code> (line 32) and omits both workflow-level and job-level <code>env:</code>.</p>
<p>Inside the <code>backup</code> job, <code>NEON_BACKUP_DATABASE_URL</code> is bound strictly on two steps: <code>Check configuration</code> (line 44, verifying the secret and the <code>age1...</code> recipient prefix) and <code>Dump, verify and encrypt</code> (line 80, where a digest-pinned <code>postgres:17</code> container runs <code>pg_dump</code>, verifies table data with <code>pg_restore --list</code>, encrypts with <code>age</code>, and shreds the plaintext dump). Two surrounding steps have zero <code>env:</code> block at all: <code>Install age</code> (lines 56 to 76, which runs <code>sudo apt-get update</code> and <code>apt-get install</code> as root) and <code>Upload encrypted backup</code> (lines 118 to 124, which uploads only <code>backup/</code> for 90 days).</p>
<p>Keeping <code>NEON_BACKUP_DATABASE_URL</code> off <code>Install age</code> is particularly worthwhile. Package managers execute maintainer scripts with <code>sudo</code>, and there is zero reason for a root <code>apt-get</code> invocation to inherit a production database connection string in its environment.</p>

<h2>4. Automated YAML contract enforcement across all 16 workflows</h2>
<p>Hand-auditing YAML files during a single pull request does not hold up over six months of active development, especially when both maintainers and coding agents add new scheduled jobs or refactor existing workflows. The easiest way for a coding agent to "clean up" repeated <code>env:</code> blocks in a workflow is to hoist <code>WAREHOUSE_DATABASE_URL</code> or <code>NEON_BACKUP_DATABASE_URL</code> up to job-level <code>env:</code>, or to collapse a two-job bot-PR workflow back into one job to save a few lines of YAML.</p>
<p>To prevent those regressions from ever landing, commit <code>5216908bb</code> added two layers of automated Vitest policy tests that run on every PR.</p>

<h3>Repository-wide workflow invariants in __tests__/ci-action-pinning.test.ts</h3>
<p><code>__tests__/ci-action-pinning.test.ts</code> parses every file under <code>.github/workflows/</code> (all 16 workflows on <code>main</code>) using <code>yaml.parseDocument(content, { strict: true, uniqueKeys: true })</code> so duplicate keys or malformed YAML fail immediately. Lines 312 to 431 enforce four contracts:</p>

<pre><code class="language-ts">// __tests__/ci-action-pinning.test.ts (lines 312-367)
it.each(workflowFiles)(
  "%s never combines setup-node-workspace with repository write grants or BOT_PR_APP_PRIVATE_KEY in the same job",
  (file) =&gt; {
    const doc = parseWorkflow(file);
    const violations: string[] = [];

    for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
      const steps = job.steps ?? [];
      const usesSetupNodeWorkspace = steps.some(
        (step) =&gt; step.uses === "./.github/actions/setup-node-workspace"
      );
      if (!usesSetupNodeWorkspace) continue;

      const effectivePermissions = job.permissions ?? doc.permissions ?? {};
      if (effectivePermissions.contents === "write") {
        violations.push(\`\${jobId}: contents: write\`);
      }
      if (effectivePermissions["pull-requests"] === "write") {
        violations.push(\`\${jobId}: pull-requests: write\`);
      }
      const usesBotPrKey = steps.some((step) =&gt;
        JSON.stringify(step).includes("BOT_PR_APP_PRIVATE_KEY")
      );
      if (usesBotPrKey) {
        violations.push(\`\${jobId}: BOT_PR_APP_PRIVATE_KEY\`);
      }
    }

    expect(violations).toEqual([]);
  }
);

it.each(workflowFiles)(
  "%s never binds secrets.* expressions in workflow-level or job-level env:",
  (file) =&gt; {
    const doc = parseWorkflow(file);
    const secretEnvPattern = /\\$\\{\\{[\\s\\S]*\\bsecrets\\./;
    const violations: string[] = [];

    for (const [key, value] of Object.entries(doc.env ?? {})) {
      if (secretEnvPattern.test(String(value))) {
        violations.push(\`workflow.env.\${key}\`);
      }
    }

    for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
      for (const [key, value] of Object.entries(job.env ?? {})) {
        if (secretEnvPattern.test(String(value))) {
          violations.push(\`job:\${jobId}.env.\${key}\`);
        }
      }
    }

    expect(violations).toEqual([]);
  }
);</code></pre>

<p>Right below those two repository-wide guards, lines 369 to 431 pin the exact structure of the three workflows: <code>standards-watch.yml</code> must keep <code>watch</code> read-only with <code>setup-node-workspace</code> and <code>watch-pr</code> depending on <code>watch</code> without <code>setup-node-workspace</code>, <code>cdisc-library-sync.yml</code> must keep the identical <code>sync</code> and <code>sync-pr</code> split, and <code>dsql-load.yml</code> must keep <code>contents: read</code>, an undefined <code>load.env</code>, and <code>secrets.WAREHOUSE_DATABASE_URL</code> strictly on <code>["Check configuration", "Load, check parity and write the manifest"]</code>.</p>

<h3>Strict YAML AST assertions in __tests__/neon-backup-workflow.test.ts</h3>
<p><code>__tests__/neon-backup-workflow.test.ts</code> (lines 47 to 86) pairs the repository-wide rule with a dedicated AST assertion for <code>neon-backup.yml</code>. Rather than relying on brittle line-by-line regexes that could miss YAML indentation quirks, it parses the document with strict unique-key rules and asserts both the positive allowlist and the explicit exclusions:</p>

<pre><code class="language-ts">// __tests__/neon-backup-workflow.test.ts (lines 47-86)
it("scopes NEON_BACKUP_DATABASE_URL to step-level env on configuration and dump steps only", () =&gt; {
  const doc = yaml
    .parseDocument(workflow, { strict: true, uniqueKeys: true })
    .toJS() as {
    env?: Record&lt;string, unknown&gt;;
    jobs?: {
      backup?: {
        env?: Record&lt;string, unknown&gt;;
        steps?: Array&lt;{
          name?: string;
          env?: Record&lt;string, unknown&gt;;
        }&gt;;
      };
    };
  };

  expect(doc.env).toBeUndefined();
  const backupJob = doc.jobs?.backup;
  expect(backupJob).toBeDefined();
  expect(backupJob?.env).toBeUndefined();

  const steps = backupJob?.steps ?? [];
  const stepsWithSecret = steps
    .filter((step) =&gt;
      Object.values(step.env ?? {}).some((value) =&gt;
        String(value).includes("secrets.NEON_BACKUP_DATABASE_URL")
      )
    )
    .map((step) =&gt; step.name);
  expect(stepsWithSecret).toEqual([
    "Check configuration",
    "Dump, verify and encrypt",
  ]);

  for (const excludedStep of ["Install age", "Upload encrypted backup"]) {
    const step = steps.find((candidate) =&gt; candidate.name === excludedStep);
    expect(step, excludedStep).toBeDefined();
    expect(step?.env, excludedStep).toBeUndefined();
  }
});</code></pre>

<p>When a maintainer or coding agent edits any workflow file, <code>npm run test:staged</code> triggers these contract suites automatically. If someone adds a 17th workflow tomorrow and puts a database secret in job-level <code>env:</code>, or adds <code>setup-node-workspace</code> to a PR-opening job, the test fails locally in under a second with the exact job ID and secret key name.</p>

<h2>5. Honest trade-offs and a step-by-step adoption checklist</h2>
<p>Tightening CI privilege boundaries is not free, and there are three real trade-offs worth calling out plainly before adopting this layout.</p>
<p>First, splitting one workflow into two jobs pays for a second GitHub Actions runner startup and a second shallow <code>actions/checkout</code>. For weekly scheduled jobs like <code>standards-watch.yml</code> and manual dispatches like <code>cdisc-library-sync.yml</code>, that extra runner startup overhead is negligible compared to the risk reduction. For a high-frequency workflow running on every commit, you would want to weigh the extra runner spin-up time against how often the write job actually needs to run, and gate the downstream job on an output flag when nothing changed.</p>
<p>Second, passing files across jobs through <code>actions/upload-artifact</code> and <code>actions/download-artifact</code> introduces an artifact lifecycle to manage. We set <code>retention-days: 1</code> on both bot-PR handoffs so intermediate files expire quickly, and we added the explicit <code>Fail If Expected Artifact Is Missing</code> step in <code>standards-watch.yml</code> (lines 122 to 126) because <code>watch-pr</code> runs even when <code>watch</code> partially fails. Without that guard, a broken upload step during a green <code>watch</code> run could silently skip opening a PR instead of failing loudly. Note also that artifacts in a public repository are readable by signed-in GitHub users, so only public metadata or encrypted payloads (like the <code>age</code> ciphertext in <code>neon-backup.yml</code>) should ever cross that boundary.</p>
<p>Third, exact step-name allowlists in <code>__tests__/ci-action-pinning.test.ts</code> and <code>__tests__/neon-backup-workflow.test.ts</code> require deliberate test updates whenever you rename a step or add a legitimate new secret-bearing step. That friction is intentional. Forcing a reviewer to look at a diff in both the workflow YAML and its contract test makes accidental credential expansion much harder to slip past code review.</p>

<h3>Step-by-step adoption checklist</h3>
<p>If you want to apply this pattern in your own repository without rewriting every workflow at once, this sequence works incrementally:</p>
<ol>
  <li>Set top-level <code>permissions: contents: read</code> (or <code>permissions: {}</code> when checkout is not needed) on every workflow file, and move write grants down to individual jobs.</li>
  <li>Audit every workflow for <code>secrets.*</code> bindings inside workflow-level or job-level <code>env:</code>, and push each binding down to the exact <code>steps[].env</code> block that consumes it, omitting <code>env:</code> completely on package-install, checkout, and upload steps.</li>
  <li>Find every workflow that runs package installation or third-party scripts in the same job as <code>contents: write</code>, <code>pull-requests: write</code>, or a GitHub App private key. Split the compute steps into a read-only upstream job that uploads only the generated files with <code>retention-days: 1</code>, and move token minting and PR creation into a downstream job that never installs dependencies.</li>
  <li>Add a missing-artifact guard in the downstream job whenever it uses <code>continue-on-error: true</code> on <code>actions/download-artifact</code>, so an unexpected upload failure never turns into a silent no-op.</li>
  <li>Centralize branch hashing, duplicate-branch detection, superseding PR cleanup, and issue fallback inside one small shell script (like <code>scripts/open-bot-pr.sh</code>) so the write-privileged job stays short and easy to audit.</li>
  <li>Lock the boundaries down with strict YAML AST unit tests in your test suite (using <code>yaml.parseDocument(..., { strict: true, uniqueKeys: true })</code>) covering all workflows in <code>.github/workflows/</code>, so future edits by maintainers or coding agents cannot quietly reintroduce job-level secrets or combined setup-and-write jobs.</li>
</ol>
<p>With those pieces in place, least-privilege CI stops depending on everyone remembering an unwritten rule during review. Each runner receives only the permissions and secrets its own steps require, and any drift shows up as a failing unit test before the workflow ever reaches <code>main</code>.</p>

<h2>References</h2>
<ul>
  <li><a href="https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information">GitHub Docs: Secure use reference (Use secrets for sensitive information)</a>: Official guidance on read-only default <code>GITHUB_TOKEN</code> permissions, job-level permission elevation, and minimal secret exposure.</li>
  <li><a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md#token-permissions">OpenSSF Scorecard: Token-Permissions check</a>: Risk classification for broad workflow tokens and scoring criteria for read-only top-level permissions with job-level write grants.</li>
  <li><a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-02-Inadequate-Identity-And-Access-Management">OWASP Top 10 CI/CD Security Risks: CICD-SEC-02 (Inadequate Identity and Access Management)</a>: Least-privilege identity and permission boundaries for CI/CD runners and automation tokens.</li>
  <li><a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-06-Insufficient-Credential-Hygiene">OWASP Top 10 CI/CD Security Risks: CICD-SEC-06 (Insufficient Credential Hygiene)</a>: Scoping secrets strictly to the exact pipeline contexts and steps that require them.</li>
  <li><a href="https://slsa.dev/spec/v1.0/requirements#isolation-strength">SLSA v1.0 Specification: Isolation strength</a>: Requirements for isolated build environments that keep build steps separated from privileged platform and signing credentials.</li>
</ul>
`,
};
