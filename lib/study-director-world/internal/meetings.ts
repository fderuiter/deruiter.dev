import { clamp } from "@/lib/game-utils";
import { applyEffects, getEvent, inbox } from "@/lib/study-director";
import {
  OVERTIME_ENERGY_FACTOR,
  actionCost,
  lateMinutes,
  spend,
} from "./clock";
import { applyOfficeEffects } from "./goodwill";
import { budgetLine, channelFor, markRaised, messagesFrom } from "./channels";
import { dialogueLines } from "./dialogue";
import { adjustTrust, observe, personState, placePeople } from "./team";
import { CRO_FLOOR, roomAt } from "./floor";
import { keepRecent } from "./history";
import { excuseAway } from "./rhythm";
import {
  HARD_STOP,
  type Meeting,
  type MeetingReport,
  type WorldMap,
  type WorldResult,
  type WorldState,
} from "../types";

/** Workload a meeting adds to each attendee: the hour has to come from somewhere. */
const MEETING_LOAD = 2;
/** Minutes a meeting or sponsor call takes. */
export const MEETING_MINUTES = 45;

/** Sponsor messages waiting for a call. */
export function sponsorAgenda(world: WorldState) {
  return inbox(world.study).filter(
    (e) => channelFor(world, e).kind === "phone" && /Sponsor/.test(e.from)
  );
}

/**
 * Opens a meeting in the conference room. The player must be in the room;
 * attendees must be on the floor today, and they take their seats at the
 * table until the meeting ends. Nothing is spent until it ends.
 */
export function startMeeting(
  world: WorldState,
  kind: Meeting["kind"],
  attendees: readonly string[],
  map: WorldMap = CRO_FLOOR
): WorldResult<{ meeting: Meeting }> {
  if (world.study.status !== "running")
    return { ok: false, reason: "study-complete" };
  if (world.meeting) return { ok: false, reason: "unknown-action" };
  if (roomAt(map, world.player.x, world.player.y)?.id !== "conference")
    return { ok: false, reason: "unreachable" };
  const actionKind = kind === "sponsor" ? "sponsorCall" : "meeting";
  const check = spend(world, actionKind);
  if (!check.ok) return { ok: false, reason: check.reason };
  const present = new Set(placePeople(world, map).map((p) => p.memberId));
  const seated = attendees.filter(
    (id, i) => present.has(id) && attendees.indexOf(id) === i
  );
  if (kind === "team" && seated.length === 0)
    return { ok: false, reason: "unknown-action" };
  const meeting: Meeting = {
    kind,
    attendees: seated,
    startedAt: world.minute,
    logStart: world.study.log.length,
  };
  return { ok: true, meeting, world: { ...world, meeting } };
}

/**
 * Fallback billing when an active meeting can no longer pay its full adjourn
 * cost (for example, after in-room walking pushed the clock into overtime or
 * `HARD_STOP`, or when hydrating a legacy save with an unaffordable meeting).
 * Caps charged minutes to remaining time before `HARD_STOP` and energy to
 * what the player still has so adjourning never traps the player.
 */
function adjournCost(
  world: WorldState,
  kind: "meeting" | "sponsorCall"
): WorldState {
  const base = actionCost(kind);
  const minutes = clamp(HARD_STOP - world.minute, 0, base.minutes);
  const end = world.minute + minutes;
  const late = lateMinutes(world.minute, end);
  const share = minutes > 0 ? late / minutes : 0;
  const requiredEnergy = Math.round(
    base.energy * (1 + share * (OVERTIME_ENERGY_FACTOR - 1))
  );
  const energy = clamp(world.energy, 0, requiredEnergy);
  return {
    ...world,
    minute: end,
    energy: clamp(world.energy - energy, 0, 100),
    focus: clamp(world.focus - base.focus, 0, 100),
    overtime: world.overtime + late,
  };
}

/**
 * Ends the meeting and reports what it cost against what it changed. It
 * takes forty-five minutes of the player's day and of every attendee's, and
 * adds a little to each attendee's workload. In a team meeting people say in
 * the room what they would say in private, if they trust you enough; their
 * messages come up to be answered; and anyone overloaded feels heard. A
 * sponsor call counts the decisions made on it and warms the sponsor if
 * anything was settled. A meeting that changed nothing says so.
 */
export function endMeeting(
  world: WorldState
): WorldResult<{ report: MeetingReport }> {
  const meeting = world.meeting;
  if (!meeting) return { ok: false, reason: "unknown-action" };
  if (world.study.status !== "running")
    return { ok: false, reason: "study-complete" };
  const kind = meeting.kind === "sponsor" ? "sponsorCall" : "meeting";
  const cleared: WorldState = { ...world, meeting: null };
  const spent = spend(cleared, kind);
  let next = spent.ok ? spent.world : adjournCost(cleared, kind);
  const changes: string[] = [];
  const raised: string[] = [];
  const names = meeting.attendees.map(
    (id) => next.study.team.find((m) => m.id === id)?.name ?? id
  );

  if (meeting.kind === "team") {
    for (const id of meeting.attendees) {
      const person = personState(world, id);
      if (!person) continue;
      for (const line of dialogueLines(world, id)) {
        if (!line.fact || line.kind !== "warning") continue;
        if (next.known.includes(line.fact.id)) continue;
        next = observe(next, line.fact);
        changes.push(`${person.name}: ${line.fact.text}`);
      }
      for (const event of messagesFrom(world, id)) {
        next = markRaised(next, event.id);
        raised.push(event.id);
        changes.push(`${person.name} raised "${event.subject}"`);
      }
      if (person.mood === "overloaded") {
        const heard = adjustTrust(next, id, "heard");
        next = heard.world;
        if (heard.delta > 0) changes.push(`${person.name} felt heard`);
      }
    }
  }
  const settled = world.study.log
    .slice(meeting.logStart)
    .filter((r) => getEvent(r.eventId));
  for (const r of settled) changes.push(`Decided in the room: ${r.label}`);
  if (meeting.kind === "sponsor" && settled.length > 0) {
    next = {
      ...next,
      study: applyOfficeEffects(next.study, { meters: { client: 2 } }),
    };
    changes.push("The sponsor appreciated hearing it from you directly");
  }

  if (meeting.attendees.length > 0)
    next = {
      ...next,
      study: applyEffects(next.study, {
        workload: meeting.attendees.map((memberId) => ({
          memberId,
          delta: MEETING_LOAD,
        })),
      }),
    };

  const people = meeting.attendees.length + 1;
  const verdict =
    changes.length === 0
      ? "Could have been an email."
      : changes.length >= 3
        ? "Worth the hour."
        : "Some of it was useful.";
  // What the room's decisions cost is said with them (#2344), after the
  // verdict, since a price is not something the meeting changed.
  const priced = budgetLine(
    settled.reduce((sum, r) => sum + (r.effects.spend ?? 0), 0),
    next.study
  );
  const report: MeetingReport = {
    kind: meeting.kind,
    day: world.study.day,
    minutes: MEETING_MINUTES,
    personMinutes: MEETING_MINUTES * people,
    attendees: names,
    changes: priced ? [...changes, priced] : changes,
    raised,
    verdict,
  };
  return {
    ok: true,
    // What came up while the meeting ran is excused (#2189).
    world: excuseAway({
      ...next,
      meetingHistory: keepRecent([...(next.meetingHistory ?? []), report]),
    }),
    report,
  };
}
