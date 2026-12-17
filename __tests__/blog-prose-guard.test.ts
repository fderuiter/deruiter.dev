// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FALLBACK_BLOG_POSTS } from "@/lib/fallback-blog-posts";
import { checkProse, htmlProseLines } from "../scripts/readme-lint";

/**
 * Strips HTML tags (including `compileTerms` glossary tooltip attributes)
 * while keeping inner text of `<pre>` and `<code>` blocks and preserving line
 * numbers so literal dash characters and HTML dash entities still fail inside
 * code samples.
 */
function tagStrippedLines(html: string): string[] {
  return html
    .replace(/<[^>]+>/g, (match) =>
      match.includes("\n") ? match.replace(/[^\n]/g, "") : " "
    )
    .split("\n");
}

function checkHtmlField(label: string, html: string) {
  return checkProse(label, htmlProseLines(html), tagStrippedLines(html));
}

describe("blog prose dash and filler guard", () => {
  it("keeps all fallback blog posts free of dash punctuation and banned filler terms", () => {
    const findings: string[] = [];

    for (const post of FALLBACK_BLOG_POSTS) {
      const fields = [
        ["title", post.title],
        ["dek", post.dek],
        ["body", post.body],
      ] as const;

      for (const [field, value] of fields) {
        const hits = checkHtmlField(`${post.slug}#${field}`, value);
        for (const hit of hits) {
          findings.push(
            `${post.slug} (${field}, line ${hit.line}): ${hit.message}`
          );
        }
      }
    }

    expect(
      findings,
      `Blog prose violations found:\n${findings.join("\n")}`
    ).toEqual([]);
  });

  describe("htmlProseLines and checkProse", () => {
    it("flags em dashes, en dashes, HTML dash entities, and spaced double hyphens in HTML prose", () => {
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
      ].join("\n");

      const messages = checkHtmlField("sample#body", html).map(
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

    it("flags banned filler terms and encoded apostrophe contractions in HTML prose", () => {
      const html = [
        "<p>A robust pipeline.</p>",
        "<p>We&#39;re excited to ship this.</p>",
        "<p>We&#x27;re thrilled about it.</p>",
        "<p>In today&apos;s fast-paced world, teams move quickly.</p>",
      ].join("\n");

      const messages = checkHtmlField("sample#body", html).map(
        (f) => `${f.line}: ${f.message}`
      );

      expect(messages).toEqual([
        "1: Uses the filler term 'robust'. Say the concrete thing instead.",
        "2: Uses the filler term 'We're excited'. Say the concrete thing instead.",
        "3: Uses the filler term 'We're thrilled'. Say the concrete thing instead.",
        "4: Uses the filler term 'In today's fast-paced world'. Say the concrete thing instead.",
      ]);
    });

    it("ignores multi-line <pre> blocks, <code> elements, HTML tag attributes, and URLs", () => {
      const html = [
        "<p>Pass <code>--port 3000</code> and <code>--</code> to the CLI.</p>",
        '<pre class="language-bash"><code>',
        "npm run dev -- --port 3000",
        "echo robust seamless delve",
        "</code></pre>",
        '<p>See <a href="https://example.org/landscape/robust">the docs</a> or https://example.org/realm/seamless.</p>',
        '<p><span data-key="sdtm" data-term="robust" data-definition="A comprehensive &mdash; seamless model">SDTM</span> tables.</p>',
      ].join("\n");

      expect(checkHtmlField("sample#body", html)).toEqual([]);
    });

    it("still flags literal dashes and HTML dash entities inside code samples", () => {
      const html = [
        "<p>Use <code>foo \u2014 bar</code> carefully.</p>",
        "<pre><code>",
        "const range = '1\u20132';",
        "const entity = '&mdash;';",
        "</code></pre>",
      ].join("\n");

      const messages = checkHtmlField("sample#body", html).map(
        (f) => `${f.line}: ${f.message}`
      );

      expect(messages).toEqual([
        "1: Uses an em dash (U+2014).",
        "3: Uses an en dash (U+2013).",
        "4: Uses an HTML em dash entity.",
      ]);
    });
  });
});
