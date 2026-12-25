import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-90",
  slug: "partitioned-csp-nonces-and-route-boundary-proofs-in-nextjs",
  title: "Partitioned CSP nonces and route-boundary proofs in Next.js",
  dek: "How I partitioned static public CSP from per-request 128-bit nonces on authenticated Clerk admin routes in Next.js, kept RootLayout free of headers() calls to preserve ISR caching, and pinned the route boundary with 23 Vitest contract tests.",
  pillar: "formal-verification",
  tags: "csp, nonces, nextjs, clerk, formal-verification, security-headers, vitest, trusted-types, owasp",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-25T21:20:00.000Z"),
  updated_at: new Date("2026-12-25T21:20:00.000Z"),
  body: `
<p>Next.js forces an awkward trade-off when you try to tighten <code>script-src</code> with cryptographic nonces. To inject a fresh per-request nonce into a root layout, you have to call <code>headers()</code> from <code>next/headers</code> at request time. Calling <code>headers()</code> inside <code>app/layout.tsx</code> opts every route underneath it into dynamic rendering, which turns statically generated and ISR-cached pages into on-demand serverless renders on every visit. Keeping <code>'unsafe-inline'</code> across the entire site avoids that caching penalty, yet leaves authenticated admin routes carrying a broader script execution policy than they need.</p>
<p>Earlier in <a href="/blog/trusted-types-static-csp-and-boundary-guards-in-nextjs">Enforcing Trusted Types and static CSP in Next.js without breaking caching</a> (published 2026-12-17), I documented the static baseline: a deterministic Content Security Policy served from <code>next.config.ts</code> paired with <code>require-trusted-types-for 'script'</code>, four named first-party Trusted Types policies, and upstream URL and HTML boundary guards. That architecture deliberately skipped nonces everywhere so public pages stayed cacheable at the edge.</p>
<p>Commit <code>00d93a6af</code> (merged 2026-12-22) extends that baseline without undoing it. Instead of choosing between site-wide dynamic rendering and site-wide <code>'unsafe-inline'</code>, the site now partitions its Content Security Policy across two route boundaries. Public visitor routes keep the static edge-cached CSP from <code>next.config.ts</code> with zero proxy invocations and zero <code>headers()</code> reads in <code>RootLayout</code>. Authenticated HTML routes under <code>/admin</code> and <code>/admin/*</code> already run dynamically through <code>proxy.ts</code> and Clerk, so they receive a fresh 128-bit cryptographic nonce per request that replaces <code>'unsafe-inline'</code> in <code>script-src</code> while keeping Trusted Types, Clerk, and Cloudflare directives intact.</p>

<h2>Static versus dynamic header ownership and precedence</h2>
<p>Partitioning a header across <code>next.config.ts</code> and <code>proxy.ts</code> fails fast if both layers emit <code>Content-Security-Policy</code> on the same route. If a static catch-all rule in <code>next.config.ts</code> matches <code>/admin/*</code> and attaches a policy containing <code>'unsafe-inline'</code>, it either shadows the dynamic nonce policy or produces conflicting headers that break script execution in the browser.</p>
<p>The <a href="https://nextjs.org/docs/app/api-reference/config/next-config-js/headers">Next.js <code>headers()</code> API Reference</a> documents that when multiple rules match a path, later rules override earlier rules for identical header keys. That precedence model lets <code>lib/security-headers.ts</code> express route ownership cleanly in one ordered list, starting with a negative-lookahead catch-all that excludes <code>/admin</code> and <code>/admin/*</code> from the static public CSP:</p>
<pre><code class="language-ts">export const PUBLIC_SECURITY_HEADER_SOURCE = "/((?!admin(?:/|$)).*)";

export function securityHeaderRules(options?: {
  dev?: boolean;
}): SecurityHeaderRule[] {
  const isDev = options?.dev ?? getEnv().NODE_ENV === "development";
  const adminApi = toHeaderList(ADMIN_SECURITY_HEADERS);
  const adminPageStatic = toHeaderList(ADMIN_SECURITY_HEADERS).filter(
    ({ key }) =&gt; key !== "Content-Security-Policy"
  );
  const wasm = toHeaderList(buildSecurityHeaders(false, true));
  const devTurbopackWorker = isDev
    ? toHeaderList(buildDevTurbopackWorkerHeaders())
    : null;
  return [
    {
      source: PUBLIC_SECURITY_HEADER_SOURCE,
      headers: toHeaderList(SECURITY_HEADERS),
    },
    ...(devTurbopackWorker
      ? DEV_TURBOPACK_WORKER_SOURCES.map((source) =&gt; ({
          source,
          headers: devTurbopackWorker,
        }))
      : []),
    ...WASM_POLICY_SOURCES.map((source) =&gt; ({ source, headers: wasm })),
    { source: "/admin/:path*", headers: adminPageStatic },
    { source: "/api/admin/:path*", headers: adminApi },
  ];
}</code></pre>
<p>Two details in that array do the real boundary work. First, <code>PUBLIC_SECURITY_HEADER_SOURCE</code> matches every route except <code>/admin</code> and paths starting with <code>/admin/</code>, so public pages, static assets, and public API routes like <code>/api/telemetry</code> receive the static <code>SECURITY_HEADERS</code> directly from <code>next.config.ts</code> without invoking <code>proxy.ts</code>. Second, the <code>/admin/:path*</code> entry uses <code>adminPageStatic</code>, which strips <code>Content-Security-Policy</code> while retaining the static non-CSP headers (<code>X-Content-Type-Options</code>, <code>X-Frame-Options</code>, <code>Referrer-Policy</code>, <code>Strict-Transport-Security</code>, <code>Permissions-Policy</code>, and <code>Cross-Origin-Opener-Policy: same-origin-allow-popups</code> for Clerk sign-in popups).</p>
<p><code>next.config.ts</code> spreads <code>...securityHeaderRules()</code> at the top of its async <code>headers()</code> export before the long-lived <code>Cache-Control</code> asset rules. Meanwhile, <code>proxy.ts</code> pins its matcher to <code>["/admin/:path*", "/api/admin/:path*", "/api/case-studies/:path*"]</code> and narrows per-request nonce issuance to HTML admin pages via <code>const ADMIN_PAGE_PATTERN = /^\/admin(?:\/|$)/;</code>. Admin API routes under <code>/api/admin/:path*</code> return JSON rather than HTML documents, so they keep the static <code>ADMIN_SECURITY_HEADERS</code> rule without generating unused nonces.</p>
<p>This split matches the <a href="https://nextjs.org/docs/app/guides/content-security-policy">Next.js Content Security Policy Guide</a>: use static headers in <code>next.config.ts</code> for routes that benefit from static generation or ISR, and reserve per-request nonce generation in <code>proxy.ts</code> for routes that are already dynamically rendered.</p>

<h2>128-bit CSPRNG nonce generation, validation, and Clerk propagation</h2>
<p>Once <code>proxy.ts</code> owns the <code>Content-Security-Policy</code> header for <code>/admin</code> and <code>/admin/*</code>, the nonce lifecycle has to hold up under three constraints: sufficient cryptographic entropy, resistance to header directive injection, and clean handoff into Clerk's client runtime without leaking the nonce in HTTP response headers.</p>
<p>The <a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3 specification</a> recommends generating nonces from a cryptographically secure random number generator with at least 128 bits of entropy and encoding them within the <code>base64-value</code> grammar. In <code>lib/security-headers.ts</code>, <code>generateCspNonce()</code> allocates 16 bytes from the Web Crypto API and encodes them as base64, while <code>VALID_NONCE_PATTERN</code> guards <code>buildContentSecurityPolicy()</code> against malformed tokens:</p>
<pre><code class="language-ts">const ADMIN_SURFACE_PATTERN = /^\/(?:admin|api\/admin)(?:\/|$)/;
const VALID_NONCE_PATTERN = /^[A-Za-z0-9+/=_-]+$/;

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function buildContentSecurityPolicy(
  admin: boolean,
  wasm = false,
  nonce?: string
): string {
  const adminNonce = admin &amp;&amp; nonce ? nonce.trim() : undefined;
  if (adminNonce !== undefined &amp;&amp; !VALID_NONCE_PATTERN.test(adminNonce)) {
    throw new Error("Invalid CSP nonce token.");
  }

  const scriptSrc = [
    "'self'",
    adminNonce ? \`'nonce-\${adminNonce}'\` : "'unsafe-inline'",
    ...(wasm ? ["'wasm-unsafe-eval'"] : []),
    "https://va.vercel-scripts.com",
  ];
  // ...
}</code></pre>
<p>Look closely at two defensive choices in <code>buildContentSecurityPolicy()</code>. First, when <code>admin</code> is <code>false</code>, the function ignores any <code>nonce</code> argument completely so a caller can never accidentally mint a non-deterministic CSP on a public route. Second, when <code>admin</code> is <code>true</code> and a nonce is provided, <code>VALID_NONCE_PATTERN</code> rejects any character outside base64 and URL-safe base64 alphabets before interpolation. A crafted token such as <code>"bad'; script-src *"</code> throws <code>Invalid CSP nonce token.</code> instead of breaking out of the single-quoted nonce expression and injecting a wildcard source into <code>script-src</code>.</p>
<p>When a valid admin nonce is present, <code>script-src</code> drops <code>'unsafe-inline'</code> and emits <code>'nonce-&lt;value&gt;'</code> alongside <code>'self'</code>, the configured Clerk instance hostname decoded from <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code>, <code>https://challenges.cloudflare.com</code>, and <code>https://*.protect.clerk.com</code>. Both <code>require-trusted-types-for 'script'</code> and the full <code>TRUSTED_TYPES_ALLOWLIST</code> stay active, and <code>style-src</code> keeps <code>'self' 'unsafe-inline'</code> so Clerk's appearance styles continue to apply cleanly. That aligns with the <a href="https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html">OWASP Content Security Policy Cheat Sheet</a> recommendation to replace <code>'unsafe-inline'</code> in <code>script-src</code> with per-request nonces whenever runtime rendering permits it.</p>
<p>Inside <code>proxy.ts</code>, <code>decorateRequest()</code> handles the request-versus-response header split for every matched <code>/admin</code> HTML route:</p>
<pre><code class="language-ts">function decorateRequest(req: NextRequest): NextResponse {
  if (ADMIN_PAGE_PATTERN.test(req.nextUrl.pathname)) {
    const nonce = generateCspNonce();
    const csp = buildContentSecurityPolicy(true, false, nonce);
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);

    const response = NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
    return applySecurityHeaders(response, req, { nonce });
  }

  return applySecurityHeaders(NextResponse.next(), req);
}</code></pre>
<p>Setting both <code>x-nonce</code> and <code>Content-Security-Policy</code> on the cloned request headers serves two distinct consumers during Server Component rendering. Next.js inspects the forwarded <code>Content-Security-Policy</code> request header to automatically attach the extracted nonce to its own framework bootstrap and hydration scripts. Meanwhile, the nested layout at <code>app/admin/layout.tsx</code> reads <code>x-nonce</code> through <code>headers()</code> and passes it into <code>ClerkProvider</code>, following the <a href="https://clerk.com/docs/guides/secure/best-practices/csp-headers">Clerk Content-Security-Policy Headers Guide</a>:</p>
<pre><code class="language-tsx">import { headers } from "next/headers";
import { ClerkProvider } from "@clerk/nextjs";
import { dark } from "@clerk/themes";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    &lt;ClerkProvider nonce={nonce} appearance={{ theme: dark, /* ... */ }}&gt;
      {children}
    &lt;/ClerkProvider&gt;
  );
}</code></pre>
<p>Notice what <code>applySecurityHeaders(response, req, { nonce })</code> does not do. It writes the matching <code>Content-Security-Policy</code> onto the outgoing HTTP response, and it never copies <code>x-nonce</code> onto the HTTP response headers. Keeping <code>x-nonce</code> strictly on the internal middleware-to-layout request boundary avoids exposing an extra custom header to clients or downstream proxies while still giving <code>AdminLayout</code> and <code>ClerkProvider</code> the exact token embedded in the response policy.</p>

<h2>Static RootLayout hygiene and external pre-hydration theme bootstrap</h2>
<p>Because <code>app/admin/layout.tsx</code> nests inside <code>app/layout.tsx</code>, every <code>/admin/*</code> page still renders the <code>&lt;head&gt;</code> produced by <code>RootLayout</code>. That creates a subtle coupling: if <code>RootLayout</code> contained any inline executable <code>&lt;script&gt;</code> tag, then loading <code>/admin</code> under a nonce-only <code>script-src</code> policy without <code>'unsafe-inline'</code> would immediately block that root script unless <code>RootLayout</code> also read <code>headers()</code> to stamp a nonce onto it. And reading <code>headers()</code> in <code>RootLayout</code> is the exact trap that would destroy static and ISR caching across the rest of the site.</p>
<p>The clean way out is to remove all inline executable scripts from <code>RootLayout</code>. On this site, the only script that used to run inline in <code>&lt;head&gt;</code> was the pre-hydration theme and dyslexia-font bootstrap that prevents a flash of unstyled font mode on first paint. Moving that bootstrap into a same-origin external file at <code>public/scripts/theme-bootstrap.js</code> lets the browser execute it under <code>'self'</code> on both public routes and nonce-enforced admin routes without touching <code>headers()</code>:</p>
<pre><code class="language-tsx">&lt;head&gt;
  &lt;script
    type="application/ld+json"
    dangerouslySetInnerHTML={{
      __html: getUnifiedGraphSchema([getPersonNode(), getWebsiteNode()]),
    }}
  /&gt;
  &lt;link
    rel="alternate"
    type="application/rss+xml"
    title="Systems Engineering Dispatches"
    href="/blog/rss.xml"
  /&gt;
  {/* Synchronous same-origin bootstrap applies saved dark/OpenDyslexic attributes before first paint without an inline script. */}
  {/* eslint-disable-next-line @next/next/no-sync-scripts */}
  &lt;script src="/scripts/theme-bootstrap.js" /&gt;
&lt;/head&gt;</code></pre>
<p><code>public/scripts/theme-bootstrap.js</code> stays tiny (28 lines, 908 bytes) and runs as a self-contained IIFE before React hydrates. It stamps <code>data-theme="dark"</code> onto <code>document.documentElement</code>, reads <code>localStorage.getItem("portfolio-font-mode")</code>, handles both plain string values and JSON-wrapped records with an <code>expiresAt</code> timestamp check, and sets <code>data-font-mode="opendyslexic"</code> when active. Any storage or JSON parse error is caught locally so pre-hydration never throws.</p>
<p>The only <code>&lt;script&gt;</code> tag that remains inline in <code>RootLayout</code> is the <code>type="application/ld+json"</code> structured data block. Browsers treat <code>application/ld+json</code> as inert data rather than executable JavaScript, so CSP <code>script-src</code> does not block it on nonce-enforced admin pages. Analytics and Speed Insights also load via same-origin paths (<code>/_vercel/insights/script.js</code> and <code>/_vercel/speed-insights/script.js</code>) rather than external inline tags, keeping <code>RootLayout</code> completely synchronous and free of request-time APIs.</p>
<p>There is one real trade-off worth naming plainly. A synchronous external <code>&lt;script src="/scripts/theme-bootstrap.js" /&gt;</code> in <code>&lt;head&gt;</code> is render-blocking for a single same-origin round trip on an uncached first load (it is under 1 KB and precached by the Service Worker on repeat visits). Accepting that small same-origin fetch is a much better trade than either letting readers see a font-mode flash or giving up static caching across every public page just to nonce an inline snippet.</p>

<h2>Mechanized Vitest route-boundary contract proofs</h2>
<p>A partitioned security boundary is easy to break accidentally six months later. Someone adds a quick <code>await headers()</code> call to <code>RootLayout</code>, drops an inline theme script back into <code>&lt;head&gt;</code>, or widens a <code>next.config.ts</code> rule to <code>/:path*</code> and silently reintroduces static <code>'unsafe-inline'</code> on <code>/admin</code>. Code review alone misses those regressions when a pull request touches ten files.</p>
<p>To keep the boundary enforced on every commit, 23 Vitest contract test definitions (expanding to 24 executed test cases via a two-host parameterized table) across <code>__tests__/static-csp.test.ts</code> and <code>__tests__/clerk-csp.test.ts</code> verify the invariants directly against the real functions, config exports, and layout components:</p>
<ul>
  <li><code>__tests__/static-csp.test.ts</code> runs 18 tests across three suites. Twelve tests verify static determinism on public routes (no nonce, no <code>'strict-dynamic'</code>, no <code>'unsafe-eval'</code>, no <code>x-nonce</code> header), header rule ordering in <code>securityHeaderRules()</code> (proving <code>PUBLIC_SECURITY_HEADER_SOURCE</code> excludes <code>/admin</code> and <code>/admin/:path*</code> omits <code>Content-Security-Policy</code> while keeping <code>Cross-Origin-Opener-Policy</code> and <code>X-Frame-Options</code>), narrow WebAssembly scoping on <code>/platform/sql</code> and its DuckDB worker, narrow <code>proxy.ts</code> matcher coverage, per-request nonce uniqueness across consecutive <code>/admin</code> and <code>/admin/login</code> requests, forwarded request header parity without leaking <code>x-nonce</code> on HTTP responses, rejection of malformed injection tokens like <code>"bad'; script-src *"</code>, <code>x-nonce</code> propagation into <code>ClerkProvider</code> inside <code>AdminLayout</code>, and static purity of <code>RootLayout</code> (zero calls to <code>headers()</code>, zero inline executable scripts, external <code>/scripts/theme-bootstrap.js</code>, inert JSON-LD only, and zero obsolete external Vercel telemetry tags). Three more tests pin baseline directives (<code>object-src 'none'</code>, <code>base-uri 'self'</code>, <code>form-action 'self'</code>, <code>frame-ancestors 'none'</code>, COOP, no <code>X-XSS-Protection</code>, and <code>poweredByHeader: false</code>), and three final tests verify enforced Trusted Types directives, Sentry security endpoint parsing, and retirement of temporary report-only headers.</li>
  <li><code>__tests__/clerk-csp.test.ts</code> runs 5 test blocks (6 executed cases). A parameterized <code>it.each</code> test checks two distinct Clerk hostnames (<code>more-mustang-704.clerk.accounts.dev</code> and <code>clerk.example.com</code>) decoded from stubbed <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> values, asserting that only the configured Clerk host appears in <code>script-src</code> and <code>connect-src</code> without opening <code>https:</code> or <code>*</code>. A dedicated nonce test confirms that consecutive <code>/admin</code> and <code>/admin/login</code> calls receive distinct nonces, drop <code>'unsafe-inline'</code> from <code>script-src</code>, and preserve <code>https://clerk.example.com</code>, <code>https://challenges.cloudflare.com</code>, <code>https://*.protect.clerk.com</code>, and <code>require-trusted-types-for 'script'</code>. The remaining three blocks verify Clerk host scoping on <code>/api/admin/*</code> and confirm Clerk origins never leak onto public routes (<code>/</code>, <code>/case-studies/some-slug</code>, <code>/api/case-studies</code>) or calls without a request context.</li>
</ul>
<p>Calling these checks route-boundary contract proofs comes with an honest caveat. Vitest runs in Node against imported modules and mocked <code>next/headers</code> and <code>@clerk/nextjs</code> boundaries. It proves deterministic properties of the policy generator, header-rule array, proxy decoration logic, and JSX trees returned by <code>RootLayout</code> and <code>AdminLayout</code>. It does not prove full runtime behavior inside a real browser engine, nor does it prove that Next.js or Clerk will never change how they read forwarded headers across major version upgrades. It also does not constitute formal certification or guarantee complete protection against every XSS vector, since <code>style-src</code> still allows <code>'unsafe-inline'</code> and public routes still rely on Trusted Types and static origin allowlists rather than script nonces.</p>
<p>What the contract suite gives you is fast, zero-flakiness feedback in under a second whenever a refactor violates the partition. Pair those unit proofs with real browser checks (such as Playwright listening for <code>securitypolicyviolation</code> events and inspecting live response headers in a deployed preview) and you cover both sides of the boundary: fast mechanical invariants in CI and end-to-end verification in a real browser engine.</p>

<h2>What makes this partition worth keeping</h2>
<p>Treating CSP as a single global policy forces a false choice in Next.js App Router applications. Public marketing, blog, and documentation routes need edge cacheability and low latency, while authenticated admin surfaces already pay for per-request middleware and carry higher privilege if a script injection lands. Partitioning static public CSP in <code>next.config.ts</code> from 128-bit per-request nonces in <code>proxy.ts</code>, keeping <code>RootLayout</code> free of <code>headers()</code> and inline executable scripts, and locking the whole contract down in Vitest lets each surface get the exact guarantee its rendering model supports.</p>

<h2>Primary standards and references</h2>
<ul>
  <li><a href="https://www.w3.org/TR/CSP3/">W3C Content Security Policy Level 3</a>: Defines nonce source expressions, the <code>base64-value</code> grammar, and the 128-bit CSPRNG entropy guidance for per-request nonces.</li>
  <li><a href="https://nextjs.org/docs/app/guides/content-security-policy">Next.js Content Security Policy Guide</a>: Explains dynamic rendering opt-in for per-request nonces via <code>proxy.ts</code> versus static CSP headers in <code>next.config.js</code>, and how Next.js extracts nonces from forwarded request headers.</li>
  <li><a href="https://nextjs.org/docs/app/api-reference/config/next-config-js/headers">Next.js <code>headers()</code> API Reference</a>: Documents route matching order and last-rule-wins override semantics for identical header keys.</li>
  <li><a href="https://clerk.com/docs/guides/secure/best-practices/csp-headers">Clerk Content-Security-Policy Headers Guide</a>: Documents passing per-request nonces into <code>ClerkProvider</code> alongside Clerk and Cloudflare Turnstile directives.</li>
  <li><a href="https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html">OWASP Content Security Policy Cheat Sheet</a>: Recommends strict nonce-based <code>script-src</code> policies over <code>'unsafe-inline'</code> for stronger script execution boundaries.</li>
</ul>
`.trim(),
};
