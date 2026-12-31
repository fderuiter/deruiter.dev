import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-69",
  slug: "indexeddb-study-baselines-coalesced-undo-and-memoized-trees",
  title:
    "Moving Versioned Study Baselines to IndexedDB, Coalescing Typing Undo, and Memoizing a 72,824-Node Navigation Tree",
  dek: "How pre-fix stress benchmarks exposed localStorage baseline refusals and 640 ms typing stalls in Case Report Form Studio, why versioned snapshots moved to IndexedDB while arcade saves stayed in localStorage, and how 500 ms merge-keyed undo transactions and targeted memoization comparators isolate large navigation trees.",
  pillar: "field-notes",
  tags: "field-notes, indexeddb, storage-quota, undo-history, react-memo, performance, typescript, browser-storage",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-21T21:00:00.000Z"),
  updated_at: new Date("2026-12-31T04:00:00.000Z"),
  body: `
<p>Browser storage limits and React re-render costs usually look like separate engineering problems until a large interactive document hits both on the same screen. Moving multi-megabyte versioned study baselines out of synchronous localStorage into per-record IndexedDB storage, coalescing rapid typing into single undo steps across a 500 ms idle window, and isolating a 72,824-node navigation sidebar behind a narrow structural memoization comparator eliminated both quota refusals and main-thread typing stalls in <a href="/crf">Case Report Form Studio (/crf)</a>.</p>

<p>In Case Report Form Studio, a clinical study protocol carries visits, epochs, arms, forms, sections, fields, and validation rules inside one client-side state tree. Small demo studies feel instant. Once we ran our workload capacity benchmarks across three study sizes (small, typical, and stress), two concrete ceilings showed up immediately in the measurements.</p>

<p>First, baseline persistence hit the browser's localStorage ceiling. The studio allows up to 50 immutable baseline snapshots per study, and each record stores a full copy of the protocol alongside the active working draft. On our Chromium benchmark machine, the draft and each baseline record measured 31 KiB for the small workload, 257 KiB for the typical workload, and 1,178 KiB for the stress workload, while the largest single localStorage value the browser accepted was 5,242,865 characters. Writes beyond 18 typical baselines or 3 stress baselines failed with a quota exceeded error. The working draft stayed intact, yet the author hit a hard cap long before reaching 50 snapshots.</p>

<p>Second, editing a single field label stalled the main thread as the study grew. The longest input event while typing a label rose from 96 ms on the small workload to 216 ms on the typical workload and 640 ms on the stress workload, and selecting a field on the stress study triggered a 565 ms long task. The underlying protocol engine update took under 1 ms. Almost all of the main-thread cost went to React reconciliation and layout inside the left navigation sidebar: on the stress workload, the study navigation spine held 72,824 of the page's 79,947 DOM nodes (91%) because it rendered every visit-form assignment (1,408 assignments). Every keystroke committed a new study object into the undo stack and forced that entire navigation tree to reconcile. I am citing only the pre-fix benchmark measurements and verification tests here rather than inventing unmeasured post-fix latency numbers.</p>

<h2>1. Why arcade saves stayed in localStorage while baselines moved to IndexedDB</h2>

<p>In an earlier field note, <a href="/blog/quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds">Quota-evicting localStorage, corrupt-save quarantine, and zero-backend UTC daily seeds</a>, I explained why I deliberately kept browser <a href="/arcade">/arcade</a> progress in synchronous localStorage. That decision still holds for the arcade because React external store subscriptions expect a synchronous snapshot read during initial client render and hydration. The combined footprint of 30 arcade save slices stays well below 1 MiB, so synchronous reads beat IndexedDB's larger ceiling as long as expirable caches are evicted first when the origin fills up.</p>

<p>Study baselines have the opposite access profile. They are versioned archival snapshots that the author opens explicitly in the Baseline Manager, compares against the active draft, or restores on demand. Nothing in the initial render path needs synchronous access to 50 multi-megabyte protocol copies. At 1,178 KiB per stress baseline, 50 snapshots need roughly 58 MiB of storage before overhead, which is more than ten times what a 5 MiB localStorage origin bucket can hold. Keeping baselines in localStorage also puts every snapshot in direct competition with the active working draft on the same synchronous quota.</p>

<p>Splitting persistence by access pattern gives each workload the right browser primitive. Small, render-critical state stays synchronous in localStorage behind quota-aware adapters, while large, versioned, asynchronously loaded snapshots move to IndexedDB.</p>

<h2>2. What the W3C IndexedDB and WHATWG Storage specs actually guarantee</h2>

<p>Before building an IndexedDB layer that claims to handle quota failures cleanly, it helps to check the exact contract in the browser platform specifications.</p>

<p>Section 2.7 of the <a href="https://www.w3.org/TR/IndexedDB-3/">W3C Indexed Database API 3.0</a> specification defines transactions as atomic units of work. Every read or write runs inside a transaction tied to a set of object stores, and if any request inside a transaction fails without its error event being canceled, the browser aborts the entire transaction and rolls back all mutations made inside it. Section 3 of the same specification defines QuotaExceededError as the standard DOM exception surfaced when a mutation cannot be persisted because the storage quota has been exceeded. In practice, depending on the browser engine and timing, a quota failure can surface either on an individual request error or on the transaction abort error, so callers need to inspect both.</p>

<p>Beneath IndexedDB, Section 8 of the <a href="https://storage.spec.whatwg.org/">WHATWG Storage Standard</a> defines the StorageManager estimation interface. Requesting a storage estimate returns a promise resolving to approximate usage and quota byte counts for the origin. Those figures are intentionally coarse to avoid leaking exact disk state, and they describe a bucket that defaults to best-effort mode rather than persistent mode. Under best-effort storage, the user agent can evict an entire origin's data under disk pressure without prompting the user, whereas persistent buckets require explicit permission and are only cleared by user action. Treating storage estimates as advisory capacity telemetry while still handling quota errors on every write keeps the application honest about browser reality.</p>

<h2>3. IndexedDB baseline storage, legacy migration, and typed quota results</h2>

<p>The rebuilt baseline store keeps its IndexedDB schema intentionally minimal: one database at schema version 1, containing one object store keyed by baseline identifier, capped at 50 snapshots per study. Storing one record per baseline keyed by identifier means saving a new snapshot writes only that snapshot instead of re-serializing all 50 snapshots into one giant JSON string on every save.</p>

<p>Each write pairs inserting the new record and pruning any oldest records beyond the 50-snapshot cap inside a single read-write transaction. Two small details keep that transaction reliable across engines:</p>

<ul>
  <li>Individual put and delete error handlers record the request error without canceling event propagation, allowing the W3C Section 2.7 abort rule to roll back the entire transaction on failure while preserving the request error so the error mapper can classify quota exhaustion accurately even when the transaction-level error is null.</li>
  <li>The write promise resolves only when the transaction completes rather than when the individual put request succeeds, guaranteeing the snapshot reached durable storage before the user interface reports a saved state.</li>
</ul>

<p>Existing authors already had baselines sitting in legacy localStorage. Rather than dropping those records or risking partial loss during an upgrade, the store runs an idempotent one-time migration when the database opens. Ordering is everything here:</p>

<ol>
  <li>Read the legacy localStorage payload. If it is absent, return immediately.</li>
  <li>If the legacy JSON is corrupt or does not parse as an array, copy the raw text into a separate corrupt-backup key before clearing the primary legacy key so nothing is silently discarded.</li>
  <li>Filter valid baseline records, deduplicate against any snapshots already in IndexedDB by both identifier and case-insensitive version tag, and apply the 50-record cap.</li>
  <li>Write the migrated batch inside one atomic IndexedDB transaction.</li>
  <li>Remove the legacy localStorage key only after the IndexedDB transaction commits successfully. If the browser closes mid-migration, the next open deduplicates safely, and the migration never reads or touches the active working draft key.</li>
</ol>

<p>For environments where IndexedDB is unavailable, blocked, or throws on open (such as restricted private browsing contexts or headless runners without IndexedDB), every asynchronous entry point falls back to a safe localStorage adapter. Both backends recognize standard and legacy browser quota exceptions (including QuotaExceededError, legacy Firefox quota errors, error codes 22 and 1014, and quota message patterns) and map failures onto explicit discriminated result states rather than untyped booleans or generic strings:</p>

<table>
  <thead>
    <tr>
      <th>Operation</th>
      <th>Explicit result states</th>
      <th>User-facing recovery behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Single baseline save</td>
      <td>Saved, quota exceeded, unavailable, validation error, or error.</td>
      <td>On quota exceeded, surfaces an actionable alert advising the author to export baselines, download the study JSON, or remove older snapshots.</td>
    </tr>
    <tr>
      <td>Baseline bundle import</td>
      <td>Imported, partial quota, unavailable, or error (with exact imported, skipped, and failed counts).</td>
      <td>Writes imported baselines one record at a time so filling storage mid-import reports partial progress honestly instead of claiming total success or total failure.</td>
    </tr>
    <tr>
      <td>Storage headroom summary</td>
      <td>Active backend, stored count, 50-record cap, serialized byte estimate, and optional browser quota estimate.</td>
      <td>Displays current usage headroom in the Baseline Manager before a write hits the ceiling.</td>
    </tr>
  </tbody>
</table>

<p>All of these paths are verified across 15 automated test scenarios covering per-record IndexedDB CRUD and 50-record cap pruning, idempotent legacy migration, corrupt legacy JSON backup, fallback storage when IndexedDB is unavailable, single-save quota exhaustion, batch import partial quota reporting, and Baseline Manager quota alert banners.</p>

<h2>4. Coalescing rapid typing into one undo step with a 500 ms idle window</h2>

<p>Solving baseline storage capacity still left the editing bottleneck on large studies. In the pre-fix editor, typing a 30-character field label pushed 30 separate snapshots onto the undo stack. That created two problems at once: hitting Undo stepped back one character at a time instead of reversing the edit, and keeping 30 full protocol references in history evicted earlier structural edits from the 50-entry history cap.</p>

<p>Updating the shared undo-history hook to support merge-keyed coalescing over a 500 ms idle window fixed both problems with a small state machine. The reducer tracks two extra fields alongside past, present, and future: the active merge key and the timestamp of the last merged commit. The first keystroke tagged with a field-specific merge key pushes the pre-edit state onto the past stack, updates the present state, and opens an active transaction keyed to that field. Every subsequent keystroke carrying the same merge key within 500 ms updates the present state in place and refreshes the timestamp without growing the past stack.</p>

<p>Just as important as coalescing is knowing when to close the transaction. Leaving a merge window open across unrelated actions would silently swallow distinct edits into one undo step. Five explicit boundaries close the active transaction:</p>

<ol>
  <li>Idle expiration: once more than 500 ms elapses since the last merged commit, the next commit pushes a fresh snapshot onto the past stack.</li>
  <li>Explicit transaction close: blurring an input or shifting focus dispatches a close-transaction action that clears both the active merge key and the timestamp immediately.</li>
  <li>Different merge key: switching from editing a field's label to editing its description fails the active-key match and starts a new undo entry immediately.</li>
  <li>Non-coalesced structural commit: structural edits such as adding a field, deleting a form, or assigning a visit omit a merge key, pushing a snapshot and resetting the active merge state.</li>
  <li>Undo, redo, or reset: all three actions clear the active merge key and timestamp so resuming typing after an undo always starts a clean entry.</li>
</ol>

<p>Fake-timer unit tests lock down both halves of that contract: firing 30 sequential commits spaced 50 ms apart under the same merge key leaves only the single initial state in the past stack so one undo restores it completely, and a second test exercises all five boundary resets in sequence.</p>

<h2>5. Stopping 72,824-node re-renders with targeted sidebar memoization</h2>

<p>Coalescing undo history fixes the history stack, yet typing still produces a new immutable study protocol root object on every committed update. In React, passing a fresh study object prop to the left navigation sidebar triggers a full reconciliation of the sidebar even when nothing displayed inside the navigation tree changed. On the stress study, that meant reconciling 72,824 DOM nodes just because the author edited a field's prompt text or help note in the center canvas.</p>

<p>A default shallow memoization wrapper does nothing here because the root study object reference changes on every edit. Wrapping the navigation spine with a custom structural comparator solves it by inspecting only the narrow slice of the study protocol that the sidebar actually renders: study arms, epochs (identifier, name, sequence number, and type), visits (identifier, name, epoch, target day, windows, and assigned form identifiers), and forms (identifier, name, domain, and total field count across sections).</p>

<p>That comparator stays fast on large studies because immutable updates preserve referential identity on every untouched array and form object. When an author edits a field label, data type, codelist option, or validation rule inside one form, every untouched form short-circuits by reference equality in constant time. For the single modified form, its identifier, name, domain, and total field count remain identical, so the comparator returns equal. Paired with stable callback references from the parent editor, React skips reconciling the entire 72,824-node sidebar during in-form editing.</p>

<p>Adding or deleting a field changes the form's field count, renaming a form changes its name, and reassigning a form to a visit changes the visit's assigned form list, so every mutation that actually changes what the sidebar displays still invalidates the memo and re-renders accurately.</p>

<h2>6. Honest boundaries and trade-offs</h2>

<p>None of these three patterns is free, and each introduces maintenance constraints you have to respect once it ships.</p>

<p>First, IndexedDB solves the 5 MiB localStorage wall while still living inside a best-effort browser storage bucket under the WHATWG Storage Standard. Unless the origin requests and receives persistent storage permission, the browser can still evict the database under global disk pressure, and private browsing modes may cap or block IndexedDB outright. That is why the Baseline Manager still exposes JSON export and why the fallback adapter and explicit quota alert banners remain necessary.</p>

<p>Second, moving baselines to IndexedDB introduces asynchronous lifecycle complexity that synchronous localStorage never had. Components opening the Baseline Manager must handle loading states, guard against state updates after unmount, and close database handles cleanly in teardown blocks so schema upgrades in another tab do not stall on blocked events. That extra lifecycle code is worth paying for multi-megabyte versioned snapshots and not worth paying for tiny UI preferences or arcade save slices.</p>

<p>Third, merge-keyed undo coalescing depends on caller discipline. The history reducer can close a transaction automatically on idle expiry, key changes, structural commits, and undo or redo, yet it cannot know when an input loses focus unless the form field calls the close-transaction handler on blur. If a caller forgets to wire blur or reuses the same merge key across two unrelated inputs, separate edits typed within 500 ms will merge into one undo step.</p>

<p>Fourth, custom React memoization comparators carry real maintenance cost. The structural comparator is a manual allowlist of every protocol property rendered by the navigation sidebar. If a future change adds a form badge, visit status icon, or field-level warning indicator inside the sidebar without adding that property to the comparator, the sidebar will silently display stale data until a structural change forces a re-render. Stable callback references in the parent component are equally mandatory: passing one freshly allocated inline arrow function defeats the custom comparator on every render.</p>

<h2>7. Implementation checklist</h2>

<p>If you are fixing storage ceilings and large-tree typing stalls in a client-side editor, six concrete checks cover the failure modes we hit:</p>

<ol>
  <li>Separate synchronous render-critical state (kept small in localStorage) from large versioned snapshots (stored per-record in IndexedDB keyed by identifier).</li>
  <li>Pair record writes and retention-cap pruning inside one read-write IndexedDB transaction, resolve only on transaction completion, and inspect both transaction and request errors to classify quota exhaustion.</li>
  <li>Make legacy localStorage migration idempotent: quarantine corrupt JSON to a backup key, deduplicate against existing IndexedDB records, and delete the legacy key only after the IndexedDB transaction commits.</li>
  <li>Surface quota exhaustion as explicit discriminated result states (including partial quota counts for batch imports) paired with advisory storage estimation telemetry.</li>
  <li>Coalesce rapid text edits in your undo reducer via merge keys and a 500 ms idle window, and close transactions on idle expiry, key changes, structural commits, undo or redo, and explicit blur handlers.</li>
  <li>When a large navigation tree receives a frequently replaced root state object, isolate it with targeted memoization over rendered fields only, paired with stable parent callbacks and tests that guard comparator coverage.</li>
</ol>

<p>Treating storage architecture, undo granularity, and tree reconciliation as one connected system kept the persistence layer within real browser quotas and stopped routine text edits from paying a 72,824-node rendering tax.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.w3.org/TR/IndexedDB-3/">W3C Indexed Database API 3.0 (Section 2.7 Transactions and Section 3 Exceptions)</a></li>
  <li><a href="https://storage.spec.whatwg.org/">WHATWG Storage Standard (Section 8 API: NavigatorStorage, StorageManager.estimate(), and StorageEstimate)</a></li>
  <li><a href="https://html.spec.whatwg.org/multipage/webstorage.html">WHATWG HTML Living Standard: Web Storage</a></li>
  <li><a href="/blog/quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds">Quota-evicting localStorage, corrupt-save quarantine, and zero-backend UTC daily seeds</a></li>
</ul>
`.trim(),
};
