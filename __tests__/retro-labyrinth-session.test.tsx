// @vitest-environment jsdom
//
// Retro Labyrinth's session seam (#2376): the session owns the run and its
// rules, and a view only reads `view` and calls `intents`. These tests drive
// the session with no view mounted.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { type ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";

vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      playSuccess: () => {},
      playNote: () => {},
      playHover: () => {},
    }),
  };
});

vi.mock("@/hooks/useTelemetry", () => ({
  useTelemetry: () => ({ recordEvent: () => Promise.resolve(true) }),
}));

import {
  CabinetPauseProvider,
  createPauseController,
  type PauseController,
} from "@/components/arcade/pause";
import {
  RetroLabyrinthSessionProvider,
  useOptionalLabyrinthSession,
} from "@/components/retro-labyrinth/RetroLabyrinthSession";
import type {
  LabyrinthEvent,
  LabyrinthFrame,
} from "@/components/retro-labyrinth/useRetroLabyrinthSession";
import { findActionConflicts } from "@/lib/arcade";
import {
  BOSS_OPENING_GRACE_MS,
  EMPTY_RUN_BUILD,
  generateRoguelikeCampaign,
  RUN_LOADOUT_SLOTS,
} from "@/lib/dungeon";
import {
  LABYRINTH_ACTIONS,
  LABYRINTH_CONTROLS,
  RUN_SAVE_VERSION,
  requestRunResume,
  type RetroLabyrinthRunSave,
} from "@/lib/retro-labyrinth";
import { safeStorage } from "@/lib/safe-storage";

/** Animation frames, run by hand. */
function installFrames() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    })
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => {
      pending.delete(id);
    })
  );
  return {
    pending: () => pending.size,
    tick(time: number) {
      const callbacks = [...pending.values()];
      pending.clear();
      act(() => {
        for (const callback of callbacks) callback(time);
      });
    },
  };
}

function renderSession(controller: PauseController = createPauseController()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CabinetPauseProvider controller={controller}>
      <RetroLabyrinthSessionProvider>{children}</RetroLabyrinthSessionProvider>
    </CabinetPauseProvider>
  );
  const hook = renderHook(() => useOptionalLabyrinthSession()!.session, {
    wrapper,
  });
  const events: LabyrinthEvent[] = [];
  const unsubscribe = hook.result.current.subscribe((event) =>
    events.push(event)
  );
  return {
    controller,
    events,
    unsubscribe,
    session: () => hook.result.current,
    view: () => hook.result.current.view,
    intents: () => hook.result.current.intents,
  };
}

let frames: ReturnType<typeof installFrames>;

