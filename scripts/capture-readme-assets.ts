/**
 * Captures the README screenshots and rasterizes the social preview (#4285).
 *
 * Usage:
 *   npx --no-install tsx scripts/capture-readme-assets.ts [options]
 *
 * Options:
 *   --base-url URL       Site to capture. Defaults to https://deruiter.dev, the
 *                        live production build. Point it at `npm run start`
 *                        (http://localhost:3000) to capture an unreleased build.
 *                        `next dev` does not hydrate under the site's static
 *                        CSP, so it is not a supported target.
 *   --only a,b           Capture only these shot names (see SHOTS below).
 *   --color-scheme S     dark (default), light or both. The site has one dark
 *                        theme and ignores prefers-color-scheme, so light
 *                        captures only differ where a page opts in.
 *   --skip-social        Do not rasterize docs/assets/social-preview.svg.
 *   --list               Print the shot names and exit.
 *
 * Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to launch a preinstalled Chromium (for
 * example in a cloud container) instead of Playwright's own download.
 *
 * Every page is captured at a fixed viewport, with reduced motion, animations
 * and transitions disabled and the dev overlay hidden, so two runs against the
 * same build produce the same pictures. Screenshots are written as WebP.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";

/** Where README images live, relative to the repository root. */
export const ASSET_DIR = "docs/assets";

/** One README screenshot. */
export interface Shot {
  /** File name without extension, under docs/assets/screens/. */
  readonly name: string;
  /** Route on the site. */
  readonly route: string;
  /** Browser viewport for the capture. */
  readonly viewport: { readonly width: number; readonly height: number };
  /** Width of the saved WebP, in pixels. */
  readonly outputWidth: number;
  /** Click "Launch Cabinet" and capture the cabinet element. */
  readonly cabinet?: boolean;
}

const PAGE = { width: 1440, height: 900 } as const;
const CABINET = { width: 1280, height: 800 } as const;

const ARCADE_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ["arcade-study-director", "/arcade/study-director"],
  ["arcade-trial-and-error", "/arcade/trial-and-error"],
  ["arcade-clinical-chaos", "/arcade/clinical-chaos"],
  ["arcade-protocol-drift", "/clinical/pipeline-simulator"],
  ["arcade-laser-loon", "/arcade/laser-loon"],
  ["arcade-patty-drive-thru", "/arcade/patty-drive-thru"],
  ["arcade-for-better-or-bulk", "/arcade/for-better-or-bulk"],
  ["arcade-working-with-duck", "/arcade/working-with-duck"],
  ["arcade-garmin-watch", "/arcade/garmin-watch"],
  ["arcade-retro-labyrinth", "/arcade/retro-labyrinth"],
  ["arcade-quasi-puzzler", "/arcade/quasi-puzzler"],
  ["arcade-meme-vault", "/arcade/meme-vault"],
];

/** Every screenshot the README uses. */
export const SHOTS: readonly Shot[] = [
  { name: "home", route: "/", viewport: PAGE, outputWidth: 1440 },
  {
    name: "clinical-study-data",
    route: "/study-data",
    viewport: PAGE,
    outputWidth: 1200,
  },
  {
    name: "clinical-crf-studio",
    route: "/crf",
    viewport: PAGE,
    outputWidth: 1200,
  },
  {
    name: "clinical-portfolio",
    route: "/platform/portfolio",
    viewport: PAGE,
    outputWidth: 1200,
  },
  {
    name: "clinical-standards",
    route: "/clinical/standards",
    viewport: PAGE,
    outputWidth: 1200,
  },
  { name: "labs-proof", route: "/proof", viewport: PAGE, outputWidth: 1200 },
  ...ARCADE_ROUTES.map(([name, route]) => ({
    name,
    route,
    viewport: CABINET,
    outputWidth: 800,
    cabinet: true,
  })),
];

/** Styles that freeze the page for a repeatable capture. */
const FREEZE_CSS = `
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    caret-color: transparent !important;
  }
  nextjs-portal { display: none !important; }
`;

/** Parsed command-line options. */
export interface CaptureOptions {
  baseUrl: string;
  only: string[];
  schemes: Array<"dark" | "light">;
  skipSocial: boolean;
  list: boolean;
}

/** Parses the command line. Throws on an unknown flag or value. */
export function parseArgs(argv: readonly string[]): CaptureOptions {
  const options: CaptureOptions = {
    baseUrl: "https://deruiter.dev",
    only: [],
    schemes: ["dark"],
    skipSocial: false,
    list: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === "--base-url") options.baseUrl = value().replace(/\/+$/, "");
    else if (arg === "--only")
      options.only = value()
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    else if (arg === "--color-scheme") {
      const scheme = value();
      if (scheme === "both") options.schemes = ["dark", "light"];
      else if (scheme === "dark" || scheme === "light")
        options.schemes = [scheme];
      else throw new Error(`Unknown color scheme '${scheme}'`);
    } else if (arg === "--skip-social") options.skipSocial = true;
    else if (arg === "--list") options.list = true;
    else throw new Error(`Unknown option '${arg}'`);
  }
  const unknown = options.only.filter((n) => !SHOTS.some((s) => s.name === n));
  if (unknown.length > 0) {
    throw new Error(`Unknown shot name(s): ${unknown.join(", ")}`);
  }
  return options;
}

