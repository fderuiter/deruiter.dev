import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-55",
  slug: "pretext-lcp-candidacy-and-dyslexia-reflow",
  title:
    "Keeping Pretext text visible to LCP while preventing dyslexia mode reflows",
  dek: "How transparent semantic overlays and opacity animations drop text out of W3C LCP candidacy, why transform-only hero words and forced-colors overrides fix both, and how width-only Pretext caching plus route CSS partitioning keep OpenDyslexic switches free of hydration thrash.",
  pillar: "accessibility-engineering",
  tags: "accessibility-engineering, pretext, lcp, core-web-vitals, opendyslexic, wcag, reflow, css-partitioning",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-20T05:00:00.000Z"),
  updated_at: new Date("2026-12-20T05:00:00.000Z"),
  body: `
<p>Moving text measurement into userland fixes one class of accessibility bugs and quietly introduces a second class of browser paint bugs. Earlier on this blog, <a href="/blog/typography-as-accessibility-infrastructure">Typography Is Infrastructure</a> covered the conceptual side of our font stack: why Atkinson Hyperlegible handles body prose, why Lexend anchors headings, and why OpenDyslexic stays a one-click opt-in rather than a forced default. That essay stopped at the typographic principles. What it did not cover is what happened once we wired <code>@chenglou/pretext</code> into live React components on <code>deruiter.dev</code> and ran real browser paint audits against the landing page.</p>
<p>When you measure text in JavaScript to reserve container heights ahead of font switches, two seemingly separate engineering concerns collide. On the accessibility side, switching into OpenDyslexic expands glyph widths, line height, letter spacing, and word spacing all at once. If container heights are guessed or recalculated through synchronous DOM reads, every paragraph jumps during hydration or mode switches, which forces a dyslexic reader to hunt for their place in the paragraph again. On the Core Web Vitals side, the common pattern for layering custom-measured visual text underneath a selectable semantic layer relies on transparent text fills or fade-in word animations. Both look normal to the human eye, and both can disqualify your main headline from Largest Contentful Paint attribution.</p>
<p>This post walks through the shipped production code on <code>main</code> that resolves those collisions across <code>components/Hero.tsx</code>, <code>components/PretextCard.tsx</code>, <code>hooks/usePretextLayout.tsx</code>, <code>lib/pretext-block-parser.ts</code>, <code>components/providers/A11yProvider.tsx</code>, <code>app/globals.css</code>, and <code>app/arcade/layout.tsx</code>. Unlike my earlier engineering notes on cache registries and summary projections in data services, the focus here stays strictly on browser paint candidacy, Windows High Contrast and forced-colors safety, hydration reflow avoidance, and render-blocking CSS partitioning. Every file size, line count, and code snippet below comes directly from current <code>main</code>, without invented Lighthouse scores or synthetic Core Web Vitals millisecond deltas.</p>

<h2>Why transparent overlays and opacity animations break LCP candidacy</h2>
<p>The bug surfaced during PageSpeed and Core Web Vitals audits on the landing page (<code>/</code>), later recorded in <code>adr/0052-critical-path-css-partitioning-and-visible-pretext-lcp-candidacy.md</code>. The homepage hero renders a large editorial <code>&lt;h1&gt;</code> right above the fold. Visually, it painted on the first frame. In the browser's LCP trace, however, the recorded LCP element was an arbitrary <code>&lt;p&gt;</code> tag further down the page rather than the hero headline.</p>
<p>The explanation sits directly in the W3C specification. In the <a href="https://www.w3.org/TR/largest-contentful-paint/#sec-report-largest-contentful-paint">W3C Largest Contentful Paint Working Draft (18 December 2026), Section 4.2 (Report Largest Contentful Paint)</a>, user agents are instructed to skip any painted text node whose alpha channel value is less than or equal to 0, or whose opacity value is less than or equal to 0, whenever <code>text-shadow</code> is <code>none</code>, <code>stroke-color</code> is transparent, and <code>stroke-image</code> is <code>none</code>. The <a href="https://web.dev/articles/lcp">web.dev Largest Contentful Paint guide</a> documents the matching Chromium heuristic: elements starting at <code>opacity: 0</code> are excluded as non-contentful until they become visible.</p>
<p>Our original Pretext hero components tripped that rule in two ways at once. First, they paired an opaque visual layout layer (<code>data-pretext-layer="visual"</code>) with a transparent semantic overlay (<code>data-pretext-layer="semantic"</code> styled with <code>color: transparent</code> and <code>-webkit-text-fill-color: transparent</code>). Because the semantic <code>&lt;h1&gt;</code> text itself carried zero alpha, Chromium and WebKit ignored it when scoring LCP candidates. Second, animating individual words from <code>opacity: 0</code> to <code>opacity: 1</code> swapped the already-painted server fallback for an invisible layer right after hydration. That pushed LCP attribution out until the stagger animation settled, or handed the LCP crown to a smaller paragraph that happened to stay opaque.</p>
<p>The fix in <code>components/Hero.tsx</code> eliminates the transparent twin overlay from both <code>HeroHeadline</code> (lines 23 to 110) and <code>HeroText</code> (lines 116 to 198). <code>HeroHeadline</code> calls <code>usePretextLayout</code> with responsive metrics tuned to viewport width (32px font and 36px line height below 450px, 40px and 46px below 768px, and 54px and 60px on desktop) and reserves vertical space on its outer wrapper via <code>minHeight</code>. On initial server render and on mobile viewports (<code>max-width: 767px</code>), <code>HeroHeadline</code> renders plain, fully opaque text inside a single semantic <code>&lt;h1&gt;</code>. Once Pretext resolves on desktop, Framer Motion animates the split word spans directly inside that same <code>&lt;h1&gt;</code> using transform-only variants (<code>y: 14, scale: 0.97</code> to <code>y: 0, scale: 1</code>), with zero opacity fade. Every frame stays opaque, runs on the compositor via <code>will-change-transform</code>, and remains a valid LCP text candidate.</p>

<pre><code class="language-tsx">// components/Hero.tsx (HeroHeadline, lines 59-107)
const wordVariants = {
  hidden: { y: 14, scale: 0.97 },
  visible: {
    y: 0,
    scale: 1,
    transition: { ...designManifest.motion.springs.hero, mass: 0.35 },
  },
};

return (
  &lt;div
    style={{ minHeight: isReady &amp;&amp; height ? \`\${height}px\` : undefined }}
    className="relative w-full max-w-4xl min-h-[72px] sm:min-h-[90px] lg:min-h-[110px] mb-4 sm:mb-6 transition-[min-height] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]"
  &gt;
    &lt;h1
      ref={ref}
      data-pretext-layer="heading"
      className="fluid-heading-hero font-extrabold tracking-tight text-left text-white leading-tight heading-editorial w-full select-text"
    &gt;
      {!isReady || isMobile ? (
        text
      ) : (
        &lt;&gt;
          &lt;span className="sr-only"&gt;{text}&lt;/span&gt;
          &lt;motion.span
            aria-hidden="true"
            variants={containerVariants}
            initial={shouldReduceMotion ? false : "hidden"}
            animate="visible"
            className="flex flex-wrap justify-start"
          &gt;
            {words.map((word, i) =&gt; (
              &lt;React.Fragment key={i}&gt;
                &lt;motion.span
                  aria-hidden="true"
                  variants={wordVariants}
                  className="inline-block mr-[0.22em] will-change-transform text-white font-extrabold"
                &gt;
                  {word}
                &lt;/motion.span&gt;
                {i &lt; words.length - 1 ? " " : null}
              &lt;/React.Fragment&gt;
            ))}
          &lt;/motion.span&gt;
        &lt;/&gt;
      )}
    &lt;/h1&gt;
  &lt;/div&gt;
);</code></pre>

<p><code>HeroText</code> applies the same rule directly beneath the headline with smaller transform offsets (<code>hidden: { y: 8, scale: 0.98 }</code> to <code>visible: { y: 0, scale: 1 }</code>) and responsive metrics (14px font and 22px line height below 640px, 16px and 26px above). The hero intro paragraph sits right below the <code>&lt;h1&gt;</code> and is a realistic LCP candidate on narrow screens, so starting it at <code>opacity: 0</code> would recreate the exact same paint delay. Both components also check <code>useReducedMotion()</code> and pass <code>initial={shouldReduceMotion ? false : "hidden"}</code> so readers who disable motion skip the spring entrance entirely.</p>
<p>There is also an important accessibility improvement in current <code>main</code> compared to what we first wrote in ADR 0052. ADR 0052 originally recommended placing <code>aria-label={text}</code> on the <code>&lt;h1&gt;</code> so screen readers would read the headline cleanly instead of stumbling over individual word spans. In ARIA and HTML practice, <code>aria-label</code> is prohibited on generic paragraph roles (<code>&lt;p&gt;</code>) and handled inconsistently on headings across screen-reader and browser combinations. Current <code>components/Hero.tsx</code> replaces <code>aria-label</code> on both <code>HeroHeadline</code> (line 84) and <code>HeroText</code> (line 172) with <code>&lt;span className="sr-only"&gt;{text}&lt;/span&gt;</code> paired with <code>aria-hidden="true"</code> on the animated word wrapper. Assistive technology reads one unbroken string from the DOM, text selection still works on the visible element, and the paint engine sees opaque glyphs from the first frame.</p>

<h2>Where dual layers still belong and how forced-colors stays readable</h2>
<p>Removing transparent overlays from the hero does not mean the dual-layer Pretext pattern should disappear everywhere. Below the fold, <code>components/PretextCard.tsx</code> (lines 59 to 80) renders bento-style summary cards whose outer <code>&lt;Card&gt;</code> height binds directly to Pretext measurements via the <code>--pretext-card-height</code> CSS custom property (<code>height + paddingHeight</code>, with a default <code>paddingHeight</code> of 120 pixels). Those cards do not compete for hero LCP, and keeping a visual presentation layer separate from a selectable semantic layer guarantees that copy-paste, text selection, and screen-reader traversal match the measured card bounds.</p>

<pre><code class="language-tsx">// components/PretextCard.tsx (lines 57-81)
&lt;div className="relative"&gt;
  &lt;div
    ref={ref}
    aria-hidden="true"
    role="presentation"
    data-pretext-layer="visual"
    className="select-none pointer-events-none"
  &gt;
    &lt;CardDescription
      className={
        !isReady ? "invisible" : "transition-opacity duration-300"
      }
    &gt;
      {description}
    &lt;/CardDescription&gt;
  &lt;/div&gt;
  &lt;p
    data-pretext-layer="semantic"
    className={\`font-sans text-xs font-normal leading-relaxed absolute inset-0 select-text bg-transparent \${!isReady ? "invisible" : "transition-opacity duration-300"}\`}
  &gt;
    {description}
  &lt;/p&gt;
&lt;/div&gt;</code></pre>

<p>Any dual-layer pattern that relies on <code>color: transparent</code> introduces a failure mode in Windows High Contrast Mode and other forced-colors environments. When the operating system overrides author colors, two things can go wrong: either both layers render in the system foreground color at slightly different subpixel positions (producing smeared double text), or the semantic layer stays invisible while the visual layer gets stripped. We handle this centrally in <code>app/globals.css</code> (lines 612 to 632). Under normal rendering, <code>[data-pretext-layer="semantic"]</code> stays transparent with <code>pointer-events: auto</code> so selection hits the real <code>&lt;p&gt;</code>. Under <code>@media (forced-colors: active)</code>, the visual layer is hidden completely and the semantic layer switches to the system <code>CanvasText</code> color with <code>forced-color-adjust: auto</code>.</p>

<pre><code class="language-css">/* app/globals.css (lines 612-632) */
[data-pretext-layer="semantic"] {
  color: transparent;
  -webkit-text-fill-color: transparent;
  pointer-events: auto;
  margin: 0;
  padding: 0;
}

@media (forced-colors: active) {
  [data-pretext-layer="visual"] {
    opacity: 0 !important;
    visibility: hidden !important;
  }

  [data-pretext-layer="semantic"] {
    color: CanvasText !important;
    -webkit-text-fill-color: CanvasText !important;
    forced-color-adjust: auto !important;
  }
}</code></pre>

<p>Comparing the two rendering rules side by side clarifies where each pattern belongs. A text block uses the single-layer transform path whenever it sits above the fold and can be scored for LCP, and it keeps the dual-layer path only on below-the-fold card surfaces protected by the forced-colors media query.</p>

<table>
  <thead>
    <tr>
      <th>Rendering rule</th>
      <th>Hero (HeroHeadline and HeroText)</th>
      <th>Card (PretextCard)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>DOM layering</td>
      <td>Single semantic <code>&lt;h1&gt;</code> or <code>&lt;p&gt;</code> marked with <code>data-pretext-layer="heading"</code> or <code>"body"</code>.</td>
      <td>Dual <code>data-pretext-layer="visual"</code> (<code>aria-hidden</code>) and <code>data-pretext-layer="semantic"</code> (<code>&lt;p&gt;</code>).</td>
    </tr>
    <tr>
      <td>Opacity and motion</td>
      <td>Opaque on frame 1. Desktop words animate via transform only (<code>y</code>, <code>scale</code>). Mobile renders static plain text.</td>
      <td>Starts <code>invisible</code> until <code>isReady</code> resolves, then transitions opacity into measured card height.</td>
    </tr>
    <tr>
      <td>Screen-reader text</td>
      <td>Visually hidden <code>&lt;span className="sr-only"&gt;{text}&lt;/span&gt;</code> paired with <code>aria-hidden="true"</code> on animated word spans.</td>
      <td>Transparent <code>&lt;p&gt;</code> semantic overlay remains selectable and readable while visual layer has <code>role="presentation"</code>.</td>
    </tr>
    <tr>
      <td>Forced-colors mode</td>
      <td>Opaque text inherits system <code>CanvasText</code> naturally with zero double-text overlap.</td>
      <td><code>@media (forced-colors: active)</code> hides visual layer and forces semantic layer to <code>CanvasText</code>.</td>
    </tr>
    <tr>
      <td>LCP candidacy</td>
      <td>Valid W3C LCP Section 4.2 text candidate from the first paint frame.</td>
      <td>Non-LCP secondary card surface below the fold.</td>
    </tr>
  </tbody>
</table>

<h2>Preventing hydration reflows under dynamic OpenDyslexic typography</h2>
<p>Cognitive accessibility changes the geometry of every text block on demand. Under <a href="https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html">W3C WCAG 2.2 Understanding Success Criterion 1.4.12 (Text Spacing)</a>, layouts must remain readable with zero content loss, clipping, or overlap when readers set line height to at least 1.5 times font size, paragraph spacing to 2 times font size, letter spacing to 0.12 times font size, and word spacing to 0.16 times font size. Our dyslexia-first typography architecture in <code>adr/0040-dyslexia-first-typography-and-dynamic-pretext-accessibility.md</code> pairs the Atkinson Hyperlegible and Lexend default with a persistent one-click OpenDyslexic mode reachable from four surfaces: the skip-to-content bar, the navbar preferences menu, the command palette, and the site footer.</p>
<p>When a visitor turns on OpenDyslexic mode, <code>app/globals.css</code> (lines 316 to 337) switches <code>--font-sans</code>, <code>--font-heading</code>, and <code>--font-mono</code> to our self-hosted OpenDyslexic files and expands line height, letter spacing, and word spacing across prose elements:</p>

<pre><code class="language-css">/* app/globals.css (lines 316-337) */
[data-font-mode="opendyslexic"] {
  --font-sans:
    var(--font-opendyslexic), "OpenDyslexic3", "OpenDyslexic", system-ui,
    sans-serif;
  --font-heading:
    var(--font-opendyslexic), "OpenDyslexic3", "OpenDyslexic", system-ui,
    sans-serif;
  --font-mono:
    var(--font-opendyslexic), "OpenDyslexic3", "OpenDyslexic", ui-monospace,
    monospace;
  line-height: 1.75;
  letter-spacing: 0.04em;
  word-spacing: 0.08em;
}

[data-font-mode="opendyslexic"] p,
[data-font-mode="opendyslexic"] li,
[data-font-mode="opendyslexic"] .fluid-body {
  line-height: 1.75;
  letter-spacing: 0.04em;
  word-spacing: 0.08em;
}</code></pre>

<p>That 1.75 line height, wider weighted glyphs, 0.04em letter spacing, and 0.08em word spacing immediately invalidate every line wrap computed under Atkinson Hyperlegible or Lexend. If a layout hook serves stale cached heights after a font switch, fixed or pre-sized containers clip the expanded lines. On the other hand, if the hook reads <code>getBoundingClientRect()</code> immediately after writing a new height during mount, it forces a synchronous layout flush on the main thread right in the middle of React hydration. That exact pattern showed up as hydration-time layout thrash in ADR 0052.</p>
<p><code>hooks/usePretextLayout.tsx</code> (286 lines) prevents both clipping and hydration thrash with four concrete constraints:</p>
<ul>
  <li>Width-only observation: <code>useResizeObserver</code> reads <code>Math.floor(entry.contentRect.width)</code> (lines 193 to 199) and calls <code>measureText(maxWidth)</code> only when the floored width is positive and differs from <code>lastWidthRef.current</code>. Ignoring height changes eliminates observer feedback loops where applying a computed <code>minHeight</code> immediately triggers another resize callback.</li>
  <li>Stylesheet-gated caching and font memoization: Inside <code>measureText</code>, the hook caches the resolved CSS font string in <code>resolvedFontRef</code> so resizing does not re-query computed styles on every frame, and it checks <code>isStylesheetLoaded()</code> before reading or writing <code>textPrepareCache</code> and <code>textLayoutCache</code> so unstyled early measurements never poison the cache.</li>
  <li>Synchronous cache invalidation on typography changes: A dedicated <code>useLayoutEffect</code> watching <code>[simplified, translationMode, activeTheme, fontMode]</code> (lines 201 to 208) nulls <code>resolvedFontRef.current</code>, clears <code>cssPropertyCache</code>, <code>fontConfigCache</code>, <code>textPrepareCache</code>, and <code>textLayoutCache</code>, and calls <code>clearCache()</code> from <code>@chenglou/pretext</code> before re-measuring at the last recorded width.</li>
  <li>Development-only drift validation: The layout effect that compares Pretext's calculated height against <code>containerRef.current.getBoundingClientRect().height</code> (lines 265 to 280) exits immediately unless <code>isLayoutValidationEnabled()</code> returns true.</li>
</ul>

<pre><code class="language-tsx">// hooks/usePretextLayout.tsx (lines 193-208 and 265-280)
const containerRef = useResizeObserver&lt;HTMLDivElement&gt;((entry) =&gt; {
  const maxWidth = Math.floor(entry.contentRect.width);
  if (maxWidth &gt; 0 &amp;&amp; maxWidth !== lastWidthRef.current) {
    lastWidthRef.current = maxWidth;
    measureText(maxWidth);
  }
});

useLayoutEffect(() =&gt; {
  resolvedFontRef.current = null;
  cssPropertyCache.clear();
  fontConfigCache.clear();
  textPrepareCache.clear();
  textLayoutCache.clear();
  clearCache();
}, [simplified, translationMode, activeTheme, fontMode]);

useLayoutEffect(() =&gt; {
  if (!isLayoutValidationEnabled()) return;
  if (state.isReady &amp;&amp; containerRef.current) {
    const actualHeight = containerRef.current.getBoundingClientRect().height;
    validateLayoutHeight(
      state.height,
      actualHeight,
      \`usePretextLayout (text: "\${text.slice(0, 30)}...")\`
    );
  }
}, [state.isReady, state.height, text, containerRef]);</code></pre>

<p>In <code>lib/graphics-engine.ts</code>, <code>isLayoutValidationEnabled()</code> checks <code>getClientEnv().NODE_ENV !== "production"</code>. During local development and test runs, <code>validateLayoutHeight()</code> logs a warning whenever predicted and physical DOM heights diverge by more than 2 pixels after a 150ms resize settle window. In production builds, the hook returns on line 271 before calling <code>getBoundingClientRect()</code>, so visitors never pay for a synchronous layout flush whose diagnostic output would be thrown away.</p>
<p>Plain prose is only part of what Pretext has to measure. Technical cards and studio panels mix bold terms, italics, inline code chips, fenced code blocks, terminal logs, and unified diffs. <code>lib/pretext-block-parser.ts</code> (336 lines) parses that structure before height calculation starts. <code>parsePretextBlocks()</code> splits fenced blocks and consecutive log or diff lines away from regular paragraphs using <code>LOG_PATTERN</code> and <code>DIFF_PATTERN</code>. For paragraphs with inline formatting, <code>parseMarkdownToRichItems()</code> (lines 18 to 67) tokenizes bold, italic, and backtick code spans into <code>ExtendedRichInlineItem</code> arrays for <code>@chenglou/pretext/rich-inline</code>. Inline code chips receive <code>break: "never"</code> and an explicit <code>extraWidth</code> from <code>resolveCodeChipExtraWidth()</code> so horizontal padding and borders are accounted for before line wrapping. <code>preparePretextBlocks()</code> passes those tokenized runs to <code>prepareRichInline()</code>, and <code>calculateBlockHeight()</code> counts wrapped lines through <code>walkRichInlineLineRanges()</code> while sizing code, log, and diff blocks from <code>BLOCK_LAYOUT_CONFIG</code> (18px per line plus 18px vertical padding and border allowance, with 12px gaps between blocks).</p>
<p>Visual height stability is only half of the user experience when someone toggles OpenDyslexic mode or changes an accessibility preference. Screen-reader users also need confirmation that the setting took effect without having keyboard focus yanked away from the toggle control. <code>components/providers/A11yProvider.tsx</code> (93 lines) handles those status updates through two <code>sr-only</code> live regions (<code>aria-live="polite"</code> and <code>aria-live="assertive"</code>, both marked <code>aria-atomic="true"</code>) backed by <code>useSyncExternalStore</code> (lines 62 to 93):</p>

<pre><code class="language-tsx">// components/providers/A11yProvider.tsx (lines 62-93)
export function A11yProvider({
  children,
  announcer = liveAnnouncer,
}: A11yProviderProps) {
  useConsoleArt();
  const state = useSyncExternalStore(
    (cb) =&gt; announcer.subscribe(cb),
    () =&gt; announcer.getSnapshot(),
    () =&gt; initialAnnouncerState
  );

  const value = useMemo&lt;AnnouncerContextType&gt;(
    () =&gt; ({
      announce: (message: string, priority?: Priority) =&gt; {
        announcer.announce(message, priority);
      },
    }),
    [announcer]
  );

  return (
    &lt;AnnouncerContext.Provider value={value}&gt;
      {children}
      &lt;div className="sr-only" aria-live="polite" aria-atomic="true"&gt;
        {state.activePolite?.text || ""}
      &lt;/div&gt;
      &lt;div className="sr-only" aria-live="assertive" aria-atomic="true"&gt;
        {state.activeAssertive?.text || ""}
      &lt;/div&gt;
    &lt;/AnnouncerContext.Provider&gt;
  );
}</code></pre>

<p>Using <code>useSyncExternalStore</code> with <code>initialAnnouncerState</code> as the server snapshot guarantees that server-rendered and initial client trees match cleanly, avoids mount-time effect churn, and lets any toggle surface announce mode changes politely without adding layout work.</p>

<h2>Shrinking the render-blocking path with route-level CSS partitioning</h2>
<p>Fixing LCP candidacy on the hero headline only pays off if the browser can reach first paint without parsing kilobytes of unrelated CSS first. During the same audit captured in ADR 0052, we noticed that <code>app/globals.css</code> had absorbed hundreds of lines of arcade-only styling: CRT scanline filters, cabinet safe areas, loud shake keyframes, and <code>orientation: landscape</code> media queries. Because Next.js bundles stylesheets imported from the root <code>app/layout.tsx</code> into the critical-path CSS for every route, ADR 0052 documented that the combined root stylesheet had grown to 308 KB raw (about 38.6 KB gzip) and blocked first paint on <code>/</code> even though the landing page renders zero arcade cabinets.</p>
<p>The fix was a nine-line route layout. We moved every arcade-specific selector and keyframe into <code>app/arcade/arcade.css</code> and imported it exclusively from <code>app/arcade/layout.tsx</code>:</p>

<pre><code class="language-tsx">// app/arcade/layout.tsx (lines 1-9)
import "./arcade.css";

export default function ArcadeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return &lt;&gt;{children}&lt;/&gt;;
}</code></pre>

<p>On current <code>main</code>, <code>app/globals.css</code> stands at 924 lines (24 KB), containing only global design tokens, typography scales, OpenDyslexic spacing rules, forced-colors Pretext overrides, scroll clearance, and focus styles. Meanwhile, <code>app/arcade/arcade.css</code> holds 2,130 lines (57 KB) of cabinet and game styles that load only when a visitor enters <code>/arcade/*</code>. Roughly 70 percent of the combined hand-authored CSS now stays completely off the landing page's render-blocking stylesheet while arcade cabinets retain their full visual rules on their own routes.</p>

<h2>What I check before shipping custom text layout now</h2>
<p>Working through these failures left me with five concrete checks I run whenever custom text measurement, motion, and cognitive accessibility share a route:</p>
<ul>
  <li>Keep above-the-fold text opaque on frame 1. If a hero headline or intro paragraph animates after hydration, animate <code>transform</code> only (<code>y</code> and <code>scale</code>) and leave <code>opacity</code> at 1 so W3C LCP Section 4.2 and Chromium heuristics score the actual heading.</li>
  <li>Render a visually hidden <code>&lt;span className="sr-only"&gt;</code> copy whenever you split a heading or paragraph into animated spans, paired with <code>aria-hidden="true"</code> on the visual wrapper, rather than placing <code>aria-label</code> on elements where ARIA forbids or inconsistently honors it.</li>
  <li>Keep dual visual and transparent semantic layers strictly on below-the-fold surfaces that do not compete for LCP, and pair them with an <code>@media (forced-colors: active)</code> rule that hides the visual layer and forces <code>CanvasText</code> on the semantic text.</li>
  <li>Observe container width only via <code>Math.floor(entry.contentRect.width)</code>, clear every font and layout cache synchronously when <code>fontMode</code> changes, and gate <code>getBoundingClientRect()</code> drift checks behind a non-production flag so hydration never forces a synchronous layout flush.</li>
  <li>Keep route-heavy CSS inside nested route layouts so global typography and accessibility styles stay small on the root render-blocking path.</li>
</ul>
<p>None of these changes required abandoning userland layout measurement or scaling back OpenDyslexic support, which I first wrote about in <a href="/case-studies/designing-for-my-brother">Designing for My Brother</a>. They just required aligning our React components with how the browser's paint pipeline, forced-colors cascade, and layout engine actually read the DOM we hand them.</p>
`.trim(),
};
