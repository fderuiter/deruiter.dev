import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-101",
  slug: "deterministic-reviewer-decision-log-replay-and-openlineage-export",
  title:
    "Deterministic reviewer decision log replay and Ajv-validated OpenLineage export",
  dek: "How PR #4563 (commit a5ab87121) pairs a four-action SDTM mapping review log and SHA-256 replay test with on-demand OpenLineage column-lineage run events checked against vendored JSON schemas.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, sdtm, adam, openlineage, provenance, deterministic-replay, audit-trail, json-schema, ajv, typescript",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-29T15:00:00.000Z"),
  updated_at: new Date("2026-12-29T15:00:00.000Z"),
  body: `
<p>Browser-based clinical data tools have a credibility gap when they show derived tables or lineage graphs without a portable record of how those outputs were produced. A visitor can accept or override an SDTM column mapping on <a href="/study-data">/study-data</a>, or trace a metric back through collected variables on <a href="/platform/governance">/platform/governance</a>, yet neither screen proves reproducibility unless someone can export the decisions and lineage as plain JSON and verify them outside the UI.</p>
<p>Before diving into the code, one scope boundary needs to be explicit. Both <a href="/study-data">/study-data</a> and the lineage export on <a href="/platform/governance">/platform/governance</a> are synthetic browser software demonstrations, not validated clinical systems. They run over synthetic study fixtures (<code>DEMO-301</code>) in client memory and browser storage, and this article makes no regulatory claim about this site or any external tool.</p>
<p>In PR #4563 (commit <code>a5ab87121</code>), I shipped two complementary provenance exports on <code>main</code>. On the study data side, a four-action review reducer logs every reviewer transition so a standalone replay function can rebuild derived SDTM datasets byte for byte. On the platform governance side, an on-demand download converts the full column-lineage graph into OpenLineage run events with deterministic run identifiers and validates every emitted event against vendored JSON schemas in tests.</p>

<table>
  <thead>
    <tr>
      <th>Provenance track</th>
      <th>Primary files on <code>main</code></th>
      <th>Core symbols and verification</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Decision log export and replay</td>
      <td><code>lib/study-data/internal/decision-log.ts</code>, <code>lib/study-data/internal/suggestion-review.ts</code></td>
      <td><code>buildDecisionLogExport</code>, <code>serializeDecisionLog</code>, <code>toReviewAction</code>, <code>replayDecisionLog</code>, <code>LOGGED_ACTION</code>, <code>decide</code>, <code>suggestionReviewReducer</code></td>
    </tr>
    <tr>
      <td>Browser decision log UI</td>
      <td><code>components/study-data/RecordedSuggestionsSection.tsx</code></td>
      <td><code>unloggedCount</code> legacy guard, JSON download trigger, <code>useAnnouncer</code> polite feedback</td>
    </tr>
    <tr>
      <td>SHA-256 replay golden test</td>
      <td><code>__tests__/study-data-decision-log-replay.test.ts</code></td>
      <td>Byte-identical replay against <code>seed-301-replay.json</code>, <code>reset</code> replay, reason-change invariance, mismatch rejection</td>
    </tr>
    <tr>
      <td>OpenLineage event generator</td>
      <td><code>lib/clinical-platform/internal/lineage/openlineage.ts</code></td>
      <td><code>toOpenLineageEvents</code>, <code>transformationOf</code>, <code>uuidOf</code>, <code>ColumnLineageDatasetFacet</code>, <code>study-data-pipeline</code> vs <code>clinical-platform</code></td>
    </tr>
    <tr>
      <td>Lazy export and Ajv checks</td>
      <td><code>components/platform/governance/OpenLineageDownload.tsx</code>, <code>__tests__/platform-openlineage-download.test.tsx</code>, <code>__tests__/helpers/openlineage-schema.ts</code></td>
      <td>Lazy <code>loadGraph</code> dated at <code>dataCut</code>, retry <code>role="alert"</code> state, Ajv 2020-12 checks against <code>openlineage-1.54.0</code></td>
    </tr>
  </tbody>
</table>

<h2>1. Deterministic decision log export and replay</h2>
<p>In the recorded mapping review workflow on <a href="/study-data">/study-data</a>, each raw collected column starts with one committed mapping suggestion in the <code>pending</code> state. A reviewer can accept the suggested target domain and variable, edit the target domain and variable with a required reason, reject the suggestion with a required reason so it stays out of derived SDTM output, or reset a reviewed suggestion back to <code>pending</code>.</p>
<p>To make that review sequence exportable without introducing a backend database, <code>lib/study-data/internal/suggestion-review.ts</code> (lines 73 to 239) models the log as part of the pure reducer state. <code>LOGGED_ACTION</code> maps every possible <code>SuggestionReviewEntry["status"]</code> to one of four explicit log action strings: <code>accepted</code>, <code>edited</code>, <code>rejected</code>, and <code>reset</code> (for <code>pending</code>). Every valid transition in <code>suggestionReviewReducer</code> finishes by calling <code>decide</code>, which updates <code>entries[next.key]</code>, clears <code>lastError</code>, and appends exactly one frozen entry to <code>state.log</code> carrying <code>suggestionId</code>, <code>action</code>, <code>reviewerRole</code>, <code>reason</code>, caller-supplied <code>decidedAt</code> as <code>timestamp</code>, <code>priorValue</code>, and <code>newValue</code>. Validation failures (an unknown suggestion key, blank target domain or variable on edit, or a blank reason on edit or reject) return a structured <code>lastError</code> and leave both <code>entries</code> and <code>log</code> untouched.</p>

<pre><code class="language-typescript">// lib/study-data/internal/suggestion-review.ts (lines 73-114)
const LOGGED_ACTION = {
  accepted: "accepted",
  edited: "edited",
  rejected: "rejected",
  pending: "reset",
} as const satisfies Record&lt;
  SuggestionReviewEntry["status"],
  SuggestionDecisionAction
&gt;;

const valueOf = (entry: SuggestionReviewEntry) =&gt;
  Object.freeze({
    status: entry.status,
    targetDomain: entry.targetDomain,
    targetVariable: entry.targetVariable,
  });

function decide(
  state: SuggestionReviewState,
  prior: SuggestionReviewEntry,
  next: SuggestionReviewEntry,
  context: SuggestionDecisionContext
): SuggestionReviewState {
  return Object.freeze({
    ...state,
    entries: Object.freeze({ ...state.entries, [next.key]: next }),
    lastError: null,
    log: Object.freeze([
      ...state.log,
      Object.freeze({
        suggestionId: next.key,
        action: LOGGED_ACTION[next.status],
        reviewerRole: context.reviewerRole,
        reason: next.reason,
        timestamp: context.decidedAt,
        priorValue: valueOf(prior),
        newValue: valueOf(next),
      }),
    ]),
  });
}</code></pre>

<p>Serialization and replay live in <code>lib/study-data/internal/decision-log.ts</code> (lines 33 to 132). <code>buildDecisionLogExport</code> writes every top-level and per-entry property in a single fixed key order (<code>synthetic: true</code>, <code>studyId</code>, <code>suggesterVersion</code>, then <code>entries</code> with <code>exportedValue</code> normalizing <code>priorValue</code> and <code>newValue</code>). <code>serializeDecisionLog</code> wraps that object in <code>JSON.stringify(..., null, 2)</code> plus a trailing newline. Because timestamps come from the stored decision entries rather than calling <code>Date.now()</code> during export, exporting the same review state twice always produces identical bytes.</p>
<p>Going in the reverse direction, <code>toReviewAction</code> (lines 69 to 94) translates each logged entry back into a <code>SuggestionReviewAction</code> (<code>accept</code>, <code>edit</code>, <code>reject</code>, or <code>reset</code>) with the original <code>key</code>, <code>decidedAt</code>, and <code>reviewerRole</code>. Then <code>replayDecisionLog</code> (lines 108 to 132) folds the entire log through the exact same <code>suggestionReviewReducer</code> starting from <code>createSuggestionReviewState(suggestionSet)</code> and passes the resulting accepted mapping table to <code>deriveSdtmFromAcceptedMappings</code>:</p>

<pre><code class="language-typescript">// lib/study-data/internal/decision-log.ts (lines 108-132)
export function replayDecisionLog(
  log: SuggestionDecisionLogExport,
  suggestionSet: RecordedSdtmSuggestionSet,
  collectedDatasets: readonly Dataset[]
): readonly Dataset[] {
  if (
    log.studyId !== suggestionSet.studyId ||
    log.suggesterVersion !== suggestionSet.suggesterVersion
  ) {
    throw new Error(
      \`The log reviews \${log.studyId} v\${log.suggesterVersion}, not \${suggestionSet.studyId} v\${suggestionSet.suggesterVersion}.\`
    );
  }
  const state = log.entries.reduce((current, entry, index) =&gt; {
    const next = suggestionReviewReducer(current, toReviewAction(entry));
    if (next.lastError !== null) {
      throw new Error(\`Log entry \${index + 1}: \${next.lastError.message}\`);
    }
    return next;
  }, createSuggestionReviewState(suggestionSet));
  return deriveSdtmFromAcceptedMappings(
    collectedDatasets,
    buildAcceptedMappingTable(state)
  );
}</code></pre>

<h2>2. Why the fourth reset action is mathematically required</h2>
<p>A common shortcut when designing review logs is to record only the three active outcomes: <code>accepted</code>, <code>edited</code>, and <code>rejected</code>. That looks sufficient until a reviewer changes their mind and clicks reset on a row they previously approved or edited. Suppose a reviewer accepts <code>DM.SITEID</code> at 09:00 and resets it back to <code>pending</code> at 09:05. In the live UI state, <code>DM.SITEID</code> is <code>pending</code>, so <code>buildAcceptedMappingTable</code> excludes it and the derived SDTM output does not contain <code>SITEID</code>.</p>
<p>If <code>reset</code> were omitted from the log, the exported history would still end with the 09:00 <code>accepted</code> entry. Replaying that three-action log over a fresh initial state would apply <code>accept</code>, leave <code>DM.SITEID</code> in <code>accepted</code>, and emit a column that the reviewer explicitly withdrew. Replay fidelity fails because the transition monoid of the review state machine has four reachable statuses (<code>pending</code>, <code>accepted</code>, <code>edited</code>, <code>rejected</code>), and any transition back into <code>pending</code> is irreversible information unless it appears in the log.</p>
<p>Adding <code>reset</code> as the fourth logged action closes that gap cleanly. In <code>suggestionReviewReducer</code> (lines 228 to 237), <code>reset</code> sets <code>status: "pending"</code>, restores the original <code>suggestion.domain</code> and <code>suggestion.suggestedVariable</code>, clears <code>reason</code> to <code>null</code>, and calls <code>decide</code>, which records <code>action: "reset"</code> via <code>LOGGED_ACTION.pending</code>. When <code>replayDecisionLog</code> encounters that entry, <code>toReviewAction</code> dispatches <code>{ type: "reset", ...context }</code>, returning the row to <code>pending</code> before <code>buildAcceptedMappingTable</code> runs.</p>

<h3>Boundaries enforced by replayDecisionLog and the SHA-256 golden test</h3>
<p><code>__tests__/study-data-decision-log-replay.test.ts</code> (lines 32 to 104) locks down five properties over <code>synthetic-log.json</code> and the committed golden file <code>seed-301-replay.json</code> (built from <code>DEMO_301_STUDY</code> with <code>DEFAULT_SEED</code> and <code>nSubjects: 8</code>):</p>
<ul>
  <li>Replaying <code>synthetic-log.json</code> twice produces the exact SHA-256 digest of <code>seed-301-replay.json</code> both times, verifying deterministic byte-for-byte dataset derivation.</li>
  <li>The fixture covers an <code>accepted</code>, an <code>edited</code>, and a <code>rejected</code> entry, and the test asserts that only the two approved variables enter the derived datasets while the rejected <code>DM.AGE</code> column never appears.</li>
  <li>Mutating only the <code>reason</code> text on the <code>edited</code> entry produces a distinct log object whose replayed derived dataset bytes remain strictly equal to the unmodified log. Reviewer rationale is preserved in the audit export without perturbing the derived data values.</li>
  <li>Appending a synthetic <code>reset</code> entry immediately after the first <code>accepted</code> entry replays back to an empty derived dataset array (<code>[]</code>), proving that resetting an approved column removes it from derived output.</li>
  <li>Supplying a mismatched <code>studyId</code> (<code>OTHER</code>), a mismatched <code>suggesterVersion</code> (<code>9.9.9</code>), or an unknown <code>suggestionId</code> (<code>missing</code>) throws immediately with a contextual error naming either the mismatched study/version pair or the 1-indexed failing log entry.</li>
</ul>

<h2>3. Browser export behavior and legacy decision handling</h2>
<p>Wire-level determinism does not help much if the browser UI silently exports an incomplete log. In <code>components/study-data/RecordedSuggestionsSection.tsx</code> (lines 131 to 160), the session component handles an upgrade edge case that appears whenever a browser already holds saved review entries from before decision logging shipped.</p>
<p>The component builds a <code>Set</code> of <code>suggestionId</code> keys present in <code>reviewState.log</code>, then counts every suggestion whose current status is not <code>pending</code> yet whose key is absent from <code>loggedKeys</code>:</p>

<pre><code class="language-tsx">// components/study-data/RecordedSuggestionsSection.tsx (lines 131-160)
const loggedKeys = useMemo(
  () =&gt; new Set(reviewState.log.map((entry) =&gt; entry.suggestionId)),
  [reviewState.log]
);
// Decisions saved before the log existed have no timestamp to export.
const unloggedCount = suggestionSet.suggestions.filter(
  (item) =&gt;
    (reviewState.entries[item.key]?.status ?? "pending") !== "pending" &amp;&amp;
    !loggedKeys.has(item.key)
).length;

const handleExportLog = () =&gt; {
  downloadFile(
    serializeDecisionLog(suggestionSet, reviewState),
    \`\${suggestionSet.studyId}-decision-log.json\`,
    { mimeType: "application/json" }
  );
  announce(
    \`Exported \${reviewState.log.length} logged \${reviewState.log.length === 1 ? "decision" : "decisions"}.\`,
    "polite"
  );
};</code></pre>

<p>Instead of fabricating retroactive timestamps for legacy browser decisions, the UI leaves them out of the JSON file and surfaces an inline amber notice whenever <code>unloggedCount &gt; 0</code> (lines 299 to 307), telling the reviewer to review those rows again if they want them logged. The Export decision log button stays disabled while <code>reviewState.log.length === 0</code>, downloads <code>DEMO-301-decision-log.json</code> through <code>downloadFile</code>, and calls <code>useAnnouncer().announce</code> with <code>"polite"</code> priority so screen-reader users receive confirmation of the exported entry count (matching the polite announcement on <code>handleResetAllDecisions</code>).</p>

<h2>4. OpenLineage run event generation for column lineage</h2>
<p>Decision logs trace human review choices over mapping suggestions. Once data moves through collected datasets, SDTM, ADaM, warehouse layers (bronze, silver, gold), semantic metrics, Power BI measures, and reports, a second question comes up: how do you export the resulting column-level dependency graph in a format that external catalogs like Marquez or DataHub can ingest directly?</p>
<p><code>lib/clinical-platform/internal/lineage/openlineage.ts</code> (lines 41 to 215) converts the internal <code>PlatformLineage</code> graph into an array of OpenLineage <code>COMPLETE</code> run events, one event per computed dataset. Four design choices make those events deterministic and interoperable:</p>
<ul>
  <li><code>namespaceOf</code> (lines 30 to 38) separates upstream study pipeline stages (<code>collected</code>, <code>sdtm</code>, <code>adam</code>) into the <code>study-data-pipeline</code> namespace and downstream warehouse, metric, measure, and report stages into the <code>clinical-platform</code> namespace. That separation mirrors the actual boundary between study data derivation and cross-study analytics while preserving cross-namespace <code>inputFields</code> references when a bronze feed reads from collected study columns.</li>
  <li><code>toOpenLineageEvents</code> (lines 92 to 215) validates <code>eventTime</code> against an explicit ISO 8601 timestamp regex with timezone offset (throwing <code>RangeError</code> otherwise), groups nodes and incoming edges by target dataset, and sorts emitted events by the canonical <code>LINEAGE_STAGES</code> order from <code>lib/clinical-platform/internal/lineage/graph.ts</code> (<code>collected</code>, <code>sdtm</code>, <code>adam</code>, <code>bronze</code>, <code>silver</code>, <code>gold</code>, <code>metric</code>, <code>measure</code>, <code>report</code>) with lexical tie-breaking by dataset name. Inputs and dataset owners are also sorted lexically so the output array never depends on object iteration quirks.</li>
  <li><code>transformationOf</code> (lines 41 to 58) maps internal graph edge kinds onto OpenLineage <code>ColumnLineageDatasetFacet</code> transformation types and subtypes, keeping the original internal label in <code>description</code>. Direct value derivations map to <code>DIRECT</code> (<code>IDENTITY</code> for <code>identity</code> and <code>display</code>, <code>AGGREGATION</code> for <code>aggregate</code>, <code>count</code>, <code>month-spread</code>, and <code>measure</code>, and <code>TRANSFORMATION</code> as the default). Row selection, grouping, and lookup dependencies map to <code>INDIRECT</code> (<code>FILTER</code> for <code>filter</code>, <code>GROUP_BY</code> for <code>group-by</code> and <code>time-key</code>, and <code>JOIN</code> for any transformation ending in <code>lookup</code>).</li>
  <li><code>uuidOf</code> (lines 64 to 78) computes a deterministic <a href="https://www.rfc-editor.org/rfc/rfc9562.html">RFC 9562</a> UUID version 8 <code>runId</code> from <code>${"${namespace}|${dataset}|${eventTime}"}</code> using four seeded 32-bit FNV-1a passes, setting the version nibble to <code>8</code> and the variant bits to RFC 9562 binary <code>10</code> (<code>(nibble &amp; 0x3) | 0x8</code>). Random UUIDv4 identifiers would make every build and every download differ even when the graph and data cut did not change.</li>
</ul>

<pre><code class="language-typescript">// lib/clinical-platform/internal/lineage/openlineage.ts (lines 41-78)
function transformationOf(
  edge: LineageGraphEdge
): OpenLineageInputField["transformations"][number] {
  const t = edge.transformation;
  const of = (type: "DIRECT" | "INDIRECT", subtype: string) =&gt; ({
    type,
    subtype,
    description: t,
  });
  if (t === "identity" || t === "display") return of("DIRECT", "IDENTITY");
  if (["aggregate", "count", "month-spread", "measure"].includes(t)) {
    return of("DIRECT", "AGGREGATION");
  }
  if (t === "filter") return of("INDIRECT", "FILTER");
  if (t === "group-by" || t === "time-key") return of("INDIRECT", "GROUP_BY");
  if (t.endsWith("lookup")) return of("INDIRECT", "JOIN");
  return of("DIRECT", "TRANSFORMATION");
}

function uuidOf(text: string): string {
  const words = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((seed) =&gt; {
    let h = seed &gt;&gt;&gt; 0;
    for (let i = 0; i &lt; text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) &gt;&gt;&gt; 0;
    }
    return h.toString(16).padStart(8, "0");
  });
  const hex = words.join("").split("");
  hex[12] = "8";
  hex[16] = ((parseInt(hex[16], 16) &amp; 0x3) | 0x8).toString(16);
  const s = hex.join("");
  return \`\${s.slice(0, 8)}-\${s.slice(8, 12)}-\${s.slice(12, 16)}-\${s.slice(16, 20)}-\${s.slice(20)}\`;
}</code></pre>

<p>Each emitted event declares its <code>producer</code>, <code>schemaURL</code>, <code>job.facets.jobType</code> (<code>BATCH</code> / <code>TASK</code> with integration <code>CLINICAL_PLATFORM</code> or <code>STUDY_DATA_PIPELINE</code>), and output dataset facets for <code>schema</code>, optional <code>ownership</code> (prefixed with <code>role:</code> and typed <code>ACCOUNTABLE</code>), and <code>columnLineage</code>. Those shapes follow the OpenLineage <a href="https://raw.githubusercontent.com/OpenLineage/OpenLineage/1.54.0/spec/OpenLineage.json">RunEvent specification</a> and <a href="https://openlineage.io/docs/spec/facets/dataset-facets/column_lineage_facet/">Column Lineage Dataset Facet documentation</a>.</p>

<h2>5. Lazy full-graph download and Ajv 2020-12 schema validation</h2>
<p>Computing the entire column-lineage graph across all nine stages is heavier than rendering the initial summary view on <a href="/platform/governance">/platform/governance</a>. Rather than forcing every visitor to pay that cost on initial page load, <code>components/platform/governance/OpenLineageDownload.tsx</code> (lines 15 to 66) takes a lazy <code>loadGraph: () =&gt; Promise&lt;PlatformLineage&gt;</code> callback and an ISO 8601 <code>dataCut</code> date string.</p>
<p>When the user selects Download OpenLineage events (JSON), the button enters a disabled <code>busy</code> state, clears any prior error, awaits <code>loadGraph()</code>, and calls <code>toOpenLineageEvents(graph, \`\${dataCut}T00:00:00Z\`)</code>. Anchoring every run event to <code>dataCut</code> at midnight UTC instead of the wall-clock click time keeps repeated downloads for the same data cut byte-identical. On success, it downloads <code>openlineage-run-events.json</code> and announces the event count via <code>useAnnouncer</code>. If <code>loadGraph</code> rejects (for example, if the governance Web Worker fails), it downloads nothing, renders an accessible <code>role="alert"</code> retry message, and lets the user click the button again once ready.</p>

<pre><code class="language-tsx">// components/platform/governance/OpenLineageDownload.tsx (lines 28-47)
const handleDownload = async () =&gt; {
  setBusy(true);
  setFailed(false);
  try {
    const events = toOpenLineageEvents(
      await loadGraph(),
      \`\${dataCut}T00:00:00Z\`
    );
    downloadFile(
      \`\${JSON.stringify(events, null, 2)}\\n\`,
      "openlineage-run-events.json",
      { mimeType: "application/json" }
    );
    announce(\`Downloaded \${events.length} OpenLineage run events.\`, "polite");
  } catch {
    setFailed(true);
  } finally {
    setBusy(false);
  }
};</code></pre>

<h3>Validating against vendored OpenLineage schemas with Ajv 2020-12</h3>
<p>Hand-written TypeScript interfaces catch typos inside one repository, not drift against an external JSON Schema specification. To prove the downloaded JSON actually conforms to the published OpenLineage schemas without making network calls during CI, the repository vendors five Apache 2.0 schema files under <code>__tests__/fixtures/schemas/openlineage-1.54.0/</code> (<code>OpenLineage.json</code>, <code>ColumnLineageDatasetFacet.json</code>, <code>SchemaDatasetFacet.json</code>, <code>OwnershipDatasetFacet.json</code>, and <code>JobTypeJobFacet.json</code>), pinned by tag, commit SHA, and per-file SHA-256 hashes in <code>SOURCE.md</code> (lines 1 to 34). Prettier ignores that fixture directory and <code>.gitattributes</code> marks the files <code>-text</code> so formatting and line endings never alter the vendored bytes.</p>
<p>Because those schemas declare JSON Schema draft 2020-12, <code>__tests__/helpers/openlineage-schema.ts</code> (lines 14 to 92) compiles them with <code>Ajv2020</code> from <code>ajv/dist/2020</code>. Strict mode stays enabled, <code>ajv.addKeyword("example")</code> registers the non-validation annotation keyword used in OpenLineage docs, and three focused format validators check <code>date-time</code> (ISO 8601 with timezone), <code>uri</code> (via <code>URL.canParse</code>), and <code>uuid</code>. In <code>__tests__/platform-openlineage-download.test.tsx</code> (lines 38 to 75), the test clicks the download button, parses the serialized JSON payload passed to <code>downloadFile</code>, asserts equality with <code>toOpenLineageEvents(graph, \`\${asOf}T00:00:00Z\`)</code>, and validates every emitted run event with <code>validateOpenLineage("runEvent", event)</code>. A second test simulates a rejected <code>loadGraph()</code> call, verifies the <code>role="alert"</code> message and zero downloads, and confirms that a second click succeeds and clears the alert.</p>

<h2>6. Regulatory context and honest engineering trade-offs</h2>
<p>Both features borrow vocabulary and field design from clinical data governance references, so it is worth being precise about what those primary authorities say and where a browser demo stops.</p>
<p>The <a href="https://www.fda.gov/media/166215/download">FDA final guidance on electronic systems, electronic records, and electronic signatures in clinical investigations</a> (nonbinding recommendations interpreting 21 CFR Part 11) describes audit trail entries that capture date and time, user identity and role, old value, new value, and reason for change, alongside retention of audit trails for review. Likewise, the <a href="https://www.ich.org/page/efficacy-guidelines">ICH E6</a> Good Clinical Practice guideline emphasizes interpretable audit trails that record initial entries, changes, reasons, workflow actions, unambiguous UTC timestamps, and traceable data transformations.</p>
<p>Our decision log fields (<code>reviewerRole</code>, <code>reason</code>, <code>timestamp</code>, <code>priorValue</code>, <code>newValue</code>, and the four-action transition history including <code>reset</code>) and column-lineage exports are modelled on those ideas, yet the browser implementation has clear, deliberate limits:</p>
<ul>
  <li>Browser <code>localStorage</code> is not a server-controlled, access-managed audit repository. Clearing site storage erases local review history, and a user can edit local JSON before uploading it elsewhere. Production clinical workflows require server-side append-only storage, authenticated user identities rather than a single synthetic role string, and validated change control.</li>
  <li>The four-pass FNV-1a UUIDv8 helper in <code>uuidOf</code> is intentionally lightweight and dependency-free for deterministic client-side run IDs. FNV-1a is a non-cryptographic hash, so it is suited to deterministic identifiers over a bounded dataset namespace rather than adversarial collision resistance.</li>
  <li><code>replayDecisionLog</code> proves that a given log and a given recorded suggestion set reproduce the same derived SDTM datasets byte for byte, but it assumes the underlying <code>suggesterVersion</code> and collected dataset generator stay pinned. Upgrading the derivation code itself requires a new golden baseline and explicit version bump.</li>
  <li>Vendoring OpenLineage schemas in <code>__tests__/fixtures/schemas/openlineage-1.54.0/</code> keeps CI fast, deterministic, and offline, at the cost of manual schema refreshes when adopting newer facet versions. Tracking exact SHA-256 digests in <code>SOURCE.md</code> makes those upgrades auditable rather than accidental.</li>
</ul>
<p>Treating provenance as testable data structures rather than UI decoration pays off even in a synthetic browser workbench. Recording <code>reset</code> makes the review log algebraically complete for replay, and validating downloaded OpenLineage JSON against vendored 2020-12 schemas catches contract drift in unit tests before a downstream catalog ever rejects a payload.</p>

<h2>References</h2>
<ul>
  <li><a href="https://raw.githubusercontent.com/OpenLineage/OpenLineage/1.54.0/spec/OpenLineage.json">OpenLineage RunEvent JSON Schema</a>: Primary JSON Schema definition for <code>RunEvent</code> vendored in <code>__tests__/fixtures/schemas/openlineage-1.54.0/OpenLineage.json</code>.</li>
  <li><a href="https://raw.githubusercontent.com/OpenLineage/OpenLineage/1.54.0/spec/facets/ColumnLineageDatasetFacet.json">OpenLineage ColumnLineageDatasetFacet JSON Schema</a>: Primary schema definition for <code>inputFields</code> and <code>DIRECT</code> / <code>INDIRECT</code> transformation metadata.</li>
  <li><a href="https://openlineage.io/docs/spec/facets/dataset-facets/column_lineage_facet/">OpenLineage Column Lineage Dataset Facet Documentation</a>: Specification guide for column-level lineage transformation types and subtypes.</li>
  <li><a href="https://www.rfc-editor.org/rfc/rfc9562.html">RFC 9562: Universally Unique IDentifiers (UUIDs)</a>: IETF standard defining version 8 (custom deterministic) UUID bit layout and variant bits.</li>
  <li><a href="https://www.fda.gov/media/166215/download">FDA Final Guidance: Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers</a>: Nonbinding U.S. FDA guidance on 21 CFR Part 11 audit trail fields and retention for review.</li>
  <li><a href="https://www.ich.org/page/efficacy-guidelines">ICH Efficacy Guidelines (ICH E6 Good Clinical Practice)</a>: International harmonized GCP guideline covering interpretable audit trails, UTC timestamps, and traceable data transformations.</li>
  <li><a href="https://github.com/fderuiter/deruiter.dev/pull/4563">PR #4563 (commit <code>a5ab87121</code>)</a>: Shipped deterministic decision log export, four-action replay with SHA-256 golden test, and on-demand Ajv-validated OpenLineage download.</li>
</ul>
`.trim(),
};
