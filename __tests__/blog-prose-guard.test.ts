// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FALLBACK_BLOG_POSTS } from "@/lib/fallback-blog-posts";
import {
  BANNED_TERMS,
  checkProse,
  DASH_PATTERNS,
  htmlProseLines,
} from "../scripts/readme-lint";

/**
 * Strips HTML tags while keeping `<pre>`/`<code>` text content and exact line
 * boundaries, so `checkProse` flags literal dashes and HTML dash entities even
 * inside code samples while ignoring HTML attributes (such as `compileTerms`
 * glossary tooltip attributes).
 */
function stripHtmlTagsLines(html: string): string[] {
  return html
    .replace(/<[^>]+>/g, (match) =>
      match.includes("\n") ? match.replace(/[^\n]/g, "") : " "
    )
    .split("\n");
}

function checkHtmlField(label: string, html: string) {
  return checkProse(label, htmlProseLines(html), stripHtmlTagsLines(html));
}

describe("blog prose dash and filler guard", () => {
  it("keeps every fallback blog post title, dek, and body free of dashes and banned filler terms", () => {
    const violations: string[] = [];

    for (const post of FALLBACK_BLOG_POSTS) {
      const fields = [
        ["title", post.title],
        ["dek", post.dek],
        ["body", post.body],
      ] as const;

      for (const [field, content] of fields) {
        const findings = checkHtmlField(`${post.slug}.${field}`, content);
        for (const finding of findings) {
          violations.push(
            `${post.slug}.${field}:${finding.line}: ${finding.message}`
          );
        }
      }
    }

    expect(
      violations,
      `Found blog prose dash or banned filler violations:\n${violations.join("\n")}`
    ).toEqual([]);
  });

  describe("htmlProseLines and checkProse", () => {
    it("exports the canonical dash patterns and banned filler terms", () => {
      expect(DASH_PATTERNS.length).toBeGreaterThanOrEqual(5);
      expect(BANNED_TERMS).toContain("robust");
      expect(BANNED_TERMS).toContain("we're excited");
    });

    it("flags literal dashes, HTML dash entities, and spaced double hyphens in HTML prose", () => {
      const html = [
        "<p>One \u2014 two</p>",
        "<p>Pages 1\u20132</p>",
        "<p>A &mdash; B</p>",
        "<p>A &#8212; B</p>",
        "<p>A &#x2014; B</p>",
        "<p>A &ndash; B</p>",
        "<p>A &#8211; B</p>",
        "<p>A &#x2013; B</p>",
        "<p>Plain -- prose</p>",
        "<p>A hyphenated-term stays clean.</p>",
      ].join("\n");

      const messages = checkHtmlField("sample.body", html).map(
        (f) => `${f.line}: ${f.message}`
      );

      expect(messages).toEqual([
        "1: Uses an em dash (U+2014).",
        "2: Uses an en dash (U+2013).",
        "3: Uses an HTML em dash entity.",
        "4: Uses an HTML em dash entity.",
        "5: Uses an HTML em dash entity.",
        "6: Uses an HTML en dash entity.",
        "7: Uses an HTML en dash entity.",
        "8: Uses an HTML en dash entity.",
        "9: Uses a double hyphen as a dash.",
      ]);
    });

    it("ignores CLI flags and spaced double hyphens inside multi-line <pre> and inline <code> while preserving line numbers", () => {
      const html = [
        "<p>Run <code>npm test -- --watch</code> and <code>--port 3000</code>.</p>",
        "<pre><code>",
        "npx vitest run -- --reporter=verbose",
        "curl --silent https://example.org/robust",
        "</code></pre>",
        "<p>After the block -- a real double hyphen.</p>",
      ].join("\n");

      const findings = checkHtmlField("sample.body", html);
      expect(findings).toEqual([
        {
          file: "sample.body",
          line: 6,
          message: "Uses a double hyphen as a dash.",
        },
      ]);
    });

    it("flags literal dashes and HTML dash entities inside code samples while excluding HTML tag attributes", () => {
      const html = [
        '<p><span data-key="sdtm" data-term="SDTM" data-definition="Data \u2014 standard">SDTM</span> stays clean.</p>',
        "<pre><code>const note = 'bad \u2014 dash';</code></pre>",
        "<p>Inline <code>&ndash;</code> entity.</p>",
      ].join("\n");

      const messages = checkHtmlField("sample.body", html).map(
        (f) => `${f.line}: ${f.message}`
      );

      expect(messages).toEqual([
        "2: Uses an em dash (U+2014).",
        "3: Uses an HTML en dash entity.",
      ]);
    });

    it("flags banned filler terms in prose including encoded apostrophes, while ignoring code, tags, and URLs", () => {
      const html = [
        "<p>A robust workflow.</p>",
        "<p>We&#39;re excited to share this.</p>",
        "<p>We&#x27;re thrilled to launch.</p>",
        "<p>In today&apos;s fast-paced world, we measure latency.</p>",
        '<p><span data-definition="A comprehensive glossary tooltip">SDTM</span> is a standard.</p>',
        '<p>Read <a href="https://example.org/seamless">the spec</a> at https://example.org/landscape.</p>',
        "<p>Inline <code>seamless</code> and <code>cutting-edge</code> identifiers.</p>",
        "<pre><code>",
        "const robust = true;",
        "const holistic = 'ignored';",
        "</code></pre>",
      ].join("\n");

      const findings = checkHtmlField("sample.body", html);
      expect(findings).toEqual([
        {
          file: "sample.body",
          line: 1,
          message:
            "Uses the filler term 'robust'. Say the concrete thing instead.",
        },
        {
          file: "sample.body",
          line: 2,
          message:
            "Uses the filler term 'We're excited'. Say the concrete thing instead.",
        },
        {
          file: "sample.body",
          line: 3,
          message:
            "Uses the filler term 'We're thrilled'. Say the concrete thing instead.",
        },
        {
          file: "sample.body",
          line: 4,
          message:
            "Uses the filler term 'In today's fast-paced world'. Say the concrete thing instead.",
        },
      ]);
    });
  });
});
