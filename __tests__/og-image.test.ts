// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  getOgFonts,
  OG_IMAGE_MAX_BYTES,
  PRESET_CONFIGS,
  type SocialPreset,
} from "@/lib/og-image";
import {
  buildDossierChips,
  formatDossierDate,
  formatReadingTime,
} from "@/lib/og-dossier";
import { ARCADE_GAMES_METADATA } from "@/lib/arcade-data";
import {
  ARCADE_SHOWCASE_GAMES,
  GAME_CARD_COPY,
  GAME_CARD_HALLOWEEN_COPY,
  isHalloweenCardSeason,
  SEASONAL_CARD_MAX_AGE_SECONDS,
} from "@/lib/og-arcade-showcase";

const PRESETS = Object.keys(PRESET_CONFIGS) as SocialPreset[];
const LONG_DESCRIPTION =
  "A long description that exercises wrapping inside the narrower text column that appears beside a preset artifact, to make sure nothing overflows or grows the card past the byte budget. ".repeat(
    2
  );

describe("OG brand fonts (#1252)", () => {
  it("loads Lexend and Geist Mono buffers at regular and bold weights", async () => {
    const fonts = await getOgFonts();
    expect(fonts.map((font) => `${font.name}:${font.weight}`).sort()).toEqual([
      "Geist Mono:400",
      "Geist Mono:700",
      "Lexend:400",
      "Lexend:700",
    ]);
    for (const font of fonts) {
      expect(font.data.byteLength).toBeGreaterThan(1000);
    }
  });

  it("serves the same in-memory buffers on repeat calls", async () => {
    const [first, second] = await Promise.all([getOgFonts(), getOgFonts()]);
    expect(first).toBe(second);
    expect(await getOgFonts()).toBe(first);
  });

  it("deduplicates concurrent cold-start font reads without synchronous fs calls", async () => {
    vi.resetModules();
    const readFileSyncSpy = vi.spyOn(fs, "readFileSync");
    const existsSyncSpy = vi.spyOn(fs, "existsSync");
    const statSyncSpy = vi.spyOn(fs, "statSync");
    const readFileSpy = vi.spyOn(fs.promises, "readFile");
    try {
      const og = await import("@/lib/og-image");
      const [first, second, third] = await Promise.all([
        og.getOgFonts(),
        og.getOgFonts(),
        og.getOgFonts(),
      ]);
      expect(first).toBe(second);
      expect(second).toBe(third);
      expect(readFileSpy).toHaveBeenCalledTimes(4);
      expect(readFileSyncSpy).not.toHaveBeenCalled();
      expect(existsSyncSpy).not.toHaveBeenCalled();
      expect(statSyncSpy).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      vi.resetModules();
    }
  });

  it("uses no synchronous fs calls in lib/og-image.tsx or lib/og-arcade-showcase.tsx", () => {
    for (const file of ["lib/og-image.tsx", "lib/og-arcade-showcase.tsx"]) {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/fs\.\w+Sync\b/);
    }
  });

  it("ships the OFL license text next to the font files", () => {
    const dir = path.join(process.cwd(), "assets", "og-fonts");
    expect(fs.existsSync(path.join(dir, "LICENSE-Lexend-OFL.txt"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "LICENSE-GeistMono-OFL.txt"))).toBe(
      true
    );
  });
});

/**
 * Satori's WASM rasterizer rejects the cross-realm typed arrays produced by
 * the jsdom test environment, so cards are rendered in a plain Node child
 * process and only the measurements come back.
 */
function renderCardMeasurements(): Record<
  string,
  { bytes: number; signature: number[]; contentType: string | null }
