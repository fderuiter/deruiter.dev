import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-11",
  slug: "the-claim-has-to-be-smaller-than-the-code",
  title:
    "The Claim Has to Be Smaller Than the Code: Honest Scope, NCI EVS Terminology, and Independent QC in Clinical Systems",
  dek: "Why overstated compliance badges erode trust with clinical data managers, and how automated wording guards, NCI EVS controlled terminology checks, CDISC CORE, and double programming build verifiable clinical software.",
  pillar: "clinical-data-engineering",
  tags: "cdisc, controlled-terminology, nci-evs, cdisc-core, independent-qc, clinical-data-systems, sdtm, adam",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-25T03:00:00.000Z"),
  updated_at: new Date("2026-12-29T23:00:00.000Z"),
  body: `
<p>In clinical data software, credibility depends on keeping every public claim strictly smaller than what the underlying system actually verifies. When a tool advertises full regulatory readiness while only implementing a narrow subset of checks, the clinical data managers and biostatisticians who know the standards spot the gap in seconds and stop trusting everything else on the page. Closing that gap takes four layers working together: enforceable wording boundaries, direct verification against official NCI EVS controlled terminology files, an external conformance engine in continuous integration, and independent double programming of clinical derivations.</p>

<p>I learned that lesson the uncomfortable way after having my own site reviewed through the eyes of a clinical data manager. The feedback was blunt and completely fair, and pulling down the overstated copy was only the first afternoon of work. Checking what sat underneath the badges turned up real defects that would have stayed hidden forever if the copy had stayed comfortable.</p>

<h2>Why overstated compliance badges break trust in clinical software</h2>

<p>Early versions of <a href="/crf">CRF Studio</a> carried bold badges promising complete conformance with CDISC and SDTM, described its browser-state history log as an unalterable Part 11 record, and displayed a status banner declaring the workspace ready for regulated clinical trials. None of those statements matched the engineering reality.</p>

<p>What actually existed was a useful subset of design checks modeled on CDASH and SDTM implementation guides, a simulated audit log stored in browser state, and a local slice of controlled terminology. For a public interactive engineering workspace, that is a completely respectable scope. The failure was letting marketing-style copy outrun the implementation. In regulated life sciences, readers are trained to treat unsubstantiated claims as a red flag for everything else in the system, from data lineage to validation discipline.</p>

<p>Worse, inflated copy hides real engineering work. Once a banner says a tool already satisfies a standard, nobody feels urgency to audit the underlying codelists or test the derivations against an independent rule engine.</p>

<h2>Turning honest scope wording into an automated build guard</h2>

<p>The replacement editorial rule is straightforward: interface copy and documentation describe only the checks that are actually implemented, never the broader regulatory standard they reference. A clean validation run now reports no findings from the implemented checks. The history view is labeled explicitly as a Part 11-style audit trail simulation. The terminology panel states that it uses a local subset aligned to a specific NCI EVS release package.</p>

<p>Editorial rules written only in a style guide decay as soon as a team gets busy or coding agents generate new UI copy. To keep the boundary intact, the rule belongs in automated testing. A wording scanner runs across every clinical route, component, social preview card, and blog post on every pull request, failing the build whenever prohibited claim shapes appear: a standard or regulation paired with a blanket conformance claim, a percentage score attached to a regulatory standard, or an audit log described as unalterable.</p>

<p>A useful guard also has to distinguish honest technical sentences from inflated promises. A validation report that says three records did not pass a check, or a table export that describes a standard tabular CSV format, must pass cleanly without triggering false alarms. Maintaining an explicit list of allowed phrasing alongside the banned patterns keeps the guard strict without turning it into noise.</p>

<h2>Auditing local codelists against official NCI EVS controlled terminology</h2>

<p>Writing that a local subset is aligned to an NCI EVS package is itself a factual claim, so the next step was checking every codelist and term against the official NCI EVS SDTM controlled terminology release file. What came back was much worse than a few typos.</p>

<p>Several codelists carried valid-looking NCI concept codes that belonged to completely different codelists:</p>

<ul>
  <li>The yes-or-no codelist pointed to the NCI code for vital signs test codes, while the sex codelist pointed to the yes-or-no codelist.</li>
  <li>Race and ethnicity referenced retired codelist identifiers that NCI EVS had already replaced with newer collection codelists in subsequent quarterly releases.</li>
  <li>Adverse event severity used CTCAE toxicity grade codes instead of the dedicated mild, moderate, and severe concept codes defined for standard severity collection.</li>
</ul>

<p>A valid identifier copied from the wrong codelist is the hardest kind of metadata bug to spot by eye. A misspelled word fails a basic lookup immediately. A real NCI code from a neighboring codelist looks plausible in ODM XML metadata attributes, SAS format comments, annotated CRFs, and exported Word specifications. It sails past every internal check that only validates code format rather than checking against the official NCI EVS source file.</p>

<p>The mistake had also leaked downstream. The <a href="/study-data">study data pipeline</a> emitted a pluralized dose unit extension solely to match the incorrect form codelist. Once the codelists were verified against the official NCI EVS table, the pipeline switched back to the standard singular tablet term and its real concept code, and every downstream fixture updated for one clear, traceable reason.</p>

<h2>Adding an external conformance opinion with CDISC CORE</h2>

<p>Testing a clinical pipeline only with checks written by the same author is circular. If you misread a rule in the SDTMIG, you will write both the transformation and the unit test with the same misunderstanding. Running the pipeline's outputs through an independent rules engine breaks that loop.</p>

<p>To get an outside opinion in continuous integration, the pipeline exports now run through CDISC's open-source Open Rules Engine (CORE) whenever the clinical transformation layer changes and on a recurring weekly schedule. The very first run surfaced findings across 69 rule and dataset pairs. Triaging every single pair by root cause gave a much clearer picture of the system than any internal check had:</p>

<ul>
  <li>55 findings were genuine defects in the pipeline transformations or synthetic study definition, each logged as a concrete defect to fix.</li>
  <li>12 findings stemmed from engine limitations, such as duplicate-record checks misfiring on specific synthetic fixture shapes.</li>
  <li>1 finding was intentional by study design, where adverse events carried no epoch assignment.</li>
  <li>1 finding traced back to a gap in the rules engine's local terminology cache.</li>
</ul>

<h3>Why a stale-entry allowlist prevents silent rot</h3>

<p>Recording known findings in an allowlist is common practice, and it usually turns into a graveyard of forgotten exceptions within six months. The design pattern worth keeping is bidirectional enforcement. Continuous integration fails when the rules engine reports any new finding not explained by the allowlist, which is the standard half of the gate. It also fails when an allowlist entry is no longer reported by the engine.</p>

<p>That second check forces every bug fix to prove itself by making its corresponding exception stale. As soon as you repair a mapping defect, CI requires you to delete the allowlist entry in the same pull request. The list stays an accurate inventory of current known gaps instead of a museum of problems solved months ago.</p>

<p>Equally important is reporting what the external engine did not check. When the engine's cached terminology release is older than the package declared by the pipeline, the job summary states the substitution plainly. Where the engine does not yet publish rules for an analysis layer such as ADaMIG, the workflow queries the engine's available rule catalog dynamically and reports that layer as not run rather than pretending a silent pass means zero defects.</p>

<h2>Independent double programming for clinical derivations</h2>

<p>Biostatistics and clinical programming have relied on a practical verification technique for decades: independent double programming. A second programmer reads the same study specification, implements the derivations without looking at the primary code, and compares the resulting datasets row by row and column by column.</p>

<p>Applying that pattern as an automated test suite gives clinical derivations a second line of defense beyond conformance rules. Study days, baseline flag selection, change from baseline, last observation carried forward, partial adverse event date imputation, treatment-emergent flags, time-to-event censoring, and core summary tables are derived independently from the specification and compared against the primary pipeline across both the reference study seed and 200 generated synthetic seeds.</p>

<p>Honest scope applies to verification suites as well. Even a 200-seed double-programming comparison has blind spots if the synthetic generator never produces certain boundary cases. When the generator never places an adverse event on the exact final day of the treatment-emergent window, an off-by-one defect on that boundary survives untouched. Writing that limitation down right next to the test suite turns an invisible gap into a concrete engineering backlog item.</p>

<h2>Smaller claims backed by deeper verification</h2>

<p>The <a href="/study-data">study data pipeline</a> page now states plainly what it is: one fictional study, synthetic subjects, and a conformance stage that models a subset of published CDISC rules rather than acting as a validator of record. That sentence is much smaller than the badge it replaced.</p>

<p>Standing behind that smaller sentence are four concrete controls: an automated wording guard, direct verification against official NCI EVS controlled terminology files, an external CDISC CORE conformance workflow with stale-entry enforcement, and an independent double-programming suite. In clinical software, a modest claim backed by verifiable machinery earns far more trust than a sweeping promise backed by nothing.</p>

<p>You can explore the live synthetic pipeline in <a href="/study-data">Study Data Pipeline</a> and inspect the corrected codelists in <a href="/crf">CRF Studio</a>. For related engineering lessons, read <a href="/blog/the-engine-checks-the-standard-not-the-study">A Conformance Engine Checks the Standard, Not the Study</a>, <a href="/blog/coverage-counts-what-ran">Coverage Counts What Ran, Mutants Count What Was Checked</a>, and <a href="/blog/pipelines-that-survive-an-audit">Designing Clinical Data Pipelines That Survive a Regulatory Audit</a>.</p>
`.trim(),
};
