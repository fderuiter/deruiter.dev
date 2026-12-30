import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARCADE_REGISTRY } from "@/lib/arcade/registry";
import { HAPTIC_PATTERNS, type HapticPatternName } from "@/lib/haptics";

const ROOT = process.cwd();
const VALID_PATTERNS = new Set<string>(
  Object.keys(HAPTIC_PATTERNS) as HapticPatternName[]
);

/**
 * Playable `/arcade/*` games (excluding non-cabinet rooms/simulators like
 * `meme-vault` and `protocol-drift`) mapped to their primary gameplay source
 * files where named haptics are emitted.
 */
const PLAYABLE_ARCADE_GAME_FILES: Readonly<Record<string, readonly string[]>> =
  {
    "working-with-duck": ["components/working-with-duck/fx-triggers.ts"],
    "laser-loon": ["components/laser-loon/useLaserLoonSession.ts"],
    "quasi-puzzler": ["components/QuasiPerfectPuzzler/useQuasiSession.ts"],
    "garmin-watch": ["components/garmin-watch/useMonkeyCSession.ts"],
    "clinical-chaos": [
      "components/clinical-trial-chaos/useClinicalChaosSession.ts",
    ],
    "trial-and-error": [
      "components/trial-and-error/CardTable.tsx",
      "components/trial-and-error/PackOpening.tsx",
      "components/trial-and-error/ScorePlayer.tsx",
      "components/trial-and-error/CrisisPanel.tsx",
    ],
    "study-director": [
      "components/study-director/StudyDirectorGame.tsx",
      "components/study-director-world/StudyDirectorWorld.tsx",
    ],
    "patty-drive-thru": ["components/patty-drive-thru/PattyDriveThruGame.tsx"],
    "for-better-or-bulk": [
      "components/for-better-or-bulk/useForBetterOrBulkSession.ts",
    ],
    "retro-labyrinth": ["components/retro-labyrinth/parts/LabyrinthLayout.tsx"],
  };

/** Shared touch-control files that intentionally pass raw press durations. */
const ALLOWED_RAW_TOUCH_CONTROL_FILES = new Set([
  "components/arcade/ControlDocks.tsx",
  "components/arcade/mobile/TouchButton.tsx",
  "components/arcade/mobile/useGesture.ts",
  "components/arcade/mobile/docks/axis-pointer.ts",
  "components/ui/VirtualDPad.tsx",
]);

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("Arcade named haptics coverage and raw-duration regression guard", () => {
  it("covers all 10 playable /arcade/* games from ARCADE_REGISTRY", () => {
    const playableSlugs = ARCADE_REGISTRY.filter(
      (game) => game.route.startsWith("/arcade/") && game.slug !== "meme-vault"
    )
      .map((game) => game.slug)
      .sort();

    expect(playableSlugs).toHaveLength(10);
    expect(Object.keys(PLAYABLE_ARCADE_GAME_FILES).sort()).toEqual(
      playableSlugs
    );
  });

  it("emits named HapticPatternName cues in every playable arcade game", () => {
    const namedCallRe =
      /(?:triggerHaptic|fxHaptic|(?:\bfx\??\.)?haptic)(?:\?\.)?\(\s*(?:[^)]*?)["'](tap|success|warning|heavy|fail)["']/g;

    for (const [slug, files] of Object.entries(PLAYABLE_ARCADE_GAME_FILES)) {
      const patternsFound = new Set<string>();
      for (const relPath of files) {
        const source = fs.readFileSync(path.join(ROOT, relPath), "utf8");
        for (const match of source.matchAll(namedCallRe)) {
          const pattern = match[1];
          if (pattern && VALID_PATTERNS.has(pattern)) {
            patternsFound.add(pattern);
          }
        }
      }
      expect(
        patternsFound.size,
        `Expected playable arcade game "${slug}" to emit named HapticPatternName cues`
      ).toBeGreaterThanOrEqual(2);
    }
  });

  it("ensures zero gameplay files pass raw numbers or arrays to triggerHaptic", () => {
    const rawTriggerRe = /\btriggerHaptic\(\s*(?:\d|\[)/g;
    const componentFiles = walkTsFiles(path.join(ROOT, "components"));
    const appFiles = walkTsFiles(path.join(ROOT, "app"));
    const hookFiles = walkTsFiles(path.join(ROOT, "hooks"));

    const offenders: string[] = [];
    for (const absPath of [...componentFiles, ...appFiles, ...hookFiles]) {
      const relPath = path.relative(ROOT, absPath).replace(/\\/g, "/");
      if (ALLOWED_RAW_TOUCH_CONTROL_FILES.has(relPath)) continue;
      const source = fs.readFileSync(absPath, "utf8");
      if (rawTriggerRe.test(source)) {
        offenders.push(relPath);
      }
      rawTriggerRe.lastIndex = 0;
    }

    expect(offenders).toEqual([]);
  });
});
