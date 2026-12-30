import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-14",
  slug: "coverage-counts-what-ran",
  title:
    "Coverage Counts What Ran, Mutants Count What Was Checked: Mutation Testing Clinical Data Derivations",
  dek: "Why high branch coverage still misses off-by-one bugs in clinical derivations, how per-module mutation floors and ratchets outperform blended targets, and how surviving mutants reveal gaps in synthetic test data.",
  pillar: "formal-verification",
  tags: "mutation-testing, stryker, coverage, testing, clinical-data-systems, sdtm, adam, verification",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-10-25T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T23:00:00.000Z"),
  body: `
<p>Line and branch coverage answer only one question: did the test suite execute this code? They say nothing about whether any assertion would fail if the calculation were subtly wrong. Mutation testing answers the second question by introducing small, deliberate faults into the source one at a time and checking whether the test suite kills each mutant. For clinical data derivations, where an off-by-one boundary error still renders as a clean, plausible summary table, mutation testing exposes both weak assertions and blind spots in synthetic test data.</p>

<p>In the <a href="/study-data">study data pipeline</a>, SDTM transformations, ADaM derivations, and statistical summary tables initially sat behind a standard 70 percent library-wide branch coverage floor. That threshold is fine for routine UI glue. It is far too thin for logic that decides baseline values, imputes partial adverse event dates, or classifies which events count as treatment-emergent.</p>

<h2>How mutation testing catches defects that coverage misses</h2>

<p>A test suite can execute every branch of a clinical derivation and assert only that the output table has rows. Coverage reports green while offering almost zero protection against a silent calculation bug. Mutation testing tools such as Stryker invert that check by systematically mutating the implementation: flipping a less-than-or-equal comparison to a strict less-than, dropping a plus-one offset on a study day calculation, or swapping a logical conjunction for a disjunction.</p>

<p>For each mutant, the runner executes the relevant tests. If at least one test fails, the mutant is killed, proving that the suite actually inspects that behavior. If every test still passes, the mutant survives, pointing directly to a behavioral change your suite would have shipped unnoticed.</p>

<h2>Why per-module mutation floors beat blended averages</h2>

<p>The first mutation run over the clinical derivation engine evaluated 1,891 mutants and produced an overall mutation score of 80.65 percent. Looking only at the blended average would have hidden the real story. The spread across individual modules mattered far more than the headline total.</p>

<p>Core ADaM derivations and table filter logic scored around 91 percent, and Kaplan-Meier survival calculations scored 88 percent, while table assembly logic sat down at 56 percent. Recording a separate mutation floor for each module at its actual measured score keeps that 56 percent gap visible in configuration instead of burying it inside a comfortable average.</p>

<p>Inspecting the surviving mutants led directly to 27 targeted edge-case tests built on hand-crafted SDTM fixtures: baseline ties landing on the exact first-dose day, age-group boundary cutoffs, overlapping analysis visit windows, year-only partial dates, and time-to-event censoring for subjects with zero post-baseline contact. Those tests lifted branch coverage on the ADaM core from 82 percent to 96 percent and on event derivations from 76 percent to 91 percent as a natural side effect of checking real clinical invariants.</p>

<h2>Why a coverage ratchet beats an arbitrary percentage target</h2>

<p>Early planning called for a flat 95 percent branch coverage target across the entire clinical module. After adding the mutation-driven edge cases, measured branch coverage settled at 86.8 percent. Inspecting the remaining uncovered branches showed that most of them were defensive empty-array fallbacks that the public API could not trigger with valid study inputs.</p>

<p>Writing contorted tests solely to hit unreachable defensive fallbacks optimizes for a vanity metric rather than software correctness. A ratchet solves the governance problem more honestly. The floor is pinned to today's real measurement (96 percent statements, 86 percent branches, 99 percent functions, and 96 percent lines), and an automated test verifies that the configured floor can only move upward over time. A target states where you wish you were. A ratchet locks in where you actually are and prevents silent regression.</p>

<h2>When a surviving mutant reveals a test-data problem instead of a test bug</h2>

<p>One of the most instructive findings from mutation testing did not point to a weak assertion at all. The pipeline already had an independent quality-control suite that re-implemented the core clinical derivations from scratch and compared outputs row by row across 200 generated synthetic study seeds. Yet one critical mutant survived every single run: shifting the end of the treatment-emergent adverse event window from fourteen days after last dose to thirteen days caused zero failures.</p>

<p>The independent QC logic checked the fourteen-day boundary accurately. The flaw lived in the synthetic data generator. Across all 200 generated seeds, the generator never placed an adverse event on day fourteen after last dose, never emitted a partial adverse event end date, and never discontinued a subject for any reason other than an adverse event. No assertion, however thorough, can catch a defect on an edge case that the test data never produces.</p>

<p>That distinction changes how you fix surviving mutants. Sometimes you need a sharper assertion. Sometimes you need a curated library of deliberately messy clinical scenarios, each paired with the exact expected derivation outcome, so boundary days and incomplete dates are guaranteed to appear in every run.</p>

<h2>Budgeting slow mutation runs and catching silent tooling breaks</h2>

<p>Mutation testing is expensive because running thousands of mutated builds takes real compute time. The full clinical derivation scope took 119 minutes on a loaded four-core container. Putting a two-hour check on every pull request would paralyze development, so the full mutation scope runs on a weekly schedule with a 150-minute ceiling, while pull requests run a narrower, faster gate. The independent QC suite stays outside the mutation run because its per-mutant re-import overhead would have pushed total runtime past five hours.</p>

<p>Mutation tooling can also break in ways that look deceptively healthy if you are not paying attention. During a major test-runner upgrade, the mutation adapter kept building test-name filters with spaces while the upgraded test runner joined nested test names with an angle-bracket separator. Every mutant matched zero tests, and the mutation gate plummeted to 0 percent.</p>

<p>Zero percent is at least impossible to miss. The scarier failure mode is a broken filter that matches half the suite and prints a plausible-looking 55 percent score. Once the adapter was updated, the pull request gate returned to 82.24 percent, matching the pre-upgrade baseline and confirming that the upgrade altered nothing in the underlying verification signal.</p>

<h2>Where mutation testing earns its keep</h2>

<p>Most application code does not justify the runtime cost of mutation testing. Clinical derivations, financial calculations, permission evaluators, and any domain where a wrong answer looks visually identical to a right answer do. A summary table that drops every subject on a boundary day still formats cleanly and passes schema validation. For that class of logic, coverage tells you the tests ran, and mutation testing tells you whether they would catch a mistake.</p>

<p>You can inspect the live derivations in <a href="/study-data">Study Data Pipeline</a>. For the broader clinical verification stack around these tests, read <a href="/blog/the-claim-has-to-be-smaller-than-the-code">The Claim Has to Be Smaller Than the Code</a>, <a href="/blog/the-cost-of-being-wrong-quietly">The Cost of Being Wrong Quietly</a>, and <a href="/blog/pipelines-that-survive-an-audit">Designing Clinical Data Pipelines That Survive a Regulatory Audit</a>.</p>
`.trim(),
};
