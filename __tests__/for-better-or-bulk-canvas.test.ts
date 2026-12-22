// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import { fromAny } from "@total-typescript/shoehorn";
import {
  BURN_SECONDS,
  COOK_SECONDS,
  DEFAULT_SETUP,
  IDLE_FRAME,
  createLevel,
  stepGame,
  type GameState,
  type Setup,
} from "@/lib/for-better-or-bulk";
import {
  TILE,
  VENUE_HEIGHT,
  VENUE_WIDTH,
  createVenueStaticCache,
  drawVenue,
} from "@/components/for-better-or-bulk/venue-canvas";

/** One recorded canvas call, with the font and style state in force when it ran. */
interface Drawn {
  readonly name: string;
  readonly font: string;
  readonly strokeStyle: string;
  readonly fillStyle: string;
  readonly lineWidth: number;
  readonly globalAlpha: number;
  readonly args: readonly unknown[];
}

/** A stand-in 2D context that records every drawing call in order. */
function recorder(): { ctx: CanvasRenderingContext2D; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  const values: Record<string, unknown> = {
    globalAlpha: 1,
    lineWidth: 1,
  };
  const ctx = new Proxy(
    {},
    {
      get(_target, key) {
        if (typeof key !== "string") return undefined;
        if (key in values) return values[key];
        if (key === "measureText") {
          return (text: string) => ({ width: text.length * 6 });
        }
        return (...args: unknown[]) => {
          drawn.push({
            name: key,
            font: String(values.font),
            strokeStyle: String(values.strokeStyle ?? ""),
            fillStyle: String(values.fillStyle ?? ""),
            lineWidth: Number(values.lineWidth ?? 1),
            globalAlpha: Number(values.globalAlpha ?? 1),
            args,
          });
          return undefined;
        };
      },
      set(_target, key, value: unknown) {
        values[key as string] = value;
        return true;
      },
    }
  );
  return { ctx: fromAny<CanvasRenderingContext2D, typeof ctx>(ctx), drawn };
}

const SEED_12345: Setup = { ...DEFAULT_SETUP, seed: 12345 };

function texts(drawn: readonly Drawn[], word: string): Drawn[] {
  return drawn.filter((d) => d.name === "fillText" && d.args[0] === word);
}

