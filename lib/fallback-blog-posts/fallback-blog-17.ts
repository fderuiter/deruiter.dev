import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-17",
  slug: "merging-is-not-releasing",
  title:
    "Weekly Release Trains and Post-Deploy Verification: Separating Code Merges From Production Releases",
  dek: "Why merging pull requests straight to production breaks change control, and how a scheduled release train tests the exact candidate commit, gates database migrations, and publishes a version tag only after live production probes pass.",
  pillar: "field-notes",
  tags: "release-engineering, change-control, ci-cd, github-actions, deployment-safety, engineering-practice",
  published: true,
  reading_time_minutes: 7,
  hero_image_url: null,
  created_at: new Date("2026-10-27T13:00:00.000Z"),
  updated_at: new Date("2026-12-30T14:00:00.000Z"),
  body: `
<p>Merging code into the main branch and releasing software to production solve two different problems. A pull request verifies that one isolated change looks sound against yesterday's baseline. A production release bundles every change accumulated since the last ship, proves that the combined commit works in a real browser, checks that schema changes will not break live traffic, and records verifiable evidence that production actually came up healthy. Separating merges from releases turns deployment from a manual memory exercise into an auditable weekly release train.</p>

<p>For a long time, this site shipped whenever I happened to open the hosting dashboard and click a button to create a deployment. On a busy day, fourteen commits can land on the main branch. Between early and mid-October, I triggered five manual deployments while the last Git version tag sat weeks behind. If anyone had asked which exact set of changes was live, the only honest answer was a commit hash returned by a version endpoint plus whatever I vaguely remembered clicking.</p>

<h2>Why release change control needs its own boundary</h2>

<p>Many clinical software teams end up with the exact same gap. Every individual feature goes through peer review and unit testing, yet the moment a combined batch reaches end users still depends on one engineer's recollection. Disciplined change control asks four plain questions about every production release: what changed since the last release, who authorized it to ship, what test evidence proved the combined build worked, and how the team rolls back if something breaks.</p>

<p>A pull request answers those questions for a single change in isolation. Nothing answers them for the batch sitting in production unless the release itself is a first-class automated step with its own gates and permanent record.</p>

<h2>Disabling deploy-on-merge and building a weekly release train</h2>

<p>The foundational rule is simple: merging a pull request never triggers a production build. Automatic Git-triggered deployments are turned off completely in the hosting configuration. Production ships exclusively through one scheduled workflow, a weekly release train that runs every Sunday evening at 7 PM Central, with an option for manual dispatch when an urgent fix cannot wait for Sunday.</p>

<p>Before the train touches production, it evaluates four gates in strict order and halts at the first failure:</p>

<ul>
  <li>An explicit repository switch must enable the train, and zero open issues may carry the release-hold label. Opening or labeling an issue immediately freezes the train without editing workflow files or rotating secrets.</li>
  <li>The candidate commit is the current tip of the main branch. If the live version endpoint already reports that exact commit hash, the train exits quietly because there is nothing new to ship.</li>
  <li>The repository's required merge summary gate must already have passed on that exact commit hash.</li>
  <li>A migration safety check inspects every SQL migration added between the currently live commit and the candidate commit. Any statement that could break the running application during rollout, such as dropping a table or column, renaming a column, adding a non-nullable constraint without a default, or altering a column type in place, halts the automated train so I can coordinate the rollout manually.</li>
</ul>

<p>Halting on risky schema changes keeps the common path fast while forcing human judgment whenever a release crosses an irreversible database boundary.</p>

<h2>Testing the exact commit that ships</h2>

<p>While designing the train, I ran into a subtle gap that catches a surprising number of teams using squash merges. Every pull request passes the full browser end-to-end suite before it is allowed to merge. However, a squash merge synthesizes a brand-new commit on the main branch, and post-merge continuous integration often skips slow browser suites to conserve runner minutes. That meant the exact commit promoted to production had never actually booted inside a browser.</p>

<p>In practice, the squashed commit is almost always identical in behavior to the pull request branch, especially when branch protection requires an up-to-date base. Even so, "almost always" is a weak phrase to put in a release record, and concurrent merges can still interact in ways isolated pull request runs never saw.</p>

<p>To close that gap, the release train builds the candidate commit itself under the same bundle size budgets enforced in pull request checks, then runs the full Chromium Playwright suite against that candidate across three parallel shards inside the same digest-pinned container image. Those test runners receive only read-only repository permissions. If any browser test fails, production remains untouched and the workflow opens a tracking issue assigned to me. Because nothing changed in production, that failure issue does not apply a release hold, so once the bug is fixed on main, next week's train proceeds normally.</p>

<h2>Narrow deploy credentials and post-probe release publishing</h2>

<p>Once every pre-deploy gate passes, the train drafts a GitHub Release. The next semantic version is derived automatically from the conventional commit messages since the previous tag: any feature commit increments the minor version, while fixes and maintenance work increment the patch version. The train double-checks that the main branch still points to the verified candidate commit, then sends a single HTTP POST request to a scoped hosting deploy hook.</p>

<p>Keeping the deployment credential narrow matters as much as the test gates. That deploy hook URL can do exactly one thing: ask the hosting platform to build the main branch. It cannot read environment variables, alter DNS records, run database migrations, or delete deployments. Database credentials remain inside the hosting environment, and the release workflow never holds a broad platform API token.</p>

<p>Triggering the build does not finish the release. The train polls the live site's version endpoint for up to forty minutes until production reports the new candidate commit hash. Only then does it execute synthetic live-site probes against production routes. When those live probes pass, the train publishes the draft GitHub Release, which creates the permanent Git version tag. If the deploy times out or any live probe fails, the release remains an unpublished draft and the train opens a release-hold issue that blocks subsequent weekly runs until a human investigates.</p>

<p>That ordering gives every version tag on the repository a clear meaning: a tag marks a commit that was verified in live production, never a commit that someone merely hoped would deploy.</p>

<p>The first production release under this system shipped from a manual trigger on October 27. Every gate passed, and the deploy hook built production even with automatic Git deployments switched off. That interaction was not explicitly promised in the hosting provider's documentation, so the real run served as the empirical test, paired with a written fallback procedure in case the hosting behavior ever changes.</p>

<h2>The dry run that quietly probed nothing</h2>

<p>The release train includes a dry-run mode intended to run the live-site smoke probes without drafting a release or triggering a deployment. The very first dry run finished with a bright green checkmark. When I opened the run summary, the smoke-test stage had been silently skipped.</p>

<p>The root cause is a classic workflow expression trap. The probe stage's conditional expression omitted an explicit status function, so the workflow runner implicitly required every upstream stage to succeed. Because a dry run intentionally skips the build and deploy stages, that implicit success requirement evaluated to false and skipped the probes too. Fixing the condition to explicitly allow skipped upstream stages while still respecting cancellation solved the bug, and a unit test over the workflow file now locks that expression in place.</p>

<p>A skipped stage displays as a quiet grey dot inside an otherwise green workflow summary, and busy engineers rarely audit grey dots. Any release gate worth having needs an automated check proving the gate actually executes in every mode it supports.</p>

<h2>Release habits worth carrying to any engineering team</h2>

<ul>
  <li>Decouple code merges from production releases, and give every release an explicit record linking the version tag, release notes, commit diff, and verification run.</li>
  <li>Verify the exact commit or artifact you promote. Whenever your merge strategy synthesizes a new commit, run end-to-end checks on that commit before shipping.</li>
  <li>Publish the release tag only after production answers with the new version and passes live synthetic probes, so your tags document verified history rather than intent.</li>
  <li>Make pausing a release cheaper and safer than bypassing a check. Applying an issue label to hold the train takes two seconds, and removing it requires a deliberate human decision.</li>
  <li>Keep deployment credentials as narrow as the platform allows. A branch-scoped deploy hook limits the blast radius far better than a full-access account token.</li>
</ul>

<p>Rollback remains an intentional human action through the hosting platform's instant rollback control. None of this machinery turns a personal engineering site into a formally validated regulated system, and it does not claim to. What it provides is a clean chain of custody from every weekly release tag back to the exact pull requests and live checks that earned it.</p>

<p>For related operational notes on CI reliability, parallel agent merges, and database migration safety, read <a href="/blog/a-check-that-always-fails">A Check That Always Fails Is Worse Than None</a>, <a href="/blog/four-lanes-one-merge-slot">Four Lanes, One Merge Slot</a>, and <a href="/blog/sql-migration-safety-pipeline-static-lint-and-disposable-replay">Shipping an End to End SQL Migration Safety Pipeline With Static Linting and Disposable Replay</a>.</p>
`.trim(),
};
