import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-70",
  slug: "three-view-architectural-guardrails-fitness-functions-and-self-pruning-allowlists",
  title:
    "Enforcing three-view UI boundaries with DX Doctor fitness functions, dependency-cruiser, and a self-pruning allowlist",
  dek: "How checkArcadeThreeViews, three error-level dependency-cruiser rules, temporary workspace fixture tests, and a self-pruning THREE_VIEW_ALLOWLIST ratchet stop coding agents from leaking device checks or cross-view imports back into shared sessions and engines.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, architecture, fitness-functions, dependency-cruiser, static-analysis, testing, typescript, arcade",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-21T23:00:00.000Z"),
  updated_at: new Date("2026-12-21T23:00:00.000Z"),
  body: `
<p>Splitting a 4,000-line responsive UI component into a headless session and dedicated views is only half the work. The harder problem shows up three weeks later, when you or one of your coding agents open a pull request to fix a button alignment bug on a narrow screen. Without an automated boundary check, the fastest fix is almost always to drop a <code>usePhone()</code> call inside a shared session hook, import a helper directly from <code>DesktopView.tsx</code> into <code>TabletView.tsx</code>, or shrink a phone label down to <code>text-[10px]</code> so it stops wrapping. Every one of those edits compiles cleanly, passes unit tests, and quietly rebuilds the exact tangled branching you spent a week removing.</p>
<p>In an earlier post, <a href="/blog/one-game-three-screens">One Game, Three Screens</a>, I walked through the first Retro Labyrinth refactor: extracting 57 files into one headless session and dedicated views while verifying gameplay parity through recorded replays, pixel diffs at 1024, 1280, and 1440 pixels, and non-retried Playwright runs. That article focused on moving runtime code without altering game behavior. It stopped short of the static enforcement layer that keeps the architecture intact across twelve games and dozens of subsequent pull requests.</p>
<p>This post covers that enforcement layer in full. It documents how ADR 0062 turns our three-view split into executable checks across <code>lib/dx/three-view-guard.ts</code>, <code>lib/dx/doctor.ts</code>, and <code>.dependency-cruiser.cjs</code>, how <code>THREE_VIEW_ALLOWLIST</code> fails CI the moment an exception goes stale, and how <code>__tests__/three-view-guard.test.ts</code> verifies each rule against temporary workspace fixtures.</p>

<h2>1. Architectural fitness functions and W3C interaction media features</h2>
<p>Two primary external references shaped how we built these checks: one on how to automate architectural invariants, and one on where device detection belongs in a modern browser.</p>
<p>On the <a href="https://www.thoughtworks.com/radar/techniques/architectural-fitness-function">Thoughtworks Technology Radar entry for architectural fitness functions</a>, citing Neal Ford, Rebecca Parsons, and Patrick Kua in <em>Building Evolutionary Architectures</em>, an architectural fitness function is defined as any mechanism that provides an objective integrity assessment of some architectural characteristic. Written prose in an ADR or a wiki page can explain why sessions should stay device-agnostic, yet prose degrades as soon as a codebase changes quickly. Coding agents in particular read the nearest files they are editing, follow local patterns, and optimize for making the current test pass. Turning an architectural rule into a deterministic check that runs in CI and in local diagnostics converts a social convention into a fast, repeatable gate.</p>
<p>The second reference is <a href="https://www.w3.org/TR/mediaqueries-4/#mf-interaction">W3C Media Queries Level 4, Section 7 (Interaction Media Features)</a>, specifically Section 7.1 on <code>pointer</code> and <code>any-pointer</code>. The specification defines <code>pointer</code> with three values (<code>none</code>, <code>coarse</code>, and <code>fine</code>) describing the presence and accuracy of the primary pointing device, alongside <code>any-pointer</code> for testing all available pointing mechanisms on the host. Distinguishing primary pointer accuracy from viewport size matters because modern devices do not map cleanly to a single user-agent bucket: an iPad in Split View has a coarse pointer and a narrow pane, a touchscreen laptop has both fine and coarse inputs, and a desktop browser zoomed to 200% has a fine pointer inside a compact CSS viewport.</p>
<p>Inside this repository, <code>lib/arcade/form-factor.ts</code> concentrates that decision into one pure classifier, <code>classifyFormFactor(input, previous)</code>. Space comes first, then primary pointer: any viewport with a short side of 500 px or less or a width under 744 px resolves to <code>"phone"</code> regardless of pointer, with a 24 px hysteresis band (<code>FORM_FACTOR_HYSTERESIS</code>) so resizing near a boundary does not flicker back and forth. Above those dimensions, a coarse primary pointer resolves to <code>"tablet"</code> and a fine primary pointer resolves to <code>"desktop"</code>. Because the cabinet calls that classifier once to pick which view mounts, sessions, engines, and individual views have no reason to query the viewport or pointer themselves.</p>

<h2>2. Inside checkArcadeThreeViews and DX Doctor wiring</h2>
<p>The source-level fitness function lives in <code>lib/dx/three-view-guard.ts</code> (lines 143 to 265), exported as <code>checkArcadeThreeViews(root: string)</code>. It returns a standard <code>DiagnosticCheckResult</code> with check ID <code>"arcade-three-view-guardrails"</code> and category <code>"architecture"</code>. Wiring it into DX Doctor takes three lines in <code>lib/dx/doctor.ts</code>: importing <code>checkArcadeThreeViews</code> at line 73, mapping <code>"arcade-three-view-guardrails": 3</code> inside <code>AGENTS_SECTION_BY_CHECK</code> at line 141 so failures point directly at section 3 of <code>AGENTS.md</code>, and invoking <code>checkArcadeThreeViews(root)</code> inside <code>runDiagnostics</code> at line 5344.</p>
<p>When a developer or coding agent runs verification locally or in CI, <code>checkArcadeThreeViews</code> evaluates five concrete rules over the workspace.</p>

<h3>Rule 1: Every registered game declares three views and links gated views to an epic</h3>
<p><code>lib/arcade/registry.ts</code> is the single source of truth for all 12 registered arcade games in <code>ARCADE_REGISTRY</code> (lines 75 to 186). Each entry declares a <code>views</code> map covering <code>desktop</code>, <code>tablet</code>, and <code>phone</code>, where each value is either <code>"ready"</code> or <code>"gated"</code>. On <code>main</code>, two games use <code>READY_EVERYWHERE</code> (<code>trial-and-error</code> and <code>meme-vault</code>) and ten games use <code>GATED_ON_PHONE</code> (<code>working-with-duck</code>, <code>laser-loon</code>, <code>quasi-puzzler</code>, <code>garmin-watch</code>, <code>clinical-chaos</code>, <code>study-director</code>, <code>patty-drive-thru</code>, <code>for-better-or-bulk</code>, <code>retro-labyrinth</code>, and <code>protocol-drift</code>).</p>
<p><code>checkArcadeThreeViews</code> parses <code>ARCADE_REGISTRY</code> directly from source (resolving both inline object literals and shared constants like <code>GATED_ON_PHONE</code>) and enforces two invariants: every game must declare all three keys as <code>"ready"</code> or <code>"gated"</code>, and any game that still gates a view must include a numeric <code>epic</code> pointing to the tracking issue that ships it. A missing registry or an empty parse fails immediately so a formatting change cannot silently zero out the check.</p>

<h3>Rule 2: Views under <code>components/&lt;game&gt;/views/</code> never import another view</h3>
<p>Each game's views live under <code>components/&lt;game&gt;/views/</code>, while shared presentation primitives (HUD rows, canvas painters, dialogs) belong in <code>components/&lt;game&gt;/parts/</code>. If <code>TabletView.tsx</code> imports <code>DesktopView.tsx</code> to reuse a layout fragment, the dynamic-import boundary collapses and a phone or tablet bundle starts pulling desktop code.</p>
<p>The guard scans every TypeScript file under <code>components/**/views/</code> (excluding the shared cabinet directory <code>components/arcade/views/</code>) and inspects both static <code>from "..."</code> specifiers and dynamic <code>import("...")</code> calls through <code>importsAView</code>:</p>

<pre><code class="language-ts">// lib/dx/three-view-guard.ts (lines 128-135)
/** Whether an import specifier reaches into a game's \`views/\` folder. */
function importsAView(specifier: string): boolean {
  // The shared cabinet plumbing (\`defineGameViews\`) is not a game's view.
  if (specifier.startsWith("@/components/arcade/views")) return false;
  if (/(^|\/)views\//.test(specifier)) return true;
  // Inside a views folder, a sibling file is another view.
  return /^\.\/[^/]+$/.test(specifier);
}</code></pre>

<p>That explicit allowance for <code>@/components/arcade/views</code> keeps shared cabinet plumbing such as <code>defineGameViews</code> legal while blocking both alias paths (<code>@/components/demo/views/DesktopView</code>) and relative sibling imports (<code>./PhoneView</code>).</p>

<h3>Rule 3: Sessions, engines, and views never read the device</h3>
<p>Once the cabinet picks the view, no session hook, game engine, or view component should inspect viewport width or touch hooks to branch behavior. <code>checkArcadeThreeViews</code> collects three file sets: all game view files under <code>components/**/views/</code>, all session modules matching <code>*Session.ts(x)</code> outside <code>components/arcade/</code>, and all engine files under <code>lib/&lt;slug&gt;</code> plus five explicit overrides in <code>ENGINE_PATHS</code> (lines 43 to 52) for games whose engine directories differ from their slug (<code>retro-labyrinth</code>, <code>clinical-chaos</code>, <code>garmin-watch</code>, <code>quasi-puzzler</code>, and <code>working-with-duck</code>).</p>
<p>Every file in that combined set is checked against five banned patterns in <code>DEVICE_READS</code>:</p>

<pre><code class="language-ts">// lib/dx/three-view-guard.ts (lines 21-34)
/** Device reads a session, an engine or a view must not make. */
const DEVICE_READS: ReadonlyArray&lt;{
  readonly name: string;
  readonly pattern: RegExp;
}&gt; = [
  { name: "usePhone", pattern: /\busePhone\b/ },
  { name: "useCabinetTouch", pattern: /\buseCabinetTouch\b/ },
  { name: "useTouchDevice", pattern: /\buseTouchDevice\b/ },
  { name: "matchMedia", pattern: /\bmatchMedia\b/ },
  {
    name: "a width media query",
    pattern: /\((?:min|max)-(?:device-)?width\s*:/,
  },
];</code></pre>

<p>Notice what is intentionally absent from <code>DEVICE_READS</code>. The generic <code>useMediaQuery</code> hook is not banned by name in this scan, and accessibility preference queries such as <code>useMediaQuery("(prefers-reduced-motion: reduce)")</code> pass cleanly because neither the hook name nor the media feature matches any of the five patterns. A view or session can still respect reduced-motion preferences while being blocked from calling raw <code>window.matchMedia</code> or testing <code>min-width</code> and <code>max-width</code> breakpoints.</p>

<h3>Rule 4: Phone views enforce a 12 px text floor</h3>
<p>Small HUD badges are tempting on narrow screens, and 9 px to 11 px labels fail legibility checks quickly on real phones. Line 37 of <code>lib/dx/three-view-guard.ts</code> defines <code>SUB_FLOOR_TEXT = /\btext-\[(?:9|10|11)px\]/</code>. At lines 228 to 230, any file matching <code>/\/views\/Phone[^/]*\.tsx$/</code> that contains <code>SUB_FLOOR_TEXT</code> fails with a violation, while desktop and tablet views are untouched by this floor.</p>

<h3>Rule 5: Cabinets with views generate controls from the action map</h3>
<p>In <code>One Game, Three Screens</code>, generating cabinet control lists from the game's action map caught a real drift bug where the visible control legend listed keys 1 to 3 while the engine read keys 1 to 5. To stop inline lists from reappearing in new wrappers, lines 233 to 241 scan every <code>components/**/*Client.tsx</code> file that passes a <code>views={</code> prop to <code>PlayCabinet</code>. If that same file contains <code>controls={[{</code>, the check fails and directs the author to pass <code>controlsFromActions(&lt;the game's action map&gt;)</code> from <code>lib/arcade/input/actions.ts</code> (line 496), which maps each group in the game's <code>ActionMap</code> into cabinet rows automatically.</p>

<h2>3. Companion boundary rules in .dependency-cruiser.cjs</h2>
<p>Fast source regexes catch inline calls like <code>window.matchMedia</code>, JSX props like <code>controls={[{...}]}</code>, and Tailwind utility classes like <code>text-[10px]</code> that a module-graph tool never sees. On the other side, regexes only inspect specifier strings in one file at a time. They do not resolve TypeScript path aliases, barrel re-exports, or architectural boundaries on shared <code>parts/</code> directories.</p>
<p>To cover module-graph edges with full TypeScript resolution, <code>.dependency-cruiser.cjs</code> (lines 78 to 107) defines three companion error-level rules enforced by <code>npm run lint:boundaries</code>:</p>

<pre><code class="language-js">// .dependency-cruiser.cjs (lines 78-107)
    {
      name: "arcade-views-stay-apart",
      comment:
        "A game's desktop, tablet and phone views never import each other; shared presentation goes in the game's parts/ (ADR 0062).",
      severity: "error",
      from: {
        path: "^components/([^/]+)/views/(Desktop|Tablet|Phone)View\\.tsx$",
      },
      to: { path: "^components/$1/views/(Desktop|Tablet|Phone)View\\.tsx$" },
    },
    {
      name: "arcade-session-reads-no-device",
      comment:
        "A game session never reads the viewport, pointer or form factor; choosing the view is the only device branch (ADR 0062).",
      severity: "error",
      from: {
        path: "^(components|lib)/.*/(use[A-Z][A-Za-z]*Session|session)\\.tsx?$",
      },
      to: {
        path: "^(components/arcade/mobile/(index|immersive|input-modality|CabinetTouchContext|useFormFactor)\\.tsx?|hooks/useMediaQuery\\.tsx?)$",
      },
    },
    {
      name: "arcade-parts-import-no-view",
      comment:
        "A game's parts/ are shared by all three views, so they never import a view (ADR 0062).",
      severity: "error",
      from: { path: "^components/([^/]+)/parts/" },
      to: { path: "^components/$1/views/" },
    },</code></pre>

<p>The two layers reinforce each other cleanly. <code>arcade-views-stay-apart</code> resolves aliased and relative paths between <code>DesktopView.tsx</code>, <code>TabletView.tsx</code>, and <code>PhoneView.tsx</code> across the resolved graph. <code>arcade-parts-import-no-view</code> prevents a subtle inversion that <code>three-view-guard.ts</code> does not scan for: a shared widget inside <code>components/&lt;game&gt;/parts/</code> importing a view component and dragging view-specific code into every other view. And <code>arcade-session-reads-no-device</code> blocks session files under both <code>components/</code> and <code>lib/</code> from importing <code>useFormFactor</code>, <code>CabinetTouchContext</code>, <code>input-modality</code>, <code>immersive</code>, or <code>hooks/useMediaQuery</code>, catching barrel imports from <code>components/arcade/mobile/index</code> even if the caller aliases the imported hook to a different local name.</p>

<h2>4. The self-pruning THREE_VIEW_ALLOWLIST ratchet</h2>
<p>Real migrations rarely finish in one commit. During the Retro Labyrinth rollout, <code>components/retro-labyrinth/views/PhoneView.tsx</code> still needed to read the cabinet's touch state so a narrow desktop window controlled with a mouse keeps desktop controls (tracked under issues #2917 and #2968, within epic #2375). Hard-coding an unconditional skip for that file would solve today's CI failure and create a permanent blind spot tomorrow: once the epic finishes and the file stops reading cabinet touch state, nobody remembers to delete the exemption, and a later PR can re-introduce a banned device read without triggering an alert.</p>
<p><code>THREE_VIEW_ALLOWLIST</code> in <code>lib/dx/three-view-guard.ts</code> (lines 59 to 63 and 194 to 249) prevents exemptions from turning into permanent exceptions by ratcheting in one direction:</p>

<pre><code class="language-ts">// lib/dx/three-view-guard.ts (lines 59-63 and 194-249, excerpt)
export const THREE_VIEW_ALLOWLIST: Readonly&lt;Record&lt;string, number&gt;&gt; = {
  // The phone view reads the cabinet's touch state: a phone-sized window
  // worked with a mouse keeps the desktop controls (#2917, #2968).
  "components/retro-labyrinth/views/PhoneView.tsx": 2375,
};

const report = (file: string, problem: string) =&gt; {
  if (file in THREE_VIEW_ALLOWLIST) {
    allowed.add(file);
    return;
  }
  details.push(\`\${file}: \${problem}\`);
};

// After scanning all views, sessions, and engines:
for (const [file, epic] of Object.entries(THREE_VIEW_ALLOWLIST)) {
  if (!allowed.has(file) &amp;&amp; fs.existsSync(path.join(root, file))) {
    details.push(
      \`\${file} is allow-listed (#\${epic}) but no longer breaks a rule; remove its THREE_VIEW_ALLOWLIST row.\`
    );
  }
}</code></pre>

<p>The control loop is small and strict. Every row in <code>THREE_VIEW_ALLOWLIST</code> maps a repository-relative file path to its tracking epic number. While the file still triggers a violation, <code>report()</code> suppresses the failure and inserts the path into the <code>allowed</code> set. When the cleanup PR finally removes the device read from <code>PhoneView.tsx</code>, <code>allowed.has(file)</code> evaluates to <code>false</code>, the file still exists on disk, and <code>checkArcadeThreeViews</code> fails CI with an explicit instruction to delete that allowlist row in the same pull request. Once the row is gone, the file is permanently held to the full guardrail.</p>

<h2>5. Verifying every rule with temporary workspace fixtures</h2>
<p>A guardrail that only runs against the live repository is easy to break silently when someone edits a regex. In <code>__tests__/three-view-guard.test.ts</code> (lines 1 to 193), the test suite verifies both the real workspace (<code>checkArcadeThreeViews(process.cwd())</code>) and isolated failure scenarios using temporary directories created with <code>fs.mkdtempSync(path.join(os.tmpdir(), "three-views-"))</code> and cleaned up in <code>afterEach</code>.</p>
<p>The <code>fixture(files)</code> helper writes one minimal clean game (<code>demo</code>) with a valid registry entry, engine file, session hook, <code>DesktopView.tsx</code>, <code>PhoneView.tsx</code>, and <code>DemoClient.tsx</code>, then overlays only the files a specific test wants to break:</p>

<pre><code class="language-ts">// __tests__/three-view-guard.test.ts (lines 121-148 and 183-191)
  it.each([
    ["usePhone", "const phone = usePhone();"],
    ["useCabinetTouch", "const touch = useCabinetTouch();"],
    ["useTouchDevice", "const touch = useTouchDevice();"],
    ["matchMedia", 'window.matchMedia("(pointer: coarse)");'],
    ["a width media query", 'useMediaQuery("(max-width: 767px)");'],
  ])("fails a session, an engine or a view that reads %s", (name, line) =&gt; {
    const root = fixture({
      "components/demo/useDemoSession.ts": \`\${line}\n\`,
      "lib/demo/engine.ts": \`\${line}\n\`,
      "components/demo/views/DesktopView.tsx": \`\${line}\n\`,
    });
    expect(details(root).sort()).toEqual(
      [
        \`components/demo/useDemoSession.ts: a session reads the device (\${name}); the cabinet picks the view.\`,
        \`lib/demo/engine.ts: an engine reads the device (\${name}); the cabinet picks the view.\`,
        \`components/demo/views/DesktopView.tsx: a view reads the device (\${name}); the cabinet picks the view.\`,
      ].sort()
    );
  });

  it("allows a reduced-motion query", () =&gt; {
    const root = fixture({
      "components/demo/useDemoSession.ts":
        'useMediaQuery("(prefers-reduced-motion: reduce)");\n',
    });
    expect(checkArcadeThreeViews(root).status).toBe("pass");
  });

  it("skips an allow-listed file, and reports the row once the file is clean", () =&gt; {
    const [file, epic] = Object.entries(THREE_VIEW_ALLOWLIST)[0]!;
    const dirty = fixture({ [file]: "const phone = usePhone();\n" });
    expect(checkArcadeThreeViews(dirty).status).toBe("pass");
    const clean = fixture({ [file]: "export const View = () =&gt; null;\n" });
    expect(details(clean)).toEqual([
      \`\${file} is allow-listed (#\${epic}) but no longer breaks a rule; remove its THREE_VIEW_ALLOWLIST row.\`,
    ]);
  });</code></pre>

<p>Across 12 test blocks expanding to 18 individual test cases, the suite exercises every branch of <code>checkArcadeThreeViews</code>: clean fixtures, live repository parity, gated views missing an <code>epic</code>, games declaring fewer than three views, cross-view imports by both alias path and relative sibling, the exemption for <code>@/components/arcade/views</code>, all five banned device reads across sessions, engines, and views, the <code>prefers-reduced-motion</code> exemption, <code>text-[9px]</code> through <code>text-[11px]</code> in phone views versus desktop views, inline <code>controls={[...]}</code> on a multi-view cabinet, and both halves of the <code>THREE_VIEW_ALLOWLIST</code> ratchet.</p>

<h2>6. Honest trade-offs: fast regex scans versus AST and graph enforcement</h2>
<p>Splitting architectural enforcement between regex-based source scans in DX Doctor and module-graph rules in <code>.dependency-cruiser.cjs</code> is a pragmatic compromise, and it helps to be candid about where each approach leaks.</p>
<p>First, regex scans in <code>lib/dx/three-view-guard.ts</code> are fast and dependency-free. Walking a few dozen arcade files with <code>fs.readFileSync</code> takes milliseconds, so <code>checkArcadeThreeViews</code> can run inside <code>runDiagnostics</code> on every local verification pass without parsing a TypeScript program. The price of that speed is syntax blindness. A commented-out line mentioning <code>usePhone</code> or a string literal containing <code>(max-width: 767px)</code> will trigger a false positive. In the opposite direction, <code>SUB_FLOOR_TEXT</code> only matches <code>text-[9px]</code>, <code>text-[10px]</code>, and <code>text-[11px]</code>, so <code>text-[8px]</code> or a CSS rule setting <code>font-size: 10px</code> in a stylesheet will slip past the regex. Similarly, the inline controls check matches <code>controls={[{</code>, so hoisting an inline array literal into a local constant like <code>const INLINE_CONTROLS = [{ key: "Enter", action: "Play" }]</code> and passing <code>controls={INLINE_CONTROLS}</code> would bypass the regex even though it violates the spirit of single-source action maps.</p>
<p>Second, import-graph enforcement in <code>.dependency-cruiser.cjs</code> solves aliasing, re-exports, and indirect reachability cleanly, yet it operates strictly on module edges. It cannot inspect JSX props, inline <code>window.matchMedia</code> calls, Tailwind class names, or data declarations inside <code>ARCADE_REGISTRY</code>. It also requires resolving <code>tsconfig.json</code> and building the module graph across the repository, which takes seconds rather than milliseconds. Neither tool replaces the other: <code>dependency-cruiser</code> guards the structural edges that regexes cannot resolve reliably, while DX Doctor catches the local source patterns that module graphs cannot see.</p>
<p>Third, an AST-based check built on <code>ts.createSourceFile</code> would eliminate comment and string false positives and allow inspecting constant initializers for inline control arrays. We deliberately held off on adding a TypeScript AST pass to <code>three-view-guard.ts</code> because the arcade surface is small, the five regexes have stayed readable in 266 lines, and every known false-positive edge case (like <code>prefers-reduced-motion</code> and <code>@/components/arcade/views</code>) is small enough to pin down directly in unit tests. If false positives start forcing awkward workarounds in real game code, swapping the body of <code>checkArcadeThreeViews</code> to <code>ts.createSourceFile</code> is a local change behind the exact same <code>__tests__/three-view-guard.test.ts</code> fixture suite.</p>
<p>Fourth, file-level allowlists carry their own risk. While <code>components/retro-labyrinth/views/PhoneView.tsx</code> sits in <code>THREE_VIEW_ALLOWLIST</code>, <code>report()</code> suppresses every device-read, cross-view import, and sub-floor text finding in that file, rather than only the single <code>useCabinetTouch</code> read documented in the comment. Keeping the allowlist at one file, tying every row to a tracking epic, and failing CI as soon as the file becomes clean limits that exposure, though any long-lived allowlist with several entries would warrant scoping exemptions by both file path and rule ID.</p>

<h2>7. Practical blueprint for multi-view repositories</h2>
<p>If your team works with coding agents across a multi-view frontend, five practices from this setup transfer directly:</p>
<ol>
  <li>Centralize form-factor classification into one pure function keyed by viewport space first and W3C <code>pointer</code> accuracy second, with hysteresis on size transitions, so views and sessions never need their own device checks.</li>
  <li>Pair fast source scans (for inline DOM APIs, registry completeness, and UI floors) with module-graph rules in <code>dependency-cruiser</code> (for view isolation, shared <code>parts/</code> boundaries, and aliased hook imports).</li>
  <li>Keep accessibility preference queries such as <code>prefers-reduced-motion</code> explicitly allowed and covered by a regression test so device-read bans never discourage accessible motion handling.</li>
  <li>Require every temporary exemption in an allowlist to name a tracking issue, and make the check fail automatically once an allow-listed file becomes clean so technical debt cannot hide indefinitely.</li>
  <li>Test every guardrail rule against temporary workspace fixtures alongside the live repository so regex edits and new exemptions cannot quietly disable a check.</li>
</ol>
<p>Good architecture notes explain why a boundary exists, and executable fitness functions keep that boundary standing after fifty more pull requests land on top of it.</p>

<h2>References</h2>
<ul>
  <li><a href="https://www.thoughtworks.com/radar/techniques/architectural-fitness-function">Thoughtworks Technology Radar: Architectural fitness function (citing Neal Ford, Rebecca Parsons, and Patrick Kua, Building Evolutionary Architectures)</a></li>
  <li><a href="https://www.w3.org/TR/mediaqueries-4/#mf-interaction">W3C Media Queries Level 4: Section 7 Interaction Media Features and Section 7.1 pointer / any-pointer</a></li>
  <li><a href="/blog/one-game-three-screens">One Game, Three Screens (earlier Retro Labyrinth seam extraction and parity write-up)</a></li>
</ul>
`.trim(),
};