describe("the venue's canvas labels", () => {
  it("draws each two-tile station word once, not once per tile", () => {
    const { ctx, drawn } = recorder();
    drawVenue(ctx, createLevel(DEFAULT_SETUP), null);
    expect(texts(drawn, "ARRANGE")).toHaveLength(1);
    expect(texts(drawn, "PETALS")).toHaveLength(1);
    expect(texts(drawn, "GRILL")).toHaveLength(1);
  });

  it("centres a shared label over its whole run and keeps it inside the run", () => {
    const { ctx, drawn } = recorder();
    drawVenue(ctx, createLevel(DEFAULT_SETUP), null);
    const [arrange] = texts(drawn, "ARRANGE");
    // The two ARRANGE tiles are columns 8 and 9: the run spans x 320 to 400.
    expect(arrange.args[1]).toBe(360);
    expect(arrange.args[3]).toBeLessThanOrEqual(78);
  });

  it("keeps every label at 10px or larger", () => {
    const { ctx, drawn } = recorder();
    drawVenue(ctx, createLevel(SEED_12345), null);
    const labels = drawn.filter((d) => d.name === "fillText");
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const size = Number(/(\d+)px/.exec(label.font)?.[1] ?? 0);
      expect(size).toBeGreaterThanOrEqual(10);
    }
  });

  it("fits every label inside its tile run at the measured width (#1927)", () => {
    const yesRoses: Setup = {
      ...DEFAULT_SETUP,
      cart: { ...DEFAULT_SETUP.cart, roses: "yes" },
    };
    for (const setup of [DEFAULT_SETUP, SEED_12345, yesRoses]) {
      const { ctx, drawn } = recorder();
      drawVenue(ctx, createLevel(setup), null);
      // Only labels given a span are fitted; the player letters are not.
      const labels = drawn.filter(
        (d) => d.name === "fillText" && typeof d.args[3] === "number"
      );
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        const text = String(label.args[0]);
        const span = Number(label.args[3]);
        // The stub measures six pixels a character; the canvas squeezes any
        // text wider than its span, so it must never need squeezing.
        expect(text.length * 6, text).toBeLessThanOrEqual(span);
      }
    }
  });

  it("draws each station word after every prop on that station's tile (#1931)", () => {
    const base = createLevel(DEFAULT_SETUP);
    const roses = { kind: "roses" as const, madeBy: null };
    const state: GameState = {
      ...base,
      stations: base.stations.map((s) => {
        if (s.kind === "arrange" || s.kind === "petals")
          return { ...s, item: roses };
        if (s.kind === "grill")
          return { ...s, item: { kind: "hotdogs" as const, madeBy: null } };
        return s;
      }),
    };
    const { ctx, drawn } = recorder();
    drawVenue(ctx, state, null);
    const word: Record<string, string> = {
      arrange: "ARRANGE",
      petals: "PETALS",
      grill: "GRILL",
      bin: "BIN",
    };
    for (const station of state.stations) {
      const [label] = texts(drawn, word[station.kind]);
      expect(label, station.kind).toBeDefined();
      const labelAt = drawn.indexOf(label);
      const left = station.x * TILE;
      const top = station.y * TILE;
      // Every call that places a shape by its first two numbers, on this tile.
      const onTile = drawn.filter(
        (d) =>
          d.name !== "fillText" &&
          typeof d.args[0] === "number" &&
          typeof d.args[1] === "number" &&
          d.args[0] >= left &&
          d.args[0] <= left + TILE &&
          d.args[1] >= top &&
          d.args[1] <= top + TILE
      );
      expect(onTile.length, station.kind).toBeGreaterThan(0);
      for (const call of onTile) {
        expect(
          drawn.indexOf(call),
          `${station.kind} ${call.name}`
        ).toBeLessThan(labelAt);
      }
    }
  });

  it("draws the Yes-roses car with its outline redrawn over the roses", () => {
    const base = createLevel({
      ...DEFAULT_SETUP,
      cart: { ...DEFAULT_SETUP.cart, roses: "yes" },
    });
    const state: GameState = {
      ...base,
      time: 40,
      burntBatches: 0,
      seeded: [],
    };
    const { ctx, drawn } = recorder();
    drawVenue(ctx, state, null, [
      { kind: "roses", x: 0, y: 0, startedAt: 39.9 },
    ]);
    const names = drawn.map((d) => d.name);
    const lastRoundRect = names.lastIndexOf("roundRect");
    const roseDraws = drawn
      .map((d, i) => ({ d, i }))
      .filter(({ d }) => d.name === "arc" || d.name === "fill");
    expect(roseDraws.length).toBeGreaterThan(0);
    expect(lastRoundRect).toBeGreaterThan(-1);
    expect(names.slice(lastRoundRect)).toContain("stroke");
  });
});

describe("the shower's rain", () => {
  it("draws the streaks in steel at 60 percent alpha during the shower", () => {
    const base = createLevel(SEED_12345);
    const shower = base.seeded.find((e) => e.id === "shower");
    const during = { ...base, time: (shower?.at ?? 0) + 0.5 };
    const strokes: string[] = [];
    const ctx = new Proxy(recorder().ctx as object, {
      set(target, key, value: unknown) {
        if (key === "strokeStyle") strokes.push(String(value));
        (target as Record<string, unknown>)[key as string] = value;
        return true;
      },
    }) as CanvasRenderingContext2D;
    drawVenue(ctx, during, null);
    expect(strokes).toContain("rgba(148, 163, 184, 0.6)");
  });
});

