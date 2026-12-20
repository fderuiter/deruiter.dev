import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-31",
  slug: "protocol-lens-workers-and-revision-bound-win-ratio-specs",
  title:
    "From live USDM protocol checks to revision-bound win-ratio reporting plans",
  dek: "How Clinical Study Studio runs debounced USDM and CDISC CORE lens checks in a Web Worker and binds declarative win-ratio analysis specs to content-hashed protocol revisions for CDISC ARS reporting plans.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, cdisc, usdm, cdisc-ars, cdisc-core, ddf, win-ratio, web-workers, adam",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-12-17T23:30:00.000Z"),
  updated_at: new Date("2026-12-17T23:30:00.000Z"),
  body: `
<p>Protocol schedules and statistical analysis plans usually live in separate tools, and they drift apart the moment a study team edits a visit window or adjusts an endpoint hierarchy. A schedule editor might drop an epoch reference on a main timeline without noticing until batch conformance checks run days later. Meanwhile, a downstream reporting script might still execute a composite endpoint specification written against an older arm or endpoint list, returning numbers that look clean while silently answering the wrong study revision.</p>
<p>Earlier posts in this pillar covered <a href="/blog/the-engine-checks-the-standard-not-the-study">running batch CDISC CORE checks in CI</a> and <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">validating exported artifacts against schemas</a>. Two recent commits on <code>main</code> close the loop inside Study Workspace so protocol authoring and reporting plan execution share one typed chain. Commit <code>ef428c3d</code> (PR #4355) added a debounced Web Worker validation host with ported CDISC CORE lens rules for USDM documents. Commit <code>94a36f28</code> (PR #4358) added <code>WorkspaceAnalysisSpec</code> with content-hashed staleness checks and a win-ratio adapter that turns declarative workspace specs into CDISC ARS reporting plans.</p>

<h2>Debounced USDM and lens checks in a shared validation host</h2>
<p>Running schema validation and rule checks on every keystroke inside a React component either stalls typing or lets slow async runs overwrite newer results when responses return out of order. I separated the message contract, the scheduling host, and the worker bootstrap into three small modules under <code>components/study-workspace/</code>.</p>
<p><code>components/study-workspace/validation-protocol.ts</code> defines protocol version 1 (<code>STUDY_VALIDATION_PROTOCOL_VERSION = 1</code>) and two command kinds: <code>validate</code> and <code>cancel</code>. Every <code>validate</code> command carries a monotonically increasing non-negative safe integer <code>sequenceId</code>, the working document payload, and an optional <code>debounceMs</code> override. Responses come back as <code>result</code>, <code>canceled</code>, or <code>error</code> with the matching <code>sequenceId</code>. Before the host touches any payload, <code>parseStudyValidationCommand</code> checks the protocol version, command kind, integer bounds on <code>sequenceId</code>, and finite non-negative bounds on <code>debounceMs</code>, returning <code>null</code> on malformed input.</p>
<p><code>components/study-workspace/validation-host.ts</code> implements <code>createStudyValidationHost</code>. By default it waits 200ms (<code>DEFAULT_VALIDATION_DEBOUNCE_MS = 200</code>) before calling <code>validateUsdmV4Document</code> and <code>runStudyLensRules</code>. When a newer command arrives while a timer is pending, the host clears the timer and emits a <code>canceled</code> response for the superseded <code>sequenceId</code>. If an older command arrives out of order with a <code>sequenceId</code> lower than <code>activeSequenceId</code>, the host drops it immediately with a <code>canceled</code> message. Because schema validation is async, the host also checks <code>disposed || activeSequenceId !== sequenceId</code> both before and after <code>await validateSchema(document)</code> so a slow run can never publish stale findings after a newer edit has already taken over:</p>

<pre><code class="language-typescript">const start = now();
try {
  const schemaIssues = await validateSchema(document);
  if (disposed || activeSequenceId !== sequenceId) {
    send({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "canceled",
      sequenceId,
    });
    return;
  }

  const lensFindings = runLens(document);
  const elapsedMs = Math.max(0, now() - start);

  send({
    protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
    kind: "result",
    sequenceId,
    schemaIssues,
    lensFindings,
    elapsedMs,
  });
} catch (error) {
  if (disposed || activeSequenceId !== sequenceId) {
    send({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "canceled",
      sequenceId,
    });
    return;
  }
  const message =
    error instanceof Error ? error.message : "Validation failed.";
  send({
    protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
    kind: "error",
    sequenceId,
    message,
  });
}</code></pre>

<p>The worker itself in <code>components/study-workspace/validation.worker.ts</code> is 22 lines. It creates one host wired to <code>self.postMessage</code> and forwards <code>onmessage</code> payloads straight into <code>host.receive(message.data)</code>. Because all debounce, cancellation, and error handling live inside <code>createStudyValidationHost</code>, a worker-less environment (Vitest or a restricted browser context) calls the exact same host function on the main thread with a callback instead of <code>postMessage</code>. Both execution paths keep identical semantics, and neither the host nor the worker imports any React component or client module that constructs the worker, avoiding circular chunk graphs in Webpack.</p>

<h2>Porting CDISC CORE DDF rules to browser lens checks</h2>
<p>The <a href="https://www.cdisc.org/core">CDISC CORE Open Rules</a> project publishes machine-executable conformance rules for CDISC Foundational Standards, including DDF and USDM. Full CORE runs in CI as a Python engine against exported packages, which is too slow for live feedback while editing a schedule of activities. To surface common structural defects as soon as an edit lands, <code>lib/study-workspace/internal/lens/index.ts</code> registers three ported DDF rules in <code>STUDY_LENS_RULES</code> and runs them in fixed order through <code>runStudyLensRules</code>:</p>
<ul>
  <li><code>DDF00006</code> (<code>CORE-000402</code>) in <code>lib/study-workspace/internal/lens/ddf00006.ts</code>: checks every <code>Timing</code> object across schedule timelines and flags any timing where <code>windowLabel</code>, <code>windowLower</code>, and <code>windowUpper</code> are only partially populated (one or two present instead of all three or none).</li>
  <li><code>DDF00007</code> (<code>CORE-000403</code>) in <code>lib/study-workspace/internal/lens/ddf00007.ts</code>: checks every <code>Timing</code> whose <code>type.code</code> is <code>C201358</code> (Fixed Reference) and flags cases where <code>relativeToScheduledInstanceId</code> is populated and differs from <code>relativeFromScheduledInstanceId</code>.</li>
  <li><code>DDF00080</code> (<code>CORE-000870</code>) in <code>lib/study-workspace/internal/lens/ddf00080.ts</code>: checks every <code>ScheduledActivityInstance</code> inside a timeline with <code>mainTimeline: true</code> and flags instances whose <code>epochId</code> is missing or empty.</li>
</ul>
<p>Each rule emits the canonical CDISC CORE message string, rule ID, CORE ID, severity, JSON path, entity ID, and entity type. The 604-line test suite in <code>__tests__/study-workspace-lens.test.ts</code> verifies all three canonical messages, confirms that <code>DEMO_301_USDM</code> produces zero lens findings, checks malformed or null document inputs without throwing, and exercises the 200ms debounce and <code>sequenceId</code> cancellation paths in <code>createStudyValidationHost</code>.</p>

<h2>Declarative analysis specs and content-hashed staleness</h2>
<p>Live protocol checks keep the USDM document structurally sound, yet statistical reporting still needs an explicit contract connecting study endpoints to analysis execution. The <a href="https://www.cdisc.org/standards/foundational/analysis-results-standard">CDISC Analysis Results Standard</a> defines machine-readable analysis metadata so reporting events, groupings, and methods can be described once and executed consistently. For hierarchical composite endpoints, the <a href="https://www.fda.gov/regulatory-information/search-fda-guidance-documents/multiple-endpoints-clinical-trials">FDA Multiple Endpoints in Clinical Trials guidance</a> (docket FDA-2016-D-4460) emphasizes pre-specifying component ordering, clinical importance, and interpretation rules so multi-component outcomes stay transparent.</p>
<p>In <code>lib/study-workspace/internal/analysis-spec.ts</code>, a win-ratio specification is stored inside the workspace as a <code>WorkspaceAnalysisSpec</code> and checked against the selected USDM study version and design by <code>resolveWorkspaceAnalysisSpec</code>. Incomplete or broken specs stay editable in <code>draft</code> status with structured findings and never execute until every check passes. A spec reaches <code>ready</code> status only when every reference and statistical option passes:</p>
<ul>
  <li>Design and USDM references: <code>studyVersionId</code> and <code>studyDesignId</code> must match the active workspace selection; <code>objectiveId</code>, <code>endpointId</code> (belonging to that objective), optional <code>estimandId</code>, <code>analysisSetId</code>, and distinct treatment and control arm IDs must all exist on the selected design.</li>
  <li>Component hierarchy and strata: at least one component with a unique ID, unique <code>ADHCE</code> <code>paramcd</code>, valid endpoint reference, finite non-negative tie margin, and measurement unit; stratification factors must exist on the design and match the weighting mode (<code>unstratified</code> forbids strata, while <code>mantel-haenszel</code> and <code>equal</code> require at least one).</li>
  <li>Explicit inference options: every runnable spec must state <code>alpha</code> strictly in <code>(0, 1)</code>, <code>sided</code> (<code>two-sided</code> or <code>one-sided</code>), <code>winRatioVariance</code> (<code>restricted</code> or <code>unrestricted</code>, with <code>unrestricted</code> allowed only for unstratified analyses), and <code>missingOutcomePolicy</code> set to <code>tie-at-component</code>.</li>
</ul>
<p>When <code>resolveWorkspaceAnalysisSpec</code> returns <code>ready</code>, it hashes the canonical JSON of the spec via <code>computeWorkspaceAnalysisSpecDigest</code> (backed by <code>usdmContentHash</code>) and bundles the digest with the workspace source hash, USDM revision hash, and payload hash. Before running or exporting results, callers create a detached binding with <code>bindWorkspaceAnalysisEvidence</code> and later verify it against the current workspace with <code>checkWorkspaceAnalysisEvidence</code>:</p>

<pre><code class="language-typescript">export function checkWorkspaceAnalysisEvidence(
  workspace: StudyWorkspace,
  binding: WorkspaceAnalysisEvidenceBinding
): WorkspaceAnalysisEvidenceStatus {
  const reasons: WorkspaceAnalysisStaleReason[] = [];
  if (binding.sourceSha256 !== workspace.source.sha256) {
    reasons.push("different-source");
  }
  if (
    binding.studyVersionId !== workspace.selection.studyVersionId ||
    binding.studyDesignId !== workspace.selection.studyDesignId
  ) {
    reasons.push("different-design");
  }
  if (binding.usdmSha256 !== workspace.revision.sha256) {
    reasons.push("study-changed");
  }
  const spec = workspace.analyses.find(
    (item) => item.id === binding.analysisId
  );
  if (!spec) {
    reasons.push("analysis-removed");
  } else if (!reasons.includes("different-design")) {
    const resolved = resolveWorkspaceAnalysisSpec(
      workspace,
      binding.analysisId
    );
    if (resolved.status !== "ready") {
      reasons.push("analysis-not-ready");
    } else if (
      resolved.specSha256 !== binding.specSha256 ||
      resolved.spec.kind !== binding.kind ||
      resolved.spec.schemaVersion !== binding.schemaVersion ||
      resolved.spec.methodVersion !== binding.methodVersion
    ) {
      reasons.push("spec-changed");
    }
  }
  if (reasons.length > 0) {
    return { status: "stale", reasons };
  }
  return binding.workspaceRevisionId === workspace.revision.id &amp;&amp;
    binding.payloadSha256 === workspace.revision.payloadSha256
    ? { status: "current" }
    : { status: "provenance-changed" };
}</code></pre>

<p>Editing an endpoint, changing a tie margin, or reordering two components flips <code>usdmSha256</code> or <code>specSha256</code> and marks the evidence <code>stale</code> with explicit reason codes. When an unrelated workspace payload field changes while the source, design, USDM revision, and spec digest stay identical, the check returns <code>provenance-changed</code> so callers can keep valid statistics.</p>

<h2>Adapting workspace win-ratio specs into CDISC ARS reporting plans</h2>
<p>Downstream in <code>lib/study-data/internal/tlf/plan.ts</code>, the reporting engine consumes resolved workspace specs without hardcoding study-specific hierarchies. <code>validateWorkspaceWinRatioSpecs</code> checks each <code>WorkspaceWinRatioExecutionSpec</code> against the study definition and, when datasets are present, confirms that the ADaM <code>ADHCE</code> dataset exists and contains every requested <code>PARAMCD</code>. It also verifies that <code>comparison.groupingId</code> maps to <code>TRT01P</code> or <code>TRT01A</code>, that both arms exist in the study definition, and that stratification variables match the design randomization strata.</p>
<p>Once validated, <code>adaptWorkspaceWinRatioSpecs</code> turns the declarative specs into CDISC ARS structures: grouping factors for treatment arms, hierarchy components, and strata; data subsets; per-analysis specs; table entries; and analysis method descriptions carrying the exact <code>alpha</code>, sidedness, variance estimator, and missing-outcome rule. When multiple win-ratio specs share an identical component hierarchy or stratum definition, the adapter reuses one shared grouping definition across those analyses. Inside <code>buildReportingPlan</code>, passing <code>options.winRatioSpecs</code> runs <code>validateWorkspaceWinRatioSpecs</code> (throwing a <code>RangeError</code> on any finding) and plugs the adapted ARS output directly into the reporting plan in place of the legacy fallback comparison.</p>
<p>The 728-line test suite in <code>__tests__/study-data-win-ratio-workspace.test.ts</code> checks this path end to end on both <code>DEMO-301</code> (four components ending with continuous Week 12 SBP change and a 5 mmHg tie margin) and <code>TAVR-SAVR</code> (death, disabling stroke, valve-related or heart-failure rehospitalisation, and 1-year VSFS overall summary change with a 5-point tie margin). It verifies numerical parity with the existing fixtures, reversed arm comparisons, reordered component hierarchies, tie-margin equality, missing outcomes, forwarded inference options, ARS separation, and deterministic replay across runs.</p>

<h2>Trade-offs and boundaries</h2>
<p>Splitting live browser checks from batch CI conformance is a deliberate boundary. The three ported DDF rules in <code>STUDY_LENS_RULES</code> catch the schedule defects an author is most likely to introduce while editing timings and timelines, and they run in milliseconds in a worker. They do not replace the full CDISC CORE engine in CI, which still checks the complete exported dataset and study metadata against the broader rule catalog.</p>
<p>Requiring explicit inference options on every <code>WorkspaceAnalysisSpec</code> also adds friction when drafting a new analysis. A spec with <code>alpha: null</code> or an unset variance mode stays blocked in <code>draft</code> until an engineer fills it in, which is slower than silently defaulting to two-sided 0.05 restricted variance. I prefer that friction because a declarative reporting spec should put every statistical assumption on the record. Hidden defaults inside an adapter are hard to audit later. Likewise, detached evidence bindings only protect against drift when callers check <code>checkWorkspaceAnalysisEvidence</code> before rendering or exporting results. Keeping both the worker lens host and the content-hashed analysis spec on the same USDM workspace links authoring and reporting: protocol edits get checked as they happen, and any reporting output tied to an older revision flags itself as stale before anyone exports the table.</p>
`.trim(),
};
