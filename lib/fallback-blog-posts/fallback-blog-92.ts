import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-92",
  slug: "isolating-github-actions-bot-pr-jobs-and-step-scoped-secrets",
  title:
    "Isolating GitHub Actions Bot-PR Jobs and Step-Scoped Database Secrets",
  dek: "How splitting read-only Node compute from write-privileged GitHub App pull-request creation, binding database credentials strictly to the exact steps that query Postgres, and enforcing both rules with YAML AST contract tests shrink CI blast radius.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, github-actions, ci-cd, least-privilege, secrets-management, vitest, supply-chain-security, owasp, slsa",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-26T00:15:00.000Z"),
  updated_at: new Date("2026-12-31T16:50:00.000Z"),
  body: `
<p>Scheduled maintenance workflows are quiet places for over-privileged credentials to accumulate. You start with one workflow that checks an upstream registry or queries a database, installs npm packages to run a TypeScript script, and then opens a pull request when a tracked JSON file changes. Putting all of those steps inside one runner feels convenient on day one. Months later, that single execution environment holds repository write grants, a GitHub App private key, and a full third-party dependency tree in the same process space.</p>

<p>Earlier posts in this pillar covered adjacent CI controls, including SHA-pinned actions in <a href="/blog/supply-chain-ci-for-coding-agents">Supply-chain CI controls for coding agents</a>, runner quotas in <a href="/blog/bounding-github-actions-runner-budgets-for-coding-agents">Bounding GitHub Actions runner budgets for coding agents</a>, polyglot caching in <a href="/blog/polyglot-ci-hash-pinned-python-caches-and-release-train-hardening">Polyglot CI, hash-pinned Python caches, and release-train hardening</a>, and YAML AST expression parsing in <a href="/blog/yaml-ast-and-shell-tokenization-in-ci-contract-tests">YAML AST and shell tokenization in CI contract tests</a>. Those controls tighten what enters the runner and how shell inputs are parsed, yet they leave one structural gap open: what happens inside the runner if a third-party package, install lifecycle script, or helper step executes alongside write tokens or database connection strings?</p>

<p>Closing that gap means separating untrusted compute from privileged credentials at the workflow boundary, pushing every secret down to the exact step that consumes it, and locking both invariants down with automated YAML contract tests so neither maintainers nor coding agents can quietly undo the isolation later.</p>

<h2>Threat model and primary-source grounding</h2>

<p>Before redesigning workflow permissions, it helps to ground the boundary rules in primary security guidance rather than ad-hoc intuition. Four external references converge on the same two principles: keep default tokens read-only and isolate untrusted compute from privileged credentials.</p>

<p>First, the <a href="https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information">GitHub Docs Secure use reference</a> advises setting default workflow token permissions to read access for repository contents and elevating write permissions only on individual jobs that require them, while passing secrets only to the exact commands that need them. Once a secret sits in a workflow-level or job-level environment block, every subsequent step in that runner inherits it, including package installers, cache restore helpers, and artifact upload actions that have no business seeing a database password or signing key.</p>

<p>Second, the <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md#token-permissions">OpenSSF Scorecard Token-Permissions check</a> classifies overly broad workflow tokens as High risk because a compromised build step can push malicious code additions or open privileged pull requests. Scorecard awards full credit when top-level workflow permissions stay read-only (or empty) and required write grants live strictly on the specific job that performs the write.</p>

<p>Third, the OWASP Top 10 CI/CD Security Risks catalog splits this blast radius into two explicit failure classes: <a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-02-Inadequate-Identity-And-Access-Management">CICD-SEC-02 (Inadequate Identity and Access Management)</a> covers over-privileged tokens and identities attached to build runners, while <a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-06-Insufficient-Credential-Hygiene">CICD-SEC-06 (Insufficient Credential Hygiene)</a> covers exposing secrets more broadly than the exact pipeline step that consumes them. Both risks appear whenever one workflow job installs dependencies and opens pull requests in the same runner, or binds a database connection string at the job root.</p>

<p>Fourth, the <a href="https://slsa.dev/spec/v1.0/requirements#isolation-strength">SLSA v1.0 Isolation strength requirements</a> state that build steps should run in isolated environments that prevent them from accessing privileged platform credentials or signing secrets. Even in a small repository, splitting Node workspace setup from GitHub App token minting applies that same isolation pattern with standard GitHub Actions primitives.</p>

<p>Putting those four references together yields two repository-wide invariants across all 16 workflows:</p>

<ul>
  <li>No workflow job that restores Node dependencies and runs project scripts may hold repository contents write permissions, pull-request write permissions, or access to the bot pull-request GitHub App private key.</li>
  <li>No workflow may bind secret expressions inside workflow-level or job-level environment blocks. Every secret binding must sit on the exact step that consumes it.</li>
</ul>

<h2>Two-job split: read-only compute and write-privileged bot-PR creation</h2>

<p>Two scheduled or manually triggered maintenance workflows on this site refresh tracked clinical-standards metadata and open automated pull requests when upstream registries move: the weekly standards-watch monitor and the manual CDISC library metadata sync. Both rely on a shared Node workspace setup composite action that configures the runtime, restores cached packages or installs dependencies, regenerates third-party notices, generates database client bindings, and builds the design theme.</p>

<p>Running that workspace setup executes hundreds of third-party npm packages and repository scripts. When the same runner also held repository write permissions and the GitHub App private key to open pull requests at the end of the run, any compromise during dependency installation or script execution would have had immediate access to a write-privileged signing key.</p>

<p>Splitting both workflows into two separate jobs with a narrow, short-lived artifact handoff eliminates that overlap:</p>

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
      <td>Weekly standards-watch refresh</td>
      <td>Read-only contents scope, checks out main without persisting credentials, installs Node workspace, queries upstream registries, stages updated metadata and summary.</td>
      <td>Depends on compute job, holds contents, pull-request, and issue write grants, never installs npm packages, mints short-lived GitHub App token, opens or updates PR.</td>
      <td>Tracked standards JSON plus markdown summary, 1-day retention.</td>
    </tr>
    <tr>
      <td>Manual CDISC library metadata sync</td>
      <td>Read-only contents scope, installs Node workspace, binds the CDISC Library API key strictly on the single fetch step, stages refreshed ADaM metadata and sync log.</td>
      <td>Depends on compute job, holds contents, pull-request, and issue write grants, never installs npm packages or sees the API key, mints App token, opens or updates PR.</td>
      <td>Refreshed ADaM metadata JSON plus sync notes, 1-day retention.</td>
    </tr>
  </tbody>
</table>

<h3>Partial-failure handling and missing-artifact guards</h3>

<p>In the weekly standards monitor, the upstream query step runs with continue-on-error enabled so a single timed-out upstream registry does not discard valid updates fetched from three other sources. The compute job stages whatever partial update was written, uploads the 1-day artifact, and only then fails explicitly to record the unreadable source. Meanwhile, the downstream pull-request job runs whenever the compute job finishes with success or partial failure on the main branch.</p>

<p>What the downstream write job does not do is the main security win. It never invokes Node workspace setup, never installs npm packages, and never executes project TypeScript code. It checks out the default branch with credentials persistence disabled, downloads the staged files, fails loudly if the upstream job succeeded yet the expected artifact went missing, mints a short-lived GitHub App installation token scoped strictly to contents, pull requests, and issues (with zero workflow-actions permission), copies the staged JSON file into place, and hands off to a small, auditable shell helper.</p>

<p>Using a short-lived GitHub App token on the main repository matters operationally too. Pull requests created with the default workflow token do not trigger native pull-request checks, whereas an App installation token starts required CI suites automatically. In forks where the App client identifier is unset, the token-minting step skips cleanly and the helper falls back to the default token.</p>

<h3>Deterministic branch naming, superseding PR cleanup, and issue fallback</h3>

<p>Keeping the write job small works because all git and pull-request mechanics live in one focused, auditable shell script rather than duplicated inline YAML blocks. Four properties make repeated scheduled runs predictable:</p>

<ul>
  <li>No-op short-circuiting exits cleanly without pushing a branch whenever the downloaded artifact matches what is already committed on the main branch.</li>
  <li>Content-hashed branch naming hashes the regenerated file contents into a short deterministic suffix, so two runs observing the exact same upstream update converge on the same branch name and skip duplicate pushes.</li>
  <li>Automatic superseding cleanup closes older open bot pull requests sharing the same branch prefix and deletes their stale branches whenever a newer upstream release lands.</li>
  <li>Issue fallback creates or comments on a single open tracking issue if repository settings block Actions from opening pull requests (for example on a fork falling back to the default token), preventing updates from disappearing silently.</li>
</ul>

<h2>Step-scoped database secrets in warehouse load and backup workflows</h2>

<p>The second half of the hardening pass addresses OWASP CICD-SEC-06 in two database workflows: the warehouse gold-layer loader and the weekly encrypted Neon backup. Neither workflow needs repository write permissions, and neither needs a database connection string present during checkout, package installation, system package installs, or artifact upload.</p>

<table>
  <thead>
    <tr>
      <th>Database workflow</th>
      <th>Top-level permissions</th>
      <th>Steps receiving database URL</th>
      <th>Steps kept completely secret-free</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Warehouse gold-layer load</td>
      <td>Read-only contents</td>
      <td>Initial configuration check (fail fast if missing) and the final load and parity verification step.</td>
      <td>Repository checkout and Node workspace package installation.</td>
    </tr>
    <tr>
      <td>Weekly encrypted Neon backup</td>
      <td>Empty (zero permissions, no checkout)</td>
      <td>Initial configuration check (validating secret and encryption recipient) and the isolated container dump, verify, and encrypt step.</td>
      <td>Root package manager installation of the encryption tool and 90-day ciphertext artifact upload.</td>
    </tr>
  </tbody>
</table>

<p>In the warehouse loader, omitting workflow-level and job-level environment blocks keeps the warehouse connection string (pointing strictly to the dedicated warehouse project, never the production site database) completely absent during checkout and dependency installation. Even if an install hook or cache step tried to inspect environment variables during package setup, the connection string is not there.</p>

<p>In the weekly backup workflow, keeping the read-only production backup connection string off the package-installation step is even more worthwhile. Installing the encryption utility runs system package maintainer scripts with elevated privileges, and there is zero reason for a root package manager invocation to inherit a production database credential in its environment. Because the workflow never even checks out repository code, top-level permissions stay completely empty.</p>

<h2>Automated YAML contract enforcement across all workflows</h2>

<p>Hand-auditing YAML files during a single pull request does not hold up over six months of active development, especially when both maintainers and coding agents add scheduled automation or refactor existing workflows. The easiest way for a coding agent to tidy repeated environment blocks is to hoist a database URL up to job-level environment scope, or to collapse a two-job bot-PR workflow back into one job to save a few lines of YAML.</p>

<p>To prevent those regressions from ever landing, automated unit test suites parse every workflow file under strict unique-key YAML parsing (catching duplicate keys or malformed syntax immediately) and enforce three layers of contracts on every pull request:</p>

<ul>
  <li>Repository-wide isolation checks iterate over every workflow file and fail if any job running Node workspace setup also declares contents write, pull-request write, or references the bot pull-request App private key.</li>
  <li>Repository-wide credential-hygiene checks scan every workflow-level and job-level environment block across all 16 workflows and fail immediately if any secret expression is bound above step scope.</li>
  <li>Workflow-specific structural allowlists assert the exact two-job dependency graphs for the standards monitor and CDISC library sync, and verify both positive step allowlists and explicit step exclusions (confirming zero environment block on package-install and upload steps) for the warehouse loader and encrypted backup workflows.</li>
</ul>

<p>Because staged test hooks trigger these contract suites automatically whenever any workflow file changes, adding a new workflow with job-level secrets or combining workspace setup with write grants fails locally in under a second with the exact job name and secret key.</p>

<h2>Honest trade-offs and an incremental adoption checklist</h2>

<p>Tightening CI privilege boundaries is not free, and three real trade-offs are worth weighing before adopting this layout.</p>

<p>First, splitting one workflow into two jobs pays for a second runner startup and a second shallow checkout. For weekly scheduled monitors and manual metadata syncs, that extra startup overhead is negligible compared to the risk reduction. For a high-frequency workflow running on every commit, you should weigh the extra spin-up time against how often the write job actually needs to run, and gate the downstream job on a step output flag when nothing changed.</p>

<p>Second, passing files across jobs through workflow artifacts introduces an artifact lifecycle to manage. Setting 1-day retention on bot-PR handoffs keeps intermediate files short-lived, and adding an explicit missing-artifact check protects against silent no-ops when an upstream job runs with partial-failure tolerance. Remember too that artifacts in a public repository are readable by signed-in GitHub users, so only public metadata or encrypted ciphertext should ever cross that boundary.</p>

<p>Third, exact step-name allowlists in YAML contract tests require deliberate test updates whenever you rename a step or add a legitimate new secret-bearing step. That friction is intentional. Forcing a reviewer to inspect a diff in both the workflow YAML and its contract test makes accidental credential expansion much harder to slip past code review.</p>

<h3>Incremental adoption sequence</h3>

<p>If you want to apply this pattern in your own repository without rewriting every workflow at once, this sequence works cleanly step by step:</p>

<ol>
  <li>Set top-level permissions to read-only contents (or empty when checkout is unnecessary) on every workflow file, and move write grants down to individual jobs.</li>
  <li>Audit every workflow for secret expressions inside workflow-level or job-level environment blocks, push each binding down to the exact step that consumes it, and omit environment blocks completely on checkout, package-install, and upload steps.</li>
  <li>Identify every workflow that runs package installation or third-party scripts in the same runner as write permissions or a GitHub App private key. Split compute into a read-only upstream job uploading only generated files with 1-day retention, and move token minting and pull-request creation into a downstream job that never installs dependencies.</li>
  <li>Add a missing-artifact guard in the downstream job whenever artifact download allows errors, so an unexpected upload failure never turns into a silent skip.</li>
  <li>Centralize content-hashed branch naming, duplicate-branch detection, superseding pull-request cleanup, and issue fallback inside one small shell helper so the write-privileged job stays short and auditable.</li>
  <li>Lock the boundaries down with strict YAML AST unit tests covering every workflow file so future edits by maintainers or coding agents cannot quietly reintroduce job-level secrets or combined setup-and-write jobs.</li>
</ol>

<p>With those pieces in place, least-privilege CI stops depending on everyone remembering an unwritten rule during code review. Each runner receives only the permissions and secrets its own steps require, and any drift shows up as a failing unit test before the workflow ever reaches the main branch.</p>

<h2>Primary standards and references</h2>

<ul>
  <li><a href="https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information">GitHub Docs: Secure use reference (Use secrets for sensitive information)</a> (official guidance on read-only default token permissions, job-level permission elevation, and minimal secret exposure).</li>
  <li><a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md#token-permissions">OpenSSF Scorecard: Token-Permissions check</a> (risk classification for broad workflow tokens and scoring criteria for read-only top-level permissions with job-level write grants).</li>
  <li><a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-02-Inadequate-Identity-And-Access-Management">OWASP Top 10 CI/CD Security Risks: CICD-SEC-02 (Inadequate Identity and Access Management)</a> (least-privilege identity and permission boundaries for CI/CD runners and automation tokens).</li>
  <li><a href="https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-06-Insufficient-Credential-Hygiene">OWASP Top 10 CI/CD Security Risks: CICD-SEC-06 (Insufficient Credential Hygiene)</a> (scoping secrets strictly to the exact pipeline contexts and steps that require them).</li>
  <li><a href="https://slsa.dev/spec/v1.0/requirements#isolation-strength">SLSA v1.0 Specification: Isolation strength</a> (requirements for isolated build environments that keep build steps separated from privileged platform and signing credentials).</li>
</ul>
`,
};
