import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-39",
  slug: "quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds",
  title:
    "Quota-Evicting localStorage, Corrupt-Save Quarantine, and Zero-Backend UTC Daily Seeds",
  dek: "How to handle localStorage quota failures without wiping player saves, wrap legacy keys byte-for-byte with corrupt-payload quarantine, and serialize a 32-bit Mulberry32 PRNG stream so seeded and daily runs resume cleanly after a reload.",
  pillar: "field-notes",
  tags: "localstorage, web-storage, quota, lru-eviction, state-persistence, prng, mulberry32, determinism, typescript",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-19T05:00:00.000Z"),
  updated_at: new Date("2026-12-30T19:15:00.000Z"),
  body: `
<p>Client-side persistence usually looks easy on day one. You serialize a JSON object, hand it to browser local storage, and move on to the next feature. Six months later, twelve interactive modules share the same origin, one cache grows too large, a browser throws a quota error mid-save, a hand-edited or truncated string breaks JSON parsing on startup, and reloading a seeded simulation resumes with a fresh random stream instead of the one the user was actually playing.</p>

<p>In my own browser applications, including the interactive cabinets in the <a href="/arcade">browser arcade</a>, those failure modes showed up right next to each other. Every cabinet runs without user accounts or a backend save database, which puts all long-lived state inside one browser origin. Rebuilding the persistence and randomness layers so they cooperate as one system came down to three pieces: a quota-evicting storage adapter that knows which keys are safe to drop, a typed progress store that wraps legacy keys byte-for-byte and quarantines damaged payloads instead of throwing, and a 32-bit serializable pseudorandom number generator (PRNG) paired with pure UTC daily seeds so a saved run carries its exact random state across a browser restart.</p>

<h2>What browser storage specifications actually guarantee</h2>

<p>Before writing defensive storage code, it helps to be clear about what the platform promises and what it leaves to each engine. Section 12.2.1 of the <a href="https://html.spec.whatwg.org/multipage/webstorage.html">WHATWG HTML Living Standard on Web Storage</a> defines setting an item in local storage as a synchronous operation that throws a quota exceeded error when the new value cannot be stored, whether because the origin has hit its quota or because the user has disabled storage for the site. It also specifies that successful mutations dispatch a storage event on other windows sharing the same origin, which is the foundation for multi-tab synchronization.</p>

<p>Beneath Web Storage, the <a href="https://storage.spec.whatwg.org/">WHATWG Storage Standard</a> groups origin data into storage buckets. A local storage bucket starts in best-effort mode rather than persistent mode. Under best-effort storage, the browser retains data while the origin stays under quota and the device has free disk space, and may evict entire origins under global disk pressure using a Least Recently Used policy. The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria">MDN documentation on storage quotas and eviction criteria</a> notes that Web Storage is capped at up to 5 MiB for local storage and 5 MiB for session storage per origin across browsers, and that hitting the limit throws synchronously.</p>

<p>Two practical conclusions follow from those specs. First, local storage is synchronous and small, which makes it ideal for instant UI hydration and risky for unbounded caches. Second, once an origin approaches that 5 MiB ceiling, the browser will reject writes indiscriminately unless your own adapter decides what can be evicted first.</p>

<h2>Quota-evicting localStorage envelopes</h2>

<p>A naive try-catch around storage writes hides quota failures until users complain that their progress vanished. A better wrapper detects quota errors, frees disposable cache entries, and retries the write. Doing that reliably across Chromium, Firefox, and WebKit requires handling more than one error shape: the standard QuotaExceededError name, the legacy Gecko quota error name, both historical DOMException numeric codes (22 and 1014), and a case-insensitive message fallback matching the word quota.</p>

<p>Once a write hits a quota error, the adapter needs a policy for what to delete. Blanket LRU across every key in local storage is dangerous: a user preference or an older save slot that has not been touched in two weeks would get evicted to make room for a fresh cache entry. To separate disposable caches from durable state, the storage adapter wraps managed cache entries in a small JSON envelope carrying the value, a last-accessed timestamp, an optional expiration timestamp, and an explicit expirable flag. Every read refreshes the last-accessed timestamp.</p>

<p>When a write fails with a quota error, recovery runs in two strict stages:</p>

<ol>
  <li>First, prune every envelope whose expiration timestamp has already passed, then retry the target write immediately.</li>
  <li>If the retry still fails, scan storage for envelopes explicitly marked expirable or carrying a positive expiration timestamp, sort those candidates by oldest last-accessed timestamp first, and delete them one by one until the target write succeeds.</li>
</ol>

<p>Anything that is not an expirable envelope is left alone. That includes non-expirable preferences and untagged raw game saves written directly as plain JSON or bare score strings. If a key fails to parse as an envelope, the scanner deliberately skips it rather than treating it as evictable.</p>

<p>There is one subtler bug hiding in almost every storage adapter that keeps an in-memory fallback map. When local storage refuses a write (for instance, because all expirable caches are already gone and the remaining 5 MiB is occupied by durable saves), keeping the rejected value in an in-memory cache makes the current tab believe the write succeeded. Later reads in that tab return the in-memory copy, shadowing what local storage actually holds, until the user refreshes and loses the state. Worse, if a caller checks whether persistence succeeded or expects reads to mirror disk state faithfully, an implicit memory shadow breaks that contract.</p>

<p>Adding an explicit option to disable in-memory retention on raw writes fixes this cleanly. When a caller opts out of in-memory retention, the adapter clears any stale in-memory entry for that key before attempting the write, routes quota failures through expired-first and LRU eviction, and reports failure cleanly without caching the refused value. A thin wrapper exposing the standard storage interface on top of that option gives injectable dependencies native write-or-throw semantics while getting automatic cache eviction for free.</p>

<h2>Byte-compatible progress slices and corrupt-save quarantine</h2>

<p>Quota recovery keeps writes from failing unnecessarily, yet it does not solve schema drift or damaged payloads. Before I centralized browser progress storage, roughly sixty storage keys across a dozen games each had their own parser, and high scores were mirrored in up to three places. One mirror key collided with a boolean feature flag, so recording a new achievement quietly reset the flag.</p>

<p>Before writing a single store abstraction, I split all client state into four explicit classes:</p>

<ul>
  <li>Profile data (trophies, best scores, daily records, earned items, codex history, careers), which is backed up and eligible for cross-device sync.</li>
  <li>Save slots (unfinished roguelike runs, multi-week campaign saves), which are backed up locally and never auto-merged because two diverging saves require a human choice.</li>
  <li>Device settings (audio levels, CRT toggles, reduced-effects flags, tutorial tips seen), which stay on the device because controls and screen ergonomics differ between a phone and a desktop monitor.</li>
  <li>Device caches (run snapshots, ghost replays), which stay local and can be dropped or trimmed under storage pressure.</li>
</ul>

<p>Moving everything into IndexedDB was tempting on paper because IndexedDB scales well past 5 MiB. I kept local storage instead for a concrete UI reason: external-store hydration in React requires a synchronous snapshot read during initial render. With synchronous reads, a component mounts straight into its saved value on the first client pass without loading flickers or asynchronous race conditions between tabs. Because the combined profile and save footprint stays well below 1 MiB, synchronous reads beat IndexedDB's larger ceiling as long as quota eviction guards the shared origin.</p>

<p>The second constraint was zero bulk migration. Returning visitors already had saved data sitting under legacy keys. Rewriting every key into a new monolithic JSON blob would risk losing progress on a partial failure or rollback. Instead, thirty existing keys across twelve games are wrapped byte-for-byte in typed progress slices. Each slice declares its original key, data class, version, empty fallback, self-contained runtime validator, and merge function. Profile slices use join-semilattice merges (commutative, associative, and idempotent: maximum for high scores, minimum for best times, set union for earned items and played dates) so merging two devices in any order converges without erasing progress. Spendable balances opt out and keep last-writer-wins semantics.</p>

<p>What happens when a stored string is truncated, hand-edited in browser developer tools, or fails the slice's runtime validator? Throwing during a read would crash rendering. Silently overwriting the key with the empty fallback would destroy a save that might only have one bad field. Instead, reads stay pure and return a stable empty fallback reference, while write and settle paths quarantine the unreadable payload first.</p>

<p>Notice how the quota layer and the quarantine layer fit together here. Moving the unreadable payload to a side-by-side corrupt backup key runs with in-memory retention disabled, so if local storage is completely full, the store knows the backup copy did not land on disk and refuses to delete the original key. When the quarantine write succeeds, the original key is cleared, the store reads as empty, and a notice emitter raises one clear warning per key per page load (buffering early notices until a UI banner subscribes). The visitor sees one plain message instead of a blank error screen, and the raw damaged text remains inspectable under the quarantine key.</p>

<h2>Serializable 32-bit Mulberry32 streams</h2>

<p>Safe persistence solves only half of mid-run recovery. Imagine a player starts a seeded roguelike run, clears three rooms, closes the tab, and comes back the next morning. Even if the run save survives local storage intact, calling the browser's default unseeded random generator after reload breaks the run's determinism: room drops, enemy patterns, and event rolls diverge from the seed the player started with. Replaying the seed from draw zero is equally awkward because you would have to record and replay every prior draw count.</p>

<p>Standardizing gameplay randomness on a tiny, serializable PRNG solves this cleanly. String seeds hash through 32-bit FNV-1a, and each draw steps a 32-bit Mulberry32 generator. Because Mulberry32 advances by adding a fixed 32-bit odd constant modulo 2^32 and mixing the bits into the output, the entire state of the random stream is a single unsigned 32-bit integer.</p>

<p>Two subtle API details keep that stream predictable across engines. First, every helper method on the session generator (next float, bounded integer, range, probability check, array pick) is bound without relying on object context, so the generator's next function can be passed directly as a callback anywhere an engine expects a plain random source. Second, probability checks always consume exactly one draw even at probability 0 or 1, so branching on edge probabilities never shifts the rest of the stream.</p>

<p>This is where the storage layer and the PRNG layer meet. Unfinished run snapshots validate every field at load time, including confirming that the saved PRNG state is either absent or an integer in the unsigned 32-bit range. Saving a run serializes the current PRNG state as one plain integer in JSON. Loading the run validates that integer and restores the generator straight back to its exact position. If someone corrupts the saved state to a negative number, NaN, or a floating-point value, the slice validator rejects the record, quarantine moves the broken save aside, and the engine never receives an invalid PRNG state.</p>

<p>Two supporting boundaries keep that determinism intact in practice:</p>

<ul>
  <li>Cosmetic RNG isolation keeps visual-only draws (spark particles, screen shake angles, idle pulse phases) completely off the gameplay stream. Rendering views can still use unseeded randomness when painting because they never mutate game state or scores. If a player toggles reduced effects or resizes the viewport, skipping a particle burst does not consume fewer draws from the gameplay generator and never alters enemy spawns or item drops.</li>
  <li>Fresh seed generation avoids unseeded random calls and wall-clock timestamps inside session hooks. Fresh seeds pull 32-bit entropy from Web Crypto (with a counter-based fallback for minimal test runtimes), while URL query seed parameters pass through a strict alphanumeric pattern so malformed links fall back cleanly to a fresh seed instead of polluting URLs or save records.</li>
</ul>

<h2>Zero-backend UTC daily seeds and static enforcement</h2>

<p>Once every simulation accepts a string or numeric seed, shipping a shared daily challenge across multiple games requires zero backend infrastructure, zero scheduled tasks, and zero database tables. A daily seed is simply a pure function of a UTC calendar date (YYYY-MM-DD) and a per-game salt hashed through 32-bit FNV-1a.</p>

<p>Two small details make this pattern hold up in real use. First, older games retain their historical salt prefixes so previously shared daily links continue reproducing the exact same runs. Second, games that accept numeric seeds map the hash into a positive range that never returns zero (since some engines reserve zero for unseeded runs), and daily-run verification checks both today's UTC date and yesterday's so a run started two minutes before midnight UTC still counts when it finishes after midnight. For string-seeded games, embedding the UTC date directly inside a short base-36 tag lets any browser verify both the format and the hash locally without a server lookup. Every browser in the world derives the exact same seed at the exact same UTC boundary.</p>

<p>Determinism conventions decay fast if they rely on code review memory alone. A single stray unseeded random call added during a feature change or by coding agents refactoring a loop will silently break replay parity. Running a static determinism check across session hooks and core simulation modules catches unseeded randomness and wall-clock calls before merge. Legacy call sites that legitimately need wall-clock timers or log timestamps live in an explicit, justified allowlist that warns whenever an entry stops using those APIs so the allowlist only shrinks over time. Paired with deterministic replay tests and storage quarantine tests, the invariant stays verifiable on every pull request.</p>

<h2>Engineering trade-offs worth keeping explicit</h2>

<p>Every choice in this architecture trades away something real, and naming those limits up front saves future debugging time:</p>

<ul>
  <li>Keeping synchronous local storage instead of moving to IndexedDB gives clean first-paint hydration and zero bulk migration for returning visitors, at the cost of living inside the approximate 5 MiB per-origin cap. If save payloads ever grow past roughly 1 MiB (for example, large binary replays or custom maps), IndexedDB becomes the right move for those specific blobs while keeping small profile slices synchronous.</li>
  <li>Restricting quota eviction to explicitly tagged expirable envelopes protects user preferences and legacy raw saves from surprise deletion, at the cost of refusing new writes when the entire quota is filled with durable keys. Disabling in-memory retention on raw writes makes that refusal visible rather than silently shadowing disk state in memory.</li>
  <li>Quarantining unreadable payloads under a side-by-side corrupt backup key prevents accidental data destruction and gives users or developers a way to inspect broken saves, at the cost of temporarily occupying extra origin bytes until cleared. Because the quarantine write itself refuses in-memory shadowing, it never deletes the original key unless the quarantine copy actually persisted.</li>
  <li>Using 32-bit Mulberry32 keeps the serialized stream state down to one unsigned integer in JSON and produces well-spread gameplay rolls, at the cost of having zero cryptographic security and a 2^32 period. It is the right tool for reproducible simulations, procedural levels, and daily seeds, and the wrong tool for tokens, encryption keys, or anti-cheat verification (which belong on Web Crypto or a server).</li>
</ul>

<p>Putting quota-aware storage, byte-compatible slices, corrupt-save quarantine, and serializable 32-bit PRNG streams behind one cohesive contract turned a pile of fragile browser edge cases into predictable, testable behavior. If your app stores meaningful state in the browser without a backend, start by classifying which keys are safe to evict, never let a failed write shadow disk state silently, quarantine bad JSON instead of crashing on load, and make your simulation's random state small enough to travel inside the save file itself. For the adjacent runtime lifecycle work sitting above these sessions, see <a href="/blog/unified-reduced-effects-pause-lifecycles-and-phone-budgets">unified reduced-effects policies, multi-reason pause lifecycles, and phone frame budgets</a>, and for how quiet failures hide behind passing checks, see <a href="/blog/the-cost-of-being-wrong-quietly">the cost of being wrong quietly</a>.</p>
`.trim(),
};
