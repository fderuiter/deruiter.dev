import { createStore, type StoreApi } from "zustand/vanilla";
import {
  DEFAULT_SHIFT_CONFIG,
  EVENT_CAPTIONS,
  LOOK_PRESETS,
  SCENARIO_LIMITS,
  aimLook,
  applyAction,
  createLook,
  createShift,
  createWeek,
  describeOrder,
  getDilemma,
  getDilemmaOption,
  offerDilemma,
  getHeadsetLine,
  getKdsBand,
  getManagerLine,
  getOrderAge,
  getRushCaption,
  getRushWindows,
  getWeekDay,
  getWeekDayConfig,
  isShiftOver,
  recordWeekDay,
  stepLook,
  stepShift,
  type DilemmaId,
  type DilemmaSpeaker,
  type LookInput,
  type LookPreset,
  type LookState,
  type ShiftAction,
  type ShiftConfig,
  type ShiftEvent,
  type ShiftLogEntry,
  type ShiftState,
  type WeekState,
  type WeekdayId,
} from "@/lib/patty-drive-thru";

/** Who a caption comes from, which sets its style and audio channel. */
export type CaptionSpeaker = "headset" | "manager" | "coworker" | "booth";

interface BoothCaption {
  /** Increments with every caption, so the same text can show twice. */
  readonly id: number;
  readonly speaker: CaptionSpeaker;
  readonly text: string;
  /** Shift time when the caption appeared. */
  readonly at: number;
}

type BoothPhase = "intro" | "shift" | "ended";

export interface BoothState {
  readonly phase: BoothPhase;
  readonly shift: ShiftState;
  readonly look: LookState;
  /** True while the register is zoomed in and has the keyboard. */
  readonly registerOpen: boolean;
  /** True while the shift is paused by the player or the Setup Wizard. */
  readonly paused: boolean;
  readonly caption: BoothCaption | null;
  /** The latest screen-reader announcement. */
  readonly announcement: string;
  /** Increments on every manager yell, for the cabinet's loud moment. */
  readonly yells: number;
  /** Order ids already announced as late, so each is announced once. */
  readonly lateAnnounced: readonly number[];
  /** Every event of this shift with its time, newest last, for the export. */
  readonly log: readonly ShiftLogEntry[];
  /**
   * The week being worked (#2086), or null for a single shift. A finished
   * day is added to it the moment the shift ends.
   */
  readonly week: WeekState | null;
}

/** The most events one shift keeps; a shift makes a few hundred at most. */
const LOG_LIMIT = 2000;

export interface BoothActions {
  /** Starts a fresh shift from the diary intro or the end screen. */
  clockIn: (config?: Partial<ShiftConfig>) => void;
  /**
   * Clocks in for the next day of a week (#2086): a new week from `seed`, or
   * the week given, such as one loaded from a save. With neither, the week
   * already under way.
   */
  clockInWeek: (start?: {
    seed?: string;
    week?: WeekState;
    /** Seconds to answer a dilemma (#2087); kept for the rest of the week. */
    dilemmaWindowSec?: number;
  }) => void;
  /**
   * Clocks in to a one-off practice shift, for the guided tutorial (#3451).
   * Unlike `clockIn` it leaves the config the next real shift uses alone.
   */
  clockInPractice: (config: Partial<ShiftConfig>) => void;
  /** Goes back to the diary intro. */
  backToIntro: () => void;
  /** Advances the shift clock. */
  tick: (dtSec: number) => void;
  /** Applies one player action. */
  act: (action: ShiftAction) => void;
  /** Puts a dilemma to the player now, for the guided tutorial (#3451). */
  offerDilemma: (dilemmaId: DilemmaId) => void;
  /** Advances the head with the input gathered since the last frame. */
  moveHead: (input: LookInput, dtSec: number) => void;
  /** Points the head at a preset. */
  aim: (preset: LookPreset) => void;
  /** Zooms into the register, or back out to the booth. */
  setRegisterOpen: (open: boolean) => void;
  /** Pauses or resumes shift actions while timers are frozen. */
  setPaused: (paused: boolean) => void;
  /** Listens for every one-shot shift event; returns an unsubscribe. */
  onEvents: (listener: (events: readonly ShiftEvent[]) => void) => () => void;
}

