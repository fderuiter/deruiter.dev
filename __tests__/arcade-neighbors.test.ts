// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ARCADE_GAME_ROUTES, getArcadeNeighbors } from "@/lib/arcade";
import { ARCADE_GAMES_METADATA } from "@/lib/arcade-data";

describe("arcade previous/next ring (#1330)", () => {
  it("walks every game in hub order and wraps at both ends", () => {
    const visited: string[] = [];
    let route: (typeof ARCADE_GAME_ROUTES)[number] = ARCADE_GAME_ROUTES[0];
    for (let i = 0; i < ARCADE_GAME_ROUTES.length; i++) {
      visited.push(route);
      route = getArcadeNeighbors(route).next
        .href as (typeof ARCADE_GAME_ROUTES)[number];
    }
    expect(visited).toEqual([...ARCADE_GAME_ROUTES]);
    expect(route).toBe(ARCADE_GAME_ROUTES[0]);

    for (const r of ARCADE_GAME_ROUTES) {
      const { prev, next } = getArcadeNeighbors(r);
      expect(getArcadeNeighbors(next.href as typeof r).prev.href).toBe(r);
      expect(prev.label).toBe("Previous Game");
      expect(next.label).toBe("Next Game");
    }
  });

  it("puts Trial & Error between Quasi-Perfect Puzzler and Study Director", () => {
    expect(getArcadeNeighbors("/arcade/quasi-puzzler").next.href).toBe(
      "/arcade/trial-and-error"
    );
    const te = getArcadeNeighbors("/arcade/trial-and-error");
    expect(te.prev.href).toBe("/arcade/quasi-puzzler");
    expect(te.next.href).toBe("/arcade/study-director");
  });

  it("leaves Monkey C Mayhem out of the ring, now that Labs lists it (#3152)", () => {
    expect(ARCADE_GAME_ROUTES).not.toContain("/arcade/garmin-watch");
    const src = readFileSync(
      path.resolve(process.cwd(), "components/arcade/GarminWatchClient.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(/getArcadeNeighbors/);
    expect(src).toMatch(/href: "\/labs"/);
  });

  it("leaves Clinical Trial Chaos out of the ring, now that Clinical lists it (#3153)", () => {
    expect(ARCADE_GAME_ROUTES).not.toContain("/arcade/clinical-chaos");
    const src = readFileSync(
      path.resolve(process.cwd(), "components/arcade/ClinicalChaosClient.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(/getArcadeNeighbors/);
    expect(src).toMatch(/href: "\/clinical"/);
  });

  it("leaves Protocol Drift out of the ring, since it is a simulator (#1841)", () => {
    expect(ARCADE_GAME_ROUTES).not.toContain("/clinical/pipeline-simulator");
    expect(getArcadeNeighbors("/arcade/study-director").next.href).toBe(
      "/arcade/patty-drive-thru"
    );
    expect(getArcadeNeighbors("/arcade/retro-labyrinth").prev.href).toBe(
      "/arcade/for-better-or-bulk"
    );
  });

  it("puts Patty's Drive-Thru between Study Director and For Better or Bulk (#1813)", () => {
    const patty = getArcadeNeighbors("/arcade/patty-drive-thru");
    expect(patty.prev.href).toBe("/arcade/study-director");
    expect(patty.next.href).toBe("/arcade/for-better-or-bulk");
  });

  it("puts For Better or Bulk between Patty's Drive-Thru and Retro Labyrinth (#1906)", () => {
    const wedding = getArcadeNeighbors("/arcade/for-better-or-bulk");
    expect(wedding.prev.href).toBe("/arcade/patty-drive-thru");
    expect(wedding.next.href).toBe("/arcade/retro-labyrinth");
  });

  it("takes titles and tags from the shared game metadata", () => {
    const { next } = getArcadeNeighbors("/arcade/quasi-puzzler");
    const meta = ARCADE_GAMES_METADATA.find(
      (g) => g.route === "/arcade/trial-and-error"
    );
    expect(next.title).toBe(meta?.title);
    expect(next.tag).toBe(meta?.genre);
  });

  it("every game page renders the shared ring, with no hardcoded neighbours", () => {
    const clients = [
      "WorkingWithDuck",
      "LaserLoon",
      "QuasiPuzzler",
      "TrialAndError",
      "StudyDirector",
      "RetroLabyrinth",
    ];
    for (const name of clients) {
      const src = readFileSync(
        path.resolve(process.cwd(), `components/arcade/${name}Client.tsx`),
        "utf8"
      );
      expect(src, name).toMatch(/getArcadeNeighbors\("\/arcade\/[a-z-]+"\)/);
      expect(src, name).not.toMatch(/label: "(Previous|Next) Game"/);
    }
  });

  it("game clients leave header clearance to PageLayout (no doubled pt-28)", () => {
    for (const name of [
      "ArcadeHub",
      "LaserLoon",
      "QuasiPuzzler",
      "GarminWatch",
      "ClinicalChaos",
      "RetroLabyrinth",
    ]) {
      const src = readFileSync(
        path.resolve(process.cwd(), `components/arcade/${name}Client.tsx`),
        "utf8"
      );
      expect(src, name).not.toMatch(/\bpt-28\b/);
    }
  });
});
