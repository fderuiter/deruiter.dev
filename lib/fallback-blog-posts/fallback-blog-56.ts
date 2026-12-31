import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-56",
  slug: "sql-migration-safety-pipeline-static-lint-and-disposable-replay",
  title:
    "Building a SQL Migration Safety Pipeline with Static DDL Linting and Disposable Replay",
  dek: "Why pre-promotion serverless builds make expand-and-contract schema changes mandatory, how a read-only SQL linter and a fail-closed ephemeral PostgreSQL replay catch destructive changes and drift early, and how a release train turns unsafe DDL into a manual hold.",
  pillar: "field-notes",
  tags: "field-notes, postgresql, prisma, sql-migrations, ci-cd, release-engineering, docker, expand-and-contract",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-20T06:00:00.000Z"),
  updated_at: new Date("2026-12-31T02:05:00.000Z"),
  body: `
<p>Running database migrations during a serverless production build solves one coordination problem and creates a sharper one. If your production build applies pending schema migrations before compiling and promoting the new application bundle, a new release never boots against an older schema. That ordering also guarantees that every migration hits the live PostgreSQL database while the previous deployment is still serving traffic, and before anyone knows whether the build will even finish. The practical answer is a four-stage safety pipeline: offline integrity and drop guards on every build, a read-only static DDL linter over release commit ranges, a fail-closed disposable PostgreSQL replay with a zero-drift check, and a weekly release train that pauses automatically whenever destructive SQL appears.</p>

<p>Once you accept that migrations run ahead of traffic promotion, expand-and-contract discipline stops being polite advice and becomes a hard operational rule. If a migration drops a column, renames a table, or locks a table for a type rewrite, and the compilation step fails two minutes later, production stays on the previous release while the database has already moved forward. Even when the build succeeds, live requests still hit the old application code during the window between schema execution and production alias switching.</p>

<p>In an earlier field note, <a href="/blog/fail-closed-rate-limits-advisory-locks-and-replays">Fail closed rate limits, advisory locks, and replays</a>, I wrote about why production safety nets need explicit failure modes. Alongside <a href="/blog/merging-is-not-releasing">Merging is not releasing</a> and <a href="/blog/a-check-that-always-fails">A check that always fails</a>, this post walks through the full SQL migration safety architecture we run for a serverless PostgreSQL application, grounded in primary PostgreSQL and Prisma documentation.</p>

<h2>Why pre-promotion serverless builds make expand and contract mandatory</h2>

<p>Many teams try to run production migrations from a separate CI workflow before deploying to a serverless host. In practice, that often duplicates database credentials across two platforms and introduces race conditions when two builds overlap. Keeping a single production deploy pipeline keeps production database credentials in one place and naturally serializes builds one at a time.</p>

<p>The trade-off is that the build pipeline itself must separate safe offline checks from live schema execution. Every build should run offline migration checks first, completely disconnected from any database. Only when the build environment explicitly signals a production deployment on the hosting platform, with a direct unpooled database connection string present, should the build apply pending migrations. Local builds, continuous integration runs, and preview deployments should never touch the production schema.</p>

<p>Before live migration deployment can ever run, two lightweight offline checks protect repository state:</p>

<ul>
  <li>Provider and history integrity verification confirms that the schema file and the migration lockfile declare the same database provider, checks that every committed migration directory contains a non-empty SQL file, verifies that the team's migration runbook lists the exact same migration set and operational guardrails, and confirms that the production build script still gates migration execution on the production environment flags and an unpooled connection.</li>
  <li>A fast destructive-statement scan inspects committed migration files for table drops and column drops, failing the build immediately unless an operator sets an explicit destructive-migration override for a planned cleanup release.</li>
</ul>

<p>Those offline build checks catch broken lockfiles and accidental drops on every build. On their own, however, they miss subtler statements that break live traffic during a rollout, and they cannot prove that the committed migration history actually replays cleanly against PostgreSQL without diverging from the declared schema. Closing those two gaps requires a commit-range static linter and a disposable replay runner.</p>

<table>
  <thead>
    <tr>
      <th>Pipeline stage</th>
      <th>Scope</th>
      <th>What it checks</th>
      <th>Failure behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Offline integrity and drop guard</td>
      <td>Every local, preview, and production build</td>
      <td>Datasource provider parity, non-empty migration SQL files, runbook parity, production gate presence, and table or column drops.</td>
      <td>Fails the build before migration deployment or application compilation starts.</td>
    </tr>
    <tr>
      <td>Static SQL DDL linter</td>
      <td>Release commit range (live to candidate)</td>
      <td>Six destructive DDL classes across newly added migrations after blanking SQL comments and string literals.</td>
      <td>Returns a dedicated finding exit code on destructive DDL and a separate error exit code on git or argument failures.</td>
    </tr>
    <tr>
      <td>Fail-closed disposable replay</td>
      <td>Local verification and CI</td>
      <td>Disposable target checks, ambient environment isolation, full replay from an empty PostgreSQL database, and zero schema drift.</td>
      <td>Refuses cloud or production targets, tears down the ephemeral container, and fails on apply or drift errors.</td>
    </tr>
    <tr>
      <td>Weekly release train gate</td>
      <td>Automated weekly promotion</td>
      <td>Runs the static DDL linter over the diff between the live commit and the release candidate before triggering production build hooks.</td>
      <td>Opens a release-hold issue assigned to the maintainer and pauses the train until manual review.</td>
    </tr>
  </tbody>
</table>

<h2>Static SQL DDL linting over release commit ranges</h2>

<p>A build-time check inspects the whole repository, whereas a release gate only cares about migrations added between the commit currently serving traffic and the release candidate. A read-only commit-range analyzer inspects only newly added migration SQL files from git history. It never loads the ORM client, never reads database environment variables, and never opens a network connection.</p>

<p>Naive regular expressions over raw SQL fail quickly on real migrations. ORM migration generators emit warning comments mentioning dropped indexes or columns, and procedural SQL blocks often include DDL keywords inside exception messages. Pulling in a heavyweight native SQL parser is overkill when you only need to classify top-level DDL statements accurately. A small character-by-character scanner solves this cleanly by splitting at top-level statement boundaries while keeping two parallel representations of each statement: the original text for human reporting and a sanitized version for pattern matching.</p>

<p>During scanning, line comments, block comments, and single-quoted string literals are replaced with spaces in the sanitized stream while preserving line breaks so reported line numbers stay exact. Double-quoted identifiers remain intact so table and column names stay visible. Dollar-quoted procedural bodies toggle an inner-body state so semicolons inside a procedural block do not split the statement early, while comments and string literals inside that body are still blanked and real DDL statements inside the body are still caught.</p>

<p>Across the sanitized statements, the static linter flags six destructive DDL classes that can break a live deployment running the previous release:</p>

<ul>
  <li>Dropping a table removes data that the currently serving deployment may still query before promotion finishes.</li>
  <li>Dropping a column breaks every read or write query from the live bundle that still selects or inserts that column.</li>
  <li>Renaming a table or column under an alter-table statement breaks live queries immediately, whereas renaming an index stays allowed because application queries rarely reference index names directly.</li>
  <li>Adding a not-null constraint to an existing column locks the table for validation and fails if live writes from the older bundle still insert nulls.</li>
  <li>Adding a new required not-null column without a default value breaks existing insert statements from the live deployment, while table constraints such as foreign keys or check constraints are excluded from this rule.</li>
  <li>Changing a column data type often rewrites the table under an exclusive lock and breaks serialization expectations in the running application.</li>
</ul>

<p>The exit-code contract matters just as much as the statement rules. One exit code means no migrations were added or all added migrations are strictly additive. A second exit code means at least one destructive statement was found and the release must pause for human review. A third exit code is reserved for usage mistakes or git errors such as an unresolvable commit reference. Keeping destructive findings distinct from infrastructure errors prevents a shallow clone or broken git checkout from filing a false release-hold issue claiming unsafe SQL was introduced.</p>

<h2>Locking and replay trade-offs from PostgreSQL and Prisma documentation</h2>

<p>Every rule in the linter and every step in the replay runner maps directly to documented PostgreSQL and Prisma behavior rather than folklore. Four primary references anchor the pipeline.</p>

<p>First, the <a href="https://www.postgresql.org/docs/current/sql-altertable.html">PostgreSQL ALTER TABLE documentation</a> explains that altering a table acquires an access-exclusive lock by default unless a specific subform documents a weaker lock level. That lock blocks every concurrent read and write on the table. The same reference notes that changing a column data type generally requires rewriting the entire table and rebuilding its indexes while holding that exclusive lock, which is why type changes sit alongside drops and renames in the destructive linter.</p>

<p>Second, the <a href="https://www.postgresql.org/docs/current/sql-createindex.html">PostgreSQL CREATE INDEX documentation</a> explains that a standard index build locks the table against concurrent writes while still allowing reads. Building an index concurrently avoids blocking writes, yet comes with real operational trade-offs: PostgreSQL cannot run a concurrent index build inside a transaction block, it performs two table scans instead of one, and a failed concurrent build leaves an invalid index behind that must be cleaned up manually. Because migration runners wrap SQL files in transactions by default, teams need to decide intentionally when a standard index build is safe on a small table versus when a concurrent build must be orchestrated outside a transaction.</p>

<p>Third, the <a href="https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production">Prisma ORM development and production migration guide</a> documents four operational behaviors of production migration deployment that directly shape replay testing. It warns if an already-applied migration file has been modified, it acquires a fixed 10-second advisory lock while applying migrations, it does not detect schema drift in the target database, and it does not use a shadow database. Because production deployment skips drift checks and shadow databases, applying migrations during a build cannot tell you whether your committed SQL history still matches your declarative schema file.</p>

<p>Fourth, the <a href="https://www.prisma.io/docs/guides/database/data-migration">Prisma ORM expand-and-contract data migration guide</a> lays out the multi-release sequence that keeps live traffic safe: expand the schema with nullable or defaulted columns first, deploy application code that writes to both shapes and backfills existing rows, and contract by dropping old columns or tightening constraints only after the previous application version is completely retired.</p>

<h2>Fail-closed disposable replay and zero-drift verification</h2>

<p>Static linting tells you whether a migration looks safe for a live rollout. It does not prove that your full committed migration history executes cleanly from an empty PostgreSQL instance, nor does it prove that the resulting database matches your schema definition. That is the purpose of a fail-closed disposable replay runner.</p>

<p>The sharpest risk in any local or CI replay tool is accidentally pointing it at a real staging or production database because a developer has cloud credentials sitting in a local environment file. Defending against that mistake takes three layers working together:</p>

<ul>
  <li>Target disposability checks refuse managed cloud database domains across major hosted providers, refuse database path names containing production or live keywords unless explicitly qualified with test, replay, or CI markers, and allow only local loopback or ephemeral container service hostnames unless an operator passes an explicit non-disposable override.</li>
  <li>Ambient environment isolation guarantees that replay never falls back to default application database variables. When the replay runner invokes migration subprocesses, it activates an explicit replay mode flag so the ORM configuration skips loading local environment files completely.</li>
  <li>Credential redaction scrubs usernames and passwords out of database URLs before anything reaches standard output, diagnostic logs, or thrown error messages.</li>
</ul>

<p>Connection precedence reinforces that isolation. During replay, explicit disposable database URLs take priority ahead of direct unpooled connections and pooled connections. Pooled serverless endpoints typically run connection poolers in transaction mode, which cannot preserve session state across statements for advisory locks during migration deployment. Using a direct unpooled connection for production deployment and an isolated local container for replay keeps advisory locks predictable.</p>

<p>When no external disposable target is configured and Docker is available, the replay runner starts an ephemeral PostgreSQL container pinned by an immutable image digest so the container auto-removes on exit. It polls database readiness with a bounded retry count, generates the ORM client, applies every committed migration from scratch, records the applied migration list, and finishes with a schema diff check comparing the live replayed database back against the declarative schema file.</p>

<p>Pairing migration deployment with a post-replay schema diff closes the exact gap documented in the Prisma production guide. If someone edits the declarative schema without generating a migration, or hand-edits a migration SQL file so the final database diverges from the model, the diff exits non-zero, prints the drift diagnostics, and tears down the ephemeral container inside a cleanup block.</p>

<h2>Turning destructive findings into a weekly release-train hold</h2>

<p>When production ships through a scheduled release train, the static DDL linter belongs right before the release candidate build and production deploy webhook. The train checks out the candidate commit with full git history and runs the static linter across the commit range from the currently live revision to the release candidate.</p>

<p>Here the three-way exit code split pays off immediately. If the linter exits clean, the train proceeds to build the candidate, run end-to-end verification, and trigger promotion. If the linter returns the destructive-finding exit code, the workflow automatically opens a hold issue assigned to the maintainer containing the migration file path, line number, destructive class, and statement preview, then stops the train so nothing ships automatically. Because the train checks for open hold issues at the start of every run, subsequent scheduled runs stay paused until an operator reviews the SQL, executes the contract release manually with full awareness of live traffic, and closes the hold issue. If git fails to resolve a commit reference, the linter returns its error exit code and fails the workflow loudly without opening a misleading hold issue.</p>

<h2>Verifying edge cases without a live database</h2>

<p>Migration safety tooling that can only be tested against a live database tends to rot quietly. Both the static linter and the replay orchestrator should be backed by fast unit tests that run deterministically without a live PostgreSQL instance or Docker daemon.</p>

<p>For the static linter, unit tests should cover all six destructive DDL classes (including both verbose and shorthand column type syntax), confirm that additive statements such as new tables, nullable columns, defaulted required columns, foreign keys, and index renames pass cleanly, and exercise comment and string-literal blanking inside both untagged and tagged dollar-quoted procedural blocks. Testing commit-range filtering with stubbed git readers, running a smoke pass over all committed migrations, asserting that the linter never imports database clients, and verifying that invalid commits return the infrastructure error exit code keeps the parser trustworthy.</p>

<p>For the disposable replay runner, unit tests should verify password redaction including percent-encoded characters, cloud domain refusal and explicit override behavior, production keyword refusal, ambient environment variable isolation, and full orchestration using a mocked command executor. With a mocked executor, you can verify clean zero-drift runs, migration apply failures, residual schema drift diagnostics, container startup errors, and database readiness timeouts in milliseconds.</p>

<h2>What stays outside static checks and empty replay</h2>

<p>Static SQL linting and empty-database replay eliminate a large class of migration incidents, and it is worth being honest about what they cannot see. Replaying migrations against an empty PostgreSQL container will not tell you how long a valid additive migration takes to backfill ten million rows, nor will it show whether a non-concurrent index build will queue production writes long enough to trigger upstream request timeouts. Lock queue amplification under live traffic still requires reading the generated SQL with the PostgreSQL lock compatibility matrix in mind.</p>

<p>Even with that boundary, splitting migration safety into four small, testable layers makes pre-promotion serverless builds predictable. Offline integrity checks keep schema, lockfiles, and runbooks aligned, commit-range static linting blocks destructive DDL from slipping onto the weekly train, fail-closed replay catches schema drift on a disposable PostgreSQL container without risking cloud credentials, and automatic hold issues hand genuine contract steps back to a human operator.</p>
`.trim(),
};
