import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-34",
  slug: "schedule-grid-keyboard-reducers-and-wcag-target-geometry",
  title:
    "Pure keyboard reducers for clinical schedule grids and WCAG 2.2 target geometry in dense studios",
  dek: "How I split 2D schedule navigation, Shift+Arrow block selection, and single-undo paste into a pure TypeScript reducer, then fixed pointer targets, overflow-clip, and sticky scroll padding across the CRF Studio.",
  pillar: "accessibility-engineering",
  tags: "accessibility, aria-grid, roving-tabindex, keyboard-navigation, wcag-2-2, target-size, scroll-padding, clinical-data, typescript",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-12-18T14:00:00.000Z"),
  updated_at: new Date("2026-12-18T14:00:00.000Z"),
  body: `
<p>Dense clinical workspaces fail keyboard and touch users in two different ways. Inside a Schedule of Activities matrix, mouse clicks work for toggling one visit at a time, while keyboard users get stuck tabbing through hundreds of checkboxes or losing their place whenever a row changes. Inside a form designer like the <a href="/crf">CRF Studio</a>, compact desktop icon buttons shrink below touchable sizes, hover-only controls vanish for keyboard focus, and sticky headers cover the very input you just tabbed into.</p>
<p>An earlier post in this pillar covered <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">1:1 SVG lineage, render-time roving tabindex clamping, and shared directional controls</a>. On <code>main</code>, two follow-up changes closed the remaining gaps in our clinical tables: a pure-reducer keyboard grid for the Schedule of Activities in <code>components/study-workspace/scheduleKeyboard.ts</code> and <code>components/study-workspace/StudySchedulePanel.tsx</code> (PR #4364), and a pass over pointer targets, clipping, and sticky scroll padding across the CRF Studio (PR #4361).</p>

<h2>Splitting 2D grid mechanics into a pure keyboard reducer</h2>
<p>The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">W3C WAI-ARIA APG Grid Pattern</a> maps two-dimensional movement inside an interactive data grid to arrow keys, <code>Home</code>, <code>End</code>, <code>Ctrl+Home</code>, and <code>Ctrl+End</code>, with roving <code>tabindex</code> keeping the entire grid to one Tab stop on the page. When a Schedule of Activities grid also needs Shift+Arrow block selection and Ctrl/Cmd+C and Ctrl/Cmd+V copy-paste across visits, mixing key parsing directly into React event handlers turns every edge case into a DOM test problem.</p>
<p>In <code>components/study-workspace/scheduleKeyboard.ts</code>, I isolated the grid interaction model into three pure functions that know nothing about DOM nodes or React state:</p>
<ul>
  <li><code>resolveScheduleKeyAction(state, input, rowCount, colCount)</code> clamps both <code>state.focus</code> and <code>state.anchor</code> into valid <code>[0, count - 1]</code> bounds via <code>clampGridCoord</code>, then returns a discriminated union action: <code>none</code>, <code>move</code>, <code>toggle</code>, <code>copy</code>, <code>paste</code>, or <code>clear-selection</code>.</li>
  <li><code>extractScheduleClipboard(schedule, range)</code> snapshots the normalized rectangular cell range into an immutable boolean matrix (<code>{ rows, cols, values }</code>).</li>
  <li><code>computePasteBlockUpdates(schedule, origin, clipboard)</code> walks the clipboard offsets from the focused origin, skips any cell that falls past the right or bottom edge of the table, and returns the exact list of <code>StudyScheduledActivityCellUpdate</code> records, <code>changedCount</code>, and the clipped <code>targetRange</code>.</li>
</ul>

<pre><code class="language-typescript">const nextFocus = clampGridCoord(rawNext, rowCount, colCount);
if (input.shiftKey) {
  const nextAnchor = anchor ?? focus;
  const nextState: ScheduleGridState = {
    focus: nextFocus,
    anchor: nextAnchor,
  };
  return {
    type: "move",
    state: nextState,
    range: normalizeGridRange(nextAnchor, nextFocus),
  };
}

return {
  type: "move",
  state: { focus: nextFocus, anchor: null },
  range: null,
};</code></pre>

<p>Keeping <code>focus</code> and <code>anchor</code> separate makes range behavior predictable. Moving with plain arrows clears <code>anchor</code> back to <code>null</code>. Holding Shift pins <code>anchor</code> on the first move and expands or shrinks the normalized rectangle on every subsequent arrow, <code>Home</code>, or <code>End</code> press. Pressing <code>Escape</code> returns <code>clear-selection</code> only when an anchor is active, and returns <code>none</code> otherwise so outer modals or drawers can still consume Escape. Pressing <code>Space</code> or <code>Enter</code> without Ctrl or Cmd emits <code>toggle</code> at the focused coordinate.</p>
<p>Copy and paste stay atomic on the undo stack. When the user presses <code>Ctrl+C</code> or <code>Cmd+C</code>, <code>resolveScheduleKeyAction</code> emits <code>copy</code> with either the active Shift-selected range or the single focused cell. On <code>Ctrl+V</code> or <code>Cmd+V</code>, <code>StudySchedulePanel.tsx</code> runs <code>computePasteBlockUpdates</code>. If <code>changedCount</code> is zero, the panel highlights the target range and announces that all target cells already match without pushing a redundant revision. When at least one cell changes, the panel calls <code>apply((w) =&gt; setStudyScheduledActivityBlock(w, updates))</code> once, so pasting a 2x2 or 4x6 block produces a single undoable edit that reverts the whole region in one click.</p>

<h2>Wiring ARIA grid roles, epoch colgroups, and polite status updates</h2>
<p>A reducer only helps if the rendered table exposes matching semantics to assistive technology. In <code>components/study-workspace/StudySchedulePanel.tsx</code>, <code>ScheduleMatrix</code> renders a native <code>&lt;table&gt;</code> with <code>role="grid"</code>, <code>aria-label="Schedule of activities"</code>, <code>aria-rowcount={totalRowCount}</code>, <code>aria-colcount={totalColCount}</code>, and <code>aria-multiselectable="true"</code>. A visually hidden <code>&lt;caption&gt;</code> summarizes the keyboard shortcuts for screen reader users before they enter the first row.</p>
<p>Clinical schedules group visits under study epochs such as Screening, Treatment, and Follow-up. When <code>schedule.epochBands</code> is non-empty, <code>ScheduleMatrix</code> renders two header rows in <code>&lt;thead&gt;</code> and includes both in <code>headerRowCount</code> so every <code>aria-rowindex</code> stays accurate:</p>
<ul>
  <li>The epoch band row places <code>scope="colgroup"</code>, <code>colSpan={band.colSpan}</code>, <code>role="columnheader"</code>, and a running <code>aria-colindex={startCol}</code> on each contiguous band so column indices line up with the visit columns underneath.</li>
  <li>The visit header row renders each visit with <code>scope="col"</code> and <code>aria-colindex={colIndex + 2}</code>, while each activity row header uses <code>&lt;th scope="row" role="rowheader" aria-colindex={1}&gt;</code> with its optional SDTM domain badge.</li>
  <li>Each data cell renders <code>&lt;td role="gridcell" aria-colindex={colIndex + 2} aria-selected={isInSelection}&gt;</code> wrapping a native <code>&lt;button type="button"&gt;</code> with <code>min-h-12 min-w-12</code>, <code>aria-pressed={cell.scheduled}</code>, and an explicit <code>aria-label</code> combining activity name, visit name, and scheduled state.</li>
</ul>
<p>Roving focus is clamped during render with <code>clampGridCoord(gridState.focus, rowCount, colCount)</code>. Only the focused cell button gets <code>tabIndex={0}</code>; every other cell button gets <code>tabIndex={-1}</code>. A <code>Map&lt;string, HTMLButtonElement | null&gt;</code> ref keyed by <code>row:col</code> lets <code>handleCellKeyDown</code> move DOM focus immediately after dispatching a <code>move</code> action, while an <code>onFocus</code> handler keeps mouse clicks and programmatic focus in sync.</p>
<p>Visual rings alone do not tell a screen reader user that a 2x2 block was copied or that pasting changed three cells. Below the table, <code>StudySchedulePanel.tsx</code> renders a visually hidden live region (<code>&lt;div role="status" aria-live="polite" aria-atomic="true" className="sr-only"&gt;</code>) updated after every toggle, Shift+Arrow range change, copy, paste, and Escape clear.</p>

<h2>Dual-pointer target sizing and focus reveal in the CRF Studio</h2>
<p>Moving from the schedule grid to the <a href="/crf">CRF Studio</a> exposed a different class of geometry bugs. <a href="https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html">WCAG 2.2 Understanding SC 2.5.8: Target Size (Minimum)</a> sets a 24 by 24 CSS pixel minimum for pointer targets, and touch screens still benefit from 44 by 44 CSS pixel targets so adjacent icon buttons do not trigger accidental deletes.</p>
<p>Dense form builders have real screen-budget constraints on desktop monitors, where turning every inline stepper into a 44px button blows up card height. Tailwind's <code>pointer-coarse:</code> media variant (<code>@media (pointer: coarse)</code>) lets one class list satisfy both environments without JavaScript device detection:</p>

<pre><code class="language-tsx">&lt;TooltipButton
  type="button"
  data-action="move-up"
  onClick={(e) =&gt; {
    e.stopPropagation();
    onMoveUp();
  }}
  disabled={!canMoveUp}
  className="inline-flex items-center justify-center min-h-6 min-w-6 p-1 rounded studio-hover-surface studio-fg-muted studio-hover-fg-primary disabled:opacity-25 disabled:cursor-not-allowed transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
  tooltip="Move Field Up"
  aria-label="Move Field Up"
&gt;
  &lt;IconArrowUp className="w-3.5 h-3.5" /&gt;
&lt;/TooltipButton&gt;</code></pre>

<p>In PR #4361, I applied <code>min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11</code> across the compact action buttons in <code>components/crf/CenterCanvas/FieldRenderer.tsx</code> (column span shrink and expand, move up and down, move to section, quick edit, duplicate, delete, mobile 3-dot menu, plus <code>pointer-coarse:min-h-11</code> on the requirement-tier pill), <code>components/crf/CenterCanvas/FormCanvas.tsx</code> (section rename, reorder, add field, and delete controls), and <code>components/crf/LeftSidebar/StudySpine.tsx</code> (visit collapse, assign form, unassign form, delete visit, and form row actions).</p>
<p>Two toolbar visibility bugs surfaced during the same audit. First, <code>Duplicate Form</code> and <code>Edit Form Properties</code> in <code>FormCanvas.tsx</code> used <code>sm:opacity-0 sm:group-hover:opacity-100</code>, which hid them from sighted keyboard users tabbing through the header. Adding <code>focus-visible:opacity-100</code> on those buttons (alongside <code>focus-within:opacity-100</code> on <code>FieldRenderer.tsx</code> micro-toolbars) ensures keyboard focus always reveals the control it lands on. Second, narrow viewports squeezed section header actions against long titles, so section headers in <code>FormCanvas.tsx</code> now use <code>flex-wrap</code> and the Rename Section button carries <code>shrink-0</code> to keep its 24px and 44px footprint intact.</p>

<h2>Fixing sticky headers with overflow-clip, scroll-padding, and sm:sticky</h2>
<p><a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html">WCAG 2.2 Understanding SC 2.4.11: Focus Not Obscured (Minimum)</a> states that when a user interface component receives keyboard focus, the component must not be entirely hidden by author-created content such as sticky headers or pinned columns. Three CSS details in the CRF Studio broke that invariant:</p>
<ul>
  <li><code>overflow-hidden</code> on an outer rounded frame in <code>app/crf/page.tsx</code> created an unintended scroll container that disabled <code>position: sticky</code> inside the studio panes. Switching that wrapper to <code>overflow-clip</code> preserves the <code>rounded-3xl</code> visual clipping without establishing a scroll container.</li>
  <li>Sticky table headers in <code>components/crf/Modes/ActiveFormGrid.tsx</code> and <code>components/crf/Modes/VisitMatrixEditor.tsx</code> sat on top of focused inputs when users pressed <code>Shift+Tab</code> upward through a scrolled sheet. Adding <code>scroll-pt-12</code> on the <code>ActiveFormGrid</code> <code>ScrollableRegion</code> (and matching <code>scroll-pt-</code> utility classes on <code>TABLE_SCROLL</code>) and <code>scroll-pt-36 sm:scroll-pl-64</code> on the <code>VisitMatrixEditor</code> scroll wrapper instructs the browser to leave clearance above and to the left of any element scrolled into view on focus.</li>
  <li>On narrow mobile screens, a 240px pinned form-name column inside <code>VisitMatrixEditor.tsx</code> consumed most of a 320px or 375px viewport and obscured the visit cells behind it. Changing the corner <code>&lt;th&gt;</code> and every row <code>&lt;th scope="row"&gt;</code> from unconditional <code>sticky left-0</code> to <code>sm:sticky sm:left-0</code> keeps the left column pinned on tablets and desktops while letting narrow screens scroll the whole table freely.</li>
</ul>

<pre><code class="language-tsx">&lt;div className="rounded-2xl border studio-border-default studio-surface-subtle overflow-x-auto scroll-pt-36 sm:scroll-pl-64 shadow-xl"&gt;
  &lt;table
    className="w-full text-left border-collapse min-w-[700px]"
    role="grid"
    aria-label="Schedule of Activities Visit Matrix"
  &gt;
    &lt;thead&gt;
      &lt;tr className="border-b studio-border-default studio-surface-subtle sticky top-0 z-20" role="row"&gt;
        &lt;th
          scope="col"
          role="columnheader"
          className="p-3.5 sm:p-4 text-xs font-mono font-bold studio-fg-muted w-60 sm:w-64 uppercase tracking-wider sm:sticky sm:left-0 studio-surface-subtle sm:z-30 border-r studio-border-default"
        &gt;</code></pre>

<h2>Pinning these invariants in jsdom CI</h2>
<p>Accessibility fixes regress quickly when someone refactors a toolbar class list or adds a column to a clinical table. Two Vitest suites lock down both halves of this work in jsdom on every pull request:</p>
<ul>
  <li><code>__tests__/study-workspace-schedule-grid.test.tsx</code> renders <code>StudySchedulePanel</code> against real study fixtures and asserts <code>aria-rowcount</code>, <code>aria-colcount</code>, contiguous <code>colSpan</code> epoch bands, SDTM row headers, roving <code>tabIndex</code> across arrows, <code>Home</code>, and <code>End</code>, Space and Enter toggling, Shift+Arrow 2x2 block selection, Ctrl+C and Ctrl+V paste with single-step undo, no-op re-paste leaving the workspace revision hash untouched, Escape selection clearing, boundary clamping, and a USDM schedule round-trip on the DEMO-301 fixture.</li>
  <li><code>__tests__/crf/wcag-target-and-scroll-padding.test.tsx</code> renders <code>FormCanvas</code>, <code>FieldRenderer</code>, <code>StudySpine</code>, <code>ActiveFormGrid</code>, and <code>VisitMatrixEditor</code> and asserts <code>focus-visible:opacity-100</code> reveal on form actions, <code>flex-wrap</code> and <code>shrink-0</code> on section headers, <code>min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11</code> across all nine <code>FieldRenderer</code> controls and sidebar row actions, <code>scroll-pt-</code> and <code>sm:scroll-pl-</code> on the scrollable grids, and <code>sm:sticky</code> without bare <code>sticky</code> on the matrix corner and row headers.</li>
</ul>

<h2>Trade-offs and what still needs a real browser</h2>
<p>Testing utility classes in jsdom catches accidental removals in under a second, though jsdom does not compute CSS layout boxes or scroll ports. A developer could still increase the height of the <code>VisitMatrixEditor</code> header row past 144px and make <code>scroll-pt-36</code> too short without tripping the unit test. Real browser passes at 320px, 768px, and 1440px, plus our Playwright Shift+Tab focus-clearance checks, remain the backstop for actual pixel overlap.</p>
<p>On the grid side, keeping clipboard state inside React component state means copy-paste works reliably across visits in the current session without fighting browser clipboard permissions, while giving up direct paste into external spreadsheets. If we add TSV export to the system clipboard later, <code>extractScheduleClipboard</code> already produces the exact rectangular matrix needed for serialization. Grounding the keyboard reducer in the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">WAI-ARIA APG Grid Pattern</a> and the studio CSS in <a href="https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html">WCAG 2.2 SC 2.5.8</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html">WCAG 2.2 SC 2.4.11</a> keeps both interfaces testable and predictable as the clinical workspaces grow.</p>
`.trim(),
};
