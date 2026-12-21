import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-65",
  slug: "resilient-web-workers-trusted-types-fallback-and-stale-response-guards",
  title:
    "Resilient Web Workers under Trusted Types: cycle-free hosts, stale-response guards, and pre-response fallback replay",
  dek: "How separating a versioned worker host from UI callers, guarding monotonic sequence IDs and stale worker handles, replaying pre-response onerror failures onto the main thread under Trusted Types, and sanitizing runtime exceptions into accessible alert banners keep interactive browser workbenches reliable.",
  pillar: "field-notes",
  tags: "field-notes, web-workers, trusted-types, csp, typescript, react, accessibility, error-handling",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-20T15:00:00.000Z"),
  updated_at: new Date("2026-12-20T15:00:00.000Z"),
  body: `
<p>Moving heavy computation into a dedicated Web Worker looks straightforward until you run the app under a strict Content Security Policy with Trusted Types enforced. In local development, <code>new Worker(...)</code> boots immediately and returns messages in order. In production, a blocked script URL, a chunk load failure, or a rapid tab switch exposes three failure modes that basic worker wrappers miss: startup crashes that leave pending promises hanging, out-of-order or torn-down worker messages that overwrite newer UI state, and raw browser exception strings like <code>TrustedScriptURL</code> or <code>importScripts</code> leaking straight into user-facing alerts.</p>
<p>Across commits <code>c2910bf6</code> (PR #4457) and <code>95ebdf42</code> (PR #4459), I hardened the worker layer and error surfaces used across six interactive clinical workbenches (<code>ExplorerView</code>, <code>GovernanceWorkspace</code>, <code>OperationsDashboard</code>, <code>PortfolioDashboard</code>, <code>SqlWorkbench</code>, and <code>StudyDataWorkbench</code>). The architecture splits worker resilience into four concrete layers: a cycle-free versioned host module, monotonic sequence cancellation paired with active-handle guards, pre-response <code>onerror</code> detection with asynchronous main-thread replay, and plain-language error sanitization inside an accessible alert banner.</p>

<h2>1. A cycle-free, versioned worker host</h2>
<p>Web Worker bundling breaks quickly when a worker entry point imports a shared file that also imports the React hook or client constructing the worker. Webpack emits a circular chunk dependency, or worse, pulls UI code into the worker graph. The <a href="https://html.spec.whatwg.org/multipage/workers.html#workers">WHATWG HTML Living Standard Web Workers specification</a> models a dedicated worker as an isolated global scope communicating strictly through structured-cloned messages. Treating the worker entry point as a thin message adapter enforces that isolation at the module boundary.</p>
<p>In <code>components/study-workspace/lineage.worker.ts</code> (lines 1 to 22), the entire worker file is 22 lines long and imports only <code>createStudyLineageHost</code> and <code>StudyLineageResponse</code> from <code>./lineage-host</code>:</p>

<pre><code class="language-ts">// components/study-workspace/lineage.worker.ts (lines 8-22)
import {
  createStudyLineageHost,
  type StudyLineageResponse,
} from "./lineage-host";

interface WorkerScope {
  onmessage: ((message: MessageEvent&lt;unknown&gt;) =&gt; void) | null;
  postMessage(response: StudyLineageResponse): void;
}

const scope = self as unknown as WorkerScope;
const host = createStudyLineageHost((response) =&gt; scope.postMessage(response));

scope.onmessage = (message) =&gt; host.receive(message.data);</code></pre>

<p>Because <code>lineage.worker.ts</code> owns zero business logic, the exact same <code>createStudyLineageHost</code> factory in <code>components/study-workspace/lineage-host.ts</code> runs inside a dedicated Web Worker or directly on the main thread when a fallback is needed. Every command and response carries <code>STUDY_LINEAGE_PROTOCOL_VERSION = 1</code>, and <code>parseStudyLineageCommand</code> (lines 729 to 779) validates incoming payloads at runtime before any computation starts: it verifies the protocol version, confirms that <code>sequenceId</code> is a non-negative safe integer, checks string identifiers for <code>resolve</code> commands, validates every endpoint descriptor, and handles optional <code>sequenceId</code> values on <code>cancel</code> commands.</p>
<p>Inside <code>createStudyLineageHost</code> (lines 858 to 935), two small state variables prevent stale work and late emissions after teardown:</p>

<pre><code class="language-ts">// components/study-workspace/lineage-host.ts (lines 858-935, excerpt)
export function createStudyLineageHost(
  post: (response: StudyLineageResponse) =&gt; void,
  options: StudyLineageHostOptions = {}
): StudyLineageHost {
  let activeSequenceId: number | null = null;
  let disposed = false;

  const send = (response: StudyLineageResponse) =&gt; {
    if (!disposed) post(response);
  };

  return {
    receive(data) {
      if (disposed) return;

      const command = parseStudyLineageCommand(data);
      if (!command) {
        // ... extract safe rawSequence if present ...
        send({
          protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
          kind: "error",
          sequenceId: rawSequence,
          message: "Invalid lineage command.",
        });
        return;
      }

      if (command.kind === "cancel") {
        if (
          command.sequenceId === undefined ||
          command.sequenceId === activeSequenceId
        ) {
          activeSequenceId = null;
        }
        return;
      }

      if (activeSequenceId !== null &amp;&amp; command.sequenceId &lt; activeSequenceId) {
        send({
          protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId: command.sequenceId,
        });
        return;
      }

      activeSequenceId = command.sequenceId;
      const lineage = deriveStudyLineage(command, options);

      if (disposed || activeSequenceId !== command.sequenceId) {
        send({
          protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
          kind: "canceled",
          sequenceId: command.sequenceId,
        });
        return;
      }

      send({
        protocolVersion: STUDY_LINEAGE_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: command.sequenceId,
        lineage,
      });
    },

    dispose() {
      disposed = true;
      activeSequenceId = null;
    },
  };
}</code></pre>

<p>Every invalid payload receives a structured <code>error</code> envelope instead of an uncaught worker exception. Any older <code>sequenceId</code> arriving behind a newer one receives a <code>canceled</code> envelope, and calling <code>dispose()</code> permanently silences <code>send()</code> so a torn-down in-thread host never fires a callback into an unmounted component.</p>

<h2>2. Monotonic sequence cancellation and stale worker handle guards</h2>
<p>Host-side validation is only half the contract. The caller still has to drop responses from superseded requests and ignore events emitted by a worker that was already terminated. As the <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">MDN Using Web Workers guide</a> notes, dedicated worker communication is asynchronous, and queued messages or error events can still fire around teardown.</p>
<p>In <code>components/study-workspace/useStudyPipelineLineage.ts</code> (lines 96 to 182), the React hook tracks a monotonic counter in <code>nextSequenceIdRef</code> alongside <code>activeSequenceIdRef</code> and <code>mountedRef</code>. Whenever the active study revision changes, the effect increments <code>sequenceId</code>, records it as <code>activeSequenceIdRef.current</code>, and filters every incoming message inside <code>handleResponse</code>:</p>
<ul>
  <li>If <code>!mountedRef.current</code>, the callback returns immediately without calling <code>setState</code>.</li>
  <li>If <code>response.sequenceId !== activeSequenceIdRef.current</code>, the stale result is discarded even if it arrived after a slower previous revision finished.</li>
  <li>If <code>response.kind === "canceled"</code>, the hook leaves the newer pending request untouched.</li>
  <li>On effect cleanup (lines 318 to 341), the hook clears <code>activeSequenceIdRef</code> when it matches the cleaning-up <code>sequenceId</code>, cancels any pending fallback timer, and dispatches a <code>{ protocolVersion: 1, kind: "cancel", sequenceId }</code> message to both the active worker and the in-thread host. On unmount (lines 117 to 135), it clears handlers, terminates the worker, and calls <code>inThreadHostRef.current.dispose()</code>.</li>
</ul>
<p>A subtler race happens when a client tears down a failed worker and creates a new one. If an event listener from the old worker instance fires late, it can mistakenly resolve or reject a waiter belonging to the new worker. Both <code>useStudyPipelineLineage.ts</code> (lines 260 and 274) and the shared RPC layer in <code>components/platform/worker-rpc.ts</code> (lines 117 and 128) close over the <code>created</code> worker reference and guard every handler with an identity check:</p>

<pre><code class="language-ts">// components/platform/worker-rpc.ts (lines 116-128)
created.onmessage = (message: MessageEvent&lt;TResponse&gt;) =&gt; {
  if (worker !== created) return;
  workerResponded = true;
  const settled = parseResponse(message.data);
  const waiter = pending.get(settled.id);
  if (!waiter) return;
  pending.delete(settled.id);
  if (settled.ok) waiter.resolve(settled.result);
  else waiter.reject(new Error(settled.error));
};
created.onerror = (event) =&gt; {
  event.preventDefault();
  if (worker !== created) return;
  // ...
};</code></pre>

<p><code>createWorkerRpcClient</code> in <code>components/platform/worker-rpc.ts</code> backs five platform worker clients (<code>explore</code>, <code>governance</code>, <code>operations</code>, <code>portfolio</code>, and <code>sql</code>). Putting the <code>if (worker !== created) return</code> guard in one shared module guarantees that none of those five clients can let a detached worker settle active waiters or trigger a duplicate teardown.</p>

<h2>3. Trusted Types script sinks and pre-response onerror replay</h2>
<p>When a site ships <code>require-trusted-types-for 'script'</code> in its Content Security Policy, the <a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types specification</a> and the <a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">MDN Trusted Types API reference</a> require a <code>TrustedScriptURL</code> at script-loading sinks including the <code>Worker</code> constructor and <code>importScripts()</code>. Passing a plain string throws a <code>TypeError</code> unless a registered policy approves it. I covered the broader policy allowlist and CSP headers in <a href="/blog/trusted-types-static-csp-and-boundary-guards-in-nextjs">Trusted Types, static CSP, and boundary guards in Next.js</a>, and two worker-specific rules matter directly here.</p>
<p>First, runtime worker URLs (such as static worker scripts loaded from <code>/duckdb/*.worker.js</code>) go through <code>createTrustedScriptURL</code> and <code>createTrustedWorker</code> in <code>lib/trusted-types.ts</code> (lines 365 to 403), which validate same-origin HTTP(S) paths under the named <code>portfolio-script-url</code> policy and fall back to the same URL validator on browsers without <code>window.trustedTypes</code>:</p>

<pre><code class="language-ts">// lib/trusted-types.ts (lines 365-403)
export function createTrustedScriptURL(
  url: string | URL | TrustedScriptURLValue
): TrustedScriptURLValue | string {
  const raw = url instanceof URL ? url.href : String(url);
  const policy = getScriptUrlPolicy();
  if (policy?.createScriptURL) {
    return policy.createScriptURL(raw);
  }
  return validateSameOriginScriptUrl(raw);
}

export function createTrustedWorker(
  url: URL | string | TrustedScriptURLValue,
  options?: WorkerOptions
): Worker {
  const isVitestFileUrl =
    typeof (globalThis as Record&lt;string, unknown&gt;).__vitest_worker__ !==
      "undefined" &amp;&amp;
    url instanceof URL &amp;&amp;
    url.protocol === "file:" &amp;&amp;
    getTrustedTypesFactory() === null;

  const target = isVitestFileUrl ? url : createTrustedScriptURL(url);
  return options !== undefined
    ? new Worker(target as unknown as string | URL, options)
    : new Worker(target as unknown as string | URL);
}</code></pre>

<p>Second, bundled module workers keep the literal <code>new Worker(new URL("./lineage.worker.ts", import.meta.url))</code> syntax so Webpack's <code>WorkerPlugin</code> compiles the worker chunk and wraps its URL with Next.js's built-in <code>nextjs#bundler</code> policy. Even with both policies configured, a worker can still fail asynchronously after construction: a browser extension can block the worker script, an internal <code>importScripts()</code> call inside a third-party worker chunk can hit a CSP rule, or a network blip can fail the worker script fetch. In those cases, <code>new Worker(...)</code> returns a handle synchronously without throwing, and the failure arrives moments later on <code>worker.onerror</code>.</p>
<p>Distinguishing startup failures from mid-session crashes takes one boolean flag: <code>workerResponded</code> (or <code>workerRespondedRef</code> in React). The flag starts as <code>false</code> when a worker is created and flips to <code>true</code> on the first <code>onmessage</code>. If <code>onerror</code> fires while the flag is still <code>false</code>, the worker never processed a single message, so it is safe to mark workers unavailable, detach the broken worker, and replay queued work in-thread.</p>
<p>In <code>components/study-workspace/useStudyPipelineLineage.ts</code> (lines 184 to 285), pre-response replay schedules a <code>setTimeout(..., 0)</code> macrotask before dynamically importing <code>./lineage-host</code>. That macrotask yield matters: it lets React paint the loading skeleton before synchronous in-thread derivation runs, and it rechecks <code>mountedRef.current</code> and <code>activeSequenceIdRef.current</code> both when the timer fires and after the dynamic import resolves:</p>

<pre><code class="language-ts">// components/study-workspace/useStudyPipelineLineage.ts (lines 184-221 and 272-285)
const runInThreadAsync = (
  targetKey: string,
  targetCommand: Extract&lt;StudyLineageCommand, { kind: "resolve" }&gt;
) =&gt; {
  if (fallbackTimerRef.current !== null) {
    clearTimeout(fallbackTimerRef.current);
  }
  // Schedule on a macrotask so the skeleton paints before in-thread derivation.
  fallbackTimerRef.current = setTimeout(() =&gt; {
    fallbackTimerRef.current = null;
    if (
      !mountedRef.current ||
      activeSequenceIdRef.current !== targetCommand.sequenceId
    ) {
      return;
    }
    void import("./lineage-host")
      .then(({ createStudyLineageHost }) =&gt; {
        if (
          !mountedRef.current ||
          activeSequenceIdRef.current !== targetCommand.sequenceId
        ) {
          return;
        }
        if (!inThreadHostRef.current) {
          inThreadHostRef.current = createStudyLineageHost((response) =&gt; {
            const pending = pendingCommandRef.current;
            if (!pending) return;
            handleResponse(
              response,
              pending.key,
              pending.command.studyId,
              pending.command.revisionId
            );
          });
        }
        inThreadHostRef.current.receive(targetCommand);
      })
      .catch(() =&gt; { /* emit structured error response */ });
  }, 0);
};</code></pre>

<p>The shared RPC client in <code>components/platform/worker-rpc.ts</code> (lines 99 to 148) solves the multi-request version of the same problem. Multiple concurrent requests may already sit in the <code>pending</code> map when a worker fails before its first response. When <code>!workerResponded</code> holds inside <code>created.onerror</code>, the client sets <code>workerUnavailable = true</code>, snapshots and clears <code>pending</code>, detaches the worker, and replays every queued waiter through <code>getInThreadSession()</code>:</p>

<pre><code class="language-ts">// components/platform/worker-rpc.ts (lines 99-105 and 126-148)
const getInThreadSession = () =&gt; {
  inThread ??= options.loadSession().catch((error: unknown) =&gt; {
    inThread = null;
    throw error;
  });
  return inThread;
};

// Inside ensureWorker():
created.onerror = (event) =&gt; {
  event.preventDefault();
  if (worker !== created) return;
  if (!workerResponded) {
    workerUnavailable = true;
    const waiters = [...pending.values()];
    pending.clear();
    detachWorker();
    for (const waiter of waiters) {
      getInThreadSession()
        .then((handle) =&gt; handle(waiter.request))
        .then(waiter.resolve, (error: unknown) =&gt;
          waiter.reject(
            error instanceof Error ? error : new Error(String(error))
          )
        );
    }
    return;
  }
  release(new Error(event.message || options.workerErrorMessage));
};</code></pre>

<p>Notice the two-line rejection reset inside <code>getInThreadSession()</code>: <code>inThread = null; throw error;</code>. Caching the session promise avoids loading the fallback module twice when five requests replay together, while clearing the cache on rejection ensures that a transient chunk load failure does not lock the tab into a permanently rejected promise when the user clicks Retry.</p>

<table>
  <thead>
    <tr>
      <th>Failure moment</th>
      <th>Detection signal</th>
      <th><code>useStudyPipelineLineage.ts</code></th>
      <th><code>worker-rpc.ts</code> (5 platform clients)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Worker API missing or constructor throws</td>
      <td><code>typeof Worker === "undefined"</code> or synchronous <code>catch</code></td>
      <td>Marks <code>workerUnavailableRef = true</code> and runs <code>runInThreadAsync</code> via <code>setTimeout(..., 0)</code></td>
      <td><code>tryCreateWorker</code> returns <code>null</code> and routes directly to <code>getInThreadSession()</code></td>
    </tr>
    <tr>
      <td>Startup failure (CSP, Trusted Types, bad script URL)</td>
      <td><code>onerror</code> while <code>workerResponded</code> is <code>false</code></td>
      <td>Calls <code>preventDefault()</code>, detaches worker, replays pending command via macrotask dynamic import</td>
      <td>Calls <code>preventDefault()</code>, snapshots and clears <code>pending</code>, detaches worker, replays all waiters in-thread</td>
    </tr>
    <tr>
      <td>Mid-session crash after first response</td>
      <td><code>onerror</code> while <code>workerResponded</code> is <code>true</code></td>
      <td>Detaches worker and emits structured error response for active request</td>
      <td>Calls <code>release()</code>, detaches worker, and rejects all pending waiters without replaying</td>
    </tr>
    <tr>
      <td>Late message from torn-down worker</td>
      <td><code>worker !== created</code> or stale <code>sequenceId</code></td>
      <td>Ignored before state updates or response handling</td>
      <td>Ignored before settling any waiter or tearing down a newer worker</td>
    </tr>
  </tbody>
</table>

<h2>4. Plain-language error sanitization and accessible alert banners</h2>
<p>Even with worker fallbacks in place, real errors still happen: a chunk fetch can fail offline, a worker can crash mid-session, or a user can submit invalid SQL or malformed data. Before commit <code>c2910bf6</code>, each workbench rendered <code>error.message</code> directly in its own inline div. If a browser threw <code>Failed to execute 'importScripts' on 'WorkerGlobalScope': This document requires 'TrustedScriptURL' assignment</code>, that exact string landed in the page.</p>
<p><code>formatWorkbenchError</code> in <code>components/clinical/workbench-error.ts</code> (lines 10 to 79) sits between caught exceptions and the UI. It tests the normalized message against four ordered pattern groups and falls back to plain-language guidance whenever raw browser internals appear, while still passing through concise domain errors (such as a SQL syntax explanation or validation message) as a single line up to 240 characters:</p>

<pre><code class="language-ts">// components/clinical/workbench-error.ts (lines 34-79)
export function formatWorkbenchError(
  error: unknown,
  options: FormatWorkbenchErrorOptions = {}
): string {
  const fallback = options.fallback ?? DEFAULT_FALLBACK_MESSAGE;
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";

  const normalized = raw.trim();
  if (!normalized) {
    return fallback;
  }

  if (TRUSTED_TYPES_PATTERN.test(normalized)) {
    return "A browser security policy blocked the background engine. Select Retry to try again.";
  }

  if (WORKER_STARTUP_PATTERN.test(normalized)) {
    return "The background engine could not start in this browser tab. Select Retry to try again.";
  }

  if (CHUNK_LOAD_PATTERN.test(normalized)) {
    return "A required application module could not be loaded. Select Retry to try again.";
  }

  if (RAW_RUNTIME_PATTERN.test(normalized)) {
    return fallback;
  }

  const firstLine =
    normalized
      .split(/\r?\n/)
      .map((line) =&gt; line.trim())
      .find((line) =&gt; line.length &gt; 0) ?? "";

  if (!firstLine || firstLine.length &gt; 240) {
    return fallback;
  }

  return firstLine;
}</code></pre>

<p>On the presentation side, <code>WorkbenchErrorBanner</code> in <code>components/clinical/WorkbenchErrorBanner.tsx</code> (lines 21 to 48) gives all six clinical workbenches (<code>ExplorerView</code>, <code>GovernanceWorkspace</code>, <code>OperationsDashboard</code>, <code>PortfolioDashboard</code>, <code>SqlWorkbench</code>, and <code>StudyDataWorkbench</code>) one accessible recovery surface:</p>

<pre><code class="language-tsx">// components/clinical/WorkbenchErrorBanner.tsx (lines 21-48)
export function WorkbenchErrorBanner({
  message,
  prefix,
  onRetry,
  retryLabel = "Retry",
  className = "mb-6",
}: WorkbenchErrorBannerProps) {
  const fullText = prefix ? \`\${prefix}\${message}\` : message;

  return (
    &lt;div
      className={\`\${className} flex min-w-0 flex-wrap items-center justify-between gap-3 border-l-2 border-red-500 pl-3\`}
    &gt;
      &lt;p role="alert" className="min-w-0 text-sm text-red-200"&gt;
        {fullText}
      &lt;/p&gt;
      {onRetry ? (
        &lt;button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-12 shrink-0 items-center justify-center border border-red-400/50 bg-[#13151a] px-3 text-sm text-red-100 hover:border-red-300 focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-[0.98]"
        &gt;
          {retryLabel}
        &lt;/button&gt;
      ) : null}
    &lt;/div&gt;
  );
}</code></pre>

<p>Two accessibility details in that 28-line component are easy to get wrong if you build alerts ad hoc. First, <code>role="alert"</code> sits strictly on the <code>&lt;p&gt;</code> element rather than the outer wrapper, so screen readers announce the plain-language message cleanly without reading the interactive Retry button label as part of the live alert text. Second, the inline Retry button uses <code>min-h-12</code> (48px minimum height) with <code>shrink-0</code> and <code>min-w-0</code> on the message paragraph, so touch targets stay large on narrow viewports without forcing horizontal overflow.</p>

<h2>5. Honest boundaries and trade-offs</h2>
<p>This four-layer pattern eliminates silent worker hangs, stale-response overwrites, and raw Trusted Types error leaks, and it carries three real trade-offs you should weigh before adopting it.</p>
<p>First, main-thread fallback preserves correctness under strict CSP or worker-less browsers while still competing with UI frame budgets on large payloads. Yielding through <code>setTimeout(..., 0)</code> lets the loading skeleton paint before in-thread derivation starts, yet once the fallback host runs synchronously on the main thread, heavy inputs can still delay clicks or scrolling compared to a dedicated worker.</p>
<p>Second, post-response worker crashes reject pending promises instead of replaying automatically. Once <code>workerResponded</code> flips to <code>true</code>, an <code>onerror</code> event detaches the worker and fails active requests so the client never duplicates side effects or loops on a deterministic crash. Recovery returns to the user through the inline Retry control.</p>
<p>Third, sanitized alert banners intentionally withhold diagnostic internals from the page. Stripping <code>TrustedScriptURL</code>, URLs, and stack traces keeps workbench alerts readable for end users, which means engineers investigating a failure still rely on the browser console, Playwright traces, or error telemetry to inspect the raw exception.</p>

<h2>6. Implementation checklist</h2>
<p>If you maintain browser workers under strict CSP and Trusted Types policies, five checks cover most of the failure modes we hit in production:</p>
<ol>
  <li>Keep each <code>*.worker.ts</code> entry point thin and cycle-free so the same versioned host module can run either in a worker or in-thread via dynamic import.</li>
  <li>Tag every request with a monotonic <code>sequenceId</code>, cancel superseded work on cleanup, and guard both <code>onmessage</code> and <code>onerror</code> with an active-handle check (<code>worker !== created</code>).</li>
  <li>Route runtime script URLs through a named Trusted Types policy (<code>createScriptURL</code>) while keeping bundled module workers on literal <code>new Worker(new URL(..., import.meta.url))</code> syntax.</li>
  <li>Track whether the worker has delivered at least one response: replay queued work into a cached in-thread fallback (resetting the cache on load rejection) only when <code>onerror</code> fires pre-response, and yield a macrotask before synchronous fallback work.</li>
  <li>Pass every caught worker or runtime exception through a shared plain-language formatter before rendering it inside a <code>role="alert"</code> paragraph paired with a 48px inline Retry control.</li>
</ol>
<p>Splitting protocol validation, handle lifecycle, startup fallback, and error presentation into small modules keeps each failure mode testable in isolation. Workers stay fast when the browser allows them, degrade cleanly when security policies or script loads interfere, and surface actionable recovery copy when a real error occurs.</p>

<h2>References</h2>
<ul>
  <li><a href="https://html.spec.whatwg.org/multipage/workers.html#workers">WHATWG HTML Living Standard: Web Workers</a></li>
  <li><a href="https://w3c.github.io/trusted-types/dist/spec/">W3C Trusted Types Specification</a></li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers">MDN Web Docs: Using Web Workers</a></li>
  <li><a href="https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API">MDN Web Docs: Trusted Types API</a></li>
</ul>
`.trim(),
};
