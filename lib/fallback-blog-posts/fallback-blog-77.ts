import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-77",
  slug: "reduced-motion-hydration-parity-and-css-contracts-in-react",
  title: "Reduced motion hydration parity and CSS contracts in React",
  dek: "Why server snapshots must match client hydration, why a 0.01ms CSS clamp breaks spinners, and how two Vitest suites lock both contracts in CI.",
  pillar: "accessibility-engineering",
  tags: "accessibility, prefers-reduced-motion, react, hydration, useSyncExternalStore, css, vitest, wcag",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-22T09:00:00.000Z"),
  updated_at: new Date("2026-12-22T09:00:00.000Z"),
  body: `
<p>Turning on Reduce Motion in an operating system should make a website calmer, not crash its hydration pass or freeze every loading spinner on screen. I learned that the hard way on <code>deruiter.dev</code> when two well-meaning accessibility shortcuts collided with production React rendering and real UI feedback. First, reading <code>prefers-reduced-motion</code> through a hook that returns different values on the server and the client triggered React hydration error <code>#418</code> on the home page and every case study for visitors who had Reduce Motion enabled. Second, a universal <code>animation-duration: 0.01ms</code> CSS reset froze indeterminate loading spinners and made state changes snap instead of fading gently.</p>
<p>Earlier posts in this pillar covered <a href="/blog/unified-reduced-effects-pause-lifecycles-and-phone-budgets">combining OS preferences with in-app reduced-effects toggles inside canvas game loops</a> and <a href="/blog/compiling-plain-language-terms-and-css-anchor-tooltips">compiling plain-language glossary tooltips without hydration flash</a>. This post focuses on the core web platform layer underneath standard React pages: keeping server rendering and initial client hydration in lockstep with <code>useSyncExternalStore</code>, replacing blunt global CSS resets with case-by-case media query contracts, and locking both behaviors in CI with two targeted Vitest suites.</p>

<h2>Why <code>framer-motion</code> <code>useReducedMotion()</code> triggers React #418 on SSR</h2>
<p>Server-side rendering has no access to <code>window.matchMedia</code>. When Next.js renders a client component on the server, the runtime cannot know whether the incoming visitor turned on Reduce Motion in macOS, Windows, iOS, or Android. Because of that, <code>framer-motion</code> returns <code>null</code> from <code>useReducedMotion()</code> during SSR. Most components treat <code>null</code> as falsy and render their normal animated markup, such as per-word <code>&lt;motion.span&gt;</code> wrappers, pulsing status rings, or entry animation classes.</p>
<p>Then the browser receives the HTML and begins hydrating. On that very first client render, <code>framer-motion</code> reads <code>window.matchMedia("(prefers-reduced-motion: reduce)")</code> synchronously and returns <code>true</code> for visitors who enabled Reduce Motion. Now the client component takes the static branch while the server HTML holds the animated branch. React detects the mismatch between server markup and client output, throws <a href="https://react.dev/errors/418">minified error #418</a>, discards the mismatched subtree, and re-renders it from scratch on the client.</p>
<p>The <a href="https://react.dev/reference/react/useSyncExternalStore">React <code>useSyncExternalStore</code> reference</a> defines the exact contract required to avoid this failure: <code>getServerSnapshot</code> must return the same value during server rendering and during initial client hydration, before React switches over to the live browser snapshot. If a hook skips <code>useSyncExternalStore</code> and reads <code>window.matchMedia</code> directly on mount, visitors with Reduce Motion enabled become the exact group that hits hydration errors in production.</p>

<h2>Hydration parity with cached <code>QueryStore</code> and <code>useSyncExternalStore</code></h2>
<p>To keep server HTML and initial client hydration identical across the codebase, <code>hooks/useMediaQuery.ts</code> (lines 18 to 80) wraps <code>window.matchMedia</code> behind a cached <code>QueryStore</code> map and React's <code>useSyncExternalStore</code>:</p>

<pre><code class="language-ts">// hooks/useMediaQuery.ts (lines 18-80)
interface QueryStore {
  subscribe: (callback: () =&gt; void) =&gt; () =&gt; void;
  getSnapshot: () =&gt; boolean;
  getServerSnapshot: () =&gt; boolean;
}

const storeCache = new Map&lt;string, QueryStore&gt;();

function getQueryStore(query: string, serverSnapshot = false): QueryStore {
  const cacheKey = \`\${query}:\${serverSnapshot}\`;
  let store = storeCache.get(cacheKey);
  if (!store) {
    const subscribe = (callback: () =&gt; void) =&gt; {
      if (typeof window === "undefined" || !window.matchMedia) {
        return () =&gt; {};
      }
      const mql = window.matchMedia(query);
      if (mql.addEventListener) {
        mql.addEventListener("change", callback);
        return () =&gt; mql.removeEventListener("change", callback);
      } else if (mql.addListener) {
        mql.addListener(callback);
        return () =&gt; mql.removeListener(callback);
      }
      return () =&gt; {};
    };

    const getSnapshot = () =&gt; getMatchMediaMatches(query);
    const getServerSnapshot = () =&gt; serverSnapshot;

    store = { subscribe, getSnapshot, getServerSnapshot };
    storeCache.set(cacheKey, store);
  }
  return store;
}

export function useMediaQuery(query: string, serverSnapshot = false): boolean {
  const store = getQueryStore(query, serverSnapshot);
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );
}

export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)", true);
}</code></pre>

<p>Three implementation details do the real work here. First, <code>storeCache</code> keys each store by <code>\${query}:\${serverSnapshot}</code> so repeated renders pass stable function references to <code>useSyncExternalStore</code> rather than creating fresh closures and resubscribing on every render. Second, <code>subscribe</code> checks for <code>mql.addEventListener</code> and falls back to <code>mql.addListener</code> so older browser engines still receive live preference changes if a visitor toggles Reduce Motion while the tab is open. Third, <code>usePrefersReducedMotion()</code> explicitly passes <code>serverSnapshot = true</code>.</p>
<p>Passing <code>true</code> as the server snapshot is a deliberate safety choice. During SSR and the initial client hydration pass, React receives <code>true</code> on both sides, so the DOM trees match with zero hydration warnings. Immediately after hydration commits, React reads <code>getSnapshot()</code>. If the visitor has Reduce Motion turned on, nothing changes and not a single animated frame ever flashes. If the visitor has normal motion preferences, React updates to <code>false</code> and mounts the enhanced motion behavior cleanly.</p>
<p>On <code>main</code>, 6 components and hooks import <code>usePrefersReducedMotion</code> directly (<code>TextReveal</code>, <code>TracingBeam</code>, <code>FooterStatusTicker</code>, <code>PlayCabinet</code>, <code>ToastProvider</code>, and <code>useArcadeCalmMotion</code>), while 28 modules across <code>components/</code>, <code>hooks/</code>, and <code>lib/</code> use <code>hooks/useMediaQuery.ts</code> overall for viewport, orientation, pointer, and motion queries.</p>

<h2>Locking hydration parity across five components in Vitest</h2>
<p>Fixing a hydration bug once is easy. Keeping it fixed across months of component edits requires a test that actually runs <code>renderToString</code> followed by <code>hydrateRoot</code>. In issue <code>#2893</code> (PR <code>#2904</code>, commit <code>0eaf3069a</code>), I added <code>__tests__/reduced-motion-hydration.test.tsx</code> (lines 34 to 110) to exercise the exact SSR-to-client transition under Reduce Motion across five components: <code>TextReveal</code>, <code>TracingBeam</code>, <code>FooterStatusTicker</code>, <code>Hero</code>, and <code>SkillsGrid</code>.</p>

<pre><code class="language-tsx">// __tests__/reduced-motion-hydration.test.tsx (lines 20-26, 80-109)
const framerReducedMotion = vi.hoisted(() =&gt; ({
  value: null as boolean | null,
}));
vi.mock("framer-motion", async (importOriginal) =&gt; ({
  ...(await importOriginal&lt;typeof import("framer-motion")&gt;()),
  useReducedMotion: () =&gt; framerReducedMotion.value,
}));

it.each([
  "TextReveal",
  "TracingBeam",
  "FooterStatusTicker",
  "Hero",
  "SkillsGrid",
])("%s hydrates without a mismatch", async (name) =&gt; {
  // The server cannot read the media query, whatever the visitor prefers.
  framerReducedMotion.value = null;
  const html = renderToString(make[name]());
  container.innerHTML = html;

  framerReducedMotion.value = true;
  const recoverable = vi.fn();
  const consoleError = vi
    .spyOn(console, "error")
    .mockImplementation(() =&gt; {});
  await act(async () =&gt; {
    root = hydrateRoot(container, make[name](), {
      onRecoverableError: recoverable,
    });
  });
  const mismatchLogs = consoleError.mock.calls.filter((args) =&gt;
    String(args[0]).includes("hydrat")
  );
  consoleError.mockRestore();

  expect(recoverable).not.toHaveBeenCalled();
  expect(mismatchLogs).toEqual([]);
});</code></pre>

<p>Notice how the test models the real bug rather than mocking it away. In <code>beforeEach</code>, <code>window.matchMedia</code> returns <code>matches: true</code> whenever the query contains <code>prefers-reduced-motion: reduce</code>. Before calling <code>renderToString</code>, the test sets <code>framerReducedMotion.value = null</code> so any component that still branches its initial DOM on <code>framer-motion</code>'s hook emits the unreduced server markup. Before calling <code>hydrateRoot</code>, it flips <code>framerReducedMotion.value = true</code>, captures React's <code>onRecoverableError</code> callback alongside <code>console.error</code>, and asserts that neither fires.</p>
<p>The five components in that list illustrate two valid ways to stay hydration-safe. <code>TextReveal</code>, <code>TracingBeam</code>, and <code>FooterStatusTicker</code> all branch their rendered elements or class names on reduced motion (word-level spans in <code>TextReveal</code>, the pulsing rail ring in <code>TracingBeam</code>, and the ticker entry class in <code>FooterStatusTicker</code>), so all three read <code>usePrefersReducedMotion()</code>. By contrast, <code>Hero</code> keeps its <code>HeroHeadline</code> word-split animation behind a layout readiness gate that renders plain text on SSR and initial hydration, and <code>SkillsGrid</code> uses <code>framer-motion</code>'s hook only inside a <code>whileInView</code> transition duration prop that leaves initial markup untouched. Testing all five together catches any future refactor that accidentally branches initial markup on a non-SSR-safe hook.</p>

<h2>Why a global 0.01ms CSS clamp breaks real interfaces</h2>
<p>For years, the most widely copied CSS snippet for reduced motion looked like this:</p>

<pre><code class="language-css">/* The old universal reset removed in PR #3983 */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}</code></pre>

<p>That snippet feels reassuring because it is ten lines long and claims to cover the whole site at once. In practice, it creates three problems. First, it freezes indeterminate loading spinners on their first frame (<code>animation-iteration-count: 1</code> at <code>0.01ms</code>), leaving visitors with Reduce Motion enabled staring at a static circle with no sign that a form submission or workspace load is still running. Second, clamping every transition to <code>0.01ms</code> removes calm color and opacity fades on hover and focus states, making interactive surfaces flicker abruptly rather than feel quieter. Third, as <a href="https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/modern-web-guidance/guides/ui-behaviors/motion.md">Google Chrome's Modern Web Guidance motion guide</a> points out, global <code>0.01ms</code> resets can make some animations more jarring and fail to match how <code>animationend</code> and <code>transitionend</code> listeners behave when motion is handled cleanly.</p>
<p>The standards themselves ask for nuance rather than a global kill switch. <a href="https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion">W3C CSS Media Queries Level 5, Section 12.1</a> defines <code>prefers-reduced-motion</code> as a discrete media feature with two values, <code>no-preference</code> and <code>reduce</code>, signaling that the visitor prefers an interface that removes or replaces motion-based animation that can trigger vestibular discomfort or distract attention. Similarly, <a href="https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html">W3C WCAG 2.2 Understanding Success Criterion 2.3.3 (Animation from Interactions, Level AAA)</a> asks that motion animation triggered by interaction be disableable unless the animation is essential to the functionality or information being conveyed. Replacing spatial movement with a gentle opacity fade or slowing a spinner down is completely aligned with both specifications.</p>

<h2>Case-by-case CSS contracts in <code>app/globals.css</code></h2>
<p>In PR <code>#3983</code> (commit <code>a710456dd</code>, fixing issue <code>#3976</code>), I removed the universal <code>0.01ms</code> reset from <code>app/globals.css</code> and replaced it with scoped rules matched to each category of motion (lines 571 to 610):</p>

<pre><code class="language-css">/* app/globals.css (lines 571-610) */
@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto !important;
  }

  /* Unlayered rules beat every Tailwind utility, so elements that already
     choose their own reduced-motion behaviour (motion-reduce:animate-none,
     motion-reduce:transition-none) are left to it. */
  .animate-spin:not([class*="motion-reduce:animate"]) {
    animation-duration: 3s;
  }

  :is(.transition, .transition-all, .transition-transform):not(
    [class*="motion-reduce:transition"]
  ) {
    transition-property:
      color, background-color, border-color, outline-color,
      text-decoration-color, fill, stroke, opacity, box-shadow;
  }
}

.animate-grid-square {
  @media (prefers-reduced-motion: no-preference) {
    animation: grid-square-pulse var(--grid-square-duration, 4s) ease-in-out
      infinite;
    animation-delay: var(--grid-square-delay, 0s);
    will-change: opacity;
  }
}</code></pre>

<p>Each rule reflects the split recommended in Chrome's <code>motion.md</code> guide:</p>
<ol>
  <li>Use <code>@media (prefers-reduced-motion: reduce)</code> when an element should still animate or transition with calmer parameters. Anchor scrolling becomes instant (<code>scroll-behavior: auto !important</code>). Loading spinners (<code>.animate-spin</code>) slow down to a <code>3s</code> rotation instead of freezing so progress remains legible. Standard Tailwind transition utilities keep color, border, outline, fill, stroke, opacity, and box-shadow fades while stripping <code>transform</code>, <code>translate</code>, <code>scale</code>, and <code>rotate</code> so buttons and cards never slide or zoom unexpectedly.</li>
  <li>Respect component-level escape hatches with <code>:not([class*="motion-reduce:animate"])</code> and <code>:not([class*="motion-reduce:transition"])</code>. Because unlayered CSS rules in Tailwind v4 beat layered utilities, omitting those exclusions would silently override an intentional <code>motion-reduce:animate-none</code> or <code>motion-reduce:transition-none</code> on an individual component.</li>
  <li>Use <code>@media (prefers-reduced-motion: no-preference)</code> when reduced motion means no animation at all. Background grid squares (<code>.animate-grid-square</code>) default to static and opt into <code>grid-square-pulse</code> only when the visitor has not asked for reduced motion. Along the same lines, PR <code>#3983</code> updated decorative <code>animate-pulse</code>, <code>animate-ping</code>, <code>animate-bounce</code>, <code>animate-ping-settle</code>, and <code>animate-pulse-settle</code> utilities across 55 files in <code>app/</code> and <code>components/</code> to use Tailwind's <code>motion-safe:</code> prefix.</li>
</ol>

<h2>Six static CI assertions in <code>__tests__/reduced-motion-css.test.ts</code></h2>
<p>Case-by-case CSS contracts drift quickly if they rely on code review memory alone. The next time someone drops <code>animate-pulse</code> onto a skeleton card or reintroduces a <code>0.01ms</code> reset from an older blog post, the contract quietly breaks. To prevent drift, issue <code>#3976</code> added <code>__tests__/reduced-motion-css.test.ts</code> (lines 39 to 93) with six fast static assertions that run on every Vitest pass:</p>

<pre><code class="language-ts">// __tests__/reduced-motion-css.test.ts (lines 39-93)
describe("reduced motion without a global clamp (#3976)", () =&gt; {
  it("drops the universal 0.01ms reset", () =&gt; {
    expect(css).not.toMatch(/animation-duration:\\s*0\\.01ms/);
    expect(css).not.toMatch(/transition-duration:\\s*0\\.01ms/);
  });

  it("keeps instant scrolling and slows spinners under reduce", () =&gt; {
    const reduce = reduceBlocks().join("\\n");
    expect(reduce).toMatch(/html\\s*\\{[^}]*scroll-behavior:\\s*auto/);
    expect(reduce).toMatch(
      /\\.animate-spin:not\\(\\[class\\*="motion-reduce:animate"\\]\\)\\s*\\{[^}]*animation-duration:\\s*3s/
    );
  });

  it("keeps colour fades but drops transform from transitions under reduce", () =&gt; {
    const reduce = reduceBlocks().join("\\n");
    const rule =
      reduce.match(/\\.transition-transform\\)[\\s\\S]*?\\{([^}]*)\\}/)?.[1] ?? "";
    expect(rule).toContain("background-color");
    expect(rule).toContain("opacity");
    expect(rule).not.toMatch(
      /\\btransform\\b|\\btranslate\\b|\\bscale\\b|\\brotate\\b/
    );
  });

  it("leaves elements with their own motion-reduce utility alone", () =&gt; {
    const reduce = reduceBlocks().join("\\n");
    expect(reduce).toContain(':not([class*="motion-reduce:animate"])');
    expect(reduce).toMatch(/:not\\(\\s*\\[class\\*="motion-reduce:transition"\\]/);
  });

  it("runs the grid square loop only without a motion preference", () =&gt; {
    const rule =
      css.match(/\\.animate-grid-square\\s*\\{([\\s\\S]*?)\\n\\}/)?.[1] ?? "";
    expect(rule).toMatch(
      /@media \\(prefers-reduced-motion: no-preference\\)\\s*\\{[^}]*grid-square-pulse/
    );
  });

  it("opts every decorative pulse, ping and bounce into motion-safe", () =&gt; {
    const offenders = ["app", "components"]
      .flatMap((dir) =&gt; sourceFiles(path.join(root, dir)))
      .flatMap((file) =&gt;
        readFileSync(file, "utf8")
          .split("\\n")
          .filter((line) =&gt;
            /(^|[\\s"'\`:])animate-(pulse|ping|bounce)\\b/.test(
              line.replace(/motion-safe:animate-/g, "")
            )
          )
          .map((line) =&gt; \`\${path.relative(root, file)}: \${line.trim()}\`)
      );
    expect(offenders).toEqual([]);
  });
});</code></pre>

<p>The helper <code>reduceBlocks()</code> parses <code>app/globals.css</code> by tracking curly-brace nesting depth from every <code>@media (prefers-reduced-motion: reduce)</code> marker, so the assertions test the actual reduced-motion media blocks instead of matching comments or unrelated selectors elsewhere in the stylesheet. And the sixth test walks every <code>.ts</code> and <code>.tsx</code> file under <code>app/</code> and <code>components/</code>, strips valid <code>motion-safe:animate-</code> prefixes, and fails immediately with file paths and offending lines if an unguarded <code>animate-pulse</code>, <code>animate-ping</code>, or <code>animate-bounce</code> shows up anywhere in the tree. The entire file runs in a few milliseconds without booting a browser.</p>

<h2>Trade-offs and edge cases worth knowing</h2>
<p>Neither the React hook nor the scoped CSS contract is free. Both make explicit trade-offs that you should understand before adopting them in your own application.</p>
<p>First, setting <code>serverSnapshot = true</code> in <code>usePrefersReducedMotion()</code> trades a conservative first frame for zero hydration errors. Visitors who do not enable Reduce Motion receive the static reduced-motion tree in the initial SSR HTML and switch to the animated tree right after hydration commits. In components like <code>TextReveal</code>, <code>TracingBeam</code>, and <code>FooterStatusTicker</code>, that single static frame is barely noticeable and avoids a React <code>#418</code> recovery pass that would otherwise throw away the server DOM. Even better, visitors who do enable Reduce Motion never see a single flash of unwanted motion before JavaScript wakes up. If you have a hero element whose visual layout shifts noticeably between static and animated markup, keep the DOM geometry identical across both branches so that post-hydration switch cannot cause a layout shift.</p>
<p>Second, dropping the global <code>0.01ms</code> clamp and gating decorative animations behind <code>@media (prefers-reduced-motion: no-preference)</code> exposes a classic browser event edge case. As Chrome's <code>motion.md</code> guide warns, when an animation or transition never runs because it lives inside a <code>no-preference</code> query, is set to <code>none</code>, or has zero duration with no delay, the browser never fires <code>animationend</code> or <code>transitionend</code>. Any JavaScript that waits on those events to remove a dismissed toast, close a drawer, or advance a wizard step will hang indefinitely for visitors with Reduce Motion enabled. The fix is straightforward: inspect <code>element.getAnimations()</code> before attaching a completion listener and continue immediately when it returns an empty array, or preserve a short opacity transition so the completion event still fires reliably.</p>
<p>Pairing a hydration-safe external store with case-by-case CSS rules takes more thought than pasting a ten-line reset into a global stylesheet. Once the two Vitest suites are in place, though, the contract enforces itself on every pull request, spinners stay readable, and visitors who turn on Reduce Motion get the calmer interface they asked for without paying a hydration tax.</p>
`,
};
