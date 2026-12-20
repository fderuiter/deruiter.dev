import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-53",
  slug: "compiling-plain-language-terms-and-css-anchor-tooltips",
  title:
    "Compiling plain language terms and CSS anchor tooltips without hydration flash",
  dek: 'How a 59-term glossary compiler, prehydration text swapping, and progressive CSS Anchor Positioning with popover="hint" deliver WCAG 1.4.13 tooltips without layout shift or Escape key conflicts.',
  pillar: "accessibility-engineering",
  tags: "accessibility, cognitive-accessibility, wcag, popover-api, css-anchor-positioning, react, hydration, compilers, tooltips",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-20T03:00:00.000Z"),
  updated_at: new Date("2026-12-20T03:00:00.000Z"),
  body: `
<p>Technical prose full of domain acronyms shuts readers out long before they hit a difficult engineering concept. On this site, a single paragraph might reference clinical data formats, regulatory identifiers, and compiler internals in the same breath. Readers coming from another discipline deserve inline definitions and an optional plain-language reading mode without having to open a separate tab or guess what an abbreviation stands for.</p>
<p>The W3C accessibility guidelines treat this as a core cognitive reading problem. <a href="https://www.w3.org/WAI/WCAG22/Understanding/unusual-words.html">WCAG 2.2 Understanding SC 3.1.3 (Unusual Words)</a> calls for a mechanism to identify specific definitions of specialized jargon, and <a href="https://www.w3.org/WAI/WCAG22/Understanding/abbreviations.html">WCAG 2.2 Understanding SC 3.1.4 (Abbreviations)</a> calls for a mechanism to expand abbreviations. The <a href="https://www.w3.org/TR/coga-usable/#x4-4-1-use-clear-words-pattern">W3C COGA Making Content Usable Pattern 4.4.1 (Use Clear Words)</a> goes further by recommending common words alongside accessible explanations whenever specialized terminology is unavoidable.</p>
<p>Most teams try to solve this with one of two shortcuts, and both break in production. The first shortcut is a global regex replace over HTML strings, which happily mangles code blocks, injects spans inside attribute values, and nests duplicate tags whenever one glossary phrase is a substring of another. The second shortcut is a JavaScript-measured tooltip library mounted during render, which triggers hydration mismatches when feature detection or user preferences differ between server and client, clips inside overflow containers, and breaks <a href="https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html">WCAG 2.2 Understanding SC 1.4.13 (Content on Hover or Focus)</a> by disappearing as soon as the pointer moves toward the tooltip or by letting one Escape press close both the tooltip and an underlying menu.</p>
<p>On <code>deruiter.dev</code>, I built a four-stage browser pipeline to avoid those traps: a curated 59-term canonical glossary, an HTML-aware build-time compiler with a CI validator, a synchronous prehydration text swapper paired with idle-chunked React rehydration, and progressive CSS Anchor Positioning tooltips built on native <code>popover="hint"</code> with Escape-key layering. Every piece of this pipeline is plain TypeScript, CSS, and standard browser APIs that you can adapt to any documentation site.</p>

<h2>Canonical glossary curation in <code>lib/term-glossary.ts</code></h2>
<p>Before writing a compiler pass, you need a single source of truth for what counts as a glossary term and how aggressively it should be wrapped. In <code>lib/term-glossary.ts</code>, <code>CANONICAL_GLOSSARY</code> holds 59 <code>TermDefinition</code> entries. Each entry pairs a stable <code>key</code>, a <code>canonical</code> phrase, a <code>simplified</code> plain-language substitute, a concise <code>definition</code>, optional <code>aliases</code>, an optional <code>autoLink</code> flag, and an optional <code>source</code> reference.</p>
<p>The hardest part of maintaining a technical glossary is knowing what not to auto-link. Thirty-nine entries in <code>CANONICAL_GLOSSARY</code> leave <code>autoLink</code> at its default of <code>true</code> because their canonical forms and aliases are unambiguously specialized, such as <code>eCRF</code>, <code>Source Document Verification (SDV)</code>, or <code>FreeSurfer</code>. The remaining 20 entries are clinical operations and business glossary terms that double as ordinary English or software words, including <code>Screening</code>, <code>Enrollment</code>, and <code>Query</code>. Those 20 entries explicitly set <code>autoLink: false</code> so prose about a SQL query or a screening step does not fill the page with misleading dashed underlines. Those terms still appear on dedicated glossary surfaces and remain valid if authored explicitly, while automatic compilation skips them.</p>
<p>Ordering matters just as much as filtering. Consider a glossary that contains both <code>CDISC Operational Data Model (ODM)</code> and <code>CDISC</code>, or <code>Source Document Verification (SDV)</code> and <code>SDV</code>. If the compiler scans shorter phrases first, it wraps the inner substring and leaves the outer phrase broken. To prevent partial matches, <code>getSortedTermEntries</code> flattens every auto-linked canonical name and alias into a single list and sorts the phrases longest first:</p>

<pre><code class="language-ts">export function getSortedTermEntries(
  glossary: TermDefinition[] = CANONICAL_GLOSSARY
): Array&lt;{ phrase: string; entry: TermDefinition }&gt; {
  const list: Array&lt;{ phrase: string; entry: TermDefinition }&gt; = [];

  for (const entry of glossary) {
    if (entry.autoLink === false) continue;
    list.push({ phrase: entry.canonical, entry });
    if (entry.aliases) {
      for (const alias of entry.aliases) {
        list.push({ phrase: alias, entry });
      }
    }
  }

  list.sort((a, b) =&gt; b.phrase.length - a.phrase.length);
  return list;
}</code></pre>

<p>Because the list is sorted once by descending phrase length, multi-word technical phrases always claim their tokens before shorter acronyms ever see them.</p>

<h2>HTML-aware compilation and CI validation in <code>lib/term-compiler.ts</code></h2>
<p>Running raw string replacement on HTML is asking for corrupted markup. A single glossary term sitting inside an <code>href</code> attribute, an HTML comment, or a <code>&lt;pre&gt;&lt;code&gt;</code> sample turns valid HTML into broken tags. In <code>lib/term-compiler.ts</code>, <code>tokenizeHtml</code> prevents that by splitting the input string into alternating protected tokens (<code>isText: false</code>) and plain text tokens (<code>isText: true</code>) before any glossary phrase is tested:</p>

<pre><code class="language-ts">function tokenizeHtml(
  input: string
): Array&lt;{ isText: boolean; content: string }&gt; {
  const tagRegex =
    /(&lt;!--[\\s\\S]*?--&gt;|\`\`\`[\\s\\S]*?\`\`\`|\`[^\`\\n]+\`|&lt;code\\b[\\s\\S]*?&lt;\\/code&gt;|&lt;pre\\b[\\s\\S]*?&lt;\\/pre&gt;|&lt;span\\b[^&gt;]*data-key=[\\s\\S]*?&lt;\\/span&gt;|&lt;abbr\\b[^&gt;]*data-key=[\\s\\S]*?&lt;\\/abbr&gt;|&lt;[^&gt;]+&gt;)/gi;

  const tokens: Array&lt;{ isText: boolean; content: string }&gt; = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(input)) !== null) {
    if (match.index &gt; lastIndex) {
      tokens.push({ isText: true, content: input.slice(lastIndex, match.index) });
    }
    tokens.push({ isText: false, content: match[0] });
    lastIndex = tagRegex.lastIndex;
  }

  if (lastIndex &lt; input.length) {
    tokens.push({ isText: true, content: input.slice(lastIndex) });
  }
  return tokens;
}</code></pre>

<p>That single tokenization pass shields HTML comments, fenced Markdown code blocks, inline backtick spans, <code>&lt;code&gt;</code> and <code>&lt;pre&gt;</code> elements, existing <code>&lt;span data-key&gt;</code> and <code>&lt;abbr data-key&gt;</code> tags, and every opening or closing HTML tag along with its attributes. Because <code>FALLBACK_BLOG_POSTS</code> runs <code>compileTerms(post.body)</code> at module export time, keeping code examples inside <code>&lt;code&gt;</code> or <code>&lt;pre&gt;&lt;code&gt;</code> guarantees that sample markup is never re-compiled.</p>
<p>With the token stream split, <code>compileTerms</code> iterates through the longest-first phrase list. Before touching the token array, it runs a cheap lowercase substring check (<code>inputLower.includes(phrase.toLowerCase())</code>) so absent terms skip allocation completely. For matching phrases, <code>getBoundaryRegex</code> retrieves a cached regular expression from <code>boundaryPatternCache</code>, resets <code>lastIndex = 0</code>, and applies word-boundary lookarounds: <code>(?&lt;=^|\\W)</code> and <code>(?=$|\\W)</code> when the phrase starts or ends with a word character, or whitespace and punctuation lookarounds for phrases containing symbols. Every matched span is emitted with escaped attributes and immediately marked <code>isText: false</code>:</p>

<pre><code class="language-ts">const compiledSpan = \`&lt;span data-key="\${entry.key}" data-term="\${escapeAttr(
  entry.simplified
)}" data-definition="\${escapeAttr(entry.definition)}"&gt;\${matchedText}&lt;/span&gt;\`;

nextTokens.push({
  isText: false,
  content: compiledSpan,
});</code></pre>

<p>Marking the newly emitted span non-text is what makes nested replacements impossible. Once <code>CDISC Operational Data Model (ODM)</code> becomes a protected token, the later pass for <code>CDISC</code> or <code>ODM</code> skips right past it.</p>
<p>Compiling markup is only half the contract. Hand-authored term tags in seed files, case studies, or dictionaries can still drift whenever a glossary definition is edited. That is why <code>lib/term-compiler.ts</code> also exports <code>validateTermTags</code>, which scans every tag carrying <code>data-key</code>, <code>data-term</code>, or <code>data-definition</code> in a single attribute pass. It rejects any tag other than <code>&lt;span&gt;</code> or <code>&lt;abbr&gt;</code>, flags missing or empty attributes, verifies that <code>data-key</code> exists in <code>CANONICAL_GLOSSARY</code>, and decodes HTML entities with <code>decodeHtmlEntities</code> before checking exact equality against the canonical <code>simplified</code> and <code>definition</code> strings.</p>
<p>Three automated checks keep that contract honest in CI. The standalone CLI script <code>scripts/verify-terms.ts</code> validates <code>lib/i18n-dictionary.ts</code>, <code>FALLBACK_CASE_STUDIES</code>, and <code>prisma/seed.ts</code> while checking for duplicated detailed and simplified dictionary copy. The Vitest suite <code>__tests__/terminology-validation.test.tsx</code> runs the same tag and cross-surface key consistency checks across every entry in <code>FALLBACK_BLOG_POSTS</code>, case studies, and seed payloads. Finally, <code>__tests__/term-compiler.test.tsx</code> benchmarks <code>compileTerms</code> across the full case-study and timeline corpus against a strict 500 ms compilation budget so an accidental catastrophic regex never sneaks into the build.</p>

<h2>Prehydration plain-language swap and idle rehydration</h2>
<p>Readers toggle plain-language mode through <code>TerminologyToggle</code> in <code>components/TerminologyToggle.tsx</code>, a compact control exposing <code>role="switch"</code> and <code>aria-checked={simplified}</code>. Its state lives in <code>TerminologyProvider</code> (<code>components/providers/TerminologyProvider.tsx</code>), which persists the boolean via <code>usePersistentState("simplified-terminology", false)</code> and falls back cleanly to <code>safeGetItem</code> when a component renders outside the provider in isolated tests.</p>
<p>Now consider what happens when a returning reader with simplified mode enabled loads a long article. If the page renders raw server HTML with canonical acronyms and waits for a client effect to convert the article into React <code>Tooltip</code> components, the reader sees every technical term flash into plain language a split second later and watches the paragraph lines reflow. Even worse, if the prehydration HTML lacks underline styling, dashed borders pop in across the whole viewport once JavaScript finishes parsing.</p>
<p><code>RichNarrative</code> in <code>components/RichNarrative.tsx</code> eliminates both flashes in two phases. First, it sanitizes incoming HTML through <code>isomorphic-dompurify</code> using an explicit allowlist of tags and attributes that keeps <code>data-term</code>, <code>data-definition</code>, and <code>data-key</code> while stripping anything untrusted. Next, before interactive rehydration finishes, it runs <code>resolveTermSwap(cleanHtml, simplified)</code> synchronously to produce the initial fallback HTML:</p>

<pre><code class="language-ts">export function resolveTermSwap(html: string, simplified: boolean): string {
  if (!html || !simplified) {
    return html || "";
  }

  const termTagRegex =
    /&lt;(span|abbr)\\b((?:[^&gt;"']|"[^"]*"|'[^']*')*)&gt;([\\s\\S]*?)&lt;\\/\\1&gt;/gi;

  return html.replace(termTagRegex, (fullTag, tagName, attrs: string) =&gt; {
    const rawTerm = extractDataTerm(attrs);
    if (!rawTerm) {
      return fullTag;
    }

    const visibleText = escapeHtmlText(decodeCodeEntities(rawTerm));
    return \`&lt;\${tagName}\${attrs}&gt;\${visibleText}&lt;/\${tagName}&gt;\`;
  });
}</code></pre>

<p>Two security details inside <code>resolveTermSwap</code> are worth calling out. First, <code>extractDataTerm</code> parses attributes properly so a <code>data-term</code> substring tucked inside another attribute value like <code>data-definition</code> is never mistaken for the real attribute. Second, <code>rawTerm</code> is decoded once with <code>decodeCodeEntities</code> and immediately re-escaped with <code>escapeHtmlText</code> before being written back between tags. If a <code>data-term</code> attribute ever contained entity-encoded markup such as <code>&amp;lt;b&amp;gt;</code>, decoding without re-escaping would turn inert attribute text into live HTML inside <code>dangerouslySetInnerHTML</code>. Escaping after decoding preserves quotes and ampersands while keeping injected markup impossible.</p>
<p>To prevent visual pop-in during that prehydration window, <code>app/globals.css</code> styles the raw data attributes with the exact same dashed bottom border and help cursor that the hydrated <code>Tooltip</code> trigger uses:</p>

<pre><code class="language-css">[data-term],
[data-definition],
[data-key] {
  cursor: help;
  border-bottom: 1px dashed var(--muted, #71717a);
  text-decoration: none;
}</code></pre>

<p>Once the component mounts on the client, <code>RichNarrative</code> avoids blocking the main thread with a synchronous walk over a 2,000-word article. Instead, it parses <code>cleanHtml</code> inside a wrapper div using <code>DOMParser</code> and <code>createTrustedHTML</code>, then converts top-level child nodes into React elements (turning <code>data-key</code> spans into <code>&lt;Tooltip&gt;</code> components, <code>&lt;pre&gt;</code> blocks into <code>&lt;CodeBlock&gt;</code>, and tables into keyboard-focusable scroll regions) in time-sliced batches of <code>CHUNK_SIZE = 5</code>. Each batch runs inside <code>window.requestIdleCallback</code> with a <code>1000</code> ms timeout (falling back to <code>setTimeout(..., 0)</code> where idle callbacks are unavailable) and yields whenever <code>deadline.timeRemaining() &lt;= 1</code>. When the final chunk completes, the accumulated React node array commits inside <code>startTransition</code> so typing, scrolling, or toggling controls stays responsive throughout rehydration.</p>

<h2>Progressive CSS Anchor Positioning and <code>popover="hint"</code> tooltips</h2>
<p>Tooltips are deceptively hard to get right under WCAG 2.2. <a href="https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html">WCAG 2.2 Understanding SC 1.4.13 (Content on Hover or Focus)</a> requires three behaviors for any hover or focus overlay: it must be dismissible via Escape without moving pointer or focus, it must stay open when the pointer moves onto the tooltip itself (hoverable), and it must remain visible until hover or focus leaves or the user dismisses it (persistent). Classic CSS tooltips break when an ancestor sets <code>overflow: hidden</code>, and JavaScript positioning libraries add resize listeners, portal bookkeeping, and z-index wars.</p>
<p>Modern browsers now give us two primitives that solve top-layer rendering and viewport flipping natively: the <a href="https://www.w3.org/TR/css-anchor-position-1/">W3C CSS Anchor Positioning Module Level 1</a> specification and the <a href="https://html.spec.whatwg.org/multipage/popover.html#attr-popover-hint">WHATWG HTML Living Standard Popover API (<code>popover="hint"</code>)</a>. Unlike <code>popover="auto"</code>, a <code>hint</code> popover closes other open hint popovers without force-closing unrelated auto popovers like dropdown menus, while still rendering in the browser top layer and participating in light dismiss.</p>
<p>In <code>components/ui/Tooltip.tsx</code>, I opt into this native path progressively without risking a React hydration mismatch. Feature detection runs through <code>useSyncExternalStore</code> with a server snapshot that always returns <code>false</code>:</p>

<pre><code class="language-ts">const supportsAnchoredPopover = () =&gt;
  typeof CSS !== "undefined" &amp;&amp;
  typeof CSS.supports === "function" &amp;&amp;
  CSS.supports("anchor-name: --a") &amp;&amp;
  typeof HTMLElement !== "undefined" &amp;&amp;
  typeof HTMLElement.prototype.showPopover === "function";

const useAnchoredPopover = () =&gt;
  useSyncExternalStore(noopSubscribe, supportsAnchoredPopover, () =&gt; false);</code></pre>

<p>Returning <code>false</code> from the server snapshot guarantees that SSR and the first client hydration pass render identical fallback markup, then immediately upgrade to the native anchored popover on browsers that support both <code>anchor-name</code> and <code>showPopover()</code>.</p>
<p>When <code>native</code> is <code>true</code>, the trigger button receives a unique dashed ident via <code>anchorName</code> derived from React's <code>useId()</code>, and the tooltip renders as <code>&lt;div role="tooltip" popover="hint"&gt;</code> tethered purely in CSS:</p>

<pre><code class="language-ts">const anchoredTipStyle = (anchorName: string): React.CSSProperties =&gt; ({
  positionAnchor: anchorName,
  positionArea: "top",
  positionTryFallbacks: "flip-block, flip-inline",
  inset: "auto",
  margin: "0 0.5rem 0.5rem",
  maxWidth: "min(20rem, calc(100vw - 1rem))",
});</code></pre>

<p>The browser places the tooltip centered above its trigger, flips it below the trigger if it runs out of space at the top of the viewport, flips inline near horizontal edges, and renders it in the top layer so no ancestor overflow or stacking context can clip it. Because the popover node stays in the DOM in native mode, <code>aria-describedby</code> can reference its ID unconditionally.</p>
<p>Shared open and close behavior for both inline prose <code>Tooltip</code> and action-button <code>TooltipButton</code> lives in <code>useHint</code>. To satisfy the hoverable requirement in WCAG 1.4.13, leaving the trigger does not close the tooltip immediately. Instead, <code>closeSoon</code> schedules a <code>HIDE_DELAY_MS = 120</code> timer, and entering the tooltip element calls <code>cancelHide</code>. That 120 ms bridge gives pointer users time to cross the small margin between the underlined term and the tooltip box without the tip vanishing mid-move.</p>
<p>Browsers that do not yet ship CSS Anchor Positioning or <code>popover="hint"</code> take explicit fallback paths instead of silently breaking. Inline prose <code>Tooltip</code> renders an absolutely positioned box anchored to its wrapper span (<code>absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50</code>) only while shown. Action buttons use <code>TooltipButton</code>, which computes a viewport-clamped <code>position: "fixed"</code> style on reveal using <code>FALLBACK_GAP_PX = 8</code>: it clamps the horizontal center inside <code>[8, viewportWidth - 8]</code>, places the tip above the button when <code>rect.top &gt; 48</code>, and flips it below the button near the top of the screen. <code>TooltipButton</code> also replaces native <code>title</code> attributes (which keyboard and touch users cannot reach), omits redundant <code>aria-describedby</code> when the tooltip text duplicates <code>aria-label</code>, and exposes <code>data-tooltip</code> so automated tests can still query buttons by hint text.</p>
<p>One subtle bug appears as soon as you place a native <code>popover="hint"</code> tooltip inside a dropdown menu or modal that also listens for Escape. When a user presses Escape while a tooltip is open inside a menu, the browser light-dismisses the native popover and fires its <code>toggle</code> event, and then the same Escape <code>keydown</code> event reaches the document listener and closes the menu underneath. To stop one keypress from collapsing two layers, <code>useHint</code> tracks whether a close came from our own <code>hidePopover()</code> call via <code>programmaticHideRef</code>. When a native popover closes on its own, the <code>toggle</code> listener calls <code>notifyNativePopoverDismissed()</code> in <code>hooks/useDismissibleLayer.ts</code>:</p>

<pre><code class="language-ts">let nativePopoverDismissedInTurn = false;

export function notifyNativePopoverDismissed(): void {
  nativePopoverDismissedInTurn = true;
  queueMicrotask(() =&gt; {
    nativePopoverDismissedInTurn = false;
  });
}</code></pre>

<p>Inside <code>handleDocumentKeyDown</code>, if <code>nativePopoverDismissedInTurn</code> is <code>true</code>, the shared LIFO dismissal stack stops propagation and returns immediately without dismissing the underlying layer. On the next microtask, the flag resets to <code>false</code>, so a second Escape press closes the menu cleanly.</p>

<h2>Trade-offs and engineering takeaways</h2>
<p>Running this pipeline across every blog post, case study, and timeline entry has taught me where the real maintenance cost sits. The compiler itself is fast and boring once written, while glossary curation stays an ongoing editorial job. Every time you add a new domain term to <code>CANONICAL_GLOSSARY</code>, you have to ask whether it belongs in the auto-linked set or needs <code>autoLink: false</code>. Setting <code>autoLink: true</code> on a word that also appears in ordinary UI copy creates visual noise across unrelated pages, while setting <code>autoLink: false</code> means authors have to mark up important occurrences manually. There is no algorithm that replaces human judgment on that boundary.</p>
<p>Progressive enhancement also doubles the surface area you have to test. Because jsdom does not implement CSS Anchor Positioning or the Popover API by default, fallback positioning gets exercised automatically while native popover behavior can easily go untested if you do not stub browser capabilities explicitly. In this repository, <code>__tests__/tooltip-button.test.tsx</code> splits its suite into two blocks: one block exercises the fallback path (hover, focus, blur, Escape dismissal without moving focus, the 120 ms hover bridge under fake timers, right-edge clamping at a 320 px viewport, and two-step Escape layering with a menu), and a second block stubs <code>CSS.supports</code> alongside <code>HTMLElement.prototype.showPopover</code> and <code>hidePopover</code> to verify that native <code>popover="hint"</code> nodes stay mounted and trigger <code>showPopover()</code> on hover. Alongside it, <code>__tests__/terminology-tooltips.test.tsx</code> locks down <code>resolveTermSwap</code> entity escaping, attribute isolation, and the <code>app/globals.css</code> prehydration underline rules.</p>
<p>Finally, you do not always need a build-time compiler and idle DOM rehydrator. If your site publishes mostly narrative essays with only a handful of specialized terms per year, or if every reader already shares the same technical background, a dedicated static glossary page linked from first mention is simpler, zero-JavaScript, and cheaper to maintain. The compiler plus prehydration swap pays off when the same dense domain vocabulary recurs across dozens of articles, interactive tools, and case studies, and when readers benefit from switching the entire reading surface into plain language without losing their place or enduring a layout shift.</p>
`.trim(),
};
