import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-46",
  slug: "live-announcer-state-machine-and-accessible-toasts",
  title:
    "A LiveAnnouncer state machine and a quiet toast stack for screen readers",
  dek: "How I replaced ad-hoc aria-live nodes and noisy toast popups with a zero-React state machine, persistent root live regions via useSyncExternalStore, bounded polite queuing, and a visual toast viewport that never speaks twice.",
  pillar: "accessibility-engineering",
  tags: "accessibility, aria-live, screen-readers, react, state-machine, toasts, wcag, testing, vitest",
  published: true,
  reading_time_minutes: 10,
  hero_image_url: null,
  created_at: new Date("2026-12-19T20:00:00.000Z"),
  updated_at: new Date("2026-12-19T20:00:00.000Z"),
  body: `
<p>Screen reader announcements in React apps tend to break in four boring, repeatable ways. A developer mounts a toast with <code>role="status"</code> right when the message arrives, and VoiceOver or NVDA says nothing at all. A simulation or table filter fires thirty polite status updates in three seconds, and the screen reader spends the next minute reciting history while the user has already moved on. A component announces a clipboard copy through a hook and also pops a toast that carries its own <code>aria-live</code> attribute, so assistive technology reads the same sentence twice. Or a user hovers a toast to read it, clicks the close button while the pointer is still inside the container, and every later toast stays frozen on screen because <code>mouseleave</code> never fires on a removed node.</p>
<p>I ran into all four of those failure modes across the interactive workspaces on <code>deruiter.dev</code>: the proof assistant, the CRF designer, the 3D neuro reconstruction studio, and the card-table simulations. Trying to patch each component with local <code>aria-live</code> spans made the problem worse, because every new feature added another competing live region to the DOM. What finally settled it was splitting the job cleanly into three layers: a framework-agnostic <code>LiveAnnouncer</code> state machine in <code>lib/a11y/announcer.ts</code>, a thin <code>A11yProvider</code> in <code>components/providers/A11yProvider.tsx</code> that mounts two persistent screen-reader-only nodes at the root of the app, and a <code>ToastProvider</code> in <code>components/providers/ToastProvider.tsx</code> that draws visual notifications with zero live-region attributes of its own.</p>
<p>This article walks through each of those four failure modes, the exact code and constants that address them, two real engineering trade-offs I accepted along the way, and the fake-timer Vitest suites that keep the timing contract deterministic.</p>

<h2>Failure mode 1: dynamically mounted live regions stay silent</h2>
<p>When a component renders a brand-new element with <code>aria-live="polite"</code> and populates its text content in the same commit, assistive technology often misses the announcement completely. The reason sits in how browsers and screen readers wire up the accessibility tree. <a href="https://www.w3.org/TR/wai-aria-1.2/#attrs_liveregions">W3C WAI-ARIA 1.2 Section 6.6.2 (Live Region Attributes)</a> defines live regions as subtrees whose mutations the user agent reports to assistive technology. As <a href="https://www.sarasoueidan.com/blog/accessible-notifications-with-aria-live-regions-part-1/">Sara Soueidan documents in her ARIA live regions guide</a>, screen readers monitor changes inside a live region that already exists in the accessibility tree; if the container and its message appear at the exact same moment, several browser and screen reader pairings treat the initial text as static content rather than a mutation.</p>
<p>The <a href="https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html">W3C WCAG 2.2 Understanding SC 4.1.3 (Status Messages)</a> guidance makes the same operational point: status messages need to be programmatically determinable through role or properties without receiving focus, so the container has to be sitting ready in the document before the status changes. Mounting a toast div on demand and slapping <code>role="status"</code> onto it fails that requirement right when it matters most.</p>

<h3>Persistent root containers via useSyncExternalStore</h3>
<p>To guarantee that the accessibility tree registers both live regions on initial page load, <code>app/layout.tsx</code> mounts <code>A11yProvider</code> near the root of the application tree, wrapping <code>ToastProvider</code>, <code>AudioProvider</code>, the navbar, and <code>&lt;main&gt;</code>. Inside <code>components/providers/A11yProvider.tsx</code>, the provider renders two empty <code>sr-only</code> containers on first paint and keeps them mounted for the lifetime of the session:</p>

<pre><code class="language-tsx">export function A11yProvider({
  children,
  announcer = liveAnnouncer,
}: A11yProviderProps) {
  useConsoleArt();
  const state = useSyncExternalStore(
    (cb) =&gt; announcer.subscribe(cb),
    () =&gt; announcer.getSnapshot(),
    () =&gt; initialAnnouncerState
  );

  const value = useMemo&lt;AnnouncerContextType&gt;(
    () =&gt; ({
      announce: (message: string, priority?: Priority) =&gt; {
        announcer.announce(message, priority);
      },
    }),
    [announcer]
  );

  return (
    &lt;AnnouncerContext.Provider value={value}&gt;
      {children}
      &lt;div className="sr-only" aria-live="polite" aria-atomic="true"&gt;
        {state.activePolite?.text || ""}
      &lt;/div&gt;
      &lt;div className="sr-only" aria-live="assertive" aria-atomic="true"&gt;
        {state.activeAssertive?.text || ""}
      &lt;/div&gt;
    &lt;/AnnouncerContext.Provider&gt;
  );
}</code></pre>

<p>A few small details in that thirty-line component do real work. First, both containers set <code>aria-atomic="true"</code> so when text swaps from one status string to another, assistive technology reads the entire node as a coherent phrase instead of trying to diff substrings. Second, polite and assertive announcements live in separate DOM nodes. Sharing one node and toggling its <code>aria-live</code> attribute between <code>"polite"</code> and <code>"assertive"</code> at runtime is notoriously inconsistent across screen readers; keeping two dedicated nodes avoids attribute mutation entirely.</p>
<p>Third, the provider subscribes to the announcer through React's <code>useSyncExternalStore</code> rather than a <code>useEffect</code> plus <code>useState</code> bridge. The <a href="https://react.dev/reference/react/useSyncExternalStore">React useSyncExternalStore reference</a> spells out two contracts that fit this design well: <code>getSnapshot</code> must return a cached reference that satisfies <code>Object.is</code> until the store actually changes, and the third argument, <code>getServerSnapshot</code>, must return an immutable snapshot for server rendering and hydration. Passing <code>() =&gt; initialAnnouncerState</code> as <code>getServerSnapshot</code> guarantees that SSR always emits two empty live regions with zero hydration mismatch, while the client subscribes immediately without waiting for an effect pass.</p>
<p>Fourth, <code>components/providers/A11yProvider.tsx</code> (re-exported through <code>hooks/useAnnouncer.tsx</code>) provides two hooks for callers: <code>useAnnouncer</code>, which falls back to the module-level <code>liveAnnouncer</code> singleton if a component renders outside a provider in an isolated unit test, and <code>useOptionalAnnouncer</code>, which returns <code>null</code> outside a provider. Hooks like <code>useWebGLContextLoss</code> use <code>useOptionalAnnouncer</code> so they can stay completely decoupled from the provider tree when mounted in standalone test harnesses.</p>

<h2>Failure mode 2: unbounded polite queues replay stale history</h2>
<p>Once you have persistent live regions, the next problem arrives as soon as a user triggers rapid state updates. In our card-table simulation and studio filters, a user can generate thirty polite status events in three seconds. If you push every polite announcement into a classic FIFO queue and let each item sit in the live region for three seconds before advancing, thirty events turn into ninety seconds of speech. By the time the screen reader announces event number four, the screen is already showing event thirty.</p>
<p>Keeping the announcement logic inside React state makes burst handling harder to reason about and harder to test, because timer callbacks close over stale renders and trigger extra component work across the tree. Instead, <code>lib/a11y/announcer.ts</code> implements <code>LiveAnnouncer</code> as a plain TypeScript class with zero React imports. It holds its own timers, publishes immutable <code>AnnouncerState</code> snapshots whenever a transition occurs, and exposes <code>subscribe</code> and <code>getSnapshot</code> directly for <code>useSyncExternalStore</code>.</p>

<h3>Bounded polite queuing, dwell time, and assertive preemption</h3>
<p>The state machine separates polite status updates from assertive alerts because they have opposite delivery requirements. For polite updates, only the current message and the newest waiting message matter. Anything queued in between is already superseded by the time the screen reader finishes its current utterance.</p>
<p>In <code>LiveAnnouncer</code>, the constructor configures three defaults:</p>

<table>
  <thead>
    <tr>
      <th>Option</th>
      <th>Default</th>
      <th>Role in the state machine</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>expirationMs</code></td>
      <td><code>3000</code></td>
      <td>Auto-clears an active announcement from the live region after 3,000 ms so stale text is not re-read when a user navigates the DOM later.</td>
    </tr>
    <tr>
      <td><code>minPoliteDwellMs</code></td>
      <td><code>1000</code></td>
      <td>Minimum time an active polite message stays in the live region before a newer waiting polite message can replace it. Clamped to <code>[0, expirationMs]</code>.</td>
    </tr>
    <tr>
      <td><code>sanitizePII</code></td>
      <td><code>true</code></td>
      <td>Runs <code>sanitizePII</code> over every message before it enters state or touches the live-region DOM.</td>
    </tr>
  </tbody>
</table>

<p>When <code>announce(message, "polite")</code> runs, three branches cover every state:</p>

<pre><code class="language-ts">if (
  this.state.activeAssertive === null &amp;&amp;
  this.state.activePolite === null
) {
  this.state = {
    ...this.state,
    activePolite: item,
  };
  this.startPoliteTimers();
} else if (
  this.state.activeAssertive === null &amp;&amp;
  this.politeDwellElapsed
) {
  // The playing polite message has had its minimum dwell: the newer one replaces it now.
  this.state = {
    ...this.state,
    activePolite: item,
    politeQueue: [],
  };
  this.startPoliteTimers();
} else {
  // Only the newest waiting polite message is kept; unplayed older ones are stale.
  this.state = {
    ...this.state,
    politeQueue: [item],
  };
}</code></pre>

<p>Notice how the two timers interact in <code>startPoliteTimers()</code>. The expiration timer runs for <code>expirationMs</code> (3,000 ms), so a lone polite announcement stays in the DOM for three full seconds and then clears to empty. In parallel, a shorter <code>dwellTimer</code> runs for <code>minPoliteDwellMs</code> (1,000 ms). While that dwell window is open, any burst of incoming polite messages overwrites the single slot in <code>politeQueue: [item]</code>, capping the waiting queue at length 1. When <code>handleDwellComplete()</code> fires at 1,000 ms, if a newer polite message is waiting and no assertive alert is active, it promotes <code>politeQueue[0]</code> into <code>activePolite</code> and restarts both timers. If no message was waiting at 1,000 ms, <code>politeDwellElapsed</code> flips to <code>true</code>, so the next polite message that arrives at 1,500 ms replaces the active one immediately without waiting for the 3,000 ms expiration.</p>
<p>Assertive announcements follow a stricter path. When <code>announce(message, "assertive")</code> arrives and <code>activeAssertive === null</code>, the engine cancels both running timers (<code>clearTimer()</code> and <code>clearDwellTimer()</code>), sets <code>activePolite: null</code>, promotes the alert straight into <code>activeAssertive</code>, and starts the 3,000 ms expiration timer. If another assertive alert is already active, the incoming alert appends to <code>assertiveQueue</code> in FIFO order so no critical error is dropped. Once <code>assertiveQueue</code> drains in <code>handleTimerComplete()</code>, the engine checks whether a latest polite message is still sitting in <code>politeQueue</code> and plays it next.</p>

<h3>Masking sensitive identifiers before DOM insertion and cleaning up timers</h3>
<p>Because the live region writes announcement text into the DOM and hands it to OS-level accessibility APIs (which can be logged by assistive tools or braille display buffers), <code>LiveAnnouncer</code> passes every string through <code>sanitizePII(message)</code> by default before creating the <code>AnnounceItem</code>. The helper masks nine-digit Social Security Number patterns matching <code>/\\b\\d{3}[-.\\s]?\\d{2}[-.\\s]?\\d{4}\\b/g</code> with <code>***-**-****</code>, and guards against non-string inputs by returning early from <code>announce</code> with <code>null</code>.</p>
<p>Finally, the class separates <code>clear()</code> from <code>destroy()</code>. Calling <code>clear()</code> cancels both timers, resets the snapshot to empty, and notifies subscribers so the live regions clear on screen. Calling <code>destroy()</code> cancels both timers, resets state, and empties the <code>listeners</code> set without notifying, which keeps test teardown and hot-reload cleanup free of dangling callbacks or stray timer handles.</p>

<h2>Failure mode 3: competing toast live regions cause double speech</h2>
<p>Even with a clean root announcer, toast libraries routinely break accessibility by trying to be self-contained. Most off-the-shelf toast components put <code>role="status"</code>, <code>role="alert"</code>, or <code>aria-live="polite"</code> directly on each toast card or on the toast viewport. In an application that already has an announcer, that creates two bugs immediately.</p>
<p>First, the visual toast viewport and the root announcer compete with each other. If a hook calls <code>announce()</code> and also renders a toast with <code>role="status"</code>, the screen reader speaks the message twice, often overlapping itself. Second, <a href="https://adrianroselli.com/2020/01/defining-toast-messages.html">Adrian Roselli's analysis of toast messages</a> points out that attaching live regions to transient visual popups couples speech timing to visual dismissal and makes it hard to control priority or deduplication across the app.</p>

<h3>A visually present, acoustically silent toast viewport</h3>
<p>In <code>components/providers/ToastProvider.tsx</code>, the toast viewport deliberately carries zero <code>aria-live</code>, <code>role="status"</code>, or <code>role="alert"</code> attributes. Instead, it renders a landmark region (<code>role="region"</code> with <code>aria-label="Notifications"</code>) containing an ordered list of toast items, and routes every spoken announcement through <code>useAnnouncer()</code>:</p>

<pre><code class="language-tsx">function priorityFor(variant: ToastVariant): Priority {
  return variant === "error" ? "assertive" : "polite";
}

function composeAnnouncement(message: string, description?: string): string {
  return description ? \`\${message}. \${description}\` : message;
}</code></pre>

<p>Inside <code>show(variant, message, options)</code>, after updating the visible stack and arming the dismiss timer, the provider checks <code>options?.announce !== false</code> and forwards the composed string to <code>announce(composeAnnouncement(message, item.description), priorityFor(variant))</code>. Errors map to <code>"assertive"</code> so they preempt polite chatter in <code>LiveAnnouncer</code>; <code>success</code>, <code>info</code>, and <code>warning</code> map to <code>"polite"</code>. Even the standalone <code>fallbackApi</code> returned by <code>useToast()</code> outside a mounted <code>ToastProvider</code> preserves that contract: it draws nothing on screen, yet still calls <code>liveAnnouncer.announce(...)</code> when <code>options?.announce !== false</code>.</p>
<p>Inside each visual <code>&lt;li&gt;</code> card, decorative accents and Tabler icons carry <code>aria-hidden</code>, a visually hidden prefix (<code>&lt;p className="sr-only"&gt;{style.label}:&lt;/p&gt;</code>) identifies the variant for users who browse the Notifications landmark directly with a screen reader cursor, and the dismiss button has an explicit <code>aria-label="Dismiss notification"</code>.</p>

<h3>Opting out with announce: false when a hook already spoke</h3>
<p>The <code>announce?: boolean</code> option on <code>ToastOptions</code> solves a subtle duplication bug that shows up as soon as reusable hooks announce their own outcomes. In <code>hooks/useClipboard.ts</code>, calling <code>copy(text)</code> already invokes <code>announce(successMsg, "polite")</code> on line 51 (and <code>announce(errorMsg, "assertive")</code> on line 68 if clipboard access fails), because many copy buttons on the site do not display a visual toast at all.</p>
<p>In workspaces that do want a visual toast alongside the clipboard confirmation, calling <code>toast.success(...)</code> with default options would send the exact same text to <code>LiveAnnouncer</code> a second time. Both <code>components/crf/CRFStudioContainer.tsx</code> and <code>components/neuro/NeuroReconClient.tsx</code> avoid that double announcement by passing <code>{ announce: false }</code>:</p>

<pre><code class="language-tsx">// components/crf/CRFStudioContainer.tsx
const { copy: copyShareLink } = useClipboard({
  successMessage:
    "View link copied. It opens this navigation state, not the authored study; recipients need their own copy of the study data.",
  onSuccess: () =&gt; {
    try {
      playSuccess();
    } catch {}
    // useClipboard already announced successMessage; show it without speaking it twice.
    toast.success(
      "View link copied. It opens this navigation state, not the authored study; recipients need their own copy of the study data.",
      { announce: false }
    );
  },
});</code></pre>

<p><code>NeuroReconClient.tsx</code> follows the exact same pattern when copying a reconstruction share link (<code>toast.success(..., { duration: 3500, announce: false })</code>). Because the visual toast viewport has no live region of its own and <code>ToastProvider</code> respects <code>options?.announce !== false</code>, the user sees the toast card and hears the clipboard confirmation exactly once.</p>

<h2>Failure mode 4: orphaned hover pauses and timing violations</h2>
<p>Auto-dismissing notifications are a classic trap under <a href="https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html">W3C WCAG 2.2 Understanding SC 2.2.1 (Timing Adjustable)</a>. If a notification disappears after a few seconds with no way to pause it, keyboard users, screen magnifier users, and anyone reading slowly can lose error details before they finish reading them. At the same time, capping the visible stack matters so a burst of events does not cover half the viewport.</p>
<p><code>ToastProvider</code> encodes its visual timing defaults as explicit constants:</p>

<table>
  <thead>
    <tr>
      <th>Constant or rule</th>
      <th>Value</th>
      <th>Behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>DEFAULT_MAX_TOASTS</code></td>
      <td><code>3</code></td>
      <td>Maximum visible toasts in the stack; when a fourth arrives, the oldest toast is shifted out and its timer is cleared immediately.</td>
    </tr>
    <tr>
      <td><code>DEFAULT_DURATION_MS</code></td>
      <td><code>4000</code></td>
      <td>Auto-dismiss timeout for <code>success</code>, <code>info</code>, and <code>warning</code> toasts.</td>
    </tr>
    <tr>
      <td><code>DEFAULT_ERROR_DURATION_MS</code></td>
      <td><code>6000</code></td>
      <td>Longer auto-dismiss timeout for <code>error</code> toasts so users have extra reading time.</td>
    </tr>
    <tr>
      <td><code>duration &lt;= 0</code> or non-finite</td>
      <td><code>Infinity</code></td>
      <td><code>resolveDuration</code> converts <code>0</code>, negative numbers, or <code>Infinity</code> to persistent toasts that arm no timer and stay until dismissed.</td>
    </tr>
  </tbody>
</table>

<p>To support pausing without resetting the clock from scratch on every hover, <code>ToastProvider</code> tracks a <code>Map&lt;string, TimerEntry&gt;</code> in <code>timersRef</code> where each entry stores <code>{ handle, remaining, startedAt }</code>. When the user hovers the viewport (<code>onMouseEnter</code>) or moves keyboard focus into any dismiss button inside it (<code>onFocus</code>), <code>pauseTimers()</code> sets <code>pausedRef.current = true</code>, clears each active timeout handle, and subtracts <code>now - entry.startedAt</code> from <code>entry.remaining</code>. When the pointer leaves (<code>onMouseLeave</code>) or focus leaves the entire viewport (checked in <code>handleBlur</code> via <code>!event.currentTarget.contains(event.relatedTarget as Node | null)</code> so tabbing between two toast dismiss buttons does not prematurely resume timers), <code>resumeTimers()</code> re-arms every entry with its saved <code>remaining</code> milliseconds.</p>

<h3>The orphaned hover-pause bug</h3>
<p>That pause/resume mechanism hides one nasty browser edge case. Suppose a single toast is visible, the user moves their mouse over it (triggering <code>onMouseEnter</code>, which sets <code>pausedRef.current = true</code>), and clicks the close button to dismiss it. The toast DOM node disappears from under the cursor. Because the pointer never crossed out of the removed node, the browser never fires <code>onMouseLeave</code>. If <code>pausedRef.current</code> stays <code>true</code>, then the next toast that arrives five minutes later calls <code>armTimer()</code>, sees <code>pausedRef.current === true</code>, stores a <code>TimerEntry</code> with <code>handle: null</code>, and sits on screen forever.</p>
<p>The fix takes one line inside <code>commit(next)</code> in <code>components/providers/ToastProvider.tsx</code>:</p>

<pre><code class="language-ts">const commit = useCallback((next: ToastItem[]) =&gt; {
  toastsRef.current = next;
  // A toast removed from under the pointer never fires mouseleave, so an
  // empty stack must not leave later toasts stuck in the paused state.
  if (next.length === 0) pausedRef.current = false;
  setToasts(next);
}, []);</code></pre>

<p>Whenever the stack transitions to empty, whether via the close button, <code>dismiss(id)</code>, or <code>dismiss()</code> with no arguments, <code>pausedRef.current</code> resets to <code>false</code>. On component unmount, a cleanup <code>useEffect</code> also clears every handle in <code>timersRef.current</code> and empties the map so no delayed callback fires after teardown.</p>

<h2>Two honest engineering trade-offs</h2>
<p>No queue policy is free, and pretending these constants are universally optimal would be dishonest. Two trade-offs sit right in the middle of <code>lib/a11y/announcer.ts</code>, and both are deliberate choices for this application.</p>
<p>First, holding an active polite announcement for <code>minPoliteDwellMs = 1000</code> trades sub-second immediacy for reliable screen reader onset. If a user triggers two polite updates 150 milliseconds apart, the second message waits up to a full second before entering the polite live region. In a twitchy real-time game or live ticker where 200-millisecond latency is everything, a 1,000 ms dwell would feel sluggish. In our interactive studios and card-table simulations, however, swapping the live region text every 100 milliseconds causes several screen readers to drop the first phrase before speech synthesis even starts, or to clip words mid-syllable. A 1,000 ms dwell gives assistive technology enough runway to begin speaking the initial status while still converging on the newest state within about a second after a burst ends.</p>
<p>Second, keeping <code>assertiveQueue</code> as an unbounded FIFO queue preserves every error message at the risk of longer speech tails during error floods. Unlike polite status updates, where "3 items selected" completely supersedes "2 items selected", two distinct validation errors ("Rule cycle detected" followed by "Export schema mismatch") usually cannot overwrite each other without hiding a failure the user needs to fix. The downside is real: if a broken network loop emits ten assertive errors in a row, the announcer will step through all ten at 3,000 ms each (30 seconds of assertive speech) unless the caller deduplicates or invokes <code>clear()</code>. For our workspaces, where errors come from discrete user actions or guarded studio checks, preserving every assertive alert is the safer default, while callers that can fail in loops are expected to debounce before calling <code>toast.error</code>.</p>

<h2>Deterministic verification across four Vitest suites</h2>
<p>Because timing bugs in live regions and toast stacks are painful to catch manually, the subsystem is backed by four focused Vitest suites totaling just over 1,040 lines of deterministic tests:</p>

<table>
  <thead>
    <tr>
      <th>Test suite</th>
      <th>Environment</th>
      <th>What it locks down</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>__tests__/live-announcer.test.ts</code></td>
      <td>Node (fake <code>setTimeout</code> / <code>clearTimeout</code>)</td>
      <td>Immutable <code>getSnapshot()</code> identity, 30-message polite bursts at 100 ms intervals converging to <code>Event 30</code> with <code>politeQueue.length &lt;= 1</code>, 999 ms vs 1,000 ms dwell boundary, clamping custom <code>minPoliteDwellMs</code> to <code>expirationMs</code>, assertive preemption clearing <code>activePolite</code>, PII SSN masking, and <code>clear()</code> / <code>destroy()</code> cleanup.</td>
    </tr>
    <tr>
      <td><code>__tests__/a11y-provider.test.tsx</code></td>
      <td>DOM (Testing Library + fake timers)</td>
      <td>Persistent <code>sr-only</code> polite and assertive <code>div</code> nodes with <code>aria-atomic="true"</code>, assertive preemption clearing the polite DOM node, masked SSN output in the live region, stable <code>announce</code> callback identity across re-renders, and safe fallback outside <code>A11yProvider</code>.</td>
    </tr>
    <tr>
      <td><code>__tests__/toast-provider.test.tsx</code></td>
      <td>DOM (Testing Library + fake <code>Date</code> and timers)</td>
      <td>Zero <code>[aria-live]</code>, <code>[role="status"]</code>, or <code>[role="alert"]</code> attributes inside <code>toast-viewport</code> (only the 2 root nodes from <code>A11yProvider</code> exist), 4,000 ms vs 6,000 ms default durations, eviction beyond <code>maxVisible</code>, persistent <code>Infinity</code> / <code>0</code> toasts, hover pause/resume remaining-time math, <code>pausedRef</code> reset when a hovered stack empties, unmount timer teardown, and <code>{ announce: false }</code> silence.</td>
    </tr>
    <tr>
      <td><code>__tests__/use-optional-announcer.test.tsx</code></td>
      <td>DOM (Testing Library)</td>
      <td><code>useOptionalAnnouncer()</code> returning <code>null</code> outside a provider, dispatching into the polite live region inside <code>LiveAnnouncerProvider</code>, and keeping <code>useWebGLContextLoss</code> working cleanly in standalone component tests.</td>
    </tr>
  </tbody>
</table>

<p>Keeping <code>LiveAnnouncer</code> completely free of React paid its biggest dividend in <code>__tests__/live-announcer.test.ts</code>. Because that file runs under <code>// @vitest-environment node</code> with fake timers, testing a 30-message burst or checking the exact 999 ms versus 1,000 ms dwell transition takes milliseconds and never flakes on jsdom scheduling. Meanwhile, <code>__tests__/toast-provider.test.tsx</code> fakes <code>Date</code> alongside <code>setTimeout</code> so the hover pause test can advance 3,000 ms into a 4,000 ms toast, pause for 10,000 ms, resume, verify the toast is still mounted at 999 ms, and confirm it disappears at the exact 1,000 ms mark.</p>

<h2>Practical rules I keep for accessible notifications</h2>
<p>If you are building or auditing notifications in a React codebase, four small invariants prevent almost every screen reader regression I have seen in production:</p>
<ul>
  <li>Mount one persistent polite region and one persistent assertive region at the application root on initial render, and hydrate them empty via <code>useSyncExternalStore</code> with a static server snapshot.</li>
  <li>Keep announcement queuing and timers in a plain TypeScript state machine outside React, capping waiting polite updates to one item with a short minimum dwell so bursts converge on the latest state.</li>
  <li>Strip <code>aria-live</code>, <code>role="status"</code>, and <code>role="alert"</code> off your visual toast viewport and cards, route speech through the single root announcer, and give callers an <code>announce: false</code> escape hatch when a lower-level hook like <code>useClipboard</code> already spoke.</li>
  <li>Track remaining toast time explicitly across pointer hover and keyboard focus, and always reset your pause flag when the toast stack empties so a dismissed toast under the cursor cannot freeze future notifications.</li>
</ul>
<p>None of these pieces require a heavy dependency or clever metaprogramming. Together, <code>lib/a11y/announcer.ts</code>, <code>components/providers/A11yProvider.tsx</code>, and <code>components/providers/ToastProvider.tsx</code> weigh in at roughly 850 lines of TypeScript, and they give both sighted users and screen reader users a notification system that stays quiet when it should and speaks clearly when it matters.</p>
`.trim(),
};
