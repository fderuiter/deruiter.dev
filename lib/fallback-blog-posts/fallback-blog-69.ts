import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-69",
  slug: "indexeddb-study-baselines-coalesced-undo-and-memoized-trees",
  title:
    "Moving versioned study baselines to IndexedDB, coalescing typing undo, and memoizing a 72,824-node navigation tree",
  dek: "How pre-fix stress benchmarks exposed localStorage baseline refusals and 640 ms typing stalls in Case Report Form Studio, why versioned snapshots moved to IndexedDB while arcade saves stayed in localStorage, and how 500 ms merge-keyed undo transactions and custom React.memo comparators isolate navigation trees.",
  pillar: "field-notes",
  tags: "field-notes, indexeddb, storage-quota, undo-history, react-memo, performance, typescript, browser-storage",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-21T21:00:00.000Z"),
  updated_at: new Date("2026-12-21T21:00:00.000Z"),
  body: `
<p>Browser storage limits and React re-render costs usually look like separate problems until a large interactive document hits both on the same screen. In <a href="/crf">Case Report Form Studio (/crf)</a>, a clinical study protocol carries visits, epochs, arms, forms, sections, fields, and validation rules in one client-side state tree. Small demo studies feel instant. Once we ran the workload capacity suite in <code>docs/reference/crf-workload-capacity.md</code> against three study sizes (small, typical, and stress), two concrete ceilings showed up in the numbers.</p>
<p>First, baseline persistence hit the browser's <code>localStorage</code> wall. The studio allows up to 50 immutable baseline snapshots per study, and each record stores a full copy of the protocol alongside the active working draft. On our Chromium benchmark machine, the draft and each baseline record measured 31 KiB for the small workload, 257 KiB for the typical workload, and 1,178 KiB for the stress workload, while the largest single <code>localStorage</code> value the browser accepted was 5,242,865 characters. Writes beyond 18 typical baselines or 3 stress baselines failed with <code>QuotaExceededError</code>. The working draft stayed intact, yet the author hit a hard cap long before reaching 50 snapshots.</p>
<p>Second, editing a single field label stalled the main thread as the study grew. The longest input event while typing a label rose from 96 ms on the small workload to 216 ms on the typical workload and 640 ms on the stress workload, and selecting a field on the stress study triggered a 565 ms long task. The underlying protocol engine update took under 1 ms. Almost all of the main-thread cost went to React reconciliation and layout inside the left sidebar: on the stress workload, <code>StudySpine</code> held 72,824 of the page's 79,947 DOM nodes (91%) because it rendered every visit-form assignment (1,408 assignments). Every keystroke committed a new study object into the undo stack and forced that entire navigation tree to reconcile.</p>
<p>Across PR #4469 (commit <code>70257cc66</code>) and PR #4475 (commit <code>6532c8934</code>), I shipped two paired changes that address those bottlenecks directly: moving versioned study baselines into IndexedDB with typed quota errors and legacy migration, and pairing a 500 ms idle-window undo coalescer in <code>useHistory</code> with custom <code>React.memo</code> comparators on <code>StudySpine</code>. I am citing only the pre-fix benchmark measurements and merged verification tests here rather than inventing unmeasured post-fix latency numbers.</p>

<h2>1. Why arcade saves stayed in localStorage while baselines moved to IndexedDB</h2>
<p>In an earlier field note, <a href="/blog/quota-evicting-localstorage-corrupt-save-quarantine-and-utc-daily-seeds">Quota-evicting localStorage, corrupt-save quarantine, and zero-backend UTC daily seeds</a>, I explained why I deliberately kept browser arcade progress in synchronous <code>localStorage</code>. That decision still holds for the arcade because <code>useSyncExternalStore</code> expects a synchronous <code>getSnapshot</code> read during initial client render and hydration. The combined footprint of 30 arcade save slices stays well below 1 MiB, so synchronous reads beat IndexedDB's larger ceiling as long as expirable caches are evicted first when the origin fills up.</p>
<p>Study baselines have the opposite access profile. They are versioned archival snapshots that the author opens explicitly in the Baseline Manager, compares against the active draft, or restores on demand. Nothing in the initial render path needs synchronous access to 50 multi-megabyte protocol copies. At 1,178 KiB per stress baseline, 50 snapshots need roughly 58 MiB of storage before overhead, which is more than ten times what a 5 MiB <code>localStorage</code> origin bucket can hold. Keeping baselines in <code>localStorage</code> also puts every snapshot in direct competition with the active working draft on the same synchronous quota.</p>
<p>Splitting persistence by access pattern gives each workload the right browser primitive. Small, render-critical state stays synchronous in <code>localStorage</code> behind quota-aware adapters, while large, versioned, asynchronously loaded snapshots move to IndexedDB.</p>

<h2>2. What the W3C IndexedDB and WHATWG Storage specs actually guarantee</h2>
<p>Before writing an IndexedDB layer that claims to handle quota failures cleanly, it helps to check the exact contract in the platform specifications.</p>
<p>Section 2.7 of the <a href="https://www.w3.org/TR/IndexedDB-3/">W3C Indexed Database API 3.0</a> specification defines transactions as atomic units of work. Every read or write runs inside a transaction tied to a set of object stores, and if any request inside a transaction fails and the error event is not canceled with <code>preventDefault()</code>, the browser aborts the entire transaction and rolls back all mutations made inside it. Section 3 of the same specification defines <code>QuotaExceededError</code> as the standard <code>DOMException</code> surfaced when a mutation cannot be persisted because the storage quota has been exceeded. In practice, depending on the engine and timing, a quota failure can surface either on an individual request (<code>request.error</code>) or on the transaction abort event (<code>tx.error</code>), so callers need to inspect both.</p>
<p>Beneath IndexedDB, Section 8 of the <a href="https://storage.spec.whatwg.org/">WHATWG Storage Standard</a> defines the <code>NavigatorStorage</code> mixin and <code>StorageManager</code> interface. Calling <code>navigator.storage.estimate()</code> returns a promise resolving to a <code>StorageEstimate</code> dictionary with approximate <code>usage</code> and <code>quota</code> byte counts for the origin. Those figures are intentionally coarse to avoid leaking exact disk state, and they describe a bucket that defaults to <code>"best-effort"</code> mode rather than <code>"persistent"</code> mode. Under best-effort storage, the user agent can evict an entire origin's data under disk pressure without prompting the user, whereas persistent buckets require explicit permission and are only cleared by user action. Treating <code>estimate()</code> as advisory capacity telemetry and still handling <code>QuotaExceededError</code> on every write keeps the application honest about browser reality.</p>

<h2>3. IndexedDB baseline storage, legacy migration, and typed quota results</h2>
<p>PR #4469 (commit <code>70257cc66</code>) rebuilt baseline persistence in <code>lib/crf/internal/study-baselines.ts</code> and extended <code>lib/safe-storage.ts</code> so both IndexedDB and the <code>RawStorage</code> fallback report quota exhaustion as a first-class typed result instead of a generic error string.</p>
<p>The IndexedDB schema in <code>lib/crf/internal/study-baselines.ts</code> (lines 30 to 62) stays intentionally minimal: database <code>crf_studio_baselines</code> at schema version 1, containing one object store named <code>baselines</code> keyed by <code>id</code>, with <code>STUDY_BASELINES_MAX_COUNT = 50</code>. Storing one record per baseline keyed by <code>id</code> means saving a new snapshot writes only that snapshot instead of re-serializing all 50 snapshots into one giant JSON string on every save.</p>
<p>Each write pairs insertion and cap pruning inside a single <code>readwrite</code> transaction so the 50-record cap never leaves half-applied state if a request aborts:</p>

<pre><code class="language-ts">// lib/crf/internal/study-baselines.ts (lines 379-409)
function idbPutSingleBaseline(
  db: IDBDatabase,
  baseline: StudyBaseline,
  pruneIds: readonly string[] = []
): Promise&lt;void&gt; {
  const record = cloneDeep(baseline);
  return new Promise((resolve, reject) =&gt; {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STUDY_BASELINES_STORE_NAME, "readwrite");
    } catch (caught) {
      reject(mapTransactionError(caught instanceof Error ? caught : null));
      return;
    }
    const store = tx.objectStore(STUDY_BASELINES_STORE_NAME);
    let requestError: DOMException | Error | null = null;
    const putReq = store.put(record);
    putReq.onerror = () =&gt; {
      requestError = putReq.error;
    };
    for (const pruneId of pruneIds) {
      const delReq = store.delete(pruneId);
      delReq.onerror = () =&gt; {
        requestError = requestError ?? delReq.error;
      };
    }
    tx.oncomplete = () =&gt; resolve();
    tx.onerror = () =&gt; reject(mapTransactionError(tx.error, requestError));
    tx.onabort = () =&gt; reject(mapTransactionError(tx.error, requestError));
  });
}</code></pre>

<p>Notice two small details in that helper. First, neither <code>putReq.onerror</code> nor <code>delReq.onerror</code> calls <code>preventDefault()</code>, which lets the W3C Section 2.7 abort rule roll back the whole transaction on failure while capturing <code>requestError</code> so <code>mapTransactionError(tx.error, requestError)</code> can classify <code>QUOTA_EXCEEDED</code> accurately even if <code>tx.error</code> is null on some engines. Second, <code>resolve()</code> fires on <code>tx.oncomplete</code> rather than <code>putReq.onsuccess</code>, guaranteeing the record reached durable storage before the caller sees a saved status.</p>
<p>Existing authors already had baselines sitting under <code>crf_studio_baselines_v1</code> in <code>localStorage</code>. Rather than dropping those records or risking partial loss during an upgrade, <code>migrateLegacyLocalStorageToIdb</code> (lines 514 to 597) runs an idempotent one-time migration on database open:</p>

<pre><code class="language-ts">// lib/crf/internal/study-baselines.ts (lines 514-597, excerpt)
async function migrateLegacyLocalStorageToIdb(
  db: IDBDatabase,
  storage?: RawStorage
): Promise&lt;void&gt; {
  const legacyStorage = resolveStorage(storage);
  if (!legacyStorage) return;

  const raw = legacyStorage.getItem(STUDY_BASELINES_STORAGE_KEY);
  if (!raw) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    preserveCorruptBaselines(legacyStorage, raw);
    legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
    return;
  }

  if (!Array.isArray(parsed)) {
    preserveCorruptBaselines(legacyStorage, raw);
    legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
    return;
  }

  const legacyBaselines = parsed.filter(isStudyBaselineShape);
  const existing = await idbListBaselines(db);
  // Deduplicate by id and case-insensitive versionTag, apply 50-record cap...
  if (toMigrate.length &gt; 0) {
    await idbPutBaselinesBatch(db, recordsToPut, pruneIds);
  }

  // Clear legacy key ONLY after IndexedDB transaction has committed successfully.
  legacyStorage.removeItem(STUDY_BASELINES_STORAGE_KEY);
}</code></pre>

<p>That ordering matters. If the legacy JSON is corrupt or non-array, <code>preserveCorruptBaselines</code> copies the raw text into <code>crf_studio_baselines_v1_corrupt</code> before clearing the primary key so nothing is silently discarded. If the JSON is valid, the migration deduplicates against records already in IndexedDB by both <code>id</code> and lowercased <code>versionTag</code>, writes the batch in one atomic transaction, and removes <code>crf_studio_baselines_v1</code> only after <code>idbPutBaselinesBatch</code> commits. If the browser closes before cleanup finishes, the next open deduplicates safely. The migration never reads or touches the active study draft key.</p>
<p>For environments where IndexedDB is unavailable, blocked, or throws on open (such as restricted private browsing contexts or headless environments without IDB), every async entry point falls back to the injected <code>RawStorage</code> adapter. To preserve quota classification across both backends, <code>lib/safe-storage.ts</code> exports <code>isQuotaExceededError</code> (lines 33 to 51), <code>setRawItemWithResult</code> (lines 311 to 365), and <code>safeRawStorage</code> (lines 685 to 710):</p>

<pre><code class="language-ts">// lib/safe-storage.ts (lines 33-51)
export function isQuotaExceededError(error: unknown): boolean {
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

<p>Inside <code>safeRawStorage.setItem</code>, calling <code>safeStorage.setRawItemWithResult(key, value, { retainInMemory: false })</code> returns a typed <code>RawWriteResult</code> (<code>{ ok: true }</code> or <code>{ ok: false, quotaExceeded, error }</code>). When <code>quotaExceeded</code> is true after expired-first and LRU cache eviction fail, <code>safeRawStorage</code> throws a <code>DOMException("...", "QuotaExceededError")</code> so the fallback path classifies quota failures identically to IndexedDB.</p>
<p>Up in <code>study-baselines.ts</code>, those errors map onto discriminated unions instead of boolean flags or untyped strings. <code>SaveStudyBaselineResult</code> (lines 89 to 102) exposes explicit <code>"saved"</code>, <code>"quota_exceeded"</code>, <code>"unavailable"</code>, <code>"validation_error"</code>, and <code>"error"</code> variants, and <code>saveStudyBaselineAsync</code> (lines 1191 to 1250) catches both <code>StudyBaselinesStoreError</code> with code <code>"QUOTA_EXCEEDED"</code> and raw <code>isQuotaExceededError(err)</code> to return an actionable message telling the author to export baselines, download the study JSON, or remove older snapshots. Bundle imports go one step further: <code>importBaselinesBundleAsync</code> (lines 1381 to 1442) writes imported baselines one record at a time so if storage fills mid-import after saving several records, it returns <code>status: "partial_quota"</code> with exact <code>imported</code>, <code>skipped</code>, and <code>failed</code> counts rather than pretending the whole import either succeeded or wrote nothing.</p>
<p>To give the UI visibility into headroom before a write fails, <code>getBaselinesStorageSummaryAsync</code> (lines 1477 to 1521) sums the serialized byte estimate of stored baselines and queries <code>navigator.storage.estimate()</code> when available:</p>

<pre><code class="language-ts">// lib/crf/internal/study-baselines.ts (lines 1494-1515)
let quotaBytes: number | null = null;
if (
  typeof navigator !== "undefined" &amp;&amp;
  typeof navigator.storage?.estimate === "function"
) {
  try {
    const estimate = await navigator.storage.estimate();
    if (typeof estimate.quota === "number" &amp;&amp; estimate.quota &gt; 0) {
      quotaBytes = estimate.quota;
    }
  } catch {
    // Quota estimate unavailable
  }
}

return {
  backend: "indexeddb",
  count: baselines.length,
  maxCount: STUDY_BASELINES_MAX_COUNT,
  estimatedBytes,
  quotaBytes,
};</code></pre>

<p>All of these paths are covered by 15 automated test scenarios in <code>__tests__/crf/study-baselines-idb.test.tsx</code> spanning per-record IndexedDB CRUD and 50-record cap pruning, idempotent legacy migration, corrupt legacy JSON backup, <code>RawStorage</code> fallback when IndexedDB is unavailable, single-save <code>quota_exceeded</code> handling, bundle import <code>partial_quota</code> reporting, and UI quota alert banners in the Baseline Manager.</p>

<h2>4. Coalescing rapid typing into one undo step with a 500 ms idle window</h2>
<p>Solving baseline storage capacity still left the editing bottleneck on large studies. In the pre-fix editor, typing a 30-character field label pushed 30 separate snapshots onto the undo stack. That created two problems at once: hitting Undo stepped back one character at a time instead of reversing the edit, and keeping 30 full protocol references in <code>past</code> evicted earlier structural edits from the 50-entry history cap.</p>
<p>In PR #4475 (commit <code>6532c8934</code>), I updated the shared history primitive in <code>hooks/useHistory.ts</code> (lines 6 to 23 and 62 to 123) to support merge-keyed coalescing over a configurable idle window defaulting to <code>DEFAULT_MERGE_WINDOW_MS = 500</code>.</p>

<pre><code class="language-ts">// hooks/useHistory.ts (lines 6-23, 74-96, excerpt)
const DEFAULT_MERGE_WINDOW_MS = 500;

export interface CommitOptions {
  mergeKey?: string;
  mergeWindowMs?: number;
}

// Inside historyReducer case "COMMIT":
const canCoalesce =
  Boolean(action.mergeKey) &amp;&amp;
  state.activeMergeKey === action.mergeKey &amp;&amp;
  state.lastMergeAt !== null &amp;&amp;
  action.now - state.lastMergeAt &lt;= action.mergeWindowMs;

if (canCoalesce) {
  return {
    past: state.past,
    present: nextPresent,
    future: [],
    activeMergeKey: action.mergeKey ?? null,
    lastMergeAt: action.now,
  };
}

return {
  past: [...state.past.slice(-(action.capacity - 1)), state.present],
  present: nextPresent,
  future: [],
  activeMergeKey: action.mergeKey ?? null,
  lastMergeAt: action.mergeKey ? action.now : null,
};</code></pre>

<p>The state machine is intentionally small. Two extra fields live on <code>InternalHistoryState</code>: <code>activeMergeKey</code> and <code>lastMergeAt</code>. The first keystroke with <code>mergeKey: "field:1:label"</code> pushes the pre-edit state onto <code>past</code>, updates <code>present</code>, and opens an active transaction keyed to that field. Every subsequent keystroke with the same <code>mergeKey</code> arriving within 500 ms updates <code>present</code> in place and refreshes <code>lastMergeAt</code> without growing <code>past</code>.</p>
<p>Just as important as coalescing is knowing when to close the transaction. Leaving a merge window open across unrelated actions would silently swallow distinct edits into one undo step. Five boundaries close the active transaction in <code>hooks/useHistory.ts</code>:</p>
<ol>
  <li>Idle expiration: once <code>action.now - state.lastMergeAt &gt; action.mergeWindowMs</code>, the next commit pushes a fresh snapshot to <code>past</code>.</li>
  <li>Explicit transaction close: calling <code>closeTransaction()</code> dispatches <code>CLOSE_TRANSACTION</code> (lines 114 to 123), which nulls both <code>activeMergeKey</code> and <code>lastMergeAt</code> on input blur or focus loss.</li>
  <li>Different merge key: switching from <code>field:1:label</code> to <code>field:1:description</code> fails <code>state.activeMergeKey === action.mergeKey</code> and starts a new undo step immediately.</li>
  <li>Non-coalesced commit: structural edits (adding a field, deleting a form, assigning a visit) omit <code>mergeKey</code>, pushing a snapshot and resetting <code>activeMergeKey</code> and <code>lastMergeAt</code> to <code>null</code>.</li>
  <li>Undo, redo, or reset: all three actions clear <code>activeMergeKey</code> and <code>lastMergeAt</code> so resuming typing after an undo starts a clean entry.</li>
</ol>
<p>In <code>__tests__/use-history-hook.test.tsx</code> (lines 135 to 217), two tests lock down this behavior using fake timers: the first fires 30 sequential commits spaced 50 ms apart with the same <code>mergeKey</code> and verifies that <code>past</code> holds only the single initial state and one <code>undo()</code> restores it completely, while the second exercises all five boundary resets in sequence.</p>

<h2>5. Stopping 72,824-node re-renders with custom StudySpine memoization</h2>
<p>Coalescing undo history fixes the history stack, yet typing still produces a new immutable <code>StudyProtocol</code> root object on every committed update. In React, passing a fresh <code>study</code> object prop to <code>StudySpine</code> triggers a full re-render of the sidebar even when nothing displayed inside the spine changed. On the stress study, that meant reconciling 72,824 DOM nodes just because the author edited a field's prompt text or help note in the center canvas.</p>
<p>A plain <code>React.memo(StudySpineInner)</code> does nothing here because <code>prev.study !== next.study</code> is always true after any protocol edit. Instead, PR #4475 wrapped <code>StudySpineInner</code> in <code>React.memo(StudySpineInner, areStudySpinePropsEqual)</code> in <code>components/crf/LeftSidebar/StudySpine.tsx</code> (lines 78 to 174 and 1208 to 1209), backed by a structural comparator that checks only the slice of <code>StudyProtocol</code> the sidebar actually renders:</p>

<pre><code class="language-ts">// components/crf/LeftSidebar/StudySpine.tsx (lines 70-147, excerpt)
function getFormFieldCount(form: CRFForm): number {
  let count = 0;
  for (let i = 0; i &lt; form.sections.length; i++) {
    count += form.sections[i].fields.length;
  }
  return count;
}

function isStudySpineDataEqual(
  prev: StudyProtocol,
  next: StudyProtocol
): boolean {
  if (prev === next) return true;
  if (prev.arms !== next.arms) return false;

  // Compare epochs (id, name, sequenceNumber, type)
  // Compare visits (id, name, epochId, targetDay, windowBefore, windowAfter, assignedFormIds)

  if (prev.forms !== next.forms) {
    if (prev.forms.length !== next.forms.length) return false;
    for (let i = 0; i &lt; prev.forms.length; i++) {
      const a = prev.forms[i];
      const b = next.forms[i];
      if (a === b) continue;
      if (
        a.id !== b.id ||
        a.name !== b.name ||
        a.domain !== b.domain ||
        getFormFieldCount(a) !== getFormFieldCount(b)
      ) {
        return false;
      }
    }
  }

  return true;
}

export const StudySpine = React.memo(StudySpineInner, areStudySpinePropsEqual);
StudySpine.displayName = "StudySpine";</code></pre>

<p>Look at why that comparator stays fast on a large study. Whenever an unchanged array or form object preserves referential identity across an immutable update, <code>prev.visits === next.visits</code> or <code>a === b</code> short-circuits in O(1). For the single modified form, <code>isStudySpineDataEqual</code> checks <code>id</code>, <code>name</code>, <code>domain</code>, and <code>getFormFieldCount(form)</code>. Editing a field label, data type, codelist option, or validation rule inside a form keeps all four values identical, so <code>isStudySpineDataEqual</code> returns <code>true</code>. Combined with stable callbacks checked in <code>areStudySpinePropsEqual</code>, React skips rendering <code>StudySpineInner</code> completely during in-form editing.</p>
<p>Adding or deleting a field changes <code>getFormFieldCount</code>, renaming a form changes <code>form.name</code>, and reassigning a form to a visit changes <code>visit.assignedFormIds</code>, so every mutation that actually affects what the sidebar displays still invalidates the memo and re-renders accurately.</p>

<h2>6. Honest boundaries and trade-offs</h2>
<p>None of these three patterns is free, and each introduces constraints you have to maintain once it ships.</p>
<p>First, IndexedDB solves the 5 MiB <code>localStorage</code> wall while still living inside a best-effort browser storage bucket under the WHATWG Storage Standard. Unless the origin requests and receives persistent storage permission, the browser can still evict the database under global disk pressure, and private browsing modes may cap or block IndexedDB outright. That is why the UI still exposes JSON export and why the <code>RawStorage</code> fallback and explicit <code>quota_exceeded</code> banners remain necessary.</p>
<p>Second, moving baselines to IndexedDB introduces asynchronous hydration complexity that synchronous <code>localStorage</code> never had. Components opening the Baseline Manager must handle loading states, guard against state updates after unmount, and coordinate database connections cleanly (closing handles in <code>finally</code> blocks so schema upgrades in another tab do not stall on <code>onblocked</code>). That extra lifecycle code is worth paying for multi-megabyte versioned snapshots and not worth paying for tiny UI preferences or arcade save slices.</p>
<p>Third, merge-keyed undo coalescing depends on caller discipline. <code>useHistory</code> can close a transaction automatically on idle expiry, key changes, structural commits, and undo or redo, yet it cannot know when an input loses focus unless the form field calls <code>closeTransaction()</code> on blur. If a caller forgets to wire <code>onBlur</code> or reuses the same <code>mergeKey</code> across two unrelated inputs, separate edits typed within 500 ms will merge into one undo step.</p>
<p>Fourth, custom <code>React.memo</code> comparators carry real maintenance cost. <code>isStudySpineDataEqual</code> is a manual allowlist of every protocol property rendered by <code>StudySpineInner</code>. If a future change adds a form badge, visit status icon, or field-level warning indicator inside the sidebar without adding that property to <code>isStudySpineDataEqual</code>, the sidebar will silently display stale data until a structural change forces a re-render. Stable callback references in the parent component are equally mandatory: passing one freshly allocated inline arrow function to <code>StudySpine</code> defeats <code>areStudySpinePropsEqual</code> on every render.</p>

<h2>7. Implementation checklist</h2>
<p>If you are fixing storage ceilings and large-tree typing stalls in a client-side editor, six concrete checks cover the failure modes we hit:</p>
<ol>
  <li>Separate synchronous render-critical state (kept small in <code>localStorage</code>) from large versioned snapshots (stored per-record in IndexedDB keyed by <code>id</code>).</li>
  <li>Pair record writes and retention-cap pruning inside one <code>readwrite</code> IndexedDB transaction, resolve only on <code>tx.oncomplete</code>, and inspect both <code>tx.error</code> and <code>request.error</code> to classify <code>QuotaExceededError</code>.</li>
  <li>Make legacy <code>localStorage</code> migration idempotent: quarantine corrupt JSON to a backup key, deduplicate against existing IndexedDB records, and delete the legacy key only after the IndexedDB transaction commits.</li>
  <li>Surface quota exhaustion as typed discriminated union variants (<code>quota_exceeded</code> and <code>partial_quota</code> for batch imports) paired with advisory <code>navigator.storage.estimate()</code> capacity telemetry.</li>
  <li>Coalesce rapid text edits in your undo reducer via <code>mergeKey</code> and a 500 ms idle window, and close transactions on idle expiry, key changes, structural commits, undo or redo, and explicit <code>closeTransaction()</code> blur handlers.</li>
  <li>When a large navigation tree receives a frequently replaced root state object, isolate it with <code>React.memo</code> plus a narrow structural comparator over rendered fields only, and pair it with stable parent callbacks and tests that guard comparator coverage.</li>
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
