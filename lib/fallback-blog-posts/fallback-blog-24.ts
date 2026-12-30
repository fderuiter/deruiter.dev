import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-24",
  slug: "wcag-2-2-overlay-stack-and-ci-gate",
  title:
    "Building a Zero-Dependency WCAG 2.2 Overlay Stack and Multi-Layer Accessibility CI Gate",
  dek: "How to coordinate LIFO Escape dismissal, native popover light-dismiss, and reference-counted inert backgrounds without a headless UI library, plus the 61-route WCAG 2.2 AA CI gate that catches what axe-core misses.",
  pillar: "accessibility-engineering",
  tags: "accessibility, wcag-2-2, playwright, axe-core, inert, focus-trap, eslint, keyboard-navigation",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-17T17:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:50:00.000Z"),
  body: `
<p>Interactive web applications break keyboard and screen reader accessibility most often where overlays overlap: a tooltip opens inside a dropdown menu, a modal opens over a navigation drawer, or a fixed header hides focused links during reverse tabbing. Coordinating Escape dismissal through a single last-in-first-out stack, isolating modal backgrounds with reference-counted inert subtrees, and backing those primitives with a three-layer WCAG 2.2 AA continuous integration gate solves both halves of the problem without pulling in a third-party headless UI framework.</p>

<p>On this site, the global navigation bar alone can open a desktop dropdown menu, a preferences panel, a mobile navigation drawer, anchored tooltips, and a command palette. For a long time, each surface registered its own keyboard listener and implemented its own focus restoration logic. In isolation, every component appeared tidy. Together, they collided constantly. Pressing Escape while a tooltip sat open inside the preferences menu dismissed both the tooltip and the menu in one keystroke. Opening the command palette or mobile drawer left background landmarks exposed to screen reader browse mode behind the backdrop. Meanwhile, automated checks covered only a small sample of routes and never tested whether a fixed top header obscured focused links.</p>

<p>I chose to fix the overlay layer with three small, zero-dependency primitives rather than adopting an external headless UI library. Keeping the coordination logic compact means any engineer can read the entire dismissal, focus-trap, and inert-isolation lifecycle end to end in five minutes and reason directly about browser event ordering.</p>

<h2>One last-in-first-out Escape stack across every overlay</h2>

<p>Stacked Escape bugs stem from how browser DOM event propagation works. Stopping propagation inside a document-level keyboard listener prevents the event from bubbling higher, yet it does nothing to stop sibling listeners already attached to the same document target. When a dropdown menu and an anchored tooltip inside it both attach independent keydown listeners to the document, a single Escape keypress invokes both handlers in registration order.</p>

<p>Replacing per-component listeners with a single shared last-in-first-out layer stack eliminates that collision. One document-level keydown listener attaches when the first overlay opens and detaches cleanly once the stack empties. When the user presses Escape, the coordinator walks the stack from the topmost layer downward and dismisses only the first eligible surface, immediately halting further handling and returning keyboard focus to the control that opened that layer.</p>

<p>Three edge cases separate a dependable overlay coordinator from a brittle one:</p>

<ul>
  <li>Inert subtree skipping ensures that if a background menu sits behind an open modal that marked the surrounding page inert, Escape skips the hidden menu instead of silently dismissing something the user cannot see or interact with.</li>
  <li>Focus-trap scoping queries whether an active modal focus trap currently owns the keyboard. Any dismissible layer registered outside that active trap container is ignored so Escape stays strictly scoped to the foreground dialog or drawer.</li>
  <li>Native Popover API coordination handles browsers that light-dismiss native popover elements before JavaScript document listeners run, firing a close toggle event in the same event turn. When a native tooltip closes via browser light-dismiss, it signals the coordinator for the remainder of that microtask turn so the same Escape press stops right there instead of also collapsing the menu underneath. Programmatic close calls set a guard flag so intentional state updates never trip that light-dismiss signal accidentally.</li>
</ul>

<h2>Reference-counted inert backgrounds for nested modals</h2>

<p>Trapping the Tab key inside a modal dialog only constrains sequential keyboard tabbing. It still allows screen reader virtual cursors, browse-mode navigation, and pointer hit-testing to reach controls behind the backdrop. The <a href="https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees">WHATWG HTML Standard for inert subtrees</a> defines the proper isolation boundary: marking a subtree inert blocks pointer events, keyboard focus, text selection, and assistive technology exposure simultaneously, matching what native modal dialog elements provide automatically.</p>

<p>When an overlay cannot be a native modal dialog, such as an animated mobile navigation drawer or a custom command palette, the isolation layer walks upward from the active overlay container to the document body and marks every non-ancestor sibling both inert and hidden from assistive technology. The subtle trap is nested overlays. If modal A marks the main content area inert and modal B opens on top of modal A, naive cleanup would strip the inert attribute as soon as modal B closes, leaving the background exposed while modal A is still open.</p>

<p>Tracking each affected DOM node in a weak object map with an integer reference count prevents that state corruption. Each active modal increments the count on its background siblings and records their original inert and aria-hidden attributes only on the first acquisition. Closing a nested modal decrements the counter and leaves DOM attributes intact while the count stays above zero. Only when the final modal releases the node does the coordinator restore the exact prior DOM state. Using a weak map also guarantees that detached elements are garbage-collected cleanly if a background node unmounts while a modal is open.</p>

<p>Small structural details matter just as much as the primitives. Replacing a focusable full-viewport backdrop button inside a preferences panel with a non-focusable hidden backdrop ensures Tab moves directly from the trigger button to the first interactive control inside the panel, while mobile drawers pair inert background isolation with a generous touch-sized close control and guaranteed focus return.</p>

<h2>What automated WCAG 2.2 AA scans catch and what they miss</h2>

<p>Shipping sound overlay primitives is only half of accessibility engineering. Keeping regressions out three months later requires enforcing structural invariants continuously across three layers: editor-level static linting, full-route runtime audits, and targeted keyboard traversal tests.</p>

<p>At the static layer, enabling all 34 recommended JSX accessibility rules at error level across every source file catches missing keyboard handlers, unlabeled controls, and improper interactive markup before code even leaves a developer's machine. Turning those rules on repository-wide initially surfaced dozens of legacy controls across more than a hundred files, proving how easily quiet accessibility debt accumulates without static enforcement.</p>

<p>At the runtime layer, an automated Playwright and axe-core suite reads directly from the site's central public route registry and audits all 61 public routes at both 375px mobile and 1440px desktop viewports with reduced motion enabled. Every new route added to the registry enters that 122-scan matrix automatically, with zero tolerance for moderate, serious, or critical findings and an explicit block against disabling individual rules per test.</p>

<p>There is a critical gap that teams often miss when enabling the WCAG 2.2 AA tag in axe-core. According to Deque's <a href="https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md">axe-core rule descriptions</a>, the WCAG 2.2 AA tag currently maps to a single automated rule checking <a href="https://www.w3.org/TR/WCAG22/#target-size-minimum">WCAG 2.2 SC 2.5.8 Target Size (Minimum)</a>. It does not check whether a sticky header covers a focused link, whether Escape closes one overlay at a time, or whether an open drawer properly isolates background landmarks.</p>

<h2>Testing Focus Not Obscured with reverse keyboard traversal</h2>

<p><a href="https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum">WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum)</a> requires that when an interactive element receives keyboard focus, author-created content such as a fixed header or floating banner does not hide it completely. On sites with a fixed top navigation bar, forward tabbing rarely reveals the bug because new links scroll into view near the bottom of the viewport, well clear of the header. The failure appears in reverse: pressing Shift+Tab upward from the footer pulls focused links toward the top of the viewport until they slide right underneath the fixed header.</p>

<p>Because static DOM scanners cannot verify scroll-position geometry during reverse traversal, a dedicated browser test focuses the last interactive element in the footer and steps backward with Shift+Tab across the page. On every step, it compares the active element's top boundary against the bottom edge of the fixed header, skipping controls that legitimately live inside fixed or sticky containers, zero-size elements, and oversized regions taller than the available viewport. Any control tucked under the header fails the test with its tag name, accessible label, and exact pixel coordinates. A similar check caught active options clipping against scroll edges inside the command palette results list until vertical scroll padding was paired with nearest-block scroll alignment.</p>

<h2>Where automated gates stop and human testing starts</h2>

<p>Passing these three layers does not prove universal accessibility or complete conformance to WCAG 2.2 AA. Automated gates excel at catching repeatable structural regressions quickly: an unlabeled button fails static linting, a contrast regression or undersized touch target fails the 61-route runtime matrix, a fixed-header focus collision fails reverse Shift+Tab checks, and a broken Escape chain fails overlay integration tests.</p>

<p>Navigating the live site with a real screen reader and keyboard still uncovers issues no script knows how to judge, such as verbose announcements or disorienting focus handoffs. Keeping overlay coordination in three compact primitives and wiring every known mechanical failure mode into CI frees manual testing time for those human judgment calls.</p>

<p>For related accessibility architecture notes across this site, read <a href="/blog/modal-focus-trap-architecture-four-state-machines-in-react">Modal Focus Trap Architecture</a>, <a href="/blog/keyboard-shortcut-isolation-boundaries-and-aria-command-palette-architecture">Keyboard Shortcut Isolation Boundaries and ARIA Command Palettes</a>, <a href="/blog/status-region-post-commit-form-focus-and-wcag-live-regions">Status Regions and WCAG Live Regions</a>, and <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">Keyboard and SVG Accessibility in Interactive Web Tools</a>.</p>
`.trim(),
};