describe("the venue's shared crates and part-filled targets (#1933)", () => {
  it("writes a shared crate's stock once, on its first crate, and says the rest share it", () => {
    const base = createLevel(DEFAULT_SETUP);
    const level: GameState = { ...base, stock: { ...base.stock, roses: 37 } };
    const { ctx, drawn } = recorder();
    drawVenue(ctx, level, null);
    expect(texts(drawn, "37")).toHaveLength(1);
    const kinds = [...new Set(level.supplies.map((s) => s.kind))];
    const sharing = kinds.reduce(
      (n, kind) => n + level.supplies.filter((s) => s.kind === kind).length - 1,
      0
    );
    expect(texts(drawn, "shared")).toHaveLength(sharing);
  });

  it("marks the lantern crates off when the plan has no lanterns (round 18, N-2)", () => {
    const off = createLevel({
      ...DEFAULT_SETUP,
      cart: { ...DEFAULT_SETUP.cart, lanterns: false },
    });
    const lamps = off.supplies.filter((s) => s.kind === "lantern").length;
    expect(lamps).toBeGreaterThan(0);
    const { ctx, drawn } = recorder();
    drawVenue(ctx, off, null);
    expect(texts(drawn, "off")).toHaveLength(lamps);

    const on = recorder();
    drawVenue(on.ctx, createLevel(DEFAULT_SETUP), null);
    expect(texts(on.drawn, "off")).toHaveLength(0);
  });

  it("draws an unplanned table faintly, since it still blocks the way (round 20, S-1)", () => {
    const modest = createLevel({
      ...DEFAULT_SETUP,
      cart: { ...DEFAULT_SETUP.cart, roses: "modest" },
    });
    const tables = modest.targets.filter((t) => t.kind === "table");
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.every((t) => t.status === "unplanned")).toBe(true);
    const { ctx, drawn } = recorder();
    drawVenue(ctx, modest, null);
    for (const table of tables) {
      const cx = table.x * TILE + TILE / 2;
      const cy = table.y * TILE + TILE / 2;
      expect(
        drawn.some(
          (d) => d.name === "arc" && d.args[0] === cx && d.args[1] === cy
        ),
        `table at ${table.x},${table.y}`
      ).toBe(true);
    }
  });

  it("marks a basket with the items placed out of its two, starting from zero", () => {
    const base = createLevel(DEFAULT_SETUP);
    const empty = recorder();
    drawVenue(empty.ctx, base, null);
    expect(texts(empty.drawn, "0/2")).toHaveLength(1);

    const basket = base.targets.find((t) => t.kind === "basket");
    if (!basket) throw new Error("the venue has a basket");
    const half: GameState = {
      ...base,
      targets: base.targets.map((t) =>
        t === basket
          ? {
              ...t,
              filled: [{ kind: "arrangement", madeBy: "fred" }],
              filledBy: ["fred"],
              filledByHelper: [false],
            }
          : t
      ),
    };
    const part = recorder();
    drawVenue(part.ctx, half, null);
    expect(texts(part.drawn, "1/2")).toHaveLength(1);
    expect(texts(part.drawn, "0/2")).toHaveLength(0);
  });
});

describe("the seeded day's start toast", () => {
  it("is announced at the step the shower starts", () => {
    let state = createLevel(SEED_12345);
    const shower = state.seeded.find((e) => e.id === "shower");
    let fired = false;
    let guard = 0;
    while (state.phase === "playing" && guard++ < 20000 && !fired) {
      const result = stepGame(state, IDLE_FRAME);
      state = result.state;
      fired = result.events.some(
        (e) => e.type === "seeded-start" && e.id === "shower"
      );
    }
    expect(fired).toBe(true);
    expect(state.time).toBeCloseTo(shower?.at ?? 0, 0);
  });
});