export type BoothStore = StoreApi<BoothState & BoothActions>;

const CAPTION_PRIORITY: Partial<Record<ShiftEvent["type"], number>> = {
  "dilemma-offered": 7,
  "manager-yell": 6,
  "order-expired": 5,
  "rush-started": 5,
  "dilemma-resolved": 5,
  locked: 4,
  "drink-dropped": 4,
  "wrong-entry": 3,
  "coworker-ready": 3,
  "order-arrived": 2,
  bumped: 1,
  "drink-reentered": 1,
  wiped: 1,
};

/** Whose voice a dilemma comes in, as a caption speaker (#2087). */
const DILEMMA_SPEAKER: Record<DilemmaSpeaker, CaptionSpeaker> = {
  manager: "manager",
  coworker: "coworker",
  customer: "headset",
};

/** The keys that answer a dilemma, first option then second (#2087). */
export const DILEMMA_KEYS = ["Q", "E"] as const;

function captionFor(
  event: ShiftEvent,
  shift: ShiftState,
  day: WeekdayId | null = null
): { speaker: CaptionSpeaker; text: string } | null {
  switch (event.type) {
    case "order-arrived":
      return {
        speaker: "headset",
        text: getHeadsetLine(shift.config.seed, event.orderId),
      };
    case "manager-yell":
      return {
        speaker: "manager",
        text: getManagerLine(shift.config.seed, shift.tallies.yells),
      };
    case "order-expired":
      return { speaker: "booth", text: EVENT_CAPTIONS.orderExpired };
    case "locked":
      return { speaker: "booth", text: EVENT_CAPTIONS.locked };
    case "drink-dropped":
      return { speaker: "booth", text: EVENT_CAPTIONS.drinkDropped };
    case "drink-reentered":
      return { speaker: "booth", text: EVENT_CAPTIONS.drinkReentered };
    case "coworker-ready":
      // The line already names the speaker, so it shows without a label
      // (#1938).
      return { speaker: "booth", text: EVENT_CAPTIONS.coworkerReady };
    case "wrong-entry":
      return {
        speaker: "booth",
        text:
          event.nodeId === "bump"
            ? EVENT_CAPTIONS.notReady
            : EVENT_CAPTIONS.wrongEntry,
      };
    case "bumped":
      return {
        speaker: "booth",
        text:
          event.band === "red"
            ? EVENT_CAPTIONS.bumpedLate
            : EVENT_CAPTIONS.bumped,
      };
    case "wiped":
      return { speaker: "booth", text: EVENT_CAPTIONS.wiped };
    case "rush-started":
      return {
        speaker: "manager",
        text: getRushCaption(getRushWindows(shift.config), event.rush, day),
      };
    case "dilemma-offered": {
      const dilemma = getDilemma(event.dilemmaId);
      return {
        speaker: DILEMMA_SPEAKER[dilemma.speaker],
        text: dilemma.prompt,
      };
    }
    case "dilemma-resolved":
      // The player's own answer needs no caption; the clock's does.
      return event.timedOut
        ? { speaker: "booth", text: EVENT_CAPTIONS.dilemmaTimedOut }
        : null;
    default:
      return null;
  }
}

/** The single most important caption among a batch of events. */
function pickCaption(
  events: readonly ShiftEvent[],
  shift: ShiftState,
  day: WeekdayId | null
): { speaker: CaptionSpeaker; text: string } | null {
  let best: ShiftEvent | null = null;
  for (const event of events) {
    const rank = CAPTION_PRIORITY[event.type] ?? 0;
    if (rank > 0 && (!best || rank >= (CAPTION_PRIORITY[best.type] ?? 0))) {
      best = event;
    }
  }
  return best ? captionFor(best, shift, day) : null;
}

