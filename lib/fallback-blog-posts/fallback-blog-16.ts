import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-16",
  slug: "the-engine-checks-the-standard-not-the-study",
  title:
    "Separating CDISC CORE Conformance From Study-Specific Data Quality Checks",
  dek: "Running CDISC's open-source conformance engine against sixteen deliberately broken clinical datasets left twelve scenarios unchanged. Here is how to split standard conformance from protocol data quality and keep cached validation results from going stale.",
  pillar: "clinical-data-engineering",
  tags: "cdisc, cdisc-core, sdtm, clinical-data-quality, conformance, data-validation, traceability",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-27T12:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:00:00.000Z"),
  body: `
<p>A clinical standards conformance engine answers whether a dataset obeys the structural rules of a published specification such as SDTMIG, while study-specific data quality rules answer whether the recorded clinical facts make sense for that protocol. Running CDISC's open-source Open Rules Engine (CORE) over sixteen deliberately broken versions of a synthetic trial confirmed how sharp that boundary is: for twelve of the sixteen injected defects, the conformance engine produced output identical to the clean run. Treating structural conformance as proof of clean study data leaves major clinical defects completely unseen.</p>

<p>Understanding where standard conformance stops and study quality begins saves engineering teams from two expensive mistakes: duplicating hundreds of official standard rules by hand, and assuming a clean conformance report means a dataset is ready for statistical analysis or regulatory review.</p>

<h2>Testing conformance rules with sixteen injected study defects</h2>

<p>The <a href="/study-data">Study Data Pipeline</a> on this site includes a defect injection menu built around sixteen ways real trial data breaks during collection and integration. The scenarios include an adverse event starting on February 30, a screen failure re-enrolled under the same subject identifier, a vital sign entered twice at the same visit, biological sex recorded as FEMALE instead of the standard single-letter code, a laboratory unit that shifts mid-study, a missing baseline measurement, and a death during treatment.</p>

<p>Each scenario declares which local quality checks should fire and how downstream derivations should react to the corrupt record. The pipeline's own checks caught all sixteen scenarios as expected, which proved very little on its own because the scenarios and the checks were written by the same hand. To get an independent reading, I ran CDISC CORE over the clean baseline study and over every single injected defect scenario, then compared the two outputs side by side.</p>

<h2>What CDISC CORE caught and what it ignored</h2>

<p>On the clean baseline run, CORE evaluated 430 SDTM rules. Of those, 282 passed, 136 did not apply to the domains present in this study, 9 reported findings already documented in the pipeline's list of known, justified exceptions, and 3 encountered internal engine errors.</p>

<p>When I ran the exact same rule set against all sixteen defective variants of the study, twelve of the sixteen produced findings identical to the clean run. Only four scenarios changed the engine's output at all:</p>

<ul>
  <li>An impossible calendar date on an adverse event caused CORE to flag a missing study epoch, because no epoch can be derived from a date that never existed. The engine pointed at the right row for an indirect structural reason.</li>
  <li>A rescreened subject sharing an existing identifier was caught directly. The subject identifier ceased to be unique in demographics, and the supplemental qualifier keys ceased to be unique per subject.</li>
  <li>Death during treatment and early withdrawal before Week 12 altered the value reported inside a disposition finding that was already present on the clean run, without surfacing a new rule violation.</li>
</ul>

<p>Meanwhile, the duplicated vital sign, the non-standard sex value outside the F and M codelist, the mid-study laboratory unit shift, and the missing baseline measurement produced zero new conformance findings. From the engine's point of view, those datasets looked structurally indistinguishable from the clean study.</p>

<h2>Why standard conformance and study data quality are separate layers</h2>

<p>That silence makes complete sense once you look at the question each layer is built to answer. A published conformance engine checks whether datasets match the shape defined by the implementation guide: required variables are present, domain keys are unique, cross-domain references resolve, and dates follow ISO formatting rules. Regulatory reviewers ask those structural questions first because malformed tables break every downstream review tool.</p>

<p>Protocol-specific data integrity asks a different set of questions. Should a subject ever have two identical systolic blood pressure readings at the exact same visit timestamp? Is a baseline measurement required before dosing begins? Did a laboratory vendor silently switch from milligrams per deciliter to millimoles per liter halfway through enrollment? Does a recorded calendar date actually exist? No general industry standard can answer those questions without knowing the protocol, the data transfer agreement, and the operational edit checks of that specific trial. A dataset can satisfy every structural rule in an implementation guide and still record clinically impossible facts about a patient.</p>

<h3>Allocating rule ownership across both layers</h3>

<p>Every clinical data warehouse needs both layers working together with a clear boundary between them:</p>

<ul>
  <li>Standard conformance belongs to the engine published by the standards body, pinned to a recorded release so every finding can be reproduced later. Rebuilding hundreds of official standard rules internally creates a second implementation that drifts every time the standard updates, and whenever your copy disagrees with the official engine, your team spends hours explaining the mismatch.</li>
  <li>Study-specific data quality belongs to rules written against the protocol, the case report form design, and the data management plan. Duplicate observations, missing baselines, calendar impossibilities, unexpected unit conversions, and out-of-window visits live here, and only the study team can author them.</li>
</ul>

<p>Looking at the twelve silent scenarios also acts as an architectural filter for your own codebase. Any local rule that merely reimplements a rule already enforced by CORE is redundant maintenance overhead you can safely retire. Any local rule that catches defects CORE ignores earns its keep. Planting realistic defects and measuring which layer reacts turns rule ownership from guesswork into an empirical audit.</p>

<h2>Preventing stale conformance reports with input fingerprints</h2>

<p>Running a full conformance engine across seventeen study views requires a Python runtime and several minutes of compute per run. Running it live on every web request or every local unit test would slow development to a crawl and blow past server compute limits. The practical solution is to run the engine inside continuous integration and commit its structured JSON findings alongside the repository so the application reads them with zero runtime compute.</p>

<p>Committed derived files carry a classic hazard: they quietly rot the moment upstream pipeline outputs change. To stop stale findings from shipping, every view stored in the committed conformance file carries a SHA-256 fingerprint computed directly from the pipeline tables CORE actually evaluated. A fast local unit test recomputes those fingerprints from the current pipeline output and fails in seconds whenever a single byte diverges, with no Python runtime required.</p>

<h3>The four-minute merge race that proved the fingerprint guard</h3>

<p>That fingerprint check paid for itself within an hour of landing. One pull request that added the inclusion and exclusion domain for screen failures merged at 23:51 UTC. The pull request carrying the recorded CORE findings merged four minutes later at 23:55 UTC. Both pull requests had passed continuous integration cleanly because each had tested against an older main branch that lacked the other change.</p>

<p>Combined on the main branch, the pipeline now emitted an extra clinical domain that the committed conformance file had never seen. Immediately after the merge, the fingerprint test failed across all seventeen views. Rerunning CORE against the updated tables resolved the drift cleanly: two new findings appeared, both already explained by the study design, and five rules that had previously been skipped for lack of an inclusion and exclusion domain now evaluated and passed.</p>

<p>Without the input fingerprint, every automated build would have stayed green while the site displayed CDISC's verdict on a dataset CDISC had never actually inspected. Two green pull requests do not guarantee a green merge when one branch generates a cached artifact from inputs modified by another branch.</p>

<h2>Four practices to bring to any clinical data warehouse</h2>

<ul>
  <li>Seed realistic clinical defects into a test study and record which validation layer catches each one. The gaps in the conformance engine's output define the exact scope of your local data quality suite.</li>
  <li>Treat silence from a conformance engine strictly as structural confirmation. Clean structural rules say nothing about duplicate records, unit drift, or missing clinical baselines.</li>
  <li>Record the exact engine release and rule catalog alongside every saved conformance result. A finding separated from the rule set that generated it cannot be reproduced during an audit or sponsor review.</li>
  <li>Treat every committed validation report as a cache bound to its inputs. Store a content fingerprint of the evaluated tables next to the report and verify the match on every fast test run so concurrent merges can never publish stale verdicts.</li>
</ul>

<p>CDISC CORE is an open-source rules engine published by CDISC. Running it against this synthetic study demonstrates the engineering pattern and does not imply CDISC endorsement.</p>

<p>You can experiment with the sixteen defect scenarios directly in the <a href="/study-data">Study Data Pipeline</a> or inspect the broader standards matrix at <a href="/clinical/standards">CDISC Standards Conformance Matrix</a>. For related lessons on honest clinical scope and schema verification, read <a href="/blog/the-claim-has-to-be-smaller-than-the-code">The Claim Has to Be Smaller Than the Code</a>, <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">An Export Is a Claim Until the Official Schema Agrees</a>, and <a href="/blog/pipelines-that-survive-an-audit">Designing Clinical Data Pipelines That Survive a Regulatory Audit</a>.</p>
`.trim(),
};