describe("the venue's floor-drop and next-spot outlines (#1963)", () => {
  function dashes(drawn: readonly Drawn[]): string[] {
    return drawn
      .filter((d) => d.name === "setLineDash")
      .map((d) => JSON.stringify(d.args[0]));
  }

  it("draws a floor drop in the heavy warning dash, not the station's solid outline", () => {
    const base = createLevel(DEFAULT_SETUP);
    const fred = {
      ...base.players.fred,
      x: 10.5,
      y: 4.5,
      facingX: 0,
      facingY: -1,
      holding: { kind: "roses" as const, madeBy: null },
    };
    const level: GameState = { ...base, players: { ...base.players, fred } };
    const { ctx, drawn } = recorder();
    drawVenue(ctx, level, "fred");
    expect(dashes(drawn)).toContain("[6,4]");
  });

  it("fills the floor drop from its bottom in proportion to the hold", () => {
    const base = createLevel(DEFAULT_SETUP);
    const fred = {
      ...base.players.fred,
      x: 10.5,
      y: 4.5,
      facingX: 0,
      facingY: -1,
      holding: { kind: "roses" as const, madeBy: null },
      floorHold: { cellX: 10, cellY: 4, facingX: 0, facingY: -1, ticks: 6 },
    };
    const level: GameState = { ...base, players: { ...base.players, fred } };
    const { ctx, drawn } = recorder();
    drawVenue(ctx, level, "fred");
    // Tile (10, 3) is x 400, y 120. Half of FLOOR_HOLD_TICKS is half the tile.
    const fills = drawn
      .filter((d) => d.name === "fillRect")
      .map((d) => JSON.stringify(d.args));
    expect(fills).toContain("[400,140,40,20]");
  });

  it("marks the nearest open chair spot while carrying chairs", () => {
    const base = createLevel(DEFAULT_SETUP);
    const spot = base.targets.find(
      (t) => t.kind === "chair-spot" && t.status === "open"
    );
    if (!spot) throw new Error("the venue has an open chair spot");
    const fred = {
      ...base.players.fred,
      x: spot.x + 0.5,
      y: spot.y + 0.5,
      holding: { kind: "chairs" as const, madeBy: null, count: 2 },
    };
    const level: GameState = { ...base, players: { ...base.players, fred } };
    const { ctx, drawn } = recorder();
    drawVenue(ctx, level, "fred");
    expect(dashes(drawn)).toContain("[2,4]");
  });
});

