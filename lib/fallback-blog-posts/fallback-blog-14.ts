import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-14",
  slug: "coverage-counts-what-ran",
  title: "Coverage Counts What Ran. Mutants Count What Was Checked.",
  dek: "A mutation run over the study data derivations found weak spots that coverage missed, and one gap that was not in the tests at all but in the test data.",
  pillar: "formal-verification",
  tags: "mutation-testing, stryker, vitest, coverage, testing, clinical-data-systems",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-25T00:00:00.000Z"),
  updated_at: new Date("2026-10-25T00:00:00.000Z"),
  body: `
<h2>What coverage cannot tell you</h2>
<p>Line and branch coverage answer one question: did the tests execute this code? They say nothing about whether any test would notice if the code were wrong. A suite can run every line of a derivation and assert only that it returned an array.</p>
<p>Mutation testing asks the second question. A tool (Stryker, here) makes small changes to the source one at a time: it flips a comparison, removes a <code>+ 1</code>, swaps <code>&amp;&amp;</code> for <code>||</code>. Then it runs the tests against each mutant. A mutant that no test kills is a change in behaviour your suite would have shipped.</p>

<h2>The study data derivations</h2>
<p>Until this week nothing mutation-tested the SDTM, ADaM and table derivations behind the <a href="/study-data">study data pipeline</a>. They sat under the library-wide coverage floor of 70% of branches, which is a low bar for code that decides who counts as having a treatment-emergent adverse event.</p>
<p>The first run scored 80.65% over 1,891 mutants, and the spread between files told me more than the total. Each file now has its own floor at its measured score: the ADaM core and the table filters at 91, the Kaplan-Meier code at 88, and the table assembly at 56. That last number is low, and it sits in the configuration as it is instead of being averaged into the others.</p>
<p>Writing tests aimed at the surviving mutants added 27 edge cases on hand-made SDTM fixtures: baseline ties on the first-dose day, age-group boundaries, overlapping analysis windows, year-only partial dates, censoring for a subject with no contact at all. Branch coverage on the ADaM core went from 82% to 96%, and on the event derivations from 76% to 91%.</p>

<h2>A ratchet instead of a target</h2>
<p>The issue asked for 95% branch coverage across the module. Measured coverage after the new tests was 86.8%, and most of the remaining branches are <code>?? []</code> fallbacks that the public API cannot reach. Tests written to hit them would exercise paths that real inputs never take, only to move a number.</p>
<p>I chose a ratchet instead. The floor is set at today's measurement (96% of statements, 86% of branches, 99% of functions and 96% of lines), and a test pins it so it can only go up. A target records where you would like to be. A ratchet records where you are and stops you sliding back.</p>

<h2>The mutant that was a data problem</h2>
<p>An independent QC suite programs the key derivations a second time from their specifications and compares them with the pipeline across 200 generated seeds. One mutant survives it anyway: move the end of the treatment-emergent window from fourteen days after last dose to thirteen, and nothing fails.</p>
<p>The QC logic for that boundary is in place. The gap is in the data: the synthetic generator never lands an adverse event on that boundary, never writes a partial end date, and never discontinues a subject for any reason other than an adverse event. No assertion can catch a case the data never contains.</p>
<p>So the fix belongs in the test data: a library of deliberately messy scenarios, each with the findings it is expected to produce, is where those cases will come from.</p>

<h2>What it costs</h2>
<p>Mutation testing is slow, and the cost decides where it runs. The study data scope took 119 minutes on a loaded four-core container, so it runs weekly with a 150-minute bound, not on every pull request. The independent QC suite stays out of the mutation run: it costs about 30 seconds per re-import, which pushed the estimate past five hours.</p>
<p>The tooling can fail too. This time it failed loudly. Upgrading to Vitest 5 broke the Stryker runner: it built test-name filters with spaces, Vitest 5 joins test names with <code>" &gt; "</code>, and every mutant ran zero tests. The gate scored 0%. At least a zero is obviously wrong. A filter that matched half the tests would have produced a plausible number, and I would have believed it. Once the runner was updated, the pull request gate came back at 82.24%, the same as before the upgrade, which is the check that the upgrade changed nothing it should not have.</p>

<h2>When to bother</h2>
<p>Most code does not need this. Derivations do, along with anything where a wrong answer looks like a right one: a count that is off by the subjects on a boundary day still renders as a perfectly good table. For that kind of code, coverage shows the tests ran, and mutants show whether they would notice a mistake.</p>
`.trim(),
};
