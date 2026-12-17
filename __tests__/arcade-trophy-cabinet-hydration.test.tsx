// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React, { act } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { cleanup, render, screen } from "@testing-library/react";

import { ArcadeTrophyCabinet } from "@/components/arcade/ArcadeTrophyCabinet";
import { ARCADE_GAMES_METADATA } from "@/lib/arcade-data";
import { recordArcadeScore } from "@/lib/arcade-achievements";
import { safeStorage } from "@/lib/safe-storage";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// #1756: useSyncExternalStore compares snapshots by identity. A server
// snapshot rebuilt on every call makes React log "The result of
// getServerSnapshot should be cached to avoid an infinite loop" on /arcade.
describe("ArcadeTrophyCabinet hydration (#1756)", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  beforeEach(() => {
    safeStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    cleanup();
    vi.restoreAllMocks();
  });

  it("hydrates without the uncached getServerSnapshot warning", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    container = document.createElement("div");
    container.innerHTML = renderToString(<ArcadeTrophyCabinet />);
    document.body.appendChild(container);

    await act(async () => {
      root = hydrateRoot(container!, <ArcadeTrophyCabinet />);
    });

    const messages = errorSpy.mock.calls.map((args) => String(args[0]));
    expect(
      messages.filter((m) => m.includes("getServerSnapshot should be cached"))
    ).toEqual([]);
  });

  it("derives Games Played denominator from ARCADE_GAMES_METADATA and ignores untracked game IDs", () => {
    const totalGames = ARCADE_GAMES_METADATA.length;
    recordArcadeScore(ARCADE_GAMES_METADATA[0].id, 100);
    recordArcadeScore(ARCADE_GAMES_METADATA[1].id, 250);
    // Untracked / legacy game IDs must not inflate the numerator above the denominator.
    recordArcadeScore("unknown-legacy-game", 999);

    render(<ArcadeTrophyCabinet />);
    expect(screen.getByText(`2 / ${totalGames}`)).toBeTruthy();

    // Playing all tracked games plus unknown IDs caps at totalGames / totalGames.
    act(() => {
      for (const game of ARCADE_GAMES_METADATA) {
        recordArcadeScore(game.id, 500);
      }
      recordArcadeScore("another-untracked-id", 1234);
    });
    expect(screen.getByText(`${totalGames} / ${totalGames}`)).toBeTruthy();
  });
});
