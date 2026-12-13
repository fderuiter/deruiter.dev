import { describe, expect, it, vi } from "vitest";
import {
  controlsFromActions,
  findActionConflicts,
  manualControlsFromActions,
} from "@/lib/arcade";
import {
  DUCK_ACTIONS,
  DUCK_CABINET_GROUPS,
  duckInputContext,
} from "@/lib/working-with-duck-actions";
import {
  createInitialDuckGameState,
  enterBathtub,
  enterDogPark,
  exitDogPark,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";
import {
  DuckCommandHandler,
  InteractHazardHandler,
} from "@/lib/services/client";
import {
  executeDuckCommand,
  resolveDuckSpaceLabel,
} from "@/components/working-with-duck/actions";
import { GAME_MANUALS } from "@/lib/game-manuals";

function createTestHarness(initial: WorkingWithDuckState) {
  let state = initial;
  const commandHandler = new DuckCommandHandler();
  const hazardHandler = new InteractHazardHandler();
  const toggleManualPause = vi.fn(() => {
    state = {
      ...state,
      status: state.status === "paused" ? "running" : "paused",
    };
  });
  const startSprint = vi.fn(() => {
    state = { ...state, status: "running" };
  });
  const onToyUsed = vi.fn();
  const announce = vi.fn();

  const run = (
    command: Parameters<typeof executeDuckCommand>[0],
    options: { skipTitleScreen?: boolean } = {}
  ) =>
    executeDuckCommand(command, {
      getState: () => state,
      applyTransition: (updater) => {
        state = updater(state);
        return state;
      },
      duckService: {
        dispatchCommand: (input) => commandHandler.execute(input),
        interactHazard: (input) => hazardHandler.execute(input),
      },
      toggleManualPause,
      startSprint,
      skipTitleScreen: options.skipTitleScreen ?? false,
      onToyUsed,
      announce,
    });

  return {
    getState: () => state,
    setState: (next: WorkingWithDuckState) => {
      state = next;
    },
    run,
    toggleManualPause,
    startSprint,
    onToyUsed,
    announce,
  };
}

function runningOffice(): WorkingWithDuckState {
  return {
    ...createInitialDuckGameState(1, "campaign"),
    status: "running",
  };
}

describe("Working With Duck unified scene action map (#3431)", () => {
  it("resolves office, park, and bath contexts with bath isolated from office", () => {
    expect(duckInputContext({ inDogPark: false, inBathtub: false })).toBe(
      "office"
    );
    expect(duckInputContext({ inDogPark: true, inBathtub: false })).toBe(
      "park"
    );
    expect(duckInputContext({ inDogPark: false, inBathtub: true })).toBe(
      "bath"
    );
    expect(duckInputContext({ inDogPark: true, inBathtub: true })).toBe("bath");

    expect(DUCK_ACTIONS.actions["trick-high-five"].context).toBe("office");
    expect(DUCK_ACTIONS.actions["drag-up"].context).toBe("office");
    expect(DUCK_ACTIONS.actions["drag-down"].context).toBe("office");
  });

  it("has zero key conflicts across all three scene contexts", () => {
    expect(findActionConflicts(DUCK_ACTIONS)).toEqual([]);
  });

  it("defines pointer scene actions and includes door and pause in cabinet controls and manual", () => {
    for (const action of [
      "enter-park",
      "park-whistle",
      "exit-park",
      "enter-bath",
      "bath-rinse",
      "exit-bath",
    ] as const) {
      const def = DUCK_ACTIONS.actions[action];
      expect(def.kind).toBe("pointer");
      expect(def.context).toBeTruthy();
      expect(def.group).toBeTruthy();
      expect(def.label).toBeTruthy();
      expect(def.touchLabel).toBeTruthy();
    }

    const cabinet = controlsFromActions(DUCK_ACTIONS, DUCK_CABINET_GROUPS);
    expect(cabinet.some((row) => row.key === "D")).toBe(true);
    expect(cabinet.some((row) => row.key === "P")).toBe(true);

    const manualRows = manualControlsFromActions(DUCK_ACTIONS, [
      { group: "work", action: "Work", description: "Work" },
      { group: "tricks", action: "Tricks", description: "Tricks" },
      { group: "toys", action: "Toys", description: "Toys" },
      { group: "door", action: "Door", description: "Door" },
      { group: "bath", action: "Bath", description: "Bath" },
      { group: "park", action: "Park", description: "Park" },
      { group: "pause", action: "Pause", description: "Pause" },
    ]);
    for (const row of manualRows) {
      expect(row.key).toBeTruthy();
      expect(row.touch).toBeTruthy();
    }
    expect(GAME_MANUALS["working-with-duck"].controls.length).toBe(7);
  });

  it("resolves scene-aware Space labels for office, park aiming, and park running", () => {
    expect(
      resolveDuckSpaceLabel({
        inDogPark: false,
        inBathtub: false,
        parkAiming: false,
      })
    ).toEqual({
      label: "Focus Work Sprint",
      shortLabel: "Work Sprint",
      intent: "work",
    });

    expect(
      resolveDuckSpaceLabel({
        inDogPark: true,
        inBathtub: false,
        parkAiming: true,
      })
    ).toEqual({
      label: "Throw Ball",
      shortLabel: "Throw",
      intent: "throw",
    });

    expect(
      resolveDuckSpaceLabel({
        inDogPark: true,
        inBathtub: false,
        parkAiming: false,
      })
    ).toEqual({
      label: "Jump Hurdle",
      shortLabel: "Jump",
      intent: "jump",
    });
  });

  it("throws on Space while aiming in the park and jumps once running", () => {
    const harness = createTestHarness(enterDogPark(runningOffice()));
    expect(harness.getState().parkState.status).toBe("aim");

    const throwResult = harness.run("space");
    expect(throwResult.status).toBe("applied");
    expect(harness.getState().parkState.status).toBe("thrown");

    harness.setState({
      ...harness.getState(),
      parkState: {
        ...harness.getState().parkState,
        status: "retrieving",
        duckIsJumping: false,
      },
    });
    const jumpResult = harness.run("space");
    expect(jumpResult.status).toBe("applied");
    expect(harness.getState().parkState.duckIsJumping).toBe(true);
  });

  it("selects an unselected toy first, then uses it at a preset target on repeat", () => {
    const harness = createTestHarness({
      ...runningOffice(),
      selectedItem: "tennis-ball",
    });

    const selectRes = harness.run("toy-2");
    expect(selectRes.status).toBe("applied");
    expect(harness.getState().selectedItem).toBe("kong");
    expect(harness.onToyUsed).not.toHaveBeenCalled();

    const useRes = harness.run("toy-2");
    expect(useRes.status).toBe("applied");
    expect(useRes.announcement).toBe("Used the Kong near Duck.");
    expect(harness.onToyUsed).toHaveBeenCalledTimes(1);
    expect(harness.announce).toHaveBeenCalledWith("Used the Kong near Duck.");
  });

  it("blocks all non-pause commands while paused without mutating state", () => {
    const paused: WorkingWithDuckState = {
      ...runningOffice(),
      status: "paused",
    };
    const harness = createTestHarness(paused);
    const snapshot = harness.getState();

    for (const cmd of [
      "toy-1",
      "treat",
      "trick-sit",
      "space",
      "package",
      "enter-park",
      "enter-bath",
      "auto-pause",
    ] as const) {
      const res = harness.run(cmd);
      expect(res.status).toBe("blocked");
      expect(res.reason).toBeTruthy();
      expect(harness.getState()).toBe(snapshot);
    }

    const resumeRes = harness.run("pause");
    expect(resumeRes.status).toBe("applied");
    expect(harness.getState().status).toBe("running");
  });

  it("reports started, not applied, when a command only starts the cabinet's waiting Sprint 1", () => {
    const idle = createInitialDuckGameState(1, "campaign");
    expect(idle.status).toBe("idle");

    for (const command of [
      "enter-bath",
      "trick-sit",
      "treat",
      "space",
    ] as const) {
      const harness = createTestHarness(idle);
      const result = harness.run(command, { skipTitleScreen: true });

      expect(result).toEqual({
        status: "started",
        announcement: "Sprint started.",
      });
      expect(harness.startSprint).toHaveBeenCalledTimes(1);
      expect(harness.announce).toHaveBeenCalledWith("Sprint started.");
      // The command itself never ran: only the clock started.
      expect(harness.getState()).toEqual({ ...idle, status: "running" });
    }

    // Outside the cabinet the idle sprint is not started by a command.
    const plain = createTestHarness(idle);
    expect(plain.run("trick-sit").status).not.toBe("started");
    expect(plain.startSprint).not.toHaveBeenCalled();
  });

  it("enforces scene and prerequisite guards for bath, park, package, and office commands", () => {
    // Office: park/bath-only commands and missing package are blocked
    const officeHarness = createTestHarness(runningOffice());
    expect(officeHarness.run("steer-up").status).toBe("blocked");
    expect(officeHarness.run("park-whistle").status).toBe("blocked");
    expect(officeHarness.run("exit-park").status).toBe("blocked");
    expect(officeHarness.run("bath-rinse").status).toBe("blocked");
    expect(officeHarness.run("exit-bath").status).toBe("blocked");
    expect(officeHarness.run("package").status).toBe("blocked");

    // Bath: office tricks/toys/work blocked, rinse blocked before lather=100, applied at 100
    const bathHarness = createTestHarness(enterBathtub(runningOffice()));
    expect(bathHarness.run("trick-high-five").status).toBe("blocked");
    expect(bathHarness.run("toy-1").status).toBe("blocked");
    expect(bathHarness.run("space").status).toBe("blocked");
    expect(bathHarness.run("bath-rinse").status).toBe("blocked");

    bathHarness.setState({
      ...bathHarness.getState(),
      bathtubState: {
        ...bathHarness.getState().bathtubState,
        status: "rinse",
        soapLather: 100,
      },
    });
    expect(bathHarness.run("bath-rinse").status).toBe("applied");
    expect(bathHarness.run("exit-bath").status).toBe("applied");
    expect(bathHarness.getState().inBathtub).toBe(false);

    // Park cooldown blocks enter-park without claiming applied
    const afterPark = exitDogPark(enterDogPark(runningOffice()), false);
    const cooldownHarness = createTestHarness(afterPark);
    const cooldownRes = cooldownHarness.run("enter-park");
    expect(cooldownRes.status).toBe("blocked");
    expect(cooldownHarness.getState().inDogPark).toBe(false);
  });
});
