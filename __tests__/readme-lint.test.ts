import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkExternalLinks,
  checkProse,
  checkReadmeStructure,
  collectAnchors,
  externalUrls,
  githubSlug,
  lintReadme,
  proseLines,
  svgTextLines,
} from "../scripts/readme-lint";
import { parseArgs, SHOTS, shotPath } from "../scripts/capture-readme-assets";

const root = path.resolve(__dirname, "..");

describe("readme-lint (#4285)", () => {
  describe("prose rules", () => {
    it("flags em and en dashes, their entities and a spaced double hyphen", () => {
      const lines = [
        "One \u2014 two",
        "Pages 1\u20132",
        "A &mdash; B",
        "A &ndash; B",
        "Plain -- prose",
        "A `--port` flag and a theme-aware banner",
      ];
      const messages = checkProse(
        "README.md",
        proseLines(lines.join("\n")),
        lines
      ).map((f) => `${f.line}: ${f.message}`);
      expect(messages).toEqual([
        "1: Uses an em dash (U+2014).",
        "2: Uses an en dash (U+2013).",
        "3: Uses an HTML em dash entity.",
        "4: Uses an HTML en dash entity.",
        "5: Uses a double hyphen as a dash.",
      ]);
    });

    it("flags filler words in prose but not in code or URLs", () => {
      const text = [
        "A robust pipeline.",
        "`seamless` is a variable name.",
        "```",
        "leverage everything",
        "```",
        "See [docs](https://example.org/landscape).",
      ].join("\n");
      const findings = checkProse(
        "README.md",
        proseLines(text),
        text.split("\n")
      );
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ line: 1 });
      expect(findings[0].message).toContain("'robust'");
    });

    it("reads only the visible text of an SVG", () => {
      const svg =
        '<svg>\n<title id="t">Banner</title>\n<path class="robust" d="M0 0"/>\n<text x="1">Hello <tspan>there</tspan></text>\n</svg>';
      expect(svgTextLines(svg)).toEqual(["", "Banner", "", "Hello  there", ""]);
    });
  });

  describe("anchors", () => {
    it("slugs headings the way GitHub does", () => {
      expect(githubSlug("What's inside")).toBe("whats-inside");
      expect(githubSlug("Status and roadmap")).toBe("status-and-roadmap");
      expect(githubSlug("`npm run` commands")).toBe("npm-run-commands");
      expect(githubSlug("Trial & Error: Biostat Ops")).toBe(
        "trial--error-biostat-ops"
      );
    });

    it("numbers repeated headings and reads HTML headings and ids", () => {
      const anchors = collectAnchors(
        '# Setup\n## Setup\n<h3>Arcade</h3>\n<a name="top"></a>\n```\n# not a heading\n```'
      );
      expect([...anchors].sort()).toEqual([
        "arcade",
        "setup",
        "setup-1",
        "top",
      ]);
    });
  });

  describe("README structure", () => {
    let dir: string;

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "readme-lint-"));
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ scripts: { dev: "next dev" } })
      );
      fs.mkdirSync(path.join(dir, "docs"));
      fs.writeFileSync(path.join(dir, "docs", "ok.svg"), "<svg/>");
    });

    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("passes a clean README", () => {
      const text = [
        "## Quick start",
        '<img src="docs/ok.svg" alt="A banner">',
        "![A banner](docs/ok.svg)",
        "[Jump](#quick-start)",
        "Run `npm run dev`.",
      ].join("\n");
      expect(checkReadmeStructure(dir, "README.md", text)).toEqual([]);
    });

    it("reports every structural problem", () => {
      const text = [
        "## Intro",
        '<img src="docs/missing.svg">',
        '<picture><source srcset="docs/gone.svg 1x"></picture>',
        "![](docs/ok.svg)",
        "[Jump](#nowhere)",
        "> [!NOTE]",
        "> one",
        "> [!TIP]",
        "> two",
        "",
        "> [!WARNING]",
        "> three",
        "![a](https://img.shields.io/a) ![b](https://img.shields.io/b) ![c](https://img.shields.io/c)",
        "![d](https://img.shields.io/d) ![e](https://img.shields.io/e) ![f](https://img.shields.io/f)",
        "![x](docs/ok.svg#gh-dark-mode-only)",
        "<iframe></iframe>",
        "TODO: write this",
        "Run npm run nope and scripts/missing.sh.",
      ].join("\n");
      const messages = checkReadmeStructure(dir, "README.md", text).map(
        (f) => f.message
      );
      expect(messages).toEqual(
        expect.arrayContaining([
          "Points at 'docs/missing.svg', which does not exist.",
          "Points at 'docs/gone.svg', which does not exist.",
          "Links to '#nowhere', but no heading makes that anchor.",
          "An <img> has no alt text.",
          "A Markdown image has no alt text.",
          "Two GitHub alerts sit back to back.",
          "Has 3 GitHub alerts; keep it to 2.",
          "Has 6 badges; keep it to 5.",
          "Uses a deprecated #gh-*-mode-only fragment; use <picture>.",
          "Uses a tag GitHub's sanitizer strips.",
          "Contains a placeholder.",
          "Runs 'npm run nope', but package.json has no such script.",
          "Mentions 'scripts/missing.sh', which does not exist.",
        ])
      );
    });
  });

  it("passes on the repository's own README, CONTRIBUTING, SECURITY and SVGs", () => {
    expect(lintReadme(root)).toEqual([]);
  });

  describe("external links", () => {
    const text =
      "[a](https://a.test/x) <https://b.test> ![c](https://c.test/i.svg)\n" +
      '<a href="https://d.test/?q=1&amp;r=2">d</a> <http://localhost:3000>';

    it("collects each external URL once", () => {
      expect(externalUrls(text)).toEqual([
        "http://localhost:3000",
        "https://a.test/x",
        "https://b.test",
        "https://c.test/i.svg",
        "https://d.test/?q=1&r=2",
      ]);
    });

    it("fails on 404 and silence, warns on rate limits, retries GET on 405", async () => {
      const fetchMock = vi.fn(
        async (url: string | URL | Request, init?: RequestInit) => {
          const u = String(url);
          if (u.includes("a.test")) return new Response(null, { status: 404 });
          if (u.includes("b.test")) throw new Error("offline");
          if (u.includes("c.test")) return new Response(null, { status: 429 });
          if (init?.method === "HEAD")
            return new Response(null, { status: 405 });
          return new Response(null, { status: 200 });
        }
      );
      vi.useFakeTimers();
      const pending = checkExternalLinks(
        text,
        fetchMock as unknown as typeof fetch
      );
      await vi.runAllTimersAsync();
      const result = await pending;
      vi.useRealTimers();
      expect(result.findings.map((f) => f.message)).toEqual([
        "External link https://a.test/x returned 404.",
        "External link https://b.test did not answer.",
      ]);
      expect(result.warnings).toEqual(["https://c.test/i.svg returned 429."]);
      expect(fetchMock).not.toHaveBeenCalledWith(
        "http://localhost:3000",
        expect.anything()
      );
    });
  });
});

