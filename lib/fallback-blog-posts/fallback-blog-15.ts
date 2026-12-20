import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-15",
  slug: "a-check-that-always-fails",
  title: "A Check That Always Fails Is Worse Than None",
  dek: "For twelve days every release of this site needed a manual override past a failing check. The fix was to delete the check, and the reason is worth keeping.",
  pillar: "field-notes",
  tags: "deployment, vercel, ci, quality-gates, incidents, engineering-practice",
  published: true,
  reading_time_minutes: 5,
  hero_image_url: null,
  created_at: new Date("2026-10-26T12:00:00.000Z"),
  updated_at: new Date("2026-10-26T12:00:00.000Z"),
  body: `
<h2>Twelve days of Force Promote</h2>
<p>Every production deploy of this site since 14 October went the same way. The build finished and the deployment showed READY. Then nothing happened. The domain stayed on the old deployment until I opened the Vercel dashboard and pressed Force Promote. On 25 October one deployment sat READY for almost an hour before I did.</p>
<p>I had stopped noticing. Pressing Force Promote had become a step in the release, the same as pressing Deploy.</p>

<h2>What was failing</h2>
<p>Vercel holds a production deployment off its domains until the project's Deployment Checks pass. This project had two, Lint and Typecheck, which Vercel runs itself in a separate sandbox. The runbook, the deployment guide and an architecture decision record all said something else: that the check waited for the GitHub Merge Gate. That check had never been configured. The documents described a control that did not exist, and nobody re-read the settings page because the documents sounded sure.</p>
<p>Lint passed every time. Typecheck printed "Types generated successfully", ran for about 80 seconds, and exited with code 137. Every production deployment checked since the 14th had failed the same way: eight of them.</p>
<p>Exit 137 is a SIGKILL from the out-of-memory killer. The sandbox ran <code>tsc</code> with a 3,584 MB heap ceiling alongside ESLint, and the two did not fit in its memory together. This project had already raised that ceiling twice, most recently on 24 October, after two pull requests crossed the CI budget together. A third raise would not have helped: <code>--max-old-space-size</code> moves V8's limit, not the machine's.</p>

<h2>Remove it, don't fix it</h2>
<p>One fix was to make the check pass with a smaller program, a bigger sandbox or lint on its own. First I asked what the check caught that nothing else did, and the answer was nothing.</p>
<ul>
  <li>CI already runs both. The static gate runs lint and a cold type check on every pull request and every push to main, and the main branch requires it.</li>
  <li>The production build type-checks itself. It runs the type check as its own step before anything is compiled. A type error fails the build, so it never gets far enough for a deployment check to hold it.</li>
</ul>
<p>The Typecheck check was a third run of the same verification, on a machine too small for it. When it worked, it added nothing. When it failed, which was always, it taught the person releasing to override it. I removed both checks. The next production deploy had the domain 2.6 seconds after it was READY.</p>

<h2>Don't swap in the obvious replacement</h2>
<p>The documents had promised a Merge Gate check, so wiring one up looked like the obvious fix, but it would have failed in a new way. CI cancels an in-progress run on main when a newer merge lands, which keeps the queue short. A commit whose run was cancelled never gets a passing Merge Gate, so on a busy day the check would have held back any commit that was not the last to land. The documents now say what is configured, which is nothing, and why.</p>

<h2>A gate is worth what only it catches</h2>
<p>An earlier post here, <a href="/blog/the-cost-of-being-wrong-quietly">The Cost of Being Wrong Quietly</a>, argued that a green check is only evidence when a red one was possible. A check that is always red is no evidence either, and it does more damage than having no check, because it trains people to click past red. By the time a real failure arrived, Force Promote would have been muscle memory.</p>
<p>Questions I now ask of any gate:</p>
<ul>
  <li>What does it catch that nothing earlier catches? If the answer is nothing, it is cost and noise.</li>
  <li>When did it last pass? A gate that has not passed in a week has become a step people skip.</li>
  <li>Does the documentation match the settings page? Check the provider's settings. Here the runbook and the provider disagreed about which check even existed.</li>
  <li>Is the fix more resources, or less duplication? Raising a limit is right when the work is necessary. Here it was the third copy of the same work.</li>
</ul>
<p>An override button is useful, and it should feel unusual every time you press it. Once pressing it is routine, look at the thing it overrides.</p>
`.trim(),
};
