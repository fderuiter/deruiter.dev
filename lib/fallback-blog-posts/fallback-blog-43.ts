import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-43",
  slug: "four-layer-verification-for-deterministic-randomization-engines",
  title:
    "Four layers of verification for deterministic randomization engines in the browser",
  dek: "How I bound combinatorial inputs with BigInt preflight checks, isolate MT19937 PRNG streams by domain, hash canonical JSON payloads separately from timestamps, and test generated Python, R, SAS, and Stata scripts without faking passes.",
  pillar: "formal-verification",
  tags: "formal-verification, randomization, mt19937, canonical-json, rfc-8785, bigint, cross-language-parity, determinism",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T17:00:00.000Z"),
  updated_at: new Date("2026-12-19T17:00:00.000Z"),
  body: `
<p>When a numerical engine runs locally in a browser tab and exports runnable verification scripts for external analysts, "it gave the same answer on my laptop" is a fragile standard. A single UI tweak that draws one extra random number, a 53-bit floating-point overflow during input validation, an object whose keys serialize in a different order across runtimes, or a missing statistical interpreter treated as a passing test can break reproducibility quietly. You only find out weeks later when someone reruns the seed and gets a different table.</p>
<p>I ran into all four of those failure modes while building the browser-based randomization engine that feeds the synthetic workflows in <a href="/study-data">/study-data</a>. The clinical motivation comes straight from <a href="https://database.ich.org/sites/default/files/E9_Guideline.pdf">ICH E9 Section 2.3.2</a>, which states that a randomisation schedule documents treatment allocations and that blocked randomisation helps keep treatment groups comparable and balanced in size across a trial. Even when working purely with synthetic study designs in a local browser tool, the engineering problem is general: how do you build a deterministic numerical engine whose outputs are bounded before allocation, insulated from incidental UI changes, tamper-evident across serialization boundaries, and independently reproducible in other languages?</p>
<p>What follows is a standalone walkthrough of the four verification layers I ended up shipping. The examples come from a TypeScript clinical randomization core, yet every pattern applies directly to simulation engines, deterministic game servers, financial scenario runners, or any browser tool that has to reproduce numerical output outside JavaScript.</p>

<h2>Architectural boundaries and versioned algorithm identities</h2>
<p>Before writing any PRNG or hashing code, I drew two structural lines in <code>adr/0073-clinical-study-studio-randomization-architecture.md</code> so the numerical engine could not accumulate framework coupling or silent behavioral drift.</p>
<p>The first line is module purity. All contracts, validation rules, resource preflight checks, PRNG streams, canonical digest helpers, block and minimization algorithms, Monte Carlo simulation runners, and code packagers live inside <code>lib/randomization/</code>. That boundary is enforced in CI by the <code>randomization-engine-purity</code> rule in <code>.dependency-cruiser.cjs</code>, which fails the build if anything under <code>lib/randomization/</code> transitively imports React, Next.js, <code>app/</code>, <code>components/</code>, <code>lib/study-workspace/</code>, <code>lib/study-data/</code>, or any <code>.worker.ts</code> file. Keeping the numerical core framework-free means the exact same module runs inside a browser Web Worker, a Node CLI script, and a Vitest unit suite without mocks or environment shims.</p>
<p>The second line is explicit algorithm versioning. Our synthetic pipeline already had a legacy keyed FNV-1a and Mulberry32 allocator powering existing reference studies. Replacing that allocator in place would have broken every downstream golden dataset. Instead, every randomization plan, request, and generated artifact carries an explicit versioned algorithm ID:</p>
<ul>
  <li><code>host-keyed-fnv-mulberry32-v1</code> preserves the existing keyed FNV-1a and Mulberry32 permuted-block behavior for legacy synthetic reference runs so prior outputs stay byte-identical.</li>
  <li><code>mt19937-block-v1</code> opts into pure Mersenne Twister permuted-block allocation with explicit block-size pools, tracking scopes, and ratio reduction by greatest common divisor.</li>
  <li><code>mt19937-minimization-v1</code> opts into pure Mersenne Twister ratio-normalized minimization with biased-coin probabilities in <code>(0.5, 1]</code> and virtual cohort sampling.</li>
</ul>
<p>Making the algorithm ID part of the contract prevents a subtle operational bug: nobody can pass the same visible seed string to two different engines and assume row-level parity. If a plan requests <code>mt19937-block-v1</code>, every verifier and exported script knows the exact PRNG and algorithm revision it has to match.</p>

<h2>Layer 1: Overflow-safe BigInt resource preflight contracts</h2>
<p>Browser tabs are unforgiving when a user enters a valid-looking stratification design that explodes combinatorially. Suppose someone defines 10 stratification factors with 4 levels each. Ten factors is reasonable on its own, and four levels per factor is tiny. Multiply them together and you get <code>4^10 = 1,048,576</code> stratum intersections before a single subject row is allocated. In a browser worker, trying to materialize a million intersection objects freezes the UI or kills the tab.</p>
<p>A naive guard multiplies the factor counts as ordinary JavaScript numbers and compares the product against a cap. That works until an adversarial or malformed JSON import supplies large integers whose product exceeds <code>Number.MAX_SAFE_INTEGER</code> (<code>2^53 - 1</code>) or overflows to <code>Infinity</code>, or until someone pairs a large row count with a large Monte Carlo repetition count. To eliminate arithmetic edge cases in the guard itself, <code>checkResourcePreflight</code> in <code>lib/randomization/internal/contracts.ts</code> validates every individual metric as a non-negative finite integer and then computes all products in <code>BigInt</code> before any engine code allocates an array.</p>

<table>
  <thead>
    <tr>
      <th>Resource dimension</th>
      <th>Default preflight limit</th>
      <th>Why the cap exists</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Generated allocation rows</td>
      <td><code>100,000</code></td>
      <td>Bounds schedule arrays, digest payloads, and export serializers in browser memory.</td>
    </tr>
    <tr>
      <td>Stratum intersections</td>
      <td><code>4,096</code></td>
      <td>Stops Cartesian factor expansion from blowing up heap before schedule generation begins.</td>
    </tr>
    <tr>
      <td>Treatment arms / sites</td>
      <td><code>16</code> arms / <code>256</code> sites</td>
      <td>Keeps per-stratum balance tables and ratio calculations predictable.</td>
    </tr>
    <tr>
      <td>Stratification factors / levels</td>
      <td><code>16</code> factors / <code>64</code> levels per factor</td>
      <td>Bounds factor loops before the <code>BigInt</code> intersection product runs.</td>
    </tr>
    <tr>
      <td>Imported JSON size / depth</td>
      <td><code>8 MiB</code> / depth <code>64</code></td>
      <td>Rejects oversized or deeply nested imported artifacts before recursive canonicalization.</td>
    </tr>
    <tr>
      <td>Monte Carlo repetitions / aggregate rows</td>
      <td><code>200</code> repetitions / <code>10,000,000</code> aggregate rows</td>
      <td>Caps <code>BigInt(rows) * BigInt(repetitions)</code> so QA simulations cannot lock up a worker.</td>
    </tr>
  </tbody>
</table>

<p>The implementation in <code>lib/randomization/internal/contracts.ts</code> returns structured findings with the exact stringified <code>BigInt</code> estimate alongside the configured limit, so callers can show the user why a plan was refused instead of catching an out-of-memory crash:</p>

<pre><code class="language-ts">let estimatedIntersections = BigInt(1);
if (input.factorLevelCounts !== undefined) {
  let validFactors = true;
  for (let i = 0; i &lt; input.factorLevelCounts.length; i += 1) {
    const levelCountBigInt = checkNonNegativeFiniteMetric(
      input.factorLevelCounts[i],
      limits.maxLevelsPerFactor,
      \`factors[\${i}].levels\`,
      \`Factor \${i} level count\`,
      findings
    );
    if (levelCountBigInt === null) {
      validFactors = false;
    } else {
      estimatedIntersections *= levelCountBigInt;
    }
  }

  if (
    validFactors &amp;&amp;
    estimatedIntersections &gt; BigInt(limits.maxIntersections)
  ) {
    findings.push({
      code: "RESOURCE_LIMIT_EXCEEDED",
      severity: "error",
      fieldPath: "factors",
      message: \`Stratum intersection count (\${estimatedIntersections.toString()}) exceeds the limit of \${limits.maxIntersections}.\`,
      estimatedValue: estimatedIntersections.toString(),
      limitValue: String(limits.maxIntersections),
    });
  }
}

const aggregateRows =
  rowsBigInt !== null &amp;&amp; repsBigInt !== null
    ? rowsBigInt * repsBigInt
    : BigInt(0);

if (aggregateRows &gt; BigInt(limits.maxSimulationAggregateRows)) {
  findings.push({
    code: "RESOURCE_LIMIT_EXCEEDED",
    severity: "error",
    fieldPath: "simulationAggregateRows",
    message: \`Aggregate simulation rows (\${aggregateRows.toString()}) exceed the limit of \${limits.maxSimulationAggregateRows}.\`,
    estimatedValue: aggregateRows.toString(),
    limitValue: String(limits.maxSimulationAggregateRows),
  });
}</code></pre>

<p>Notice a small detail in that loop: if a factor level count fails finite integer validation (for example <code>NaN</code>, a negative number, or a float), <code>checkNonNegativeFiniteMetric</code> records <code>INVALID_RESOURCE_METRIC</code> and returns <code>null</code>, flipping <code>validFactors</code> to <code>false</code>. That prevents a bogus secondary <code>RESOURCE_LIMIT_EXCEEDED</code> error from cluttering the findings list when the underlying input was not a valid integer in the first place.</p>
<p>Limits chosen by guesswork tend to drift out of touch with reality. To keep the defaults grounded in observed behavior, <code>scripts/randomization-limits.ts</code> runs synthetic workloads at the documented ceilings with garbage collection exposed, recording step duration, retained heap after a forced collection, and peak process RSS. The script intentionally avoids asserting fragile machine-specific latency budgets; its purpose is to produce reproducible capacity measurements whenever someone proposes raising or lowering a cap in ADR 0073.</p>

<h2>Layer 2: Domain-separated MT19937 PRNG stream isolation</h2>
<p>Once an engine accepts a user-supplied seed, the fastest way to ruin determinism is to share one global PRNG stream across unrelated concerns. In a randomization schedule generator, three distinct things ask for random numbers: the treatment allocation algorithm itself, optional randomized subject identifier tokens, and virtual cohort sampling used during minimization simulations.</p>
<p>If all three draw from the same PRNG instance, changing a cosmetic subject ID mask from sequential numbering to a randomized 6-character token shifts every subsequent draw in the treatment allocation stream. Similarly, sampling a virtual cohort of sites and covariate profiles from the allocation stream means replaying those exact same profiles through an interactive session would produce different treatment arms than the batch generator.</p>
<p>The fix in <code>lib/randomization/internal/engines/seed.ts</code> is domain separation at seed derivation time. First, <code>validateSeedValue</code> restricts every seed to 1 to 128 ASCII letters or digits (<code>[A-Za-z0-9]</code>), and <code>generateRandomSeed</code> produces a 32-character lowercase hexadecimal string from four cryptographic <code>Uint32Array</code> words (accepting an injectable entropy source for deterministic unit tests). Next, <code>deriveSeedComponents</code> normalizes the validated seed into a 32-character lowercase hex digest: if the seed is already 32 hex characters it keeps the lowercase value, and otherwise it hashes the ASCII bytes with SHA-256 and takes the first 32 hex characters. It then folds that 32-character hex string with 32-bit FNV-1a modulo <code>2147483647</code> (<code>2^31 - 1</code>) to produce a signed-32-bit-safe numeric seed that matches cleanly across languages where integer seeding is 31-bit or signed 32-bit.</p>
<p>From that single user-visible seed, <code>createRandomizationStreams</code> and <code>createCohortStream</code> spin up three completely independent MT19937 instances:</p>

<pre><code class="language-ts">export function createRandomizationStreams(seed: string): RandomizationStreams {
  const allocationSeed = deriveSeedComponents(seed);
  const identifierHex = sha256BytesHex(asciiToBytes(\`\${seed}-id\`)).slice(0, 32);
  const identifierNumericSeed = fnv1aHexToUint31(identifierHex);

  return Object.freeze({
    allocationSeed,
    identifierNumericSeed,
    allocation: createMt19937Stream(allocationSeed.numericSeed),
    identifier: createMt19937Stream(identifierNumericSeed),
  });
}

export function createCohortStream(seed: string): PrngStream {
  deriveSeedComponents(seed);
  const cohortHex = sha256BytesHex(asciiToBytes(\`\${seed}-cohort\`)).slice(0, 32);
  return createMt19937Stream(fnv1aHexToUint31(cohortHex));
}</code></pre>

<p>Because <code>validateSeedValue</code> forbids hyphens in the user-supplied seed, the suffixed strings <code>\${seed}-id</code> and <code>\${seed}-cohort</code> live in disjoint namespaces that can never collide with any valid raw seed. Editing a subject identifier mask or toggling randomized IDs only advances <code>streams.identifier</code>, leaving <code>streams.allocation</code> untouched down to the last bit. Replaying minimization profiles draws from <code>createCohortStream(seed)</code> without perturbing the biased-coin draws that assign arms.</p>
<p>It is worth being explicit about why we chose MT19937 and where its scope stops. As Makoto Matsumoto and Takuji Nishimura document on the <a href="https://www.math.sci.hiroshima-u.ac.jp/m-mat/MT/emt.html">Hiroshima University Mersenne Twister home page</a>, MT19937 offers a period of <code>2^19937 - 1</code> with a compact reference implementation (<code>mt19937ar.c</code>), and it is built for Monte Carlo simulation rather than cryptography. Observing 624 consecutive 32-bit outputs is enough to reconstruct the internal state of MT19937, so you should never use it to generate secrets, session tokens, or unguessable passwords. For reproducible schedules and cross-language statistical parity, though, its 624-word twist and tempering equations are simple enough to implement identically in 50 lines of TypeScript, Python, R, SAS, and Stata without relying on differing standard-library RNG wrappers.</p>

<h2>Layer 3: RFC 8785-inspired canonical JSON and separated SHA-256 digests</h2>
<p>Reproducing the same rows is only half of verification. You also need a compact, tamper-evident fingerprint that lets a reviewer confirm an exported schedule matches the exact inputs and schema versions that created it, even after the JSON has been parsed, stored, and re-serialized by another tool.</p>
<p>Standard <code>JSON.stringify</code> is a poor basis for cryptographic digests. Object property order depends on insertion order, <code>NaN</code> and <code>Infinity</code> silently coerce to <code>null</code>, <code>-0</code> and <code>0</code> can behave inconsistently across serializers, and <code>undefined</code> entries inside arrays silently turn into <code>null</code>. On top of that, if you hash the generation timestamp together with the schedule rows, running the exact same plan five seconds later produces a different hash, which breaks deterministic replay checks.</p>
<p>I modeled <code>lib/randomization/internal/integrity/canonical-digest.ts</code> on <a href="https://www.rfc-editor.org/rfc/rfc8785">IETF RFC 8785 (JSON Canonicalization Scheme)</a>, specifically Section 3.2.2.3 on IEEE 754 number serialization and rejecting non-finite numbers, and Section 3.2.3 on recursive lexicographic sorting of object keys (including objects nested inside arrays). The serializer in <code>canonicalizeAuditValue</code> enforces four strict rules before any SHA-256 hash is computed:</p>
<ol>
  <li>Any non-finite number (<code>NaN</code>, <code>Infinity</code>, or <code>-Infinity</code>) throws immediately with the exact field path instead of turning into <code>null</code>.</li>
  <li>Negative zero (<code>Object.is(value, -0)</code>) normalizes to <code>0</code> before serialization.</li>
  <li>Plain objects sort their keys recursively with <code>Object.keys(record).sort()</code>, omit <code>undefined</code> properties, and reject non-plain objects such as class instances, <code>Date</code> objects, or <code>Map</code>s. Arrays preserve element order and reject <code>undefined</code> elements.</li>
  <li>Every digest function hashes the UTF-8 bytes of that canonical string with SHA-256.</li>
</ol>
<p>Instead of lumping every piece of metadata into one hash, <code>canonical-digest.ts</code> separates identity into three distinct digests:</p>
<ul>
  <li><code>computePlanDigest(plan)</code> hashes the submitted plan wrapper (<code>planDigestVersion: 1</code> plus <code>plan</code>). The Web Worker client sends this digest with every generation request and checks the echoed digest on the response, so an out-of-order worker reply from an older edit can never overwrite the active UI state.</li>
  <li><code>computeContentDigest(input)</code> hashes <code>artifactSchemaVersion</code>, <code>contractVersion</code>, <code>planSchemaVersion</code>, <code>algorithmId</code>, <code>request</code>, <code>reducedRatios</code>, and <code>rows</code>. It deliberately excludes <code>generatedAtIso</code> so two runs of the same plan on different days produce the exact same numerical content digest.</li>
  <li><code>computeEventProvenanceDigest(contentDigestHex, generatedAtIso, study)</code> binds the content digest to a UTC ISO timestamp and the host study provenance record when a caller needs to fingerprint a specific generation event without polluting content identity.</li>
</ul>
<p>Finally, <code>buildImmutableArtifact</code> solves a sneaky JavaScript footgun: caller mutation after generation. Even if your engine computes a valid SHA-256 digest, holding direct object references to the caller's draft request or row array lets a later UI edit mutate the artifact in memory after its digest was computed. To close that gap, <code>buildImmutableArtifact</code> detaches the request and rows by round-tripping them through <code>canonicalizeAuditValue</code> and <code>JSON.parse</code>, computes the content digest over the detached copies, records the UTC timestamp via an injectable clock, and runs a recursive <code>deepFreeze</code> over the entire returned object graph:</p>

<pre><code class="language-ts">export function buildImmutableArtifact(
  input: BuildArtifactInput
): RandomizationArtifact {
  const clock = input.now ?? (() =&gt; new Date());
  const generatedAtIso = clock().toISOString();

  const clonedRequest = JSON.parse(
    canonicalizeAuditValue(input.request)
  ) as BuildArtifactInput["request"];
  const clonedRatios = [...input.reducedRatios];
  const clonedRows = JSON.parse(
    canonicalizeAuditValue(input.rows)
  ) as BuildArtifactInput["rows"];

  const digest = computeContentDigest({
    request: clonedRequest,
    reducedRatios: clonedRatios,
    rows: clonedRows,
  });

  const artifact: RandomizationArtifact = {
    provenance: {
      contractVersion: RANDOMIZATION_CONTRACT_VERSION,
      planSchemaVersion: RANDOMIZATION_PLAN_SCHEMA_VERSION,
      artifactSchemaVersion: RANDOMIZATION_ARTIFACT_SCHEMA_VERSION,
      algorithmId: clonedRequest.algorithmId,
      generatedAtIso,
      study: clonedRequest.provenance,
    },
    request: clonedRequest,
    reducedRatios: clonedRatios,
    rows: clonedRows,
    digest,
  };

  return deepFreeze(artifact);
}</code></pre>

<p>The result is a deeply frozen, tamper-evident artifact: mutating the original draft object in the UI cannot change the stored artifact, and trying to mutate the artifact itself throws in strict mode. Notice also that round-tripping through <code>canonicalizeAuditValue</code> doubles as a structural validation gate, catching any stray <code>NaN</code> or non-plain object before the artifact ever leaves the engine.</p>

<h2>Layer 4: Cross-language parity across TypeScript, Python, R, SAS, and Stata</h2>
<p>Browser engines that export verification scripts face a classic credibility gap: it is easy to generate Python, R, SAS, or Stata code that looks plausible in a code review yet fails on a syntax typo, an encoding mismatch, a locale-dependent sort order, or a subtle difference in integer arithmetic. Unit tests that only assert substrings on generated text files catch almost none of those failures.</p>
<p>To test the exported packages the way an independent statistician actually runs them, <code>scripts/randomization-code-parity.ts</code> executes the real generated ZIP archives against real external runtimes. For every requested language (<code>python</code>, <code>r</code>, <code>sas</code>, <code>stata</code>), every supported mode (<code>static</code> and, where available, <code>dynamic</code>), and every reference plan in <code>RANDOMIZATION_PARITY_PROFILES</code>, <code>runRandomizationCodeParity</code> generates a TypeScript artifact with a fixed clock, builds the downloadable ZIP via <code>prepareRandomizationCodePackage</code>, unpacks the archive into a fresh temporary directory via <code>mkdtempSync</code>, invokes the target runtime on the companion test script, checks the exit code and output or log markers, and deletes the temporary directory in a <code>finally</code> block.</p>
<p>Two design decisions in <code>scripts/randomization-code-parity.ts</code> turned out to matter more than I expected.</p>
<p>First, locale normalization. Python and R scripts are executed with <code>LANG: "C"</code> and <code>LC_ALL: "C"</code> in the child environment, and Python runs with <code>-I</code> (isolated mode) so user site packages or local environment variables cannot alter imports or string collation. SAS runs in batch mode with explicit UTF-8 encoding and log inspection (<code>NOTE: randomization_schedule matches test_data.csv.</code> with zero <code>^ERROR</code> lines), while Stata runs in quiet batch mode checking for <code>OK: rows match test_data.csv</code> and zero <code>r(code);</code> error lines. Running under <code>LANG=C LC_ALL=C</code> eliminates a whole class of machine-dependent failures where a developer's macOS locale sorts stratum keys differently from a Linux CI container.</p>
<p>Second, honest three-state reporting. Licensed statistical runtimes like SAS and Stata are rarely installed on every developer laptop or free-tier CI runner. A surprisingly common shortcut in multi-language test runners is to skip missing interpreters and report the suite as green. That hides the gap between "verified" and "never ran." Instead, <code>ParityStatus</code> defines exactly three outcomes: <code>"match"</code>, <code>"mismatch"</code>, and <code>"unexecuted"</code>:</p>

<pre><code class="language-ts">export type ParityStatus = "match" | "mismatch" | "unexecuted";

export interface ParityResult {
  readonly language: RandomizationCodeLanguage;
  readonly mode: Exclude&lt;RandomizationCodeMode, "both"&gt;;
  readonly profile: string;
  readonly rows: number;
  readonly status: ParityStatus;
  readonly detail: string;
}

export interface ParityReport {
  readonly reportVersion: 1;
  readonly generatedAtIso: string;
  readonly contractVersion: number;
  readonly staticGeneratorVersion: number;
  readonly dynamicGeneratorVersion: number;
  readonly runtimes: Readonly&lt;
    Record&lt;
      RandomizationCodeLanguage,
      { readonly executable: string | null; readonly version: string | null }
    &gt;
  &gt;;
  readonly results: readonly ParityResult[];
  readonly summary: Readonly&lt;Record&lt;ParityStatus, number&gt;&gt;;
}</code></pre>

<p>When an executable is not configured (for example when neither <code>RANDOMIZATION_PARITY_SAS</code> nor <code>RANDOMIZATION_PARITY_STATA</code> is set in the runner environment) or fails its version probe, <code>runRandomizationCodeParity</code> records <code>status: "unexecuted"</code> with the exact reason in <code>detail</code>. The CLI exits with status <code>1</code> on any <code>mismatch</code>, and when invoked with the require-languages flag for Python and R in CI, it also exits with status <code>1</code> if either required language went <code>unexecuted</code>. The resulting JSON <code>ParityReport</code> captures the contract version, generator versions, detected runtime executables and versions, per-profile outcomes, and summary counts in one machine-readable file. Nobody can mistake an unexecuted SAS check for a verified match.</p>

<h2>Engineering trade-offs and honest limits</h2>
<p>Putting these four layers together paid off quickly when coding agents or I touched the serialization or block-generation logic, because drift shows up as a concrete digest mismatch or parity failure within seconds. Still, every layer carries real trade-offs and boundaries that are worth stating plainly.</p>
<p>First, canonical JSON in JavaScript relies on <code>Object.keys(record).sort()</code>, which sorts by UTF-16 code units. That matches RFC 8785 Section 3.2.3 for BMP keys and all ASCII schema keys we use, while reminding us to keep audit payload keys strictly ASCII rather than relying on locale-sensitive collation. Similarly, rejecting non-plain objects and <code>NaN</code> throws early, which is good for integrity and means every caller has to sanitize draft UI inputs before handing them to the digest layer.</p>
<p>Second, local browser execution imposes an honest privacy and blinding boundary. As ADR 0073 states, display personas and blinding toggles in a local browser tool are UI preferences only. Because the full seed, plan, and exported verification scripts live right there in the visitor's browser, anyone inspecting the export can reconstruct every treatment assignment. This architecture verifies deterministic math and cross-language reproducibility over synthetic studies; it is not an interactive web response system (IWRS) with server-side treatment blinding or access control.</p>
<p>Third, cross-language parity carries a real maintenance tax. Every time we add a new allocation option or adjust a dynamic generator version, the TypeScript core and the generated Python, R, SAS, and Stata templates have to stay in lockstep, and SAS and Stata parity still requires a licensed environment to move from <code>unexecuted</code> to <code>match</code>. Even with that cost, I would keep all four layers in any future numerical engine. Bounding inputs in <code>BigInt</code> before allocation, isolating PRNG streams by domain, separating content digests from timestamps on deeply frozen artifacts, and refusing to fake passes for missing runtimes turn "works on my machine" into a set of concrete, checkable invariants.</p>
`.trim(),
};
