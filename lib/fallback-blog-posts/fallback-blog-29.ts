import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-29",
  slug: "trusted-types-static-csp-and-boundary-guards-in-nextjs",
  title:
    "Enforcing Trusted Types and Static CSP in Next.js Without Breaking Edge Caching",
  dek: "How to enforce browser-checked DOM sinks with a deterministic static Content Security Policy in Next.js, close real Trusted Types violations without per-request nonces, and pair sink enforcement with URL and HTML boundary guards.",
  pillar: "formal-verification",
  tags: "trusted-types, csp, nextjs, security, formal-verification, dom-xss, owasp",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-12-17T22:00:00.000Z"),
  updated_at: new Date("2026-12-30T17:50:00.000Z"),
  body: `
<p>Static type checkers stop a number from sneaking into a function that expects a string. The moment a string reaches a browser DOM injection sink like innerHTML, DOMParser, or the Worker constructor, the compiler is long gone and the browser will gladly parse arbitrary markup or load an untrusted script URL at runtime. Many teams rely on code review habits to catch DOM cross-site scripting before it ships. Pairing a static Content Security Policy with browser-enforced Trusted Types turns that review habit into a runtime type boundary enforced by the browser engine itself, without sacrificing Next.js static generation or incremental static regeneration.</p>

<p>On this site, that boundary operates across three layers: deterministic route-scoped security headers that enforce Trusted Types without per-request nonces, four narrow first-party Trusted Types policies registered at client startup before any third-party script runs, and upstream URL and HTML escaping guards that reject unsafe inputs long before they approach a DOM sink.</p>

<h2>Static Content Security Policy without per-request nonces</h2>

<p>The textbook Next.js Content Security Policy recipe generates a fresh cryptographic nonce per request in middleware, reads that request header inside the root layout, and locks down script execution with strict-dynamic. I tried that pattern earlier and immediately paid the architectural price Next.js documents: reading per-request headers inside the root layout opts every page out of static generation and incremental static regeneration, forcing cached marketing and blog routes back onto on-demand serverless rendering on every visit.</p>

<p>Serving a deterministic static policy directly from the framework header configuration keeps edge caching completely intact. Without per-request nonces, Next.js inline bootstrap scripts require allowing inline scripts, while external script origins remain tightly restricted to same-origin assets and the single analytics host. That trade-off is deliberate: static caching stays fast at the edge, and runtime DOM injection sinks are locked down by the Trusted Types directives defined in <a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3</a> and the <a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types specification</a>.</p>

<p>Keeping permissions narrow across a multi-surface application depends on ordering route header rules from broadest catch-all to most specific:</p>

<ul>
  <li>Public visitor routes receive the strictest baseline policy, with zero authentication provider origins and zero WebAssembly compilation permissions.</li>
  <li>The in-browser SQL workspace at <a href="/platform/sql">/platform/sql</a> and its dedicated DuckDB browser worker asset receive an isolated WebAssembly compilation allowance, scoped to both the page route and the worker script response because browsers have historically disagreed on whether a dedicated worker inherits the host page policy or its own script response headers. JavaScript dynamic evaluation stays refused on every route.</li>
  <li>Admin routes and admin API endpoints come last, widening script and connection origins exclusively for the configured authentication provider hostname and its sign-in challenge hosts. Public pages never inherit admin authentication allowances.</li>
</ul>

<p>As <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/require-trusted-types-for">MDN's require-trusted-types-for reference</a> and <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types">MDN's trusted-types reference</a> both note, enforcing sink restrictions requires pairing them with an explicit policy allowlist. Sharing a single allowlist definition between the HTTP header builder and the client policy bootstrap guarantees the server header and browser runtime never drift apart.</p>

<h2>Early client bootstrap and four narrow first-party policies</h2>

<p>Once a browser enforces Trusted Types for scripts, every assignment to an HTML, script, or script-URL sink must receive a typed value minted by an allowlisted policy from the <a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">MDN Trusted Types API</a>. If any framework chunk or analytics helper writes a raw string before a default fallback policy exists, the browser throws a TypeError immediately and aborts execution.</p>

<p>Winning that startup race means initializing policies in client root instrumentation before telemetry SDKs or route components mount, while keeping the policy module completely free of runtime imports so bootstrapping never inflates the initial layout bundle. The allowlist combines four first-party policies with three narrow runtime entries:</p>

<ul>
  <li>A fail-closed default policy registered once at startup handles framework and analytics sinks without opening a blank check. Its script-URL handler permits only same-origin Next.js static chunks, Vercel analytics paths, the exact Service Worker path, and the pinned analytics script origin. Its script handler allows only empty strings and harmless feature-detection probes. Its HTML handler rejects any string containing an opening angle bracket, with one exact exception for React's inert empty script placeholder used during client navigation.</li>
  <li>A dedicated HTML policy wraps already-sanitized markup for first-party rich narratives, reviewer guide panels on <a href="/study-data">/study-data</a>, and FAQ accordions.</li>
  <li>A diagram policy guards rendered Mermaid SVG output, requiring a genuine SVG root element and throwing immediately if any script tag or JavaScript URI appears anywhere in the markup.</li>
  <li>A script-URL policy validates same-origin HTTP or HTTPS paths before Service Worker registration or DuckDB worker creation.</li>
</ul>

<p>Three remaining allowlist entries complete the runtime surface: the Next.js bundler policy used for webpack chunk and module-worker loading, the DOMPurify sanitizer's internal policy, and duplicate-policy allowance so registration stays idempotent across hot reloads and chunk boundaries. Browsers that do not yet expose the Trusted Types API do not receive a free pass either. Every first-party wrapper runs the exact same URL and SVG validation logic before returning plain strings, so cross-origin worker URLs and script-bearing diagrams fail closed across every browser engine.</p>

<h2>Report-only rollout and closing the violation inventory</h2>

<p>Flipping Trusted Types enforcement on blind in a production application with analytics, Service Workers, and diagram rendering is a reliable way to break navigation for visitors. Running a report-only observation window first and collecting browser violation payloads let me inventory every real sink before enforcement went live.</p>

<p>Two concrete violation groups surfaced during observation. The first came from raw string assignments at analytics, Service Worker, and DOM-clearing sinks. Registering the fail-closed default policy at startup covered first-party static chunks and analytics loaders, while application sinks moved onto the named HTML, SVG, and script-URL policies and raw innerHTML clears were replaced with standard child-removal calls. The second group came from the HTML sanitizer registering its own named policy at runtime, which closed cleanly once that policy name entered the shared allowlist.</p>

<p>One Mobile Safari report stayed intentionally excluded from the allowlist: an internal browser-injected HTML entity decoding policy that application code never creates. Widening the site's policy surface for an internal browser mechanism would add allowlist noise with zero functional benefit. Once both real violation groups were verified closed, I retired the temporary report-only and reporting-endpoint headers completely. Leaving a permanent CSP telemetry endpoint attached to an external error tracker burns free-tier event quota on browser extensions and automated crawlers, whereas enforced headers protect the visitor directly with zero ongoing telemetry tax.</p>

<h2>Upstream URL and HTML boundary guards</h2>

<p>Trusted Types narrows the set of sinks where raw strings can become executable DOM, yet the <a href="https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html">OWASP DOM-based XSS Prevention Cheat Sheet</a> stresses that defense in depth still begins at input boundaries. Dangerous values do not always travel through a Trusted Types sink: an anchor tag carrying a JavaScript URI or an unescaped attribute text swap can still create risk before a sink policy ever runs.</p>

<p>Tightening schema validation across blog and <a href="/case-studies">case study</a> metadata requires every external link to parse as an absolute HTTPS URL with a valid hostname, a 2048-character upper bound, and zero embedded username or password credentials. Redis connection strings restrict protocols to HTTPS or Redis schemes with a non-empty host. At the UI boundary, hero action links pass through the same strict URL parser before rendering any anchor tag, silently omitting any malformed, non-HTTPS, or credential-bearing link while preserving valid actions.</p>

<p>A subtler HTML boundary bug lived in the site's plain-language terminology swap mode, which replaces annotated span and abbreviation text with simpler definitions stored in data attributes before client rehydration completes. If a stored terminology attribute contained entity-encoded markup, decoding those entities without immediately re-escaping angle brackets and ampersands would turn inert attribute text back into live HTML tags. Parsing quoted and unquoted attribute values carefully, normalizing entities, and explicitly re-escaping ampersands and angle brackets before substitution guarantees that initial paint and rehydrated output render identical literal text.</p>

<h2>Keeping security invariants pinned in CI</h2>

<p>A security boundary that only gets verified on launch day erodes quietly over the next dozen pull requests. Keeping this architecture intact requires automated checks at three levels: fast unit tests verifying all four policies under both native Trusted Types and fallback engines, header invariant tests confirming route ordering and ensuring WebAssembly permissions never leak outside the SQL workspace, and headless browser navigation tests across key routes that fail immediately if any security policy violation event, console error, or page error fires through hydration.</p>

<p>Separating static edge caching from DOM sink enforcement proved far cleaner than chasing per-request nonces across every route. When every new HTML or worker sink must pass through a named policy and fails in automated browser checks if someone forgets, security stops being a memory test for reviewers. For the next evolution of this architecture on dynamic routes and background workers, read <a href="/blog/partitioned-csp-nonces-and-route-boundary-proofs-in-nextjs">Partitioned CSP Nonces and Route Boundary Proofs in Next.js</a>, <a href="/blog/resilient-web-workers-trusted-types-fallback-and-stale-response-guards">Resilient Web Workers, Trusted Types Fallbacks, and Stale Response Guards</a>, and <a href="/blog/compiling-plain-language-terms-and-css-anchor-tooltips">Compiling Plain-Language Terms and CSS Anchor Tooltips</a>.</p>
`.trim(),
};