> {
  const script = `
    import { createSocialImageResponse, getOgImageByteLength, PRESET_CONFIGS } from "@/lib/og-image";
    import { buildDossierChips } from "@/lib/og-dossier";
    const input = JSON.parse(process.argv[1]);
    (async () => {
      const out = {};
      const cases = [...Object.keys(PRESET_CONFIGS), "NONE"];
      for (const key of cases) {
        const response = await createSocialImageResponse({
          ...(key === "NONE" ? {} : { preset: key }),
          title: input.title,
          description: input.description,
          dossier: buildDossierChips({
            readingTime: "7 min read",
            publishedAt: new Date("2026-09-24T12:00:00Z"),
            language: "TypeScript",
            verified: true,
          }),
        });
        const bytes = new Uint8Array(await response.clone().arrayBuffer());
        out[key] = {
          bytes: await getOgImageByteLength(response),
          signature: Array.from(bytes.slice(0, 4)),
          contentType: response.headers.get("content-type"),
        };
      }
      process.stdout.write("RESULT" + JSON.stringify(out));
    })();
  `;
  const stdout = execFileSync(
    "npx",
    [
      "tsx",
      "-e",
      script,
      JSON.stringify({
        title: "A Reasonably Long Case Study Title For Layout Checks",
        description: LONG_DESCRIPTION,
      }),
    ],
    { cwd: process.cwd(), encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }
  );
  return JSON.parse(stdout.slice(stdout.indexOf("RESULT") + "RESULT".length));
}

describe("OG preset cards (#1252)", () => {
  const measurements = renderCardMeasurements();

  it.each([...PRESETS, "NONE"])(
    "%s renders a PNG within the 250 KB budget",
    (key) => {
      const card = measurements[key]!;
      expect(card.contentType).toBe("image/png");
      expect(card.signature).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(card.bytes).toBeGreaterThan(5_000);
      expect(card.bytes).toBeLessThanOrEqual(OG_IMAGE_MAX_BYTES);
    },
    60_000
  );

  it("ships the web-safe Laser Loon preview, far below the budget", () => {
    const file = path.join(process.cwd(), "public/og/laser-loon-preview.png");
    expect(fs.statSync(file).size).toBeLessThan(50 * 1024);
  });
});

describe("dossier chips (#1252)", () => {
  it("computes reading time from HTML at 200 words per minute, minimum one", () => {
    expect(formatReadingTime("<p>short</p>")).toBe("1 min read");
    expect(formatReadingTime(`<p>${"word ".repeat(450)}</p>`)).toBe(
      "3 min read"
    );
  });

  it("formats dates in UTC and rejects invalid ones", () => {
    expect(formatDossierDate(new Date("2026-09-24T23:59:00Z"))).toBe(
      "Sep 24, 2026"
    );
    expect(formatDossierDate(new Date("nope"))).toBeUndefined();
  });

  it("omits facts that are missing", () => {
    expect(buildDossierChips({ language: "Python" })).toEqual({
      language: "Python",
    });
  });
});

describe("OG routes pick the artifact preset (#1252)", () => {
  it.each([
    ["app/crf/opengraph-image.tsx", "CLINICAL_SYSTEMS"],
    ["app/work/laser-loon/opengraph-image.tsx", "VECTOR_ARTWORK"],
    ["app/case-studies/[slug]/opengraph-image.tsx", "SYSTEMS_ARCHITECTURE"],
    ["app/blog/[slug]/opengraph-image.tsx", "SYSTEMS_ARCHITECTURE"],
  ])("%s uses %s", (file, preset) => {
    const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
    expect(source).toContain(`preset: "${preset}"`);
  });
});

