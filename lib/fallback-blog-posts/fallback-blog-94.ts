import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-94",
  slug: "modal-focus-trap-architecture-four-state-machines-in-react",
  title:
    "Modal Focus Trap Architecture: Four State Machines for Accessible React Dialogs",
  dek: "Why a naive focus trap breaks on nested dialogs, named radio groups, hidden controls, and dialog handoffs, and the four state machines that keep keyboard focus predictable in React.",
  pillar: "accessibility-engineering",
  tags: "accessibility, focus-trap, react, wcag, wai-aria, keyboard-navigation, modal, vitest",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-26T04:00:00.000Z"),
  updated_at: new Date("2026-12-31T16:50:00.000Z"),
  body: `
<p>A thirty-line focus trap looks complete on the first dialog you ship. You query focusable elements inside a container, intercept Tab on the last element and Shift+Tab on the first, listen for Escape, and restore focus to the previous element on unmount. Then real application complexity arrives: a dialog opens inside a trapped arcade cabinet, a modal starts with a named radio group whose second option is checked, a touch dock stays mounted behind an aria-hidden wrapper, and one dialog closes itself while opening the next in the same click handler.</p>

<p>Every one of those cases broke in production on this site before our shared React focus-trap hook grew to serve 60 consumer modules (57 components and 3 coordinating hooks for fullscreen, hotkeys, and dismissible layers), backed by six dedicated contract test suites. An earlier post in this pillar covered <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">the outer overlay stack and our 61-route WCAG 2.2 AA CI gate</a>. This post looks inside the focus trap itself and breaks down the four state machines that keep keyboard focus predictable once a modal or trapped region is open.</p>

<table>
  <thead>
    <tr>
      <th>State machine</th>
      <th>Production failure mode</th>
      <th>Core invariant</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1. Active trap stack and Escape suppression</td>
      <td>Outer trapped container yanks Tab out of a nested or portaled dialog, or Escape dismisses both a dialog and pseudo-fullscreen at once.</td>
      <td>Only the deepest container enclosing the active element owns keyboard events, and Escape stops sibling window listeners immediately.</td>
    </tr>
    <tr>
      <td>2. Radio-group Tab-stop collapsing</td>
      <td>Shift+Tab from a checked later radio misses the wrap boundary and escapes backward out of the modal.</td>
      <td>Each named radio group collapses to one representative Tab stop (checked radio, or first radio if none is checked).</td>
    </tr>
    <tr>
      <td>3. Runtime visibility and reachability filter</td>
      <td>Mounted aria-hidden, inert, hidden, or visually collapsed controls sit at the wrap boundary and let Tab escape to the page behind.</td>
      <td>Every Tab press filters candidate controls against disabled, tabindex, ancestor hiding attributes, and live CSS visibility.</td>
    </tr>
    <tr>
      <td>4. Macrotask handoff and settled focus</td>
      <td>Closing Dialog A to open Dialog B records document.body as the opener, or multi-step updates tear down and rebuild the trap.</td>
      <td>Closing traps hand off their saved trigger for one macrotask, skip restoration if focus settled outside, and isolate initial focus in its own effect.</td>
    </tr>
  </tbody>
</table>

<h2>1. Innermost trap ownership and sibling Escape suppression</h2>

<p>The first failure mode appears as soon as two focus traps are active at the same time. Inside <a href="/arcade">the Arcade</a>, an outer touch cabinet runs a focus trap while a game dialog or portaled Field Manual opens on top of it. Both traps attach a keydown listener to the window. Without an ownership model, pressing Tab inside the inner dialog fires the outer cabinet listener too, which sees that focus sits outside or at the edge of the cabinet and yanks focus right back out of the dialog.</p>

<p>A second failure happens on Escape. According to the <a href="https://dom.spec.whatwg.org/#dom-event-stopimmediatepropagation">WHATWG DOM Living Standard for stopImmediatePropagation()</a>, stopping ordinary propagation prevents an event from reaching other DOM targets, while sibling listeners already registered on the same target still execute. Because both the focus trap and the fullscreen controller listen on the window, a single Escape press could dismiss the open dialog and exit pseudo-fullscreen on the same keypress, violating the predictable exit behavior described in <a href="https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html">W3C WCAG 2.2 Understanding SC 2.1.2 (No Keyboard Trap)</a> and the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/">W3C WAI-ARIA APG Dialog (Modal) Pattern</a>.</p>

<p>The focus trap solves both problems with a shared active trap stack, a reference count, and immediate propagation stopping. On every keydown event, the trap resolves the single active owner by walking the stack: if the currently focused element sits inside a trap container, the deepest enclosing container wins. That handles both DOM-nested dialogs and dialogs portaled to the document body cleanly. If focus has not entered any trap yet, ownership falls back to the most recently activated trap at the top of the stack. Only the winning trap handles Tab or Escape, and the active container query also tells the dismissible-layer stack which background layers to skip.</p>

<p>On Escape, the winning trap prevents default behavior, stops immediate propagation, and stops bubbling before invoking its close callback. Listener registration order on the window still matters, though: if the fullscreen controller registered its window listener before the dialog mounted, it runs first before the dialog can stop immediate propagation. Checking the active trap reference count inside the fullscreen Escape handler closes that ordering gap completely.</p>

<h2>2. Collapsing named radio groups to a single Tab stop</h2>

<p>Radio buttons look like ordinary input elements in a DOM query, so a naive focus trap treats a group of three radios as three separate Tab stops. That contradicts how browsers and assistive technology actually navigate radio groups. Under the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/radio/">W3C WAI-ARIA APG Radio Group Pattern</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html">W3C WCAG 2.2 Understanding SC 2.4.3 (Focus Order)</a>, a named radio group is a single Tab stop: pressing Tab enters the checked radio (or the first radio if none is checked), arrow keys move within the group, and pressing Tab again leaves the group.</p>

<p>In production, an intro dialog opened with a named radio group whose second option was checked by default. Because the trap believed the first radio in DOM order was the first Tab stop, pressing Shift+Tab from the checked second radio failed to match the start boundary, left default behavior unprevented, and let focus escape backward out of the dialog.</p>

<p>Collapsing named radio groups during wrap calculation fixes this cleanly while preserving DOM order. Each named radio group reduces to one representative element: the checked radio if one exists, or the first radio in the group otherwise. When checking whether focus sits at the first or last stop, the boundary comparator matches either direct element equality or a shared radio group name. Just as importantly, pressing Tab between two internal stops never prevents default behavior, letting the browser handle ordinary internal focus movement natively.</p>

<h2>3. Filtering hidden, inert, and unrendered controls</h2>

<p>Static CSS selectors are necessary for finding candidate controls, and they are never enough on their own. In a responsive touch cabinet, a touch dock can stay mounted in the DOM behind aria-hidden and a negative tabindex while the player uses a keyboard. Other modals keep collapsed branches behind hidden, inert, or CSS visibility rules. If any of those unreachable controls lands at the start or end of the queried list, pressing Tab from the last visible control fails to match the wrap boundary and falls through to the page behind the modal.</p>

<p>Pairing a baseline focusable selector (links with href, enabled form controls, non-negative tabindex elements, media controls, and editable regions) with a runtime reachability filter on every Tab press closes each gap CSS selectors miss:</p>

<ul>
  <li>Explicit attribute checks reject disabled controls and native buttons or links removed from the Tab sequence with a negative tabindex.</li>
  <li>Ancestor checks exclude any descendant nested inside an aria-hidden, inert, or hidden subtree.</li>
  <li>Live CSS visibility checks call the browser's visibility inspection API with the visibility-property option enabled, following the <a href="https://drafts.csswg.org/cssom-view/#dom-element-checkvisibility">W3C CSSOM View Module for Element.prototype.checkVisibility()</a> and <a href="https://developer.mozilla.org/en-US/docs/Web/API/Element/checkVisibility">MDN Element.checkVisibility()</a>. That single call checks both box generation (such as display none or content-visibility hidden) and computed CSS visibility hidden or collapse without walking every ancestor with computed-style lookups, while guarding feature detection so older engines and jsdom tests never throw.</li>
</ul>

<h2>4. Macrotask handoff, settled focus, and isolated initial focus</h2>

<p>Focus restoration is where most hand-rolled traps quietly break on multi-step flows. The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/">W3C WAI-ARIA APG Dialog (Modal) Pattern</a> notes that closing a dialog should return focus to the invoking trigger unless the dialog action intentionally moves focus elsewhere or the trigger no longer exists. Three production flows stress that rule:</p>

<ol>
  <li>A-to-B dialog handoff: Dialog A opens from a trigger button, then a button inside Dialog A closes A and opens Dialog B in the same click handler. When Dialog A unmounts, its focused button disappears, so Dialog B wakes up seeing document.body as the active element. If Dialog B records document.body, closing B drops focus to the top of the page instead of returning to the original trigger.</li>
  <li>Trigger removal and intentional close targets: Sometimes the original trigger unmounted while the modal was open, requiring an explicit fallback focus target. Other times the close handler intentionally moves focus to a canvas or playfield right as the dialog closes, and a blind restore callback would yank focus back to the old opener one tick later.</li>
  <li>Multi-step dialogs: A dialog advances steps and updates its initial focus target from a choice button to a completion button. If that initial focus reference lives inside the main trap lifecycle effect, changing steps tears down the trap, triggers focus restoration, and rebuilds the trap from scratch.</li>
</ol>

<p>A macrotask-scoped handoff pointer, a deferred settled-focus check, and a separate initial-focus effect resolve all three. Trace an A-to-B handoff: Dialog A unmounts during commit, stores its saved trigger in the handoff pointer, and schedules a zero-delay timer to clear that pointer. In the same commit pass, Dialog B mounts, sees that the active element is document.body, and inherits the saved trigger from the handoff pointer. On the next macrotask, the handoff pointer clears so an unrelated later modal never inherits a stale button, and Dialog A's deferred restoration sees that focus is already settled outside A's container (inside B), so it exits without stealing focus. When Dialog B eventually closes, it restores focus cleanly to the original trigger, or falls back to the caller-supplied target if the original trigger disconnected.</p>

<p>Isolating initial focus into its own effect keeps multi-step transitions calm. After a short 50 ms mount timer, the effect checks whether focus already sits on a control inside the container. If the user or a subcomponent already placed focus inside the dialog, the timer leaves it alone. If the previously focused control unmounted during a step change and focus fell out to document.body, the timer moves focus to the new initial target without tearing down the trap.</p>

<h2>Trade-offs and when native showModal() is enough</h2>

<p>None of these four state machines is free, and four real trade-offs are worth weighing before adopting a custom focus trap in another codebase:</p>

<ul>
  <li>The 50 ms initial-focus timer is a pragmatic compromise for animated drawers and portals that mount controls right after activation. The downside is a 50 ms window where a fast keyboard user can press a key before initial focus lands, and unit tests must advance fake timers past 50 ms. The settled-focus guard prevents the timer from overriding a user who already focused a control during that window, though a purely synchronous container without mount transitions needs no delay at all.</li>
  <li>Module-level state for the active trap stack, reference count, and handoff pointer works well in a single-document browser app because every active overlay shares one keyboard and one active element. In a multi-document environment such as embedded iframes sharing a bundle, popout windows, or parallel roots in a test process without teardown isolation, singletons can bleed state across trees. Multi-document apps should key the trap registry per owner document in a WeakMap.</li>
  <li>Headless DOM test environments like jsdom do not implement layout geometry or CSS visibility inspection. Feature-detecting the visibility API and falling back to offset-parent and inline style checks keeps unit suites green without mocking layout on every element, and it also means unit tests only exercise attribute-based hiding (aria-hidden, inert, hidden, negative tabindex, inline display), while external stylesheet visibility rules must still be verified in a real browser via Playwright.</li>
  <li>You do not always need a custom focus trap. Standard modals on this site use a native HTML dialog element opened with showModal(), which promotes the modal to the browser top layer and marks the rest of the document inert natively. When a surface is a straightforward modal dialog with no outer trapped cabinet, no custom pseudo-fullscreen Escape coordination, and no bespoke animated drawer container, native showModal() removes almost all of this state-machine code from your maintenance budget.</li>
</ul>

<p>Reach for a custom focus trap only when your interface genuinely has non-dialog trapped regions, nested or portaled overlays, radio-group wrap boundaries, or multi-dialog handoffs that you are willing to pin down with automated contract tests.</p>

<h2>Primary standards and references</h2>

<ul>
  <li><a href="https://dom.spec.whatwg.org/#dom-event-stopimmediatepropagation">WHATWG DOM Living Standard: Event.prototype.stopImmediatePropagation()</a> (defines why sibling listeners on the same target still fire under ordinary stopPropagation).</li>
  <li><a href="https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html">W3C WCAG 2.2: Understanding SC 2.1.2 (No Keyboard Trap)</a> (normative exit predictability and Escape behavior for trapped interactive regions).</li>
  <li><a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html">W3C WCAG 2.2: Understanding SC 2.4.3 (Focus Order)</a> (meaningful sequential keyboard focus navigation).</li>
  <li><a href="https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/">W3C WAI-ARIA Authoring Practices Guide: Dialog (Modal) Pattern</a> (modal Tab containment, Escape dismissal, and focus restoration rules).</li>
  <li><a href="https://www.w3.org/WAI/ARIA/apg/patterns/radio/">W3C WAI-ARIA Authoring Practices Guide: Radio Group Pattern</a> (single Tab-stop semantics for named radio groups).</li>
  <li><a href="https://drafts.csswg.org/cssom-view/#dom-element-checkvisibility">W3C CSSOM View Module: Element.prototype.checkVisibility()</a> and <a href="https://developer.mozilla.org/en-US/docs/Web/API/Element/checkVisibility">MDN Element.checkVisibility()</a> (box-generation and computed CSS visibility checks).</li>
</ul>
`.trim(),
};