/** What a screen reader hears for a batch of events. */
function announce(
  events: readonly ShiftEvent[],
  shift: ShiftState,
  day: WeekdayId | null
): string {
  const parts: string[] = [];
  for (const event of events) {
    if (event.type === "order-arrived") {
      const order = shift.orders.find((o) => o.id === event.orderId);
      if (order)
        parts.push(`New car, order ${order.id}: ${describeOrder(order)}.`);
    } else if (event.type === "shift-ended") {
      parts.push("The shift is over.");
    } else if (event.type === "dilemma-offered") {
      const dilemma = getDilemma(event.dilemmaId);
      const open = shift.dilemma;
      const seconds = open ? Math.round(open.closesAt - open.offeredAt) : 0;
      const [first, second] = dilemma.options;
      parts.push(
        `${dilemma.prompt} Press ${DILEMMA_KEYS[0]} to ${first.label.toLowerCase()}, or ${DILEMMA_KEYS[1]} to ${second.label.toLowerCase()}. ${seconds} seconds.`
      );
    } else if (event.type === "dilemma-resolved") {
      const option = getDilemmaOption(event.dilemmaId, event.optionId);
      if (option) {
        parts.push(
          event.timedOut
            ? `${EVENT_CAPTIONS.dilemmaTimedOut} ${option.label}.`
            : `You chose: ${option.label}.`
        );
      }
    } else {
      const caption = captionFor(event, shift, day);
      if (caption) parts.push(caption.text);
    }
  }
  return parts.join(" ");
}

function lateOrders(shift: ShiftState): number[] {
  return shift.orders
    .filter((order) => getKdsBand(getOrderAge(shift, order)) === "red")
    .map((order) => order.id);
}

/**
 * A config with every scenario dial, the dilemma window and any hand-built
 * orders (#2519) removed, keeping the seed and length.
 */
function withoutDials(config: Partial<ShiftConfig>): Partial<ShiftConfig> {
  const kept: Partial<ShiftConfig> = { ...config };
  delete (kept as Record<string, unknown>).dilemmaWindowSec;
  delete (kept as Record<string, unknown>).customOrders;
  for (const key of Object.keys(SCENARIO_LIMITS) as Array<
    keyof typeof SCENARIO_LIMITS
  >)
    delete (kept as Record<string, unknown>)[key];
  return kept;
}

/**
 * Creates the booth's store. The engine owns the rules; the store holds the
 * current shift, the player's head and the captions, and turns engine events
 * into captions, announcements and audio cues. Each cabinet mount gets its
 * own store, so tests and remounts never share a shift.
 */
