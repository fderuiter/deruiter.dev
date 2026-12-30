import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-34",
  slug: "schedule-grid-keyboard-reducers-and-wcag-target-geometry",
  title:
    "Keyboard Reducers for Clinical Schedule Grids and WCAG 2.2 Target Geometry",
  dek: "How separating 2D schedule navigation, Shift-Arrow block selection, and single-undo paste into a pure reducer pairs with dual-pointer target sizing, overflow clipping, and sticky scroll padding in dense clinical workspaces.",
  pillar: "accessibility-engineering",
  tags: "accessibility, aria-grid, roving-tabindex, keyboard-navigation, wcag-2-2, target-size, scroll-padding, clinical-data",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-18T14:00:00.000Z"),
  updated_at: new Date("2026-12-30T18:20:00.000Z"),
  body: `
<p>Dense clinical workspaces fail keyboard and touch users in two distinct ways. Inside a Schedule of Activities matrix in <a href="/study-studio">Clinical Study Studio</a>, clicking individual visits with a mouse works fine for a small study, while keyboard users get trapped tabbing through hundreds of checkboxes or lose their place whenever rows change. Inside a form designer like the <a href="/crf">CRF Studio</a>, compact desktop icon buttons shrink below touchable targets, hover-only toolbar actions vanish for keyboard focus, and sticky headers cover the very input you just tabbed into.</p>

<p>An earlier post in this pillar covered <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">1:1 SVG lineage, render-time roving tabindex clamping, and shared directional controls</a>. Closing the remaining gaps across our clinical tables took two focused changes: moving two-dimensional schedule navigation and block copy-paste into a pure keyboard reducer, and auditing pointer target sizes, overflow clipping, and sticky scroll padding across the form builder.</p>

<h2>Isolating 2D schedule grid mechanics in a pure keyboard reducer</h2>

<p>The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/grid/">W3C WAI-ARIA Authoring Practices Guide Grid Pattern</a> maps two-dimensional movement inside an interactive data grid to arrow keys, Home, End, Ctrl+Home, and Ctrl+End, with roving tabindex collapsing the entire matrix to a single Tab stop on the page. Once a Schedule of Activities table also supports Shift+Arrow rectangular block selection and Ctrl/Cmd+C and Ctrl/Cmd+V copy-paste across visits, burying key parsing inside UI event handlers turns every edge case into a fragile DOM test.</p>

<p>Splitting the grid interaction model into three pure, DOM-free functions makes every edge case deterministic and trivial to verify:</p>

<ul>
  <li>A key resolver clamps both the focused coordinate and optional selection anchor inside valid row and column bounds, then emits a typed action for moving focus, toggling a cell, copying a region, pasting a block, clearing a selection, or doing nothing.</li>
  <li>A clipboard extractor snapshots any normalized rectangular range into an immutable two-dimensional boolean matrix of scheduled states.</li>
  <li>A paste planner walks clipboard offsets from the focused origin, clips any cell that would spill past the right or bottom edge of the table, and returns the exact list of cell updates, the count of actual changes, and the clipped target range.</li>
</ul>

<p>Keeping focus and anchor coordinates separate keeps selection behavior predictable. Moving with plain arrows clears the anchor back to null. Holding Shift pins the anchor on the first move and expands or shrinks the normalized rectangle on every subsequent arrow, Home, or End key. Pressing Escape clears the selection only when an anchor is active, returning a no-op otherwise so outer dialogs or drawers can still consume Escape. Pressing Space or Enter without a modifier toggles the focused cell directly.</p>

<p>Copy and paste stay atomic on the undo stack. Copying grabs either the active Shift-selected rectangle or the single focused cell. On paste, if every target cell already matches the clipboard values, the grid highlights the region and announces that nothing changed without pushing a redundant revision. When at least one cell changes, the workspace applies the entire block in one transaction so pasting a 2x2 or 4x6 region undoes cleanly in a single step.</p>

<h2>Matching ARIA grid semantics, epoch column groups, and polite announcements</h2>

<p>A clean reducer only helps when the rendered markup exposes matching semantics to assistive technology. The Schedule of Activities renders as a native HTML table with grid role semantics, explicit total row and column counts, multi-selection enabled, and a visually hidden caption summarizing keyboard shortcuts before screen reader users enter the first row.</p>

<p>Clinical schedules group visits under study epochs such as Screening, Treatment, and Follow-up. Whenever epoch bands exist, the table header renders two rows and counts both in the header offset so row indices stay aligned:</p>

<ul>
  <li>The epoch band row spans each contiguous group of visits as a column-group header with a running starting column index matching the visit columns beneath it.</li>
  <li>The visit header row exposes each visit as a column header, while each activity row header carries its activity name alongside an optional SDTM domain badge.</li>
  <li>Each data cell acts as a grid cell tracking selection state and wraps a native 48-pixel toggle button with pressed state and an explicit accessible label combining activity name, visit name, and scheduled status.</li>
</ul>

<p>Roving focus clamps during render so removing a row or visit can never strand focus off-grid. Only the active cell button sits in the natural Tab order while every other cell button stays programmatically focusable. A coordinate-keyed element map moves DOM focus immediately after a keyboard move action, while focus handlers keep mouse clicks and programmatic focus synchronized. Below the grid, a visually hidden polite live region announces every toggle, Shift+Arrow selection change, copy, paste, and Escape clear so screen reader users get the same confirmation sighted users see from selection rings.</p>

<h2>Dual-pointer target sizing and keyboard focus reveal in dense form builders</h2>

<p>Auditing the <a href="/crf">CRF Studio</a> surfaced a different class of geometry bugs. <a href="https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html">WCAG 2.2 Understanding SC 2.5.8: Target Size (Minimum)</a> sets a 24 by 24 CSS pixel floor for pointer targets, and touch screens still benefit strongly from 44 by 44 CSS pixel targets so adjacent move, duplicate, and delete icons do not cause accidental edits.</p>

<p>Dense clinical form builders have real desktop vertical-budget constraints where inflating every inline stepper to 44 pixels bloats card height. Using the CSS coarse-pointer media query alongside the 24-pixel desktop floor lets one declarative rule satisfy both environments without JavaScript device detection. Every compact field control, section action, requirement pill, and study-spine row button keeps a 24-pixel minimum on mouse desktops and expands automatically to 44 pixels on touch devices.</p>

<p>Two toolbar visibility bugs surfaced during the same pass. Form-level duplicate and property buttons previously hid at zero opacity until pointer hover, which left sighted keyboard users tabbing onto invisible controls. Revealing header buttons on keyboard focus-visible and revealing field micro-toolbars on focus-within guarantees that keyboard focus always makes the active control visible. On narrow viewports, long section titles also compressed adjacent action buttons, so allowing section headers to wrap while preventing action buttons from shrinking preserves their full target geometry.</p>

<h2>Preventing sticky headers and pinned columns from obscuring focus</h2>

<p><a href="https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html">WCAG 2.2 Understanding SC 2.4.11: Focus Not Obscured (Minimum)</a> requires that when a user interface component receives keyboard focus, author-created overlays like sticky headers or pinned columns do not completely hide it. Three subtle CSS bugs in the form designer broke that rule:</p>

<ul>
  <li>An outer rounded wrapper using hidden overflow created an unintended scroll container that silently disabled sticky positioning inside the studio panes. Switching that outer frame to overflow clipping preserved the rounded corner mask without creating a scroll container.</li>
  <li>Sticky table headers inside the active form grid and visit matrix sat directly over focused inputs whenever someone pressed Shift+Tab upward through a scrolled sheet. Adding explicit top and left scroll padding to the scrollable containers instructs the browser to leave clearance around any focused control scrolled into view.</li>
  <li>On 320-pixel and 375-pixel phone screens, a wide pinned form-name column consumed most of the viewport and hid visit cells behind it. Restricting left-column pinning to tablet widths and wider keeps the form names anchored on larger displays while letting phone users scroll the full matrix freely.</li>
</ul>

<h2>Trade-offs and what still requires a real browser</h2>

<p>Automated DOM tests catch removed ARIA roles, broken roving tabindex transitions, and accidentally dropped target-size or scroll-padding rules in under a second on every pull request. The catch is that headless DOM environments do not compute real CSS layout boxes or scroll ports. Someone could still make a sticky header row taller than its matching scroll padding and introduce real overlap without tripping a unit test. Real-browser verification at 320px, 768px, and 1440px, paired with automated reverse-Tab focus clearance checks, remains the backstop for actual pixel geometry.</p>

<p>On the schedule grid, keeping block clipboard state in memory avoids browser clipboard permission prompts and works reliably across visits in the current session, at the cost of not pasting directly into external spreadsheets. Because the clipboard extractor already produces a clean rectangular matrix, adding tab-separated export later stays straightforward. Grounding the keyboard reducer in the WAI-ARIA Grid Pattern and the studio layout in WCAG 2.2 target-size and focus-not-obscured criteria keeps both clinical workspaces predictable as they grow. For related accessibility engineering notes, read <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">WCAG 2.2 Overlay Stack and CI Gate</a> and <a href="/blog/defensive-css-invariants-doctor-gate-and-wcag-reflow-stress-testing">Defensive CSS Invariants, Doctor Gates, and WCAG Reflow Stress Testing</a>.</p>
`.trim(),
};
