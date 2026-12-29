import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-98",
  slug: "monotonic-join-semilattices-for-offline-client-state-in-typescript",
  title:
    "Monotonic join-semilattices for offline client state in pure TypeScript",
  dek: "How PR #4570 replaced shallow object-spread merges in lib/arcade/progress/game-slices.ts with six verified join-semilattices, prototype-pollution stripping, canonical stableJson tie-breaking, and explicit non-lattice opt-outs.",
  pillar: "formal-verification",
  tags: "formal-verification, join-semilattice, crdt, typescript, state-merging, offline-first, property-testing, localstorage, prototype-pollution, distributed-systems",
  published: true,
  reading_time_minutes: 15,
  hero_image_url: null,
  created_at: new Date("2026-12-29T12:00:00.000Z"),
  updated_at: new Date("2026-12-29T12:00:00.000Z"),
  body: `
<p>In <a href="/blog/quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds">an earlier field note on browser storage</a>, I covered how the client storage layer survives <code>localStorage</code> quota eviction and quarantines corrupt payloads without throwing. Surviving a write failure solves only half of offline persistence. The harder half shows up the first time a player exports a backup file on Tuesday, plays for three more days on their laptop, and imports Tuesday's backup on Friday to pull in an older achievement from a second device.</p>
<p>Before PR #4570 (commit <code>dce36c429</code>) landed on <code>main</code>, six nested profile slices in <code>lib/arcade/progress/game-slices.ts</code> merged incoming backup data through a two-line helper called <code>mergePlainRecords</code>:</p>

<pre><code class="language-ts">// Before PR #4570 in lib/arcade/progress/game-slices.ts
function mergePlainRecords(a: JsonRecord, b: JsonRecord): JsonRecord {
  return { ...a, ...b };
}</code></pre>

<p>Object spread looks harmless until two states share a top-level key whose value is a nested object or array. Five slices (<code>quasiPuzzlerSandboxSlice</code>, <code>garminBadgesSlice</code>, <code>garminBestSplitsSlice</code>, <code>garminRaceBoardsSlice</code>, and <code>trialAndErrorCodexSlice</code>) passed both arguments straight into <code>mergePlainRecords</code>. A sixth slice, <code>studyDirectorCareerSlice</code>, took <code>Math.max</code> on <code>started</code>, <code>finished</code>, and <code>bestStars</code>, then let <code>{ ...a, ...b }</code> overwrite <code>bestGrade</code>, <code>bests</code>, <code>titles</code>, and <code>history</code> wholesale.</p>
<p>That single spread broke two invariants at once. First, it violated monotonicity: importing an older backup silently replaced newer nested records with older ones. Second, it broke commutativity: <code>merge(local, backup)</code> and <code>merge(backup, local)</code> returned different states whenever both records touched the same key. If two devices synced or restored in opposite orders, they diverged permanently.</p>
<p>PR #4570 replaced <code>mergePlainRecords</code> with 805 lines of domain-aware monotonic join-semilattices across all six slices, backed by recursive prototype-pollution stripping, canonical <code>stableJson</code> tie-breaking, algebraic law tests in <code>__tests__/arcade-game-slices.test.ts</code>, and end-to-end backup-restore verification in <code>__tests__/arcade-backup.test.ts</code>. Here is the formal model behind those joins, how each slice's domain rules work, and where the architecture intentionally opts out of lattices.</p>

<h2>1. Why bounded join-semilattices eliminate merge order</h2>
<p>A server-free client store has no central coordinator to serialize writes or arbitrate timestamps. Clocks on phones and laptops drift, and backup files can be imported days or months after export. To guarantee that two replicas converge to the exact same state regardless of delivery order, duplication, or grouping, the merge operator <code>join(a, b)</code> must form a join-semilattice over the state space. Three algebraic laws define that contract:</p>
<ul>
  <li>Commutativity: <code>join(a, b) = join(b, a)</code>. Applying an older backup onto newer local state yields the same state as applying newer local state onto the older backup.</li>
  <li>Associativity: <code>join(join(a, b), c) = join(a, join(b, c))</code>. Merging backups from three devices in any parenthesization yields the same result.</li>
  <li>Idempotency: <code>join(a, a) = a</code> and <code>join(join(a, b), b) = join(a, b)</code>. Re-importing the same backup file is a clean no-op.</li>
</ul>
<p>In distributed systems literature, three primary sources anchor this design. Shapiro, Preguica, Baquero, and Zawirski (2011), in <a href="https://inria.hal.science/inria-00555588v1">INRIA Research Report RR-7506</a> and the companion SSS 2011 paper <a href="https://inria.hal.science/hal-00932836v1">Conflict-Free Replicated Data Types</a>, formalized state-based CRDTs (CvRDTs) around bounded join-semilattices: if every local update is inflationary with respect to the partial order induced by <code>join</code>, and replicas exchange state through least-upper-bound joins, the system achieves Strong Eventual Consistency without coordination.</p>
<p>Real application records are rarely a single counter or set. Conway, Marczak, Alvaro, Hellerstein, and Maier (2012), in <a href="https://www2.eecs.berkeley.edu/Pubs/TechRpts/2012/EECS-2012-167.html">Logic and Lattices for Distributed Programming (UCB/EECS-2012-167 / ACM SoCC 2012)</a>, extended CALM monotonicity in BloomL by showing that domain-specific lattices compose cleanly: a map whose values live in a join-semilattice is itself a join-semilattice under key-wise union and value-wise join. Finally, Almeida, Shoker, and Baquero (2016), in <a href="https://arxiv.org/abs/1603.01529">Delta State Replicated Data Types (arXiv:1603.01529)</a>, formalized state-based join convergence while highlighting a practical constraint that hits browser storage directly: full-state payloads must stay compact so serialization and sync stay bounded.</p>
<p>That third point explains why several slices below combine set union with deterministic top-K truncation. If you define a strict total order over deduplicated history entries and retain the top <code>K</code> items, truncation preserves all three semilattice laws: <code>topK(topK(A union B) union C)</code> equals <code>topK(A union B union C)</code>. The state stays bounded in <code>localStorage</code> without sacrificing order independence.</p>

<h2>2. Prototype-pollution defense and canonical tie-breaking</h2>
<p>Because backup JSON files come from disk or clipboard, every merge function treats its inputs as untrusted. Before any slice logic runs, shared helpers in <code>lib/arcade/progress/game-slices.ts</code> (lines 87 to 157) establish three primitives: key filtering, deterministic JSON canonicalization, and calendar-valid ISO date parsing.</p>

<pre><code class="language-ts">// lib/arcade/progress/game-slices.ts (lines 87-145)
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKey(key: string): boolean {
  return !UNSAFE_KEYS.has(key);
}

function compareStrings(a: string, b: string): number {
  return a &lt; b ? -1 : a &gt; b ? 1 : 0;
}

function stripUnsafeKeys&lt;T&gt;(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) =&gt; stripUnsafeKeys(item)) as unknown as T;
  }
  if (!isPlainRecord(value)) return value;
  const out: JsonRecord = {};
  for (const [k, v] of Object.entries(value)) {
    if (!isSafeKey(k)) continue;
    out[k] = stripUnsafeKeys(v);
  }
  return out as T;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "undefined";
  }
  if (Array.isArray(value)) {
    return \`[\${value.map((item) =&gt; stableJson(item)).join(",")}]\`;
  }
  const keys = Object.keys(value).filter(isSafeKey).sort(compareStrings);
  const entries = keys.map(
    (k) =&gt; \`\${JSON.stringify(k)}:\${stableJson((value as JsonRecord)[k])}\`
  );
  return \`{\${entries.join(",")}}\`;
}</code></pre>

<p>Two subtle details in those helpers keep the algebra sound. First, <code>compareStrings</code> compares UTF-16 code units directly instead of calling <code>localeCompare</code>. Locale collation varies across browser builds and OS settings, which would break cross-device convergence on tie-breaks. Second, <code>stableJson</code> filters out <code>UNSAFE_KEYS</code> and sorts object keys before serializing. Two structurally identical objects with different property insertion orders produce the exact same canonical string.</p>
<p>That canonical string powers <code>mergeFallbackValue(a, b)</code> (lines 128 to 145), which handles unknown forward-compatible fields without reintroducing right-hand overwrite bias. Finite numbers join with <code>Math.max(a, b)</code>, booleans join with <code>a || b</code>, and any other conflicting pair picks whichever value has the lexicographically smaller <code>stableJson</code> encoding (after passing through <code>stripUnsafeKeys</code>). Because string comparison on <code>stableJson</code> is a total order, even unrecognized future fields obey commutativity, associativity, and idempotency.</p>
<p>Alongside those helpers, <code>isIsoDay(value)</code> (lines 147 to 157) validates <code>YYYY-MM-DD</code> strings with both a regex and a <code>Date.UTC</code> round-trip check (<code>back.getUTCMonth() === month - 1 &amp;&amp; back.getUTCDate() === day</code>). A malformed date such as <code>"2026-02-30"</code> fails the round-trip and cannot poison a streak or DNF comparison.</p>

<h2>3. Walking through all six domain-aware monotonic joins</h2>
<p>Each of the six slices in <code>lib/arcade/progress/game-slices.ts</code> (lines 163 to 864, wired into their slice definitions below line 1064) composes primitive lattices to match its game's exact domain semantics. The table below summarizes every slice, its join rules, and its bounding cap:</p>

<table>
  <thead>
    <tr>
      <th>Slice (<code>localStorage</code> key)</th>
      <th>Join function</th>
      <th>Domain join rules</th>
      <th>History or size cap</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>quasiPuzzlerSandboxSlice</code> (<code>quasi_perfect_puzzler_sandbox_v1</code>)</td>
      <td><code>mergeQuasiPuzzlerSandbox</code></td>
      <td>Per-preset boolean OR on <code>verified</code>, <code>Math.min</code> on finite non-negative <code>bestRamUsed</code>, fallback join on extra fields</td>
      <td>Unbounded preset map</td>
    </tr>
    <tr>
      <td><code>garminBadgesSlice</code> (<code>garmin_badges</code>)</td>
      <td><code>mergeGarminBadges</code></td>
      <td><code>Math.max</code> on <code>v</code>, earliest date string per badge, latest <code>isIsoDay</code> on <code>streak.lastDay</code> with <code>Math.max(days)</code> on tie, latest <code>isIsoDay</code> on <code>lastDnfDay</code></td>
      <td>20 newest deduplicated runs (<code>GARMIN_BADGE_HISTORY_SIZE</code>)</td>
    </tr>
    <tr>
      <td><code>garminBestSplitsSlice</code> (<code>garmin_best_splits</code>)</td>
      <td><code>mergeGarminBestSplits</code></td>
      <td>Per-device <code>Math.min</code> on positive finite <code>totalMs</code>, element-wise <code>Math.min</code> on valid positive split prefix</td>
      <td>5 laps per device (<code>GARMIN_LAPS_PER_RUN</code>)</td>
    </tr>
    <tr>
      <td><code>garminRaceBoardsSlice</code> (<code>garmin_race_boards</code>)</td>
      <td><code>mergeGarminRaceBoards</code></td>
      <td>Deduplicate by <code>(seed, version, timeMs, at)</code>, group by <code>(version, seed)</code>, sort fastest <code>timeMs</code> first with <code>at</code> tie-break</td>
      <td>Top 5 entries per group (<code>GARMIN_RACE_BOARD_SIZE</code>)</td>
    </tr>
    <tr>
      <td><code>trialAndErrorCodexSlice</code> (<code>te:codex</code>)</td>
      <td><code>mergeTrialAndErrorCodex</code></td>
      <td><code>Math.max</code> on <code>version</code> and per-sponsor <code>unlocks</code>, nested <code>discovered</code> union with <code>stableJson</code> tie-break, finished runs supersede <code>continued: true</code></td>
      <td>10 runs (<code>TRIAL_AND_ERROR_HISTORY_LIMIT</code>)</td>
    </tr>
    <tr>
      <td><code>studyDirectorCareerSlice</code> (<code>study_director_career_v1</code>)</td>
      <td><code>mergeStudyDirectorCareer</code></td>
      <td><code>Math.max</code> on counters, custom grade order <code>F &lt; D &lt; C &lt; B &lt; A</code>, per-difficulty bests, profile title count join, per-seed best run</td>
      <td>12 runs (<code>STUDY_DIRECTOR_HISTORY_LIMIT</code>)</td>
    </tr>
  </tbody>
</table>

<h3>Quasi-Perfect Puzzler sandbox (<code>quasiPuzzlerSandboxSlice</code>)</h3>
<p>In <code>mergeSandboxPresetEntry</code> (lines 171 to 188) and <code>mergeQuasiPuzzlerSandbox</code> (lines 190 to 209), each key represents a theorem preset carrying a boolean <code>verified</code> flag and a <code>bestRamUsed</code> score where lower RAM usage is better. The join unions all safe preset keys, sets <code>verified = a.verified === true || b.verified === true</code>, and picks <code>Math.min</code> across finite non-negative <code>bestRamUsed</code> values. Importing an older backup where <code>binomial</code> used 6 RAM can never overwrite a local proof that solved it in 3 RAM, while an older backup's verified <code>decidable</code> preset still merges cleanly into the local map.</p>

<h3>Garmin badges, streaks, and run history (<code>garminBadgesSlice</code>)</h3>
<p><code>mergeGarminBadges</code> (lines 283 to 321) coordinates five fields with distinct lattice directions. Badge earned dates in <code>mergeGarminBadgesMap</code> (lines 213 to 234) keep the earliest non-empty date string (<code>compareStrings(da, db) &lt;= 0 ? da : db</code>) so a player never loses their original achievement date. In contrast, <code>lastDnfDay</code> keeps the latest valid <code>isIsoDay</code>. <code>mergeGarminStreak</code> (lines 262 to 281) validates <code>lastDay</code> through <code>isIsoDay</code>, takes the more recent day, and breaks same-day ties with <code>Math.max(sa.days, sb.days)</code>. Run history in <code>mergeGarminBadgeRuns</code> (lines 236 to 260) strips unsafe keys, deduplicates by <code>stableJson</code>, sorts descending by <code>day</code> with ascending <code>stableJson</code> tie-breaking, and slices to <code>GARMIN_BADGE_HISTORY_SIZE = 20</code>.</p>

<h3>Garmin per-device best splits (<code>garminBestSplitsSlice</code>)</h3>
<p><code>mergeGarminBestSplits</code> (lines 364 to 387) tracks personal bests per watch model. Because zero or negative lap times represent corrupt or incomplete telemetry, <code>validGarminSplitPrefix</code> (lines 325 to 333) stops at the first non-positive entry and caps the prefix at <code>GARMIN_LAPS_PER_RUN = 5</code>. Inside <code>mergeGarminBestsEntry</code> (lines 342 to 362), <code>totalMs</code> takes <code>Math.min</code> over positive finite totals and each lap index takes <code>Math.min</code> independently. Even when a single record merges against an empty object, the helper still normalizes its split prefix so identity holds strictly.</p>

<h3>Garmin race boards (<code>garminRaceBoardsSlice</code>)</h3>
<p><code>mergeGarminRaceBoards</code> (lines 460 to 482) and <code>mergeGarminRaceBoardEntries</code> (lines 418 to 458) handle leaderboard arrays keyed by track and mode. Every entry is validated by <code>parseGarminBoardEntry</code>, deduplicated by <code>seed|version|timeMs|at</code>, and partitioned into groups keyed by <code>version|seed</code>. Groups sort by descending <code>version</code> then ascending <code>seed</code>. Inside each group, entries sort fastest-first by <code>timeMs</code> with <code>compareStrings(x.at, y.at)</code> as a deterministic tie-breaker, then truncate to <code>GARMIN_RACE_BOARD_SIZE = 5</code>. Partitioning before truncating ensures fast times from one seed never evict the leaderboard of another seed.</p>

<h3>Trial &amp; Error codex and finished-over-continued precedence (<code>trialAndErrorCodexSlice</code>)</h3>
<p><code>mergeTrialAndErrorCodex</code> (lines 638 to 669) protects a roguelike codex across four fields: <code>version</code> (joined with <code>Math.max</code>), <code>discovered</code> (two-level category and item union with <code>stableJson</code> tie-breaking in <code>mergeTrialAndErrorDiscovered</code>), <code>unlocks</code> (per-sponsor <code>Math.max</code> in <code>mergeTrialAndErrorUnlocks</code>), and <code>history</code>.</p>
<p>The subtle edge case sits in <code>mergeTrialAndErrorHistory</code> (lines 565 to 636). A player can win the campaign, export a backup with <code>continued: true</code>, and later finish endless mode on the same seed with <code>continued</code> unset. If both entries survived the union, the codex would show duplicate rows for the same run. To prevent that while preserving commutativity, the join computes two keys per run: <code>codexRunIdentityKey</code> (<code>actId|seed|sponsorId|stake|origin</code>) and <code>codexSameRunKey</code> (adding <code>moves</code> and <code>result</code>). It first deduplicates identical run keys preferring finished entries over continued ones, then builds a <code>finishedIdentities</code> set and drops any <code>continued === true</code> entry whose identity already has a finished record:</p>

<pre><code class="language-ts">// lib/arcade/progress/game-slices.ts (lines 596-612)
const finishedIdentities = new Set&lt;string&gt;();
for (const entry of bySameRun.values()) {
  if (entry.continued !== true) {
    finishedIdentities.add(codexRunIdentityKey(entry));
  }
}

const kept: JsonRecord[] = [];
for (const entry of bySameRun.values()) {
  if (
    entry.continued === true &amp;&amp;
    finishedIdentities.has(codexRunIdentityKey(entry))
  ) {
    continue;
  }
  kept.push(entry);
}</code></pre>

<p>Because checking membership in <code>finishedIdentities</code> depends only on the set of unioned runs and never on whether the finished run came from <code>a</code> or <code>b</code>, finished-over-continued precedence stays commutative and associative. The surviving runs sort by descending <code>endedOn</code>, finished before continued, descending <code>moves</code>, and ascending <code>stableJson</code>, capped at <code>TRIAL_AND_ERROR_HISTORY_LIMIT = 10</code>.</p>

<h3>Study Director career and custom grade ordering (<code>studyDirectorCareerSlice</code>)</h3>
<p><code>mergeStudyDirectorCareer</code> (lines 810 to 864) fixes the half-merged career slice. Scalar counters (<code>version</code>, <code>started</code>, <code>finished</code>, <code>bestStars</code>) use <code>Math.max</code>. Grades cannot use lexicographic string comparison because <code>"A" &lt; "F"</code> in ASCII, which is backwards. Instead, <code>STUDY_DIRECTOR_GRADE_ORDER = ["F", "D", "C", "B", "A"]</code> (line 671) defines a finite total order where <code>null</code> sits at the bottom below <code>"F"</code>, queried via <code>studyDirectorGradeRank</code> and <code>betterStudyDirectorGrade</code> (lines 674 to 686).</p>
<p>Per-difficulty <code>bests</code> (<code>mergeStudyDirectorBests</code>, lines 688 to 720) join <code>grade</code> with <code>betterStudyDirectorGrade</code> and <code>stars</code> with <code>Math.max</code> independently. Profile <code>titles</code> (<code>mergeStudyDirectorTitles</code>, lines 722 to 760) take <code>Math.max</code> on <code>count</code> and carry the label from the higher count, falling back to lexicographic tie-breaking when counts match. Finally, <code>mergeStudyDirectorHistory</code> (lines 772 to 808) deduplicates by <code>seed</code> using <code>preferStudyDirectorRun</code> (higher grade rank, then higher stars, then smaller <code>stableJson</code>), sorts descending by <code>seed</code>, and caps at <code>STUDY_DIRECTOR_HISTORY_LIMIT = 12</code>.</p>

<h2>4. Verifying the algebraic laws and backup restore idempotency</h2>
<p>Writing a clever merge function without testing the semilattice laws is an easy way to ship a subtle associativity bug. For example, a tie-breaker that returns <code>a</code> on equality breaks commutativity, and a history cap applied before deduplication breaks associativity.</p>
<p>In <code>__tests__/arcade-game-slices.test.ts</code> (lines 463 to 1143), every one of the six slices has a dedicated suite verifying six properties directly:</p>
<ul>
  <li>Domain monotonicity: higher counts, better grades (<code>F &lt; D &lt; C &lt; B &lt; A</code>, with <code>null</code> below <code>F</code>), faster positive splits, earliest badge dates, latest DNF dates, and finished runs superseding <code>continued: true</code> snapshots.</li>
  <li>Commutativity: <code>slice.merge(a, b)</code> deeply equals <code>slice.merge(b, a)</code>.</li>
  <li>Associativity: <code>slice.merge(slice.merge(a, b), c)</code> deeply equals <code>slice.merge(a, slice.merge(b, c))</code> across three divergent replicas.</li>
  <li>Idempotency: <code>slice.merge(a, a)</code> equals <code>a</code> and <code>slice.merge(ab, ab)</code> equals <code>ab</code>.</li>
  <li>Identity handling: merging with <code>{}</code> (or <code>null</code> for nullable slices) returns the input unchanged.</li>
  <li>Bounded history caps and prototype safety: verifying exact lengths at 5, 10, 12, and 20, and feeding <code>JSON.parse</code> payloads containing <code>__proto__</code>, <code>constructor</code>, and <code>prototype</code> at both top-level and nested maps to confirm <code>Object.prototype.hasOwnProperty.call</code> returns <code>false</code> for all three keys.</li>
</ul>
<p>Unit tests on pure functions still leave one gap: the backup export, serialization, preview, and apply pipeline. In <code>__tests__/arcade-backup.test.ts</code> (lines 822 to 1140), an end-to-end integration test seeds older progress across all six slices, exports and serializes a backup via <code>exportArcadeBackup</code> and <code>serializeArcadeBackup</code>, advances local progress on every slice, and runs <code>previewArcadeBackupRestore</code> followed by <code>applyArcadeBackupRestore</code>. The assertions verify that all six slice IDs appear in <code>preview.profileSliceChanges</code>, that newer local fields survive alongside additive entries from the older backup, and that running <code>previewArcadeBackupRestore</code> a second time with the exact same backup returns <code>secondPreview.hasChanges === false</code>.</p>
<p>That final <code>hasChanges === false</code> assertion is the operational payoff of idempotency. Once an older backup has been absorbed into local state, re-importing it produces zero diff and zero unnecessary writes.</p>

<h2>5. Knowing when to opt out of lattices (ADR 0064)</h2>
<p>Join-semilattices are not universal. Trying to force every piece of client state into a monotonic merge produces bugs that are worse than last-writer-wins. <a href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0064-arcade-progress-store-and-sync-code.md">ADR 0064</a> (lines 73 to 104) draws explicit boundaries by dividing client state into four classes: Profile (backed up and synced via monotonic joins), Save slot (backed up, not synced), Device setting (neither), and Device cache (opt-in backup for ghosts, not synced).</p>
<p>Two explicit non-lattice exceptions live right alongside the six monotonic slices in <code>lib/arcade/progress/game-slices.ts</code>:</p>

<pre><code class="language-ts">// lib/arcade/progress/game-slices.ts (lines 1503-1518)
/** Retro Labyrinth cyberdeck profile and spendable Crypto (\`retro_cyberdeck_profile\`). */
export const retroLabyrinthProfileSlice = defineSlice&lt;JsonRecord | null&gt;({
  id: "retro-labyrinth.profile",
  key: "retro_cyberdeck_profile",
  class: "profile",
  version: 0,
  spendable: true,
  schema: {
    safeParse: (value) =&gt;
      isPlainRecord(value)
        ? { success: true, data: value }
        : { success: false },
  },
  merge: keepLeft,
  empty: () =&gt; null,
});</code></pre>

<p>The first opt-out is spendable currency. <code>retroLabyrinthProfileSlice</code> declares <code>spendable: true</code> and uses <code>merge: keepLeft</code> (lines 866 to 868) instead of a monotonic join. Currency legitimately decreases when a player spends it on upgrades. Merging a balance with <code>Math.max</code> would allow an older backup to resurrect spent currency on every restore. Per ADR 0064, spendable slices require last-writer-wins revision handling rather than additive joins.</p>
<p>The second opt-out is active save slots (<code>class: "save"</code>, such as <code>garminTrainingPlanSlice</code>, <code>trialAndErrorAct1SaveSlice</code>, <code>studyDirectorSaveSlice</code>, <code>pattyDriveThruWeekSaveSlice</code>, and <code>retroLabyrinthRunSaveSlice</code>). Every save slice sets <code>merge: keepLeft</code>. Two divergent mid-run snapshots hold coupled invariants (HP, room index, inventory, PRNG state, and action logs). Field-wise merging would synthesize an impossible run that never existed. When two save slots differ during a restore, the store refuses to merge them automatically and hands the choice to the human player.</p>

<h2>6. Honest trade-offs and maintenance cost</h2>
<p>Replacing a two-line object spread with 805 lines of domain-specific joins is not free. Every new field added to a profile slice now requires an explicit decision: does it grow upward, shrink downward, union as a set, or legitimately decrease as a spendable resource? Algebraic law tests catch a broken comparator or an order-dependent tie-breaker, as ADR 0064 notes, yet no automated test can tell you that a newly added field should have been marked <code>spendable: true</code> instead of joined with <code>Math.max</code>.</p>
<p>Bounded history caps also carry a quiet trade-off. Truncating to the top 5, 10, 12, or 20 records keeps <code>localStorage</code> and sync payloads small, which aligns with the payload-size discipline motivated by Almeida, Shoker, and Baquero (2016), at the cost of permanently discarding older tail entries once a merge pushes them past the cap. That trade-off is acceptable for recent run logs and leaderboards, whereas permanent achievements (<code>badges</code>, <code>discovered</code>, <code>unlocks</code>) remain uncapped unions so earned milestones never disappear.</p>
<p>For offline-first web applications that want backup and multi-device restore without running a merge server, modeling profile state as explicit join-semilattices pays back its upfront code size on the very first out-of-order restore. You get deterministic convergence, prototype safety, and verifiable idempotency, while keeping spendable balances and mid-run saves cleanly behind human or revision-based boundaries.</p>

<h2>References</h2>
<ul>
  <li>Shapiro, Preguica, Baquero, and Zawirski (2011), <a href="https://inria.hal.science/inria-00555588v1">INRIA Research Report RR-7506</a> and <a href="https://inria.hal.science/hal-00932836v1">Conflict-Free Replicated Data Types (SSS 2011)</a>: Formalizes state-based CRDT convergence via bounded join-semilattices and inflationary updates.</li>
  <li>Conway, Marczak, Alvaro, Hellerstein, and Maier (2012), <a href="https://www2.eecs.berkeley.edu/Pubs/TechRpts/2012/EECS-2012-167.html">Logic and Lattices for Distributed Programming (UCB/EECS-2012-167 / ACM SoCC 2012)</a>: Extends CALM monotonicity in BloomL to composable domain-specific lattices.</li>
  <li>Almeida, Shoker, and Baquero (2016), <a href="https://arxiv.org/abs/1603.01529">Delta State Replicated Data Types (arXiv:1603.01529)</a>: Formalizes state-based join convergence and motivates bounded state and delta payload representations.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0064-arcade-progress-store-and-sync-code.md">ADR 0064: Arcade Progress Store and Sync Code</a>: Defines the four client data classes, monotonic profile join contract, spendable currency exception, and save-slot manual conflict boundary.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/commit/dce36c4291f00572d6ba05cf76ce8a648db1714f">PR #4570 / Commit <code>dce36c429</code></a>: Production implementation of all six monotonic join-semilattice slices in <code>lib/arcade/progress/game-slices.ts</code>, algebraic law tests in <code>__tests__/arcade-game-slices.test.ts</code>, and backup-restore verification in <code>__tests__/arcade-backup.test.ts</code>.</li>
</ul>
`,
};
