import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-24",
  slug: "wcag-2-2-overlay-stack-and-ci-gate",
  title: "A zero-dependency WCAG 2.2 overlay stack and the CI gate behind it",
  dek: "How I coordinate Escape dismissal, inert background isolation, and focus traps across popovers, menus, and modals without a headless UI library, plus the 61-route WCAG 2.2 AA CI gate that catches what axe-core cannot.",
  pillar: "accessibility-engineering",
  tags: "accessibility, wcag-2-2, playwright, axe-core, inert, focus-trap, eslint, keyboard-navigation",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-12-17T17:00:00.000Z"),
  updated_at: new Date("2026-12-17T17:00:00.000Z"),
  body: `
<p>Every interactive site eventually grows a pile of overlays. On this site, the global navigation bar alone can open a desktop dropdown menu, a preferences panel, a mobile navigation drawer, anchored tooltips, and a command palette. For a long time each of those surfaces managed its own <code>keydown</code> listener and its own ideas about where keyboard focus should go when it closed.</p>
<p>Individually, every component looked reasonable in isolation. Together, they stepped on each other. Pressing Escape with a tooltip open inside the preferences menu closed both the tooltip and the menu in one keypress. Opening the command palette or the mobile drawer left the rest of the page reachable to screen reader navigation behind the backdrop. Meanwhile, our automated accessibility suite checked only a handful of routes and missed WCAG 2.2 criteria like obscured focus under the fixed header.</p>
<p>Two merged pull requests fixed both sides of that problem: commit <code>a6eabe8c</code> (PR #4334, 19 files changed, 1215 insertions, 132 deletions) introduced a zero-dependency overlay stack, and commit <code>f2d7648c</code> (PR #4281, 147 files changed, 1569 insertions, 986 deletions) unified our static and runtime WCAG 2.2 AA checks into a single CI gate. I kept the overlay layer free of third-party headless UI libraries because the entire stack fits in three small hooks that I can read end to end in five minutes.</p>

<h2>One LIFO Escape stack for every overlay</h2>
<p>The root cause of stacked Escape bugs is how DOM event listeners work. Calling <code>event.stopPropagation()</code> inside a <code>document</code> or <code>window</code> listener stops the event from travelling further up the tree, but it does nothing to stop sibling listeners already registered on the same target. When a menu and a tooltip inside it both attach their own <code>keydown</code> listener to <code>document</code>, a single Escape press fires both handlers.</p>
<p><code>hooks/useDismissibleLayer.ts</code> solves this by replacing per-component listeners with a module-level LIFO stack and one <code>document</code> <code>keydown</code> listener. The listener attaches when the first layer opens and detaches when the stack empties. On Escape, the handler walks <code>layerStack</code> from the top down and dismisses only the first eligible layer:</p>

<pre><code class="language-typescript">function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  if (event.defaultPrevented) return;

  if (nativePopoverDismissedInTurn) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    return;
  }

  const activeTrapContainer = getActiveFocusTrapContainer();

  for (let i = layerStack.length - 1; i &gt;= 0; i--) {
    const entry = layerStack[i];
    if (isLayerInert(entry)) continue;
    if (isLayerBlockedByFocusTrap(entry, activeTrapContainer)) continue;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    entry.onDismissRef.current();
    return;
  }
}</code></pre>

<p>Three details in that loop handle the cases that usually break naive Escape stacks:</p>
<ul>
  <li>Inert subtree skipping: <code>isLayerInert()</code> checks <code>Boolean(el.closest("[inert]"))</code> on each layer's container ref. If a background menu sits behind an open modal that marked the page inert, Escape skips that hidden menu instead of dismissing something the user cannot see.</li>
  <li>Focus trap coordination: <code>isLayerBlockedByFocusTrap()</code> asks <code>getActiveFocusTrapContainer()</code> in <code>hooks/useFocusTrap.ts</code> whether a modal focus trap owns the keyboard. Any layer outside that trap container is skipped so Escape stays scoped to the active dialog or drawer.</li>
  <li>Native Popover API coordination: Chromium and other modern browsers light-dismiss elements with <code>popover</code> before React's document listener runs, firing a <code>toggle</code> event with <code>newState === "closed"</code> in the same event turn. In <code>components/ui/Tooltip.tsx</code>, that <code>toggle</code> handler calls <code>notifyNativePopoverDismissed()</code>, which sets <code>nativePopoverDismissedInTurn = true</code> and clears it in a <code>queueMicrotask()</code> callback. The same Escape press then stops right at the top of <code>handleDocumentKeyDown</code> instead of also closing the menu underneath.</li>
</ul>
<p><code>components/ui/Tooltip.tsx</code> also guards programmatic <code>hidePopover()</code> calls with a <code>programmaticHideRef</code> flag so closing a tooltip from React state never trips the native light-dismiss flag by accident. Both <code>PreferencesMenu</code> and the desktop navigation dropdowns in <code>components/Navbar.tsx</code> register on <code>useDismissibleLayer</code> with <code>elementRef: navContainerRef</code>, and each <code>onDismiss</code> callback returns focus directly to the button that opened it.</p>

<h2>Reference-counted inert backgrounds with WeakMap</h2>
<p>Trapping Tab inside a dialog handles keyboard tabbing, but it leaves virtual cursors, screen reader browse mode, and pointer hit-testing free to reach elements outside the dialog. The <a href="https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees">WHATWG HTML Standard</a> defines how inert subtrees solve this: marking a subtree <code>inert</code> blocks pointer events, keyboard focus, text selection, and assistive technology exposure for everything inside it, the same mechanism native modal dialogs use when opened with <code>showModal()</code>.</p>
<p>When an overlay cannot be a native <code>&lt;dialog&gt;</code> (like our animated mobile navigation drawer or command palette), <code>hooks/useInertBackground.ts</code> applies that isolation manually. Starting from the active container, it walks every non-ancestor sibling up to <code>document.body</code> and marks each sibling both <code>inert</code> and <code>aria-hidden="true"</code>:</p>

<pre><code class="language-typescript">const inertStateMap = new WeakMap&lt;HTMLElement, SavedInertState&gt;();

function acquireInert(element: HTMLElement): void {
  const existing = inertStateMap.get(element);
  if (existing) {
    existing.count += 1;
    element.inert = true;
    element.setAttribute("inert", "");
    element.setAttribute("aria-hidden", "true");
    return;
  }

  inertStateMap.set(element, {
    count: 1,
    inert: Boolean(element.inert),
    hadInertAttr: element.hasAttribute("inert"),
    ariaHidden: element.getAttribute("aria-hidden"),
  });
  element.inert = true;
  element.setAttribute("inert", "");
  element.setAttribute("aria-hidden", "true");
}</code></pre>

<p>The <code>WeakMap</code> reference count is what keeps nested modals from corrupting DOM state. Suppose modal A marks <code>&lt;main&gt;</code> inert, then modal B opens on top of modal A and increments the reference count on the same siblings. When modal B closes, <code>releaseInert()</code> decrements the count to 1 and leaves <code>inert</code> and <code>aria-hidden</code> untouched. Only when the count drops to 0 does it restore the exact prior <code>element.inert</code> property, remove the <code>inert</code> attribute if it was not originally present, and restore or remove <code>aria-hidden</code>. Using a <code>WeakMap</code> also avoids leaking detached DOM nodes if an element unmounts while a modal is open.</p>
<p>In <code>hooks/useFocusTrap.ts</code>, <code>UseFocusTrapOptions</code> exposes this behavior behind a single opt-in flag, <code>inertBackground?: boolean</code>, wired directly to <code>useInertBackground(active &amp;&amp; inertBackground, containerRef)</code>. Both <code>components/Navbar.tsx</code> (for the mobile navigation drawer, paired with <code>returnFocusTo: triggerRef</code> and a dedicated 48px-minimum close button inside the drawer) and <code>components/CommandPalette.tsx</code> pass <code>inertBackground: true</code>. In <code>components/nav/PreferencesMenu.tsx</code>, PR #4334 also replaced a focusable full-viewport backdrop button with a non-focusable <code>&lt;div aria-hidden="true" /&gt;</code> so Tab moves straight from the Preferences trigger to the first control inside the panel.</p>

<h2>What axe-core tests for WCAG 2.2 AA</h2>
<p>Shipping overlay primitives is only half the work. The other half is keeping regressions from sneaking back in three months later when someone adds a new route, a new sticky banner, or a new clickable <code>&lt;div&gt;</code>.</p>
<p>Commit <code>f2d7648c</code> (PR #4281) unified our accessibility gate across three layers: static linting in ESLint, automated <code>axe-core</code> scans across every public route, and targeted Playwright keyboard checks for criteria that static DOM analysis cannot verify.</p>
<p>At the static layer, <code>eslint.config.mjs</code> enables all 34 recommended rules from <code>eslint-plugin-jsx-a11y</code> (<code>^6.10.2</code>) at error level across every <code>.js</code>, <code>.jsx</code>, <code>.ts</code>, and <code>.tsx</code> file. Turning those rules on across the whole repository was the reason PR #4281 touched 147 files: it surfaced dozens of interactive elements missing keyboard handlers, unlabelled controls, and dialog backdrops that had piled up in older components.</p>
<p>At the runtime layer, <code>__tests__/e2e/helpers/axe-audit.ts</code> runs <code>@axe-core/playwright</code> (<code>^4.14.1</code>) with a shared tag list:</p>

<pre><code class="language-typescript">export const WCAG_22_AA_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
] as const;</code></pre>

<p>The shared <code>auditAndAssert()</code> helper enforces zero tolerance for <code>moderate</code>, <code>serious</code>, or <code>critical</code> violations and throws immediately if any test tries to pass <code>disableRules</code>. In <code>__tests__/e2e/accessibility-registry.spec.ts</code>, the suite imports <code>PUBLIC_ROUTE_REGISTRY</code> directly and scans all 61 public routes at both 375px (phone) and 1440px (desktop) viewports with reduced motion enabled. Adding a new route to the registry automatically puts it into the 122-scan matrix.</p>
<p>There is an important catch with adding <code>wcag22aa</code> to an <code>axe-core</code> configuration, and it is easy to miss if you only read the tag name. According to Deque's <a href="https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md">axe-core rule descriptions</a>, the <code>wcag22aa</code> tag maps to exactly one rule: <code>target-size</code>, which checks <a href="https://www.w3.org/TR/WCAG22/#target-size-minimum">WCAG 2.2 SC 2.5.8 Target Size (Minimum)</a>. It does not check whether a fixed header hides a focused link, whether Escape closes one overlay at a time, or whether an open drawer leaves background links reachable to assistive technology.</p>

<h2>Testing WCAG 2.2 SC 2.4.11 with Shift+Tab in Playwright</h2>
<p><a href="https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum">WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum)</a> requires that when a user interface component receives keyboard focus, it is not completely hidden by author-created content such as a sticky header or floating banner. On a site with a fixed top navbar, the classic failure happens in reverse: tabbing down the page scrolls new links into view near the bottom of the viewport, safely clear of the header, while pressing Shift+Tab from the footer scrolls elements up until they tuck right underneath the navbar.</p>
<p>Because <code>axe-core</code> does not test reverse keyboard traversal, <code>__tests__/e2e/helpers/focus-not-obscured.ts</code> tests it directly with <code>shiftTabUnderNavbar()</code>:</p>

<pre><code class="language-typescript">export async function shiftTabUnderNavbar(
  page: Page,
  presses: number
): Promise&lt;{ checked: number; offenders: string[] }&gt; {
  await page.locator("footer").last().locator("a[href], button").last().focus();
  const offenders: string[] = [];
  let checked = 0;
  for (let i = 0; i &lt; presses; i++) {
    await page.keyboard.press("Shift+Tab");
    const result = await page.evaluate(() =&gt; {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return { kind: "skip" as const };
      const header = document.querySelector("body header");
      if (header?.contains(el)) return { kind: "navbar" as const };
      // Skip controls inside fixed or sticky containers and oversized regions.
      const navBottom = header?.getBoundingClientRect().bottom ?? 0;
      const rect = el.getBoundingClientRect();
      return rect.top &lt; navBottom - 1
        ? { kind: "under" as const, text: el.tagName.toLowerCase() }
        : { kind: "clear" as const };
    });
    if (result.kind === "navbar") break;
    if (result.kind === "skip") continue;
    checked++;
    if (result.kind === "under") offenders.push(result.text);
  }
  return { checked, offenders };
}</code></pre>

<p>The real helper in the repository also walks ancestor computed styles to skip elements inside <code>position: fixed</code> or <code>position: sticky</code> containers, skips zero-size elements and controls taller than the viewport space below the header, and formats each offender with its tag name, accessible label, and exact pixel coordinates. In the command palette, the same criterion showed up inside the scrollable results list, where keyboard arrow navigation could leave the active option clipped against the container edge until we added <code>scroll-py-2.5</code> alongside <code>scrollIntoView({ block: "nearest" })</code>.</p>

<h2>Where the boundary sits</h2>
<p>I do not claim that this setup makes the site accessible in every scenario, or that passing these checks proves conformance to WCAG 2.2 AA. Automated gates catch structural regressions fast: an unlabelled button fails <code>eslint-plugin-jsx-a11y</code> in the editor, a broken contrast pair or undersized target fails the 61-route <code>axe-core</code> matrix, a fixed-header focus collision fails <code>shiftTabUnderNavbar</code>, and a broken Escape sequence fails the overlay E2E specs in <code>__tests__/e2e/accessibility.spec.ts</code>.</p>
<p>Reading the page with an actual screen reader and testing with a keyboard still turns up things no script knows how to ask about, like whether an announcement is too noisy or whether a custom focus handoff feels disorienting. Keeping the overlay stack in three small hooks and wiring every known failure mode into CI frees up manual testing time for those judgment calls instead of re-checking whether Escape closes two menus at once.</p>
`.trim(),
};