export function createBoothStore(
  config: Partial<ShiftConfig> = DEFAULT_SHIFT_CONFIG
): BoothStore {
  const listeners = new Set<(events: readonly ShiftEvent[]) => void>();
  let captionId = 0;
  let baseConfig = config;
  // The dilemma window the week was started with (#2087).
  let weekDilemmaWindowSec: number | undefined;

  return createStore<BoothState & BoothActions>()((set, get) => {
    const absorb = (shift: ShiftState, events: readonly ShiftEvent[]) => {
      const state = get();
      // The day being worked, for its rush calls (#2139).
      const day = state.week ? (getWeekDay(state.week)?.id ?? null) : null;
      const caption = pickCaption(events, shift, day);
      let announcement = events.length > 0 ? announce(events, shift, day) : "";
      const open = new Set(shift.orders.map((o) => o.id));
      const known = state.lateAnnounced.filter((id) => open.has(id));
      const newlyLate = lateOrders(shift).filter((id) => !known.includes(id));
      if (newlyLate.length > 0) {
        announcement = [
          announcement,
          ...newlyLate.map((id) => `Order ${id} is in the red.`),
        ]
          .filter(Boolean)
          .join(" ");
      }
      const yelled = events.some((e) => e.type === "manager-yell");
      const ended = isShiftOver(shift) && !isShiftOver(state.shift);
      set({
        week:
          ended && state.week ? recordWeekDay(state.week, shift) : state.week,
        log:
          events.length > 0
            ? [
                ...state.log,
                ...events.map((event) => ({ time: shift.time, event })),
              ].slice(-LOG_LIMIT)
            : state.log,
        shift,
        phase: isShiftOver(shift) ? "ended" : state.phase,
        registerOpen: isShiftOver(shift) ? false : state.registerOpen,
        caption: caption
          ? { id: (captionId += 1), at: shift.time, ...caption }
          : state.caption,
        announcement: announcement || state.announcement,
        yells: yelled ? state.yells + 1 : state.yells,
        lateAnnounced:
          newlyLate.length > 0 || known.length !== state.lateAnnounced.length
            ? [...known, ...newlyLate]
            : state.lateAnnounced,
      });
      if (events.length > 0) {
        for (const listener of listeners) listener(events);
      }
    };

    return {
      phase: "intro",
      shift: createShift(baseConfig),
      look: createLook(),
      registerOpen: false,
      paused: false,
      caption: null,
      announcement: "",
      yells: 0,
      lateAnnounced: [],
      log: [],
      week: null,

      clockIn: (next) => {
        // A new scenario replaces the last one's dials rather than adding to them.
        if (next) baseConfig = { ...withoutDials(baseConfig), ...next };
        set({
          phase: "shift",
          week: null,
          shift: createShift(baseConfig),
          look: createLook(),
          registerOpen: false,
          paused: false,
          caption: null,
          announcement: "Clocked in. The headset is on.",
          yells: 0,
          lateAnnounced: [],
          log: [],
        });
      },

      clockInWeek: (start) => {
        const week =
          start?.week ??
          (start?.seed !== undefined ? createWeek(start.seed) : get().week) ??
          createWeek();
        if (start && "dilemmaWindowSec" in start)
          weekDilemmaWindowSec = start.dilemmaWindowSec;
        const day = getWeekDay(week);
        const dayConfig = getWeekDayConfig(
          week,
          baseConfig.durationSec ?? DEFAULT_SHIFT_CONFIG.durationSec
        );
        if (!day || !dayConfig) return;
        set({
          phase: "shift",
          week,
          shift: createShift(
            weekDilemmaWindowSec === undefined
              ? dayConfig
              : { ...dayConfig, dilemmaWindowSec: weekDilemmaWindowSec }
          ),
          look: createLook(),
          registerOpen: false,
          paused: false,
          caption: null,
          announcement: `Clocked in. ${day.label}: ${day.title}. The headset is on.`,
          yells: 0,
          lateAnnounced: [],
          log: [],
        });
      },

      clockInPractice: (practice) => {
        set({
          phase: "shift",
          week: null,
          shift: createShift(practice),
          look: createLook(),
          registerOpen: false,
          paused: false,
          caption: null,
          announcement:
            "Clocked in for a practice shift. The clock is stopped.",
          yells: 0,
          lateAnnounced: [],
          log: [],
        });
      },

      backToIntro: () =>
        set({ phase: "intro", registerOpen: false, paused: false }),

      tick: (dtSec) => {
        const state = get();
        if (state.phase !== "shift") return;
        const result = stepShift(state.shift, dtSec);
        if (result.state === state.shift) return;
        absorb(result.state, result.events);
      },

      act: (action) => {
        const state = get();
        if (state.phase !== "shift" || state.paused) return;
        const result = applyAction(state.shift, action);
        if (result.state === state.shift) return;
        if (action.type === "flagCoworker") {
          set({
            caption: {
              id: (captionId += 1),
              // Narration that names the coworker itself (#1938).
              speaker: "booth",
              text: EVENT_CAPTIONS.coworkerFlagged,
              at: state.shift.time,
            },
            announcement: EVENT_CAPTIONS.coworkerFlagged,
          });
        }
        absorb(result.state, result.events);
      },

      offerDilemma: (dilemmaId) => {
        const state = get();
        if (state.phase !== "shift") return;
        const result = offerDilemma(state.shift, dilemmaId);
        if (result.state === state.shift) return;
        absorb(result.state, result.events);
      },

      moveHead: (input, dtSec) => {
        const current = get().look;
        const next = stepLook(current, input, dtSec);
        if (
          next.yaw !== current.yaw ||
          next.pitch !== current.pitch ||
          next.targetYaw !== current.targetYaw ||
          next.targetPitch !== current.targetPitch
        ) {
          set({ look: next });
        }
      },

      aim: (preset) => set({ look: aimLook(get().look, preset) }),

      setRegisterOpen: (open) => {
        const state = get();
        if (state.registerOpen === open) return;
        set({
          registerOpen: open,
          look: aimLook(
            state.look,
            open ? LOOK_PRESETS.register : LOOK_PRESETS.counter
          ),
        });
      },

      setPaused: (paused) => {
        if (get().paused === paused) return;
        set({ paused });
      },

      onEvents: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  });
}
