import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-56",
  slug: "sql-migration-safety-pipeline-static-lint-and-disposable-replay",
  title:
    "Shipping an end to end SQL migration safety pipeline with static linting and disposable replay",
  dek: "How pre-promotion Vercel builds make expand and contract schema changes mandatory, why we pair a read only SQL commit linter with a fail closed Docker replay script, and how the weekly release train turns destructive DDL into a release:hold issue.",
  pillar: "field-notes",
  tags: "field-notes, postgresql, prisma, sql-migrations, ci-cd, release-engineering, docker, expand-and-contract",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-20T06:00:00.000Z"),
  updated_at: new Date("2026-12-20T06:00:00.000Z"),
  body: `
<p>Running database migrations during a serverless production build solves one coordination problem and creates a sharper one. On <code>deruiter.dev</code>, Vercel is the only production builder, and <code>scripts/build.js</code> applies pending Prisma migrations before <code>next build</code> compiles the application. That guarantees a new bundle never boots against an older schema. It also means a migration hits the live PostgreSQL database before the new deployment is promoted, and before anyone can tell whether the Next.js build will even finish.</p>
<p>If a migration drops a column, renames a table, or locks a table for a rewrite, and the subsequent compilation step fails, production stays on the previous commit while the database has already moved forward. Even when the build succeeds, live traffic still hits the old deployment during the window between <code>prisma migrate deploy</code> and Vercel switching the production alias. Once you accept that ordering, expand and contract discipline stops being a polite recommendation and becomes a hard operational requirement.</p>
<p>In an earlier field note, <a href="/blog/fail-closed-rate-limits-advisory-locks-and-replays">Fail closed rate limits, advisory locks, and replays</a>, I touched on why production safety nets need explicit failure modes. This post walks through the full SQL migration safety pipeline shipped on <code>main</code>: offline integrity validation in <code>scripts/check-migration-integrity.js</code> and <code>scripts/check-migrations.js</code>, static SQL DDL linting in <code>scripts/check-migration-safety.ts</code>, fail closed disposable replay in <code>scripts/migration-replay.ts</code> and <code>prisma.config.ts</code>, and the weekly release train gate in <code>.github/workflows/weekly-train.yml</code>. Every rule, file path, and snippet below comes directly from the repository and four primary PostgreSQL and Prisma references.</p>

<h2>Why pre-promotion builds make expand and contract mandatory</h2>
<p>The build ordering is documented in <code>adr/0049-deploy-main-on-green-ci.md</code>. Earlier attempts to migrate from GitHub Actions ran into credential duplication because Vercel Sensitive environment variables do not download cleanly through <code>vercel pull</code>. Keeping Vercel as the single deploy path meant production configuration and Neon credentials stay in one place, and the Hobby plan naturally serializes builds one at a time.</p>
<p>In <code>scripts/build.js</code>, every build first runs Phase 1.5 (lines 267 to 272), which executes <code>npm run check:migrations</code> completely offline. Phase 1.6 (lines 283 to 299) then runs <code>npx prisma migrate deploy</code> only when <code>VERCEL=1</code> and <code>VERCEL_ENV=production</code> are both set in the build environment. It passes <code>DATABASE_URL_UNPOOLED</code> as <code>DIRECT_URL</code> and exits immediately if that variable is missing. Local builds, CI runs, and Vercel preview deployments never touch the schema.</p>
<p>Before Phase 1.6 can ever run, two lightweight offline scripts guard the repository state:</p>
<ul>
  <li><code>scripts/check-migration-integrity.js</code> checks that <code>prisma/schema.prisma</code> and <code>prisma/migrations/migration_lock.toml</code> declare the same datasource provider, verifies that every migration directory holds a non-empty <code>migration.sql</code> file (19 migration directories on <code>main</code>), confirms that <code>docs/how-to/write-a-database-migration.md</code> lists the exact same migration set plus all five required operational commands and variables in <code>REQUIRED_DOC_COMMANDS</code>, and asserts via <code>validateProductionMigrationGuard</code> that <code>scripts/build.js</code> still gates <code>prisma migrate deploy</code> on <code>VERCEL=1</code>, <code>VERCEL_ENV=production</code>, and <code>DATABASE_URL_UNPOOLED</code>.</li>
  <li><code>scripts/check-migrations.js</code> wraps <code>checkMigrationIntegrity()</code> and adds <code>checkDestructiveMigrations()</code>, which scans <code>prisma/migrations/*/migration.sql</code> for <code>DROP TABLE</code> and <code>DROP COLUMN</code> and fails the build unless <code>ALLOW_DESTRUCTIVE_MIGRATIONS=true</code> is explicitly set.</li>
</ul>
<p>Those build checks catch broken lockfiles and accidental drops on every build, but they do not analyze the full set of statements that break a live deployment during a rollout, and they cannot verify that the committed migration history actually replays cleanly against PostgreSQL without schema drift. That requires two more stages: a commit range static linter and a disposable replay script.</p>

<table>
  <thead>
    <tr>
      <th>Pipeline stage</th>
      <th>Entrypoint</th>
      <th>What it checks</th>
      <th>Failure behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Offline integrity and drop guard</td>
      <td><code>scripts/check-migrations.js</code> and <code>scripts/check-migration-integrity.js</code></td>
      <td>Provider parity, 19 non-empty SQL files, migration doc parity, build guard presence, and <code>DROP TABLE</code> or <code>DROP COLUMN</code></td>
      <td>Exits 1 in Phase 1.5 before <code>prisma migrate deploy</code> or <code>next build</code> runs</td>
    </tr>
    <tr>
      <td>Static SQL DDL linter</td>
      <td><code>scripts/check-migration-safety.ts</code></td>
      <td>6 destructive DDL classes across migrations added between two git commits after blanking comments and string literals</td>
      <td>Exits 1 on destructive DDL, exits 2 on usage or git resolution errors</td>
    </tr>
    <tr>
      <td>Fail closed disposable replay</td>
      <td><code>scripts/migration-replay.ts</code> and <code>prisma.config.ts</code></td>
      <td>Disposable target check, ambient <code>.env</code> isolation, full <code>prisma migrate deploy</code> from empty database, and zero drift via <code>prisma migrate diff</code></td>
      <td>Refuses cloud or production targets, tears down Docker container, and exits 1 on apply or drift failure</td>
    </tr>
    <tr>
      <td>Weekly release train gate</td>
      <td><code>.github/workflows/weekly-train.yml</code></td>
      <td>Runs static linter over <code>LIVE</code> to <code>CANDIDATE</code> before triggering the Vercel Deploy Hook</td>
      <td>Opens a <code>release:hold</code> issue assigned to the owner on exit 1 and stops the train</td>
    </tr>
  </tbody>
</table>

<h2>Static SQL DDL linting over git commit ranges</h2>
<p>The build script runs on the whole repository, whereas a release gate only cares about migrations added between the commit currently serving traffic and the release candidate. <code>scripts/check-migration-safety.ts</code> is a read only analyzer that inspects <code>git diff --name-only --diff-filter=A &lt;from&gt; &lt;to&gt; -- prisma/migrations/*/migration.sql</code> and reads each added file with <code>git show</code>. It never imports Prisma, never reads <code>DATABASE_URL</code>, and never connects to a database.</p>
<p>Naive regular expressions over raw SQL fail quickly on Prisma migrations because Prisma generates warning comments like <code>-- DropIndex</code> or block headers mentioning <code>DROP COLUMN</code>, and PL/pgSQL blocks frequently put keywords inside <code>RAISE EXCEPTION</code> messages. To avoid false positives without pulling in a full native SQL parser, <code>splitStatements</code> (lines 69 to 134) walks the file character by character and splits at top-level semicolons while maintaining two strings per statement: <code>text</code> for human reporting and <code>code</code> for pattern matching.</p>
<p>Inside <code>splitStatements</code>, line comments starting with <code>--</code>, block comments delimited by <code>/* ... */</code>, and single quoted string literals are replaced with spaces in <code>code</code> while preserving newlines so line numbers stay exact. Double quoted identifiers remain intact so table and column names are still visible. Dollar quoted PL/pgSQL bodies (<code>$$ ... $$</code> or tagged <code>$body$ ... $body$</code>) toggle the <code>body</code> state so inner semicolons do not split the statement early, while comments and single quoted literals inside the body are still blanked and real DDL inside the body is still matched.</p>

<pre><code class="language-ts">// scripts/check-migration-safety.ts (lines 48-59 and 140-172)
const RULES: { kind: DestructiveKind; pattern: RegExp }[] = [
  { kind: "drop-table", pattern: /\\bDROP\\s+TABLE\\b/i },
  { kind: "drop-column", pattern: /\\bDROP\\s+COLUMN\\b/i },
  // Renaming an index is harmless; renaming a table or column breaks the
  // code that is still serving until the new build is promoted.
  { kind: "rename", pattern: /\\bALTER\\s+TABLE\\b[\\s\\S]*\\bRENAME\\b/i },
  { kind: "set-not-null", pattern: /\\bSET\\s+NOT\\s+NULL\\b/i },
  {
    kind: "alter-type",
    pattern: /\\bALTER\\s+COLUMN\\s+\\S+\\s+(?:SET\\s+DATA\\s+)?TYPE\\b/i,
  },
];

function addsRequiredColumn(code: string): boolean {
  if (!/\\bALTER\\s+TABLE\\b/i.test(code)) return false;
  return code
    .split(/\\bADD\\s+(?:COLUMN\\s+)?/i)
    .slice(1)
    .some(
      (clause) =&gt;
        !/^\\s*(?:CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK)\\b/i.test(clause) &amp;&amp;
        /\\bNOT\\s+NULL\\b/i.test(clause) &amp;&amp;
        !/\\bDEFAULT\\b/i.test(clause)
    );
}

export function findDestructiveStatements(
  file: string,
  sql: string
): MigrationFinding[] {
  const findings: MigrationFinding[] = [];
  for (const { line, text, code } of splitStatements(sql)) {
    const rule = RULES.find(({ pattern }) =&gt; pattern.test(code));
    const kind =
      rule?.kind ?? (addsRequiredColumn(code) ? "add-required-column" : null);
    if (kind) findings.push({ file, line, kind, statement: text });
  }
  return findings;
}</code></pre>

<p>Together, <code>RULES</code> and <code>addsRequiredColumn</code> flag six destructive DDL classes: <code>drop-table</code>, <code>drop-column</code>, <code>rename</code> scoped specifically to <code>ALTER TABLE</code> (so <code>ALTER INDEX ... RENAME TO ...</code> remains additive), <code>set-not-null</code>, <code>add-required-column</code> (adding a <code>NOT NULL</code> column without a <code>DEFAULT</code>, while ignoring table constraints like <code>ADD CONSTRAINT</code> or <code>ADD FOREIGN KEY</code>), and <code>alter-type</code> (matching both <code>SET DATA TYPE</code> and shorthand <code>TYPE</code>).</p>
<p>The exit code contract in <code>main()</code> (lines 243 to 270) is just as deliberate as the parser. Exit code <code>0</code> means no migrations were added or all added migrations are additive. Exit code <code>1</code> means at least one destructive statement was found and the release should be held for human review. Exit code <code>2</code> is reserved for missing arguments or git errors such as an unresolvable commit SHA. Keeping exit 1 and exit 2 separate stops a broken checkout or shallow clone from opening a false hold issue claiming destructive SQL was found.</p>

<h2>Locking and replay trade offs from PostgreSQL and Prisma docs</h2>
<p>Every rule in the linter and every step in the replay runner maps to documented behavior in PostgreSQL and Prisma rather than folklore. Four primary sources anchor the design:</p>
<p>First, the <a href="https://www.postgresql.org/docs/current/sql-altertable.html">PostgreSQL 19 ALTER TABLE documentation</a> specifies that <code>ALTER TABLE</code> acquires an <code>ACCESS EXCLUSIVE</code> lock by default unless a subform explicitly documents a weaker lock level. That lock blocks every concurrent read and write on the table. The same reference notes that <code>SET DATA TYPE</code> generally requires rewriting the entire table and rebuilding its indexes while holding that lock, which is why <code>alter-type</code> is flagged alongside drops and renames.</p>
<p>Second, the <a href="https://www.postgresql.org/docs/current/sql-createindex.html">PostgreSQL 19 CREATE INDEX documentation</a> explains that a standard index build locks the table against writes while still allowing reads. Adding <code>CONCURRENTLY</code> avoids blocking writes, but comes with operational trade offs: PostgreSQL cannot run <code>CREATE INDEX CONCURRENTLY</code> inside a transaction block, it performs two table scans instead of one, and a failed concurrent build can leave an <code>INVALID</code> index behind that must be cleaned up manually. Because Prisma wraps migration files in transactions by default, teams need to understand when a standard index build is acceptable on small tables versus when a concurrent build has to be orchestrated outside a transaction.</p>
<p>Third, the <a href="https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production">Prisma ORM v7 Development and production documentation</a> calls out four details about <code>prisma migrate deploy</code> that directly shape our replay pipeline. It warns if an already applied migration file has been modified, it acquires a non-configurable 10 second advisory lock while applying migrations, it does not detect schema drift in the target database, and it does not use a shadow database. Because <code>migrate deploy</code> skips drift checks and shadow databases, running <code>migrate deploy</code> alone during a build cannot tell you whether your committed migration history still matches <code>prisma/schema.prisma</code>.</p>
<p>Fourth, the <a href="https://www.prisma.io/docs/guides/database/data-migration">Prisma ORM Expand and contract data migration guide</a> lays out the multi-release pattern that avoids breaking live traffic: expand the schema with nullable or defaulted columns first, deploy code that writes to both shapes and backfills existing rows, and contract by dropping old columns or tightening constraints only after the old application code is completely retired. That is the exact discipline ADR 0049 requires and the static linter enforces.</p>

<h2>Fail closed disposable replay and zero drift verification</h2>
<p>Static linting tells you whether a migration looks safe for a live deployment. It does not prove that all 19 committed migrations actually execute cleanly from an empty PostgreSQL 17 instance or that the resulting database matches <code>prisma/schema.prisma</code>. That is the job of <code>scripts/migration-replay.ts</code> and <code>prisma.config.ts</code>.</p>
<p>The biggest risk in any local or CI replay script is accidentally pointing it at a real database because a developer has Neon credentials sitting in <code>.env.local</code>. We defend against that at three layers:</p>
<ul>
  <li>Target disposability checks in <code>isTargetDisposable</code> (lines 23 to 90) refuse eight managed cloud database domains (<code>neon.tech</code>, <code>supabase.co</code>, <code>rds.amazonaws.com</code>, <code>railway.app</code>, <code>elephantsql.com</code>, <code>cockroachlabs.cloud</code>, <code>render.com</code>, and <code>aivencloud.com</code>), refuse database path names containing <code>prod</code>, <code>production</code>, or <code>live</code> unless also qualified with <code>test</code>, <code>replay</code>, or <code>ci</code>, and accept only four local or CI hostnames (<code>localhost</code>, <code>127.0.0.1</code>, <code>::1</code>, and <code>postgres</code>) unless <code>ALLOW_NON_DISPOSABLE_TARGET=true</code> or <code>--allow-non-disposable</code> is explicitly passed.</li>
  <li>Ambient environment isolation in <code>resolveReplayTarget</code> (lines 112 to 165) and <code>prisma.config.ts</code> (lines 4 to 40) ensures replay never falls back to ambient <code>DATABASE_URL</code> or <code>DIRECT_URL</code>. When <code>runMigrationReplay</code> invokes Prisma subprocesses, it injects <code>PRISMA_REPLAY_MODE: "true"</code>, and <code>prisma.config.ts</code> skips loading <code>.env.local</code> and <code>.env</code> whenever replay mode is active.</li>
  <li>Credential redaction in <code>redactDatabaseUrl</code> (lines 12 to 21) scrubs usernames and passwords to <code>***</code> before any target URL is printed to logs or embedded in thrown errors.</li>
</ul>

<pre><code class="language-ts">// scripts/migration-replay.ts (lines 41-90)
const hostname = parsed.hostname.toLowerCase();
const pathname = parsed.pathname.toLowerCase();

const cloudDomains = [
  "neon.tech",
  "supabase.co",
  "rds.amazonaws.com",
  "railway.app",
  "elephantsql.com",
  "cockroachlabs.cloud",
  "render.com",
  "aivencloud.com",
];

for (const domain of cloudDomains) {
  if (hostname.includes(domain)) {
    return {
      disposable: false,
      reason: \`Non-disposable cloud target detected (\${hostname}). Replay requires an isolated, disposable database or explicit authorization via ALLOW_NON_DISPOSABLE_TARGET=true.\`,
    };
  }
}

if (
  pathname.includes("prod") ||
  pathname.includes("production") ||
  pathname.includes("live")
) {
  if (
    !pathname.includes("test") &amp;&amp;
    !pathname.includes("replay") &amp;&amp;
    !pathname.includes("ci")
  ) {
    return {
      disposable: false,
      reason: \`Target database name contains production keyword (\${pathname}). Refusing to replay against potential production database.\`,
    };
  }
}

const localHosts = ["localhost", "127.0.0.1", "::1", "postgres"];
if (localHosts.includes(hostname)) {
  return { disposable: true };
}

return {
  disposable: false,
  reason: \`Target host (\${hostname}) is not recognized as a disposable local or CI service. Set ALLOW_NON_DISPOSABLE_TARGET=true to override.\`,
};</code></pre>

<p>URL precedence in <code>prisma.config.ts</code> (lines 4 to 40) reinforces that boundary. When <code>MIGRATION_REPLAY_URL</code>, <code>DISPOSABLE_DATABASE_URL</code>, or <code>PRISMA_REPLAY_MODE=true</code> is active, <code>isReplayMode</code> skips loading <code>.env.local</code> and <code>.env</code> completely. For the datasource URL, <code>prisma.config.ts</code> checks <code>MIGRATION_REPLAY_URL</code>, <code>DISPOSABLE_DATABASE_URL</code>, <code>DIRECT_URL</code>, and <code>DATABASE_URL_UNPOOLED</code> ahead of pooled <code>DATABASE_URL</code> because Neon's pooled endpoint runs PgBouncer in transaction mode and does not preserve session state across statements for Prisma's 10 second advisory lock.</p>
<p>When no explicit <code>MIGRATION_REPLAY_URL</code> or <code>DISPOSABLE_DATABASE_URL</code> is set and <code>docker info</code> succeeds, <code>runMigrationReplay</code> (lines 231 to 408) starts an ephemeral PostgreSQL 17 container pinned by SHA-256 digest (<code>mirror.gcr.io/library/postgres:17@sha256:d74eeac9a635390a49bc21bd49fccd973de707e2a53a76ac49b552b8712ec46f</code>) with <code>--rm</code> on host port <code>54329</code>. It polls <code>pg_isready</code> up to 30 times at 0.5 second intervals, runs <code>npx prisma generate</code>, applies every committed migration with <code>npx prisma migrate deploy</code>, collects applied migration names from <code>npx prisma migrate status</code>, and finishes with a zero drift check:</p>

<pre><code class="language-ts">// scripts/migration-replay.ts (lines 360-387)
const diffRes = executor(
  "npx",
  [
    "prisma",
    "migrate",
    "diff",
    "--from-config-datasource",
    "--to-schema",
    "prisma/schema.prisma",
    "--exit-code",
  ],
  { env: replayEnv, cwd: root }
);

let schemaDrift = false;
if (diffRes.status !== 0) {
  schemaDrift = true;
  diagnostics.push(
    \`Schema drift detected between replayed migration history and prisma/schema.prisma:\\n\${diffRes.stdout || diffRes.stderr}\`
  );
}

if (schemaDrift) {
  throw new Error(
    \`Migration replay completed with residual schema drift against \${redactedTarget}:\\n\` +
      diagnostics.join("\\n")
  );
}</code></pre>

<p>Because <code>prisma migrate deploy</code> does not check drift on its own, pairing it with <code>prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code</code> closes the gap. If someone edits <code>schema.prisma</code> without generating a migration, or hand edits a migration SQL file so the resulting schema diverges from Prisma's model, the replay exits non-zero and stops the container in a <code>finally</code> block.</p>

<h2>Turning destructive findings into a weekly train hold</h2>
<p>Production on <code>deruiter.dev</code> ships through a weekly release train defined in <code>.github/workflows/weekly-train.yml</code>. Before the train builds the release candidate or invokes the Vercel Deploy Hook, the <code>Hold on destructive migrations</code> step (lines 229 to 250) checks out the candidate commit with full git history (<code>fetch-depth: 0</code>) and runs <code>scripts/check-migration-safety.ts</code> across <code>$LIVE</code> and <code>$CANDIDATE</code>:</p>

<pre><code class="language-yaml"># .github/workflows/weekly-train.yml (lines 229-250)
- name: Hold on destructive migrations
  if: steps.select.outputs.ship == 'true'
  env:
    LIVE: \${{ steps.select.outputs.live }}
    CANDIDATE: \${{ steps.select.outputs.candidate }}
    OWNER: \${{ github.repository_owner }}
    RUN_URL: \${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}
  run: |
    set -euo pipefail
    status=0
    report=$(node --no-warnings scripts/check-migration-safety.ts "$LIVE" "$CANDIDATE") || status=$?
    echo "$report"
    if [ "$status" -eq 1 ]; then
      # Markdown backticks in the printf format string are literal.
      # shellcheck disable=SC2016
      body=$(printf 'The weekly train found destructive migrations between the live commit and \`%s\`, so nothing shipped.\\n\\n\`\`\`\\n%s\\n\`\`\`\\n\\nRun: %s\\n\\nReview them, release by hand from the Vercel Dashboard, then close this issue so the train resumes.\\n' "$CANDIDATE" "$report" "$RUN_URL")
      gh issue create --title "ops(release): destructive migrations hold the weekly train" \\
        --label "release:hold" --assignee "$OWNER" --body "$body"
      exit 1
    fi
    exit "$status"</code></pre>

<p>Here the exit code split pays off immediately. If the script returns <code>0</code>, the train proceeds to the release candidate build and Playwright suite. If it returns <code>1</code>, the workflow opens an issue labeled <code>release:hold</code> containing the exact migration file, line number, destructive class, and statement preview, then exits <code>1</code> so nothing ships automatically. Because the train's earlier gate checks for open <code>release:hold</code> issues, subsequent scheduled runs stay paused until an operator reviews the SQL, ships manually from the Vercel Dashboard, and closes the issue. If git fails to resolve a commit and the script returns <code>2</code>, the job fails loudly without filing a bogus hold issue.</p>

<h2>Verifying parser edge cases and target refusals without a live database</h2>
<p>Safety tooling that only runs against production is hard to trust and harder to maintain. Both scripts are backed by fast Node Vitest suites that test the nasty edge cases deterministically without needing a live database or Docker daemon.</p>
<p><code>__tests__/check-migration-safety.test.ts</code> (lines 16 to 194) verifies all six destructive classes, including both <code>SET DATA TYPE</code> and <code>TYPE ... USING</code> casts, confirms that additive DDL such as new tables, nullable columns, <code>NOT NULL DEFAULT</code> columns, foreign keys, index rebuilds, and <code>ALTER INDEX ... RENAME TO</code> pass cleanly, and checks comment and string literal blanking inside <code>DO $$ ... $$</code> blocks. It also tests tagged dollar quoted blocks (<code>DO $body$ BEGIN DROP TABLE "T"; END $body$;</code>), first line number reporting after comment headers, commit range filtering with stubbed git readers, a smoke pass over all committed migrations in <code>prisma/migrations/</code>, a static source assertion confirming the script never touches Prisma or <code>DATABASE_URL</code>, and real subprocess checks proving missing or invalid commits exit <code>2</code> rather than <code>1</code>.</p>
<p><code>__tests__/migration-replay.test.ts</code> (lines 16 to 433) covers URL redaction (including percent-encoded special characters in passwords), cloud domain refusal and explicit override, production database name keyword refusal, ambient <code>DIRECT_URL</code> and <code>DATABASE_URL</code> isolation when no explicit replay target is set, <code>MIGRATION_REPLAY_URL</code> precedence, isolated schema query parameter injection, and full replay orchestration with an injected mock <code>CommandExecutor</code>. Using that mock executor, the suite verifies clean zero drift runs, <code>P3009</code> apply failure errors, residual schema drift diagnostics, CLI flag parsing, Docker startup failures, and <code>pg_isready</code> timeouts in milliseconds.</p>

<h2>What stays outside static checks</h2>
<p>Static SQL linting and empty-database replay cover a large share of migration incidents, and it is worth being honest about what they do not catch. An empty PostgreSQL 17 replay will not tell you how long a valid additive migration takes to backfill ten million rows, or whether a non-concurrent <code>CREATE INDEX</code> will queue production writes long enough to trigger request timeouts. Lock queue amplification under live traffic still requires reading the generated SQL with the PostgreSQL lock table in mind.</p>
<p>Even with that boundary, splitting the pipeline into four small, testable pieces has kept production builds predictable. Offline integrity checks keep the repository and docs aligned, static commit range linting stops destructive DDL from sneaking onto the weekly train, fail closed replay catches schema drift on a disposable PostgreSQL 17 container without ever risking a cloud credential, and the <code>release:hold</code> issue hands genuinely destructive contract steps back to a human operator.</p>
`.trim(),
};
