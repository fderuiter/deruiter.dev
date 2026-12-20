import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-2",
  slug: "statecharts-invariant-verification-high-assurance-frontends",
  title: "Statecharts and Invariant Verification in High-Assurance Frontends",
  dek: "Modelling frontend UI state as a statechart, so a high-stakes workflow has no impossible states and no unreachable ones.",
  pillar: "formal-verification",
  tags: "formal-methods, verification, statecharts, invariants, tla, distributed-systems",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-03-05T00:00:00.000Z"),
  updated_at: new Date("2026-03-05T00:00:00.000Z"),
  body: `
<h2>Boolean flags multiply states</h2>
<p>High-assurance frontends (clinical dosing calculators, radiation oncology planners, medical telemetry consoles) often track state with separate boolean flags such as <code>isLoading</code>, <code>isError</code> and <code>isSubmitting</code>. The combinations grow exponentially. Four independent flags allow 16 states, and only four or five of them are valid clinical operations.</p>
<p>Sooner or later the impossible states show up in production: a stale error dialog drawn over a spinning loader, or a submit button that re-enables while the request is still in flight. In a consumer web app, the user refreshes the page. In regulated medical software, an ambiguous screen can lead to a duplicate dispense or a dose calculation nobody verified.</p>

<h2>Statecharts as the contract</h2>
<p>A <strong>statechart</strong> is a hierarchical state machine. Define the UI as one and its transitions become deterministic and closed. Every valid state, every permitted event and the full transition matrix are written down as the contract:</p>

<pre><code class="language-typescript">
type DosingWorkflowState =
  | { status: "idle" }
  | { status: "calculating"; inputHash: string }
  | { status: "verified"; dosageMg: number; auditSig: string }
  | { status: "flagged_contraindication"; code: string; rationale: string };

type DosingWorkflowEvent =
  | { type: "INPUT_SUBMITTED"; patientWeightKg: number; serumCreatinine: number }
  | { type: "CALCULATION_SUCCEEDED"; dosageMg: number; auditSig: string }
  | { type: "CONTRAINDICATION_DETECTED"; code: string; rationale: string }
  | { type: "RESET" };
</code></pre>

<h3>Hierarchy</h3>
<p>Statecharts add hierarchy, orthogonal regions and guarded transitions to plain finite state machines. A multi-step wizard doesn't have to flatten into dozens of loose states: nested compound states keep their own invariants without leaking them into the parent.</p>

<h2>Checking the model</h2>
<p>A statechart is a formal object, so it can be checked before any code runs in a browser. Automated state space exploration tests reachability across every possible sequence of user interactions:</p>

<ul>
  <li>No deadlocks: no sequence of states can trap the user without a reset or an exit.</li>
  <li>Safety: the app can never enter <code>dispensed</code> unless it passed through <code>verified</code> with a cryptographic audit signature that hadn't expired.</li>
  <li>Event coverage: an unexpected event that arrives during network lag is either handled or dropped, never left to throw at runtime.</li>
</ul>

<h3>Race conditions removed by construction</h3>
<p>Take the classic typeahead race. A user types query A, then query B. Response B arrives first, and then the stale response A overwrites the view. In a statechart, entering the <code>searching</code> state cancels any pending actor invocations from earlier queries, so the race can't happen and there is no cancellation token to bolt on.</p>

<h2>What adoption takes</h2>
<p>Statecharts ask you to think about discrete transitions before you write any event callbacks in React hooks, and that takes some getting used to. The payoff grows over the life of a system. When clinical requirements change, updating the transition matrix shows the missing edges and unreachable states at compile time.</p>

<p>To see formal verification applied to interactive directed acyclic graphs (DAGs), try the <a href="/proof">Proof Studio</a>, or read about the compiler architecture in the <a href="/case-studies/crf-xl">CRF-XL Case Study</a>. The <a href="/neuro">NeuroRecon 3D Brain Studio</a> checks its simulation invariants live.</p>
`.trim(),
};