beforeEach(() => {
  window.localStorage.clear();
  safeStorage.clearCache();
  frames = installFrames();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Retro Labyrinth session (#2376)", () => {
  it("starts a run in Room 01 at the start tile", () => {
    const { view } = renderSession();
    expect(view().gameStatus).toBe("playing");
    expect(view().gameMode).toBe("roguelike");
    expect(view().roomIndex).toBe(0);
    expect(view().playerPosition).toEqual({ x: 1, y: 1 });
  });

  it("moves the player one step per move intent", () => {
    const { view, intents } = renderSession();
    act(() => intents().move("right"));
    expect(view().playerPosition).toEqual({ x: 2, y: 1 });
    expect(view().movesCount).toBe(1);
    // A wall holds the player where they are.
    act(() => intents().move("up"));
    expect(view().playerPosition).toEqual({ x: 2, y: 1 });
  });

  it("pauses and resumes on P, and a paused room ignores moves", () => {
    const { view, intents } = renderSession();
    let handled = false;
    act(() => {
      handled = intents().togglePause();
    });
    expect(handled).toBe(true);
    expect(view().gameStatus).toBe("paused");

    act(() => intents().move("right"));
    expect(view().playerPosition).toEqual({ x: 1, y: 1 });

    act(() => {
      intents().togglePause();
    });
    expect(view().gameStatus).toBe("playing");
  });

  it("runs the loop only while a view paints the room", () => {
    const { session } = renderSession();
    expect(frames.pending()).toBe(0);
    let stop: () => void = () => {};
    act(() => {
      stop = session().onFrame(() => {});
    });
    expect(frames.pending()).toBe(1);
    act(() => stop());
    expect(frames.pending()).toBe(0);
  });

  it("stops the loop while the room is paused, and starts it again on resume", () => {
    const { intents, session } = renderSession();
    act(() => {
      session().onFrame(() => {});
    });
    frames.tick(0);
    expect(frames.pending()).toBe(1);

    act(() => intents().pause());
    expect(frames.pending()).toBe(0);

    act(() => intents().resume());
    expect(frames.pending()).toBe(1);
  });

  it("paints each frame to every painter until it unsubscribes", () => {
    const { session } = renderSession();
    const first = vi.fn();
    const second = vi.fn();
    let stopFirst: () => void = () => {};
    act(() => {
      stopFirst = session().onFrame(first);
      session().onFrame(second);
    });
    frames.tick(0);
    frames.tick(16);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(2);
    expect(first.mock.calls[1][0].state.playerPosition).toEqual({
      x: 1,
      y: 1,
    });

    stopFirst();
    frames.tick(32);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(3);
  });

  it("mirrors the cabinet's pause service both ways", () => {
    const { view, intents, controller } = renderSession();
    // A hidden tab pauses a running room.
    act(() => controller.pause("hidden"));
    expect(view().gameStatus).toBe("paused");
    // Resume on the cabinet resumes the room.
    act(() => controller.resume());
    expect(view().gameStatus).toBe("playing");
    // The room's own pause shows on the cabinet.
    act(() => intents().pause());
    expect(controller.getState().paused).toBe(true);
    act(() => intents().resume());
    expect(controller.getState().paused).toBe(false);
  });

  it("holds a sheet's pause as the sheet's, without the player's pause", () => {
    const { view, controller } = renderSession();
    act(() => controller.pause("sheet"));
    expect(view().gameStatus).toBe("paused");
    // The room's pause is not added as the player's own, so the cabinet
    // shows no pause overlay over the sheet.
    expect([...controller.getState().reasons]).toEqual(["sheet"]);
    act(() => controller.resume("sheet"));
    expect(view().gameStatus).toBe("playing");
    expect(controller.getState().paused).toBe(false);
  });

  it("releases an automatic pause at once when no room is running", () => {
    const { view, intents, controller } = renderSession();
    act(() => intents().openOverlay("class_select"));
    expect(view().gameStatus).toBe("class_select");
    act(() => controller.pause("hidden"));
    expect(view().gameStatus).toBe("class_select");
    expect(controller.getState().paused).toBe(false);
  });

  it("says once what an empty tool slot did, as a tool result", () => {
    const { events, intents, view } = renderSession();
    // The Script Kiddie carries three tools, so slot 5 is empty.
    act(() => intents().fireTool(4));
    const results = events.filter((event) => event.type === "toolResult");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ tool: null, success: false });
    expect(view().gameStatus).toBe("playing");
  });

  it("names the tool it fired in its tool result", () => {
    const { events, intents } = renderSession();
    act(() => intents().fireTool(0));
    const results = events.filter((event) => event.type === "toolResult");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ tool: "npm_install" });
  });

  it("sends no more events after an unsubscribe", () => {
    const { events, intents, unsubscribe } = renderSession();
    unsubscribe();
    act(() => intents().fireTool(4));
    expect(events).toEqual([]);
  });

  it("opens and closes an overlay back to a paused room", () => {
    const { view, intents } = renderSession();
    act(() => intents().openOverlay("class_select"));
    expect(view().gameStatus).toBe("class_select");
    act(() => intents().closeOverlay());
    // A room that was running comes back paused (#1669).
    expect(view().gameStatus).toBe("paused");
  });

  it("toggles the scanlines with the CRT intent", () => {
    const { view, intents } = renderSession();
    const before = view().crtCalibration.scanlinesEnabled;
    act(() => intents().toggleCrt());
    expect(view().crtCalibration.scanlinesEnabled).toBe(!before);
  });

  it("answers Enter and R only on a card", () => {
    const { intents } = renderSession();
    let confirmed = true;
    let retried = true;
    act(() => {
      confirmed = intents().confirm();
      retried = intents().retryRoom();
    });
    expect(confirmed).toBe(false);
    expect(retried).toBe(false);
  });
});

