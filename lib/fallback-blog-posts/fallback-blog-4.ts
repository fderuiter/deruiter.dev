import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-4",
  slug: "ast-compilers-vs-regex-clinical-form-validation",
  title: "Why AST Compilers Replace Regex in Clinical Form Validation",
  dek: "Why regular expressions break down on clinical edit checks that an auditor will question, and how compiling each rule to an Abstract Syntax Tree gives it one defined meaning.",
  pillar: "formal-verification",
  tags: "ast-compilers, compilers, parsing, formal-methods, json-schema, validation",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-03-15T00:00:00.000Z"),
  updated_at: new Date("2026-03-15T00:00:00.000Z"),
  body: `
<h2>Where regular expressions break</h2>
<p>Validation on electronic Case Report Forms (eCRF) for multi-cohort drug trials involves arithmetic formulas that depend on each other, consistency checks across forms, and comparisons with earlier visits. Teams often try to patch these rules with complicated regular expressions, and soon run into catastrophic backtracking, patterns nobody can maintain, and checks that quietly let bad values through.</p>

<p>A regex reads characters. It knows nothing about the rule's syntax, scope or operator precedence. When an investigator writes an expression such as <code>LAB.CREATININE &gt; 1.5 AND (VISITA.DOSE != NULL OR LAB.ALT &gt; 3 * UPPER_LIMIT)</code>, a regular expression can't build an evaluation context, check types or promise to terminate, and it risks catastrophic backtracking (ReDoS) that freezes the investigator's browser tab.</p>

<h2>A domain-specific AST evaluator</h2>
<p>Our clinical schema engine turns rule expressions into <strong>Abstract Syntax Trees (ASTs)</strong> instead of matching strings. A deterministic scanner tokenizes each rule, and the parser builds a recursive tree of nodes:</p>

<pre><code class="language-typescript">
type ASTNode =
  | { type: "Literal"; value: string | number | boolean }
  | { type: "Identifier"; fieldRef: string }
  | { type: "BinaryExpression"; operator: "+" | "-" | "*" | "/" | "&gt;" | "&lt;" | "=="; left: ASTNode; right: ASTNode }
  | { type: "LogicalExpression"; operator: "AND" | "OR"; left: ASTNode; right: ASTNode }
  | { type: "FunctionCall"; name: string; args: ASTNode[] };
</code></pre>

<h3>Recursive descent parsing</h3>
<p>A hand-written recursive-descent parser enforces operator precedence (arithmetic before relational, relational before logical) without <code>eval()</code> or <code>new Function()</code>. Variable references bind to an immutable trial dataset scope, so evaluation is a pure fold over the syntax tree.</p>

<h2>Bounded time and a record of every result</h2>
<p>Validation runs in the coordinator's browser during a live subject visit, so every rule has to finish in bounded time. The AST traversal allows no unbounded recursion and no circular loops:</p>

<ul>
  <li>Before anything runs, the rule graph is checked for cyclic dependencies between form fields.</li>
  <li>Tree depth is capped at 32 levels, so evaluation finishes in under 1 millisecond per form item.</li>
  <li>Every evaluation produces a derivation tree you can inspect, showing <em>why</em> a check failed: the kind of traceability a Part 11 reviewer looks for.</li>
</ul>

<h3>No ReDoS, and a derivation for every warning</h3>
<p>A regular expression can backtrack exponentially on hostile or unusual input. Recursive AST evaluation is linear, $O(N)$ in the number of nodes in the syntax tree. If an FDA audit asks about an edit check warning from eighteen months earlier, the system can rebuild the exact derivation tree that raised it.</p>

<h2>Trying it</h2>
<p>Moving from regular expressions to AST compilation removed hundreds of silent validation escapes across our clinical form pipelines. The same compiler runs in the client-side form wizards and in the server-side batch ETL validation, so a rule evaluates bit for bit the same in both.</p>

<p>You can design eCRF forms and watch the AST rules evaluate as you type in <a href="/crf">CRF Studio</a>. The <a href="/case-studies/crf-xl">CRF-XL Case Study</a> covers AST compilation in clinical pipelines in more depth, and <a href="/proof">Proof Studio</a> has the formal proofs.</p>
`.trim(),
};
