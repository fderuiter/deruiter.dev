import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-26",
  slug: "browser-odm-xml-parsing-and-export-performance",
  title: "Keeping ODM XML parsing and document exports fast in the browser",
  dek: "How four changes in CRF Studio cut stress ODM XML reimport time by 42.5%, shrank annotated PDF output by 89.4%, sped up DOCX generation by 1.91x, and cut scenario runner latency by 46.6%.",
  pillar: "clinical-data-engineering",
  tags: "clinical-data-engineering, cdisc, odm-xml, crf, performance, web-workers, pdf, docx, sdtm",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-12-17T19:00:00.000Z"),
  updated_at: new Date("2026-12-17T19:00:00.000Z"),
  body: `
<p>Browser clinical tools feel fast on a two-form demo study and stall as soon as someone loads a real protocol. In <a href="/crf">CRF Studio</a>, everything runs in the browser: parsing ODM XML into a study model, generating annotated PDF and DOCX specifications, and running conditional-logic test scenarios against every form. When I benchmarked those paths against a stress study, four bottlenecks stood out.</p>
<p>Each one came from repeated work that scaled poorly with study size: per-character regular expressions in the XML tokenizer, uncompressed PDF streams built on the main thread, per-cell border markup in Word tables, and linear field scans inside scenario runs. Four merged commits on <code>main</code> (<code>7056dab1</code> in PR #4330, <code>d878ba47</code> in PR #4326, <code>87eae34f</code> in PR #4327, and <code>b7f53f7a</code> in PR #4254) cut those costs without changing the exported artifacts or adding backend dependencies.</p>

<h2>Replacing regex tokenization and repeated child scans in ODM XML parsing</h2>
<p>According to the <a href="https://www.cdisc.org/standards/data-exchange/odm">CDISC ODM-XML overview</a>, ODM-XML provides the common base structure extended by Define-XML, SDM-XML, Dataset-XML, CTR-XML, and CT-XML. A full study metadata file holds thousands of <code>ItemDef</code>, <code>ItemGroupDef</code>, <code>CodeList</code>, <code>ConditionDef</code>, and <code>FormDef</code> elements. I parse that XML in CRF Studio with a pure TypeScript parser so untrusted markup never reaches browser DOM APIs.</p>
<p>Profiling stress reimports showed two hot spots. First, <code>lib/crf/internal/codecs/xml-parser.ts</code> tested every character of every tag and attribute name with single-character regular expressions and sliced single characters inside <code>readName</code>. Second, <code>lib/crf/internal/odm-xml-parser.ts</code> scanned <code>MetaDataVersion</code> children eight separate times and resolved repeating-table parents with <code>sections.flatMap((s) =&gt; s.fields).find(...)</code> inside the form loop.</p>
<p>Commit <code>7056dab1</code> (PR #4330) replaced the regex checks with numeric <code>charCodeAt</code> helpers (<code>isNameStartCharCode</code>, <code>isNameCharCode</code>, and <code>isWhitespaceAt</code>) that handle ASCII ranges directly and fall back to <code>/\s/</code> only for non-ASCII character codes:</p>

<pre><code class="language-typescript">function isNameStartCharCode(code: number): boolean {
  return (
    (code &gt;= 0x41 &amp;&amp; code &lt;= 0x5a) ||
    (code &gt;= 0x61 &amp;&amp; code &lt;= 0x7a) ||
    code === 0x5f ||
    code === 0x3a ||
    code &gt;= 0xc0
  );
}

function isNameCharCode(code: number): boolean {
  return (
    (code &gt;= 0x41 &amp;&amp; code &lt;= 0x5a) ||
    (code &gt;= 0x61 &amp;&amp; code &lt;= 0x7a) ||
    (code &gt;= 0x30 &amp;&amp; code &lt;= 0x39) ||
    code === 0x5f ||
    code === 0x3a ||
    code === 0x2e ||
    code === 0x2d ||
    code &gt;= 0xb7
  );
}</code></pre>

<p>The same commit added <code>groupDirectChildElementsByLocalName</code> in <code>lib/crf/internal/codecs/xml-parser.ts</code> to bucket direct child elements into a <code>Map&lt;string, XmlElementNode[]&gt;</code> in one pass. In <code>lib/crf/internal/odm-xml-parser.ts</code>, the parser now groups <code>MetaDataVersion</code> children once, reads child elements inside <code>CodeList</code>, <code>ItemDef</code>, <code>ItemGroupDef</code>, and <code>FormDef</code> in single loops, and tracks cloned fields in a per-form <code>Map&lt;string, CRFField&gt;</code> so <code>parentTableFieldId</code> resolves in constant time while preserving first-match behavior on duplicate IDs.</p>
<p>On the stress ODM XML reimport benchmark, median latency dropped by 42.5%, from 496.6 ms to 285.3 ms.</p>

<h2>Moving compressed PDF generation to a Web Worker</h2>
<p>Annotated CRF books can run to dozens of pages of form tables, CDASH prompts, and SDTM annotations. Generating that PDF synchronously on the UI thread froze clicks and scrolling until <code>jsPDF</code> finished, and leaving PDF stream compression off produced huge files.</p>
<p>MDN's <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">Using Web Workers</a> guide documents how background worker threads keep heavy computation off the main UI thread. Offloading the render still wastes memory if you clone a multi-megabyte result back across <code>postMessage</code>. MDN's <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects">Transferable objects</a> specification shows how passing an <code>ArrayBuffer</code> in the transfer list moves ownership without copying bytes and detaches the buffer in the sender context.</p>
<p>Commit <code>d878ba47</code> (PR #4326) wired both pieces together. In <code>lib/crf/internal/export-pdf.ts</code>, <code>buildStudyPdfDocument</code> turned on stream deflation with <code>compress: true</code>, and <code>generateStudyPdfArrayBuffer</code> outputs the raw <code>ArrayBuffer</code> directly instead of wrapping an intermediate <code>Blob</code>. In <code>lib/crf/internal/export-pdf-worker.ts</code>, the worker renders the PDF and transfers the buffer with zero copy:</p>

<pre><code class="language-typescript">export function processExportPdfWorkerRequest(req: ExportPdfWorkerRequest): {
  response: ExportPdfWorkerResponse;
  transferables: Transferable[];
} {
  try {
    const buffer = generateStudyPdfArrayBuffer(req.study, req.options);
    return {
      response: { id: req.id, buffer },
      transferables: [buffer],
    };
  } catch (err) {
    const errorName = err instanceof Error ? err.name : "Error";
    const errorMessage = err instanceof Error ? err.message : String(err);
    return {
      response: { id: req.id, errorName, errorMessage },
      transferables: [],
    };
  }
}</code></pre>

<p>In <code>lib/crf/export-pdf.ts</code>, <code>generateStudyPdf</code> reuses a lazy worker instance in the browser and falls back to in-process generation in Node, during SSR, or if the worker errors out. Enabling stream compression shrank the stress annotated PDF by 89.4%, from 11.63 MiB down to 1.23 MiB, while the worker keeps the UI responsive during rendering.</p>

<h2>Moving DOCX borders from every cell to the table level</h2>
<p>WordprocessingML tables accept border definitions in two places. The Microsoft Learn Open XML SDK documentation for <a href="https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tablecellborders">TableCellBorders</a> (<code>w:tcBorders</code>) defines per-cell border overrides, while <a href="https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tableborders">TableBorders</a> (<code>w:tblBorders</code>) defines shared borders once on the table itself.</p>
<p>CRF Studio's DOCX exporter used to attach a full border object to every <code>TableCell</code> in section tables, the table of contents, and the SDTM specification appendix. On a large study, that multiplied XML node allocation and serialization work inside the <code>docx</code> builder by the number of cells.</p>
<p>Commit <code>87eae34f</code> (PR #4327) defined a shared <code>DATA_TABLE_BORDERS</code> constant in <code>lib/crf/internal/export-docx.ts</code> and applied it once per <code>Table</code> across section tables, the table of contents table, and the SDTM specification table:</p>

<pre><code class="language-typescript">const DATA_TABLE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: "CBD5E1",
};

const DATA_TABLE_BORDERS = {
  top: DATA_TABLE_BORDER,
  bottom: DATA_TABLE_BORDER,
  left: DATA_TABLE_BORDER,
  right: DATA_TABLE_BORDER,
  insideHorizontal: DATA_TABLE_BORDER,
  insideVertical: DATA_TABLE_BORDER,
};</code></pre>

<p>The rendered document looks the same in Word because every interior and exterior edge still gets the same single-line <code>CBD5E1</code> border. Dropping redundant <code>w:tcBorders</code> markup sped up stress DOCX export by 1.91x, from 6067.6 ms to 3183.9 ms, and cut the resulting file size by 23.8%, from 319 KiB to 243 KiB.</p>

<h2>Indexing scenario runs and conditional rule evaluation</h2>
<p>The fourth bottleneck sat in the test-scenario runner that authors use to verify edit checks and conditional visibility after a form amendment. Running a batch of scenarios against a large form did three kinds of repeated work: linear <code>fieldsList.find(...)</code> calls during expression evaluation, filtering every conditional rule for every field, and recomputing the form fingerprint inside each scenario check.</p>
<p>Commit <code>b7f53f7a</code> (PR #4254) indexed all three paths:</p>
<ul>
  <li><code>lib/crf/internal/expression-evaluator.ts</code> added <code>buildFieldLookupMap</code>, which indexes each field by both <code>field.id</code> and <code>field.variableName</code> while keeping first-match precedence identical to <code>Array.prototype.find</code>.</li>
  <li><code>lib/crf/internal/conditional-logic.ts</code> updated <code>resolveFormConditionalState</code> to bucket conditional rules by <code>targetFieldId</code> in one pass before looping over fields, avoiding repeated full-list rule scans.</li>
  <li><code>lib/crf/internal/test-scenarios.ts</code> updated <code>runScenariosForForm</code> to compute <code>fingerprintForm(form)</code> once and pass <code>precomputedFingerprint</code> into <code>runScenario</code> and <code>getScenarioStanding</code> for every scenario in the batch.</li>
</ul>

<pre><code class="language-typescript">export function buildFieldLookupMap(
  fieldsList: readonly CRFField[]
): FieldLookupMap {
  const map = new Map&lt;string, CRFField&gt;();
  for (const field of fieldsList) {
    if (!map.has(field.id)) {
      map.set(field.id, field);
    }
    if (field.variableName !== undefined &amp;&amp; !map.has(field.variableName)) {
      map.set(field.variableName, field);
    }
  }
  return map;
}</code></pre>

<p>Those indexes cut the stress median runtime of <code>runScenariosForForm</code> by 46.6%, from 240.2 ms to 128.3 ms.</p>

<h2>Trade-offs</h2>
<p>All four paths stay in plain TypeScript in the browser, with no server-side export queue and no WebAssembly build step. The cost is a bit more code to maintain: the worker path and in-process fallback for PDF export have to stay in sync, and every lookup map in the parser and evaluator has to preserve first-match precedence when a form has duplicate field IDs. For the latency and file-size numbers above, I am happy to carry that code.</p>
<p>You can try the ODM XML importer, PDF and DOCX exporters, and scenario runner in <a href="/crf">CRF Studio</a>.</p>
`.trim(),
};