describe("Retro Labyrinth action map (#2376)", () => {
  it("binds no key twice and leaves the cabinet its keys", () => {
    expect(findActionConflicts(LABYRINTH_ACTIONS)).toEqual([]);
  });

  it("binds one tool key per loadout slot", () => {
    const tools = LABYRINTH_ACTIONS.names.filter((name) =>
      name.startsWith("tool-")
    );
    expect(tools).toHaveLength(RUN_LOADOUT_SLOTS);
  });

  it("generates the cabinet's control list from the bindings", () => {
    expect(LABYRINTH_CONTROLS).toEqual([
      { key: "WASD / Arrows", action: "Move" },
      { key: "1-5", action: "Fire Class Tools" },
      { key: "Space", action: "EMP Burst" },
      { key: "M", action: "Market" },
      { key: "C", action: "CRT Scanlines" },
      { key: "P / Esc", action: "Pause" },
      { key: "Enter / R", action: "Continue / Retry" },
    ]);
  });
});

function createBossRoomSave(
  bossRoomId: "faceforge" | "neural_warden"
): RetroLabyrinthRunSave {
  const library = generateRoguelikeCampaign();
  const bossLibraryIndex = library.findIndex((room) => room.id === bossRoomId);
  if (bossLibraryIndex < 0) {
    throw new Error(`Expected ${bossRoomId} room in roguelike campaign.`);
  }
  return {
    version: RUN_SAVE_VERSION,
    seed: "LAB-TEST01",
    route: [0, bossLibraryIndex],
    roomIndex: 1,
    hp: 100,
    maxHp: 100,
    ram: 100,
    maxRam: 100,
    crypto: 0,
    ammo: {},
    loadout: EMPTY_RUN_BUILD,
    classId: "script_kiddie",
    activeWeaponId: "npm_install",
    firmware: {
      maxRamTier: 0,
      scanSpeedTier: 0,
      exploitRadiusTier: 0,
      startChipsTier: 0,
    },
    score: 0,
    elapsedMs: 0,
  };
}

function renderBossSession(
  bossRoomId: "faceforge" | "neural_warden",
  controller: PauseController = createPauseController()
) {
  requestRunResume(createBossRoomSave(bossRoomId));
  return renderSession(controller);
}

function advanceSimMs(clock: { now: number }, durationMs: number, stepMs = 40) {
  // First tick after a loop start/restart anchors useAnimationFrame with 0 ms
  // delta; advance enough 40 ms steps to cover durationMs of active play.
  const steps = Math.ceil(durationMs / stepMs);
  for (let i = 0; i <= steps; i++) {
    frames.tick(clock.now);
    clock.now += stepMs;
  }
}

