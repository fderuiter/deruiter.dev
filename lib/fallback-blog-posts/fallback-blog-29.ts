import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-29",
  slug: "trusted-types-static-csp-and-boundary-guards-in-nextjs",
  title:
    "Enforcing Trusted Types and static CSP in Next.js without breaking caching",
  dek: "How I enforce browser-checked DOM sinks with a static Content Security Policy in Next.js, close production Trusted Types violations without per-request nonces, and pair sink enforcement with URL and HTML boundary guards.",
  pillar: "formal-verification",
  tags: "trusted-types, csp, nextjs, security, formal-verification, dom-xss, owasp",
  published: true,
  reading_time_minutes: 9,
  hero_image_url: null,
  created_at: new Date("2026-12-17T22:00:00.000Z"),
  updated_at: new Date("2026-12-17T22:00:00.000Z"),
  body: `
<p>TypeScript stops a number from slipping into a function that expects a string. Once a string reaches a browser DOM sink like <code>innerHTML</code>, <code>DOMParser.parseFromString</code>, or <code>new Worker(...)</code>, the compiler is long gone and the browser happily parses whatever markup or script URL arrived at runtime. Most teams treat DOM XSS as a code-review habit and hope every contributor remembers to sanitize before writing to a sink. I wanted the browser to enforce that boundary as a runtime type invariant.</p>
<p>On this site, that invariant now runs in production across three layers: a static Content Security Policy that turns on Trusted Types without per-request nonces, four named first-party Trusted Types policies registered at client startup, and upstream URL and HTML escaping guards that reject bad inputs long before they reach a sink. All of it lives on <code>main</code> across commits <code>19cf2be3</code> (#4347), <code>24a8f7e4</code> (#4346), and <code>361733a5</code> (#4250).</p>

<h2>Static CSP without per-request nonces</h2>
<p>The standard textbook advice for Next.js CSP is to generate a fresh nonce per request in middleware, pass it to the root layout via request headers, and lock down <code>script-src</code> with <code>'strict-dynamic'</code>. I tried that pattern earlier and hit the exact cost Next.js warns about: reading request headers in the root layout opts every page out of static generation and ISR, turning cached pages into on-demand serverless renders on every view (#1900).</p>
<p>Instead, <code>buildContentSecurityPolicy</code> in <code>lib/security-headers.ts</code> produces an identical policy string for every request, and <code>securityHeaderRules</code> wires it into <code>next.config.ts</code> so static and ISR pages carry the headers directly from the edge without invoking a function:</p>
<pre><code class="language-ts">export function buildContentSecurityPolicy(
  admin: boolean,
  wasm = false
): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(wasm ? ["'wasm-unsafe-eval'"] : []),
    "https://va.vercel-scripts.com",
  ];
  // ...
  return (
    [
      "default-src 'self'",
      \`script-src \${scriptSrc.join(" ")}\`,
      // ...
      "object-src 'none'",
      "base-uri 'self'",
      \`form-action \${formAction.join(" ")}\`,
      "frame-ancestors 'none'",
      "require-trusted-types-for 'script'",
      \`trusted-types \${TRUSTED_TYPES_ALLOWLIST.join(" ")}\`,
    ].join("; ") + ";"
  );
}</code></pre>
<p>Without nonces, Next.js inline bootstrap scripts require <code>'unsafe-inline'</code> in <code>script-src</code>, while external script origins stay restricted to <code>'self'</code> and <code>https://va.vercel-scripts.com</code>. That trade-off is deliberate: static caching stays intact, and DOM injection sinks are locked down by the two directives at the bottom of the header, following <a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3</a> and the <a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types specification</a>.</p>
<p>Route scoping stays narrow by ordering rules from catch-all to specific inside <code>securityHeaderRules()</code>:</p>
<ul>
  <li><code>/:path*</code> receives the public policy with no Clerk origins and no WebAssembly compilation allowance.</li>
  <li><code>WASM_POLICY_SOURCES</code> adds <code>'wasm-unsafe-eval'</code> only on <code>/platform/sql</code> and its DuckDB worker asset (<code>/_next/static/media/:file(duckdb-browser-eh\\.worker\\.[^/]+\\.js)</code>), because browsers have disagreed on whether a dedicated worker inherits the page policy or its own script response policy. JavaScript <code>'unsafe-eval'</code> stays refused everywhere.</li>
  <li><code>/admin/:path*</code> and <code>/api/admin/:path*</code> come last and add the single Clerk hostname decoded from <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code>, plus Cloudflare challenge and Clerk telemetry hosts needed for sign-in. Public visitor routes never widen their CSP for admin authentication.</li>
</ul>
<p>Both <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/require-trusted-types-for">MDN's <code>require-trusted-types-for</code> reference</a> and <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types">MDN's <code>trusted-types</code> reference</a> note that enforcing Trusted Types requires pairing the sink restriction with an explicit policy allowlist. Sharing <code>TRUSTED_TYPES_ALLOWLIST</code> directly between <code>lib/trusted-types.ts</code> and <code>lib/security-headers.ts</code> keeps the header and the client code from drifting apart.</p>

<h2>Client bootstrap and the four first-party policies</h2>
<p>When a browser enforces <code>require-trusted-types-for 'script'</code>, every assignment to an HTML, script, or script-URL sink must pass a typed object created by a registered policy from <a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">the Trusted Types API</a>. If any third-party script or framework helper writes a raw string before a <code>default</code> policy exists, the browser throws a <code>TypeError</code> immediately.</p>
<p>To win that race, <code>instrumentation-client.ts</code> calls <code>initTrustedTypes()</code> at root client startup before Sentry or route components initialize:</p>
<pre><code class="language-ts">import { initTrustedTypes } from "@/lib/trusted-types";

if (typeof window !== "undefined") {
  initTrustedTypes();
}</code></pre>
<p><code>lib/trusted-types.ts</code> has zero runtime imports so bootstrapping it at the root never pulls extra modules into the initial layout bundle. It defines four named first-party policies in <code>TRUSTED_TYPES_POLICY_NAMES</code> and exports the seven-entry <code>TRUSTED_TYPES_ALLOWLIST</code>:</p>
<ul>
  <li><code>default</code> is a fail-closed fallback registered once during startup. Its <code>createScriptURL</code> handler allows only same-origin paths under <code>/_next/static/</code>, <code>/_vercel/insights/</code>, <code>/_vercel/speed-insights/</code>, exact <code>/sw.js</code>, and <code>https://va.vercel-scripts.com/v1/*</code>. Its <code>createScript</code> handler allows only the empty string and <code>"return this"</code> feature-detection probes. Its <code>createHTML</code> handler rejects any string containing <code>&lt;</code>, with one exact exception for React DOM's inert <code>&lt;script&gt;&lt;/script&gt;</code> literal used when mounting JSON-LD script nodes during client navigation.</li>
  <li><code>portfolio-html</code> wraps already-sanitized HTML through <code>createTrustedHTML()</code> for first-party <code>dangerouslySetInnerHTML</code> and <code>DOMParser.parseFromString</code> sinks in <code>components/RichNarrative.tsx</code>, <code>components/study-data/ReviewerGuidePanel.tsx</code>, and <code>components/ui/FAQAccordion.tsx</code>.</li>
  <li><code>portfolio-mermaid</code> wraps Mermaid diagram output through <code>createTrustedMermaidSvg()</code> in <code>components/MermaidDiagram.tsx</code>, requiring an <code>&lt;svg</code> root and throwing a <code>TypeError</code> on any <code>&lt;script</code> tag or <code>javascript:</code> URI.</li>
  <li><code>portfolio-script-url</code> validates same-origin HTTP(S) paths through <code>createTrustedScriptURL()</code> and <code>createTrustedWorker()</code> for Service Worker registration in <code>components/providers/SerwistRegister.tsx</code> and DuckDB worker creation in <code>components/platform/sql/sql-engine.ts</code>.</li>
</ul>
<p>Three more entries complete the seven-item <code>TRUSTED_TYPES_ALLOWLIST</code>: <code>nextjs#bundler</code> for Next.js webpack chunk and bundled module-worker loading, <code>dompurify</code> for <code>isomorphic-dompurify</code>'s internal sanitization policy, and <code>'allow-duplicates'</code> so policy registration stays idempotent across chunk boundaries and hot module replacement.</p>
<p>Browsers without <code>window.trustedTypes</code> (such as Firefox and older Safari releases) do not get a free pass. <code>createTrustedScriptURL()</code> and <code>createTrustedMermaidSvg()</code> still run the exact same URL and SVG validation functions and return plain strings, so cross-origin worker URLs and script-bearing SVGs fail closed across every engine.</p>

<h2>Production rollout and closing the violation inventory</h2>
<p>Turning on enforcement blind in a Next.js app with third-party analytics, Mermaid diagrams, and a Service Worker is a good way to break navigation for real visitors. I ran a report-only window first, collected browser violation reports in Sentry, and recorded the full inventory in <code>SECURITY.md</code> before flipping to enforced mode on 2026-12-15 (closing the 7-day review window originally targeted for 2026-12-07).</p>
<p>Two production violation groups showed up during that inventory:</p>
<ul>
  <li><code>PORTFOLIO-E</code> flagged <code>require-trusted-types-for</code> violations on raw string sink assignments. Registering the fail-closed <code>default</code> policy at root startup covered <code>@vercel/analytics/next</code>, <code>@vercel/speed-insights/next</code>, <code>/_next/static/*</code>, <code>/sw.js</code>, and benign feature probes. First-party sinks moved onto <code>portfolio-script-url</code>, <code>portfolio-html</code>, and <code>portfolio-mermaid</code>, and unnecessary <code>innerHTML = ""</code> clears were replaced with <code>replaceChildren()</code>.</li>
  <li><code>PORTFOLIO-F</code> flagged <code>trusted-types</code> allowlist rejections when <code>isomorphic-dompurify</code> created its <code>dompurify</code> policy at runtime. Adding <code>dompurify</code> to <code>TRUSTED_TYPES_ALLOWLIST</code> closed that group cleanly.</li>
</ul>
<p>One Mobile Safari violation stays intentionally excluded from the allowlist: browser-injected <code>decodeHTMLEntitiesPolicy</code> events. Allowlisting an internal browser-specific policy name that first-party code never creates would widen the policy surface for no application benefit.</p>
<p>Once both groups were closed and verified on 2026-12-15, I retired the temporary <code>Content-Security-Policy-Report-Only</code> and <code>Reporting-Endpoints</code> headers completely. Leaving a permanent CSP report endpoint pointed at Sentry would burn free-tier event quota on browser extensions and crawler noise (ADR 0036). Enforced headers protect the browser directly without paying an ongoing telemetry tax.</p>

<h2>Upstream URL and HTML boundary guards</h2>
<p>Trusted Types narrows the set of places where raw strings can become executable DOM, while the <a href="https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html">OWASP DOM based XSS Prevention Cheat Sheet</a> is clear that defense in depth still starts at the input boundary. Not every dangerous value hits a Trusted Types sink: an <code>&lt;a href="javascript:..."&gt;</code> attribute or an unescaped attribute swap can still cause trouble before a sink policy ever runs.</p>
<p>Commit <code>24a8f7e4</code> (#4346) tightened URL protocol handling in two places. First, <code>lib/schemas.ts</code> introduced <code>httpsUrlIssue</code> and <code>createHttpsUrlSchema</code> so every external URL field in blog and case-study schemas must parse as an absolute <code>https:</code> URL with a hostname, at most 2048 characters, and no embedded username or password. In the same file, <code>FallbackMemorySchema.redisUrl</code> now restricts connection strings to <code>https:</code>, <code>redis:</code>, or <code>rediss:</code> with a non-empty hostname:</p>
<pre><code class="language-ts">export function httpsUrlIssue(value: string, label = "URL"): string | null {
  const trimmed = value.trim();
  if (trimmed.length &gt; MAX_HTTPS_URL_LENGTH) {
    return \`\${label} cannot exceed \${MAX_HTTPS_URL_LENGTH} characters.\`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return \`\${label} must be a valid URL.\`;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    return \`\${label} must start with https://.\`;
  }
  if (parsed.username || parsed.password) {
    return \`\${label} cannot contain a user name or password.\`;
  }
  return null;
}</code></pre>
<p>Second, <code>components/CaseStudyHeroActions.tsx</code> routes both <code>githubUrl</code> and <code>externalPlatformUrl</code> through <code>parseValidExternalPlatformUrl</code> before rendering any anchor tag. If a link uses <code>javascript:</code>, <code>data:</code>, plain <code>http:</code>, or userinfo credentials like <code>https://user:pass@github.com/...</code>, the helper returns <code>null</code> and the component omits that link while rendering the remaining valid actions.</p>
<p>Commit <code>361733a5</code> (#4250) closed a subtler HTML boundary bug in <code>components/RichNarrative.tsx</code>. The site supports a simplified-terminology mode where <code>resolveTermSwap</code> replaces the inner text of annotated <code>&lt;span&gt;</code> and <code>&lt;abbr&gt;</code> tags with the value stored in <code>data-term</code> before client rehydration finishes. If <code>data-term</code> contained entity-encoded markup such as <code>&amp;lt;b&amp;gt;bold&amp;lt;/b&amp;gt;</code>, decoding HTML entities without re-escaping the result would turn inert attribute text back into live HTML tags.</p>
<p>The fix keeps parsing and escaping explicit inside <code>resolveTermSwap</code>:</p>
<pre><code class="language-ts">function escapeHtmlText(str: string): string {
  return str.replace(/&amp;/g, "&amp;amp;").replace(/&lt;/g, "&amp;lt;").replace(/&gt;/g, "&amp;gt;");
}

export function resolveTermSwap(html: string, simplified: boolean): string {
  if (!html || !simplified) {
    return html || "";
  }

  const termTagRegex =
    /&lt;(span|abbr)\\b((?:[^&gt;"']|"[^"]*"|'[^']*')*)&gt;([\\s\\S]*?)&lt;\\/\\1&gt;/gi;

  return html.replace(termTagRegex, (fullTag, tagName, attrs: string) =&gt; {
    const rawTerm = extractDataTerm(attrs);
    if (!rawTerm) {
      return fullTag;
    }

    const visibleText = escapeHtmlText(decodeCodeEntities(rawTerm));
    return \`&lt;\${tagName}\${attrs}&gt;\${visibleText}&lt;/\${tagName}&gt;\`;
  });
}</code></pre>
<p><code>extractDataTerm</code> reads quoted or unquoted <code>data-term</code> attributes without tripping over <code>&gt;</code> characters inside quoted values, <code>decodeCodeEntities</code> normalizes the stored text, and <code>escapeHtmlText</code> escapes <code>&amp;</code>, <code>&lt;</code>, and <code>&gt;</code> before returning the replacement markup. Both the initial fallback paint and the async rehydrated tree render the exact same literal text.</p>

<h2>Automated verification across unit, header, and browser tests</h2>
<p>A security invariant that only gets checked on the day it ships erodes over the next ten pull requests. Every control described above is pinned by automated tests that run in CI:</p>
<ul>
  <li><code>__tests__/trusted-types.test.ts</code> runs 6 unit tests covering both browsers with <code>window.trustedTypes</code> and engines without it. It verifies the four first-party policies, rejects cross-origin, <code>javascript:</code>, <code>data:</code>, <code>vbscript:</code>, and malformed script URLs, confirms the <code>default</code> policy allows only the exact allowlisted paths, probes, and React's inert <code>&lt;script&gt;&lt;/script&gt;</code> literal, and rejects script-bearing Mermaid SVGs.</li>
  <li><code>__tests__/static-csp.test.ts</code> runs 15 static CSP invariant tests checking that <code>buildContentSecurityPolicy</code> is deterministic with no nonce or <code>'strict-dynamic'</code>, that <code>next.config.ts</code> serves headers in catch-all, WASM, and admin order, that <code>'wasm-unsafe-eval'</code> never leaks outside <code>/platform/sql</code> and its DuckDB worker, that <code>require-trusted-types-for 'script'</code> and <code>trusted-types</code> stay enforced, and that <code>Content-Security-Policy-Report-Only</code> stays absent.</li>
  <li><code>__tests__/e2e/trusted-types.spec.ts</code> runs 7 Playwright route checks across <code>/</code>, <code>/arcade/laser-loon</code>, <code>/clinical/pipeline-simulator</code>, <code>/study-data</code>, <code>/platform/sql</code>, <code>/neuro</code>, and <code>/case-studies</code>. Each check asserts the enforced CSP response headers, listens for <code>securitypolicyviolation</code> events, console errors, and page errors through hydration and 10 animation frames, and fails on any violation.</li>
  <li><code>__tests__/case-study-hero-url-security.test.tsx</code> runs 41 parameterized test cases across 9 test blocks verifying valid Kaggle, PyPI, and GitHub <code>https:</code> links while rejecting lookalike hosts, userinfo credentials, <code>javascript:</code>, <code>data:</code>, <code>vbscript:</code>, <code>file:</code>, and plain <code>http:</code> URLs.</li>
  <li><code>__tests__/RichNarrative.test.tsx</code> runs 7 tests covering time-sliced rehydration, unmount cancellation, terminology tooltips, and two regression cases proving entity-encoded HTML in <code>data-term</code> (both with and without <code>&gt;</code>) stays escaped literal text on initial paint and after rehydration.</li>
</ul>

<h2>What I would keep from this setup</h2>
<p>Separating static caching from DOM sink enforcement turned out to be cleaner than chasing per-request nonces. A static CSP with <code>require-trusted-types-for 'script'</code> and a single shared <code>TRUSTED_TYPES_ALLOWLIST</code> keeps ISR intact, forces every new HTML or worker sink through a named policy in <code>lib/trusted-types.ts</code>, and surfaces mistakes immediately in Playwright before they reach production. Pairing that browser-level check with strict <code>https:</code> URL schemas and explicit HTML escaping at component boundaries means each layer backs up the next instead of hoping one control catches everything.</p>
<p>Primary standards and references used in this architecture: <a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types specification</a>, <a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3</a>, <a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">MDN Trusted Types API</a>, <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/require-trusted-types-for">MDN CSP <code>require-trusted-types-for</code></a>, <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types">MDN CSP <code>trusted-types</code></a>, and the <a href="https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html">OWASP DOM based XSS Prevention Cheat Sheet</a>.</p>
`.trim(),
};
