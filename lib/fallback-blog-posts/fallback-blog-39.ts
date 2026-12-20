import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-39",
  slug: "quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds",
  title:
    "Quota-evicting localStorage, corrupt-save quarantine, and zero-backend UTC daily seeds",
  dek: "How to handle localStorage quota failures without wiping player saves, wrap legacy keys byte-for-byte with corrupt-payload quarantine, and serialize a 32-bit Mulberry32 PRNG stream so seeded and daily runs resume cleanly after a reload.",
  pillar: "field-notes",
  tags: "localstorage, web-storage, quota, lru-eviction, state-persistence, prng, mulberry32, determinism, typescript",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T05:00:00.000Z"),
  updated_at: new Date("2026-12-19T05:00:00.000Z"),
  body: `
<p>Client-side persistence usually looks easy on day one. You serialize a JSON object, hand it to <code>localStorage.setItem</code>, and move on to the next feature. Six months later, twelve interactive modules share the same origin, one cache grows too large, a browser throws <code>QuotaExceededError</code> mid-save, a hand-edited or truncated string breaks <code>JSON.parse</code> on startup, and reloading a seeded simulation resumes with a fresh random stream instead of the one the user was actually playing.</p>
<p>In my own browser applications, those failure modes showed up right next to each other. Every interactive cabinet here runs without user accounts or a backend save database, which puts all long-lived state inside one browser origin. Over two recent passes (PR #4408, commit <code>17b4583a</code>, and PR #4406, commit <code>9baf1d43</code>), I rebuilt the persistence and randomness layers so they cooperate as one system: a quota-evicting storage adapter that knows which keys are safe to drop, a typed progress store that wraps legacy keys byte-for-byte and quarantines damaged payloads instead of throwing, and a 32-bit serializable PRNG paired with pure UTC daily seeds so a saved run carries its exact random state across a browser restart.</p>

<h2>What browser storage specifications actually guarantee</h2>
<p>Before writing defensive storage code, it helps to be clear about what the platform promises and what it leaves to each engine. Section 12.2.1 of the <a href="https://html.spec.whatwg.org/multipage/webstorage.html">WHATWG HTML Living Standard on Web Storage</a> defines <code>Storage.setItem(key, value)</code> as a synchronous operation that throws a <code>QuotaExceededError</code> when the new value cannot be stored, whether because the origin has hit its quota or because the user has disabled storage for the site. It also specifies that successful mutations dispatch a <code>storage</code> event on other windows sharing the same origin, which is the foundation for multi-tab synchronization.</p>
<p>Beneath Web Storage, the <a href="https://storage.spec.whatwg.org/">WHATWG Storage Standard</a> groups origin data into storage buckets. A local storage bucket starts in <code>"best-effort"</code> mode rather than <code>"persistent"</code> mode. Under best-effort storage, the browser retains data while the origin stays under quota and the device has free disk space, and may evict entire origins under global disk pressure using a Least Recently Used policy. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria">MDN documentation on storage quotas and eviction criteria</a> notes that Web Storage is capped at up to 5 MiB for <code>localStorage</code> and 5 MiB for <code>sessionStorage</code> per origin across browsers, and that hitting the limit throws <code>QuotaExceededError</code> inside a synchronous call.</p>
<p>Two practical conclusions follow from those specs. First, <code>localStorage</code> is synchronous and small, which makes it ideal for instant UI hydration and risky for unbounded caches. Second, once an origin approaches that 5 MiB ceiling, the browser will reject writes indiscriminately unless your own adapter decides what can be evicted first.</p>

<h2>Quota-evicting localStorage envelopes</h2>
<p>A naive <code>try { localStorage.setItem(k, v); } catch {}</code> hides quota failures until users complain that their progress vanished. A slightly better wrapper detects quota errors, frees disposable cache entries, and retries the write. Doing that reliably across Chromium, Firefox, and WebKit requires handling more than one error shape.</p>
<p>In <code>lib/safe-storage.ts</code> (PR #4408), <code>isQuotaError</code> inspects the thrown object for the standard name, the legacy Gecko name, both historical <code>DOMException</code> numeric codes, and a case-insensitive message fallback:</p>

<pre><code class="language-typescript">private isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (
    candidate.name === "QuotaExceededError" ||
    candidate.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    candidate.code === 22 ||
    candidate.code === 1014
  ) {
    return true;
  }
  return (
    typeof candidate.message === "string" &amp;&amp; /quota/i.test(candidate.message)
  );
}</code></pre>

<p>Once a write hits a quota error, the adapter needs a policy for what to delete. Blanket LRU across every key in <code>localStorage</code> is dangerous: a user preference or an older save slot that has not been touched in two weeks would get evicted to make room for a fresh cache entry. To separate disposable caches from durable state, <code>safeStorage.setItem</code> wraps managed cache entries in a small JSON envelope carrying <code>value</code>, <code>lastAccessedAt</code>, <code>expiresAt</code>, and <code>isExpirable</code>. Every read refreshes <code>lastAccessedAt</code>.</p>
<p>When either <code>setItem</code> or <code>setRawItem</code> fails with a quota error, <code>handleWriteQuotaFailure</code> runs a strict two-stage recovery:</p>
<ol>
  <li>First, it calls <code>pruneExpired()</code> to remove every envelope whose <code>expiresAt</code> timestamp has already passed, then retries <code>window.localStorage.setItem(key, serializedValue)</code>.</li>
  <li>If the retry still fails, it scans <code>localStorage</code> for envelopes marked <code>isExpirable === true</code> or carrying a positive <code>expiresAt</code>, sorts those candidates by ascending <code>lastAccessedAt</code> (oldest access first), and deletes them one by one until the target write succeeds.</li>
</ol>
<p>Anything that is not an expirable envelope is left alone. That includes non-expirable preferences and untagged raw game saves written directly as plain JSON or bare score strings. If a key fails to parse as an envelope, the catch block deliberately skips it rather than treating it as evictable.</p>

<pre><code class="language-typescript">expirableCandidates.sort((a, b) =&gt; a.lastAccessedAt - b.lastAccessedAt);

for (const candidate of expirableCandidates) {
  try {
    window.localStorage.removeItem(candidate.key);
    this.memoryCache.delete(candidate.key);
    window.localStorage.setItem(key, serializedValue);
    return true;
  } catch {
    // Continue evicting the next oldest expirable key
  }
}</code></pre>

<p>There is one subtler bug hiding in almost every storage adapter that keeps an in-memory fallback map. When <code>localStorage</code> refuses a write (for instance, because all expirable caches are already gone and the remaining 5 MiB is occupied by durable saves), keeping the rejected value in <code>memoryCache</code> makes the current tab believe the write succeeded. Later reads in that tab return the in-memory copy, shadowing what <code>localStorage</code> actually holds, until the user refreshes and loses the state. Worse, if a caller checks whether persistence succeeded or expects reads to mirror disk state faithfully, an implicit memory shadow breaks that contract.</p>
<p>Adding <code>RawWriteOptions.retainInMemory?: boolean</code> to <code>setRawItem</code> fixes this cleanly. When a caller passes <code>{ retainInMemory: false }</code>, the adapter deletes any stale in-memory entry for that key before attempting the write, routes quota failures through <code>handleWriteQuotaFailure</code>, and returns <code>false</code> without caching the refused value or spamming warning logs. On top of that option sits <code>safeRawStorage</code>, a drop-in <code>Pick&lt;Storage, "getItem" | "setItem" | "removeItem"&gt;</code> object whose <code>setItem</code> passes <code>{ retainInMemory: false }</code> and throws if persistence fails, matching native <code>Storage.setItem</code> semantics for injectable dependencies while still getting expired-first and LRU quota recovery for free.</p>

<h2>Byte-compatible progress slices and corrupt-save quarantine</h2>
<p>Quota recovery keeps writes from failing unnecessarily, but it does not solve schema drift or damaged payloads. Before I centralized arcade storage, roughly sixty <code>localStorage</code> keys across a dozen games each had their own parser, and high scores were mirrored in up to three places. One mirror key collided with a boolean feature flag, so recording a new achievement quietly reset the flag.</p>
<p>In <a href="https://github.com/fderuiter/deruiter.dev/blob/main/adr/0064-arcade-progress-store-and-sync-code.md">ADR 0064</a>, I split all client state into four explicit classes before writing any store code:</p>
<ul>
  <li>Profile data (trophies, best scores, daily records, earned items, codex history, careers), which is backed up and eligible for cross-device sync.</li>
  <li>Save slots (unfinished roguelike runs, multi-week campaign saves), which are backed up locally and never auto-merged because two diverging saves require a human choice.</li>
  <li>Device settings (audio levels, CRT toggles, reduced-effects flags, tutorial tips seen), which stay on the device because controls and screen ergonomics differ between a phone and a desktop monitor.</li>
  <li>Device caches (run snapshots, ghost replays), which stay local and can be dropped or trimmed under storage pressure.</li>
</ul>
<p>Moving everything into IndexedDB was tempting on paper because IndexedDB scales well past 5 MiB. I kept <code>localStorage</code> instead for a concrete React reason: <code>useSyncExternalStore</code> requires a synchronous <code>getSnapshot</code> function during render and hydration. With synchronous reads, a component mounts straight into its saved value on the first client pass without loading flickers or asynchronous race conditions between tabs. Because our total profile and save footprint stays well below 1 MiB, synchronous reads beat IndexedDB's larger ceiling as long as quota eviction guards the shared origin.</p>
<p>The second constraint was zero bulk migration. Returning visitors already had saved data sitting under legacy keys. Rewriting every key into a new monolithic JSON blob would risk losing progress on a partial failure or rollback. Instead, <code>lib/arcade/progress/game-slices.ts</code> and <code>lib/arcade/progress/catalog.ts</code> wrap 30 existing keys byte-for-byte across 12 cataloged games. Each slice declares its original key, data class, version, empty fallback, self-contained runtime validator, and merge function. Profile slices use join-semilattice merges (commutative, associative, and idempotent: <code>Math.max</code> for high scores, <code>Math.min</code> for best times, set union for earned items and played dates) so merging two devices in any order converges without erasing progress. Spendable balances opt out with <code>spendable: true</code> and keep last-writer-wins semantics.</p>
<p>What happens when a stored string is truncated, hand-edited in DevTools, or fails the slice's runtime validator? Throwing inside <code>get()</code> would crash React during render. Silently overwriting the key with the empty fallback would destroy a save that might only have one bad field. In <code>lib/arcade/progress/store.ts</code>, reads remain pure (returning the constant <code>fallback</code> reference so <code>useSyncExternalStore</code> snapshot identity stays stable), while <code>settle()</code> and <code>set()</code> run <code>setAsideCorrupt()</code> before any write:</p>

<pre><code class="language-typescript">export const ARCADE_CORRUPT_SUFFIX = ":corrupt";

function setAsideCorrupt(): void {
  const raw = readRaw(key);
  if (raw === null || parseCached(raw).ok) return;
  const corruptKey = \`\${key}\${ARCADE_CORRUPT_SUFFIX}\`;
  let kept = false;
  try {
    kept = safeSetRawItem(corruptKey, raw, { retainInMemory: false });
    if (kept) safeRemoveItem(key);
  } catch {
    kept = false;
  }
  logger.warn(
    \`Arcade progress: the stored value of "\${key}" could not be read and reads as empty.\`
  );
  announceCorrupt({ key, corruptKey: kept ? corruptKey : null });
}</code></pre>

<p>Notice how the two layers fit together here. Moving the unreadable payload to <code>&lt;key&gt;:corrupt</code> calls <code>safeSetRawItem</code> with <code>{ retainInMemory: false }</code>, so if <code>localStorage</code> is completely full, the code knows the backup copy did not land on disk and does not delete the original key. When the quarantine write succeeds, the original key is cleared, the store reads as empty, and <code>announceCorrupt</code> emits one notice per key per page load (buffering early notices until a UI listener subscribes via <code>onArcadeProgressNotice</code>). The player gets one clear message instead of a blank error screen, and the raw damaged text remains inspectable under <code>&lt;key&gt;:corrupt</code>.</p>

<h2>Serializable 32-bit Mulberry32 streams</h2>
<p>Safe persistence solves only half of mid-run recovery. Imagine a player starts a seeded roguelike run, clears three rooms, closes the tab, and comes back the next morning. Even if the run save survives <code>localStorage</code> intact, calling <code>Math.random()</code> after reload breaks the run's determinism: room drops, enemy patterns, and event rolls diverge from the seed the player started with. Replaying the seed from draw zero is equally awkward because you would have to record and replay every prior draw count.</p>
<p>In PR #4406 (commit <code>9baf1d43</code>), I standardized gameplay randomness on a tiny, serializable PRNG in <code>lib/utils/prng.ts</code> and <code>lib/arcade/rng.ts</code>. String seeds hash through 32-bit FNV-1a (<code>fnv1a</code>), and each draw steps a 32-bit Mulberry32 generator (<code>mulberry32</code>). Because Mulberry32 advances by adding a fixed 32-bit odd constant (<code>0x6d2b79f5</code>) modulo 2^32 and mixing the bits into the output, the entire state of the random stream is one unsigned 32-bit integer.</p>

<pre><code class="language-typescript">export function isRngState(value: unknown): value is number {
  return (
    typeof value === "number" &amp;&amp;
    Number.isInteger(value) &amp;&amp;
    value &gt;= 0 &amp;&amp;
    value &lt; 0x100000000
  );
}

export function createRng(seed: RngSeed): SessionRng {
  let state = rngStateFromSeed(seed);

  const next = (): number =&gt; {
    const value = mulberry32(state);
    state = (state + 0x6d2b79f5) &gt;&gt;&gt; 0;
    return value / 0x100000000;
  };

  const getState = (): number =&gt; state;

  const setState = (nextState: number): void =&gt; {
    if (!isRngState(nextState)) {
      throw new RangeError(
        \`rng state must be an integer in [0, 2^32), got \${nextState}\`
      );
    }
    state = nextState;
  };

  return { next, int, range, chance, pick, getState, setState };
}</code></pre>

<p>Every method on <code>SessionRng</code> is bound without <code>this</code>, so <code>rng.next</code> can be passed directly as a callback wherever an engine expects a <code>() =&gt; number</code> random source. And <code>chance(probability)</code> always consumes exactly one draw (even at <code>0</code> or <code>1</code>), so branching on edge probabilities never shifts the rest of the stream.</p>
<p>This is where the storage layer and the PRNG layer meet. In <code>lib/arcade/progress/game-slices.ts</code>, <code>retroLabyrinthRunSaveSlice</code> (stored under <code>retro_labyrinth_run_v1</code> with <code>retainInMemory: false</code>) validates every field of an unfinished run snapshot, including <code>value.rngState === undefined || isRngState(value.rngState)</code>. Saving a run serializes <code>rng.getState()</code> as one plain integer in the JSON snapshot. Loading the run validates that integer with <code>isRngState</code> and calls <code>rng.setState(saved.rngState)</code>. If someone corrupts <code>rngState</code> in DevTools to <code>-1</code>, <code>NaN</code>, or a float, the slice validator rejects the record, <code>setAsideCorrupt()</code> quarantines the broken save under <code>retro_labyrinth_run_v1:corrupt</code>, and the engine never receives an invalid PRNG state.</p>
<p>Two supporting boundaries keep that determinism intact in practice:</p>
<ul>
  <li>Cosmetic RNG isolation keeps visual-only draws (spark particles, screen shake angles, idle pulse phases) completely off the gameplay stream. Views can still call <code>Math.random()</code> when painting because they never mutate game state or scores. If a player toggles reduced effects or resizes the viewport, skipping a particle burst does not consume fewer draws from <code>session.rng</code> and never alters enemy spawns or item drops.</li>
  <li>Fresh seed generation avoids <code>Math.random()</code> and <code>Date.now()</code> inside session hooks. <code>createFreshSeed(prefix)</code> and <code>createFreshNumericSeed()</code> pull 32-bit entropy from <code>globalThis.crypto.getRandomValues</code> (with a counter-based Mulberry32 fallback for minimal test runtimes), while <code>readSeedFromUrl(search)</code> parses <code>?seed=</code> through a strict <code>/^[\\w-]{1,40}$/</code> pattern so malformed query strings fall back cleanly to a fresh seed instead of polluting URLs or save records.</li>
</ul>

<h2>Zero-backend UTC daily seeds and static enforcement</h2>
<p>Once every game engine accepts a string or numeric seed, shipping a shared daily challenge across seven games requires zero backend infrastructure, zero cron jobs, and zero database tables. In <code>lib/arcade/daily.ts</code>, a daily seed is a pure function of a UTC calendar date (<code>YYYY-MM-DD</code>) and a per-game salt:</p>

<pre><code class="language-typescript">export function arcadeDailyKey(date: string, game: ArcadeDailyGameId): string {
  assertDate(date);
  switch (game) {
    case "trial-and-error":
      return \`daily-protocol:\${date}\`;
    case "for-better-or-bulk":
      return \`for-better-or-bulk:\${date}\`;
    default:
      return \`arcade-daily:\${game}:\${date}\`;
  }
}

export function arcadeDailySeed(date: string, game: ArcadeDailyGameId): number {
  return fnv1a(arcadeDailyKey(date, game));
}

export function arcadeDailyTag(date: string, game: ArcadeDailyGameId): string {
  return \`daily-\${date}-\${arcadeDailySeed(date, game).toString(36)}\`;
}</code></pre>

<p>Two small details make this pattern hold up in real use. First, two older games kept their historical salt prefixes (<code>daily-protocol:\${date}</code> and <code>for-better-or-bulk:\${date}</code>) so previously shared daily links continue reproducing the exact same runs. Second, games that take numeric seeds map the hash through <code>(arcadeDailySeed(date, game) % ARCADE_DAILY_MAX_SEED) + 1</code> (never returning <code>0</code>, which some engines reserve for unseeded runs), and <code>arcadeDailyDateOfNumber</code> checks both today's UTC date and yesterday's so a run started two minutes before midnight UTC still counts when it finishes after midnight. For string-seeded games, <code>arcadeDailyTag</code> embeds the date directly inside the tag (for example <code>daily-2026-10-14-1x9k2a</code>), so <code>parseArcadeDailyTag</code> can verify both the format and the hash locally without any server lookup. Across all seven onboarded games in <code>ARCADE_DAILY_GAME_IDS</code>, every browser in the world derives the same seed at the same UTC boundary and links to it via <code>arcadeDailyHref</code>.</p>
<p>Determinism conventions decay fast if they rely on code review memory alone. A single stray <code>Math.random()</code> added during a feature change or by coding agents refactoring a loop will silently break replay parity. To catch regressions before merge, <code>lib/dx/doctor.ts</code> runs <code>checkSessionDeterminism</code> across every <code>use*Session*</code> hook, engine module, and explicit entry in <code>SESSION_OWNED_MODULES</code> (<code>lib/clinical-trial-chaos/scenarios.ts</code>, <code>lib/dungeon/ai.ts</code>, <code>lib/dungeon/hacking.ts</code>, and <code>lib/dungeon/weapons.ts</code>). Legacy call sites that still need <code>Date.now()</code> for wall-clock timers or log timestamps live in <code>SESSION_DETERMINISM_ALLOWLIST</code> with a one-line justification, and the check warns if an allowlisted file stops calling those APIs so the list only shrinks over time. Paired with deterministic replay tests in <code>__tests__/arcade-engine-determinism.test.ts</code> and storage tests in <code>__tests__/safe-storage.test.ts</code> and <code>__tests__/arcade-progress.test.tsx</code>, the invariant stays verifiable on every pull request.</p>

<h2>Engineering trade-offs worth keeping explicit</h2>
<p>Every choice in this architecture trades away something real, and naming those limits up front saves future debugging time:</p>
<ul>
  <li>Keeping synchronous <code>localStorage</code> instead of moving to IndexedDB gives clean <code>useSyncExternalStore</code> hydration and zero bulk migration for returning players, at the cost of living inside the approximate 5 MiB per-origin cap. If save payloads ever grow past roughly 1 MiB (for example, large binary replays or custom maps), IndexedDB becomes the right move for those specific blobs while keeping small profile slices synchronous.</li>
  <li>Restricting quota eviction to explicitly tagged expirable envelopes protects user preferences and legacy raw saves from surprise deletion, at the cost of refusing new writes when the entire quota is filled with durable keys. Passing <code>retainInMemory: false</code> makes that refusal visible rather than silently shadowing disk state in memory.</li>
  <li>Quarantining unreadable payloads under <code>&lt;key&gt;:corrupt</code> prevents accidental data destruction and gives users or developers a way to inspect broken saves, at the cost of temporarily occupying extra origin bytes until cleared. Because the quarantine write itself runs with <code>retainInMemory: false</code>, it never deletes the original key unless the quarantine copy actually persisted.</li>
  <li>Using 32-bit Mulberry32 keeps the serialized stream state down to one unsigned integer in JSON and produces well-spread gameplay rolls, at the cost of having zero cryptographic security and a 2^32 period. It is the right tool for reproducible simulations, procedural levels, and daily seeds, and the wrong tool for tokens, encryption keys, or anti-cheat verification (which belong on Web Crypto or a server).</li>
</ul>
<p>Putting quota-aware storage, byte-compatible slices, corrupt-save quarantine, and serializable 32-bit PRNG streams behind one cohesive contract turned a pile of fragile browser edge cases into predictable, testable behavior. If your app stores meaningful state in the browser without a backend, start by classifying which keys are safe to evict, never let a failed write shadow disk state silently, quarantine bad JSON instead of crashing on load, and make your simulation's random state small enough to travel inside the save file itself. For the adjacent runtime lifecycle work sitting above these sessions, see <a href="/blog/unified-reduced-effects-pause-lifecycles-and-phone-budgets">unified reduced-effects policies, multi-reason pause lifecycles, and phone frame budgets</a>, and for how quiet failures hide behind passing checks, see <a href="/blog/the-cost-of-being-wrong-quietly">the cost of being wrong quietly</a>.</p>
`.trim(),
};
