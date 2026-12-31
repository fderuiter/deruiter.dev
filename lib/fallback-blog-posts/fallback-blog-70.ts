import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-70",
  slug: "three-view-architectural-guardrails-fitness-functions-and-self-pruning-allowlists",
  title:
    "Enforcing Three-View UI Boundaries with Architectural Fitness Functions, Module-Graph Rules, and Self-Pruning Allowlists",
  dek: "How combining fast source-level fitness checks, error-level module boundary rules, temporary workspace fixture tests, and a one-way self-pruning allowlist stops coding agents from leaking device checks or cross-view imports back into shared game sessions and engines.",
  pillar: "agent-first-dx",
  tags: "agent-first-dx, architecture, fitness-functions, dependency-cruiser, static-analysis, testing, typescript, arcade",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-21T23:00:00.000Z"),
  updated_at: new Date("2026-12-31T04:00:00.000Z"),
  body: `
<p>Splitting a 4,000-line responsive UI component into a headless session and dedicated desktop, tablet, and phone views is only half the work. Keeping that split intact three weeks later requires executable architectural fitness functions: pairing fast source-level checks, module-graph boundary rules, temporary workspace fixture tests, and a self-pruning allowlist ratchet stops coding agents and human contributors alike from quietly leaking device checks or cross-view imports back into shared sessions and engines.</p>

<p>The regression always looks harmless in a small pull request. Someone opens a fix for a button alignment issue on a narrow screen. Without an automated boundary gate, the fastest patch is almost always to drop a phone-detection hook inside a shared session, import a layout fragment directly from the desktop view into the tablet view, or shrink a phone HUD label down to 10 pixels so it stops wrapping. Every one of those edits compiles cleanly, passes unit tests, and quietly rebuilds the exact tangled branching you spent a week removing.</p>

<p>In an earlier post, <a href="/blog/one-game-three-screens">One Game, Three Screens</a>, I walked through the first Retro Labyrinth refactor across <a href="/arcade">/arcade</a>: extracting 57 files into one headless session and dedicated views while verifying gameplay parity through recorded replays, pixel diffs at 1024, 1280, and 1440 pixels, and non-retried end-to-end runs. That article focused on moving runtime code without altering game behavior. This post covers the static enforcement layer that keeps that three-view boundary standing across twelve arcade games and dozens of subsequent pull requests.</p>

<h2>1. Architectural fitness functions and W3C interaction media features</h2>

<p>Two external references shaped how we designed these guardrails: one on automating architectural invariants, and one on where device classification belongs in a modern browser.</p>

<p>On the <a href="https://www.thoughtworks.com/radar/techniques/architectural-fitness-function">Thoughtworks Technology Radar entry for architectural fitness functions</a>, citing Neal Ford, Rebecca Parsons, and Patrick Kua in <em>Building Evolutionary Architectures</em>, an architectural fitness function is defined as any mechanism that provides an objective integrity assessment of an architectural characteristic. Written prose in a design record or wiki page can explain why sessions should stay device-agnostic, yet prose degrades the moment a codebase moves quickly. Coding agents in particular read the nearest files they are editing, mimic local patterns, and optimize for making the current test pass. Turning an architectural rule into a deterministic check that runs in CI and local diagnostics converts a social convention into a fast, repeatable gate.</p>

<p>The second reference is <a href="https://www.w3.org/TR/mediaqueries-4/#mf-interaction">W3C Media Queries Level 4, Section 7 (Interaction Media Features)</a>, specifically Section 7.1 on pointer and any-pointer. The specification defines primary pointer accuracy with three values (none, coarse, and fine) alongside a separate query for testing all available pointing mechanisms on the host. Distinguishing primary pointer accuracy from viewport size matters because modern devices do not map cleanly to a single user-agent bucket: an iPad in Split View has a coarse pointer and a narrow pane, a touchscreen laptop has both fine and coarse inputs, and a desktop browser zoomed to 200% has a fine pointer inside a compact CSS viewport.</p>

<p>In our arcade cabinet architecture, one pure form-factor classifier owns that entire decision. Space comes first, then primary pointer: any viewport with a short side of 500 pixels or less or a width under 744 pixels resolves to the phone view regardless of pointer, protected by a 24-pixel hysteresis band so resizing near a boundary does not flicker back and forth. Above those dimensions, a coarse primary pointer resolves to the tablet view and a fine primary pointer resolves to the desktop view. Because the outer cabinet calls that classifier once to pick which view mounts, sessions, engines, and individual views have no reason to query the viewport or pointer themselves.</p>

<h2>2. Five source-level fitness rules inside the workspace diagnostic suite</h2>

<p>The source-level fitness function runs inside our local and CI repository diagnostic suite under the architecture category, pointing failures directly at the corresponding architectural invariant documentation. On every run, it evaluates five concrete rules across the arcade workspace.</p>

<h3>Rule 1: Every registered game declares three views and links gated views to a tracking issue</h3>

<p>A single game registry serves as the source of truth for all 12 registered arcade games. Each entry declares a view-readiness map covering desktop, tablet, and phone, marking each target as either ready or gated. Right now, two games are ready across all three form factors and ten games remain gated on phone while their dedicated phone layouts are built.</p>

<p>The fitness check parses the registry directly from source (handling both inline object literals and shared readiness constants) and enforces two invariants: every game must declare all three form factors as ready or gated, and any game that still gates a view must include a numeric tracking issue number pointing to the work that ships it. A missing registry or an empty parse fails immediately so a formatting change cannot silently zero out the check.</p>

<h3>Rule 2: Dedicated views never import another view</h3>

<p>Each game's desktop, tablet, and phone views live in a dedicated views folder, while shared presentation primitives (HUD rows, canvas painters, dialogs) belong in a shared parts folder. If a tablet view imports a desktop view to reuse a layout fragment, the dynamic-import boundary collapses and a phone or tablet bundle starts pulling desktop code.</p>

<p>The guard scans every game view file and inspects both static imports and dynamic import calls. It explicitly allows imports from the shared arcade cabinet plumbing while rejecting both path-alias imports targeting a game's views folder and relative sibling imports pointing at another view file in the same directory.</p>

<h3>Rule 3: Sessions, engines, and views never read the device</h3>

<p>Once the outer cabinet picks the view, no session hook, game engine, or view component should inspect viewport width or touch hooks to branch behavior. The guard collects three file sets across the workspace: every game view file, every game session module, and every game engine directory (including explicit path mappings for games whose engine folder name differs from their route slug).</p>

<p>Every file in that combined set is scanned against five banned device-read patterns: phone detection hooks, cabinet touch hooks, generic touch-device hooks, raw browser media-query calls, and min-width or max-width CSS media queries.</p>

<p>Notice what is intentionally absent from that banned list. Accessibility preference queries such as checking for reduced motion pass cleanly because neither the hook name nor the media feature matches any of the five banned device patterns. A view or session can still respect reduced-motion preferences while being blocked from branching on screen width or touch capability.</p>

<h3>Rule 4: Phone views enforce a 12-pixel text floor</h3>

<p>Tiny HUD badges are tempting on narrow screens, and 9-pixel to 11-pixel labels fail legibility checks quickly on real phones. Any phone view component containing arbitrary 9 px, 10 px, or 11 px text utility classes fails the check immediately, while desktop and tablet views are untouched by this phone-specific floor.</p>

<h3>Rule 5: Multi-view cabinets generate controls from the action map</h3>

<p>During the original Retro Labyrinth extraction, generating cabinet control legends from the game's action map caught a real drift bug where the visible control legend listed keys 1 through 3 while the engine read keys 1 through 5. To stop hand-written inline control lists from creeping back into new game wrappers, the guard scans every game client wrapper that passes a multi-view configuration to the cabinet. If that wrapper defines an inline array literal for its control legend instead of deriving controls from the game's shared action map, the check fails and directs the author to the action-map helper.</p>

<h2>3. Companion module-graph boundary rules</h2>

<p>Fast source scans catch inline browser media-query calls, JSX props, and utility classes that a module-graph tool never inspects. On the other side, regex scans only inspect specifier strings in one file at a time. They do not resolve TypeScript path aliases, barrel re-exports, or architectural boundaries on shared parts folders.</p>

<p>To cover module-graph edges with full TypeScript resolution, our boundary linter enforces three companion error-level rules:</p>

<table>
  <thead>
    <tr>
      <th>Module-graph rule</th>
      <th>Forbidden edge</th>
      <th>Architectural defect prevented</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Views stay apart</td>
      <td>Any desktop, tablet, or phone view importing another view for the same game.</td>
      <td>Resolves aliased and relative paths across the full module graph so sibling views can never pull each other into the wrong bundle.</td>
    </tr>
    <tr>
      <td>Sessions read no device</td>
      <td>Any game session module importing form-factor, touch-context, input-modality, immersive-mobile, or media-query hooks.</td>
      <td>Catches barrel re-exports and aliased local hook names that a plain text pattern would miss.</td>
    </tr>
    <tr>
      <td>Shared parts import no view</td>
      <td>Any shared widget inside a game's parts folder importing a file from that game's views folder.</td>
      <td>Blocks an inversion where a shared component drags view-specific code into all three form factors.</td>
    </tr>
  </tbody>
</table>

<p>Together, the two layers reinforce each other cleanly. The module-graph linter guards structural import edges across aliases and barrels, while the workspace diagnostic catches inline browser APIs, registry completeness, legibility floors, and inline control legends.</p>

<h2>4. The self-pruning allowlist ratchet</h2>

<p>Real migrations rarely finish in one commit. During the Retro Labyrinth rollout, the phone view temporarily needed to read the cabinet's touch state so a narrow desktop browser window controlled with a mouse would keep desktop controls until the broader input-modality follow-up landed. Hard-coding an unconditional skip for that file would solve today's CI failure and create a permanent blind spot tomorrow: once the follow-up finishes and the file stops reading cabinet touch state, nobody remembers to delete the exemption, and a later pull request can re-introduce a banned device read without triggering an alert.</p>

<p>A self-pruning allowlist prevents temporary exemptions from turning into permanent exceptions by ratcheting in one direction:</p>

<ol>
  <li>Every allowlist row maps a repository-relative file path to its tracking issue number.</li>
  <li>During the workspace scan, when a file triggers a rule violation and appears in the allowlist, the reporter suppresses that failure and records the file path in a used-exemptions set.</li>
  <li>After scanning every view, session, and engine, the check loops over the allowlist. If any listed file still exists on disk and was never added to the used-exemptions set, the check fails CI with an explicit message instructing the author to remove that stale allowlist row in the same pull request.</li>
</ol>

<p>Once the cleanup pull request removes the device read from that phone view, CI refuses to go green until the exemption row is deleted too. The moment the row disappears, the file is permanently held to the full guardrail.</p>

<h2>5. Verifying every rule with temporary workspace fixtures</h2>

<p>A guardrail that only runs against the live repository is easy to break silently when someone edits a pattern. Our guardrail test suite verifies both the live workspace and isolated failure scenarios built inside temporary directories created per test and cleaned up after each run.</p>

<p>A small fixture builder writes one minimal clean game with a valid registry entry, engine module, session hook, desktop view, phone view, and client wrapper, then overlays only the exact files a given test case wants to break. Across 18 individual test cases, the suite exercises every branch of the fitness function: clean fixtures, live repository parity, gated views missing a tracking issue, games declaring fewer than three views, cross-view imports by both alias path and relative sibling, the allowance for shared cabinet plumbing, all five banned device reads across sessions, engines, and views, the reduced-motion exemption, sub-12-pixel text in phone views versus desktop views, inline control lists on a multi-view cabinet, and both halves of the self-pruning allowlist ratchet.</p>

<h2>6. Honest trade-offs: fast source scans versus AST and graph enforcement</h2>

<p>Splitting architectural enforcement between fast source scans and module-graph boundary rules is a pragmatic compromise, and it helps to be candid about where each approach leaks.</p>

<p>First, regex-based source scans are fast and dependency-free. Reading a few dozen arcade files takes milliseconds, so the check runs on every local verification pass without booting a TypeScript compiler. The price of that speed is syntax blindness. A commented-out line mentioning a phone hook or a string literal containing a max-width media query will trigger a false positive. In the opposite direction, the text-floor pattern only matches arbitrary 9 px, 10 px, and 11 px utility classes, so an 8 px class or a custom stylesheet rule setting font size to 10 px slips past it. Similarly, matching inline control array literals in JSX props misses an author who hoists an inline array into a local constant before passing it to the cabinet, even though doing so violates single-source action maps.</p>

<p>Second, module-graph enforcement solves aliasing, re-exports, and indirect reachability cleanly, yet it operates strictly on module edges. It cannot inspect JSX props, inline browser media-query calls, utility class names, or data declarations inside the game registry. It also has to resolve TypeScript configuration and build the repository module graph, which takes seconds rather than milliseconds. Neither tool replaces the other: the module-graph linter guards structural edges that text patterns cannot resolve reliably, while the source scan catches local usage patterns that module graphs cannot see.</p>

<p>Third, a full TypeScript AST pass would eliminate comment and string false positives and allow inspecting constant initializers for inline control arrays. We deliberately held off on adding an AST pass to this check because the arcade surface is compact, the five patterns stay readable in a couple hundred lines, and every known false-positive edge case (such as reduced-motion queries and shared cabinet plumbing) is small enough to pin down directly in fixture tests. If false positives ever start forcing awkward workarounds in real game code, swapping the body of the checker to a TypeScript AST walk is a local change behind the exact same temporary-workspace fixture suite.</p>

<p>Fourth, file-level allowlists carry their own risk. While a file sits in the allowlist, the reporter suppresses every device-read, cross-view import, and text-floor violation in that file rather than only the single documented exception. Keeping the allowlist to one file, tying every entry to a tracking issue, and failing CI as soon as the file becomes clean limits that exposure, though any long-lived allowlist with several entries would warrant scoping exemptions by both file path and rule identifier.</p>

<h2>7. Practical blueprint for multi-view repositories</h2>

<p>If your team works with coding agents across a multi-view frontend, five practices from this setup transfer directly:</p>

<ol>
  <li>Centralize form-factor classification into one pure function keyed by viewport space first and W3C primary pointer accuracy second, with hysteresis on size transitions, so views and sessions never need their own device checks.</li>
  <li>Pair fast source scans (for inline browser APIs, registry completeness, and legibility floors) with module-graph rules (for view isolation, shared parts boundaries, and aliased hook imports).</li>
  <li>Keep accessibility preference queries such as reduced motion explicitly allowed and covered by a regression test so device-read bans never discourage accessible motion handling.</li>
  <li>Require every temporary exemption in an allowlist to name a tracking issue, and make the check fail automatically once an allow-listed file becomes clean so technical debt cannot hide indefinitely.</li>
  <li>Test every guardrail rule against temporary workspace fixtures alongside the live repository so pattern edits and new exemptions cannot quietly disable a check.</li>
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
