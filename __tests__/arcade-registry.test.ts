// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ARCADE_DAILY_GAME_IDS, ARCADE_DAILY_GAMES } from "@/lib/arcade/daily";
import {
  ARCADE_GAME_COUNT,
  ARCADE_GAME_ROUTES,
  ARCADE_REGISTRY,
  getArcadeRegistryEntry,
  isPhoneGated,
} from "@/lib/arcade";
import { ARCADE_GAMES_METADATA } from "@/lib/arcade-data";

describe("arcade registry (#2353)", () => {
  it("lists every game in the metadata exactly once, with the same route", () => {
    const slugs = ARCADE_REGISTRY.map((game) => game.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect([...slugs].sort()).toEqual(
      ARCADE_GAMES_METADATA.map((game) => game.slug).sort()
    );
    for (const game of ARCADE_REGISTRY) {
      const meta = ARCADE_GAMES_METADATA.find((m) => m.slug === game.slug);
      expect(meta?.route).toBe(game.route);
    }
  });

  it("derives the hub routes and count from the hub listing, in order", () => {
    const hub = ARCADE_REGISTRY.filter((game) => game.listing === "hub");
    expect(ARCADE_GAME_ROUTES).toEqual(hub.map((game) => game.route));
    expect(ARCADE_GAME_COUNT).toBe(9);
    expect(ARCADE_GAME_ROUTES).not.toContain("/arcade/meme-vault");
    // Listed under Clinical (#3153).
    expect(ARCADE_GAME_ROUTES).not.toContain("/arcade/clinical-chaos");
    expect(ARCADE_GAME_ROUTES).not.toContain("/clinical/pipeline-simulator");
  });

  it("keeps the daily ids equal to the registry's daily games", () => {
    expect([...ARCADE_DAILY_GAME_IDS].sort()).toEqual(
      ARCADE_REGISTRY.filter((game) => game.daily)
        .map((game) => game.slug)
        .sort()
    );
  });

  it("reads each daily badge from the registry", () => {
    for (const game of ARCADE_DAILY_GAMES) {
      expect(game.desktopOnly).toBe(
        getArcadeRegistryEntry(game.id).views.phone === "gated"
      );
    }
  });

  it("reports which games are still gated on phones", () => {
    expect(isPhoneGated("trial-and-error")).toBe(false);
    expect(isPhoneGated("meme-vault")).toBe(false);
    expect(isPhoneGated("retro-labyrinth")).toBe(true);
    expect(isPhoneGated("no-such-game")).toBe(false);
    expect(() => getArcadeRegistryEntry("no-such-game")).toThrow(
      /Unknown arcade game/
    );
  });

  it("marks desktop and tablet ready for every game", () => {
    for (const game of ARCADE_REGISTRY) {
      expect(game.views.desktop).toBe("ready");
      expect(game.views.tablet).toBe("ready");
    }
  });
});
