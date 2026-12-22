import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-72",
  slug: "catmull-rom-svg-geospatial-terrain-engine-and-dual-zone-viewports",
  title:
    "Catmull-Rom SVG geospatial terrain rendering: dual-zone viewBox cameras, double-pass trail casing, and reduced-motion kinematics",
  dek: "How converting trail waypoints into SVG cubic Beziers, pairing 2000x1300 and 1200x900 viewBox presets with inverse pointer math, layering 6px casings under 4px difficulty cores, and throttling mobile skier updates to 30 FPS build an interactive ski mountain map without a heavy mapping library.",
  pillar: "browser-graphics-engineering",
  tags: "svg, browser-graphics, splines, catmull-rom, bezier, viewbox, reduced-motion, typescript, react",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-21T23:35:00.000Z"),
  updated_at: new Date("2026-12-21T23:35:00.000Z"),
  body: `
<p>Interactive maps in web apps usually pull in a slippy-tile engine or a WebGL basemap before the first feature ships. That makes sense when you need street-level tiles for an entire continent. It is overkill when you are modeling a single ski area with 56 trails, 10 chairlifts, and 9 points of interest where every run needs keyboard focus, semantic ARIA labels, crisp vector scaling at 3.8x zoom, and custom patrol overlays.</p>
<p>For the Welch Village ski patrol hub documented in <code>adr/0044-welch-village-geospatial-terrain-engine-and-mountain-viewport-architecture.md</code>, I built a self-contained SVG geospatial terrain engine across two modules: pure geometry and calibration math in <code>lib/patrol/welch-data.ts</code> and the interactive viewport in <code>components/patrol/MountainMap.tsx</code>. The patterns below apply to any custom vector map in the browser, whether you are rendering ski runs, transit diagrams, campus floor plans, or trail networks.</p>

<h2>1. Grounding the renderer in SVG 2 and CSS specifications</h2>
<p>Every part of this renderer leans on native browser specifications rather than custom canvas rasterization. Four primary references define the contracts the code relies on:</p>
<ul>
  <li>The <a href="https://www.w3.org/TR/SVG2/paths.html#PathDataCubicBezierCommands">W3C SVG 2 Paths Specification Section 9.3.6 (Cubic Bezier Curve Commands)</a> defines the absolute <code>C x1 y1, x2 y2, x y</code> command that our Catmull-Rom converter emits for every trail segment.</li>
  <li>The <a href="https://www.w3.org/TR/SVG2/coords.html#ViewBoxAttribute">W3C SVG 2 Coordinate Systems Specification Section 8.6 (The viewBox attribute)</a> defines how user-space coordinates map onto the rendered SVG viewport while preserving aspect ratio.</li>
  <li>The <a href="https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/viewBox">MDN Web Docs viewBox reference</a> details how swapping <code>viewBox</code> dimensions rescales user space without rewriting child path coordinates, which underpins our dual-zone camera presets and inverse pointer math.</li>
  <li>The <a href="https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion">MDN Web Docs prefers-reduced-motion reference</a> specifies the <code>@media (prefers-reduced-motion: reduce)</code> query that halts snow particles, chairlift carriers, and radar pings in CSS.</li>
</ul>

<h2>2. Converting Catmull-Rom waypoints to SVG cubic Beziers</h2>
<p>Straight polylines (<code>L</code> commands) make ski runs look like circuit traces, and hand-authoring cubic Bezier control handles for 56 trails is tedious to maintain whenever a waypoint shifts. Catmull-Rom splines solve this cleanly because the curve passes directly through every authored waypoint while deriving smooth tangents from neighboring points.</p>
<p>SVG has no native Catmull-Rom path command, so <code>catmullRomToPath</code> in <code>lib/patrol/welch-data.ts</code> (lines 1584 to 1625) converts each segment <code>(P1, P2)</code> with neighbors <code>P0</code> and <code>P3</code> into exact cubic Bezier control points:</p>
<p><code>CP1 = P1 + (P2 - P0) / 6</code> and <code>CP2 = P2 - (P3 - P1) / 6</code>.</p>

<pre><code class="language-ts">// lib/patrol/welch-data.ts (lines 1584-1625)
export function catmullRomToPath(points: WelchPoint[], closed = false): string {
  if (!points || points.length === 0) {
    return "";
  }
  if (points.length === 1) {
    return \`M \${points[0].x} \${points[0].y}\`;
  }
  if (points.length === 2) {
    return \`M \${points[0].x} \${points[0].y} L \${points[1].x} \${points[1].y}\`;
  }

  let path = \`M \${points[0].x} \${points[0].y}\`;
  const count = closed ? points.length : points.length - 1;

  for (let i = 0; i &lt; count; i++) {
    const p0 = closed
      ? points[(i - 1 + points.length) % points.length]
      : i === 0
        ? points[0]
        : points[i - 1];
    const p1 = points[i % points.length];
    const p2 = points[(i + 1) % points.length];
    const p3 = closed
      ? points[(i + 2) % points.length]
      : i + 2 &gt;= points.length
        ? points[points.length - 1]
        : points[i + 2];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    path += \` C \${cp1x.toFixed(2)} \${cp1y.toFixed(2)}, \${cp2x.toFixed(2)} \${cp2y.toFixed(2)}, \${p2.x} \${p2.y}\`;
  }

  if (closed) {
    path += " Z";
  }

  return path;
}</code></pre>

<p>Two boundary choices matter in practice. First, for open trails (<code>closed = false</code>), the first segment clamps <code>p0</code> to <code>points[0]</code> and the final segment clamps <code>p3</code> to <code>points[points.length - 1]</code> so trails ease smoothly out of the summit unload ramp and into the base area without wild overshoot. Second, rounding control point coordinates with <code>toFixed(2)</code> keeps generated <code>d</code> attributes compact while preserving sub-pixel curve fidelity across zoom levels. Short inputs degrade safely: zero points return an empty string, one point returns a bare <code>M</code> move command, and two points emit a straight <code>L</code> segment.</p>

<h2>3. Dual-zone viewBox camera presets and inverse pointer mapping</h2>
<p>Welch Village splits naturally into two topographic areas: the broad south-facing East and West Slopes (43 trails, 9 chairlifts, 9 POIs) and the tighter, steeper north-facing amphitheater of The Back Bowl (13 trails, 1 chairlift). Cramming both into one fixed canvas shrinks the Back Bowl runs to illegible hairlines on a phone screen.</p>
<p>Instead of maintaining two separate map components, <code>components/patrol/MountainMap.tsx</code> swaps two <code>viewBox</code> presets at lines 168 to 169 and binds them directly to the root <code>&lt;svg&gt;</code> at lines 785 to 797:</p>
<ul>
  <li><code>main</code> (East and West Slopes) uses <code>viewBox="0 0 2000 1300"</code>.</li>
  <li><code>back-bowl</code> (The Back Bowl) uses <code>viewBox="0 0 1200 900"</code>.</li>
</ul>
<p>Pan and zoom sit on a single root <code>&lt;g&gt;</code> transform group at lines 847 to 853, anchored to the center of the active <code>viewBox</code>:</p>

<pre><code class="language-tsx">// components/patrol/MountainMap.tsx (lines 847-853)
&lt;g
  transform={\`translate(\${pan.x}, \${pan.y}) scale(\${zoom})\`}
  style={{
    transformOrigin: \`\${baseWidth / 2}px \${baseHeight / 2}px\`,
    transition: isPanning ? "none" : "transform 0.15s ease-out",
  }}
&gt;</code></pre>

<p>Zoom buttons at lines 384 to 387 step by <code>0.25</code> and clamp strictly between <code>0.35</code> and <code>3.8</code> so users can zoom out far enough to survey an entire slope without losing the mountain in negative space, and zoom in close enough to inspect dense intersections without blowing out stroke geometry. Notice also that CSS transitions turn off while <code>isPanning</code> is true so pointer drags stay locked to the finger or cursor, then re-enable for smooth button clicks, keyboard pans, and incident auto-focus jumps.</p>
<p>To display live terrain altitude under the cursor as a user hovers across the map, <code>handlePointerMove</code> (lines 347 to 363) inverts both the SVG <code>viewBox</code> scaling and the center-anchored camera transform:</p>

<pre><code class="language-ts">// components/patrol/MountainMap.tsx (lines 347-363)
if (svgRef.current) {
  const rect = svgRef.current.getBoundingClientRect();
  const scaleX = baseWidth / rect.width;
  const scaleY = baseHeight / rect.height;
  const svgX = (e.clientX - rect.left) * scaleX;
  const svgY = (e.clientY - rect.top) * scaleY;
  const cx = baseWidth / 2;
  const cy = baseHeight / 2;
  const terrainX = cx + (svgX - cx - pan.x) / zoom;
  const terrainY = cy + (svgY - cy - pan.y) / zoom;
  const elevation = calculateElevationAt(terrainX, terrainY, activeZone);
  setCursorElevation({
    x: Math.round(terrainX),
    y: Math.round(terrainY),
    elevation,
  });
}</code></pre>

<p>Because the root <code>&lt;g&gt;</code> scales around <code>(cx, cy) = (baseWidth / 2, baseHeight / 2)</code> and then applies <code>translate(pan.x, pan.y)</code>, undoing the transform subtracts <code>cx</code> and <code>pan.x</code>, divides by <code>zoom</code>, and adds <code>cx</code> back. The same pointer lifecycle captures on the root <code>&lt;svg&gt;</code> (line 334) rather than child paths and releases on both <code>pointerup</code> and <code>pointercancel</code> (lines 366 to 382), so an interrupted mobile gesture or zone switch never leaves the viewport stuck in drag mode.</p>

<h2>4. Double-pass trail rendering across 56 trails, 10 lifts, and 9 POIs</h2>
<p>Dense trail maps fail visually when colored lines cross contour lines, ridge polygons, or neighboring runs of similar hue. Cartographers solve this with cased lines: a wider dark stroke underneath a narrower colored core. In <code>components/patrol/MountainMap.tsx</code> (lines 1023 to 1133), every trail in <code>zoneTrails</code> renders two stacked <code>&lt;path&gt;</code> elements sharing the same <code>catmullRomToPath(trail.points)</code> string:</p>

<pre><code class="language-tsx">// components/patrol/MountainMap.tsx (lines 1031-1039 and 1107-1133)
const coreColor = isClosed
  ? "#ef4444"
  : getDifficultyCoreColor(trail.difficulty);
const strokeDasharray = isClosed
  ? "4 4"
  : trail.groomed
    ? undefined
    : "8 6";

{/* Pass 1: Casing (6px) */}
&lt;path
  d={pathD}
  fill="none"
  stroke={isNightMode ? "#000000" : "#09090b"}
  strokeWidth="6"
  strokeLinecap="round"
  strokeLinejoin="round"
  opacity={isClosed ? 0.4 : 0.9}
/&gt;

{/* Pass 2: Difficulty Core (4px) with Grooming Style */}
&lt;path
  d={pathD}
  fill="none"
  stroke={coreColor}
  strokeWidth="4"
  strokeLinecap="round"
  strokeLinejoin="round"
  strokeDasharray={strokeDasharray}
  filter={
    isNightMode &amp;&amp; trail.groomed
      ? "url(#floodlightGlow)"
      : undefined
  }
  opacity={isClosed ? 0.6 : 1.0}
/&gt;</code></pre>

<p>That 6px dark casing (<code>#09090b</code> in day mode, <code>#000000</code> in night mode) leaves a clean 1px border on each side of the 4px difficulty core (<code>#10b981</code> green, <code>#0ea5e9</code> blue, <code>#f43f5e</code> black, <code>#be123c</code> double-black, <code>#f59e0b</code> terrain park). Surface condition and closure status then layer onto stroke dashing without inventing extra icons:</p>

<table>
  <thead>
    <tr>
      <th>Trail state</th>
      <th>Dataset count</th>
      <th>Core color and dash pattern</th>
      <th>Night mode treatment</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Groomed corduroy</td>
      <td>31 trails</td>
      <td>Difficulty core, solid 4px stroke (<code>strokeDasharray: undefined</code>)</td>
      <td>Applies <code>url(#floodlightGlow)</code> Gaussian blur composite</td>
    </tr>
    <tr>
      <td>Ungroomed moguls or glades</td>
      <td>25 trails</td>
      <td>Difficulty core, dashed <code>strokeDasharray="8 6"</code></td>
      <td>No floodlight glow, keeping unlit runs visually distinct</td>
    </tr>
    <tr>
      <td>Closed trail (runtime override)</td>
      <td>Dynamic</td>
      <td>Red <code>#ef4444</code> core, tight <code>strokeDasharray="4 4"</code>, casing opacity <code>0.4</code>, core opacity <code>0.6</code>, plus a midpoint <code>CLOSED</code> badge</td>
      <td>Same reduced opacity and red dash override</td>
    </tr>
  </tbody>
</table>

<p>Across the full Welch Village dataset in <code>lib/patrol/welch-data.ts</code>, this pipeline renders 56 trails (43 in <code>main</code>, 13 in <code>back-bowl</code>, 31 groomed and 25 ungroomed), 10 chairlifts (9 in <code>main</code>, 1 in <code>back-bowl</code>), and 9 points of interest (all anchored in <code>main</code>). Because each trail lives inside a focusable <code>&lt;g role="button" tabIndex={0}&gt;</code> with a descriptive <code>aria-label</code> and keyboard <code>Enter</code> / <code>Space</code> handlers (lines 1042 to 1059), screen reader and keyboard users can inspect every run directly on the map.</p>

<h2>5. Elevation calibration, 240x60 sparklines, and the radar minimap</h2>
<p>Elevation numbers stay grounded in Welch Village's real vertical constants declared in <code>lib/patrol/welch-data.ts</code> (lines 78 to 80): <code>SUMMIT_ELEVATION_FT = 1060</code>, <code>BASE_ELEVATION_FT = 700</code>, and <code>VERTICAL_DROP_FT = 360</code>. Two pure helpers turn map geometry into patrol telemetry:</p>
<ul>
  <li><code>calculateElevationAt(_x, y, zone)</code> (lines 1631 to 1648) normalizes vertical position <code>y</code> between zone summit and base bounds (<code>topY = 180</code> to <code>bottomY = 1160</code> in <code>main</code>, and <code>topY = 140</code> to <code>bottomY = 780</code> in <code>back-bowl</code>), clamps <code>t</code> to <code>[0, 1]</code>, and returns <code>Math.round(SUMMIT_ELEVATION_FT - t * VERTICAL_DROP_FT)</code>. Non-finite inputs fall back to <code>BASE_ELEVATION_FT</code>.</li>
  <li><code>calculateAverageGrade(verticalDropFt, lengthFt)</code> (lines 1654 to 1666) guards against non-finite values and zero or negative lengths, then returns <code>Math.round((Math.abs(verticalDropFt) / lengthFt) * 100)</code>.</li>
</ul>
<p>Selecting any trail opens the inspector card and renders a <code>240x60</code> SVG elevation sparkline in <code>components/patrol/MountainMap.tsx</code> (lines 1989 to 2096). Each trail waypoint maps horizontally across <code>x = 20</code> to <code>x = 220</code> via <code>px = 20 + (200 * idx) / (points.length - 1)</code>, samples <code>calculateElevationAt</code> clamped between the trail's <code>baseElevationFt</code> and <code>summitElevationFt</code>, and maps vertically via <code>py = 50 - (clampedElev - BASE_ELEVATION_FT) * 0.1</code>. Since the maximum vertical drop is 360 feet, <code>360 * 0.1 = 36</code> user units, placing the summit right at <code>y = 14</code> and the base at <code>y = 50</code>, matching the two dashed reference gridlines at lines 2007 to 2024.</p>
<p>In the bottom-right corner (lines 1833 to 1918), the collapsible minimap radar inset reuses the exact same <code>viewBox={\`0 0 \${baseWidth} \${baseHeight}\`}</code> and <code>catmullRomToPath(t.points)</code> trails at <code>strokeWidth="10"</code> inside a compact <code>w-40 h-28</code> widget. It projects the active camera viewport onto the minimap with one closed-form rectangle:</p>

<pre><code class="language-tsx">// components/patrol/MountainMap.tsx (lines 1861-1869)
&lt;rect
  x={baseWidth / 2 - (baseWidth / 2 + pan.x) / zoom}
  y={baseHeight / 2 - (baseHeight / 2 + pan.y) / zoom}
  width={baseWidth / zoom}
  height={baseHeight / zoom}
  fill="rgba(0, 240, 255, 0.15)"
  stroke="#00f0ff"
  strokeWidth="16"
/&gt;</code></pre>

<p>Four 44px-minimum quick-jump buttons below the minimap (<code>Main</code>, <code>East</code>, <code>Top</code>, and <code>Bowl</code>) call <code>panToAnchor</code> (lines 397 to 415), which switches zones when needed and centers the camera at <code>zoom = 1.2</code>.</p>

<h2>6. Parametric skier kinematics, 30 FPS mobile throttling, and reduced motion</h2>
<p>When a user clicks <strong>Simulate Run Down Trail</strong>, the map animates a patrol skier marker from summit to base over 8.0 seconds. Rather than interpolating raw array indices (which speeds up on long segments and crawls through dense switchbacks), <code>interpolateSkierPosition</code> in <code>lib/patrol/welch-data.ts</code> (lines 1672 to 1725) parameterizes by cumulative Euclidean arc length:</p>

<pre><code class="language-ts">// lib/patrol/welch-data.ts (lines 1689-1716)
for (let i = 0; i &lt; points.length - 1; i++) {
  const dx = points[i + 1].x - points[i].x;
  const dy = points[i + 1].y - points[i].y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  distances.push(dist);
  totalDistance += dist;
}

const targetDist = clampedProgress * totalDistance;
let accumulated = 0;

for (let i = 0; i &lt; distances.length; i++) {
  const segDist = distances[i];
  if (accumulated + segDist &gt;= targetDist || i === distances.length - 1) {
    const segT = segDist === 0 ? 0 : (targetDist - accumulated) / segDist;
    const p1 = points[i];
    const p2 = points[i + 1];
    const x = p1.x + (p2.x - p1.x) * segT;
    const y = p1.y + (p2.y - p1.y) * segT;
    const angleRad = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    return { x, y, angleRad };
  }
  accumulated += segDist;
}</code></pre>

<p><code>MountainMap.tsx</code> (lines 1436 to 1443) places the skier group at <code>translate(x, y)</code> and aligns the skis along the fall line with <code>rotate((currentSkierPosition.angleRad * 180) / Math.PI + 90)</code>. Adding 90 degrees converts the horizontal-right zero-angle convention of <code>Math.atan2</code> into the vertical-down orientation of the ski graphic.</p>
<p>Driving React state on every 60 Hz animation frame re-reconciles the entire SVG tree of trails, lifts, and POIs, which hurts frame budgets on mobile devices. To keep mobile interactions responsive, <code>lib/patrol/welch-data.ts</code> (lines 1752 to 1768) defines <code>DESCENT_COMMIT_FPS_MOBILE = 30</code> and <code>getDescentCommitIntervalMs(isMobileViewport)</code>, returning <code>1000 / 30</code> milliseconds below 768px and <code>0</code> on desktop. Inside <code>MountainMap.tsx</code> (lines 280 to 312), <code>useAnimationFrame</code> accumulates elapsed frame time in <code>msSinceCommitRef</code> and only calls <code>setSimulation</code> once <code>msSinceCommitRef.current &gt;= minCommitMs</code>, advancing progress by the full accumulated <code>dt / 8.0</code> so descent speed stays identical at 30 FPS and 60 FPS.</p>
<p>Ambient motion stays completely out of React state. Each chairlift renders three carriers spaced at <code>0.25</code>, <code>0.5</code>, and <code>0.75</code> along the cable vector (lines 1265 to 1314) inside a <code>.patrol-chair-group</code> element whose CSS custom properties <code>--chair-move-x</code> and <code>--chair-move-y</code> encode a 40-unit translation along the normalized lift vector. Snow particles, chairlift carriers, and emergency radar pings all run on GPU-composited CSS keyframes declared at lines 507 to 538, gated by one reduced-motion rule:</p>

<pre><code class="language-css">/* components/patrol/MountainMap.tsx (lines 522-537) */
.patrol-snow-particle {
  animation: patrolSnowFall 3s ease-in-out infinite alternate;
}
.patrol-chair-group {
  animation: patrolChairMove 4s linear infinite;
}
.patrol-radar-ping {
  animation: patrolRadarPing 2s cubic-bezier(0, 0, 0.2, 1) infinite;
}
@media (prefers-reduced-motion: reduce) {
  .patrol-snow-particle,
  .patrol-chair-group,
  .patrol-radar-ping {
    animation: none !important;
  }
}</code></pre>

<p>When a user enables reduced motion in their OS or browser, all three ambient animations stop immediately while static lift positions, trail overlays, and beacon markers remain fully readable.</p>

<h2>7. Honest engineering trade-offs</h2>
<p>Building a geospatial terrain map in pure React SVG brings real architectural advantages, and it also comes with three clear limitations you should weigh before copying this pattern.</p>
<p>First, SVG DOM node counts scale linearly with map complexity. Rendering 43 main-zone trails with double-pass paths, labels, 9 lifts with towers and carriers, and 9 POIs stays well inside a few hundred DOM nodes, which browsers composite easily and screen readers can traverse natively. If your dataset grows to thousands of road segments or tens of thousands of parcels, SVG hit-testing and style recalculation bog down quickly. At that scale, Canvas 2D or WebGL rasterization paired with a spatial index (such as an R-tree) is the right tool.</p>
<p>Second, <code>calculateElevationAt</code> approximates altitude linearly from the vertical <code>y</code> coordinate within each zone rather than sampling a Digital Elevation Model (DEM) raster grid. That keeps the module zero-dependency and fast on every pointer move, and it works well on a ski hill where summit-to-base fall lines run largely top-to-bottom. It cannot model side-hill gullies, false summits, or flat catwalks that traverse horizontally across contour lines. For real backcountry navigation or hydrological analysis, you need a true elevation grid or contour interpolation.</p>
<p>Third, driving pan, zoom, hover altitude, and skier progress through React state commits keeps the component declarative and easy to test with Vitest and React Testing Library, but every state commit walks the JSX render tree. On mobile, capping skier updates to 30 FPS with <code>getDescentCommitIntervalMs</code> cuts reconciliation work in half while keeping the code simple. If you ever need silky 120 Hz pinch-zoom physics or dozens of simultaneous animated markers on low-end phones, mutating the root <code>&lt;g&gt;</code> <code>transform</code> attribute directly through a DOM ref inside <code>requestAnimationFrame</code> will beat React state commits every time.</p>

<h2>8. Practical implementation checklist</h2>
<p>If you want to build an interactive SVG map or diagram using this architecture, start with six concrete steps:</p>
<ol>
  <li>Keep your coordinate dataset, spline converter, elevation helpers, and motion math in a pure TypeScript module with zero DOM imports so you can unit-test every edge case in plain Node.</li>
  <li>Author trails as sparse waypoint arrays and convert them to SVG cubic <code>C</code> commands with Catmull-Rom tangents (<code>CP1 = P1 + (P2 - P0) / 6</code>, <code>CP2 = P2 - (P3 - P1) / 6</code>), clamping endpoints on open paths so curves do not overshoot terminals.</li>
  <li>Split visually distinct regions into separate <code>viewBox</code> presets rather than shrinking high-density areas into one wide canvas, and verify your inverse pointer transform against both <code>getBoundingClientRect()</code> and the camera's <code>transformOrigin</code>.</li>
  <li>Render interactive paths in two passes (a wider dark casing beneath a narrower colored core) and reserve <code>strokeDasharray</code> for secondary state like surface type or closures so contrast holds on both light and dark terrain fills.</li>
  <li>Keep ambient loops (weather, carriers, radar rings) in CSS keyframes gated by <code>@media (prefers-reduced-motion: reduce)</code>, and throttle React-driven simulation commits on narrow viewports while preserving elapsed-time accuracy.</li>
  <li>Capture pointer drags on the root <code>&lt;svg&gt;</code> element, release capture on both <code>pointerup</code> and <code>pointercancel</code>, and wire keyboard panning plus focusable trail groups so touch, mouse, and keyboard users share one coordinate system.</li>
</ol>
<p>For bounded geospatial domains like a ski area, campus, or transit network, native SVG gives you sharp vectors, straightforward math, and built-in DOM accessibility in a fraction of the bundle cost of a full mapping SDK.</p>
`.trim(),
};