describe("offscreen static venue caching", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function installFakeOffscreenCanvas(returnNullContext = false) {
    const created: { width: number; height: number; drawn: Drawn[] }[] = [];
    class FakeOffscreenCanvas {
      width: number;
      height: number;
      private readonly rec = recorder();

      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        created.push({ width, height, drawn: this.rec.drawn });
      }

      getContext(kind: string) {
        if (kind !== "2d" || returnNullContext) return null;
        return this.rec.ctx;
      }
    }
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    return created;
  }

  it("caches static tiles and labels once and blits them on subsequent frames", () => {
    const created = installFakeOffscreenCanvas();
    const cache = createVenueStaticCache();
    const state = createLevel(DEFAULT_SETUP);

    const frame1 = recorder();
    drawVenue(frame1.ctx, state, null, [], { scale: 1, cache });
    expect(created).toHaveLength(2);
    expect(created[0].width).toBe(VENUE_WIDTH);
    expect(created[0].height).toBe(VENUE_HEIGHT);
    expect(frame1.drawn.filter((d) => d.name === "drawImage")).toHaveLength(2);
    // Static station labels were painted into the offscreen label canvas, not directly on ctx.
    expect(texts(frame1.drawn, "ARRANGE")).toHaveLength(0);
    expect(texts(created[1].drawn, "ARRANGE")).toHaveLength(1);

    const frame2 = recorder();
    drawVenue(frame2.ctx, { ...state, time: state.time + 0.5 }, null, [], {
      scale: 1,
      cache,
    });
    expect(created).toHaveLength(2);
    expect(frame2.drawn.filter((d) => d.name === "drawImage")).toHaveLength(2);
  });

  it("rebuilds the offscreen cache when DPR scale changes or roses cart toggles", () => {
    const created = installFakeOffscreenCanvas();
    const cache = createVenueStaticCache();
    const fullState = createLevel(DEFAULT_SETUP);
    const yesRosesState = createLevel({
      ...DEFAULT_SETUP,
      cart: { ...DEFAULT_SETUP.cart, roses: "yes" },
    });

    drawVenue(recorder().ctx, fullState, null, [], { scale: 1, cache });
    expect(created).toHaveLength(2);

    // DPR resize invalidates and rebuilds at 2x physical pixels.
    drawVenue(recorder().ctx, fullState, null, [], { scale: 2, cache });
    expect(created).toHaveLength(4);
    expect(created[2].width).toBe(VENUE_WIDTH * 2);
    expect(created[2].height).toBe(VENUE_HEIGHT * 2);

    // Toggling roses cart to "yes" invalidates and rebuilds to include the car.
    drawVenue(recorder().ctx, yesRosesState, null, [], { scale: 2, cache });
    expect(created).toHaveLength(6);
  });

  it("falls back cleanly to direct drawing when offscreen 2D context is unavailable", () => {
    installFakeOffscreenCanvas(true);
    const cache = createVenueStaticCache();
    const state = createLevel(DEFAULT_SETUP);
    const { ctx, drawn } = recorder();

    drawVenue(ctx, state, null, [], { scale: 1, cache });
    expect(drawn.filter((d) => d.name === "drawImage")).toHaveLength(0);
    expect(texts(drawn, "ARRANGE")).toHaveLength(1);
  });

  it("falls back to HTMLCanvasElement when OffscreenCanvas is absent and document is available", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    const createdCanvases: { width: number; height: number }[] = [];
    vi.stubGlobal("document", {
      createElement(tag: string) {
        if (tag !== "canvas") return null;
        const rec = recorder();
        const canvas = {
          width: 0,
          height: 0,
          getContext(kind: string) {
            return kind === "2d" ? rec.ctx : null;
          },
        };
        createdCanvases.push(canvas);
        return canvas;
      },
    });
    const cache = createVenueStaticCache();
    const state = createLevel(DEFAULT_SETUP);
    const { ctx, drawn } = recorder();

    drawVenue(ctx, state, null, [], { scale: 1, cache });
    expect(createdCanvases).toHaveLength(2);
    expect(drawn.filter((d) => d.name === "drawImage")).toHaveLength(2);
  });
});