describe("capture-readme-assets (#4285)", () => {
  it("parses its options and rejects unknown ones", () => {
    expect(parseArgs([])).toMatchObject({
      baseUrl: "https://deruiter.dev",
      schemes: ["dark"],
    });
    expect(
      parseArgs([
        "--base-url",
        "http://localhost:3000/",
        "--color-scheme",
        "both",
        "--only",
        "home",
      ])
    ).toMatchObject({
      baseUrl: "http://localhost:3000",
      schemes: ["dark", "light"],
      only: ["home"],
    });
    expect(() => parseArgs(["--only", "nope"])).toThrow(/Unknown shot/);
    expect(() => parseArgs(["--color-scheme", "sepia"])).toThrow(
      /color scheme/
    );
    expect(() => parseArgs(["--wat"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["--base-url"])).toThrow(/needs a value/);
  });

  it("suffixes light captures and keeps dark captures bare", () => {
    const shot = SHOTS[0];
    expect(shotPath("/r", shot, "dark")).toBe(
      path.join("/r", "docs/assets", "screens", `${shot.name}.webp`)
    );
    expect(shotPath("/r", shot, "light")).toBe(
      path.join("/r", "docs/assets", "screens", `${shot.name}-light.webp`)
    );
  });

  it("can regenerate every screenshot the README uses, and nothing else", () => {
    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    const used = new Set(
      [...readme.matchAll(/docs\/assets\/screens\/([\w-]+)\.webp/g)].map(
        (m) => m[1]
      )
    );
    const onDisk = fs
      .readdirSync(path.join(root, "docs/assets/screens"))
      .map((f) => f.replace(/\.webp$/, ""));
    const shots = SHOTS.map((s) => s.name);
    expect([...used].sort()).toEqual([...shots].sort());
    expect(onDisk.sort()).toEqual([...shots].sort());
  });
});
