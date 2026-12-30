import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-43",
  slug: "four-layer-verification-for-deterministic-randomization-engines",
  title:
    "Four Layers of Verification for Deterministic Browser Randomization Engines",
  dek: "How to bound combinatorial inputs with arbitrary-precision preflight checks, isolate Mersenne Twister streams by domain, hash canonical JSON separately from timestamps, and verify Python, R, SAS, and Stata exports without faking passes.",
  pillar: "formal-verification",
  tags: "formal-verification, randomization, mt19937, canonical-json, rfc-8785, bigint, cross-language-parity, determinism",
  published: true,
  reading_time_minutes: 13,
  hero_image_url: null,
  created_at: new Date("2026-12-19T17:00:00.000Z"),
  updated_at: new Date("2026-12-30T22:24:00.000Z"),
  body: `
<p>When a numerical engine runs locally in a browser tab and exports runnable verification scripts for external analysts, "it gave the same answer on my laptop" is a fragile standard. A single UI tweak that draws one extra random number, a 53-bit floating-point overflow during input validation, an object whose keys serialize in a different order across runtimes, or a missing statistical interpreter treated as a passing test can break reproducibility quietly. You only find out weeks later when someone reruns the seed and gets a different table.</p>

<p>I ran into all four of those failure modes while building the browser-based randomization engine that feeds the synthetic workflows in <a href="/study-data">Study Data Pipeline</a>. The clinical motivation comes straight from <a href="https://database.ich.org/sites/default/files/E9_Guideline.pdf">ICH E9 Section 2.3.2</a>, which explains that a randomisation schedule documents treatment allocations and that blocked randomisation helps keep treatment groups comparable and balanced in size across a trial. Even when working purely with synthetic study designs in a local browser tool, the engineering problem is general: how do you build a deterministic numerical engine whose outputs are bounded before allocation, insulated from incidental UI changes, tamper-evident across serialization boundaries, and independently reproducible in other languages?</p>

<p>What follows is a standalone walkthrough of the four verification layers I ended up shipping. The examples come from a browser clinical randomization core, yet every pattern applies directly to simulation engines, deterministic game servers, financial scenario runners, or any client-side tool that has to reproduce numerical output outside JavaScript.</p>

<h2>Architectural boundaries and versioned algorithm identities</h2>

<p>Before writing any PRNG or hashing logic, I drew two structural lines so the numerical engine could not accumulate framework coupling or silent behavioral drift over time.</p>

<p>The first line is strict module purity. All contracts, validation rules, resource preflight checks, PRNG streams, canonical digest helpers, block and minimization algorithms, Monte Carlo simulation runners, and code packagers live inside a single pure numerical core. Automated dependency-boundary checks fail the build if anything inside that core transitively imports UI frameworks, routing layers, application pages, study-workspace stores, or worker wrappers. Keeping the numerical core framework-free means the exact same logic runs inside a browser Web Worker, a Node verification runner, and unit test suites without DOM mocks or environment shims.</p>

<p>The second line is explicit algorithm versioning. Our synthetic pipeline already had a legacy keyed FNV-1a and Mulberry32 allocator powering existing reference studies. Replacing that allocator in place would have broken every downstream golden dataset. Instead, every randomization plan, request, and generated artifact carries an explicit versioned algorithm identifier:</p>

<ul>
  <li>A legacy keyed permuted-block identifier preserves the existing FNV-1a and Mulberry32 behavior for older synthetic reference runs so prior outputs stay byte-identical.</li>
  <li>A Mersenne Twister permuted-block identifier opts into pure MT19937 allocation with explicit block-size pools, tracking scopes, and allocation ratio reduction by greatest common divisor.</li>
  <li>A Mersenne Twister minimization identifier opts into pure MT19937 ratio-normalized minimization with biased-coin probabilities strictly above 0.5 up to 1.0 and virtual cohort sampling.</li>
</ul>

<p>Making the algorithm identifier part of the contract prevents a subtle operational bug: nobody can pass the same visible seed string to two different engines and assume row-level parity. When a plan declares a specific versioned algorithm identity, every verifier and exported script knows the exact PRNG and allocation revision it must match.</p>

<h2>Layer 1: Overflow-safe BigInt resource preflight contracts</h2>

<p>Browser tabs are unforgiving when a user enters a valid-looking stratification design that explodes combinatorially. Suppose someone defines 10 stratification factors with 4 levels each. Ten factors is reasonable on its own, and four levels per factor is tiny. Multiply them together and you get 1,048,576 stratum intersections before a single subject row is allocated. In a browser worker, trying to materialize a million intersection objects freezes the UI or kills the tab.</p>

<p>A naive guard multiplies the factor counts as ordinary JavaScript numbers and compares the product against a cap. That works until an adversarial or malformed JSON import supplies large integers whose product exceeds 53-bit safe integer precision or overflows to Infinity, or until someone pairs a large row count with a large Monte Carlo repetition count. To eliminate arithmetic edge cases in the guard itself, the resource preflight contract validates every individual metric as a non-negative finite integer first and then computes all products in arbitrary-precision BigInt arithmetic before any engine code allocates an array.</p>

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
      <td>100,000</td>
      <td>Bounds schedule arrays, digest payloads, and export serializers in browser memory.</td>
    </tr>
    <tr>
      <td>Stratum intersections</td>
      <td>4,096</td>
      <td>Stops Cartesian factor expansion from blowing up heap before schedule generation begins.</td>
    </tr>
    <tr>
      <td>Treatment arms and sites</td>
      <td>16 arms and 256 sites</td>
      <td>Keeps per-stratum balance tables and ratio calculations predictable.</td>
    </tr>
    <tr>
      <td>Stratification factors and levels</td>
      <td>16 factors and 64 levels per factor</td>
      <td>Bounds factor loops before the BigInt intersection product runs.</td>
    </tr>
    <tr>
      <td>Imported JSON size and depth</td>
      <td>8 MiB and depth 64</td>
      <td>Rejects oversized or deeply nested imported artifacts before recursive canonicalization.</td>
    </tr>
    <tr>
      <td>Monte Carlo repetitions and aggregate rows</td>
      <td>200 repetitions and 10,000,000 aggregate rows</td>
      <td>Caps the BigInt product of rows times repetitions so QA simulations cannot lock up a worker.</td>
    </tr>
  </tbody>
</table>

<p>One small design detail in that preflight loop avoids confusing error messages. If any individual factor level count fails finite-integer validation (for example NaN, a negative number, or a fractional float), the validator records an invalid-metric finding and skips the secondary intersection-limit comparison for that input. That keeps callers from seeing a bogus "limit exceeded" alarm when the real problem was a malformed number, while valid oversized designs return structured findings containing both the exact BigInt estimate and the configured ceiling.</p>

<p>Limits chosen by guesswork also drift out of touch with reality. To keep defaults grounded in observed behavior, a dedicated capacity benchmark runs synthetic workloads at the documented ceilings with garbage collection exposed, recording step duration, retained heap after a forced collection, and peak resident memory. That benchmark intentionally avoids asserting fragile machine-specific latency budgets. Its purpose is to produce reproducible capacity evidence whenever someone proposes raising or lowering a ceiling.</p>

<h2>Layer 2: Domain-separated MT19937 PRNG stream isolation</h2>

<p>Once an engine accepts a user-supplied seed, the fastest way to ruin determinism is to share one global PRNG stream across unrelated concerns. In a randomization schedule generator, three distinct responsibilities ask for random numbers: the treatment allocation algorithm itself, optional randomized subject identifier tokens, and virtual cohort sampling used during minimization simulations.</p>

<p>If all three draw from the same PRNG instance, changing a cosmetic subject ID mask from sequential numbering to a randomized 6-character token shifts every subsequent draw in the treatment allocation stream. Similarly, sampling a virtual cohort of sites and covariate profiles from the allocation stream means replaying those exact same profiles through an interactive session would produce different treatment arms than the batch generator.</p>

<p>The fix is domain separation at seed derivation time. First, seed validation restricts every user-supplied seed to 1 to 128 ASCII letters or digits, forbidding punctuation and hyphens, while automatic seed generation draws a 32-character lowercase hexadecimal string from cryptographic browser entropy (accepting an injectable source for deterministic unit tests). Next, seed normalization converts any validated seed into a 32-character lowercase hexadecimal digest: if the seed is already 32 hex characters it keeps the lowercase value, and otherwise it hashes the ASCII bytes with SHA-256 and takes the first 32 hex characters. Folding that 32-character hex string with 32-bit FNV-1a modulo 2,147,483,647 yields a signed-32-bit-safe integer seed that matches cleanly across languages where integer seeding is 31-bit or signed 32-bit.</p>

<p>From that single user-visible seed, the engine derives three completely independent MT19937 streams:</p>

<ol>
  <li>The primary allocation stream uses the normalized base seed directly.</li>
  <li>The subject identifier stream hashes the seed with a dedicated hyphenated identifier suffix, folds the digest to a 31-bit seed, and initializes its own MT19937 instance.</li>
  <li>The virtual cohort stream hashes the seed with a dedicated hyphenated cohort suffix, folds the digest, and initializes a third MT19937 instance.</li>
</ol>

<p>Because seed validation forbids hyphens in the user-supplied seed, the suffixed strings live in disjoint namespaces that can never collide with any valid raw seed. Editing a subject identifier mask or toggling randomized IDs advances only the identifier stream, leaving the allocation stream untouched down to the last bit. Replaying minimization profiles draws from the cohort stream without perturbing the biased-coin draws that assign treatment arms.</p>

<p>It is worth being explicit about why we chose MT19937 and where its scope stops. As Makoto Matsumoto and Takuji Nishimura document on the <a href="https://www.math.sci.hiroshima-u.ac.jp/m-mat/MT/emt.html">Hiroshima University Mersenne Twister home page</a>, MT19937 offers a period of 2 to the 19,937 minus 1 with a compact reference implementation, and it is built for Monte Carlo simulation rather than cryptography. Observing 624 consecutive 32-bit outputs is enough to reconstruct the internal state of MT19937, so you should never use it to generate secrets, session tokens, or unguessable passwords. For reproducible schedules and cross-language statistical parity, though, its 624-word twist and tempering equations are compact enough to implement identically in TypeScript, Python, R, SAS, and Stata without relying on differing standard-library RNG wrappers.</p>

<h2>Layer 3: RFC 8785 canonical JSON and separated SHA-256 digests</h2>

<p>Reproducing the same rows is only half of verification. You also need a compact, tamper-evident fingerprint that lets a reviewer confirm an exported schedule matches the exact inputs and schema versions that created it, even after the JSON has been parsed, stored, and re-serialized by another tool. That same discipline shows up in <a href="/blog/an-export-is-a-claim-until-the-schema-agrees">schema-checked clinical exports</a> across this site.</p>

<p>Standard JSON serialization is a poor basis for cryptographic digests. Object property order depends on insertion order, NaN and Infinity silently coerce to null, negative zero and positive zero can behave inconsistently across serializers, and undefined entries inside arrays silently turn into null. On top of that, if you hash the generation timestamp together with the schedule rows, running the exact same plan five seconds later produces a different hash, which breaks deterministic replay checks.</p>

<p>I modeled our canonicalizer on <a href="https://www.rfc-editor.org/rfc/rfc8785">IETF RFC 8785 (JSON Canonicalization Scheme)</a>, specifically Section 3.2.2.3 on IEEE 754 number serialization and rejecting non-finite numbers, and Section 3.2.3 on recursive lexicographic sorting of object keys (including objects nested inside arrays). The canonicalizer enforces four strict rules before any SHA-256 hash is computed:</p>

<ol>
  <li>Any non-finite number (NaN, Infinity, or negative Infinity) fails immediately with the exact field path instead of turning into null.</li>
  <li>Negative zero normalizes to positive zero before serialization.</li>
  <li>Plain objects sort their keys recursively, omit undefined properties, and reject non-plain objects such as class instances, Date objects, or maps. Arrays preserve element order and reject undefined elements.</li>
  <li>Every digest hashes the UTF-8 bytes of that canonical string with SHA-256.</li>
</ol>

<p>Instead of lumping every piece of metadata into one hash, the integrity layer separates identity into three distinct digests:</p>

<ul>
  <li>A plan digest hashes the submitted plan payload together with its digest version. The Web Worker client sends this digest with every generation request and checks the echoed digest on the reply, so an out-of-order worker response from an older edit can never overwrite the active UI state.</li>
  <li>A content digest hashes the artifact schema version, contract version, plan schema version, algorithm identifier, request payload, reduced allocation ratios, and generated rows. It deliberately excludes the generation timestamp so two runs of the same plan on different days produce the exact same numerical content digest.</li>
  <li>An event provenance digest binds the content digest to a UTC ISO timestamp and host study provenance metadata when a caller needs to fingerprint a specific generation event without polluting content identity.</li>
</ul>

<p>Finally, artifact construction closes a sneaky JavaScript footgun: caller mutation after generation. Even if an engine computes a valid SHA-256 digest, holding direct object references to the caller's draft request or row array lets a later UI edit mutate the stored artifact in memory after its digest was computed. To close that gap, the artifact builder detaches the request and row arrays by round-tripping them through the canonical serializer and JSON parser, computes the content digest over the detached copies, stamps the UTC timestamp from an injectable clock, and recursively freezes the entire returned object graph. Round-tripping through canonical serialization doubles as a structural gate, catching any stray NaN or non-plain object before the artifact ever leaves the engine.</p>

<h2>Layer 4: Cross-language parity across TypeScript, Python, R, SAS, and Stata</h2>

<p>Browser engines that export verification scripts face a classic credibility gap: it is easy to generate Python, R, SAS, or Stata code that looks plausible in a code review yet fails on a syntax typo, an encoding mismatch, a locale-dependent sort order, or a subtle difference in integer arithmetic. Unit tests that only assert substrings on generated text files catch almost none of those failures.</p>

<p>To test the exported packages the way an independent statistician actually runs them, our parity runner executes the real generated ZIP archives against real external runtimes. For every requested language (Python, R, SAS, and Stata), every supported mode (static and dynamic where available), and every reference profile, the runner generates a TypeScript artifact with a fixed clock, builds the downloadable archive, unpacks it into a fresh temporary directory, invokes the target runtime on the companion verification script, checks both the exit code and explicit log markers, and deletes the temporary directory in cleanup.</p>

<p>Two design decisions in that parity runner turned out to matter more than I expected.</p>

<p>First, locale normalization. Python and R scripts run under the portable C locale so regional collation rules never alter string sorting, and Python runs in isolated mode so user site packages or local environment variables cannot alter imports. SAS runs in batch mode with explicit UTF-8 encoding and log inspection requiring a positive match note and zero error lines, while Stata runs in quiet batch mode checking for an explicit row-match marker and zero return-code error lines. Normalizing the locale eliminates a whole class of machine-dependent failures where a developer's macOS laptop sorts stratum keys differently from a Linux CI container.</p>

<p>Second, honest three-state reporting. Licensed statistical runtimes like SAS and Stata are rarely installed on every developer laptop or free-tier CI runner. A surprisingly common shortcut in multi-language test runners is to skip missing interpreters and report the suite as green. That hides the gap between "verified" and "never ran." Instead, every parity check records exactly one of three outcomes: match, mismatch, or unexecuted.</p>

<p>When a runtime executable is not configured in the environment or fails its version probe, the runner records an unexecuted status alongside the exact reason in the detail field. The runner exits with a failure status on any mismatch, and when CI requires Python and R, it also fails if either required language went unexecuted. The resulting machine-readable report captures contract and generator versions, detected runtime executables and versions, per-profile outcomes, and summary counts in one file. Nobody can mistake an unexecuted SAS check for a verified match.</p>

<h2>Engineering trade-offs and honest limits</h2>

<p>Putting these four layers together paid off quickly whenever coding agents or I touched serialization or block-generation logic, because drift shows up as a concrete digest mismatch or parity failure within seconds, much like the invariant checks behind <a href="/proof">Proof Studio</a> and <a href="/blog/pipelines-that-survive-an-audit">auditable data pipelines</a>. Still, every layer carries real trade-offs and boundaries that are worth stating plainly.</p>

<p>First, canonical JSON key sorting in JavaScript operates on UTF-16 code units. That matches RFC 8785 Section 3.2.3 for Basic Multilingual Plane keys and all ASCII schema keys we use, while reminding us to keep audit payload keys strictly ASCII rather than relying on locale-sensitive collation. Similarly, rejecting non-plain objects and NaN throws early, which is good for integrity and means every caller has to sanitize draft UI inputs before handing them to the digest layer.</p>

<p>Second, local browser execution imposes an honest privacy and blinding boundary. Display personas and blinding toggles in a local browser tool are UI preferences only. Because the full seed, plan, and exported verification scripts live right there in the visitor's browser, anyone inspecting the export can reconstruct every treatment assignment. This architecture verifies deterministic math and cross-language reproducibility over synthetic studies, whereas a production trial still requires a server-side interactive web response system (IWRS) for treatment blinding and access control.</p>

<p>Third, cross-language parity carries a real maintenance tax. Every time we add a new allocation option or adjust a dynamic generator version, the TypeScript core and the generated Python, R, SAS, and Stata templates have to stay in lockstep, and SAS and Stata parity still requires a licensed environment to move from unexecuted to match. Even with that cost, I would keep all four layers in any future numerical engine. Bounding inputs in BigInt before allocation, isolating PRNG streams by domain, separating content digests from timestamps on deeply frozen artifacts, and refusing to fake passes for missing runtimes turn "works on my machine" into a set of concrete, checkable invariants.</p>
`.trim(),
};
