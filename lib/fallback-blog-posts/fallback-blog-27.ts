import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-27",
  slug: "keyboard-and-svg-accessibility-in-interactive-web-tools",
  title:
    "Keeping keyboard focus intact across interactive SVGs, filtered grids, and directional canvases",
  dek: "How I handle 1:1 responsive SVG column lineage, render-time roving tabindex clamping in filtered tables, and shared single-pointer directional controls using W3C patterns.",
  pillar: "accessibility-engineering",
  tags: "accessibility, svg, keyboard-navigation, roving-tabindex, wcag-2-2, aria-grid, typescript",
  published: true,
  reading_time_minutes: 9,
  hero_image_url: null,
  created_at: new Date("2026-12-17T20:00:00.000Z"),
  updated_at: new Date("2026-12-17T20:00:00.000Z"),
  body: `
<p>Standard HTML forms come with keyboard focus, click targets, and accessible names built in. Custom data tools do not. On this site, three interactive surfaces kept breaking in predictable ways when I tested them with a keyboard or a narrow phone screen: an SVG column lineage graph whose labels clipped and failed accessible-name checks, a filtered review table that lost its only tab stop when the row count shrank, and four drag-driven canvases that left keyboard and single-pointer users stuck.</p>
<p>Each of those failures came down to the same underlying mistake: treating keyboard navigation and pointer alternatives as an afterthought bolted onto a mouse layout. Fixing them meant writing three small, testable primitives grounded directly in W3C specifications, then keeping the geometry and the focus model derived from the same state.</p>

<h2>Interactive SVG column lineage at 1:1 scale</h2>
<p>The governance workspace at <a href="/platform/governance">/platform/governance</a> renders a staged column lineage graph in <code>components/platform/LineageView.tsx</code>. Nodes span nine pipeline stages from collected fields through SDTM, ADaM, medallion layers, metrics, measures, and reports. When I first drew that graph inside a fixed-width SVG <code>viewBox</code>, mobile viewports scaled the entire diagram down until 10px text shrank to unreadable specks.</p>
<p>The fix starts with measuring the real container width through <code>useResizeObserver</code> and deriving both the layout and the default presentation mode from that measurement:</p>

<pre><code class="language-typescript">const handleResize = useCallback((entry: ResizeObserverEntry) =&gt; {
  const measured = Math.floor(entry.contentRect.width);
  if (measured &gt; 0) {
    setContainerWidth(measured);
  }
}, []);

const workspaceContainerRef = useResizeObserver&lt;HTMLDivElement&gt;(handleResize);

const isNarrowViewport = containerWidth &lt; NARROW_BREAKPOINT;
const viewMode: ViewMode =
  userViewMode ?? (isNarrowViewport ? "list" : "graph");</code></pre>

<p>When the container drops below <code>NARROW_BREAKPOINT</code> (640px), the component defaults to a synchronized HTML <code>&lt;table&gt;</code> list view backed by the exact same <code>displayedNodes</code> array, while still letting a reader switch back to the graph with the toggle buttons. When the graph is active, <code>layout</code> sets <code>svgWidth = containerWidth</code> and packs active stages into horizontal bands sized around <code>TARGET_COLUMN_WIDTH</code> (168px). Because the SVG coordinate space matches the container pixel width 1:1, text stays crisp at 10px and 10.5px on every screen size instead of scaling down.</p>
<p>Keeping text at 1:1 scale creates a second problem: long column identifiers like <code>silver.edc_visit.visit_date</code> can spill past the right edge of a narrow node rectangle. Truncating strings in JavaScript requires guessing character widths across fonts, so <code>LineageView.tsx</code> emits one <code>&lt;clipPath&gt;</code> per stage column inside <code>&lt;defs&gt;</code> with width <code>Math.max(0, column.nodeWidth - 12)</code> and wraps each node's <code>&lt;text&gt;</code> elements in <code>&lt;g clipPath={\`url(#\${columnClipId})\`}&gt;</code>. The full text stays intact in the DOM for assistive technology and copy-paste while visual overflow stays clipped inside the card.</p>

<h3>SVG roles, keyboard traversal, and WCAG 2.5.3 Label in Name</h3>
<p>The <a href="https://www.w3.org/TR/svg-aam-1.0/">SVG Accessibility API Mappings (SVG-AAM)</a> specification defines how browsers expose SVG elements, <code>&lt;title&gt;</code>, and <code>&lt;desc&gt;</code> nodes to platform accessibility trees, and the <a href="https://www.w3.org/TR/graphics-aria-1.0/">WAI-ARIA Graphics Module</a> covers semantic structure for vector diagrams. In <code>LineageView.tsx</code>, the root <code>&lt;svg&gt;</code> carries <code>role="group"</code> linked via <code>aria-labelledby</code> and <code>aria-describedby</code> to its <code>&lt;title&gt;</code> and <code>&lt;desc&gt;</code>. Decorative headers, column dividers, and connecting cubic Bezier paths live inside <code>&lt;g aria-hidden="true"&gt;</code> groups so screen readers skip visual scaffolding and land straight on the interactive nodes.</p>
<p>Each lineage node renders as a focusable <code>&lt;g role="button"&gt;</code> participating in a roving tabindex controlled by <code>effectiveFocusedId</code>. If filtering hides the previously focused node, <code>effectiveFocusedId</code> falls back during render to <code>displayedNodes[0]?.id ?? null</code>. Pressing <code>ArrowDown</code> and <code>ArrowUp</code> steps through rows and wraps into adjacent stage columns; <code>ArrowRight</code> and <code>ArrowLeft</code> jump across columns while clamping the row index to the target column's length; <code>Home</code> and <code>End</code> jump to the first and last visible nodes; and <code>Enter</code> or <code>Space</code> selects the node to open its downstream impact panel.</p>
<p>One subtle failure caught me during automated testing. <a href="https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html">Understanding Success Criterion 2.5.3: Label in Name</a> requires that when an interactive control shows visible text, that exact visible text appears inside its accessible name. Voice-control users rely on this so saying the visible label activates the control. Inside an SVG node, sibling <code>&lt;text&gt;</code> elements are concatenated by tools like <code>axe-core</code> without inserting whitespace between them, so putting stage names before the node ID in <code>aria-label</code> or omitting a trailing space on the first <code>&lt;text&gt;</code> node triggers <code>label-content-name-mismatch</code>.</p>
<p>In <code>LineageView.tsx</code>, the accessible name starts with the exact visible text order (<code>node.id</code>, then <code>subtitle</code>), and the first <code>&lt;text&gt;</code> element includes a trailing space so concatenation matches:</p>

<pre><code class="language-typescript">const ariaLabelParts = [node.id, subtitle];
if (subtitle !== stageName) {
  ariaLabelParts.push(stageName);
}
if (
  stateText !== null &amp;&amp;
  node.label !== node.field &amp;&amp;
  node.label !== subtitle
) {
  ariaLabelParts.push(node.label);
}
const ariaLabel = ariaLabelParts.join(", ");</code></pre>

<p>That invariant is locked down in <code>__tests__/lineage-view.test.tsx</code>, which walks every rendered <code>svg g[role="button"][data-lineage-node-id]</code> before and after node selection (so "Selected", "Hop 1 · Downstream", and "Hop 1 · Upstream" subtitles are checked too) and asserts that the normalized visible text appears in order inside <code>aria-label</code>.</p>

<h2>Render-time roving tabindex clamping in filtered grids</h2>
<p>The <a href="https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/">WAI-ARIA Authoring Practices Guide on developing a keyboard interface</a> recommends roving <code>tabindex</code> for composite widgets so the entire widget occupies one stop in the page's Tab sequence. The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">WAI-ARIA APG Grid Pattern</a> maps two-dimensional movement inside that widget to arrow keys, <code>Home</code>, <code>End</code>, <code>Ctrl+Home</code>, <code>Ctrl+End</code>, <code>PageUp</code>, and <code>PageDown</code>.</p>
<p>That pattern works on static tables. It breaks without throwing an error as soon as a table supports live filtering. In <code>components/study-data/SuggestionReviewQueue.tsx</code> on <a href="/study-data">/study-data</a>, a reviewer can focus row 5, column 2, then filter the queue down to two pending suggestions. If the roving hook holds <code>active = { r: 5, c: 2 }</code> in React state without clamping, no rendered cell matches <code>r === 5 &amp;&amp; c === 2</code>. Every cell in the grid gets <code>tabIndex={-1}</code>, and keyboard users can no longer Tab into the table at all.</p>
<p>Resetting the active coordinate inside a <code>useEffect</code> is the common patch, and it leaves a one-render gap where zero cells are tabbable while also violating React's preference against synchronizing derived state in effects. In <code>components/study-data/useRovingGrid.ts</code>, I moved the clamping straight into render:</p>

<pre><code class="language-typescript">function clampIndex(value: number, count: number | undefined): number {
  if (count === undefined) return value;
  if (count &lt;= 0) return 0;
  if (value &lt; 0) return 0;
  if (value &gt;= count) return count - 1;
  return value;
}

export function useRovingGrid(gridBounds?: RovingGridBounds) {
  const [active, setActive] = useState&lt;GridPosition&gt;({ r: 0, c: 0 });
  const clampedR = clampIndex(active.r, gridBounds?.rowCount);
  const clampedC = clampIndex(active.c, gridBounds?.colCount);

  const cellProps = useCallback(
    (r: number, c: number) =&gt; ({
      "data-r": r,
      "data-c": c,
      tabIndex: clampedR === r &amp;&amp; clampedC === c ? 0 : -1,
      onFocus: () =&gt; setActive({ r, c }),
    }),
    [clampedC, clampedR]
  );

  return { onKeyDown, cellProps };
}</code></pre>

<p><code>SuggestionReviewQueue.tsx</code> passes <code>{ rowCount: visibleSuggestions.length + 1, colCount: 3 }</code> (accounting for the header row) and derives <code>activeSuggestion</code> safely to <code>undefined</code> when a filter matches zero rows. Above it, <code>components/study-data/RecordedSuggestionsSection.tsx</code> subscribes to review decisions via <code>useSyncExternalStore</code> and calls <code>useAnnouncer()</code> to emit a polite status update whenever a user resets all review decisions back to pending. In <code>__tests__/use-roving-grid.test.tsx</code>, a dynamic grid test focuses cell <code>r5c2</code> in a 6x3 table, rerenders down to 2x2 and then to a header-only 1x2 table, and verifies that exactly one <code>[tabindex="0"]</code> cell remains after every shrink.</p>

<h2>Shared directional keyboard and single-pointer controls</h2>
<p>Interactive canvases and 3D viewers have a different problem: mouse drag works well for panning a DAG, orbiting a brain mesh, or nudging a patrol map, yet WCAG 2.2 SC 2.5.7 (Dragging Movements) points out that dragging excludes anyone who cannot hold down a pointer button while moving accurately. Keyboard users need arrow navigation on those same surfaces without losing the ability to type into a nearby search field or press Enter on a child button.</p>
<p>Instead of writing four incompatible key handlers, I extracted two shared primitives: <code>hooks/useDirectionalKeyboard.ts</code> for keyboard input and <code>components/ui/DirectionalControlPad.tsx</code> for single-pointer buttons. Together they drive <a href="/proof">ProofFlowCanvas</a> (both viewport panning and node positioning), <a href="/neuro">Brain3DViewer and MultiPlanarSliceViewer</a>, and <a href="/patrol">MountainMap</a>.</p>
<p><code>useDirectionalKeyboard</code> maps the four arrow keys to <code>onStep(dx, dy, event)</code> with a configurable base <code>step</code> and <code>shiftMultiplier</code> (default 5x when Shift is held), maps <code>Home</code> and <code>0</code> to <code>onReset</code>, and maps <code>Enter</code> and <code>Space</code> to <code>onPrimaryAction</code>. Any callback that returns a non-empty string has that string announced politely through <code>useAnnouncer</code>. The guards around which events to ignore are the part that prevents regressions when new controls appear inside a workspace:</p>

<pre><code class="language-typescript">function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  const role = target.getAttribute("role");
  return role === "textbox" || role === "combobox" || role === "spinbutton";
}

function isInteractiveDescendant(
  target: EventTarget | null,
  currentTarget: EventTarget | null
): boolean {
  if (target === currentTarget || !(target instanceof HTMLElement)) {
    return false;
  }
  const interactive = target.closest(
    'button, a[href], summary, [role="button"], [role="menuitem"], [role="option"]'
  );
  return interactive !== null &amp;&amp; interactive !== currentTarget;
}</code></pre>

<p><code>onKeyDown</code> exits early whenever <code>ctrlKey</code>, <code>metaKey</code>, or <code>altKey</code> is set, or when <code>isEditableTarget(event.target)</code> is true. For <code>Enter</code> and <code>Space</code>, it also checks <code>isInteractiveDescendant</code> so pressing Enter on a nested toolbar button activates that button instead of the canvas action, and ignores <code>event.repeat</code> on primary actions while keeping key repeat working for continuous arrow panning.</p>
<p>On the pointer side, <code>DirectionalControlPad.tsx</code> renders a <code>&lt;div role="group" aria-label={label}&gt;</code> containing four native <code>type="button"</code> directional buttons (plus an optional center action such as Reset) built on <code>TooltipButton</code>. Each button carries <code>pointer-coarse:min-h-11 pointer-coarse:min-w-11</code> so coarse touch pointers get 44x44px hit targets while compact desktop overlays keep tight 28px or 32px chrome. Every button includes a visible <code>focus-visible:ring-2</code> indicator and calls <code>e.stopPropagation()</code> on click so tapping a directional button never triggers a canvas background click handler. <code>__tests__/directional-transfer-primitives.test.tsx</code> tests all of those behaviors directly, including key repeat suppression on <code>Enter</code>/<code>Space</code>, editable-input pass-through, and polite live-region announcements.</p>

<h2>What automated tests still miss</h2>
<p>Writing these three primitives and backing them with Vitest suites stops the obvious structural regressions: an SVG label order mismatch fails <code>__tests__/lineage-view.test.tsx</code>, a dropped grid tab stop fails <code>__tests__/use-roving-grid.test.tsx</code>, and a broken directional guard fails <code>__tests__/directional-transfer-primitives.test.tsx</code>. None of those unit tests proves that a real person using VoiceOver, NVDA, or switch navigation can move through a workflow without friction.</p>
<p>Manual keyboard passes still catch subtler issues, like whether polite live announcements speak too often during rapid arrow holds or whether focus lands in a sensible spot after a panel closes. Keeping the core focus mechanics inside small, shared hooks means those manual checks spend time on interaction quality instead of chasing lost tab stops across every new view. You can inspect all three patterns live in the <a href="/platform/governance">Governance Lineage Explorer</a>, the <a href="/study-data">Study Data Review Queue</a>, the <a href="/proof">Proof Studio</a>, the <a href="/neuro">NeuroRecon 3D Brain Studio</a>, and the <a href="/patrol">Patrol Shift Map</a>.</p>
`.trim(),
};
