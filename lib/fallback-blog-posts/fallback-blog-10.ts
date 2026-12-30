import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-10",
  slug: "notes-from-my-first-job",
  title: "Patty's Drive-Thru: Notes From My First Job",
  dek: "How working a fast-food drive-thru window from 2014 to 2017 shaped the mechanics of a small first-person browser game and the way I think about operator-facing software.",
  pillar: "field-notes",
  tags: "field-notes, game-design, arcade, patty-drive-thru, operator-ux, personal",
  published: true,
  reading_time_minutes: 4,
  hero_image_url: null,
  created_at: new Date("2026-10-06T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T22:15:00.000Z"),
  body: `
<p>Most of this site focuses on software systems: clinical data pipelines, formal proofs, and browser rendering loops. This note is about the person building those systems and the work that came long before any of them. From 2014 to 2017, on and off through school, I worked the drive-thru window at a fast-food restaurant. I do not look back on those shifts fondly, yet they shaped how I notice friction in tools and how I treat people doing repetitive work under a clock. I turned one shift of that experience into a small first-person game where you can <a href="/arcade/patty-drive-thru">clock in at Patty's Drive-Thru</a>.</p>

<p>Turning a real shift into a playable slice taught me something unexpected about both game design and interface engineering. A drive-thru booth is already a high-pressure state machine with noisy inputs, flaky hardware, nested menus, and a strict timer hanging directly above your head.</p>

<h2>What made it into the drive-thru booth</h2>

<p>When I sat down to decide what belonged inside the game, I skipped grand plots and focused on the small, concrete details that defined every rush hour at the window:</p>

<ul>
  <li>The overhead order monitor where open tickets turned from green to yellow and then to angry red while you waited on someone else's station, turning a queue metric into constant ambient stress.</li>
  <li>A point-of-sale register that buried routine customer modifications three or four sub-menus deep, punishing anyone who had not yet memorized the layout by muscle memory.</li>
  <li>An automated drink dispenser that dropped cups or missed orders often enough that clearing jams and re-entering drinks became a normal step in the workflow rather than an exception.</li>
  <li>The coffee brewer button I was legally prohibited from pressing for years because I was under eighteen, forcing me to flag down an older coworker in the middle of a lunch rush just to pour a hot drink.</li>
  <li>A shift supervisor who treated ten seconds of standing still between cars as a personal offense, and headset orders spoken as if a disembodied machine sat on the other end of the speaker.</li>
</ul>

<p>Every one of those details translates directly into interactive mechanics because they represent real constraints: split attention, unreliable automation, awkward UI hierarchy, and external pacing you cannot pause. Players feel the exact rhythm of a busy window within sixty seconds without needing a single paragraph of exposition.</p>

<h2>How drive-thru work quietly shapes software design</h2>

<p>Years later, working on clinical data tools and high-throughput operational interfaces, I still recognize the exact design flaws I hated on that register. Software designed in a quiet conference room often hides frequent actions behind tidy nested categories that look organized in a wireframe and fall apart when an operator has eight seconds to complete a task while listening to someone speak.</p>

<p>The same goes for flaky automation. On paper, an automated drink machine saves labor. In reality, when an automated step fails quietly or requires a slow manual reset without clear state feedback, the human operator ends up babysitting the machine while the queue backs up behind them. Whether you are designing a clinical form entry screen, a lab reconciliation workbench, or a fast-food terminal, respecting the operator means keeping common actions flat, making error recovery fast, and never pretending a noisy environment is calm.</p>

<h2>What stayed out of the game</h2>

<p>Turning personal history into a public artifact requires clear boundaries. The restaurant chain in the game is fictional and every character is renamed or composited. More importantly, some parts of working low-wage service shifts do not belong inside a lighthearted browser arcade, and I left those parts out on purpose.</p>

<p>The goal of the game is to capture the cadence, the sensory clutter, and the small absurdities of the booth without turning real people into caricatures or exploiting bad days for drama. Editing out what does not belong is just as important as getting the ticket colors right.</p>

<h2>What those shifts actually taught me</h2>

<p>The best manager I worked under there was the general manager, who treated teenagers on the closing shift with steady kindness even when nobody above her required it. That contrast stayed with me. Most of what I carried away from those three years came from observing the rest of the room: how fast people stop seeing the human being standing behind a uniform and a headset, and how little effort it actually costs to stay decent when a line is moving slowly.</p>

<p>In engineering, it is easy to talk about empathy as a UX buzzword. Remembering what it feels like to be on the receiving end of a badly designed interface and an impatient queue keeps that idea grounded.</p>

<h2>Where the game goes next</h2>

<p>Later updates may add the Friday night fry station, the stack of plastic trays I used to sing about during closing cleanup, and the dish pit at the end of a double shift. For now, the booth holds one focused shift and a faithful register: you can <a href="/arcade/patty-drive-thru">clock in at Patty's Drive-Thru</a> right in the browser.</p>

<p>If you are curious about the engineering side of how arcade games on this site are structured across desktop and mobile screens, read <a href="/blog/one-game-three-screens">One Game, Three Screens</a> or <a href="/blog/sub-pixel-canvas-deterministic-browser-physics">Deterministic 60 Hz Browser Physics, Zero-Allocation Loops, and High-DPI Canvas Rendering</a>.</p>
`.trim(),
};
