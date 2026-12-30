import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-103",
  slug: "wai-aria-roving-tablist-state-machine-and-typescript-ast-dialog-guards",
  title:
    "WAI-ARIA roving tablists in React and a TypeScript AST guard for dialog contracts",
  dek: "How a 241-line roving tablist hook unified five tabbed interfaces, when to switch from automatic to manual tab activation, and how a TypeScript compiler AST test guards 70 dialogs alongside overlay and form ARIA repairs.",
  pillar: "accessibility-engineering",
  tags: "accessibility, wai-aria, wcag, react, typescript, ast, roving-tabindex, testing, vitest",
  published: true,
  reading_time_minutes: 14,
  hero_image_url: null,
  created_at: new Date("2026-12-29T20:00:00.000Z"),
  updated_at: new Date("2026-12-29T20:00:00.000Z"),
  body: `
<p>Most tabbed interfaces in React start life as a row of <code>&lt;button&gt;</code> elements wired to <code>useState</code>. They look fine with a pointer, and they fail keyboard users immediately. Every tab sits in the document Tab sequence, arrow keys do nothing, panels have no programmatic link back to the active tab, and dynamic tabs leave stale DOM references behind when rows are added or retired.</p>
<p>Dialogs fail in a quieter way. One developer adds <code>role="dialog"</code> and <code>aria-modal="true"</code> to a drawer or confirmation panel, forgets <code>aria-labelledby</code>, and ships it. A browser accessibility audit only catches that drawer if an end-to-end test happens to open it in the exact state that renders it.</p>
<p>Earlier posts in this pillar covered <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">the outer overlay stack and CI route gate</a>, <a href="/blog/status-region-post-commit-form-focus-and-wcag-live-regions">persistent StatusRegion containers and post-commit form error focus</a>, <a href="/blog/keyboard-shortcut-isolation-boundaries-and-aria-command-palette-architecture">keyboard shortcut isolation and command palette architecture</a>, and <a href="/blog/modal-focus-trap-architecture-four-state-machines-in-react">the four state machines inside useFocusTrap</a>. Two recent changes closed the remaining gaps on both sides of the contract: PR #4553 (commit <code>1f2c9f536</code>) introduced a shared WAI-ARIA roving tablist hook across five tabbed interfaces, and PR #4554 (commit <code>7378ce081</code>) added a static TypeScript compiler AST guard for dialogs alongside paired overlay, combobox, and form ARIA fixes.</p>

<table>
  <thead>
    <tr>
      <th>Layer</th>
      <th>Primary files</th>
      <th>Contract enforced</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Roving tablist state machine</td>
      <td><code>hooks/useRovingTablist.ts</code></td>
      <td>Deterministic tab and panel IDs, orientation-scoped arrow wrap-around, <code>Home</code>/<code>End</code>, modifier-key bypass, automatic activation, dynamic ref pruning</td>
    </tr>
    <tr>
      <td>Five retrofitted tablists</td>
      <td><code>InspectorPanel.tsx</code>, <code>FieldManualModal.tsx</code>, <code>EdcRepeatingSectionHeader.tsx</code> + <code>LiveEdcSimulator.tsx</code>, <code>ArcadeTrophyCabinet.tsx</code>, <code>StudioHeader.tsx</code> + <code>CRFStudioContainer.tsx</code></td>
      <td>Shared <code>assertTablistContract</code> in <code>__tests__/roving-tablist-retrofits.test.tsx</code> plus unit coverage in <code>__tests__/use-roving-tablist.test.tsx</code></td>
    </tr>
    <tr>
      <td>Static AST dialog guard</td>
      <td><code>__tests__/a11y-dialog-aria-contract.test.ts</code></td>
      <td><code>ts.createSourceFile</code> scan over 501 <code>.tsx</code> files under <code>components/</code> requiring <code>aria-labelledby</code> or <code>aria-label</code> on all 70 <code>role="dialog"</code> elements across 55 files</td>
    </tr>
    <tr>
      <td>Overlay, combobox, and form repairs</td>
      <td><code>DiagnosticsDrawer.tsx</code>, <code>CommandPalette.tsx</code>, <code>NewsletterForm.tsx</code></td>
      <td><code>useId()</code> dialog labeling, <code>aria-pressed</code>, persistent <code>StatusRegion</code>, conditional combobox <code>aria-expanded</code> and <code>aria-controls</code>, <code>useFormErrorFocus</code>, configurable <code>headingLevel</code></td>
    </tr>
  </tbody>
</table>

<h2>1. Why a shared roving tablist hook beats per-component handlers</h2>
<p>The <a href="https://www.w3.org/TR/wai-aria-1.2/#tablist">W3C WAI-ARIA 1.2 specification for <code>tablist</code></a> and the <a href="https://www.w3.org/WAI/ARIA/apg/patterns/tabs/">W3C WAI-ARIA Authoring Practices Guide (APG) Tabs Pattern</a> define a tight relationship across three roles. The container declares <code>role="tablist"</code> and <code>aria-orientation</code>. Each tab declares <code>role="tab"</code>, <code>aria-selected</code>, <code>aria-controls</code> pointing to its panel ID, and a roving <code>tabIndex</code> where only the active tab is <code>0</code> and every inactive tab is <code>-1</code>. The panel declares <code>role="tabpanel"</code>, an <code>id</code> matching the tab's <code>aria-controls</code>, and <code>aria-labelledby</code> pointing back to the tab's <code>id</code>.</p>
<p>That single-Tab-stop model matters directly for <a href="https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html">W3C WCAG 2.2 Understanding SC 2.1.1 (Keyboard)</a> and <a href="https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html">W3C WCAG 2.2 Understanding SC 4.1.2 (Name, Role, Value)</a>. Without roving <code>tabIndex</code>, a seven-tab toolbar forces a keyboard user through seven Tab stops just to reach the workspace below. With roving <code>tabIndex</code>, pressing <code>Tab</code> enters the active tab once, arrow keys move inside the tablist, and the next <code>Tab</code> moves straight into the panel.</p>
<p>When teams reimplement this logic inside each component, small bugs creep in. One component forgets <code>type="button"</code> inside a form. Another forgets to ignore <code>Alt+ArrowLeft</code>, breaking browser Back navigation. A third renders the tablist in a header component and the tabpanel in a sibling workspace container, so the two sides drift out of sync on their DOM IDs.</p>
<p><code>hooks/useRovingTablist.ts</code> (241 lines) solves all of those cases in one place. First, it exports three pure deterministic ID helpers (lines 85 to 116) so a tablist and an externally rendered tabpanel can compute identical IDs from a shared <code>idPrefix</code> without prop-drilling DOM nodes:</p>

<pre><code class="language-ts">// hooks/useRovingTablist.ts (lines 85-116)
function sanitizeIdSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length &gt; 0 ? cleaned : "item";
}

export function buildRovingTabId(idPrefix: string, tab: string): string {
  return \`tablist-\${sanitizeIdSegment(idPrefix)}-tab-\${sanitizeIdSegment(tab)}\`;
}

export function buildRovingPanelId(idPrefix: string, tab: string): string {
  return \`tablist-\${sanitizeIdSegment(idPrefix)}-panel-\${sanitizeIdSegment(tab)}\`;
}

export function buildRovingTabpanelProps(
  idPrefix: string,
  tab: string
): RovingTabpanelProps {
  return {
    id: buildRovingPanelId(idPrefix, tab),
    role: "tabpanel",
    "aria-labelledby": buildRovingTabId(idPrefix, tab),
  };
}</code></pre>

<p>Notice <code>sanitizeIdSegment</code>. React's <code>useId()</code> produces strings containing colons (for example <code>:r1:</code>), which are awkward inside CSS selectors like <code>querySelector("#...")</code> in tests and tooling. Stripping characters outside <code>[a-zA-Z0-9_-]</code> guarantees every generated ID is selector-safe while staying deterministic across server and client renders. When a caller omits <code>idPrefix</code>, the hook falls back to <code>useId()</code> automatically (lines 133 to 134).</p>

<h2>2. Keyboard transitions, modifier bypass, and dynamic tab pruning</h2>
<p>Inside <code>useRovingTablist</code> (lines 124 to 240), three details keep the state machine predictable under real usage: orientation-scoped arrow keys, modifier-key bypass, and ref pruning when tabs mount or unmount dynamically.</p>

<pre><code class="language-ts">// hooks/useRovingTablist.ts (lines 135-196)
const tabRefs = useRef&lt;Map&lt;T, HTMLButtonElement&gt;&gt;(new Map());

useEffect(() =&gt; {
  const validTabs = new Set(tabs);
  for (const key of tabRefs.current.keys()) {
    if (!validTabs.has(key)) {
      tabRefs.current.delete(key);
    }
  }
}, [tabs]);

const resolvedActiveTab: T =
  tabs.length === 0 || tabs.includes(activeTab) ? activeTab : tabs[0];

const handleKeyDown = useCallback(
  (tab: T, event: React.KeyboardEvent&lt;HTMLButtonElement&gt;) =&gt; {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (tabs.length === 0) return;

    const currentIndex = tabs.indexOf(tab);
    if (currentIndex &lt; 0) return;

    const nextKey = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
    const prevKey = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";

    let nextIndex: number | null = null;
    if (event.key === nextKey) {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === prevKey) {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex === null) return;

    event.preventDefault();
    const nextTab = tabs[nextIndex];
    onSelect(nextTab);
    tabRefs.current.get(nextTab)?.focus();
  },
  [tabs, orientation, onSelect]
);</code></pre>

<p>Four invariants live in those sixty lines:</p>
<ul>
  <li>Orientation scoping prevents scroll hijacking. A horizontal tablist listens only to <code>ArrowLeft</code> and <code>ArrowRight</code>, leaving <code>ArrowUp</code> and <code>ArrowDown</code> untouched so the browser scrolls the page normally. A vertical tablist listens to <code>ArrowUp</code> and <code>ArrowDown</code> instead.</li>
  <li>Modifier-key bypass returns early whenever <code>altKey</code>, <code>ctrlKey</code>, or <code>metaKey</code> is held, preserving browser Back/Forward shortcuts and OS text or window commands.</li>
  <li>Wrap-around modular arithmetic pairs with <code>Home</code> and <code>End</code> jumps, calling <code>event.preventDefault()</code> only when a navigation key actually matched.</li>
  <li>Dynamic tab safety works on two levels. The <code>useEffect</code> prunes keys from <code>tabRefs.current</code> whenever <code>tabs</code> shrinks, and <code>resolvedActiveTab</code> falls back to <code>tabs[0]</code> if the parent removes the currently active tab before updating <code>activeTab</code>. That prevents the classic dead-tablist bug where every remaining tab ends up with <code>tabIndex={-1}</code> and keyboard users can never re-enter the control.</li>
</ul>
<p><code>__tests__/use-roving-tablist.test.tsx</code> (221 lines) tests every branch of this hook directly: deterministic IDs with custom colon-containing prefixes, horizontal wrap-around with <code>ArrowRight</code>, <code>ArrowLeft</code>, <code>Home</code>, and <code>End</code>, modifier-key bypass for <code>Alt</code>, <code>Ctrl</code>, and <code>Meta</code>, vertical orientation with <code>ArrowDown</code> and <code>ArrowUp</code>, and dynamic tab additions and removals including active-tab deletion.</p>

<h2>3. Automatic versus manual tab activation: the APG trade-off</h2>
<p>The <a href="https://www.w3.org/WAI/ARIA/apg/patterns/tabs/">W3C WAI-ARIA APG Tabs Pattern</a> deliberately specifies two valid activation models. Under automatic activation, moving focus to a tab immediately activates that tab and displays its panel. Under manual activation, arrow keys move focus across the tab headers while the active panel stays put until the user presses <code>Enter</code> or <code>Space</code>.</p>
<p><code>hooks/useRovingTablist.ts</code> implements automatic activation: <code>handleKeyDown</code> calls <code>onSelect(nextTab)</code> and <code>tabRefs.current.get(nextTab)?.focus()</code> on the same keypress. That is the right default for the five retrofitted interfaces because every panel renders synchronously from state already in memory. Switching inspector sections, field manual tabs, trophy filters, repeating row instances, or studio modes costs less than a frame and performs zero network I/O.</p>
<p>Teams should switch to manual activation whenever activating a tab is not cheap or side-effect-free. Three concrete signals call for manual activation: a tab switch triggers a network request or database query, a panel mounts heavy charting or WebGL work that stalls focus movement while the user is only trying to reach tab five, or switching away from a tab discards transient state such as unsaved edits or an active search filter. In those cases, automatic activation turns every intermediate tab into a speed bump or a data-loss hazard. Keeping focus movement separate from selection until <code>Enter</code> or <code>Space</code> lets keyboard users scan the tab strip at full speed.</p>

<h2>4. Retrofitting five real interfaces and locking the contract</h2>
<p>A hook only pays for itself when real components adopt it cleanly. PR #4553 retrofitted five tabbed interfaces spanning three product areas, covering both co-located panels and split parent-child layouts:</p>

<table>
  <thead>
    <tr>
      <th>Component(s)</th>
      <th>Tabs</th>
      <th>Panel wiring pattern</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>components/crf/RightInspector/InspectorPanel.tsx</code> (lines 93 to 98)</td>
      <td>4 tabs (<code>"Inspector sections"</code>)</td>
      <td>Co-located <code>activeTabpanelProps</code> spread onto the inspector body</td>
    </tr>
    <tr>
      <td><code>components/FieldManualModal.tsx</code> (lines 426 to 431)</td>
      <td>4 tabs (<code>"Field manual sections"</code>)</td>
      <td>Co-located <code>activeTabpanelProps</code> plus explicit <code>type="button"</code> on every tab</td>
    </tr>
    <tr>
      <td><code>components/crf/Modes/EdcRepeatingSectionHeader.tsx</code> (lines 31 to 37) + <code>components/crf/Modes/LiveEdcSimulator.tsx</code> (lines 1246 to 1254)</td>
      <td>Dynamic repeating row tabs (<code>instanceKeys</code>)</td>
      <td>Shared <code>sectionTablistIdPrefix</code> links header tabs to the field grid via <code>buildRovingTabpanelProps</code></td>
    </tr>
    <tr>
      <td><code>components/arcade/ArcadeTrophyCabinet.tsx</code> (lines 117 to 123)</td>
      <td>3 filter tabs (<code>"Trophy Filter Tabs"</code>)</td>
      <td>Co-located <code>activeTabpanelProps</code> on the trophy grid</td>
    </tr>
    <tr>
      <td><code>components/crf/StudioHeader.tsx</code> (lines 188 to 194, 530 to 587) + <code>components/crf/CRFStudioContainer.tsx</code> (lines 1249 to 1252)</td>
      <td>7 mode tabs (<code>"Studio Mode Navigation"</code>)</td>
      <td>Shared <code>modeTablistIdPrefix</code> links header buttons to the workspace body via <code>buildRovingTabpanelProps</code></td>
    </tr>
  </tbody>
</table>

<p>Two of those retrofits surfaced subtle real-world details worth calling out. In <code>EdcRepeatingSectionHeader</code> and <code>LiveEdcSimulator</code>, clinical repeating sections add and retire row instances dynamically while the user enters data. Passing a deterministic <code>sectionTablistIdPrefix</code> lets the header render the <code>role="tablist"</code> while <code>LiveEdcSimulator</code> applies <code>buildRovingTabpanelProps(sectionTablistIdPrefix, sectionRepeatKey)</code> to the field grid right below it. When a user retires the active row, <code>useRovingTablist</code> prunes the stale button ref and keeps <code>tabIndex={0}</code> valid on the surviving row.</p>
<p>In <code>StudioHeader</code> and <code>CRFStudioContainer</code>, the seven studio modes live inside an <code>overflow-x-auto</code> scroll container in the top bar while the active workspace renders as a sibling container in <code>CRFStudioContainer</code>. Retrofitting the mode strip caught a visual accessibility defect at the same time: the buttons had carried <code>outline-none</code> and the scrollable strip used <code>py-0.5</code>, which clipped keyboard focus rings along the top and bottom edges. Removing <code>outline-none</code> and widening vertical padding to <code>py-1.5</code> kept the focus indicator visible at every viewport width.</p>
<p>To prevent any of the five components from drifting later, <code>__tests__/roving-tablist-retrofits.test.tsx</code> (334 lines) defines one shared <code>assertTablistContract(tablist, root)</code> helper (lines 42 to 71) and runs it before and after keyboard transitions across all five interfaces:</p>

<pre><code class="language-tsx">// __tests__/roving-tablist-retrofits.test.tsx (lines 42-71)
function assertTablistContract(
  tablist: HTMLElement,
  root: ParentNode = document
) {
  expect(tablist.getAttribute("aria-orientation")).toBe("horizontal");
  const tabs = within(tablist).getAllByRole("tab");
  expect(tabs.length).toBeGreaterThan(0);

  const selectedTabs = tabs.filter(
    (tab) =&gt; tab.getAttribute("aria-selected") === "true"
  );
  expect(selectedTabs).toHaveLength(1);
  const activeTab = selectedTabs[0];

  for (const tab of tabs) {
    expect(tab.getAttribute("type")).toBe("button");
    expect(tab.id).toBeTruthy();
    expect(tab.getAttribute("aria-controls")).toBeTruthy();
    expect(tab.tabIndex).toBe(tab === activeTab ? 0 : -1);
  }

  const controlsId = activeTab.getAttribute("aria-controls");
  expect(controlsId).toBeTruthy();
  const panel = root.querySelector(\`#\${controlsId}\`);
  expect(panel).not.toBeNull();
  expect(panel?.getAttribute("role")).toBe("tabpanel");
  expect(panel?.getAttribute("aria-labelledby")).toBe(activeTab.id);

  return { tabs, activeTab, panel: panel as HTMLElement };
}</code></pre>

<p>Sharing one contract assertion across all five components means a future refactor cannot silently drop <code>aria-labelledby</code> on a split tabpanel or break <code>tabIndex</code> invariants without tripping the suite immediately.</p>

<h2>5. A static TypeScript AST guard for 70 dialogs across 55 files</h2>
<p>Runtime accessibility tests with <code>axe-core</code> are essential for rendered routes, yet they have an obvious blind spot: conditional overlays. A codebase with dozens of drawers, confirmation modals, and arcade dialogs cannot easily open every conditional dialog state on every route in headless Chromium without turning CI into a slow, brittle bottleneck. Under <a href="https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html">W3C WCAG 2.2 Understanding SC 4.1.2 (Name, Role, Value)</a> and <a href="https://www.w3.org/TR/wai-aria-1.2/#tablist">W3C WAI-ARIA 1.2</a>, every element with <code>role="dialog"</code> must expose an accessible name via <code>aria-labelledby</code> or <code>aria-label</code>.</p>
<p>A regex check over JSX source files falls apart quickly. Props span multiple lines, <code>{...spreadProps}</code> sit between <code>role="dialog"</code> and <code>aria-labelledby</code>, comments mention roles, and DOM helpers contain CSS selector strings such as <code>document.querySelector('[role="dialog"]')</code>. Instead of regexes, <code>__tests__/a11y-dialog-aria-contract.test.ts</code> (195 lines, PR #4554 / commit <code>7378ce081</code>) parses every <code>.tsx</code> file under <code>components/</code> using the TypeScript compiler API (<code>ts.createSourceFile</code>) in a Node Vitest environment:</p>

<pre><code class="language-ts">// __tests__/a11y-dialog-aria-contract.test.ts (lines 70-131)
function scanDialogsInSource(
  source: string,
  fileLabel: string
): DialogScanResult {
  const sourceFile = ts.createSourceFile(
    fileLabel,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

  let dialogCount = 0;
  const unnamedDialogs: Array&lt;{ file: string; line: number; tag: string }&gt; = [];

  function inspectAttributes(
    tagName: ts.JsxTagNameExpression,
    attributes: ts.JsxAttributes,
    node: ts.Node
  ) {
    let isDialog = false;
    let hasAccessibleName = false;

    for (const prop of attributes.properties) {
      if (!ts.isJsxAttribute(prop)) continue;
      const attrName = prop.name.getText(sourceFile);
      if (attrName === "role") {
        if (getStaticStringValue(prop.initializer) === "dialog") {
          isDialog = true;
        }
      } else if (attrName === "aria-labelledby" || attrName === "aria-label") {
        if (hasNonEmptyNameAttribute(prop.initializer)) {
          hasAccessibleName = true;
        }
      }
    }

    if (isDialog) {
      dialogCount += 1;
      if (!hasAccessibleName) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile)
        );
        unnamedDialogs.push({
          file: fileLabel,
          line: line + 1,
          tag: tagName.getText(sourceFile),
        });
      }
    }
  }

  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      inspectAttributes(node.tagName, node.attributes, node);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return { dialogCount, unnamedDialogs };
}</code></pre>

<p>A few design choices make this guard fast and free of false positives:</p>
<ul>
  <li>Before parsing, the test skips any <code>.tsx</code> file whose source text does not contain the substring <code>"dialog"</code> (line 141). On current <code>main</code>, it walks 501 <code>.tsx</code> files under <code>components/</code> and audits 70 <code>role="dialog"</code> elements across 55 files in a fraction of a second.</li>
  <li><code>getStaticStringValue</code> (lines 19 to 35) recognizes string literals (<code>role="dialog"</code>), JSX string expressions (<code>role={"dialog"}</code>), and no-substitution template literals, while completely ignoring string literals inside <code>document.querySelector('[role="dialog"]')</code> because the AST walker only inspects <code>JsxOpeningElement</code> and <code>JsxSelfClosingElement</code> nodes.</li>
  <li><code>hasNonEmptyNameAttribute</code> (lines 37 to 57) rejects missing values, literal <code>undefined</code>, and empty or whitespace-only strings, while accepting dynamic expressions such as <code>aria-labelledby={titleId}</code> from <code>useId()</code>.</li>
  <li>A dedicated synthetic test (lines 155 to 193) proves the scanner flags an unnamed multiline dialog, accepts both <code>aria-labelledby</code> and <code>aria-label</code> alongside <code>{...props}</code> spreads, and ignores selector strings.</li>
</ul>
<p>Static AST guards have one clear boundary: they verify structural attributes in JSX, not whether the ID referenced by <code>aria-labelledby={titleId}</code> actually renders a visible heading in the DOM. That is why the static guard pairs with targeted component tests rather than replacing them.</p>

<h2>6. Paired overlay, combobox, and form ARIA repairs</h2>
<p>Writing the AST guard and auditing the overlay and form surface in PR #4554 (commit <code>7378ce081</code>) surfaced three concrete runtime defects that static linting alone misses. Each fix landed with a regression test in <code>__tests__/a11y-live-regions-and-form-focus.test.tsx</code> (lines 321 to 504) alongside component-specific suites.</p>

<h3>DiagnosticsDrawer: useId() labeling, aria-pressed toggles, and a persistent StatusRegion</h3>
<p><code>components/crf/DiagnosticsDrawer.tsx</code> rendered a <code>role="dialog"</code> container without an accessible name, used visual-only styling on its three severity filter buttons (All Issues, Errors, Warnings), and conditionally mounted its auto-fix confirmation banner. Screen readers generally ignore live regions whose text is already present at mount time.</p>
<p>The repair wired <code>const titleId = useId()</code> (line 46) onto both <code>aria-labelledby={titleId}</code> on the dialog (line 148) and <code>id={titleId}</code> on the <code>&lt;h3&gt;</code> heading (line 160). Each severity filter button gained explicit <code>type="button"</code> and <code>aria-pressed={filterSeverity === ...}</code> state (lines 188 to 230). Finally, the confirmation banner moved into an unconditionally mounted <code>&lt;StatusRegion variant="status"&gt;</code> (lines 245 to 255) that stays visually hidden via <code>sr-only</code> while empty and updates in place when auto-fix runs. <code>__tests__/a11y-live-regions-and-form-focus.test.tsx</code> (lines 432 to 504) asserts that the exact same <code>role="status"</code> DOM node stays mounted before and after clicking Auto-Fix All.</p>

<h3>CommandPalette: conditional aria-expanded and zero dangling aria-controls</h3>
<p>In <code>components/CommandPalette.tsx</code> (lines 981 and 1118 to 1155), the spotlight search input carried hardcoded <code>aria-expanded={true}</code> and <code>aria-controls="palette-results-list"</code> even when a query returned zero matches and the <code>role="listbox"</code> container was unmounted. Under WAI-ARIA 1.2, pointing <code>aria-controls</code> at a nonexistent ID leaves assistive technology with a dangling reference while falsely reporting an expanded popup.</p>
<p>Deriving a single boolean <code>const hasResults = filteredEntries.length &gt; 0</code> fixed all three sites together: <code>aria-expanded={hasResults}</code>, <code>aria-controls={hasResults ? "palette-results-list" : undefined}</code>, and conditional rendering of <code>#palette-results-list</code>. The regression test in <code>__tests__/a11y-live-regions-and-form-focus.test.tsx</code> (lines 367 to 430) transitions the combobox from populated to zero-result and back to filtered matches, asserting on every step that whenever <code>aria-controls</code> is present, <code>document.getElementById(controlsId)</code> resolves to a mounted <code>role="listbox"</code>.</p>

<h3>NewsletterForm: post-commit error focus and configurable headingLevel</h3>
<p><code>components/NewsletterForm.tsx</code> (lines 18 to 50, 85 to 95, 149 to 151, and 194 to 213) had two subtle gaps. On invalid email submission, focus stayed on the submit button instead of returning to the invalid email input after React committed <code>aria-invalid="true"</code> and <code>aria-describedby={errorId}</code>. Second, the card variant hardcoded an <code>&lt;h4&gt;</code> heading, which skipped a heading level on pages whose surrounding section used <code>&lt;h2&gt;</code>.</p>
<p>Wiring <code>useFormErrorFocus()</code> (<code>hooks/useFormErrorFocus.ts</code>) calls <code>clearPendingFocus()</code> at submit start and <code>requestErrorFocus(emailInputRef)</code> on schema validation failure. Because <code>useFormErrorFocus</code> runs <code>element?.focus()</code> inside a post-commit <code>useEffect</code>, the <code>focus</code> event listener in <code>__tests__/a11y-live-regions-and-form-focus.test.tsx</code> (lines 321 to 351) observes <code>aria-invalid="true"</code>, a populated <code>aria-describedby</code>, and a mounted <code>role="alert"</code> element already in the DOM at the exact moment focus lands. Adding <code>headingLevel?: "h2" | "h3" | "h4"</code> with a default of <code>"h3"</code> lets each host route (such as <code>app/contact/page.tsx</code>) preserve an unbroken heading outline.</p>

<h2>7. Combining runtime contracts and static AST guards</h2>
<p>Accessibility regressions rarely happen because a team ignores WCAG. They happen because keyboard state machines are tedious to reimplement by hand and conditional overlays are easy to miss during visual review. Extracting <code>useRovingTablist</code> removes the boilerplate from tabbed interfaces while making the automatic-versus-manual activation trade-off explicit. Pairing it with a 195-line TypeScript AST test catches unnamed dialogs across 501 component files in milliseconds, before a browser ever boots. When runtime behavior contracts and static compiler checks cover each other's blind spots, accessibility stops depending on who remembers to open every drawer before merging.</p>
`,
};
