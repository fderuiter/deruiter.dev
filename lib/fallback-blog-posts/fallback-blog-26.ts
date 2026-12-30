import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-26",
  slug: "browser-odm-xml-parsing-and-export-performance",
  title:
    "Browser ODM-XML Parsing, Annotated PDF Workers, and Fast Clinical Spec Exports",
  dek: "How replacing per-character regex tokenization, moving compressed annotated PDF generation into a Web Worker, consolidating DOCX table borders, and indexing conditional-logic scenarios cut latency and file size in CRF Studio.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, cdisc, odm-xml, crf, performance, web-workers, pdf, docx, sdtm",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-17T19:00:00.000Z"),
  updated_at: new Date("2026-12-30T17:50:00.000Z"),
  body: `
<p>Browser-based clinical authoring tools almost always feel instantaneous on a two-form demo study and stall the moment someone imports a real protocol. In <a href="/crf">CRF Studio</a>, the entire authoring loop runs locally in the browser: parsing CDISC ODM-XML into an editable study graph, generating annotated PDF and Word specifications for clinical review, and running conditional-logic test scenarios across every form. Profiling those paths against a large stress study exposed four distinct bottlenecks that all stemmed from the same root cause: repeated work that scaled poorly with study size.</p>

<p>Fixing them required no backend job queue, no server-side document converter, and no WebAssembly build pipeline. Four targeted architectural changes cut stress ODM-XML reimport latency by 42.5%, shrank annotated PDF output by 89.4% while keeping the interface responsive, sped up Word specification exports by 1.91x, and reduced batch scenario runner latency by 46.6%. Every exported file stayed structurally identical for reviewers.</p>

<h2>Replacing per-character regex scanning and repeated child traversals in ODM-XML parsing</h2>

<p>As described in the <a href="https://www.cdisc.org/standards/data-exchange/odm">CDISC ODM-XML overview</a>, ODM-XML provides the foundational exchange structure extended by Define-XML, SDM-XML, Dataset-XML, CTR-XML, and CT-XML. A realistic study metadata file carries thousands of item definitions, item groups, codelists, conditional rules, and form references. In CRF Studio, I parse incoming XML with a pure TypeScript parser rather than browser DOM APIs so untrusted study files never touch the document tree or trigger browser-specific XML quirks.</p>

<p>When I profiled stress reimports, two expenses dominated the flame graph. The first sat inside the tokenizer: reading every tag name, attribute name, and whitespace boundary tested single characters with regular expressions and sliced single-character strings in tight loops. On a small file that overhead vanishes in noise. Across tens of thousands of XML tokens, allocating short strings and invoking regex engines per character burns hundreds of milliseconds on work that integer comparisons can finish in a few CPU cycles.</p>

<p>Replacing those per-character regular expressions with direct ASCII character-code range checks removed the regex engine from the hot path for almost every XML identifier. Standard uppercase letters, lowercase letters, digits, underscores, colons, periods, and hyphens resolve with simple numeric bounds, falling back to Unicode whitespace checks only when a character code sits outside the ASCII range. Tag and attribute names are then sliced once from start offset to end offset instead of concatenated character by character.</p>

<p>The second parsing bottleneck sat one layer higher in the metadata mapper. The original importer scanned the children of the metadata version element eight separate times to collect forms, item groups, items, codelists, and conditions, and then performed linear searches across flattened section arrays to resolve repeating-table parent fields inside each form loop. Grouping direct child elements by local tag name into a hash map during a single pass eliminated all eight repeated traversals. Tracking cloned form fields in a per-form lookup map turned repeating-table parent resolution from a quadratic scan into a constant-time lookup, while preserving first-match precedence whenever a malformed import contains duplicate field identifiers.</p>

<p>Together, numeric tokenization and single-pass child bucketing cut median stress ODM-XML reimport latency by 42.5%, dropping from 496.6 ms down to 285.3 ms. For clinical data managers iterating on protocol metadata, that is the difference between a noticeable UI hiccup and a reimport that feels immediate.</p>

<h2>Moving compressed annotated PDF generation into a Web Worker</h2>

<p>Annotated Case Report Form books routinely run to dozens of pages packed with form tables, CDASH collection prompts, codelist appendices, and SDTM mapping annotations. Generating that PDF synchronously on the main browser thread froze clicks, keyboard navigation, and scrolling until layout and serialization finished. On top of the UI freeze, leaving PDF stream compression disabled produced bloated multi-megabyte documents that slowed downloads and bloated email attachments.</p>

<p>MDN's <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">Using Web Workers</a> guide outlines the standard remedy: move heavy serialization onto a background worker thread so the main thread stays free to paint frames and handle user input. Moving the work off-thread introduces a subtle memory trap if you pass a large binary buffer back through structured cloning, which copies every byte across threads and doubles peak memory. MDN's <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects">Transferable objects</a> specification solves that cleanly by transferring ownership of the underlying raw array buffer with zero copy, detaching it from the worker context as it arrives on the main thread.</p>

<p>Turning on stream deflation inside the PDF generator and returning a raw array buffer directly (skipping intermediate binary blob wrappers) paired naturally with a lazy worker instance. The browser reuses that background worker across repeated exports instead of paying thread startup overhead on every click. Because static rendering, unit tests, and restricted browser environments do not always permit worker creation, the export entry point falls back automatically to in-process generation whenever a worker is unavailable or fails during initialization.</p>

<p>Enabling PDF stream compression alone shrank the stress annotated PDF by 89.4%, from 11.63 MiB down to 1.23 MiB. Moving layout and compression into the background worker kept the authoring interface responsive throughout the render, so a user can keep reading form definitions while the annotated book compiles.</p>

<h2>Consolidating WordprocessingML borders from every cell to the table level</h2>

<p>Clinical operations teams often ask for Word specifications alongside PDFs so reviewers can leave tracked changes and inline comments during study build sign-off. WordprocessingML defines table borders in two places, documented in Microsoft Learn's Open XML SDK references for <a href="https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tablecellborders">TableCellBorders</a> and <a href="https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tableborders">TableBorders</a>. Cell-level border overrides let a single cell diverge from its neighbors, while table-level border definitions apply shared exterior and interior grid lines once to the entire table.</p>

<p>The initial Word exporter attached a full set of four edge borders to every single cell across every section table, the table of contents, and the SDTM specification appendix. On a large study with hundreds of fields and multi-column metadata tables, that design multiplied XML node allocation, attribute serialization, and ZIP compression work by the total cell count.</p>

<p>Moving those uniform slate borders up to a single shared table-level border configuration eliminated thousands of redundant cell-level XML elements without changing a single pixel of the rendered document in Microsoft Word or LibreOffice. Every outer edge and every interior horizontal and vertical divider still draws the exact same thin border. Cutting out that redundant cell markup sped up stress DOCX export by 1.91x, from 6067.6 ms down to 3183.9 ms, and reduced the output archive size by 23.8%, from 319 KiB down to 243 KiB.</p>

<h2>Indexing conditional-logic evaluation and scenario batches</h2>

<p>The fourth bottleneck appeared in the test-scenario runner that study builders use to verify edit checks and conditional field visibility after a form amendment. Running a suite of verification scenarios against a dense form repeated three expensive operations on every single scenario:</p>

<ul>
  <li>Expression evaluation scanned the entire form field list linearly whenever a formula referenced another field by identifier or variable name.</li>
  <li>Conditional visibility resolution filtered the full array of form rules from scratch for every individual field on the form.</li>
  <li>Scenario staleness checks recomputed the structural form fingerprint inside each scenario execution instead of once per batch.</li>
</ul>

<p>Indexing those three paths removed the quadratic growth while keeping evaluation semantics exact. Building a lookup map once per form indexed every field by both its internal identifier and its variable name, inserting keys only when absent so first-match precedence remained identical to a linear scan on forms with duplicate names. Bucketing conditional rules by target field identifier in a single pass before iterating over fields eliminated repeated full-list rule filtering. Finally, computing the form fingerprint once at the start of a batch and passing that precomputed digest into each scenario evaluation avoided hashing the same form definition dozens of times.</p>

<p>Those three indexing changes cut median stress runtime for batch scenario execution by 46.6%, dropping from 240.2 ms to 128.3 ms. When an author edits a skip pattern or edit check expression and re-runs the verification suite, feedback returns before their hand leaves the keyboard.</p>

<h2>Engineering trade-offs worth keeping</h2>

<p>Keeping all four pipelines in plain TypeScript inside the browser avoids server infrastructure, upload latency, and privacy questions around sending draft study specifications to a third-party rendering backend. The trade-off is a modest increase in local complexity: the PDF worker path and its in-process fallback must remain behaviorally identical, and every lookup map in the XML importer and expression evaluator must preserve first-match semantics so duplicate identifiers never silently flip behavior.</p>

<p>For clinical tooling that aims to run locally with zero server round-trips, those trade-offs pay for themselves on the very first real protocol. You can test the ODM-XML importer, annotated PDF and Word exporters, and conditional scenario runner directly in <a href="/crf">CRF Studio</a>. For deeper background on the standards and architecture behind these pipelines, read <a href="/blog/cdisc-odm-sdtm-clinical-data-pipelines">CDISC ODM and SDTM Clinical Data Pipelines</a>, <a href="/blog/ast-compilers-vs-regex-clinical-form-validation">AST Compilers vs Regex in Clinical Form Validation</a>, <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">An Export Is a Claim Until the Schema Agrees</a>, and <a href="/blog/resilient-web-workers-trusted-types-fallback-and-stale-response-guards">Resilient Web Workers, Trusted Types Fallbacks, and Stale Response Guards</a>.</p>
`.trim(),
};
