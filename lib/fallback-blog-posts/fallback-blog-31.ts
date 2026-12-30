import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-31",
  slug: "protocol-lens-workers-and-revision-bound-win-ratio-specs",
  title:
    "Live USDM Protocol Validation Workers and Revision-Bound Win-Ratio Reporting Plans",
  dek: "How browser-side USDM and CDISC CORE lens checks run off the main thread without stale findings, and how content-hashed win-ratio specifications bind hierarchical endpoints to CDISC ARS reporting plans.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, cdisc, usdm, cdisc-ars, cdisc-core, ddf, win-ratio, web-workers, adam",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-17T23:30:00.000Z"),
  updated_at: new Date("2026-12-30T18:20:00.000Z"),
  body: `
<p>Protocol schedules and statistical analysis plans usually live in separate tools, and they start drifting the moment a study team adjusts a visit window or reorders a composite endpoint hierarchy. A schedule author can drop an epoch link on a main timeline and not hear about it until a batch conformance run fails days later. Meanwhile, a downstream reporting job can happily execute a win-ratio specification written against an older arm list or endpoint definition, producing clean-looking numbers that silently answer the wrong study revision.</p>

<p>Earlier posts in this pillar covered <a href="/blog/the-engine-checks-the-standard-not-the-study">running batch CDISC CORE checks in CI</a> and <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">validating exported artifacts against schemas</a>. Closing that gap inside <a href="/study-studio">Clinical Study Studio</a> and the <a href="/study-data">Study Data Pipeline</a> takes two tightly linked pieces: an off-thread browser validation host that catches structural Unified Study Definitions Model (USDM) defects while someone edits, and declarative win-ratio specifications cryptographically bound to the exact protocol revision before they turn into CDISC Analysis Results Standard (ARS) reporting plans.</p>

<h2>Off-thread protocol validation without stale findings</h2>

<p>Running full schema validation and rule checks on every keystroke inside a user interface thread creates two classic failures. Either heavy parsing stalls typing on large protocols, or overlapping asynchronous runs finish out of order so an older, slower validation pass overwrites a newer result after the author already fixed the mistake.</p>

<p>Separating the message contract, the scheduling logic, and the Web Worker bootstrap keeps both hazards under control. Every validation request carries a versioned command envelope, a monotonically increasing sequence number, the working protocol document, and an optional debounce delay that defaults to 200 milliseconds. Before the host inspects a document, it validates the envelope version, command kind, integer sequence bounds, and finite non-negative debounce window, discarding malformed payloads cleanly instead of throwing.</p>

<p>Ordering and cancellation rules do the real work once edits arrive in rapid bursts:</p>

<ul>
  <li>When a newer request lands while a debounce timer is still waiting, the host clears the pending timer and emits an explicit canceled response for the superseded sequence number.</li>
  <li>When a delayed request arrives out of order with a sequence number lower than the active run, the host drops it immediately with a canceled status.</li>
  <li>Because schema checks run asynchronously, the host verifies whether it has been disposed or superseded both before and after awaiting schema validation. A slow pass can never publish stale findings once a newer edit has taken over.</li>
</ul>

<p>Keeping all debounce, cancellation, and error-handling state inside a plain, framework-free host module also solves a practical portability problem. The Web Worker itself stays tiny: it wires incoming worker messages straight into the host and posts responses back out. In restricted browser contexts or headless test environments where workers are unavailable, the caller invokes the exact same host function on the main thread with a direct callback. Both paths preserve identical semantics, and neither the worker nor the host imports any UI layer that constructs the worker, avoiding circular bundle graphs.</p>

<h2>Fast browser lens checks alongside batch CDISC CORE conformance</h2>

<p>The <a href="https://www.cdisc.org/core">CDISC CORE Open Rules</a> project publishes machine-executable conformance checks across CDISC Foundational Standards, including Digital Data Flow (DDF) and USDM. Running the full Python CORE engine in continuous integration is essential for release gates, yet waiting for a full batch run is far too slow for interactive schedule authoring.</p>

<p>To surface the structural mistakes authors make most often as soon as an edit lands, the validation host runs a compact set of ported DDF lens checks in a fixed order right after schema validation:</p>

<ul>
  <li>Partial visit window definitions across schedule timelines, catching timings where only one or two of the window label, lower bound, and upper bound are filled in instead of all three or none.</li>
  <li>Fixed-reference timing mismatches, catching timings marked with the fixed-reference controlled terminology code whose target scheduled instance differs from their source scheduled instance.</li>
  <li>Unlinked main-timeline activities, catching scheduled activity instances sitting on the primary study timeline without an assigned study epoch.</li>
</ul>

<p>Each browser lens check emits the canonical CDISC CORE message text, rule identifier, CORE identifier, severity, JSON path, entity identifier, and entity type. That consistency means an author sees the exact same diagnostic wording during editing that CI will report later on the exported package, while valid reference studies produce zero lens findings and malformed documents degrade safely without crashing the worker.</p>

<h2>Declarative win-ratio specs and content-hashed staleness</h2>

<p>Live protocol checks keep the study definition structurally sound, yet statistical reporting still needs an explicit contract connecting study endpoints to execution. The <a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC Analysis Results Standard</a> defines machine-readable analysis metadata so reporting events, groupings, and methods can be described once and reproduced reliably. For hierarchical composite endpoints, the <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/multiple-endpoints-clinical-trials">FDA Multiple Endpoints in Clinical Trials guidance</a> stresses pre-specifying component ordering, clinical importance, and interpretation rules so multi-component outcomes stay transparent.</p>

<p>Rather than hardcoding composite hierarchies inside downstream reporting scripts, the workspace stores each win-ratio definition as a declarative specification validated continuously against the selected study version and design. Incomplete or broken definitions remain editable in draft state with structured findings and stay blocked from execution until every invariant passes:</p>

<ul>
  <li>Referential integrity against the active study design: the selected study version, study design, objective, objective-owned endpoint, optional estimand, analysis set, and distinct treatment and control arms must all resolve cleanly.</li>
  <li>Ordered component hierarchy and stratification rules: at least one component must declare a unique identifier, a unique hierarchical composite parameter code, a valid endpoint reference, a finite non-negative tie margin, and a measurement unit. Stratification factors must exist on the design and match the weighting rule (unstratified analyses forbid strata, while Mantel-Haenszel and equal-weight stratified analyses require at least one).</li>
  <li>Explicit statistical inference options: every runnable specification must declare a significance level strictly between zero and one, one-sided or two-sided testing, restricted or unrestricted win-ratio variance (allowing unrestricted variance only when unstratified), and an explicit tie-at-component policy for missing outcomes.</li>
</ul>

<p>The moment a specification reaches ready status, the workspace computes a canonical JSON content digest of the specification and bundles it with the workspace source digest, the USDM revision digest, and the workspace payload digest. Before executing or exporting statistical outputs, callers capture a detached evidence binding. Later, verifying that binding against the live workspace classifies the output into one of three clear states: current when every hash matches, provenance-changed when an unrelated workspace metadata field moved while the source, design, USDM revision, and analysis specification stayed identical, or stale with explicit reason codes whenever an arm, endpoint, tie margin, component order, or inference option changed.</p>

<h2>Translating declarative win-ratio specs into CDISC ARS reporting plans</h2>

<p>Downstream in <a href="/study-data">Study Data Pipeline</a>, the reporting planner consumes resolved win-ratio specifications without embedding study-specific endpoint lists. Before generating any reporting artifact, it validates each execution specification against the study definition and, when analysis datasets are loaded, verifies that the ADaM hierarchical composite endpoint dataset exists and contains every requested parameter code. It also checks that treatment comparisons target planned or actual treatment groupings, that both arms exist on the study definition, and that stratification variables match the design's randomization strata.</p>

<p>Once validation passes, the adapter translates those specifications into CDISC ARS structures: reusable grouping factors for treatment arms, hierarchy components, and strata, alongside data subsets, per-analysis specifications, table entries, and method descriptions carrying the exact significance level, sidedness, variance estimator, and missing-outcome policy. When several analyses share an identical component hierarchy or stratum definition, the adapter reuses one shared grouping definition rather than duplicating metadata.</p>

<p>Testing that path end to end across two distinct synthetic reference studies confirms that the adapter generalizes cleanly. A four-component hypertension composite ending in Week 12 systolic blood pressure change with a 5 mmHg tie margin and a structural heart composite covering death, disabling stroke, valve or heart-failure rehospitalization, and a 1-year symptom summary score with a 5-point tie margin both run through the exact same planner. Reversed arm comparisons, reordered component hierarchies, tie-margin equality boundaries, missing outcomes, and repeated runs all replay deterministically.</p>

<h2>Operational trade-offs and boundaries</h2>

<p>Splitting live browser lens checks from batch CI conformance is an intentional boundary. Running three high-signal DDF rules inside a worker catches the schedule defects an author is most likely to introduce while editing timings and timelines, and it finishes in milliseconds. It does not replace the full CDISC CORE engine in CI, which still checks the complete exported dataset and study metadata against the broader rule catalog.</p>

<p>Requiring explicit statistical inference options on every declarative specification also adds friction during early drafting. Leaving a significance level unset or omitting a variance mode keeps the specification blocked in draft status instead of silently falling back to two-sided 0.05 restricted variance. I prefer that friction because every statistical assumption belongs on the record, where hidden defaults inside a reporting script are easy to miss during review. Detached evidence bindings carry a similar discipline: they only stop silent drift when every renderer and exporter actually checks the binding before shipping a table. Keeping both the worker validation host and the content-hashed analysis specification on the same USDM workspace connects authoring to reporting, so protocol edits get checked as they happen and outdated tables flag themselves before anyone exports them. For more on off-thread browser guards, see <a href="/blog/resilient-web-workers-trusted-types-fallback-and-stale-response-guards">Resilient Web Workers, Trusted Types Fallbacks, and Stale Response Guards</a>.</p>
`.trim(),
};
