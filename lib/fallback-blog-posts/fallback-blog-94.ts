import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-94",
  slug: "modal-focus-trap-architecture-four-state-machines-in-react",
  title:
    "Modal focus trap architecture: four state machines behind useFocusTrap",
  dek: "Why a naive querySelectorAll focus trap breaks on nested dialogs, radio groups, hidden controls, and dialog handoffs, and how hooks/useFocusTrap.ts solves all four in 368 lines.",
  pillar: "accessibility-engineering",
  tags: "accessibility, focus-trap, react, wcag, wai-aria, keyboard-navigation, modal, vitest",
  published: true,
  reading_time_minutes: 14,
  hero_image_url: null,
  created_at: new Date("2026-12-26T04:00:00.000Z"),
  updated_at: new Date("2026-12-26T04:00:00.000Z"),
  body: `
<p>A thirty-line focus trap looks complete on the first dialog you ship. You query focusable elements inside a container, intercept <code>Tab</code> on the last element and <code>Shift+Tab</code> on the first, listen for <code>Escape</code>, and call <code>previousElement.focus()</code> on unmount. Then the real application arrives: a dialog opens inside a trapped arcade cabinet, a modal starts with a named radio group whose second option is checked, a touch dock stays mounted behind <code>aria-hidden</code>, and one dialog closes itself while opening the next in the same click handler.</p>
<p>Every one of those cases broke in production on <code>deruiter.dev</code>. Today <code>hooks/useFocusTrap.ts</code> is 368 lines long and serves 60 consumer modules on <code>main</code> (57 components and 3 hooks: <code>hooks/useFullscreen.ts</code>, <code>hooks/useHotkeys.ts</code>, and <code>hooks/useDismissibleLayer.ts</code>), backed by six Vitest contract suites. An earlier post in this pillar covered <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">the outer overlay stack (<code>useDismissibleLayer</code>, <code>useInertBackground</code>) and our 61-route WCAG 2.2 AA CI gate</a>. This post goes inside <code>hooks/useFocusTrap.ts</code> itself and walks through the four state machines that keep keyboard focus predictable once a modal is actually open.</p>

<h2>1. Innermost trap ownership and sibling Escape suppression (#2042)</h2>
<p>The first failure mode shows up as soon as two focus traps are active at the same time. In our arcade cabinets, the outer touch cabinet runs a focus trap while a game dialog or portaled Field Manual opens on top of it. Both traps attach a <code>keydown</code> listener to <code>window</code>. Without an ownership model, pressing <code>Tab</code> inside the inner dialog fires the outer cabinet listener too, which sees that focus sits outside or at the edge of the cabinet and yanks focus right back out of the dialog (defect <code>#2042</code>).</p>
<p>The second failure happens on <code>Escape</code>. According to the <a href="https://dom.spec.whatwg.org/#dom-event-stopimmediatepropagation">WHATWG DOM Living Standard for <code>Event.prototype.stopImmediatePropagation()</code></a>, calling <code>stopPropagation()</code> stops an event from reaching other DOM targets, while sibling listeners already registered on the same target still execute. Because both <code>useFocusTrap</code> and <code>hooks/useFullscreen.ts</code> listen on <code>window</code>, a single <code>Escape</code> press could dismiss the open dialog and exit pseudo-fullscreen on the same keypress, violating the predictable exit behavior described in <a href="https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html">W3C WCAG 2.2 Understanding SC 2.1.2 (No Keyboard Trap)</a> and the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/">W3C WAI-ARIA APG Dialog (Modal) Pattern</a>.</p>
<p><code>hooks/useFocusTrap.ts</code> solves both problems with a module-level active trap stack, a reference count, and immediate propagation stopping (lines 52 to 64, 103 to 138, and 195 to 206):</p>

<pre><code class="language-ts">// hooks/useFocusTrap.ts (lines 52-64, 103-138)
let activeFocusTrapCount = 0;

interface ActiveTrap {
  id: symbol;
  container: React.RefObject&lt;HTMLElement | null&gt;;
}
const trapStack: ActiveTrap[] = [];

function activeTrapOwner(): ActiveTrap | undefined {
  const focused =
    typeof document !== "undefined" ? document.activeElement : null;
  let owner: ActiveTrap | undefined;
  for (const trap of trapStack) {
    const el = trap.container.current;
    if (!el || !focused || !el.contains(focused)) continue;
    // A later trap nested inside the current owner is closer to the focus.
    if (!owner || owner.container.current?.contains(el)) owner = trap;
  }
  return owner ?? trapStack[trapStack.length - 1];
}

function keyboardOwner(): symbol | undefined {
  return activeTrapOwner()?.id;
}

export function getActiveFocusTrapContainer(): HTMLElement | null {
  return activeTrapOwner()?.container.current ?? null;
}

export function isAnyFocusTrapActive(): boolean {
  return activeFocusTrapCount &gt; 0;
}</code></pre>

<p>When a <code>keydown</code> event reaches <code>handleKeyDown</code>, line 193 checks <code>if (keyboardOwner() !== trapIdRef.current) return</code>. That single guard handles both DOM-nested dialogs and React portals cleanly. If focus sits inside a nested dialog, <code>owner.container.current?.contains(el)</code> picks the deeper container. If focus sits inside a dialog portaled to <code>document.body</code>, only the portaled container passes <code>el.contains(focused)</code>. If focus has not entered any trap yet, <code>activeTrapOwner()</code> falls back to the most recently activated trap at the top of <code>trapStack</code>. Meanwhile, <code>getActiveFocusTrapContainer()</code> exports the winning container so <code>useDismissibleLayer</code> knows which background layers to skip.</p>
<p>For <code>Escape</code>, lines 195 to 206 call <code>event.preventDefault()</code>, <code>event.stopImmediatePropagation()</code>, and <code>event.stopPropagation()</code> before running <code>onEscapeRef.current()</code>. Listener registration order on <code>window</code> still matters, though: if <code>useFullscreen</code> registered its listener before the dialog mounted, <code>useFullscreen</code> runs first before the dialog can call <code>stopImmediatePropagation()</code>. That is why <code>hooks/useFullscreen.ts</code> (lines 213 to 224) also checks <code>isAnyFocusTrapActive()</code> before exiting pseudo-fullscreen:</p>

<pre><code class="language-ts">// hooks/useFullscreen.ts (lines 213-224)
} else if (e.key === "Escape" &amp;&amp; isPseudoFullscreen) {
  if (isAnyFocusTrapActive()) return;
  e.preventDefault();
  void exitFullscreen();
}</code></pre>

<p>Two Vitest suites lock this contract down. <code>__tests__/focus-trap-hook.test.tsx</code> verifies baseline <code>Tab</code> wrapping, <code>Shift+Tab</code> wrapping, <code>Escape</code> dismissal, custom <code>onKeyDown</code> hooks, and safe teardown when <code>document</code> disappears before pending timers fire. <code>__tests__/focus-trap-nested-owner.test.tsx</code> reproduces defect <code>#2042</code> for both DOM-nested dialogs and dialogs created with <code>createPortal(..., document.body)</code> inside a trapped cabinet, confirming that the inner dialog owns <code>Tab</code> and <code>Shift+Tab</code> while focused and that the outer cabinet resumes owning <code>Tab</code> as soon as focus returns to the cabinet.</p>

<h2>2. Collapsing named radio groups to a single Tab stop (#2194)</h2>
<p>Radio buttons look like ordinary <code>&lt;input&gt;</code> elements in a DOM query, so a naive focus trap treats a group of three radios as three separate Tab stops. That contradicts how browsers and assistive technology actually navigate radio groups. Under the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/radio/">W3C WAI-ARIA APG Radio Group Pattern</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html">W3C WCAG 2.2 Understanding SC 2.4.3 (Focus Order)</a>, a named radio group is a single Tab stop: pressing <code>Tab</code> enters the checked radio (or the first radio if none is checked), arrow keys move within the group, and pressing <code>Tab</code> again leaves the group.</p>
<p>In production, our Study Director intro dialog opened with a named radio group whose second option (<code>Full study</code>) was checked by default. Because the trap believed the first radio in DOM order (<code>Short study</code>) was the first Tab stop, pressing <code>Shift+Tab</code> from <code>Full study</code> did not match <code>firstElement</code>, left <code>defaultPrevented</code> false, and let focus escape backward out of the dialog (defect <code>#2194</code>).</p>
<p><code>hooks/useFocusTrap.ts</code> fixes this with three small helpers (lines 66 to 101) wired directly into the wrap boundary check (lines 238 to 267):</p>

<pre><code class="language-ts">// hooks/useFocusTrap.ts (lines 66-101)
function radioGroup(el: Element | null): string | null {
  return el instanceof HTMLInputElement &amp;&amp; el.type === "radio" &amp;&amp; el.name
    ? el.name
    : null;
}

function collapseRadioGroups(elements: HTMLElement[]): HTMLElement[] {
  const stops = new Map&lt;string, HTMLElement&gt;();
  for (const el of elements) {
    const group = radioGroup(el);
    if (group === null) continue;
    const current = stops.get(group);
    if (
      !current ||
      ((el as HTMLInputElement).checked &amp;&amp;
        !(current as HTMLInputElement).checked)
    )
      stops.set(group, el);
  }
  return elements.filter((el) =&gt; {
    const group = radioGroup(el);
    return group === null || stops.get(group) === el;
  });
}

function isAtStop(current: HTMLElement | null, stop: HTMLElement): boolean {
  if (current === stop) return true;
  const group = radioGroup(stop);
  return group !== null &amp;&amp; radioGroup(current) === group;
}</code></pre>

<p><code>collapseRadioGroups()</code> preserves DOM order while reducing each named radio group to one representative element: the checked radio if one exists, or the first radio in the group otherwise. When the user presses <code>Shift+Tab</code> at <code>firstElement</code> or <code>Tab</code> at <code>lastElement</code>, <code>isAtStop()</code> checks both direct element equality and matching radio group names. Notice what the hook deliberately leaves alone: pressing <code>Tab</code> between two internal stops never calls <code>event.preventDefault()</code>, so the browser handles normal focus movement natively.</p>
<p><code>__tests__/focus-trap-radio-groups.test.tsx</code> covers all four cases for defect <code>#2194</code>: <code>Shift+Tab</code> from a checked later radio wraps to the last button, <code>Tab</code> from the last button lands on the checked radio rather than the first radio in DOM order, an unchecked group uses its first radio as the stop, and an internal <code>Tab</code> press leaves <code>event.defaultPrevented</code> false.</p>

<h2>3. Filtering hidden, inert, and unrendered controls (#2039)</h2>
<p>Static CSS selectors are necessary for finding candidate controls, and they are never enough on their own. In a responsive touch cabinet, a touch dock can stay mounted in the DOM behind <code>aria-hidden="true"</code> and <code>tabindex="-1"</code> while the user plays on a keyboard. Other modals keep collapsed branches behind <code>hidden</code>, <code>inert</code>, or CSS <code>visibility: hidden</code>. If any of those unreachable buttons lands at the start or end of the queried list, pressing <code>Tab</code> from the last visible control fails to match <code>lastElement</code> and falls through to the page behind the modal (defect <code>#2039</code>).</p>
<p><code>hooks/useFocusTrap.ts</code> pairs a focused CSS selector (lines 140 to 150) with a runtime visibility and reachability filter on every <code>Tab</code> press (lines 220 to 237):</p>

<pre><code class="language-ts">// hooks/useFocusTrap.ts (lines 140-150, 220-237)
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
  "audio[controls]",
  "video[controls]",
  '[contenteditable]:not([contenteditable="false"])',
].join(", ");

const tabbable = Array.from(
  container.querySelectorAll&lt;HTMLElement&gt;(FOCUSABLE_SELECTOR)
).filter(
  (el) =&gt;
    !el.hasAttribute("disabled") &amp;&amp;
    el.getAttribute("tabindex") !== "-1" &amp;&amp;
    !el.closest('[aria-hidden="true"], [inert], [hidden]') &amp;&amp;
    (typeof el.checkVisibility !== "function" ||
      el.checkVisibility({ visibilityProperty: true })) &amp;&amp;
    (el.offsetParent !== null ||
      typeof getClientEnv().VITEST !== "undefined" ||
      el.style.display !== "none")
);</code></pre>

<p>Each clause in that filter plugs a specific gap that CSS selectors miss. Checking <code>el.getAttribute("tabindex") !== "-1"</code> catches native buttons or links that matched <code>button:not([disabled])</code> or <code>a[href]</code> even though the author explicitly removed them from the Tab sequence with <code>tabIndex={-1}</code>. Checking <code>!el.closest('[aria-hidden="true"], [inert], [hidden]')</code> excludes descendants inside hidden or inert subtrees.</p>
<p>For CSS visibility, the hook calls <code>el.checkVisibility({ visibilityProperty: true })</code>. As defined in the <a href="https://drafts.csswg.org/cssom-view/#dom-element-checkvisibility">W3C CSSOM View Module for <code>Element.prototype.checkVisibility()</code></a> and documented on <a href="https://developer.mozilla.org/en-US/docs/Web/API/Element/checkVisibility">MDN <code>Element.checkVisibility()</code></a>, passing <code>visibilityProperty: true</code> checks both box generation (such as <code>display: none</code> or <code>content-visibility: hidden</code>) and computed CSS <code>visibility: hidden</code> or <code>collapse</code> without forcing callers to walk every ancestor with <code>getComputedStyle</code>. Guarding the call with <code>typeof el.checkVisibility !== "function"</code> keeps older engines and jsdom test runs from throwing.</p>
<p><code>__tests__/focus-trap-skips-hidden-controls.test.tsx</code> locks defect <code>#2039</code> in CI by mounting a cabinet with two real buttons followed by an <code>aria-hidden</code> dock button, a standalone <code>tabIndex={-1}</code> button, an <code>inert</code> wrapper, and a <code>hidden</code> wrapper, verifying that both <code>Tab</code> and <code>Shift+Tab</code> wrap strictly between the two real stops.</p>

<h2>4. Macrotask handoff, settled focus, and isolated initial focus (#1614)</h2>
<p>Focus restoration is where most hand-rolled traps quietly break on multi-step flows. The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/">W3C WAI-ARIA APG Dialog (Modal) Pattern</a> notes that closing a dialog should return focus to the invoking trigger unless the dialog action intentionally moves focus elsewhere or the trigger no longer exists. Three production flows on this site stress that rule:</p>
<ol>
  <li>A-to-B dialog handoff (defect <code>#1614</code>): Dialog A opens from a trigger button, then a button inside Dialog A closes A and opens Dialog B in the same click handler. When Dialog A unmounts, its focused button disappears, so Dialog B wakes up seeing <code>document.body</code> as <code>document.activeElement</code>. If Dialog B records <code>document.body</code>, closing B drops focus to the top of the page instead of returning to the original trigger.</li>
  <li>Trigger removal and intentional close targets: Sometimes the original trigger unmounted while the modal was open, so the caller supplies a <code>returnFocusTo</code> fallback ref. Other times the close handler intentionally moves focus to a canvas or playfield right as the dialog closes, and a blind restore callback would yank focus back to the old opener one tick later.</li>
  <li>Multi-step dialogs: A dialog changes steps and updates <code>initialFocusRef</code> from the first choice button to a <code>Done</code> button. If <code>initialFocusRef</code> lives in the main trap <code>useEffect</code> dependency array, changing steps tears down the trap, triggers focus restoration, and rebuilds the trap from scratch.</li>
</ol>
<p><code>hooks/useFocusTrap.ts</code> handles all three with a macrotask-scoped <code>handoffTarget</code>, a deferred <code>setTimeout(..., 0)</code> settled-focus check, and a separate <code>initialFocusRef</code> effect (lines 133 and 272 to 364):</p>

<pre><code class="language-ts">// hooks/useFocusTrap.ts (lines 133, 280-334)
let handoffTarget: HTMLElement | null = null;

// Inside the trap lifecycle useEffect:
if (typeof document !== "undefined") {
  const current = document.activeElement as HTMLElement | null;
  const usable =
    current &amp;&amp; current !== document.body &amp;&amp; current.isConnected;
  previousActiveElementRef.current =
    usable || !handoffTarget?.isConnected ? current : handoffTarget;
}

// Inside cleanup:
const recorded = previousActiveElementRef.current;
if (returnFocus &amp;&amp; (recorded || returnFocusToRef.current)) {
  if (recorded &amp;&amp; recorded !== document.body) {
    handoffTarget = recorded;
    setTimeout(() =&gt; {
      if (handoffTarget === recorded) handoffTarget = null;
    }, 0);
  }
  setTimeout(() =&gt; {
    if (typeof document === "undefined") return;
    const now = document.activeElement as HTMLElement | null;
    if (
      now &amp;&amp;
      now !== document.body &amp;&amp;
      now.isConnected &amp;&amp;
      !container?.contains(now)
    ) {
      return;
    }
    const usable =
      !!recorded &amp;&amp; recorded.isConnected &amp;&amp; recorded !== document.body;
    const target = usable
      ? recorded
      : (returnFocusToRef.current?.current ?? recorded);
    if (target &amp;&amp; typeof target.focus === "function") {
      target.focus();
    }
  }, 0);
}</code></pre>

<p>Trace what happens during an A-to-B handoff. Dialog A unmounts during commit, writes its saved trigger into <code>handoffTarget</code>, and schedules a <code>setTimeout(..., 0)</code> clear. In the same commit pass, Dialog B mounts, sees <code>document.activeElement === document.body</code>, and inherits <code>handoffTarget</code> into its own <code>previousActiveElementRef</code>. On the next macrotask, <code>handoffTarget</code> clears so a later unrelated modal never inherits a stale button, and Dialog A's deferred restoration sees that focus is already settled outside A's container (inside B), so it exits early without stealing focus from B. When Dialog B finally closes, it restores focus cleanly to the original trigger, or falls back to <code>returnFocusTo</code> if that trigger disconnected.</p>
<p>Separating initial focus into its own <code>useEffect</code> (lines 341 to 364) keeps step changes calm:</p>

<pre><code class="language-ts">// hooks/useFocusTrap.ts (lines 341-364)
useEffect(() =&gt; {
  if (!active) return;
  const timer = setTimeout(() =&gt; {
    const container = containerRef.current;
    if (!container || typeof document === "undefined") return;
    const current = document.activeElement;
    if (current &amp;&amp; current !== container &amp;&amp; container.contains(current)) {
      return;
    }
    const focusOptions = preventScroll ? { preventScroll: true } : undefined;
    if (initialFocusRef?.current) {
      initialFocusRef.current.focus(focusOptions);
    } else {
      const firstFocusable =
        container.querySelector&lt;HTMLElement&gt;(FOCUSABLE_SELECTOR);
      if (firstFocusable) {
        firstFocusable.focus(focusOptions);
      } else {
        container.focus(focusOptions);
      }
    }
  }, 50);
  return () =&gt; clearTimeout(timer);
}, [active, initialFocusRef, preventScroll]);</code></pre>

<p>Notice the guard on line 347: <code>if (current &amp;&amp; current !== container &amp;&amp; container.contains(current)) return</code>. If the user or a subcomponent already placed focus on a control inside the container before the 50 ms timer fires, the hook leaves it alone. If the old focused control unmounted during a step transition, focus fell out to <code>document.body</code>, so the timer moves focus to the new <code>initialFocusRef</code> without tearing down the trap.</p>
<p>Two contract suites verify these transitions. <code>__tests__/focus-trap-nested-dialogs.test.tsx</code> tests defect <code>#1614</code> across A-to-B handoff, trigger removal with <code>returnFocusTo</code> fallback, and stacked dialogs where closing the inner dialog leaves the outer trap active. <code>__tests__/focus-trap-settled-focus.test.tsx</code> tests all four settled-focus behaviors: keeping focus already placed inside a newly opened dialog, moving focus to a new <code>initialFocusRef</code> when the old button unmounts, preserving focus placed immediately after a step change, and never clobbering focus moved intentionally outside the closing dialog.</p>

<h2>Trade-offs and when native <code>&lt;dialog&gt;.showModal()</code> is enough</h2>
<p>None of these four state machines is free, and four real trade-offs are worth weighing before copying this pattern into another codebase.</p>
<p>First, the 50 ms initial-focus timer in lines 343 to 362 is a pragmatic compromise for animated drawers and portals that mount controls right after activation. The downside is a 50 ms window where a fast keyboard user can press a key before initial focus lands, and tests have to advance fake timers past 50 ms. The settled-focus guard on line 347 prevents the timer from overriding a user who already focused a control inside the dialog during that window, though a purely synchronous container without mount transitions would not need a delay at all.</p>
<p>Second, <code>trapStack</code>, <code>activeFocusTrapCount</code>, and <code>handoffTarget</code> are module-level singletons. In a single-document Next.js browser app that works well because every active overlay shares one keyboard and one <code>document.activeElement</code>. In a multi-document environment such as an embedded <code>&lt;iframe&gt;</code> sharing a bundle, a popout window, or parallel React roots running in the same jsdom process without cleanup between tests, module-level singletons can bleed state across trees. If you need multi-document isolation, scope the stack and handoff pointer to a <code>WeakMap&lt;Document, TrapRegistry&gt;</code> keyed by <code>container.ownerDocument</code>.</p>
<p>Third, jsdom does not implement layout geometry or <code>Element.prototype.checkVisibility()</code>. In <code>hooks/useFocusTrap.ts</code> lines 232 to 236, the filter guards <code>typeof el.checkVisibility !== "function"</code> and falls back to <code>el.offsetParent !== null || typeof getClientEnv().VITEST !== "undefined" || el.style.display !== "none"</code>. That keeps Vitest suites green without mocking layout on every element, and it also means unit tests only exercise attribute-based hiding (<code>aria-hidden</code>, <code>inert</code>, <code>hidden</code>, <code>tabindex="-1"</code>, inline <code>style.display</code>), while CSS-computed <code>visibility: hidden</code> or <code>display: none</code> from external stylesheets must still be verified in a real browser like Playwright.</p>
<p>Fourth, you do not always need a custom focus trap. On <code>deruiter.dev</code>, standard modals built on <code>components/ui/ModalContainer.tsx</code> use a native <code>&lt;dialog&gt;</code> opened with <code>dialog.showModal()</code>, which promotes the modal to the browser top layer and marks the rest of the document inert natively. When a surface is a straightforward modal dialog with no outer trapped cabinet, no custom pseudo-fullscreen Escape coordination, and no bespoke animated drawer container, native <code>&lt;dialog&gt;.showModal()</code> removes most of this code from your maintenance budget. Reach for a custom hook like <code>useFocusTrap</code> only when your interface genuinely has non-dialog trapped regions, nested or portaled overlays, radio-group boundaries, or multi-dialog handoffs that you are willing to pin down with contract tests.</p>
`.trim(),
};
