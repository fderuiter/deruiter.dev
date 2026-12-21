import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-71",
  slug: "defensive-css-invariants-doctor-gate-and-wcag-reflow-stress-testing",
  title:
    "Defensive CSS invariants, a static doctor gate, and WCAG 2.2 reflow stress testing",
  dek: "How ADR 0009 pairs PageLayout, min-w-0 flex overrides, bounded z-index isolation, text-token-break, and @container queries with checkLayoutTextClippingInvariants, 7 Vitest stress cases, and Playwright 320px and 200% zoom overflow probes.",
  pillar: "accessibility-engineering",
  tags: "accessibility-engineering, defensive-css, wcag, reflow, container-queries, layout, vitest, playwright, static-analysis",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-21T23:30:00.000Z"),
  updated_at: new Date("2026-12-21T23:30:00.000Z"),
  body: `
<p>Most layout regressions look fine on a 1440px monitor with English copy at 100% browser zoom. They break the moment a reader narrows a window to 320 CSS pixels, bumps their root font size to 200%, pastes an unbroken 120-character URL into a card, or switches to a language where compound nouns run 40% longer. At that point, a flex child refuses to shrink, a fixed-height card clips its third line, or a desktop header overflows off the right edge while still claiming it has plenty of room.</p>
<p>Earlier on this blog, <a href="/blog/pretext-lcp-candidacy-and-dyslexia-reflow">Keeping Pretext text visible to LCP while preventing dyslexia mode reflows</a> focused on browser paint candidacy, forced-colors safety, and hydration height caching when switching into OpenDyslexic mode. That work solved paint and font-switch thrash. It left a broader structural question open: how do you keep ordinary cards, grids, page wrappers, and navigation bars from clipping text or introducing horizontal scrollbars across a growing Next.js codebase?</p>
<p>On <code>main</code>, our answer is a three-layer system anchored in <code>adr/0009-responsive-layout-and-text-clipping-standard.md</code> and Invariant 13 of <code>docs/agents/invariants/10-14-a11y-defects-layout-benchmarks.md</code>. First come small CSS layout primitives that make overflow hard to trigger by accident. Second comes a static repository gate in <code>lib/dx/doctor.ts</code> that blocks structural drift before merge. Third comes a pair of automated test suites in Vitest and Playwright that push components with elongated copy, unbroken tokens, 320px squeezes, and 200% text scaling.</p>

<h2>1. Grounding layout defenses in W3C standards</h2>
<p>Layout hygiene stops feeling subjective once you tie each CSS rule to a measurable browser constraint. Four primary W3C specifications set the exact boundaries we design and test against.</p>
<p>First, <a href="https://www.w3.org/WAI/WCAG22/Understanding/reflow.html">W3C WCAG 2.2 Understanding SC 1.4.10 (Reflow, Level AA)</a> requires content to present without loss of information or functionality, and without requiring scrolling in two dimensions, for vertical scrolling content at a width equivalent to 320 CSS pixels. That 320px number matches a 1280px desktop viewport zoomed to 400%, as well as compact phones like the original iPhone SE. Two-dimensional scrolling exceptions exist only for content that requires two-dimensional layout for usage or meaning, such as wide data tables, interactive diagrams, or complex matrices.</p>
<p>Second, <a href="https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html">W3C WCAG 2.2 Understanding SC 1.4.4 (Resize Text, Level AA)</a> requires that text can be resized without assistive technology up to 200 percent without loss of content or functionality. Fixed pixel container heights (<code>h-48</code>, <code>h-64</code>) and single-row desktop navbars that assume 16px root text routinely fail here. Text doubles in height and width, yet the surrounding box stays locked.</p>
<p>Third, <a href="https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html">W3C WCAG 2.2 Understanding SC 1.4.12 (Text Spacing, Level AA)</a> specifies four user overrides that layouts must tolerate without clipping or overlap: line height to at least 1.5 times the font size, spacing following paragraphs to at least 2 times the font size, letter spacing to at least 0.12 times the font size, and word spacing to at least 0.16 times the font size. Any component with tight fixed heights or rigid line clamps breaks as soon as a user stylesheet applies those multipliers.</p>
<p>Fourth, <a href="https://www.w3.org/TR/css-contain-3/">W3C CSS Containment Module Level 3</a> defines <code>inline-size</code> containment and <code>@container</code> queries. By isolating inline sizing on a card or header wrapper, internal layout rules can respond to the actual available inline space of the container, evaluated in the active root font size, rather than guessing from the outer browser window.</p>

<h2>2. ADR 0009 defensive CSS invariants on main</h2>
<p><code>adr/0009-responsive-layout-and-text-clipping-standard.md</code> documents four recurring root causes we kept running into across marketing sections, Bento cards, multi-panel clinical editors, and proof canvases: rigid container heights, Flexbox and Grid intrinsic <code>min-width: auto</code>, arbitrary <code>z-index</code> inflation, and viewport-only media queries. Each root cause maps to a concrete primitive in production code.</p>

<h3>PageLayout: dynamic viewport height and a single main landmark</h3>
<p>Every route wrapper goes through <code>PageLayout</code> in <code>components/PageLayout.tsx</code> (lines 23 to 43). It exposes three variants (<code>standard</code>, <code>studio</code>, and <code>full</code>) and defaults its rendered element to a <code>div</code> so route pages never introduce a second nested <code>&lt;main&gt;</code> landmark.</p>

<pre><code class="language-tsx">// components/PageLayout.tsx (lines 23-43)
export function PageLayout({
  children,
  variant = "standard",
  as: Component = "div",
  className,
  ...props
}: PageLayoutProps) {
  const variantStyles = {
    standard:
      "min-h-dvh w-full overflow-x-hidden pt-28 sm:pt-32 pb-16 md:pb-24 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto flex flex-col scrollbar-gutter-stable",
    studio:
      "min-h-dvh w-full overflow-x-hidden pt-28 pb-16 px-4 sm:px-6 lg:px-8 flex flex-col flex-1 scrollbar-gutter-stable",
    full: "min-h-dvh w-full overflow-x-hidden flex flex-col scrollbar-gutter-stable",
  };

  return (
    &lt;Component className={cn(variantStyles[variant], className)} {...props}&gt;
      {children}
    &lt;/Component&gt;
  );
}</code></pre>

<p>Three details do the heavy lifting here. First, <code>min-h-dvh</code> replaces <code>min-h-screen</code> (<code>100vh</code>) so mobile Safari and Chrome address bars do not push bottom actions below the visible fold. Second, <code>scrollbar-gutter-stable</code> keeps page widths from shifting sideways when vertical scrollbars appear or disappear. Third, <code>app/layout.tsx</code> (lines 196 to 202) remains the sole owner of <code>&lt;main id="main-content" tabIndex={-1}&gt;</code>, paired with <code>&lt;SkipToContent /&gt;</code> at line 188, so screen reader landmark navigation stays predictable on every route.</p>

<h3>Flex and grid min-w-0 overrides</h3>
<p>The single most common source of unexpected horizontal scrollbars in modern CSS is the default <code>min-width: auto</code> on flex and grid items. When a grid track or flex column holds a heading, badge row, or code snippet, the browser refuses to shrink that item below the minimum content width of its longest unbroken word unless you explicitly set <code>min-w-0</code> on every flex or grid wrapper along the chain.</p>
<p>You can see that chain enforced across <code>components/BentoGrid.tsx</code> and <code>components/PretextCard.tsx</code>. Inside <code>Card</code> (<code>components/BentoGrid.tsx</code>, lines 205 to 214), both the foreground layer and its inner padding container carry <code>flex flex-col min-w-0</code>. Both <code>CardTitle</code> (line 245) and <code>CardDescription</code> (line 265) pair <code>break-words</code> with <code>min-w-0</code>, and <code>CardTitle</code> adds <code>text-balance</code>. In <code>components/PretextCard.tsx</code> (lines 53 to 54), both nested flex and content wrappers carry <code>min-w-0</code> so Pretext-measured cards never push their parent grid track past 100% width.</p>

<h3>Stacking context isolation, bounded z-index, and differentiated wrapping</h3>
<p>In <code>app/globals.css</code> (lines 480 to 503), we keep a small set of global layout utilities alongside fluid <code>clamp()</code> type classes:</p>

<pre><code class="language-css">/* app/globals.css (lines 480-503) */
/* Layout Integrity &amp; Stacking Context Isolation Utilities */
.section-isolate {
  isolation: isolate;
}

.text-token-break {
  overflow-wrap: anywhere;
  word-break: break-word;
}

.fluid-heading-hero {
  font-size: clamp(2rem, 5vw, 3.75rem);
  line-height: 1.1;
}

.fluid-heading-section {
  font-size: clamp(1.5rem, 3.5vw, 2.5rem);
  line-height: 1.2;
}

.fluid-body {
  font-size: clamp(0.875rem, 1.5vw, 1.125rem);
  line-height: 1.6;
}</code></pre>

<p><code>.section-isolate</code> sets <code>isolation: isolate</code> on multi-layered sections such as the homepage hero and interactive studio panels. Creating a local stacking context means decorative gradients at <code>-z-10</code> stay trapped inside their own section instead of slipping behind the page background, and foreground content at <code>relative z-10</code> never needs an escalating z-index to stay clickable.</p>
<p>ADR 0009 bounds the entire application to four elevation tiers: <code>-z-10</code> for background layers and gradients, <code>relative z-10</code> for interactive content, <code>z-40</code> for fixed global navigation, and <code>z-50</code> for modals, drawers, and the command palette. Native top-layer dialogs built on <code>ModalContainer</code> using <code>&lt;dialog&gt;</code> and <code>showModal()</code> sit above all of those without needing a numeric z-index at all.</p>
<p>Wrapping is split into two distinct classes on purpose. Normal prose, headings, and descriptions use Tailwind's <code>break-words</code> so natural words wrap cleanly at spaces and only break mid-word as a last resort. Long URLs, cryptographic hashes, and clinical domain identifiers use <code>.text-token-break</code>, which applies <code>overflow-wrap: anywhere</code> and <code>word-break: break-word</code>. The critical difference is intrinsic sizing: <code>overflow-wrap: anywhere</code> tells the browser's min-content calculation that soft wrap opportunities exist anywhere inside the token, so a 120-character FDA archive URL cannot force a grid column wider than 320px.</p>

<h3>Container queries on cards and the global navbar</h3>
<p>Under ADR 0009, modular cards declare <code>@container</code> directly on their root wrapper. In <code>components/BentoGrid.tsx</code> (line 125), <code>Card</code> applies <code>@container relative isolate w-full h-full</code> alongside <code>[contain:layout_style]</code>. Because <code>PretextCard</code> renders inside <code>&lt;Card&gt;</code> (<code>components/PretextCard.tsx</code>, line 40), every Pretext card inherits that container query context automatically. Other grids across the site, including <code>components/ProjectTeaserGrid.tsx</code> (line 200), use <code>@container</code> with modifiers like <code>@sm:p-6</code> so a card behaves the same way inside a narrow sidebar or a three-column desktop grid.</p>
<p>The clearest win from <code>@container</code> showed up in <code>components/Navbar.tsx</code> (lines 265, 294 to 296, and 392 to 394). The outer header row declares <code>@container</code>, and the desktop navigation group toggles with <code>hidden xl:max-2xl:@min-[66rem]:flex 2xl:@min-[78rem]:flex</code> while the mobile bar mirrors it with <code>xl:max-2xl:@min-[66rem]:hidden 2xl:@min-[78rem]:hidden</code>. That combination handles both viewport width and 200% root font scaling cleanly, a subtlety we will revisit in the trade-offs section.</p>

<h2>3. Enforcing layout invariants statically in lib/dx/doctor.ts</h2>
<p>CSS conventions erode fast when multiple people or coding agents ship new routes every week. To catch regressions before they reach a browser, <code>lib/dx/doctor.ts</code> ships <code>checkLayoutTextClippingInvariants</code> (lines 2555 to 2626), mapped to <code>AGENTS.md</code> section 13 inside <code>AGENTS_SECTION_BY_CHECK</code> at line 158 and invoked inside <code>runDiagnostics</code> at line 5367.</p>

<pre><code class="language-ts">// lib/dx/doctor.ts (lines 2555-2605)
export function checkLayoutTextClippingInvariants(
  root: string
): DiagnosticCheckResult {
  const violations: string[] = [];

  const requiredFiles = [
    {
      file: "components/PageLayout.tsx",
      desc: "PageLayout container component",
    },
    {
      file: "adr/0009-responsive-layout-and-text-clipping-standard.md",
      desc: "ADR-0009 Responsive Layout Integrity Standard",
    },
  ];

  for (const rf of requiredFiles) {
    const fullPath = path.join(root, rf.file);
    if (!fs.existsSync(fullPath)) {
      violations.push(\`Missing \${rf.desc}: \${rf.file}\`);
    }
  }

  // Scan components and app files for rogue z-[9999]
  const sourceFiles = [
    ...findFiles(path.join(root, "components"), /\.(tsx|jsx|ts|js)$/, [], root),
    ...findFiles(path.join(root, "app"), /\.(tsx|jsx|ts|js)$/, [], root),
  ];

  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, "utf-8");
    if (content.includes("z-[9999]")) {
      const relPath = path.relative(root, file);
      violations.push(
        \`Rogue z-index escalation 'z-[9999]' found in \${relPath}\`
      );
    }
  }

  // Check that app routes don't create duplicate &lt;main id="main-content"&gt;
  const pageFiles = findFiles(path.join(root, "app"), /^page\.tsx?$/, [], root);
  for (const pageFile of pageFiles) {
    const content = fs.readFileSync(pageFile, "utf-8");
    const relPath = path.relative(root, pageFile);
    if (content.includes('&lt;main id="main-content"')) {
      violations.push(
        \`Duplicate &lt;main id="main-content"&gt; landmark found in \${relPath}\`
      );
    }
  }</code></pre>

<p>The check returns check ID <code>"architecture-layout-integrity"</code> under category <code>"architecture"</code>. It stays intentionally fast and deterministic: it confirms that <code>components/PageLayout.tsx</code> and <code>adr/0009-responsive-layout-and-text-clipping-standard.md</code> remain present, scans every source file under <code>components/</code> and <code>app/</code> to reject rogue <code>z-[9999]</code> classes, and scans every <code>app/**/page.ts(x)</code> route file to block duplicate <code>&lt;main id="main-content"&gt;</code> landmarks. Because it runs as part of <code>npm run verify</code> and local DX diagnostics, an agent or contributor gets an immediate failure pointing straight to Invariant 13 before a PR is ever opened.</p>

<h2>4. The 3-tier verification pyramid</h2>
<p>Static checks catch structural policy violations in milliseconds, unit tests catch missing defensive classes on individual components in seconds, and real browser runs catch actual pixel overflow. Together they form a 3-tier pyramid that aligns with the Four-Layer Layout Validation Protocol in <code>docs/agents/invariants/10-14-a11y-defects-layout-benchmarks.md</code> (lines 40 to 44): DevTools stress routine, horizontal overflow detector, multi-viewport visual matrix, and real-device verification on iOS Safari and Android.</p>

<h3>Tier 1: Static repository gate (doctor.ts)</h3>
<p><code>checkLayoutTextClippingInvariants</code> runs with zero browser startup cost. It guarantees the baseline primitives exist, prevents z-index arms races from sneaking back in, and protects the single-main landmark contract across every App Router page.</p>

<h3>Tier 2: 7 Vitest stress cases in __tests__/defensive-css-stress.test.tsx</h3>
<p>The second tier lives in <code>__tests__/defensive-css-stress.test.tsx</code> (lines 1 to 139). After mocking <code>ResizeObserver</code> for jsdom, it renders <code>BentoGrid</code>, <code>Card</code>, <code>CardTitle</code>, <code>CardDescription</code>, <code>PretextCard</code>, and <code>PageLayout</code> against seven concrete stress scenarios:</p>
<ul>
  <li>Elongated German translation strings (+40% length expansion, such as <code>Klinische-Studien-Datenverarbeitungsstandardisierungsrichtlinie</code>) inside <code>BentoGrid</code> and <code>Card</code>, asserting that <code>.break-words</code> is attached and renders the full title without throwing.</li>
  <li>Unbroken tokens exceeding 100 characters, pairing a 75-character identifier in <code>CardTitle</code> with a 128-character FDA archive URL wrapped in <code>.text-token-break</code>.</li>
  <li><code>PretextCard</code> rendering with elongated German title and description, asserting that <code>.min-w-0</code> is present inside the card DOM so flex children remain shrinkable.</li>
  <li><code>PageLayout</code> rendered with <code>style={{ fontSize: "200%" }}</code>, a <code>min-w-0</code> flex column, <code>fluid-heading-hero text-balance</code>, and <code>fluid-body break-words</code>, verifying clean rendering under simulated 200% font scaling.</li>
  <li>Tripled description copy (repeating the elongated German description three times) inside <code>Card</code>, using <code>container.querySelectorAll(".break-words")[1]</code> rather than an ambiguous single <code>querySelector</code> to inspect the description node directly.</li>
  <li>Empty string states (<code>CardTitle</code> and <code>CardDescription</code> rendered with <code>""</code>), verifying that the parent <code>Card</code> retains its <code>@container</code> class and does not collapse or crash.</li>
  <li>A 320px mobile squeeze on <code>PageLayout</code> (<code>style={{ width: "320px", maxWidth: "320px" }}</code>) hosting a <code>min-w-0 w-full</code> container and the 128-character unbroken URL inside <code>.text-token-break</code>, verifying that <code>overflow-x-hidden</code> remains active on the wrapper.</li>
</ul>

<h3>Tier 3: Playwright overflow and 200% zoom probes in __tests__/e2e/visual.spec.ts</h3>
<p>The third tier runs real Chromium and WebKit layout engines in <code>__tests__/e2e/visual.spec.ts</code>. At lines 5 to 55, <code>findOverflowingElements(page)</code> walks every element in the DOM, skips descendants of explicitly clipped or horizontally scrollable containers (<code>overflow-x: hidden</code>, <code>auto</code>, <code>scroll</code>, or <code>clip</code>), and flags any uncontained element whose <code>getBoundingClientRect().right</code> exceeds <code>document.documentElement.clientWidth + 1</code> (allowing 1px for subpixel rounding).</p>
<p>Lines 122 to 132 check every hydrated <code>featured-project-card</code> directly with <code>element.scrollWidth &gt; element.clientWidth + 1</code> so a card that overflows internally gets caught even if an ancestor clips it. Lines 135 to 195 then run <code>findOverflowingElements</code> across a four-viewport matrix (Mobile 320px Squeeze at 320x568, Mobile 375px at 375x667, Tablet 768px at 768x1024, and Desktop 1440px at 1440x900) over the landing page, <code>/patrol</code>, and the launched <code>/arcade/trial-and-error</code> cabinet.</p>
<p>Two dedicated WCAG 2.2 SC 1.4.4 tests follow right after at lines 197 to 270:</p>

<pre><code class="language-ts">// __tests__/e2e/visual.spec.ts (lines 199-220)
test("Horizontal Overflow Detector at 200% text on Mobile 320px Squeeze (Landing)", async ({
  page,
}) =&gt; {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() =&gt; {
    document.documentElement.style.fontSize = "200%";
  });

  expect(
    await findOverflowingElements(page),
    "Horizontal overflow detected on Landing at 320px with 200% text"
  ).toEqual([]);
  expect(
    await page.evaluate(
      () =&gt;
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(0);
});</code></pre>

<p>Right below that, lines 226 to 270 set a 1440x900 desktop viewport, apply <code>document.documentElement.style.fontSize = "200%"</code>, and verify three things: zero navbar links or buttons extend past <code>clientWidth + 1</code> or below <code>-1</code>, <code>navbar-mobile-bar</code> becomes visible so the header hands over cleanly, and <code>findOverflowingElements(page)</code> returns an empty array.</p>

<h2>5. Honest trade-offs and limitations</h2>
<p>Every tier in this pyramid has a blind spot. Pretending otherwise leads teams to trust the wrong signal.</p>
<p>First, jsdom unit tests in <code>__tests__/defensive-css-stress.test.tsx</code> do not run a CSS layout engine. In jsdom, <code>getBoundingClientRect()</code> returns zeroes and Tailwind stylesheets are not computed. Those seven tests verify that defensive classes (<code>break-words</code>, <code>text-token-break</code>, <code>min-w-0</code>, <code>@container</code>, <code>overflow-x-hidden</code>) are actually wired into the rendered DOM and that components survive extreme inputs without crashing. They cannot prove that a card will not overflow in real Chrome or Safari. That is why Tier 3 in Playwright is mandatory, and why jsdom tests should never be mistaken for geometry verification.</p>
<p>Second, <code>overflow-x-hidden</code> on <code>PageLayout</code> is a safety boundary rather than a fix for missing <code>min-w-0</code> or broken wrapping. If a child element actually overflows horizontally inside an <code>overflow-x-hidden</code> wrapper, the page scrollbar disappears while the user's text or button gets silently sliced off at the right edge. That is exactly why <code>__tests__/e2e/visual.spec.ts</code> checks <code>card.scrollWidth &gt; card.clientWidth + 1</code> on individual project cards and inspects navbar child rectangles directly, rather than relying only on <code>documentElement.scrollWidth &lt;= clientWidth</code>. On sticky-positioned children, <code>overflow-x-clip</code> is also worth considering because <code>overflow-x: hidden</code> establishes a scroll container that can disable <code>position: sticky</code> descendants.</p>
<p>Third, viewport media queries ignore changes to the page's root font size. Under the CSS Media Queries specification, <code>rem</code> units inside <code>@media</code> evaluate against the browser's initial font size (typically 16px), not against <code>document.documentElement.style.fontSize = "200%"</code>. On a 1440px desktop screen with 200% root text, Tailwind's <code>xl:</code> breakpoint (<code>80rem</code>, or 1280px) still matches even though <code>1rem</code> is now 32px and the 1440px header row only spans 45rem. Without a container query, the desktop link group stays mounted and shoves controls right off the viewport. Moving the handover to <code>@container</code> with <code>@min-[66rem]</code> and <code>@min-[78rem]</code> in <code>components/Navbar.tsx</code> fixed that failure because container queries resolve <code>rem</code> against the active root font size.</p>
<p>Fourth, <code>checkLayoutTextClippingInvariants</code> in <code>lib/dx/doctor.ts</code> checks literal strings like <code>z-[9999]</code> and <code>&lt;main id="main-content"</code>. It will not catch an inline <code>style={{ zIndex: 99999 }}</code> or a subtle <code>min-w-[800px]</code> added inside a custom stylesheet. Static regexes keep the common failure modes cheap to block, while Playwright catches what static scans miss. Finally, headless Playwright cannot fully replicate iOS Safari's dynamic toolbar resizing or Android's system font-scale slider, which is why the fourth layer of our validation protocol still calls for periodic checks on physical phones.</p>

<h2>6. Practical adoption checklist</h2>
<p>You do not need a custom DX CLI or Pretext to adopt these patterns in an existing React or Next.js codebase. Start with five concrete steps:</p>
<ol>
  <li>Standardize one page wrapper component with <code>min-h-dvh</code> and keep a single <code>&lt;main id="main-content"&gt;</code> landmark in your root layout.</li>
  <li>Audit flex and grid containers that host text, badges, or code blocks and add <code>min-w-0</code> to each flex or grid item along the chain.</li>
  <li>Separate normal prose wrapping (<code>overflow-wrap: break-word</code>) from unbroken tokens like URLs and hashes (<code>overflow-wrap: anywhere</code> and <code>word-break: break-word</code>).</li>
  <li>Wrap multi-layered sections in <code>isolation: isolate</code>, pick four bounded z-index tiers, and add a fast static check in CI that rejects arbitrary z-index values and duplicate <code>&lt;main&gt;</code> landmarks.</li>
  <li>Add one Playwright test that visits your key routes at 320px width and another that sets <code>document.documentElement.style.fontSize = "200%"</code> at both 320px and 1440px, failing whenever <code>scrollWidth &gt; clientWidth</code> or any interactive control clips outside the viewport.</li>
</ol>
<p>Putting those five pieces in place turns 320px reflow and 200% text scaling from a pre-release fire drill into an ordinary CI signal that fails right next to your unit tests.</p>
`,
};
