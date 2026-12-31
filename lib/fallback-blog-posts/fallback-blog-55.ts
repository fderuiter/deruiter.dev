import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-55",
  slug: "pretext-lcp-candidacy-and-dyslexia-reflow",
  title:
    "Keeping Measured Hero Text Eligible for LCP While Preventing Dyslexia Mode Reflows",
  dek: "How transparent semantic overlays and opacity fades drop headlines out of W3C Largest Contentful Paint candidacy, why transform-only hero motion and forced-colors rules fix both, and how width-only text caching plus route CSS partitioning keep OpenDyslexic switches free of hydration thrash.",
  pillar: "accessibility-engineering",
  tags: "accessibility-engineering, pretext, lcp, core-web-vitals, opendyslexic, wcag, reflow, css-partitioning",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-20T05:00:00.000Z"),
  updated_at: new Date("2026-12-30T23:10:00.000Z"),
  body: `
<p>Moving text measurement into userland JavaScript fixes one class of accessibility bugs and quietly creates a second class of browser paint bugs. The direct fix is to keep above-the-fold hero headings opaque on frame one with transform-only motion and visually hidden screen-reader text, reserve dual visual-and-semantic text layers strictly for below-the-fold cards protected by forced-colors rules, observe container width only while clearing text-layout caches synchronously on typography mode switches, and partition route-heavy CSS so unrelated game styles never sit on the landing page's render-blocking critical path.</p>

<p>Earlier on this blog, <a href="/blog/typography-as-accessibility-infrastructure">Typography Is Infrastructure</a> covered the conceptual side of this site's font stack: why Atkinson Hyperlegible carries body prose, why Lexend anchors headings, and why OpenDyslexic stays a one-click opt-in rather than a forced default. That essay stopped at typographic principles. What it did not cover is what happened once we wired userland Pretext layout measurement into live React views and ran real browser paint audits against the homepage.</p>

<p>When you measure text in JavaScript to reserve container heights ahead of font switches, two separate engineering concerns collide. On the accessibility side, switching into OpenDyslexic expands glyph widths, line height, letter spacing, and word spacing all at once. If container heights are guessed or recalculated through synchronous DOM reads during mount, paragraphs jump during hydration or mode switches, forcing a dyslexic reader to hunt for their place in the text again. On the Core Web Vitals side, the common pattern for layering custom-measured visual text underneath a selectable semantic layer relies on transparent text fills or fade-in word animations. Both look normal to the human eye, and both can disqualify your main headline from Largest Contentful Paint (LCP) attribution.</p>

<h2>Why transparent overlays and opacity animations break LCP candidacy</h2>

<p>The bug surfaced during real PageSpeed and Core Web Vitals audits on the homepage. The hero renders a large editorial H1 right above the fold. Visually, it painted on the first frame. In the browser's LCP trace, however, the recorded LCP element was a smaller body paragraph further down the page rather than the hero headline.</p>

<p>The explanation sits directly in the W3C specification. In the <a href="https://www.w3.org/TR/largest-contentful-paint/#sec-report-largest-contentful-paint">W3C Largest Contentful Paint Working Draft (Section 4.2, Report Largest Contentful Paint)</a>, user agents skip any painted text node whose alpha channel or opacity is less than or equal to zero whenever text shadow and text stroke are absent. The <a href="https://web.dev/articles/lcp">web.dev Largest Contentful Paint guide</a> documents the matching Chromium heuristic: elements starting at zero opacity are excluded as non-contentful until they become visible.</p>

<p>Our original Pretext hero tripped that rule in two ways at once:</p>

<ul>
  <li>It paired an opaque visual presentation layer with a transparent semantic text overlay styled with transparent foreground color. Because the semantic H1 text carried zero alpha, Chromium and WebKit skipped it when scoring LCP candidates.</li>
  <li>Animating individual words from zero opacity to full opacity swapped the already-painted server fallback for an invisible layer immediately after hydration. That pushed LCP attribution out until the stagger animation settled, or handed the LCP record to a smaller paragraph that happened to stay opaque.</li>
</ul>

<p>Removing the transparent twin overlay from both the hero headline and the hero intro paragraph solved both issues cleanly. The hero reserves vertical space on its outer wrapper using responsive font metrics tuned to viewport width (32px font and 36px line height below 450px, 40px and 46px below 768px, and 54px and 60px on desktop). On initial server render and on narrow mobile viewports (below 768px), the headline renders plain, fully opaque text inside a single semantic H1. Once desktop measurement resolves, split word spans animate directly inside that same H1 using transform-only springs (a gentle vertical lift and subtle scale settle) with zero opacity fade. Every frame stays opaque, runs on the compositor, and remains a valid LCP text candidate. The hero intro paragraph directly below follows the same rule with smaller transform offsets, and both elements honor reduced-motion preferences by skipping the entrance spring completely.</p>

<p>Splitting a heading or paragraph into animated word spans also creates an assistive-technology trap if you try to patch it with an ARIA label attribute. In HTML and ARIA practice, explicit label attributes are prohibited on generic paragraph roles and handled inconsistently on headings across screen-reader and browser pairs. Replacing explicit label attributes with a visually hidden screen-reader-only copy of the full sentence, paired with hiding the animated word wrapper from the accessibility tree, gives assistive technology one unbroken string while preserving native text selection and first-frame opaque glyphs.</p>

<h2>Where dual layers still belong and how forced-colors stays readable</h2>

<p>Removing transparent overlays from the hero does not mean the dual-layer Pretext pattern disappears everywhere. Below the fold, bento-style summary cards bind their outer card height directly to Pretext measurements plus a fixed vertical padding allowance (defaulting to 120 pixels). Those secondary cards do not compete for hero LCP, and keeping a visual presentation layer separate from a selectable semantic layer ensures that copy-paste, text selection, and screen-reader traversal match the measured card bounds.</p>

<p>Any dual-layer pattern that relies on transparent text introduces a real failure mode in Windows High Contrast Mode and other forced-colors environments. When the operating system overrides author colors, two failures happen: either both layers render in the system foreground color at slightly different subpixel offsets (producing smeared double text), or the semantic layer remains invisible while the visual layer gets stripped. A single forced-colors media query prevents both: under normal rendering, the semantic overlay stays transparent with pointer events enabled so text selection hits the real paragraph. Under active forced colors, the visual layer is hidden completely and the semantic layer switches to the system foreground color with automatic forced-color adjustment.</p>

<table>
  <thead>
    <tr>
      <th>Rendering rule</th>
      <th>Above-the-fold hero text</th>
      <th>Below-the-fold summary cards</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>DOM layering</td>
      <td>Single semantic H1 or intro paragraph with no transparent duplicate overlay.</td>
      <td>Dual visual presentation layer (hidden from assistive tech) paired with a selectable semantic paragraph.</td>
    </tr>
    <tr>
      <td>Opacity and motion</td>
      <td>Opaque on frame 1. Desktop words animate via transform only (vertical offset and scale). Mobile renders static plain text.</td>
      <td>Waits until measured card height resolves, then reveals cleanly inside the reserved card height.</td>
    </tr>
    <tr>
      <td>Screen-reader text</td>
      <td>Visually hidden screen-reader copy paired with hiding the animated word spans from the accessibility tree.</td>
      <td>Selectable semantic paragraph remains readable while the visual layer carries presentation-only semantics.</td>
    </tr>
    <tr>
      <td>Forced-colors mode</td>
      <td>Opaque text inherits system foreground color naturally with zero double-text overlap.</td>
      <td>Active forced-colors media query hides the visual layer and forces system foreground color onto the semantic layer.</td>
    </tr>
    <tr>
      <td>LCP candidacy</td>
      <td>Valid W3C LCP Section 4.2 text candidate from the very first paint frame.</td>
      <td>Non-LCP secondary card surface below the fold.</td>
    </tr>
  </tbody>
</table>

<h2>Preventing hydration reflows under dynamic OpenDyslexic typography</h2>

<p>Cognitive accessibility changes the geometry of every text block on demand. Under <a href="https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html">W3C WCAG 2.2 Understanding Success Criterion 1.4.12 (Text Spacing)</a>, layouts must remain readable with zero content loss, clipping, or overlap when readers expand line height to at least 1.5 times font size, paragraph spacing to 2 times font size, letter spacing to 0.12 times font size, and word spacing to 0.16 times font size. Our dyslexia-first typography setup pairs Atkinson Hyperlegible and Lexend defaults with a persistent one-click OpenDyslexic mode reachable from four surfaces: the skip-to-content bar, the navigation preferences menu, the command palette, and the site footer.</p>

<p>Turning on OpenDyslexic mode switches body, heading, and monospace tokens to self-hosted OpenDyslexic font files and expands prose line height to 1.75, letter spacing to 0.04em, and word spacing to 0.08em. Those wider weighted glyphs and generous spacings immediately invalidate every line wrap computed under the default font stack. If a layout hook serves stale cached heights after a font switch, pre-sized containers clip the expanded text. Conversely, if the hook reads live bounding-box dimensions immediately after writing a height during mount, it forces a synchronous layout flush on the main thread right in the middle of React hydration.</p>

<p>Four concrete constraints eliminate both clipping and hydration thrash:</p>

<ul>
  <li>Width-only resize observation: The observer reads only the floored container width and re-measures text only when that width is positive and differs from the last measured width. Ignoring height changes eliminates feedback loops where applying a new minimum height immediately triggers another resize callback.</li>
  <li>Stylesheet-gated caching and font memoization: Resolved CSS font strings are memoized per container so resizing does not re-query computed styles on every frame, and text-layout caches stay bypassed until stylesheets finish loading so unstyled early measurements never poison the cache.</li>
  <li>Synchronous cache invalidation on typography changes: Whenever plain-language mode, translation mode, theme, or font mode changes, a layout effect clears the memoized font string alongside every CSS property, font config, text preparation, and layout cache before re-measuring at the last recorded width.</li>
  <li>Development-only layout drift checks: Comparing predicted Pretext height against the live DOM bounding box catches drift greater than 2 pixels after a 150 ms resize settle window during local development and automated tests, and exits immediately in production builds so visitors never pay for a discarded synchronous layout flush.</li>
</ul>

<p>Plain prose is only part of what userland text measurement has to size. Technical cards and studio panels mix bold phrases, italics, inline technical badges, structured blocks, terminal logs, and diffs. Before height calculation runs, a block parser separates multi-line log and diff blocks from regular paragraphs, tokenizes inline emphasis and non-breaking badges with explicit horizontal padding allowances, counts wrapped rich-inline lines, and sizes structured blocks using fixed per-line heights (18px per line plus 18px vertical padding and 12px inter-block gaps) so mixed content stays aligned without DOM measurement.</p>

<p>Visual stability is only half the experience when a visitor toggles OpenDyslexic mode. Screen-reader users also need confirmation that the setting took effect without having keyboard focus yanked away from the toggle control. As I detailed in <a href="/blog/live-announcer-state-machine-and-accessible-toasts">the live announcer state machine</a> and <a href="/blog/reduced-motion-hydration-parity-and-css-contracts-in-react">React hydration parity</a>, pairing two visually hidden live regions (one polite, one assertive, both atomic) with an external store snapshot guarantees matching server and initial client markup and announces mode changes cleanly without adding layout work.</p>

<h2>Shrinking the render-blocking path with route-level CSS partitioning</h2>

<p>Fixing LCP candidacy on the hero headline only pays off if the browser reaches first paint without parsing kilobytes of unrelated CSS first. During the same homepage audit, we found that our root global stylesheet had absorbed hundreds of lines of arcade-only styling: CRT scanline filters, cabinet safe areas, screen-shake keyframes, and wide-orientation media queries. Because Next.js bundles stylesheets imported from the root layout into the critical-path CSS for every route, the combined root stylesheet had ballooned to 308 KB raw (roughly 38.6 KB gzip) and blocked first paint on the landing page even though the landing page renders zero arcade cabinets.</p>

<p>The fix was a tiny nested route layout. Moving every arcade-specific selector and keyframe into a dedicated stylesheet imported exclusively by the <a href="/arcade">/arcade</a> route layout split the bundle cleanly. Global styles dropped to roughly 24 KB containing only design tokens, typography scales, OpenDyslexic spacing rules, forced-colors Pretext overrides, scroll clearance, and focus rings, while roughly 57 KB of cabinet and game rules load only when a visitor enters an arcade route. Roughly 70 percent of our hand-authored CSS moved completely off the landing page's render-blocking stylesheet while arcade cabinets kept every visual rule intact.</p>

<h2>Pre-ship checklist for custom text layout and cognitive accessibility</h2>

<p>Working through these paint and reflow failures left me with five concrete checks before shipping any route that combines custom text measurement, entrance motion, and dynamic typography:</p>

<ul>
  <li>Keep above-the-fold text opaque on frame one. When a hero headline or intro paragraph animates after hydration, animate transform properties only (vertical offset and scale) and keep opacity at 1 so W3C LCP Section 4.2 and Chromium heuristics score the actual heading.</li>
  <li>Render a visually hidden screen-reader copy whenever a heading or paragraph splits into animated spans, paired with hiding the visual wrapper from the accessibility tree, instead of attaching ARIA labels where HTML semantics forbid or inconsistently honor them.</li>
  <li>Keep dual visual and transparent semantic layers strictly on below-the-fold surfaces that never compete for LCP, and pair them with an active forced-colors media query that hides the visual layer and forces system foreground color onto the semantic text.</li>
  <li>Observe container width only, clear every font and text-layout cache synchronously when typography preferences change, and gate DOM bounding-box drift checks behind a non-production flag so hydration never triggers a synchronous layout flush.</li>
  <li>Partition route-heavy stylesheets into nested route layouts so global typography and accessibility rules stay lean on the root render-blocking path.</li>
</ul>

<p>None of these fixes required abandoning userland text measurement or scaling back OpenDyslexic support, which I first wrote about in <a href="/case-studies/designing-for-my-brother">Designing for My Brother</a>. They simply aligned our layout components with how the browser's paint pipeline, forced-colors cascade, and layout engine actually read the DOM we hand them.</p>
`.trim(),
};