describe("screenshot link previews (#1903)", () => {
  interface CardMeasurement {
    status: number;
    contentType: string | null;
    bytes: number;
    width: number;
    height: number;
    cacheControl: string | null;
  }

  /** Renders every screenshot card in a plain Node child process (see renderCardMeasurements). */
  function renderScreenshotCards(): Record<string, CardMeasurement> {
    const script = `
      import sharp from "sharp";
      import {
        createArcadeShowcaseImageResponse,
        createGameImageResponse,
        GAME_CARD_COPY,
        GAME_CARD_HALLOWEEN_COPY,
      } from "@/lib/og-arcade-showcase";
      async function measure(response) {
        const body = Buffer.from(await response.arrayBuffer());
        const meta = await sharp(body).metadata();
        return {
          status: response.status,
          contentType: response.headers.get("content-type"),
          bytes: body.byteLength,
          width: meta.width,
          height: meta.height,
          cacheControl: response.headers.get("cache-control"),
        };
      }
      (async () => {
        const out = { showcase: await measure(await createArcadeShowcaseImageResponse()) };
        for (const slug of Object.keys(GAME_CARD_COPY)) {
          out[slug] = await measure(await createGameImageResponse(slug));
        }
        for (const slug of Object.keys(GAME_CARD_HALLOWEEN_COPY)) {
          out[slug + "-halloween"] = await measure(
            await createGameImageResponse(slug, { halloween: true })
          );
        }
        process.stdout.write("RESULT" + JSON.stringify(out));
      })();
    `;
    const stdout = execFileSync("npx", ["tsx", "-e", script], {
      cwd: process.cwd(),
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(stdout.slice(stdout.indexOf("RESULT") + "RESULT".length));
  }

  const cards = renderScreenshotCards();

  const halloweenKeys = Object.keys(GAME_CARD_HALLOWEEN_COPY).map(
    (slug) => `${slug}-halloween`
  );

  it.each(["showcase", ...Object.keys(GAME_CARD_COPY), ...halloweenKeys])(
    "%s renders a 1200x630 JPEG within the budget",
    (key) => {
      const card = cards[key]!;
      expect(card.status).toBe(200);
      expect(card.contentType).toBe("image/jpeg");
      expect(card.width).toBe(1200);
      expect(card.height).toBe(630);
      expect(card.bytes).toBeGreaterThan(20_000);
      expect(card.bytes).toBeLessThanOrEqual(OG_IMAGE_MAX_BYTES);
    },
    120_000
  );

  it("caches a seasonal game's cards for a day and every other card for a year (#2740, #2971)", () => {
    const day = `max-age=${SEASONAL_CARD_MAX_AGE_SECONDS},`;
    for (const slug of Object.keys(GAME_CARD_HALLOWEEN_COPY)) {
      expect(cards[slug]!.cacheControl).toContain(day);
      expect(cards[`${slug}-halloween`]!.cacheControl).toContain(day);
    }
    expect(cards["laser-loon"]!.cacheControl).toContain("max-age=31536000");
    // The October card is its own image, not the everyday one.
    expect(cards["working-with-duck-halloween"]!.bytes).not.toBe(
      cards["working-with-duck"]!.bytes
    );
  });

  it("only uses games that have a shipped arcade screenshot", () => {
    const slugs = [
      ...ARCADE_SHOWCASE_GAMES.map((game) => game.slug),
      ...Object.keys(GAME_CARD_COPY),
      ...halloweenKeys,
    ];
    for (const slug of slugs) {
      const file = path.join(
        process.cwd(),
        "public/images/arcade/previews",
        `${slug}.webp`
      );
      expect(fs.existsSync(file), file).toBe(true);
    }
  });

  it("gives every arcade game route a screenshot card", () => {
    const routes = ARCADE_GAMES_METADATA.map((game) => game.route);
    for (const route of routes) {
      const file = path.join(
        process.cwd(),
        "app",
        route,
        "opengraph-image.tsx"
      );
      expect(fs.readFileSync(file, "utf8"), route).toContain(
        "createGameImageResponse"
      );
    }
    expect(Object.keys(GAME_CARD_COPY).sort()).toEqual(
      ARCADE_GAMES_METADATA.map((game) => game.slug).sort()
    );
  });
});

describe("October link previews (#2740)", () => {
  it.each([
    ["2026-10-01T04:59:00Z", false], // 23:59 on Sep 30 in Minnesota
    ["2026-10-01T05:00:00Z", true], // midnight, Oct 1
    ["2026-11-01T00:30:00Z", true], // 19:30 on Halloween night, Nov 1 in UTC
    ["2026-11-01T04:59:00Z", true], // 23:59 on Halloween
    ["2026-11-01T05:00:00Z", false], // midnight, Nov 1
    ["2026-07-04T17:00:00Z", false],
  ])("%s is in season: %s", (iso, expected) => {
    expect(isHalloweenCardSeason(new Date(iso))).toBe(expected);
  });

  it("rebuilds Duck's card daily and picks it by the date", () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        "app/arcade/working-with-duck/opengraph-image.tsx"
      ),
      "utf8"
    );
    expect(source).toContain(
      `export const revalidate = ${SEASONAL_CARD_MAX_AGE_SECONDS};`
    );
    expect(source).toContain("isHalloweenCardSeason(new Date())");
  });
});
