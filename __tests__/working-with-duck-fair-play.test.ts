// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRng } from "@/lib/arcade";
import {
  activeCodeBurst,
  applyKongToy,
  applySqueakyToy,
  BACK_DOOR_BOUNDS,
  BALL_COOLDOWN_TICKS,
  BATHTUB_BOUNDS,
  BATHTUB_SCENE_GEOMETRY,
  careForDuck,
  createInitialDuckGameState,
  DOG_BED_BOUNDS,
  dragDuckTo,
  duckCareNeed,
  enterBathtub,
  enterDogPark,
  exitBathtub,
  giveTreat,
  interactStation,
  NAP_TICKS,
  paceRub,
  performTrick,
  putDuckToBed,
  releaseDuck,
  rinseBathtub,
  scrubBathtub,
  scrubBelly,
  startDraggingDuck,
  steerParkDuck,
  stepDuckGame,
  tapParkWhistle,
  throwBall,
  WORK_UNIT_POINTS,
  type DuckBehaviorState,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck";

/**
 * Working With Duck has to be won by looking after Duck. Each strategy below
 * once beat every sprint without playing; the simulation keeps them losing,
 * and keeps a player who answers Duck winning.
 */

type Strategy = (state: WorkingWithDuckState) => WorkingWithDuckState;

const MAX_TICKS = 60 * 180;
const SEEDS = 5;

const burst: Strategy = (state) =>
  state.ticks % 12 === 0 ? activeCodeBurst(state) : state;

function running(
  overrides: Partial<WorkingWithDuckState> = {},
  level = 1
): WorkingWithDuckState {
  return {
    ...createInitialDuckGameState(level, "campaign"),
    status: "running",
    ...overrides,
  };
}

function withDuck(
  state: WorkingWithDuckState,
  duckState: DuckBehaviorState,
  overrides: Partial<WorkingWithDuckState["duck"]> = {}
): WorkingWithDuckState {
  return { ...state, duck: { ...state.duck, state: duckState, ...overrides } };
}

function step(state: WorkingWithDuckState, ticks: number) {
  let next = state;
  for (let i = 0; i < ticks; i++) {
    next = stepDuckGame(
      next,
      () => 0.99,
      () => 0.5
    );
  }
  return next;
}

function wins(level: number, strategy: Strategy): number {
  let won = 0;
  for (let seed = 0; seed < SEEDS; seed++) {
    const rng = createRng(`fair-play-${level}-${seed}`);
    let state = running({}, level);
    while (state.status === "running" && state.ticks < MAX_TICKS) {
      state = stepDuckGame(strategy(state), rng, () => 0.5);
      state.soundCueQueue = [];
    }
    if (state.status === "won") won += 1;
  }
  return won;
}

const holdDuck: Strategy = (state) => burst(startDraggingDuck(state));

const mashTreats: Strategy = (state) =>
  burst(state.ticks % 15 === 0 ? giveTreat(state) : state);

const spamBall: Strategy = (state) =>
  burst(state.ticks % 30 === 0 ? throwBall(state, 430, 240) : state);

/** Looks at Duck three times every two seconds and answers what it sees. */
const lookAfterDuck: Strategy = (state) => {
  if (state.ticks % 40 !== 0) return burst(state);
  const { duck } = state;
  if (duck.state === "SNIFFING_POTTY" || state.bladder > 80) {
    const held = startDraggingDuck(state);
    return releaseDuck(
      dragDuckTo(held, BACK_DOOR_BOUNDS.x + 40, BACK_DOOR_BOUNDS.y + 50)
    );
  }
  if (duck.state === "SNEAKY_CHEW" || duck.state === "NO_TAKE_THROW") {
    return performTrick(state, "DROP_IT");
  }
  if (
    duck.state === "ZOOMIES" ||
    state.excitement > 65 ||
    state.activeSurpriseEvent?.type === "squirrel-window"
  ) {
    return performTrick(state, "SIT");
  }
  return careForDuck(state);
};

describe("Working With Duck: winning takes looking after Duck", () => {
  it.each([1, 2, 3, 4, 5])("sprint %i cannot be won holding Duck", (level) => {
    expect(wins(level, holdDuck)).toBe(0);
  });

  it.each([3, 4, 5])(
    "sprint %i cannot be won mashing treats or throwing the ball",
    (level) => {
      expect(wins(level, mashTreats)).toBe(0);
      expect(wins(level, spamBall)).toBe(0);
    }
  );

  it.each([1, 2, 3, 4, 5])(
    "sprint %i is won by answering what Duck needs",
    (level) => {
      expect(wins(level, lookAfterDuck)).toBe(SEEDS);
    }
  );
});

describe("Working With Duck: carrying Duck", () => {
  it("stops work while he is in your arms", () => {
    const held = startDraggingDuck(running());
    const later = step(held, 60);
    expect(later.workProgress).toBe(held.workProgress);
    const tried = activeCodeBurst(later);
    expect(tried.workProgress).toBe(later.workProgress);
    expect(tried.floatingAlerts.at(-1)?.text).toContain("Hands full");
  });

  it("slows a potty countdown but does not reset it", () => {
    const sniffing = withDuck(running({ bladder: 100 }), "SNIFFING_POTTY", {
      sniffCountdown: 100,
    });
    const held = step(startDraggingDuck(sniffing), 40);
    expect(held.duck.sniffCountdown).toBe(80);
    const down = releaseDuck(held);
    expect(down.duck.state).toBe("SNIFFING_POTTY");
    expect(down.duck.sniffCountdown).toBe(80);
    expect(step(held, 170).sprintAccidents).toBe(1);
  });

  it("starts the countdown if he has to go while he is held", () => {
    const held = step(startDraggingDuck(running({ bladder: 98.99 })), 2);
    expect(held.carriedFrom?.state).toBe("SNIFFING_POTTY");
    expect(releaseDuck(held).duck.state).toBe("SNIFFING_POTTY");
  });

  it("sends him back to a chew he was set down next to, but not one he was carried from", () => {
    const base = running();
    const target = base.hazards[0];
    const chewing = withDuck(
      { ...base, activeHazardTarget: target.id },
      "SNEAKY_CHEW",
      { x: target.x, y: target.y, stateTimer: 90 }
    );
    const held = startDraggingDuck(chewing);
    expect(releaseDuck(held).duck.state).toBe("SNEAKY_CHEW");
    const away = releaseDuck(dragDuckTo(held, 430, 240));
    expect(away.duck.state).toBe("IDLE_ROAM");
    expect(away.activeHazardTarget).toBeNull();
  });

  it("pays for the Back Door only when he needed to go", () => {
    const trip = (bladder: number) =>
      releaseDuck(
        dragDuckTo(
          startDraggingDuck(running({ bladder })),
          BACK_DOOR_BOUNDS.x + 40,
          BACK_DOOR_BOUNDS.y + 50
        )
      );
    expect(trip(60).totalScore).toBe(75);
    expect(trip(5).totalScore).toBe(0);
    expect(trip(5).bladder).toBe(0);
  });
});

describe("Working With Duck: toys and treats are not a way out", () => {
  it.each(["SNIFFING_POTTY", "SNEAKY_CHEW", "ZOOMIES"] as const)(
    "a treat leaves %s as it is and says what would help",
    (trouble) => {
      const state = withDuck(running({ naughtyVsGood: 10 }), trouble);
      const after = giveTreat(state);
      expect(after.duck).toBe(state.duck);
      expect(after.naughtyVsGood).toBe(10);
      expect(after.floatingAlerts).toHaveLength(1);
      // Asking again does not stack hints.
      expect(giveTreat(after).floatingAlerts).toHaveLength(1);
    }
  );

  it("a full Duck does not work for a treat", () => {
    const full = running({ hunger: 10 });
    expect(giveTreat(full).naughtyVsGood).toBe(full.naughtyVsGood);
  });

  it.each(["SNIFFING_POTTY", "SNEAKY_CHEW", "NO_TAKE_THROW"] as const)(
    "a ball does not cancel %s",
    (trouble) => {
      const state = withDuck(running(), trouble);
      const after = throwBall(state, 300, 300);
      expect(after.duck).toBe(state.duck);
      expect(after.ball).toBeNull();
    }
  );

  it("Duck needs a breather between throws, and picks the ball up", () => {
    const thrown = throwBall(running(), 430, 240);
    const caught = step(thrown, 2);
    expect(caught.duck.state).toBe("NO_TAKE_THROW");
    expect(caught.ball).toBeNull();
    const traded = giveTreat(caught);
    expect(throwBall(traded, 300, 300).duck.state).toBe("IDLE_ROAM");
    expect(
      throwBall({ ...traded, ticks: BALL_COOLDOWN_TICKS }, 300, 300).duck.state
    ).toBe("FETCHING_BALL");
  });

  it("caps every combo bonus at three and counts a Kong save", () => {
    const base = running({ comboStreak: 9, comboTimer: 100 });
    const trade = giveTreat(withDuck(base, "NO_TAKE_THROW"));
    expect(trade.totalScore).toBe(35 * 3);
    const chewing = withDuck(
      { ...base, activeHazardTarget: base.hazards[0].id },
      "SNEAKY_CHEW"
    );
    expect(applySqueakyToy(chewing, 400, 250).totalScore).toBe(50 * 3);
    const kong = applyKongToy(chewing, 400, 250);
    expect(kong.totalScore).toBe(60 * 3);
    expect(kong.comboStreak).toBe(10);
  });
});

describe("Working With Duck: naps, bowls and the bath", () => {
  it("a nap ends, lets work go on, and is not back to back", () => {
    const asleep = putDuckToBed(running({ excitement: 10 }));
    expect(asleep.duck.state).toBe("NAP_TIME");
    const awake = step(asleep, NAP_TICKS);
    expect(awake.duck.state).toBe("IDLE_ROAM");
    expect(awake.workProgress).toBeGreaterThan(asleep.workProgress);
    expect(putDuckToBed({ ...awake, excitement: 0 }).duck.state).toBe(
      "IDLE_ROAM"
    );
  });

  it("a sprint can be shipped while he naps", () => {
    const asleep = putDuckToBed(running({ excitement: 10 }));
    const done = step({ ...asleep, workProgress: 99.99 }, 1);
    expect(done.status).toBe("won");
  });

  it("carrying him to his bed settles him", () => {
    const held = startDraggingDuck(running({ excitement: 10 }));
    const bed = dragDuckTo(held, DOG_BED_BOUNDS.x + 60, DOG_BED_BOUNDS.y + 50);
    expect(releaseDuck(bed).duck.state).toBe("NAP_TIME");
  });

  it("he will not sleep, or bathe, through a potty emergency", () => {
    const sniffing = withDuck(running({ excitement: 10 }), "SNIFFING_POTTY", {
      sniffCountdown: 100,
    });
    expect(interactStation(sniffing, "bed").duck).toBe(sniffing.duck);
    expect(enterBathtub(sniffing).inBathtub).toBe(false);
    const draggedToBath = dragDuckTo(
      startDraggingDuck(sniffing),
      BATHTUB_BOUNDS.x + 40,
      BATHTUB_BOUNDS.y + 40
    );
    const refused = releaseDuck(draggedToBath);
    expect(refused.inBathtub).toBe(false);
    expect(refused.duck.state).toBe("SNIFFING_POTTY");
    expect(refused.carriedFrom).toBeNull();
    expect(refused.floatingAlerts.at(-1)?.text).toContain("Back Door");
  });

  it("dropping a dragged Duck into the bathtub resets DRAGGED state and lets work resume after a completed bath", () => {
    const base = running({ naughtyVsGood: 15, isMuddy: true });
    const target = base.hazards[0];
    const start = withDuck(
      { ...base, activeHazardTarget: target.id },
      "IDLE_ROAM",
      { isCarryingBall: true }
    );
    const dropX = BATHTUB_BOUNDS.x + 40;
    const dropY = BATHTUB_BOUNDS.y + 40;
    const dragged = dragDuckTo(startDraggingDuck(start), dropX, dropY);
    expect(dragged.duck.state).toBe("DRAGGED");

    const inTub = releaseDuck(dragged);
    expect(inTub.inBathtub).toBe(true);
    expect(inTub.carriedFrom).toBeNull();
    expect(inTub.activeHazardTarget).toBeNull();
    expect(inTub.duck.state).toBe("IDLE_ROAM");
    expect(inTub.duck.isCarryingBall).toBe(false);
    expect(inTub.duck.targetX).toBe(inTub.duck.x);
    expect(inTub.duck.targetY).toBe(inTub.duck.y);
    expect(inTub.duck.stateTimer).toBe(90);
    expect(inTub.duck.maxStateTimer).toBe(90);

    let washed = inTub;
    const { x, y } = BATHTUB_SCENE_GEOMETRY.duck;
    for (let i = 0; i < 9; i++) washed = scrubBathtub(washed, x, y);
    for (let i = 0; i < 4; i++) washed = rinseBathtub(washed);

    const afterBath = exitBathtub(washed);
    expect(afterBath.inBathtub).toBe(false);
    expect(afterBath.isMuddy).toBe(false);
    expect(afterBath.duck.state).toBe("IDLE_ROAM");
    expect(afterBath.carriedFrom).toBeNull();
    expect(afterBath.totalScore - start.totalScore).toBe(120);
    expect(afterBath.naughtyVsGood).toBe(50);

    const passivelyWorked = step(afterBath, 30);
    expect(passivelyWorked.workProgress).toBeGreaterThan(
      afterBath.workProgress
    );

    const bursted = activeCodeBurst(passivelyWorked);
    expect(bursted.workProgress).toBeGreaterThan(passivelyWorked.workProgress);
    expect(bursted.floatingAlerts.at(-1)?.text ?? "").not.toContain(
      "Hands full"
    );
  });

  it("dropping a dragged Duck into the bathtub and leaving early preserves mud and zero reward without locking office work", () => {
    const start = running({ naughtyVsGood: 15, isMuddy: true });
    const dragged = dragDuckTo(
      startDraggingDuck(start),
      BATHTUB_BOUNDS.x + 40,
      BATHTUB_BOUNDS.y + 40
    );
    const inTub = releaseDuck(dragged);
    const leftEarly = exitBathtub(inTub);

    expect(leftEarly.inBathtub).toBe(false);
    expect(leftEarly.isMuddy).toBe(true);
    expect(leftEarly.totalScore).toBe(start.totalScore);
    expect(leftEarly.naughtyVsGood).toBe(15);
    expect(leftEarly.duck.state).toBe("IDLE_ROAM");
    expect(leftEarly.carriedFrom).toBeNull();

    const passivelyWorked = step(leftEarly, 30);
    expect(passivelyWorked.workProgress).toBeGreaterThan(
      leftEarly.workProgress
    );

    const bursted = activeCodeBurst(passivelyWorked);
    expect(bursted.workProgress).toBeGreaterThan(passivelyWorked.workProgress);
    expect(bursted.floatingAlerts.at(-1)?.text ?? "").not.toContain(
      "Hands full"
    );
  });

  it("exitBathtub defensively resets synthetic DRAGGED state on both early and completed exits", () => {
    const base = running({ isMuddy: true });
    const hazardId = base.hazards[0].id;
    const syntheticDraggedTub = withDuck(
      {
        ...enterBathtub(base),
        activeHazardTarget: hazardId,
        carriedFrom: { state: "IDLE_ROAM", stateTimer: 45 },
      },
      "DRAGGED",
      {
        x: 222,
        y: 188,
        isCarryingBall: true,
        stateTimer: 12,
        maxStateTimer: 12,
      }
    );

    const earlyExit = exitBathtub(syntheticDraggedTub);
    expect(earlyExit.inBathtub).toBe(false);
    expect(earlyExit.isMuddy).toBe(true);
    expect(earlyExit.totalScore).toBe(base.totalScore);
    expect(earlyExit.carriedFrom).toBeNull();
    expect(earlyExit.activeHazardTarget).toBeNull();
    expect(earlyExit.duck.state).toBe("IDLE_ROAM");
    expect(earlyExit.duck.isCarryingBall).toBe(false);
    expect(earlyExit.duck.targetX).toBe(222);
    expect(earlyExit.duck.targetY).toBe(188);
    expect(earlyExit.duck.stateTimer).toBe(90);
    expect(earlyExit.duck.maxStateTimer).toBe(90);

    let washed = syntheticDraggedTub;
    const { x, y } = BATHTUB_SCENE_GEOMETRY.duck;
    for (let i = 0; i < 9; i++) washed = scrubBathtub(washed, x, y);
    for (let i = 0; i < 4; i++) washed = rinseBathtub(washed);

    const completedExit = exitBathtub(washed);
    expect(completedExit.inBathtub).toBe(false);
    expect(completedExit.isMuddy).toBe(false);
    expect(completedExit.totalScore - base.totalScore).toBe(120);
    expect(completedExit.carriedFrom).toBeNull();
    expect(completedExit.activeHazardTarget).toBeNull();
    expect(completedExit.duck.state).toBe("IDLE_ROAM");
    expect(completedExit.duck.isCarryingBall).toBe(false);
    expect(completedExit.duck.targetX).toBe(222);
    expect(completedExit.duck.targetY).toBe(188);
    expect(completedExit.duck.stateTimer).toBe(90);
    expect(completedExit.duck.maxStateTimer).toBe(90);
  });

  it("direct non-drag bathtub entry preserves existing duck.state", () => {
    const flopped = withDuck(running(), "THE_FLOP");
    const inTub = interactStation(flopped, "bath");
    expect(inTub.inBathtub).toBe(true);
    expect(inTub.duck).toBe(flopped.duck);
  });

  it("an empty bowl costs Good Boy once he wants it", () => {
    const base = running({ thirst: 90 });
    const dry = {
      ...base,
      officeStations: { ...base.officeStations, waterLevel: 0 },
    };
    expect(step(dry, 60).naughtyVsGood).toBeLessThan(dry.naughtyVsGood);
    expect(duckCareNeed(dry)).toBe("water");
    expect(careForDuck(dry).officeStations.waterLevel).toBe(100);
  });

  it("care rubs a flopped Duck first, at one pace on every device", () => {
    const flopped = withDuck(running({ excitement: 50 }), "THE_FLOP");
    expect(duckCareNeed(flopped)).toBe("belly");
    const once = careForDuck(flopped);
    expect(once.bellyRubProgress).toBeGreaterThan(0);
    expect(careForDuck(once)).toBe(once);
    expect(
      careForDuck({ ...once, ticks: once.ticks + 5 }).bellyRubProgress
    ).toBeGreaterThan(once.bellyRubProgress);
    // A stroke that misses costs nothing.
    expect(paceRub(flopped, (s) => scrubBelly(s, 0, 0))).toBe(flopped);
  });
});

describe("Working With Duck: score and park", () => {
  it("pays exactly the same per work unit at any multiplier", () => {
    for (const naughtyVsGood of [0, 30, 60, 90]) {
      const start = running({ naughtyVsGood });
      const end = step(start, 100);
      expect(end.totalScore).toBe(
        Math.round(end.workProgress * WORK_UNIT_POINTS)
      );
    }
  });

  const retrieving = (): WorkingWithDuckState => {
    const state = enterDogPark(running({ activeAccessory: "rain-boots" }));
    return {
      ...state,
      parkState: {
        ...state.parkState,
        status: "retrieving",
        duckX: 700,
        duckY: 250,
      },
    };
  };

  const ticksHome = (start: WorkingWithDuckState): number => {
    let state = start;
    let ticks = 0;
    while (state.parkState.status === "retrieving" && ticks < 1000) {
      state = stepDuckGame(state);
      ticks += 1;
    }
    expect(state.parkState.status).toBe("success");
    return ticks;
  };

  it("brings Duck home from any line, and sooner with a whistle", () => {
    const start = retrieving();
    const plain = ticksHome(start);
    ticksHome(steerParkDuck(start, 50));
    ticksHome(steerParkDuck(start, 450));
    expect(ticksHome(tapParkWhistle(start))).toBeLessThan(plain);
  });

  it("clears a hurdle on the way back too", () => {
    const start = retrieving();
    const [hurdle] = start.parkState.hurdles;
    const next = stepDuckGame({
      ...start,
      parkState: {
        ...start.parkState,
        duckX: hurdle.x + 10,
        duckY: hurdle.y,
        duckIsJumping: true,
        jumpHeight: 28,
      },
    });
    expect(next.parkState.hurdlesCleared).toBe(1);
  });
});