/** Output path for a shot in a color scheme. Dark keeps the bare name. */
export function shotPath(
  root: string,
  shot: Shot,
  scheme: "dark" | "light"
): string {
  const suffix = scheme === "dark" ? "" : "-light";
  return path.join(root, ASSET_DIR, "screens", `${shot.name}${suffix}.webp`);
}

async function settle(page: Page): Promise<void> {
  await page.addStyleTag({ content: FREEZE_CSS });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(800);
}

async function captureShot(
  browser: Browser,
  baseUrl: string,
  shot: Shot,
  scheme: "dark" | "light"
): Promise<Buffer> {
  const context = await browser.newContext({
    viewport: shot.viewport,
    deviceScaleFactor: 1,
    colorScheme: scheme,
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "America/Chicago",
  });
  try {
    const page = await context.newPage();
    await page.goto(`${baseUrl}${shot.route}`, { waitUntil: "load" });
    await settle(page);
    if (!shot.cabinet) {
      return await page.screenshot({ type: "png" });
    }
    const cabinet = page.locator("[data-arcade-cabinet]").first();
    const deadline = Date.now() + 15000;
    while (!(await cabinet.isVisible())) {
      if (Date.now() > deadline) {
        throw new Error(`${shot.route}: the cabinet never opened`);
      }
      const launch = page.getByRole("button", { name: /Launch Cabinet/i });
      if (await launch.isVisible()) await launch.click();
      await page.waitForTimeout(500);
    }
    // The CRT warmup runs once after launch; let it finish.
    await page.waitForTimeout(2500);
    // First visits open a tutorial prompt over the game. Skip it so the
    // picture shows the cabinet itself.
    const skip = page.getByRole("button", { name: /Skip, just play/i });
    if (await skip.first().isVisible()) {
      await skip.first().click();
      await page.waitForTimeout(600);
    }
    // Scroll the cabinet just under the fixed site header.
    await cabinet.evaluate((el) => {
      const header = document.querySelector("header");
      const offset = header ? header.getBoundingClientRect().bottom : 0;
      window.scrollTo(
        0,
        el.getBoundingClientRect().top + window.scrollY - offset - 8
      );
    });
    await page.waitForTimeout(300);
    const box = await cabinet.boundingBox();
    if (!box) throw new Error(`${shot.route}: the cabinet has no box`);
    // Long cabinets (setup panels under the screen) are cropped to the
    // screen's 16:10 frame so every tile in the README grid lines up.
    const top = box.y > 0 ? box.y : 0;
    const height = Math.min(
      box.height,
      Math.round(box.width * 0.625),
      shot.viewport.height - top
    );
    return await page.screenshot({
      type: "png",
      clip: { x: box.x, y: top, width: box.width, height },
    });
  } finally {
    await context.close();
  }
}

async function rasterizeSocial(browser: Browser, root: string): Promise<void> {
  const svg = path.join(root, ASSET_DIR, "social-preview.svg");
  const page = await browser.newPage({
    viewport: { width: 1280, height: 640 },
    deviceScaleFactor: 1,
  });
  try {
    await page.goto(pathToFileURL(svg).href);
    const png = await page.screenshot({ type: "png" });
    const out = path.join(root, ASSET_DIR, "social-preview.png");
    await sharp(png).png({ compressionLevel: 9, palette: true }).toFile(out);
    console.log(`social-preview.png  ${fs.statSync(out).size} bytes`);
  } finally {
    await page.close();
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.list) {
    for (const shot of SHOTS) console.log(`${shot.name}\t${shot.route}`);
    return;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  fs.mkdirSync(path.join(root, ASSET_DIR, "screens"), { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  const failures: string[] = [];
  try {
    const shots =
      options.only.length > 0
        ? SHOTS.filter((s) => options.only.includes(s.name))
        : SHOTS;
    for (const shot of shots) {
      for (const scheme of options.schemes) {
        try {
          const png = await captureShot(browser, options.baseUrl, shot, scheme);
          const out = shotPath(root, shot, scheme);
          await sharp(png)
            .resize({ width: shot.outputWidth, withoutEnlargement: true })
            .webp({ quality: 78, effort: 6 })
            .toFile(out);
          console.log(
            `${path.basename(out).padEnd(36)} ${fs.statSync(out).size} bytes`
          );
        } catch (error) {
          failures.push(`${shot.name} (${scheme}): ${String(error)}`);
        }
      }
    }
    if (!options.skipSocial) await rasterizeSocial(browser, root);
  } finally {
    await browser.close();
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} capture(s) failed:`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