describe("deterministic visual polish under normal and calm motion", () => {
  it("animates rain deterministically with state.time and holds static streaks under calm motion", () => {
    const base = createLevel(SEED_12345);
    const shower = base.seeded.find((e) => e.id === "shower");
    const t1 = (shower?.at ?? 0) + 0.2;
    const t2 = (shower?.at ?? 0) + 0.45;

    const rainMoves = (time: number, calmMotion: boolean) => {
      const { ctx, drawn } = recorder();
      drawVenue(ctx, { ...base, time }, null, [], {
        calmMotion,
        cache: createVenueStaticCache(),
      });
      return drawn
        .filter(
          (d) =>
            d.name === "moveTo" && d.strokeStyle === "rgba(148, 163, 184, 0.6)"
        )
        .map((d) => d.args);
    };

    const normalA = rainMoves(t1, false);
    const normalARepeat = rainMoves(t1, false);
    const normalB = rainMoves(t2, false);
    expect(normalA.length).toBeGreaterThan(0);
    expect(normalA).toEqual(normalARepeat);
    expect(normalA).not.toEqual(normalB);

    const calmA = rainMoves(t1, true);
    const calmB = rainMoves(t2, true);
    expect(calmA.length).toBeGreaterThan(0);
    expect(calmA).toEqual(calmB);
  });

  it("applies walk bob while moving in normal mode, disables bob in calm mode, and renders carry arms", () => {
    const base = createLevel(DEFAULT_SETUP);
    const startState: GameState = {
      ...base,
      tick: 1,
      time: 1.0,
      players: {
        ...base.players,
        fred: { ...base.players.fred, x: 10.0, y: 5.0, holding: null },
      },
    };
    const movedState: GameState = {
      ...startState,
      tick: 2,
      time: 1.1,
      players: {
        ...startState.players,
        fred: {
          ...startState.players.fred,
          x: 10.25,
          y: 5.0,
          facingX: 1,
          facingY: 0,
          holding: { kind: "roses", madeBy: null },
        },
      },
    };

    const normalCache = createVenueStaticCache();
    drawVenue(recorder().ctx, startState, "fred", [], {
      calmMotion: false,
      cache: normalCache,
    });
    const normalMoved = recorder();
    drawVenue(normalMoved.ctx, movedState, "fred", [], {
      calmMotion: false,
      cache: normalCache,
    });
    const normalFredLabel = texts(normalMoved.drawn, "F")[0];
    const expectedBob = Math.sin(1.1 * 14) * 2;
    expect(normalFredLabel.args[2]).toBeCloseTo(
      5.0 * TILE + expectedBob + 0.5,
      4
    );
    // Carry posture draws two arm strokes in fred's edge color.
    const carryArmLines = normalMoved.drawn.filter(
      (d) =>
        d.name === "lineTo" &&
        d.strokeStyle === "#94a3b8" &&
        d.lineWidth === 2.5
    );
    expect(carryArmLines).toHaveLength(2);

    const calmCache = createVenueStaticCache();
    drawVenue(recorder().ctx, startState, "fred", [], {
      calmMotion: true,
      cache: calmCache,
    });
    const calmMoved = recorder();
    drawVenue(calmMoved.ctx, movedState, "fred", [], {
      calmMotion: true,
      cache: calmCache,
    });
    const calmFredLabel = texts(calmMoved.drawn, "F")[0];
    expect(calmFredLabel.args[2]).toBeCloseTo(5.0 * TILE + 0.5, 4);
    const calmCarryArms = calmMoved.drawn.filter(
      (d) =>
        d.name === "lineTo" &&
        d.strokeStyle === "#94a3b8" &&
        d.lineWidth === 2.5
    );
    expect(calmCarryArms).toHaveLength(2);
  });

  it("pulses the grill burn warning in normal mode and holds a steady outline under calm motion", () => {
    const base = createLevel(DEFAULT_SETUP);
    const nearBurn = (BURN_SECONDS - COOK_SECONDS) * 0.8;
    const makeGrillState = (time: number): GameState => ({
      ...base,
      time,
      stations: base.stations.map((s) =>
        s.kind === "grill"
          ? {
              ...s,
              item: { kind: "hotdogs" as const, madeBy: "fred" as const },
              progress: nearBurn,
            }
          : s
      ),
    });

    const burnStrokes = (time: number, calmMotion: boolean) => {
      const { ctx, drawn } = recorder();
      drawVenue(ctx, makeGrillState(time), null, [], {
        calmMotion,
        cache: createVenueStaticCache(),
      });
      return drawn.filter(
        (d) => d.name === "strokeRect" && d.strokeStyle === "#ef4444"
      );
    };

    const pulseA = burnStrokes(1.0, false);
    const pulseB = burnStrokes(1.2, false);
    expect(pulseA.length).toBeGreaterThan(0);
    expect(pulseA[0].lineWidth).not.toBeCloseTo(pulseB[0].lineWidth, 3);

    const calmA = burnStrokes(1.0, true);
    const calmB = burnStrokes(1.2, true);
    expect(calmA.length).toBeGreaterThan(0);
    expect(calmA[0].lineWidth).toBe(2.5);
    expect(calmB[0].lineWidth).toBe(2.5);
  });
});
