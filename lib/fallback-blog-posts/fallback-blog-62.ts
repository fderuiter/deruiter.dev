import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-62",
  slug: "yaml-ast-and-shell-tokenization-in-ci-contract-tests",
  title:
    "Parsing YAML ASTs and POSIX Shell Commands in GitHub Actions Contract Tests",
  dek: "Why line-prefix regexes miss unpinned actions, container images, and bare CLI invocations in workflow files, how strict YAML document traversal and a lightweight shell command-position scanner close those gaps, and when indentation-based job slicing is still good enough.",
  pillar: "agent-first-dx",
  tags: "agents, ci, github-actions, yaml, ast, shell, supply-chain, testing, security",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-20T12:00:00.000Z"),
  updated_at: new Date("2026-12-31T03:30:00.000Z"),
  body: `
<p>Line-based regular expressions are a convenient way to start testing GitHub Actions workflows, and a reliable way to miss real supply-chain regressions once a repository grows. Replacing line-prefix regexes with strict YAML document AST parsing (preserving scalar comments) and a lightweight POSIX shell command-position scanner closes the exact syntax gaps that let unpinned actions, unpinned container images, and bare global CLI invocations slip silently past CI contract tests.</p>

<p>Earlier, in <a href="/blog/ast-dead-code-scanner-and-ratcheted-export-baseline">Replacing a regex dead-code scanner with an AST walk and a ratcheted export baseline</a>, I hit the same wall on TypeScript exports: regular expressions cannot distinguish real syntax from strings, comments, or nested structures. In <a href="/blog/polyglot-ci-hash-pinned-python-caches-and-release-train-hardening">Hardening polyglot CI</a>, I covered hash-pinned Python installs, config-hashed caches, and release-train gates. The remaining blind spot lived inside the workflow contract tests themselves.</p>

<p>Across more than a dozen workflow files and local composite actions, our workflow contract suites originally scanned raw YAML text with line-prefix patterns. Those patterns worked only when every step carried a name line above its action reference, every container image sat on an unquoted image line, and every shell command started at column zero inside a run block. The moment a contributor or one of our coding agents wrote a valid GitHub Actions construct outside that narrow formatting convention, the test silently passed. Every pattern below is standalone and transfers directly to any unit-tested workflow contract suite.</p>

<h2>Where line-prefix regexes fail on real GitHub Actions YAML</h2>

<p>GitHub Actions YAML allows several legal shapes for the exact same security-sensitive field. Two primary external references explain why missing even one of those shapes matters:</p>

<ul>
  <li>The <a href="https://docs.github.com/en/actions/reference/security/secure-use">GitHub Docs Secure use reference</a> instructs teams to pin third-party actions and reusable workflows to full-length 40-character commit SHAs rather than mutable tags, and to pass untrusted workflow expressions through intermediate environment bindings instead of interpolating them directly into shell scripts.</li>
  <li>The <a href="https://github.com/ossf/scorecard/blob/main/docs/checks.md#pinned-dependencies">OpenSSF Scorecard Pinned-Dependencies check</a> requires workflow actions, container images, and package installs in build and release pipelines to resolve to explicit cryptographic hashes rather than mutable version tags or ranges.</li>
</ul>

<p>A line-prefix regex check enforces those rules only on the narrow subset of YAML formatting its author happened to picture. In practice, five valid GitHub Actions constructs slip right past raw text matching:</p>

<ol>
  <li>Unnamed sequence steps written directly as an action reference or a run block omit the usual step name header, so a regex expecting indentation before the action key or splitting steps on name headers misses the step completely.</li>
  <li>Job-level reusable workflows place their action reference directly under a workflow job map instead of inside a steps list. A matcher scoped to step indentation skips external reusable workflow calls altogether.</li>
  <li>Container and service images can be written as nested objects, wrapped in quotes, annotated with trailing inline comments, or written in single-line string shorthand. A line regex looking for unquoted image lines misses shorthand strings and mishandles comments.</li>
  <li>Shell commands inside run blocks rarely stay at column zero. Inline environment assignments, logical chains, pipes, subshells, compound control keywords, and nested command substitutions all place an executable in command position without starting a new line.</li>
  <li>Converting YAML straight into plain JavaScript objects discards inline comments. If your policy also verifies the version comment beside a 40-character SHA pin, flattening the document early throws away the exact metadata you need to inspect.</li>
</ol>

<p>On top of missed bypasses, raw text scans also produce false positives whenever a workflow mentions a tool name inside a shell comment, a quoted echo string, or a heredoc body used to generate release notes or issue comments. Once a security test fires false alarms on prose inside a heredoc, people start adding ad-hoc exclusions that weaken the check further.</p>

<h2>Strict YAML AST traversal and scalar comment checks</h2>

<p>To inspect both document structure and inline comments without losing strict syntax validation, parse every workflow and composite action through a YAML 1.2 Document API such as the <a href="https://github.com/eemeli/yaml/blob/main/docs/04_documents.md">eemeli/yaml Document API</a> with strict mode and unique-key enforcement enabled. Enforcing unique keys matters for security reviews because duplicate mapping keys in YAML can shadow an earlier field in ways a human reviewer skims right past, while a concrete syntax tree backed document keeps every scalar node's trailing comment attached.</p>

<p>The small architectural detail that makes comment verification clean is requesting the raw scalar AST node from map lookups rather than immediately unwrapping it into a plain string. From there, three short traversal passes cover every legal action location across both workflows and composite actions:</p>

<ul>
  <li>Walk every job map in a workflow and check for job-level reusable workflow references directly on the job object.</li>
  <li>Walk every step sequence inside each job, assigning deterministic fallback labels by step index whenever a step omits its name field.</li>
  <li>Walk the steps sequence inside composite action definitions using the exact same step helper so composite actions inherit identical pinning rules.</li>
</ul>

<p>That traversal eliminates formatting blind spots automatically. Unnamed steps get deterministic failure labels instead of vanishing. Job-level reusable workflows sit in the same verification pipeline as step-level actions. Local relative references to repository-owned actions or workflows can be exempted explicitly in one place rather than skipped by accident.</p>

<p>Inline comment validation becomes equally direct. For every non-local action reference, the policy checks that the scalar value matches a full 40-character hexadecimal commit SHA and that any trailing comment on the node is a single non-whitespace version token. Multi-word trailing comments that break automated update conventions fail immediately. Meanwhile, for container and service images where comments are not part of the policy, converting the strictly parsed document to plain typed objects strips quotes and comments cleanly before checking both string shorthand and nested object image fields against a SHA-256 digest pattern.</p>

<p>The same parsed document also backs adjacent supply-chain assertions without re-reading the file: verifying that checkout steps disable persisted credentials, confirming that Node setup steps bind cache keys to the repository lockfile, and scanning every run script for untrusted expression interpolations outside a tiny static allowlist, matching GitHub's Secure use rule on intermediate environment variables.</p>

<h2>Extracting run scripts and tokenizing POSIX shell command positions</h2>

<p>YAML AST parsing solves the outer document boundary, yet a GitHub Actions run scalar is still an opaque shell script string. In a Node and TypeScript repository, two toolchain invariants matter across every workflow and composite action:</p>

<ul>
  <li>No workflow or composite action should invoke a project-local devDependency binary bare (such as the TypeScript compiler, linter, formatter, test runner, or migration CLI). Unlike package script runners, a GitHub Actions shell step does not place local project binaries on the default executable path, so a bare compiler call resolves to whatever global version the hosted runner image happens to ship. That mismatch already bit us once when CI failed typechecking on a DOM library delta absent from our pinned compiler version.</li>
  <li>Every package-runner invocation must forbid on-the-fly registry installs so CI never fetches an unpinned package from npm at runtime.</li>
</ul>

<p>The first step is extracting every run string from both workflow jobs and composite actions through the same strict YAML parser, which resolves block-scalar chomping, indentation stripping, and unnamed run steps automatically. Once you have the exact shell text, you need to identify every executable in command position without pulling in a native bash parser binary. A small, dependency-free character-by-character scanner solves this cleanly by tracking POSIX shell quoting and statement boundaries.</p>

<p>Whenever a command boundary arrives (newline, logical AND/OR, semicolon, pipe, background operator, or subshell parentheses), the scanner flushes the current token list and strips leading shell control keywords (such as if, then, else, elif, do, while, until, or logical negation) along with leading inline environment variable assignments. Whatever token sits first after that trim is the actual command in command position.</p>

<p>Four lexical details separate a toy tokenizer from one that holds up on real GitHub Actions scripts:</p>

<ul>
  <li>Quoting and escapes: single quotes disable all expansion until the closing single quote, double quotes keep whitespace inside one token while still honoring backslash escapes, line continuations, and nested command substitutions, and an unquoted hash starts a comment only at a token boundary rather than inside a flag or URL fragment.</li>
  <li>Arithmetic expansion versus command substitution: both inside and outside double quotes, the scanner checks for double-parenthesis arithmetic expansion before single-parenthesis command substitution. Arithmetic expressions are consumed verbatim up to their closing double parenthesis, while command substitutions track balanced parentheses and inner quotes and recurse into the command extractor so commands hidden inside variable assignments still surface.</li>
  <li>Heredoc body skipping: when the scanner encounters a heredoc operator (distinguished from a three-chevron here-string), it parses the optional tab-stripping flag and quoted or unquoted delimiter and queues it. After flushing the command line at the newline, it consumes every subsequent line until the matching delimiter appears. Prose inside a multi-line release note or issue comment template never triggers a false positive, even if it mentions linter or compiler names.</li>
  <li>File descriptor redirections: stream redirections such as merging standard error into standard output are consumed as token separators rather than background command boundaries, so routine logging idioms never split a single command into two fragments.</li>
</ul>

<p>Keeping command extraction cleanly separated from policy predicates pays off immediately. Checking for bare project binaries or unpinned package-runner calls takes only a handful of lines iterating over the extracted command token arrays. When a new policy arrives later, such as blocking unpinned Python installer flags or banned global CLIs, you write one tiny predicate over the same token stream instead of inventing another brittle multi-line regex.</p>

<h2>Proving your parser with synthetic negative and false-positive tests</h2>

<p>Testing a workflow parser only against the live workflows directory has a subtle flaw: when all live workflows are clean, a broken parser that silently returns an empty array passes every single assertion. Pairing every parser refactor with dedicated synthetic regression fixtures closes that loop by feeding deliberately broken and deliberately tricky YAML directly into the helpers.</p>

<p>On the YAML AST side, synthetic negative fixtures should cover unnamed action steps in both workflows and composite actions, job-level reusable workflows (exempting local relative paths while catching unpinned tags, disallowed owners, and multi-word inline comments), and quoted, trailing-comment, and shorthand container or service images without SHA-256 digests.</p>

<p>On the shell scanner side, synthetic fixtures need to test both directions of the contract:</p>

<ul>
  <li>Negative bypass fixtures verify that bare project binaries and unpinned package runners are caught inside unnamed run steps, environment-prefixed commands, logical chains, semicolon-separated lines, pipelines, conditional blocks, loops, and nested command substitutions.</li>
  <li>False-positive fixtures verify that the exact same tool names produce zero offenders when they appear inside shell comments, single-quoted or double-quoted echo arguments, arithmetic variable assignments, or multi-line heredoc bodies.</li>
</ul>

<p>If you adopt this pattern in your own repository, write those synthetic fixtures before touching the live workflow assertions. Every time someone discovers a new shell idiom (such as a subshell inside a pipeline or a tab-indented heredoc), add one line to the synthetic fixture first so the scanner stays honest across future refactors.</p>

<h2>AST parsing versus indentation-based job slicing: honest trade-offs</h2>

<p>Not every workflow contract suite needs a full YAML AST rewrite on day one. In our own repository, the supply-chain suites moved to strict YAML AST parsing and POSIX shell scanning first, while an execution-policy suite checking runner tiers, shard counts, and merge-gate job wiring stayed temporarily on a small indentation-based job slicer after expanding its file discovery to both common YAML extensions. That split reflects real engineering trade-offs:</p>

<table>
  <thead>
    <tr>
      <th>Dimension</th>
      <th>Strict YAML AST and shell scanner</th>
      <th>Indentation-based job slicing</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Dependency boundary</td>
      <td>Uses a direct devDependency YAML 1.2 parser with TypeScript types and a Document AST API.</td>
      <td>Zero parser dependency, relying only on plain string scanning.</td>
    </tr>
    <tr>
      <td>Security bypass resistance</td>
      <td>High: catches unnamed steps, job-level reusable workflows, quoted or shorthand images, duplicate keys, environment-prefixed and chained shell commands, and nested command substitutions.</td>
      <td>Formatting-coupled: assumes fixed two-space job headers, four-space fields, and predictable step separators.</td>
    </tr>
    <tr>
      <td>Maintenance cost</td>
      <td>Higher upfront code for shell tokenization plus synthetic test fixtures, with low ongoing churn when workflow formatting shifts.</td>
      <td>Tiny helper upfront, yet brittle whenever a formatter or contributor reshapes a YAML list or moves a key.</td>
    </tr>
    <tr>
      <td>Best fit and migration priority</td>
      <td>Priority one for supply-chain and security boundaries where a formatting variation is an actual bypass (action SHAs, container digests, shell execution, expression injection).</td>
      <td>Acceptable temporarily for internal execution-graph checks on one well-formatted workflow, then worth migrating once a YAML parser is already in devDependencies.</td>
    </tr>
  </tbody>
</table>

<p>There is one honest caveat to keep in mind with a custom shell scanner as well. A pure TypeScript POSIX command-position scanner handles quoting, comments, pipes, logical chains, subshells, compound keywords, environment prefixes, arithmetic expansions, heredocs, and recursive command substitutions, which covers the shell subset that appears in real GitHub Actions workflows. It intentionally skips legacy backtick command substitution and full bash parameter-expansion grammar. That boundary is deliberate: keeping the scanner pure TypeScript keeps workflow contract tests running in milliseconds without installing a native parser binary, while dedicated static workflow and shell linters run alongside it on every workflow edit.</p>

<h2>Practical migration order for your own CI test suite</h2>

<p>If your repository already has regex-based workflow tests and coding agents or engineers edit CI workflows regularly, you do not need a big-bang rewrite to close the highest-risk gaps:</p>

<ol>
  <li>Audit file discovery first. Confirm every workflow test scans both standard YAML file extensions across the workflows directory and discovers every local composite action definition.</li>
  <li>Migrate security-critical pinning suites to a strict YAML 1.2 document parser with unique-key enforcement. Preserve raw scalar AST nodes wherever inline comments are part of your policy, and convert to plain objects everywhere else.</li>
  <li>Replace line-based run-script regexes with YAML script extraction plus a command-position scanner that respects quotes, comments, heredocs, and nested command substitutions.</li>
  <li>Pair every parser helper with synthetic negative tests (unnamed steps, job-level reusable workflows, shorthand images, chained commands) and synthetic false-positive tests (comments, quoted strings, arithmetic expansions, heredoc prose).</li>
  <li>Leave low-risk execution-graph checks on simpler helpers until they cause churn, or share one small YAML loader across suites once the parser is already in your devDependencies.</li>
</ol>

<p>Workflow contract tests only protect your pipeline when they fail on the same syntax GitHub Actions actually executes. Parsing YAML as a strict document AST and scanning shell scripts by command position turns fragile text assertions into real syntactic contracts that stay fast, offline, and hard to bypass accidentally.</p>
`.trim(),
};
