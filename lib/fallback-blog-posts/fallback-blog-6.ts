import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-6",
  slug: "typography-as-accessibility-infrastructure",
  title: "Typography Is Infrastructure, Not Decoration",
  dek: "Treating a typeface as a brand decision rather than a reading system is a defensible choice, right up until you watch someone you love fail to read your page.",
  pillar: "accessibility-engineering",
  tags: "accessibility, typography, dyslexia, wcag, cls, opendyslexic, cognitive-load",
  published: true,
  reading_time_minutes: 8,
  hero_image_url: null,
  created_at: new Date("2026-09-19T00:00:00.000Z"),
  updated_at: new Date("2026-09-19T00:00:00.000Z"),
  body: `
<h2>The part a checklist will not tell you</h2>
<p>An automated accessibility audit will confirm your contrast ratios and your heading order. It will pass a page that is exhausting to read, because the properties that make prose readable for a dyslexic reader (glyph disambiguation, character orientation, line rhythm, the absence of reflow) are not in the checklist.</p>
<p>The tooling can only check what it can measure. Contrast is measurable from a pair of colours. Whether <strong>b</strong>, <strong>d</strong>, <strong>p</strong> and <strong>q</strong> are rotationally confusable in a given typeface is a property of the letterforms, and no linter has an opinion about it.</p>

<h2>Three jobs, three typefaces</h2>
<p>The instinct is to pick one accessible font and apply it everywhere. That trades one compromise for another, because headings and body prose are doing different work.</p>
<ul>
  <li><strong>Headings: Lexend.</strong> Designed around reading-speed research, with expanded spacing and distinct silhouettes. Headings are scanned, not read; silhouette matters more than fine detail.</li>
  <li><strong>Prose and UI: Atkinson Hyperlegible.</strong> Commissioned by the Braille Institute specifically to disambiguate the pairs that collapse in most grotesques: uppercase I, lowercase l, and the numeral 1. Body text is read linearly, so per-character certainty is what counts.</li>
  <li><strong>Opt-in mode: OpenDyslexic.</strong> Weighted bottoms anchor each glyph's orientation, which is what prevents the rotational flipping that makes letters "swim".</li>
</ul>
<p>OpenDyslexic is an <em>option</em> on purpose. The evidence for dyslexia-specific typefaces is mixed, and imposing one on every reader substitutes a different assumption for the one you removed. Making it a one-click persistent toggle respects that the reader knows their own needs better than the research aggregate does.</p>

<h2>Layout shift is an accessibility bug</h2>
<p>Layout shift usually gets filed under performance. A reader who has lost their place in a paragraph because the page reflowed has to find it again. For a fluent reader that costs a fraction of a second. For someone who is decoding effortfully, it can mean restarting the paragraph. Cumulative Layout Shift is a cognitive cost first and a performance metric second, and a font switch is the most disruptive shift there is, because it moves every line simultaneously.</p>
<p>So a typography toggle has an unusually strict requirement: it must produce no layout shift at all. That rules out swapping a stylesheet and hoping metrics are close, and it rules out reading the preference in an effect after hydration; by then the first paint has already happened in the wrong font.</p>

<pre><code class="language-typescript">
// Measure before paint, not after mount.
// Reading persisted preference in an effect guarantees a flash: the
// server-rendered markup has already committed to the default face.
const mode = useSyncExternalStore(
  subscribeToTypographyMode,
  getTypographyMode,      // client snapshot
  getServerTypographyMode // server snapshot - must not read storage
);
</code></pre>

<p>The general technique: precompute text layout against known font metrics rather than letting the browser discover them, so the space a block will occupy is decided before anything renders into it. Swapping the face then changes glyphs without moving lines.</p>

<h2>Why this is worth the effort</h2>
<p>Accessible typography is usually justified as compliance, which is true and also the least interesting reason. The honest version is narrower: someone specific could not read the thing you made, and you could fix it.</p>
<p>The techniques generalise to a reader with a migraine, a reader on a phone in sunlight, or a reader in their fourth hour of a long shift. But they generalise <em>because</em> they were designed for a hard case rather than an average one. Designing for the average produces the geometric grotesque everyone already ships.</p>

<p>The full build (the tripartite hierarchy, the zero-FOUT initialisation, and the Pretext reflow engine) is documented in <a href="/case-studies/designing-for-my-brother">Designing for My Brother</a>.</p>
`.trim(),
};
