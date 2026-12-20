import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-17",
  slug: "merging-is-not-releasing",
  title: "Merging Is Not Releasing",
  dek: "This site used to ship whenever I remembered to press a button. Now it ships once a week, and a release only counts after the live site has passed its checks.",
  pillar: "field-notes",
  tags: "release-engineering, change-control, ci, github-actions, vercel, engineering-practice",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-10-27T13:00:00.000Z"),
  updated_at: new Date("2026-10-27T13:00:00.000Z"),
  body: `
<h2>What a release used to be</h2>
<p>Until 26 October, production shipped when I opened the Vercel dashboard and pressed Create Deployment. About fourteen commits reach main on a typical day. I released five times between 4 and 19 October, and the last version tag was v0.4.1, from 30 September. If you had asked which version was live, the true answer was a commit SHA from <code>/api/version</code> and whatever I remembered about it.</p>
<p>Clinical systems often have the same shape. Each change is reviewed and tested on its own, but the release, the moment changes reach the people using them, rests on one person's memory. Change control asks a release four questions: what changed, who decided it should ship, what evidence showed it worked, and how do we get back. A pull request answers them for one change. Nothing answered them for the batch that went live.</p>

<h2>Merges never deploy</h2>
<p>The first rule is that a merge does nothing to production. <code>vercel.json</code> sets <code>git.deploymentEnabled</code> to <code>false</code>, so merges and branch pushes never start a build. Production ships from one GitHub Actions workflow, the weekly release train, every Sunday evening at 7 PM Central. I can also start it by hand.</p>
<p>The train checks its gates in order and stops at the first that fails:</p>
<ul>
  <li>It runs only while a repository variable says it is on, and not at all while any open issue carries the <code>release:hold</code> label.</li>
  <li>The candidate is the head of main. If the live site already serves it, there is nothing to release.</li>
  <li>The repository's required check, Merge Gate, must have passed on that exact commit.</li>
  <li>A script reads every database migration added between the live commit and the candidate and flags statements that would break the running app: dropped tables or columns, renames, new NOT NULL constraints, type changes. A finding holds the release so that I ship it by hand.</li>
</ul>

<h2>Test the commit you ship</h2>
<p>I did not see this gap coming. Every pull request passes the full browser suite before it merges. A squash merge then creates a new commit, and CI on main skips the browser jobs, so the commit that ships has never been in a browser. It is almost always the same code as the pull request, and "almost always" is a poor thing to write in a release record.</p>
<p>So the train builds the candidate itself, with the same bundle budgets as CI, and runs the full Chromium Playwright suite against it in three shards, in the same digest-pinned container image. Those jobs get a read-only token. If they fail, nothing ships and the train opens an issue for me. That issue does not hold next week's train, because production has not changed.</p>

<h2>Publish after production answers</h2>
<p>With the gates passed, the train drafts a GitHub Release. The version comes from the commit messages since the last tag: a feature bumps the minor number, anything else the patch. It checks that main still points at the candidate, then POSTs a Vercel Deploy Hook. The hook can build main and do nothing else, and its URL is the only production-related value GitHub holds. Database credentials stay in Vercel. The train never holds a Vercel token, never runs a migration and never builds what ships.</p>
<p>Then it waits up to 40 minutes for <code>/api/version</code> to report the release commit, runs the synthetic probes against the live site, and only after they pass publishes the Release, which creates the tag. If any of that fails, the Release stays a draft and the train opens a <code>release:hold</code> issue assigned to me, which also stops next week's run. A version tag on this repository now records a commit that passed in production.</p>
<p>v1.0.0 shipped this way on 27 October, from a manual run. Every gate passed, and the Deploy Hook built production while Git deployments were switched off. Vercel does not document that those two work together. The first real run is how we found out, and the decision record says what to do if Vercel changes it.</p>

<h2>The dry run that probed nothing</h2>
<p>The train has a dry-run mode that probes the live site without drafting or deploying anything. The first dry run finished green. Its smoke-test job had been skipped.</p>
<p>The probe job's <code>if</code> condition had no status function, so GitHub Actions added an implicit <code>success()</code>, which is false whenever any upstream job was skipped. A dry run always skips the release-candidate jobs. The fix was an explicit condition starting with <code>!cancelled()</code>, and a test now pins it (#3027). A skipped job shows as a grey icon in a green run, and nobody reads grey icons, so a gate needs a test that proves it ran.</p>

<h2>What I would keep anywhere</h2>
<ul>
  <li>Separate merging from releasing, and give each release its own record: a version, notes, a compare link and the evidence.</li>
  <li>Test the artifact you ship. If your merge strategy creates a new commit, test that commit.</li>
  <li>Publish the release record after production has answered, so it describes what happened.</li>
  <li>Make holding a release cheaper than overriding a check. Here a label on an issue stops the train, and removing it is a deliberate act.</li>
  <li>Keep the deploy credential narrow. A URL that can only rebuild one branch can do far less harm than a token that can do anything.</li>
</ul>
<p>Rollback is still a person, using Vercel's Instant Rollback. None of this makes the site a validated system. It does mean every week's changes have a record a reviewer can follow from the Release to each pull request in it.</p>
`.trim(),
};
