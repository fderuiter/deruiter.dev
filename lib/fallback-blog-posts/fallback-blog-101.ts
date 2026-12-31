import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-101",
  slug: "deterministic-reviewer-decision-log-replay-and-openlineage-export",
  title:
    "Deterministic Reviewer Decision Log Replay and Schema-Validated OpenLineage Export",
  dek: "How a four-action SDTM mapping review log with byte-identical SHA-256 replay pairs with on-demand OpenLineage column-lineage export checked against vendored JSON schemas.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, sdtm, adam, openlineage, provenance, deterministic-replay, audit-trail, json-schema, typescript",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-29T15:00:00.000Z"),
  updated_at: new Date("2026-12-31T20:45:00.000Z"),
  body: `
<p>Browser-based clinical data tools have a credibility gap whenever they display derived tables or lineage graphs without a portable record of how those outputs were produced. A practitioner can accept or override an SDTM column mapping on <a href="/study-data">Study Data Pipeline</a>, or trace a reporting metric back through collected variables on <a href="/platform/governance">Platform Governance</a>, yet neither screen proves reproducibility unless someone can export the decisions and lineage as plain JSON and verify them outside the interface.</p>

<p>One scope boundary needs to be explicit before walking through the architecture. Both <a href="/study-data">Study Data Pipeline</a> and the lineage export on <a href="/platform/governance">Platform Governance</a> are synthetic browser software demonstrations, not validated clinical systems. They run over synthetic study fixtures in client memory and browser storage, and this article makes no regulatory compliance claim about this site or any external tool.</p>

<p>Two complementary provenance tracks close that credibility gap without introducing a server database. On the study data side, a four-action review state machine records every reviewer transition so a standalone replay routine can rebuild derived SDTM datasets byte for byte. On the platform governance side, an on-demand export converts the full nine-stage column-lineage graph into OpenLineage run events with deterministic run identifiers and validates every emitted event against vendored JSON schemas in offline tests.</p>

<table>
  <thead>
    <tr>
      <th>Provenance track</th>
      <th>Failure mode addressed</th>
      <th>Core architectural invariant</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Mapping review decision log</td>
      <td>Reviewer overrides disappear inside browser state with no portable record of who changed what or why.</td>
      <td>Pure four-action reducer (accepted, edited, rejected, reset) appending frozen entries with prior value, new value, reviewer role, reason, and caller-supplied timestamp.</td>
    </tr>
    <tr>
      <td>Deterministic SDTM replay</td>
      <td>Exported logs cannot reconstruct derived tables identically, or omit withdrawn approvals after a reset.</td>
      <td>Fixed-key JSON serialization replayed through the exact same state machine and verified against a SHA-256 golden digest.</td>
    </tr>
    <tr>
      <td>Legacy browser decision handling</td>
      <td>Pre-existing local decisions lack timestamps and tempt teams into fabricating retroactive audit entries.</td>
      <td>Unlogged non-pending entries stay excluded from JSON export while an inline notice prompts the reviewer to re-review them if logging is wanted.</td>
    </tr>
    <tr>
      <td>OpenLineage column-lineage export</td>
      <td>Column dependencies stay trapped in bespoke UI graphs that external data catalogs cannot ingest.</td>
      <td>Two-namespace OpenLineage COMPLETE run events with canonical stage ordering, mapped direct and indirect transformations, and deterministic RFC 9562 UUID version 8 run IDs.</td>
    </tr>
    <tr>
      <td>Lazy export and schema validation</td>
      <td>Initial page loads pay full graph cost, and hand-written TypeScript types drift from external JSON Schema specs.</td>
      <td>On-demand graph computation anchored to data-cut midnight UTC, checked in offline unit tests against five vendored Apache 2.0 OpenLineage schemas under JSON Schema draft 2020-12.</td>
    </tr>
  </tbody>
</table>

<h2>1. Deterministic decision log export and replay</h2>

<p>In the recorded mapping review workflow on <a href="/study-data">Study Data Pipeline</a>, each raw collected column starts with one committed mapping suggestion in the pending state. A reviewer has four explicit actions available: accept the suggested target domain and variable, edit the target domain and variable with a required rationale, reject the suggestion with a required rationale so it stays excluded from derived SDTM output, or reset a previously reviewed suggestion back to pending.</p>

<p>Keeping that review history exportable without a backend database works cleanly when the log lives inside the pure reducer state rather than as a side effect bolted onto click handlers. Every valid transition updates the suggestion entry, clears any prior validation error, and appends one frozen log record capturing the suggestion identifier, the action taken, the reviewer role, the rationale text, the caller-supplied decision timestamp, the prior status and target mapping, and the new status and target mapping. Validation failures such as an unknown suggestion identifier, a blank target domain or variable during an edit, or a missing rationale on an edit or rejection return a structured error while leaving both the mapping entries and the decision log untouched.</p>

<p>Serialization follows strict determinism rules. The exporter writes every top-level field (including an explicit synthetic flag, the study identifier, the suggester version, and the ordered entry list) and every nested prior and new value object in a single fixed key order, formatted with consistent indentation and a trailing newline. Because timestamps come from the stored decision entries rather than reading the wall clock at download time, exporting the same review state twice always produces identical bytes.</p>

<p>Replay runs the exact inverse pipeline. Each logged entry translates back into a structured review action carrying its original suggestion identifier, timestamp, reviewer role, and target fields. The replay routine first verifies that the log's study identifier and suggester version match the recorded suggestion set, throwing immediately with a contextual mismatch error if either differs. It then folds the entire log sequentially through the same review reducer starting from a clean initial state, aborting with a one-indexed entry error if any logged transition fails validation. Finally, it builds the accepted mapping table from the resulting state and derives the SDTM datasets from the collected tables.</p>

<h2>2. Why the fourth reset action is mathematically required</h2>

<p>A common shortcut when designing review logs is to record only the three terminal outcomes: accepted, edited, and rejected. That shortcut looks clean on paper until a reviewer changes their mind and resets a row they previously approved or edited. Consider a reviewer who accepts the site identifier mapping at 09:00 and then resets it back to pending at 09:05 because they need to verify a protocol amendment. In the live interface, that column is now pending, so the accepted mapping table excludes it and the derived SDTM dataset does not contain the site identifier column.</p>

<p>If reset transitions are omitted from the log, the exported history still ends with the 09:00 acceptance entry. Replaying that three-action log over a fresh initial state applies the acceptance, leaves the variable approved, and emits a column that the reviewer explicitly withdrew. Replay fidelity breaks because the review state machine has four reachable statuses (pending, accepted, edited, and rejected), and any transition back into pending carries state-changing information that cannot be reconstructed if dropped from the history.</p>

<p>Recording reset as the fourth explicit log action closes that mathematical gap. When a reviewer resets an item, the reducer restores the original suggested domain and variable, sets status back to pending, clears the rationale, and appends a reset entry capturing the prior approved or edited state alongside the restored pending state. When replay encounters that entry, it dispatches the reset transition before building the accepted mapping table, reproducing the exact exclusion seen in the live session.</p>

<h3>Five invariants locked down by the SHA-256 golden replay check</h3>

<p>Rather than trusting unit tests that only inspect object shapes in memory, a golden replay suite locks down five concrete properties over a synthetic decision log fixture and a committed golden output derived from an eight-subject synthetic study:</p>

<ul>
  <li>Replaying the same synthetic log twice produces the exact same SHA-256 digest as the committed golden file both times, proving deterministic byte-for-byte SDTM dataset derivation.</li>
  <li>A fixture covering one accepted mapping, one edited mapping, and one rejected mapping confirms that only the two approved variables enter the derived datasets while the rejected age variable never appears.</li>
  <li>Mutating only the free-text rationale on the edited entry produces a distinct log document whose replayed derived dataset bytes remain strictly equal to the unmodified log, proving that reviewer commentary is preserved in the audit export without perturbing derived data values.</li>
  <li>Appending a reset entry immediately after an acceptance replays back to an empty derived dataset list, proving that withdrawing an approval removes the variable cleanly from downstream output.</li>
  <li>Supplying a mismatched study identifier, a mismatched suggester version, or an unknown suggestion identifier fails immediately with an explicit error naming either the study and version mismatch or the failing log entry index.</li>
</ul>

<h2>3. Browser export behavior and honest legacy decision handling</h2>

<p>Wire-level determinism loses much of its value if the browser interface silently exports an incomplete history. An upgrade edge case appears whenever a browser already holds saved review decisions in local storage from an earlier session created before decision logging existed. Those legacy entries have a non-pending status, yet they carry no recorded decision timestamp or transition history.</p>

<p>Fabricating synthetic timestamps during export would violate basic provenance hygiene by inventing audit dates that never happened. Instead, the review interface compares the set of suggestion identifiers present in the decision log against all currently reviewed suggestions. Whenever one or more non-pending suggestions have no corresponding log entry, the exporter leaves them out of the JSON file and displays a visible inline notice explaining how many earlier decisions lack log records and inviting the reviewer to re-review those rows if they want them captured. The export button stays disabled while the log is empty, downloads a study-scoped JSON file when clicked, and sends a polite live-region announcement reporting the exact count of exported decisions so screen-reader users receive clear confirmation without losing focus.</p>

<h2>4. OpenLineage run event generation for nine-stage column lineage</h2>

<p>Decision logs capture human judgment at the mapping boundary. Once clinical data flows across nine stages (collected, SDTM, ADaM, bronze, silver, gold, semantic metric, business measure, and report), a second provenance problem appears: exporting the resulting column-level dependency graph in an open specification that external metadata catalogs such as Marquez or DataHub can ingest without custom parsers.</p>

<p>Converting the internal lineage graph into an array of OpenLineage COMPLETE run events (one event per computed dataset) relies on four structural choices that keep the output deterministic and interoperable:</p>

<ul>
  <li>Upstream study stages (collected, SDTM, and ADaM) are assigned to a study-data-pipeline namespace, while downstream warehouse, metric, measure, and report stages belong to a clinical-platform namespace. That split reflects the operational boundary between study-specific data derivation and cross-study analytics while preserving cross-namespace input field references whenever a bronze table reads from collected study columns.</li>
  <li>The event generator validates the supplied event timestamp against a strict ISO 8601 date-time pattern with an explicit timezone offset, throwing a range error on malformed input. It groups nodes and incoming edges by target dataset, orders emitted events along the canonical nine-stage pipeline sequence with lexical tie-breaking by dataset name, and sorts input references and dataset owners lexically so output order never depends on runtime object iteration.</li>
  <li>Every internal dependency edge maps onto the OpenLineage Column Lineage Dataset Facet vocabulary while preserving the original internal label as its description. Direct value pass-through and display edges map to DIRECT IDENTITY, aggregations, counts, month spreads, and measures map to DIRECT AGGREGATION, and general derivations map to DIRECT TRANSFORMATION. Row filtering maps to INDIRECT FILTER, grouping and time-key dependencies map to INDIRECT GROUP_BY, and lookup joins map to INDIRECT JOIN.</li>
  <li>Each event run identifier is computed deterministically as an <a href="https://www.rfc-editor.org/rfc/rfc9562.html">RFC 9562</a> UUID version 8 value derived from the namespace, dataset name, and event timestamp using four seeded 32-bit FNV-1a passes, setting the version nibble to 8 and the RFC 9562 variant bits to binary 10. Using random version 4 UUIDs would cause every export to differ byte-for-byte even when neither the lineage graph nor the data cut changed.</li>
</ul>

<p>Each emitted event declares its producer URI, specification schema URL, batch task job-type facet identifying the integration layer, and output dataset facets for schema fields, optional accountable role ownership, and column-level lineage. These structures follow the <a href="https://raw.githubusercontent.com/OpenLineage/OpenLineage/1.54.0/spec/OpenLineage.json">OpenLineage RunEvent JSON Schema</a> and the <a href="https://openlineage.io/docs/spec/facets/dataset-facets/column_lineage_facet/">OpenLineage Column Lineage Dataset Facet specification</a>.</p>

<h2>5. Lazy full-graph download and offline JSON Schema 2020-12 validation</h2>

<p>Computing the complete column-lineage graph across all nine stages is heavier than rendering the initial summary view on <a href="/platform/governance">Platform Governance</a>. Deferring that computation behind an asynchronous loader callback keeps initial page loads light while still giving practitioners full-graph export on demand.</p>

<p>When a visitor triggers the OpenLineage JSON download, the button enters a disabled busy state, clears any prior error banner, awaits the lazy graph computation, and passes the graph to the event generator anchored to the active data-cut date at midnight UTC. Anchoring event times to the data cut rather than the click timestamp ensures repeated downloads for the same cut stay byte-identical. On success, the browser downloads the formatted JSON file and announces the exported run-event count via the polite live region. If the background graph loader rejects (for instance, if the Web Worker fails), nothing downloads, an accessible alert banner explains the failure, and the button returns to an interactive state so the user can retry cleanly.</p>

<h3>Validating emitted payloads against vendored OpenLineage schemas</h3>

<p>Hand-written TypeScript interfaces catch internal typos, yet they cannot prove conformance against an external JSON Schema specification maintained by another community. Fetching remote schemas during test runs would make CI flaky and network-dependent. Instead, the test suite vendors five Apache 2.0 OpenLineage schema documents (the core RunEvent schema plus the column lineage, schema, ownership, and job-type facet schemas), pinned by upstream release tag, commit digest, and per-file SHA-256 hashes in a local provenance manifest. Formatting tools ignore the vendored fixture directory and binary line-ending attributes keep the upstream bytes untouched.</p>

<p>Because those OpenLineage schemas declare JSON Schema draft 2020-12, the test helper compiles them with a draft 2020-12 validator in strict mode, registers the non-validation example annotation keyword used in OpenLineage docs, and attaches three focused format validators for ISO 8601 date-times with timezones, URIs, and UUIDs. End-to-end component tests click the download button, parse the exact serialized JSON string passed to the browser download helper, verify equality against the deterministic event array for the active data cut, and validate every emitted run event against the compiled RunEvent schema. A paired failure test simulates a rejected graph load, confirms zero downloads and an accessible alert message, and verifies that a subsequent click succeeds and clears the alert.</p>

<h2>6. Regulatory context and honest engineering trade-offs</h2>

<p>Both provenance exports borrow field names and structural discipline from clinical data governance references, so it is important to separate what primary authorities actually state from what a client-side demonstration provides.</p>

<p>The <a href="https://www.fda.gov/media/166215/download">FDA final guidance on electronic systems, electronic records, and electronic signatures in clinical investigations</a> provides nonbinding U.S. regulatory recommendations interpreting 21 CFR Part 11. It describes audit trail entries capturing date and time, user identity and role, prior value, new value, and reason for change, alongside retaining audit trails in human-readable form for review. Separately, the <a href="https://www.ich.org/page/efficacy-guidelines">ICH E6</a> Good Clinical Practice guideline (an international harmonized guideline adopted across participating regulatory regions) emphasizes interpretable audit trails that capture initial entries, changes, reasons, workflow actions, unambiguous UTC timestamps, and traceable data transformations.</p>

<p>Modeling the review log and column-lineage export on those concepts makes the architecture concrete for peer engineers, while four explicit operational limits remain:</p>

<ul>
  <li>Browser local storage is not a server-controlled, access-managed audit repository. Clearing site storage deletes local review history, and anyone can edit a downloaded JSON file before uploading it elsewhere. Production clinical workflows require server-side append-only storage, authenticated individual user accounts rather than a synthetic role label, and validated change control.</li>
  <li>The four-pass FNV-1a UUID version 8 generator is intentionally tiny and dependency-free for deterministic client-side run identifiers. Because FNV-1a is a non-cryptographic hash, it fits bounded dataset namespaces where deterministic identity is the goal, not adversarial collision resistance.</li>
  <li>Deterministic replay proves that a given log and a given recorded suggestion set reproduce identical derived SDTM bytes, yet it assumes the underlying suggester version and derivation logic remain pinned. Upgrading derivation rules requires bumping the version identifier and establishing a new golden baseline.</li>
  <li>Vendoring upstream OpenLineage schemas keeps CI fast, deterministic, and offline at the cost of manual schema refreshes when adopting newer facet releases. Recording per-file SHA-256 digests makes each schema upgrade explicit and reviewable.</li>
</ul>

<h2>7. Practical adoption checklist for clinical data teams</h2>

<p>Teams building reviewable mapping tools or lineage exports can adopt these patterns incrementally without rewriting an entire platform:</p>

<ol>
  <li>Model human review state as a pure reducer that appends frozen transition records containing prior value, new value, reviewer identity, rationale, and caller-supplied timestamp, including an explicit reset action for any transition back to pending.</li>
  <li>Serialize exported decision logs with fixed key ordering and stored timestamps, then add a single SHA-256 golden replay test that folds the log back through the exact same reducer and asserts byte-identical derived output plus rationale-change invariance.</li>
  <li>Handle pre-logging legacy records honestly by flagging unlogged state in the UI rather than inventing retroactive timestamps on export.</li>
  <li>Separate study-pipeline and analytics-platform namespaces in OpenLineage exports, sort stages and inputs deterministically, and anchor run timestamps and UUID version 8 run identifiers to the data cut so repeated exports stay reproducible.</li>
  <li>Vendor the exact upstream JSON Schema files you target with SHA-256 provenance records and validate serialized export payloads in offline unit tests under strict JSON Schema draft 2020-12 checking.</li>
</ol>

<h2>References</h2>

<ul>
  <li><a href="https://raw.githubusercontent.com/OpenLineage/OpenLineage/1.54.0/spec/OpenLineage.json">OpenLineage RunEvent JSON Schema</a> (primary JSON Schema draft 2020-12 definition for OpenLineage run events).</li>
  <li><a href="https://raw.githubusercontent.com/OpenLineage/OpenLineage/1.54.0/spec/facets/ColumnLineageDatasetFacet.json">OpenLineage ColumnLineageDatasetFacet JSON Schema</a> (primary schema definition for input fields and direct or indirect transformation metadata).</li>
  <li><a href="https://openlineage.io/docs/spec/facets/dataset-facets/column_lineage_facet/">OpenLineage Column Lineage Dataset Facet Documentation</a> (specification guide for column-level lineage transformation types and subtypes).</li>
  <li><a href="https://www.rfc-editor.org/rfc/rfc9562.html">RFC 9562: Universally Unique IDentifiers (UUIDs)</a> (IETF standard defining version 8 custom deterministic UUID layout and variant bits).</li>
  <li><a href="https://www.fda.gov/media/166215/download">FDA Final Guidance: Electronic Systems, Electronic Records, and Electronic Signatures in Clinical Investigations: Questions and Answers</a> (nonbinding U.S. FDA guidance on 21 CFR Part 11 audit trail fields and retention for review).</li>
  <li><a href="https://www.ich.org/page/efficacy-guidelines">ICH Efficacy Guidelines (ICH E6 Good Clinical Practice)</a> (international harmonized GCP guideline covering interpretable audit trails, unambiguous UTC timestamps, and traceable data transformations).</li>
</ul>
`.trim(),
};