describe("Retro Labyrinth monotonic simulation clock for boss combat", () => {
  describe.each(["faceforge", "neural_warden"] as const)("%s", (bossId) => {
    it("leaves BOOTING :: FIND COVER and fires after manual pause", () => {
      const { view, intents, session } = renderBossSession(bossId);
      expect(view().boss?.kind).toBe(bossId);

      const timestamps: number[] = [];
      act(() => {
        session().onFrame((frame: LabyrinthFrame) => {
          timestamps.push(frame.timestamp);
        });
      });

      const clock = { now: 1000 };
      // Advance halfway through the opening grace window.
      advanceSimMs(clock, BOSS_OPENING_GRACE_MS / 2);
      expect(view().boss?.phaseTitle).toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBe(0);

      // Pause manually and simulate wall-clock time passing while paused.
      act(() => intents().pause());
      expect(frames.pending()).toBe(0);
      clock.now += 5000;

      // Resume and finish the remaining grace window.
      act(() => intents().resume());
      expect(frames.pending()).toBe(1);
      advanceSimMs(clock, BOSS_OPENING_GRACE_MS / 2 + 120);

      expect(view().boss?.phaseTitle).not.toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBeGreaterThanOrEqual(1);
      expect(view().boss?.projectiles.length ?? 0).toBeGreaterThan(0);

      const firstSalvoCount = view().boss?.salvoCount ?? 0;

      // Pause again after firing; resuming must not rewind behind lastSalvoTime.
      act(() => intents().pause());
      clock.now += 5000;
      act(() => intents().resume());
      advanceSimMs(clock, 2400);

      expect(view().boss?.phaseTitle).not.toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBeGreaterThan(firstSalvoCount);
      for (let i = 1; i < timestamps.length; i++) {
        expect(timestamps[i]).toBeGreaterThanOrEqual(timestamps[i - 1]);
      }
    });

    it("leaves BOOTING :: FIND COVER and fires after cabinet pause", () => {
      const { view, session, controller } = renderBossSession(bossId);
      expect(view().boss?.kind).toBe(bossId);

      act(() => {
        session().onFrame(() => {});
      });

      const clock = { now: 2000 };
      advanceSimMs(clock, BOSS_OPENING_GRACE_MS / 2);
      expect(view().boss?.phaseTitle).toBe("BOOTING :: FIND COVER");

      act(() => controller.pause("hidden"));
      expect(view().gameStatus).toBe("paused");
      clock.now += 5000;
      act(() => controller.resume());
      expect(view().gameStatus).toBe("playing");

      advanceSimMs(clock, BOSS_OPENING_GRACE_MS / 2 + 120);
      expect(view().boss?.phaseTitle).not.toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBeGreaterThanOrEqual(1);

      const firstSalvoCount = view().boss?.salvoCount ?? 0;

      act(() => controller.pause("sheet"));
      clock.now += 5000;
      act(() => controller.resume("sheet"));
      advanceSimMs(clock, 2400);

      expect(view().boss?.phaseTitle).not.toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBeGreaterThan(firstSalvoCount);
    });

    it("leaves BOOTING :: FIND COVER and fires after overlay close", () => {
      const { view, intents, session } = renderBossSession(bossId);
      expect(view().boss?.kind).toBe(bossId);

      act(() => {
        session().onFrame(() => {});
      });

      const clock = { now: 3000 };
      advanceSimMs(clock, BOSS_OPENING_GRACE_MS / 2);
      expect(view().boss?.phaseTitle).toBe("BOOTING :: FIND COVER");

      // Opening an overlay returns to paused on close, stopping the loop.
      act(() => intents().openOverlay("darknet_shop"));
      expect(view().gameStatus).toBe("darknet_shop");
      clock.now += 5000;
      act(() => intents().closeOverlay());
      expect(view().gameStatus).toBe("paused");
      act(() => intents().resume());
      expect(view().gameStatus).toBe("playing");

      advanceSimMs(clock, BOSS_OPENING_GRACE_MS / 2 + 120);
      expect(view().boss?.phaseTitle).not.toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBeGreaterThanOrEqual(1);

      const firstSalvoCount = view().boss?.salvoCount ?? 0;

      act(() => intents().openOverlay("class_select"));
      clock.now += 5000;
      act(() => intents().closeOverlay());
      act(() => intents().resume());
      advanceSimMs(clock, 2400);

      expect(view().boss?.phaseTitle).not.toBe("BOOTING :: FIND COVER");
      expect(view().boss?.salvoCount ?? 0).toBeGreaterThan(firstSalvoCount);
    });
  });

  it("never rewinds the simulation clock across active toggles or painter remounts", () => {
    const controller = createPauseController();
    requestRunResume(createBossRoomSave("faceforge"));
    let active = true;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CabinetPauseProvider controller={controller}>
        <RetroLabyrinthSessionProvider active={active}>
          {children}
        </RetroLabyrinthSessionProvider>
      </CabinetPauseProvider>
    );
    const hook = renderHook(() => useOptionalLabyrinthSession()!.session, {
      wrapper,
    });

    const timestamps: number[] = [];
    let stopPainter: () => void = () => {};
    act(() => {
      stopPainter = hook.result.current.onFrame((frame) => {
        timestamps.push(frame.timestamp);
      });
    });

    const clock = { now: 4000 };
    advanceSimMs(clock, BOSS_OPENING_GRACE_MS + 120);
    expect(hook.result.current.view.boss?.phaseTitle).not.toBe(
      "BOOTING :: FIND COVER"
    );
    const firstSalvoCount = hook.result.current.view.boss?.salvoCount ?? 0;
    expect(firstSalvoCount).toBeGreaterThanOrEqual(1);

    // Unmount painter and toggle active off, then back on with a fresh painter.
    act(() => stopPainter());
    active = false;
    hook.rerender();
    clock.now += 5000;
    active = true;
    hook.rerender();
    act(() => {
      hook.result.current.onFrame((frame) => {
        timestamps.push(frame.timestamp);
      });
    });

    advanceSimMs(clock, 2000);
    expect(hook.result.current.view.boss?.phaseTitle).not.toBe(
      "BOOTING :: FIND COVER"
    );
    expect(hook.result.current.view.boss?.salvoCount ?? 0).toBeGreaterThan(
      firstSalvoCount
    );
    for (let i = 1; i < timestamps.length; i++) {
      expect(timestamps[i]).toBeGreaterThanOrEqual(timestamps[i - 1]);
    }
  });
});
