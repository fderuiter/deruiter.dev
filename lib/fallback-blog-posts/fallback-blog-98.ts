import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-98",
  slug: "monotonic-join-semilattices-for-offline-client-state-in-typescript",
  title:
    "Monotonic Join-Semilattices for Offline Client State in Pure TypeScript",
  dek: "How replacing shallow object-spread merges with six domain-aware join-semilattices, recursive prototype-pollution stripping, canonical JSON tie-breaking, and explicit non-lattice opt-outs makes offline backup restores order-independent.",
  pillar: "formal-verification",
  tags: "formal-verification, join-semilattice, crdt, typescript, state-merging, offline-first, property-testing, localstorage, prototype-pollution, distributed-systems",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-29T12:00:00.000Z"),
  updated_at: new Date("2026-12-31T18:50:00.000Z"),
  body: `
<p>In <a href="/blog/quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds">an earlier field note on browser storage</a>, I covered how a client storage layer survives browser storage quota eviction and quarantines corrupt payloads without throwing. Surviving a write failure solves only half of offline persistence. The harder half shows up the first time a player exports a backup file on Tuesday, plays for three more days on a laptop, and imports Tuesday's backup on Friday to pull in an older achievement from a second device.</p>

<p>Early versions of the profile store in <a href="/arcade">the Arcade</a> merged incoming backup data through a two-line shallow object spread. Object spread looks harmless until two states share a top-level key whose value is a nested object or array. Across five profile slices (a theorem-prover sandbox, watch-run badges, per-device best lap splits, race leaderboards, and a roguelike codex), both arguments flowed straight into shallow spread overwrites. A sixth career slice took maximums on three scalar counters, then let shallow spread overwrite nested grade records, per-difficulty bests, profile titles, and run history wholesale.</p>

<p>That single spread broke two invariants at once. First, it violated monotonicity: importing an older backup silently replaced newer nested records with older ones. Second, it broke commutativity: merging local state with a backup returned a different state than merging the backup with local state whenever both records touched the same key. If two devices synced or restored in opposite orders, they diverged permanently.</p>

<p>Replacing shallow spread with six domain-aware monotonic join-semilattices, backed by recursive prototype-pollution stripping, canonical JSON tie-breaking, algebraic law tests, and end-to-end backup-restore verification, eliminated merge-order bugs cleanly. Here is the formal model behind those joins, how each domain's merge rules work, and where the architecture intentionally opts out of lattices.</p>

<h2>1. Why bounded join-semilattices eliminate merge order</h2>

<p>A server-free client store has no central coordinator to serialize writes or arbitrate timestamps. Clocks on phones and laptops drift, and backup files can be imported days or months after export. To guarantee that two replicas converge to the exact same state regardless of delivery order, duplication, or grouping, the merge operator must form a join-semilattice over the state space. Three algebraic laws define that contract:</p>

<ul>
  <li>Commutativity requires that joining state A with state B yields the exact same result as joining B with A. Applying an older backup onto newer local state produces the same state as applying newer local state onto the older backup.</li>
  <li>Associativity requires that joining A and B first, then joining C, equals joining A with the join of B and C. Merging backups from three devices in any parenthesization yields the same result.</li>
  <li>Idempotency requires that joining any state with itself leaves it unchanged, and re-joining an already absorbed backup produces zero further change. Re-importing the same backup file becomes a clean no-op.</li>
</ul>

<p>In distributed systems literature, three primary sources anchor this design. Shapiro, Preguica, Baquero, and Zawirski (2011), in <a href="https://inria.hal.science/inria-00555588v1">INRIA Research Report RR-7506</a> and the companion SSS 2011 paper <a href="https://inria.hal.science/hal-00932836v1">Conflict-Free Replicated Data Types</a>, formalized state-based CRDTs around bounded join-semilattices: if every local update is inflationary with respect to the partial order induced by the join, and replicas exchange state through least-upper-bound joins, the system achieves Strong Eventual Consistency without coordination.</p>

<p>Real application records are rarely a single counter or set. Conway, Marczak, Alvaro, Hellerstein, and Maier (2012), in <a href="https://www2.eecs.berkeley.edu/Pubs/TechRpts/2012/EECS-2012-167.html">Logic and Lattices for Distributed Programming (UCB/EECS-2012-167 / ACM SoCC 2012)</a>, extended CALM monotonicity in BloomL by showing that domain-specific lattices compose cleanly: a map whose values live in a join-semilattice is itself a join-semilattice under key-wise union and value-wise join. Finally, Almeida, Shoker, and Baquero (2016), in <a href="https://arxiv.org/abs/1603.01529">Delta State Replicated Data Types (arXiv:1603.01529)</a>, formalized state-based join convergence while highlighting a practical constraint that hits browser storage directly: full-state payloads must stay compact so serialization and sync stay bounded.</p>

<p>That third point explains why several slices below combine set union with deterministic top-K truncation. If you define a strict total order over deduplicated history entries and retain the top K items, truncation preserves all three semilattice laws: truncating the union of A and B before unioning with C and truncating again produces the exact same top K entries as unioning all three sets first. The state stays bounded in browser storage without sacrificing order independence.</p>

<h2>2. Prototype-pollution defense and canonical tie-breaking</h2>

<p>Because backup JSON files come from disk or clipboard, every merge function treats its inputs as untrusted. Before any domain logic runs, three shared primitives protect both security and determinism: recursive key filtering, deterministic JSON canonicalization, and calendar-valid ISO date parsing.</p>

<p>First, a recursive sanitizer strips prototype-pollution keys (property names targeting object prototypes or constructors) at every nesting level of arrays and plain objects before values enter any join. Second, string comparisons compare UTF-16 code units directly rather than calling locale-aware collation. Locale collation varies across browser builds and operating system settings, which would break cross-device convergence on tie-breaks. Third, a canonical JSON serializer strips unsafe keys and sorts object keys alphabetically before serializing, ensuring that two structurally identical objects with different property insertion orders produce the exact same canonical string.</p>

<p>That canonical string powers a forward-compatible fallback join for unrecognized future fields without reintroducing right-hand overwrite bias. Finite numbers join by maximum, booleans join by logical OR, and any other conflicting pair picks whichever sanitized value has the lexicographically smaller canonical JSON encoding. Because code-unit comparison on canonical JSON is a total order, even unknown future fields obey commutativity, associativity, and idempotency.</p>

<p>Alongside those helpers, strict ISO calendar-day validation checks YYYY-MM-DD strings with both a format pattern and a UTC date round-trip check verifying that the parsed year, month, and day match the input components. A malformed date such as 2026-02-30 fails the round-trip immediately and cannot poison a streak or did-not-finish date comparison.</p>

<h2>3. Walking through all six domain-aware monotonic joins</h2>

<p>Each of the six profile slices composes primitive lattices to match its exact domain semantics. The table below summarizes every slice, its join rules, and its bounding cap:</p>

<table>
  <thead>
    <tr>
      <th>Profile domain</th>
      <th>Domain join rules</th>
      <th>History or size cap</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Theorem-prover sandbox (<a href="/arcade/quasi-puzzler">Quasi-Puzzler</a>)</td>
      <td>Per-preset boolean OR on verified status, minimum on finite non-negative best RAM used, canonical fallback join on extra fields.</td>
      <td>Unbounded preset map</td>
    </tr>
    <tr>
      <td>Watch-run badges, streaks, and runs</td>
      <td>Maximum on schema version, earliest date string per earned badge, latest valid ISO calendar day on streak with maximum days on same-day tie, latest valid ISO day on last did-not-finish date.</td>
      <td>20 newest deduplicated runs</td>
    </tr>
    <tr>
      <td>Watch per-device best splits</td>
      <td>Per-device minimum on positive finite total time in milliseconds, element-wise minimum across the valid positive lap-split prefix.</td>
      <td>5 laps per device</td>
    </tr>
    <tr>
      <td>Watch race leaderboards</td>
      <td>Deduplicate by seed, version, time, and timestamp, partition by version and seed, sort fastest time first with timestamp tie-break.</td>
      <td>Top 5 entries per group</td>
    </tr>
    <tr>
      <td>Roguelike codex and run history</td>
      <td>Maximum on version and per-sponsor progression counters, two-level discovered-item union with canonical tie-break, finished runs supersede continued snapshots.</td>
      <td>10 runs</td>
    </tr>
    <tr>
      <td>Career progression and grades</td>
      <td>Maximum on scalar counters, custom grade order F below D below C below B below A (with null at bottom), per-difficulty bests, title count join, per-seed best run.</td>
      <td>12 runs</td>
    </tr>
  </tbody>
</table>

<h3>Theorem-prover sandbox progress</h3>

<p>Each preset key represents a theorem carrying a verified boolean flag and a best RAM usage score where lower is better. The join unions all safe preset keys, applies logical OR to the verified flag, and takes the minimum across finite non-negative RAM scores. Importing an older backup where a binomial theorem used 6 RAM can never overwrite a local proof that solved it in 3 RAM, while an older backup's verified decidability preset still merges cleanly into the local map.</p>

<h3>Watch-run badges, streaks, and run history</h3>

<p>Five fields move in distinct lattice directions. Earned badge dates keep the earliest non-empty date string so a player never loses their original achievement date. By contrast, the last did-not-finish day keeps the latest valid calendar day. Streak records validate their last active day through the calendar round-trip check, keep the more recent day, and break same-day ties by keeping the higher streak count. Recent run history strips unsafe keys, deduplicates by canonical JSON encoding, sorts descending by day with ascending canonical tie-breaking, and caps the list at 20 runs.</p>

<h3>Per-device best splits and race leaderboards</h3>

<p>Personal bests per watch model must guard against corrupt or incomplete telemetry. Before comparing splits, a prefix filter stops at the first non-positive lap time and caps the valid prefix at 5 laps. Total time takes the minimum over positive finite values, and each lap index takes the element-wise minimum independently. Even merging a single record against an empty object normalizes its split prefix so identity holds strictly.</p>

<p>Race leaderboards validate every entry, deduplicate on the tuple of seed, version, time, and timestamp, and partition entries into groups keyed by version and seed. Groups sort by descending version and ascending seed. Inside each group, entries sort fastest-first with code-unit timestamp tie-breaking, then truncate to the top 5. Partitioning before truncating ensures fast times from one seed never evict the leaderboard of another seed.</p>

<h3>Roguelike codex and finished-over-continued precedence</h3>

<p>The roguelike codex merges schema version by maximum, discovered categories and items by two-level map union with canonical tie-breaking, and per-sponsor progression counters by maximum. The subtle edge case sits in run history. A player can win the campaign, export a backup with a continued-run flag set, and later finish endless mode on the same seed with the continued flag cleared. If both entries survived the union, the codex would show duplicate rows for the same run.</p>

<p>To prevent duplicates while preserving commutativity, the join derives two keys per run: a run-identity key (act, seed, sponsor, stake, and origin) and a same-run key that also includes move count and outcome. It first deduplicates identical same-run keys preferring finished entries over continued ones, then collects the set of all run identities that have a finished record anywhere in the unioned set and drops any continued entry whose identity already has a finished record. Because membership in that finished-identity set depends only on the unioned runs and never on argument order, finished-over-continued precedence stays strictly commutative and associative. Surviving runs sort by descending end date, finished before continued, descending moves, and ascending canonical encoding, capped at 10 runs.</p>

<h3>Career progression and custom grade ordering</h3>

<p>Scalar career counters (version, runs started, runs finished, and best stars) join by maximum. Letter grades cannot use lexicographic string comparison because A sorts before F in ASCII, which is backwards. Instead, an explicit finite total order ranks null below F, D, C, B, and A. Per-difficulty bests join grade with that custom rank and stars with maximum independently. Profile titles take the maximum count and carry the label from the higher count, falling back to code-unit tie-breaking when counts match. Finally, career run history deduplicates by seed using a strict comparator (higher grade rank, then higher stars, then smaller canonical JSON), sorts descending by seed, and caps at 12 runs.</p>

<h2>4. Verifying algebraic laws and backup-restore idempotency</h2>

<p>Writing a clever merge function without testing the semilattice laws is an easy way to ship a subtle associativity bug. For example, a tie-breaker that returns the left argument on equality breaks commutativity, and a history cap applied before deduplication breaks associativity.</p>

<p>Every one of the six slices therefore carries a dedicated algebraic contract suite verifying six properties directly:</p>

<ul>
  <li>Domain monotonicity verifies higher counts, better custom grades, faster positive splits, earliest badge dates, latest did-not-finish dates, and finished runs superseding continued snapshots.</li>
  <li>Commutativity asserts that merging A with B deeply equals merging B with A across divergent states.</li>
  <li>Associativity asserts that grouping merges across three divergent replicas in either parenthesization yields deeply equal output.</li>
  <li>Idempotency asserts that merging any state with itself or re-merging a combined state leaves it unchanged.</li>
  <li>Identity handling verifies that merging any slice with its empty identity element returns the normalized input unchanged.</li>
  <li>Bounded caps and prototype safety verify exact history ceilings (5, 10, 12, and 20) and feed parsed JSON payloads containing prototype and constructor keys at both top-level and nested maps to confirm none survive as own properties.</li>
</ul>

<p>Unit tests on pure functions still leave one gap: the full backup export, serialization, preview, and apply pipeline. An end-to-end integration test seeds older progress across all six slices, exports and serializes a backup, advances local progress on every slice, previews the restore, and applies it. The test asserts that all six slices report changes in the preview, that newer local progress survives alongside additive entries from the older backup, and that previewing the exact same backup a second time reports zero remaining changes. That final zero-diff preview is the operational payoff of idempotency: once an older backup is absorbed, re-importing it produces zero diff and zero unnecessary storage writes.</p>

<h2>5. Knowing when to opt out of lattices</h2>

<p>Join-semilattices are not universal. Trying to force every piece of client state into a monotonic merge produces bugs worse than last-writer-wins. A clean client storage architecture separates state into four explicit classes: profile records (backed up and merged via monotonic joins), active save slots (backed up, never auto-merged), device settings (local only), and device caches (optional backup for ghosts, never synced).</p>

<p>Two explicit non-lattice exceptions sit directly alongside the six monotonic slices. The first opt-out is spendable currency. Currency legitimately decreases when a player spends it on upgrades. Merging a balance by maximum would let an older backup resurrect spent currency on every restore. Spendable profile slices therefore opt out of monotonic joins and require last-writer-wins revision handling instead.</p>

<p>The second opt-out is active mid-run save slots. Two divergent mid-run snapshots hold tightly coupled invariants across health, room index, inventory, pseudo-random generator state, and action logs. Field-wise merging would synthesize an impossible run that never existed. When two save slots differ during a restore, the store refuses to merge them automatically and hands the choice directly to the player.</p>

<h2>6. Honest trade-offs and maintenance cost</h2>

<p>Replacing a two-line object spread with hundreds of lines of domain-specific joins is not free. Every new field added to a profile slice now requires an explicit architectural decision: does it grow upward, shrink downward, union as a set, or legitimately decrease as a spendable resource? Algebraic law tests catch a broken comparator or an order-dependent tie-breaker, yet no automated test can tell you that a newly added field should have been marked spendable instead of joined by maximum.</p>

<p>Bounded history caps also carry a quiet trade-off. Truncating to the top 5, 10, 12, or 20 records keeps browser storage and sync payloads small, aligning with the payload-size discipline motivated by Almeida, Shoker, and Baquero (2016), at the cost of permanently discarding older tail entries once a merge pushes them past the cap. That trade-off is acceptable for recent run logs and leaderboards, whereas permanent achievements (badges, discovered items, and progression tiers) remain uncapped unions so earned milestones never disappear.</p>

<p>For offline-first web applications that want backup and multi-device restore without running a merge server, modeling profile state as explicit join-semilattices pays back its upfront complexity on the very first out-of-order restore. You get deterministic convergence, prototype safety, and verifiable idempotency, while keeping spendable balances and mid-run saves cleanly behind human or revision-based boundaries.</p>

<h2>References</h2>

<ul>
  <li>Shapiro, Preguica, Baquero, and Zawirski (2011), <a href="https://inria.hal.science/inria-00555588v1">INRIA Research Report RR-7506</a> and <a href="https://inria.hal.science/hal-00932836v1">Conflict-Free Replicated Data Types (SSS 2011)</a> (formalizes state-based CRDT convergence via bounded join-semilattices and inflationary updates).</li>
  <li>Conway, Marczak, Alvaro, Hellerstein, and Maier (2012), <a href="https://www2.eecs.berkeley.edu/Pubs/TechRpts/2012/EECS-2012-167.html">Logic and Lattices for Distributed Programming (UCB/EECS-2012-167 / ACM SoCC 2012)</a> (extends CALM monotonicity in BloomL to composable domain-specific lattices).</li>
  <li>Almeida, Shoker, and Baquero (2016), <a href="https://arxiv.org/abs/1603.01529">Delta State Replicated Data Types (arXiv:1603.01529)</a> (formalizes state-based join convergence and motivates bounded state and delta payload representations).</li>
</ul>
`.trim(),
};
