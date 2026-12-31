import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-53",
  slug: "compiling-plain-language-terms-and-css-anchor-tooltips",
  title:
    "Compiling Plain-Language Glossaries and CSS Anchor Tooltips Without Hydration Flash",
  dek: "How a curated 59-term glossary compiler, synchronous prehydration text swapping, idle-chunked hydration, and progressive CSS Anchor Positioning with native hint popovers deliver WCAG 1.4.13 tooltips without layout shift or Escape key conflicts.",
  pillar: "accessibility-engineering",
  tags: "accessibility, cognitive-accessibility, wcag, popover-api, css-anchor-positioning, react, hydration, compilers, tooltips",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-20T03:00:00.000Z"),
  updated_at: new Date("2026-12-30T23:10:00.000Z"),
  body: `
<p>Technical prose packed with domain acronyms locks readers out long before they reach a genuinely hard concept. On a cross-disciplinary site like this one, a single paragraph can mention clinical data standards, regulatory identifiers, and compiler internals in one breath. Readers visiting from another field deserve inline definitions and an optional plain-language reading mode without opening a second tab or guessing what an abbreviation means.</p>

<p>The reliable way to ship inline definitions and plain-language switching across dozens of articles is a four-stage browser pipeline: curate a canonical glossary that separates safe auto-linked jargon from ambiguous English words, compile term metadata through an HTML-aware tokenizer instead of raw string replacement, swap plain-language labels synchronously before hydration finishes while rehydrating interactive tooltips in idle chunks, and render tooltips progressively with CSS Anchor Positioning and native hint popovers paired with two-step Escape-key layering.</p>

<p>The W3C accessibility guidelines treat jargon handling as a core cognitive reading requirement. <a href="https://www.w3.org/WAI/WCAG22/Understanding/unusual-words.html">WCAG 2.2 Understanding SC 3.1.3 (Unusual Words)</a> calls for a mechanism to identify definitions of specialized vocabulary, and <a href="https://www.w3.org/WAI/WCAG22/Understanding/abbreviations.html">WCAG 2.2 Understanding SC 3.1.4 (Abbreviations)</a> calls for a mechanism to expand abbreviations. The <a href="https://www.w3.org/TR/coga-usable/#x4-4-1-use-clear-words-pattern">W3C COGA Making Content Usable Pattern 4.4.1 (Use Clear Words)</a> goes further by recommending common words alongside accessible explanations whenever specialized terms are unavoidable.</p>

<p>Most teams reach for one of two shortcuts, and both break in production. The first shortcut is a global regex replace across HTML strings, which corrupts attributes, injects spans into links, and nests duplicate tags whenever one glossary phrase is a substring of another. The second shortcut is a JavaScript-measured tooltip library mounted during render, which triggers hydration mismatches when feature detection or user preferences differ between server and client, clips inside overflow containers, and violates <a href="https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html">WCAG 2.2 Understanding SC 1.4.13 (Content on Hover or Focus)</a> by vanishing as the pointer moves toward the tooltip or letting a single Escape press close both the tooltip and an underlying menu. This pairs closely with the overlay discipline in <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">WCAG 2.2 overlay stacking</a> and the font infrastructure in <a href="/blog/typography-as-accessibility-infrastructure">Typography Is Infrastructure</a>.</p>

<h2>Canonical glossary curation and longest-first phrase ordering</h2>

<p>Before writing a single line of compilation logic, you need one canonical source of truth defining what counts as a glossary term and how aggressively it should be linked. On this site, the canonical glossary holds 59 structured entries. Each entry pairs a stable key, a canonical technical phrase, a concise plain-language substitute, a plain-English definition, optional aliases, an optional auto-link toggle, and an optional primary source reference.</p>

<p>The hardest part of maintaining a technical glossary is deciding what to leave unlinked. Thirty-nine entries stay enabled for automatic linking because their canonical forms and aliases are unambiguously specialized, such as eCRF, Source Document Verification (SDV), or FreeSurfer. The remaining 20 entries are clinical operations and business terms that double as everyday English or software words, including Screening, Enrollment, and Query. Marking those 20 entries manual-only keeps prose about a database query or a screening check free of misleading dashed underlines. Those terms still appear on dedicated glossary surfaces and remain valid when authored explicitly, while automatic compilation leaves ordinary prose untouched.</p>

<p>Match ordering matters just as much as filtering. Consider a glossary that defines both CDISC Operational Data Model (ODM) and CDISC, or Source Document Verification (SDV) and SDV. If the compiler tests shorter acronyms first, it wraps the inner substring and shatters the longer phrase. Flattening every auto-linked canonical phrase and alias into one list and sorting strictly longest-first guarantees that multi-word technical phrases always claim their tokens before shorter abbreviations ever run.</p>

<h2>HTML-aware compilation and continuous definition validation</h2>

<p>Running raw find-and-replace on HTML invites broken markup. One glossary term appearing inside a link target, an HTML comment, or an existing tag attribute turns valid HTML into corrupted DOM nodes. A proper compiler tokenizes the input first, splitting the document into alternating protected non-text segments and plain text segments before testing a single glossary phrase.</p>

<p>That single tokenization pass shields HTML comments, preformatted blocks, inline technical spans, already-compiled glossary elements, and every opening or closing HTML tag along with its attributes. Only plain prose segments remain eligible for glossary matching.</p>

<p>With the token stream split, the compiler walks the longest-first phrase list in three fast steps:</p>

<ul>
  <li>Before touching the token array, it runs a cheap case-insensitive substring check against the full document so absent glossary terms allocate zero intermediate arrays.</li>
  <li>For phrases that do appear, it retrieves a cached word-boundary regular expression (using word-character boundaries for normal words, or whitespace and punctuation boundaries for phrases containing symbols) so a short acronym never matches inside the middle of an unrelated word.</li>
  <li>Every matched phrase is emitted as a semantic span carrying escaped key, plain-language label, and definition attributes, and is immediately marked as a protected non-text token. Marking the emitted span protected makes nested replacements impossible: once CDISC Operational Data Model (ODM) is wrapped, later passes for CDISC or ODM skip right over it.</li>
</ul>

<p>Compiling markup is only half the contract. Hand-authored glossary tags in case studies, dictionaries, or seed content still drift whenever a team updates a definition. A paired validation pass scans every element carrying glossary data attributes across the entire content corpus in CI. It rejects unexpected tag types, flags missing or empty attributes, confirms that every key exists in the canonical glossary, and decodes HTML entities before checking exact equality against the canonical plain-language label and definition. A separate performance test benchmarks compilation across the full corpus against a strict 500 ms budget so a catastrophic regex regression never slips into production.</p>

<h2>Prehydration plain-language swapping and idle-chunked rehydration</h2>

<p>Readers toggle plain-language mode from a persistent switch control exposing standard switch semantics and checked state, backed by safe local storage so the preference survives reloads and degrades cleanly in isolated rendering environments.</p>

<p>Consider what happens when a returning reader with plain-language mode enabled opens a long article. If the page renders server HTML containing dense canonical acronyms and waits for a client effect to swap them into interactive tooltip components, the reader watches every technical term flash into plain language a beat later as paragraph lines jump and reflow. Worse, if the initial HTML lacks underline styling, dashed borders pop in across the whole viewport once client scripts finish booting.</p>

<p>The rendering pipeline eliminates both flashes in two stages. First, it sanitizes incoming article HTML through a strict allowlist that preserves glossary key, label, and definition attributes while stripping anything untrusted. Next, before interactive rehydration finishes, it runs a synchronous plain-language swap over the sanitized HTML whenever simplified mode is active, replacing each tagged term's visible text with its plain-language substitute.</p>

<p>Two security invariants keep that prehydration swap safe:</p>

<ul>
  <li>Attribute extraction parses attribute boundaries properly so a plain-language marker tucked inside a definition attribute is never mistaken for the real label attribute.</li>
  <li>The extracted plain-language text is decoded once and immediately HTML-escaped before being written back between tags. If a glossary attribute ever contained entity-encoded markup, decoding without re-escaping would turn inert attribute text into live HTML. Re-escaping preserves quotes and ampersands while keeping markup injection impossible.</li>
</ul>

<p>To prevent visual pop-in during that prehydration window, global stylesheet rules apply the exact same muted dashed bottom border and help cursor to raw glossary data attributes that the hydrated tooltip trigger uses. The reader sees stable, styled plain-language text from the very first paint.</p>

<p>Once mounted on the client, hydrating a 2,000-word article synchronously would block the main thread. Instead, the client parses the sanitized HTML safely and converts top-level child nodes into interactive React elements (upgrading glossary spans into accessible tooltips and wrapping wide tables in keyboard-focusable scroll regions) in small time-sliced batches of five blocks at a time. Each batch runs inside browser idle callbacks with a one-second deadline (falling back to macrotask timers where idle callbacks are unavailable) and yields whenever remaining frame time drops to a millisecond. When the final chunk completes, the assembled element tree commits inside a non-urgent React transition so scrolling, typing, and toggling preferences stay responsive throughout rehydration.</p>

<h2>Progressive CSS Anchor Positioning and native hint popovers</h2>

<p>Tooltips are deceptively difficult to build well under WCAG 2.2. <a href="https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html">WCAG 2.2 Understanding SC 1.4.13 (Content on Hover or Focus)</a> requires three behaviors for any hover or focus overlay: dismissible via Escape without moving pointer or keyboard focus, hoverable so the tooltip stays open while the pointer crosses onto it, and persistent until hover or focus leaves or the reader dismisses it. Classic CSS tooltips clip inside containers with hidden overflow, while JavaScript positioning libraries add scroll listeners, portal bookkeeping, and stacking-context battles.</p>

<p>Modern browsers provide two native primitives that solve top-layer rendering and viewport flipping cleanly: the <a href="https://www.w3.org/TR/css-anchor-position-1/">W3C CSS Anchor Positioning Module Level 1</a> specification and the <a href="https://html.spec.whatwg.org/multipage/popover.html#attr-popover-hint">WHATWG HTML Living Standard Popover API (hint popovers)</a>. Unlike auto popovers, a hint popover closes other open hint popovers without force-closing unrelated menus or dialogs, while still rendering in the browser top layer and participating in native light dismiss.</p>

<p>Adopting those primitives progressively without hydration mismatches follows the same external-store snapshot pattern I covered in <a href="/blog/reduced-motion-hydration-parity-and-css-contracts-in-react">hydration parity in React</a>. Feature detection checks for CSS anchor-name support and native popover display methods on the client while returning false during server rendering. That guarantees identical server and initial-hydration markup, followed by an immediate upgrade to native anchored popovers on capable browsers.</p>

<p>When native mode is active, each trigger receives a unique CSS anchor name and its tooltip renders as a native hint popover tethered purely in CSS: positioned centered above the anchor by default, configured with block and inline flip fallbacks near viewport edges, constrained to viewport width, and elevated into the top layer where no ancestor overflow or z-index rule can clip it. Because the popover node remains mounted in native mode, its description association stays connected unconditionally for assistive technology.</p>

<p>To satisfy the hoverable requirement in WCAG 1.4.13, leaving the trigger does not hide the tooltip instantaneously. Instead, a 120 ms close timer gives pointer users time to cross the small gap between the underlined term and the tooltip card, and entering the tooltip cancels that timer. On browsers without CSS Anchor Positioning or hint popovers, explicit fallback paths take over cleanly: inline prose tooltips render an absolutely positioned box above the wrapper span while open, and action buttons compute a viewport-clamped fixed position with an 8-pixel edge margin, flipping below the button whenever top clearance drops below 48 pixels. Those buttons also replace native browser title attributes (which keyboard and touch users cannot reach) and omit redundant description wiring whenever the tooltip text duplicates the button's accessible label.</p>

<p>One subtle interaction bug appears as soon as a native hint popover lives inside a dropdown menu or modal dialog that also listens for Escape. When a user presses Escape while a tooltip is open inside a menu, the browser light-dismisses the hint popover and fires its toggle event, and then the same Escape keydown event reaches the document listener and closes the menu underneath. One keypress collapses two UI layers.</p>

<p>The fix coordinates the native toggle event with the application's shared dismissal stack. The tooltip tracks whether a hide originated from its own programmatic close call. When a native popover closes on its own (via Escape light dismiss), the toggle handler sets a short-lived turn flag that resets on the next microtask. When the document-level Escape listener runs in the same event turn, it sees that a native popover already consumed that keypress, stops propagation, and leaves the underlying menu open. On the next microtask the flag clears, so a second Escape press closes the menu cleanly.</p>

<h2>Maintenance trade-offs and when a compiler is worth building</h2>

<p>Running this pipeline across every blog post, case study, and timeline entry makes the true maintenance cost clear. Once the HTML-aware compiler is written and tested, it stays fast and quiet. Glossary curation remains an ongoing editorial responsibility. Every time a new domain term enters the canonical glossary, someone has to decide whether it belongs in the auto-linked set or needs manual-only linking. Auto-linking a word that appears in ordinary UI copy fills unrelated pages with distracting underlines, whereas marking a term manual-only requires authors to tag important occurrences deliberately. No regex replaces editorial judgment on that boundary.</p>

<p>Progressive enhancement also doubles the test matrix. Because headless DOM environments do not implement CSS Anchor Positioning or native hint popovers by default, fallback positioning runs automatically while native popover paths can silently rot unless tests stub browser capabilities explicitly. Keeping two parallel test blocks, one exercising fallback geometry (hover, focus, blur, Escape dismissal without moving focus, the 120 ms hover bridge under fake timers, right-edge clamping on a 320px viewport, and two-step Escape layering) and a second stubbing anchor and popover APIs to verify native top-layer lifecycles, keeps both code paths honest alongside dedicated security tests for prehydration attribute isolation and entity escaping.</p>

<p>Finally, not every site needs a build-time glossary compiler and idle-chunked rehydrator. If a publication ships mostly narrative essays with only a handful of specialized terms per year, or if every reader shares the exact same domain background, a static glossary page linked from first mention is simpler, requires zero client JavaScript, and costs less to maintain. A compiled glossary paired with synchronous prehydration swapping and progressive CSS Anchor tooltips earns its keep when dense, multi-disciplinary terminology recurs across dozens of articles and interactive tools, and when letting readers switch the entire page into plain language without layout shift makes the work genuinely readable to a wider audience.</p>
`.trim(),
};
