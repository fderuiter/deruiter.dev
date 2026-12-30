import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-4",
  slug: "ast-compilers-vs-regex-clinical-form-validation",
  title:
    "Why AST Compilers Replace Regular Expressions in Clinical Form Validation",
  dek: "Where regular expressions break down on multi-field clinical edit checks, and how compiling rules into an Abstract Syntax Tree guarantees bounded evaluation, cycle detection, and auditable derivations.",
  pillar: "formal-verification",
  tags: "ast-compilers, formal-methods, clinical-edit-checks, ecrfs, parsing, validation, traceability",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-03-15T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T21:30:00.000Z"),
  body: `
<p>Regular expressions work well for checking whether a single text field matches a lexical pattern such as a subject identifier or an ISO 8601 date string. They fail as soon as clinical form validation needs arithmetic formulas, cross-field dependencies, visit-to-visit comparisons, or auditable explanations. Compiling electronic Case Report Form (eCRF) edit checks into an Abstract Syntax Tree (AST) gives every rule one unambiguous meaning, guarantees linear evaluation time, and produces an inspectable derivation record whenever a warning fires.</p>

<p>Clinical data managers write edit checks that reflect real medical logic: flagging a high creatinine value only when a prior visit recorded an active dose or when a liver enzyme crosses a multiple of the upper limit of normal. Trying to stretch string-matching patterns or ad-hoc dynamic evaluation over rules like that introduces silent escapes, browser freezes, and explanations nobody can reconstruct during an audit.</p>

<h2>Where regular expressions break down in clinical edit checks</h2>

<p>A regular expression operates on flat character sequences. It has no concept of numeric types, operator precedence, missing-value semantics, or scoped references to other visits. When teams stack nested patterns or string-replacement hacks to simulate conditional logic, three problems appear quickly.</p>

<p>First, pattern complexity outpaces human review. A clinical data manager who needs to verify that a rule matches the study protocol cannot easily read a dense regex full of lookaheads and escape characters. Second, backtracking engines can exhibit exponential runtime on unexpected or malformed input, a failure mode known as Regular Expression Denial of Service (ReDoS) that freezes a site coordinator's browser tab mid-visit. Third, regex matching yields a binary match or non-match. It cannot explain which branch of a compound clinical condition triggered the query.</p>

<h2>Compiling clinical rules into an Abstract Syntax Tree</h2>

<p>An AST-based rule engine separates parsing from execution into two clean, deterministic stages. A lexical scanner first breaks the rule text into typed tokens such as numbers, field references, comparison operators, logical connectors, and function names. A recursive-descent parser then organizes those tokens into a tree of structured nodes that explicitly captures operator precedence.</p>

<h3>Safe evaluation without dynamic string execution</h3>

<p>Teams sometimes bypass regular expressions by handing rule strings to dynamic code evaluation in the browser or server runtime. In regulated clinical software, executing arbitrary strings as host code opens severe security and sandboxing risks and makes static analysis nearly impossible. A dedicated recursive-descent parser builds a closed tree of known operations: literals, field lookups, arithmetic, comparisons, logical gates, and a curated library of clinical helper functions.</p>

<p>During evaluation, the engine binds field references against a read-only snapshot of the subject's visit data and folds the tree from leaves to root. Because the grammar is closed, a malformed rule fails cleanly at authoring time with a line and column error instead of throwing an unexpected runtime exception during patient entry.</p>

<h2>Static pre-flight checks before a study goes live</h2>

<p>Once every edit check is represented as a syntax tree, the study builder can inspect the entire rulebook statically before any site enters live data:</p>

<ul>
  <li>Dependency graph analysis extracts every referenced form field from each tree and rejects circular dependencies where field A triggers a derivation on field B that loops back to field A.</li>
  <li>Type checking catches category errors early, such as comparing a coded text term against a numeric lab threshold without an explicit conversion.</li>
  <li>Depth and node bounds ensure every rule terminates predictably in linear time proportional to the number of nodes in the tree, eliminating catastrophic backtracking and unbounded recursion.</li>
</ul>

<h2>Auditable derivation trees and browser-to-batch parity</h2>

<p>When an edit check raises a query during a live visit, a site coordinator needs to know which specific values disagreed. Eighteen months later, a quality reviewer or inspector may ask why a warning fired on a historical visit and which rule version produced it.</p>

<p>Because AST evaluation walks explicit nodes, the evaluator can record the intermediate value of every sub-expression along the path that failed. Instead of logging a bare boolean failure, the system retains a compact derivation tree showing the exact field inputs, the evaluated comparisons, and the pinned rule version that raised the flag. That level of traceability aligns naturally with Part 11-style audit expectations without requiring custom logging code inside every rule.</p>

<p>Running the exact same pure AST compiler and evaluator in both the coordinator's browser and the server-side batch validation pipeline removes another common clinical engineering headache: drift between live eCRF entry checks and nightly data-cleaning scripts. When both surfaces evaluate the same compiled representation against the same missing-value rules, a form that passes live entry will not suddenly fail the same rule in batch processing.</p>

<h2>Trade-offs and when regex is still the right tool</h2>

<p>Building and maintaining a small compiler takes more engineering discipline than dropping a few validation patterns into a form library. You have to design clear syntax error messages for non-programmer rule authors, define explicit three-valued or missing-data semantics for blank fields, and version the rule language carefully so older studies remain reproducible years later.</p>

<p>Keep regular expressions where they excel: validating lexical formats such as identifiers, unit strings, and date syntax. Hand everything involving arithmetic, cross-field logic, visit comparisons, and auditable clinical queries to an AST compiler.</p>

<p>To see how formal models also protect the surrounding user interface, read <a href="/blog/statecharts-invariant-verification-high-assurance-frontends">Statecharts and Invariant Verification for High-Assurance Frontend Workflows</a>. You can author eCRF fields and watch AST edit checks evaluate live in <a href="/crf">CRF Studio</a>, inspect formal verification graphs in <a href="/proof">Proof Studio</a>, or read the deeper architectural story in the <a href="/case-studies/crf-xl">CRF-XL Case Study</a>.</p>
`.trim(),
};
