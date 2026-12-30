import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-6",
  slug: "typography-as-accessibility-infrastructure",
  title:
    "Accessible Typography as Infrastructure: Dyslexia-Friendly Typefaces and Zero-Reflow Switching",
  dek: "Why automated WCAG contrast checks miss reading fatigue, how a three-role font system separates scanning from linear reading, and how metric-aware layout prevents layout shift when switching typefaces.",
  pillar: "accessibility-engineering",
  tags: "accessibility, typography, dyslexia, wcag, cls, opendyslexic, cognitive-load, font-metrics",
  published: true,
  reading_time_minutes: 6,
  hero_image_url: null,
  created_at: new Date("2026-09-19T00:00:00.000Z"),
  updated_at: new Date("2026-12-29T22:15:00.000Z"),
  body: `
<p>Automated accessibility audits verify color contrast ratios, landmark roles, and heading order, yet a page that passes every automated check can still exhaust a dyslexic reader within two paragraphs. Treating typography as reading infrastructure means picking typefaces for distinct visual tasks, offering an opt-in dyslexia mode that persists across visits, and preventing layout reflow so a font change never knocks a reader off their line.</p>

<p>Most teams treat a typeface as a brand choice and stop once contrast meets WCAG thresholds. That approach feels defensible until you watch someone you care about struggle through a clean, high-contrast page because the letterforms collapse into one another or the text jumps mid-sentence during page load.</p>

<h2>What automated WCAG accessibility checklists miss about typography</h2>

<p>Accessibility tooling checks what software can measure deterministically from CSS and the DOM. Contrast is an exact ratio computed from two color values. Heading hierarchy is a tree traversal. Those checks catch real defects, and you should keep them in continuous integration, yet they say almost nothing about how human vision decodes dense prose.</p>

<p>For many dyslexic readers, and for anyone reading under fatigue, glare, or low vision, the main friction lives inside individual glyph shapes and line rhythm. Geometric sans-serif typefaces frequently mirror lowercase b and d, or p and q, as exact rotations of the same bowl and stem. They also collapse uppercase I, lowercase l, and the numeral 1 into nearly identical vertical strokes. When a reader has to infer a character from surrounding word context instead of recognizing its shape immediately, decoding speed drops and working memory fills up fast.</p>

<p>Line length, inter-letter spacing, and visual stability matter just as much as individual glyphs. Crowded apertures close up at small sizes, overly wide measure forces long eye sweeps back to the left margin, and any sudden vertical shift resets the reader's visual anchor. None of those failure modes trigger a standard contrast linter.</p>

<h2>Assigning three distinct typefaces to three reading jobs</h2>

<p>When teams decide to take readable typography seriously, the usual first instinct is to pick one accessible typeface and apply it across every element on the site. That forces a single compromise onto two very different reading behaviors: scanning a page for structure and reading multi-paragraph prose linearly.</p>

<p>Splitting the font system by role lets each typeface play to its actual strength:</p>

<ul>
  <li>Lexend handles display headings and section titles. Developed around reading-fluency research, its expanded spacing and open counters give headings clear word silhouettes so readers can scan a table of contents or skim section breaks quickly.</li>
  <li>Atkinson Hyperlegible handles body prose and interface controls. Commissioned by the Braille Institute for low-vision readers, it exaggerates the distinguishing features of commonly confused pairs such as uppercase I, lowercase l, and the numeral 1, or zero and uppercase O. During sustained linear reading, per-character certainty beats geometric symmetry.</li>
  <li>OpenDyslexic stays available as a persistent one-click opt-in mode. Its weighted lower stems visually anchor each glyph's baseline orientation, which helps some readers reduce the perception that letters are flipping or drifting on the line.</li>
</ul>

<p>Keeping OpenDyslexic strictly opt-in is a deliberate architectural choice. Published reading research on dyslexia-specific typefaces shows mixed results across populations, and some readers find heavy weighted bottoms slower or more distracting than a clean hyperlegible sans-serif. Forcing a single preference on every visitor replaces one untested assumption with another. Giving the reader a persistent, zero-friction toggle respects the fact that an individual reader knows what reduces their eye strain better than any population average.</p>

<h2>Why Cumulative Layout Shift and font reflow are cognitive accessibility bugs</h2>

<p>Engineering teams usually track Cumulative Layout Shift (CLS) as a Core Web Vitals search metric. In practice, unexpected layout shift is a cognitive accessibility failure first and a performance score second.</p>

<p>When a web font finishes loading late and swaps in with wider character advances than the fallback font, paragraphs wrap onto extra lines and push everything below them downward. A fluent reader loses a fraction of a second finding their place again. A reader who is decoding text effortfully often has to restart the entire paragraph, and if a toggle triggers a full-page reflow across a long technical article, the scroll position can drift completely out of sight.</p>

<h3>Eliminating flash of unstyled text before first paint</h3>

<p>A persistent typography toggle introduces a strict rendering constraint: returning visitors who enabled an alternate reading mode must see their chosen typeface on the very first paint, with zero flash back to the default face. Reading a stored preference only inside a client-side effect after hydration guarantees a visible flicker, because the browser has already painted the server-rendered default typography before the effect runs.</p>

<p>Solving that cleanly requires coordinating two layers. First, an inline pre-paint initialization step applies the saved reading mode before the browser commits the initial frame, while keeping server and client state subscriptions cleanly separated so hydration stays deterministic. Second, font-metric overrides align fallback ascent, descent, line gap, and size-adjust values as closely as possible to the target web font so any brief fallback window occupies the same vertical box.</p>

<h3>Precomputing text layout metrics to hold lines steady</h3>

<p>When a reader switches typefaces interactively mid-article, swapping a stylesheet and hoping the metrics match closely enough almost always fails because OpenDyslexic has noticeably wider advances than Atkinson Hyperlegible. The reliable technique is metric-aware layout: measuring text blocks against known font metrics ahead of render so container heights and line budgets are accounted for explicitly before glyphs change. Swapping the active face then updates the letterforms in place without bouncing surrounding controls or collapsing adjacent sections.</p>

<h2>Honest trade-offs of a multi-font reading system</h2>

<p>Shipping three purposeful typefaces with metric-aware layout costs more than referencing a single system font stack. Every additional font family adds network bytes, subsetting work, and fallback-metric tuning across operating systems. You also have to audit custom components such as interactive tables, canvas labels, and dense badges to make sure wider glyphs never clip inside fixed-width containers when a visitor switches modes.</p>

<p>Testing also gets more involved. Visual regression checks need to exercise both the default hyperlegible stack and the opt-in dyslexia mode across narrow mobile viewports, because a button label that fits comfortably in Atkinson Hyperlegible can wrap awkwardly in OpenDyslexic if you hard-coded tight padding.</p>

<h2>Why designing for a hard reading case helps everyone</h2>

<p>Accessible typography is often framed purely as a legal or policy requirement. The more honest motivation is personal: someone specific tried to read what you built, ran into avoidable friction, and you had the tools to remove it.</p>

<p>The interesting bonus is how broadly those improvements carry over. Disambiguated letterforms, calm line spacing, and zero-reflow font loading also help an engineer reading documentation on a phone in direct sunlight, a clinician checking a table during the tenth hour of a shift, or anyone working through a migraine. Those benefits generalize cleanly because they were engineered for a demanding reading case rather than an imaginary average user.</p>

<p>You can read the full story behind this reading system in <a href="/case-studies/designing-for-my-brother">Designing for My Brother</a>, or explore related accessibility engineering work in <a href="/blog/wcag-2-2-overlay-stack-and-ci-gate">WCAG 2.2 Overlay Stack and CI Gate</a> and <a href="/blog/keyboard-and-svg-accessibility-in-interactive-web-tools">Keyboard and SVG Accessibility in Interactive Web Tools</a>.</p>
`.trim(),
};
