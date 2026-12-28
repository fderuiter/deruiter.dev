import type { FieldManualData } from "./types";
import { manualControlsFromActions } from "../input";
import { DUCK_ACTIONS } from "@/lib/working-with-duck/presets";

export const WORKING_WITH_DUCK_MANUAL: FieldManualData = {
  id: "working-with-duck",
  title: "Working With Duck",
  subtitle: "Pet Simulation & Multitasking Arcade",
  genre: "Pet Simulation",
  badge: "Pet AI Arcade",
  route: "/arcade/working-with-duck",
  storageKey: "working_with_duck_high_score",
  accentColor: "from-amber-500/20 via-amber-500/5 to-transparent",
  badgeBg: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  objective:
    "Balance writing production code against looking after Duck, a puppy with his own plans. Ship the work before he runs out of patience.",
  quickSummary:
    "Toss toys to divert Duck from power cables, command training tricks (Q-W-E-R), push active coding commits (Space), rub his belly when he flops (C), let him nap in his bed (N), jump hurdles in the Dog Park (G), and wash him in the Bathtub when muddy (B).",
  controls: [
    // The key column comes from the game's action map (#2356), so the
    // manual names the keys the game binds.
    ...manualControlsFromActions(DUCK_ACTIONS, [
      {
        group: "work",
        action: "Active Code Burst",
        description:
          "In the office, press Spacebar (Focus Work Sprint) for a burst of work, scaled by the Good Boy multiplier. You cannot work with Duck in your arms or while he has an emergency.",
        alsoKey: "Desk Click",
      },
      {
        group: "tricks",
        action: "Training Tricks",
        description:
          "In the office, press Q (Sit), W (High Five), E (Drop It), or R (Spin). Sit settles the zoomies and sends squirrels off, and Drop It saves whatever he is chewing. Tapping Duck calls whichever of the two he needs.",
      },
      {
        group: "toys",
        action: "Toss Toys & Treats",
        description:
          "Press 1 (Tennis Ball), 2 (Kong Chew), 3 (Squeaky Toy), or 4 (Treat). A Kong or the squeaky toy pulls Duck off a prop. A treat buys the ball back, but a full Duck will not work for one, and neither a ball nor a treat settles an emergency.",
      },
      {
        group: "door",
        action: "Answer the Door",
        description:
          "When a delivery knocks at the back door, press D, click the door, or use the Get the package button to bring it in before it is gone.",
        alsoKey: "Door Click",
      },
      {
        group: "care",
        action: "Take Care of Duck",
        description:
          "Press C to see to whatever needs your hands: a belly rub when he flops, a puddle to mop, or a low bowl to fill. Press N, click his bed or carry him there for a nap once he is calm; work goes on while he sleeps.",
        alsoKey: "Click",
      },
      {
        group: "bath",
        action: "Bathtub Wash & Rinse",
        description:
          "When Duck is muddy, press B or carry him to the tub. Rub him or hold Space to lather, then press Space or V to rinse, and Space again to finish.",
      },
      {
        group: "park",
        action: "Agility Jump & Whistle",
        description:
          "Press G to visit. Space throws the ball, then jumps hurdles in either direction. Steer Duck around the mud with the mouse, W or the arrow keys on his way back, or press T to whistle him straight home: quicker, but he will not dodge anything.",
      },
      {
        group: "pause",
        action: "Pause / Resume",
        description:
          "Press P (or Escape when no dialog is open) to pause and resume the sprint clock.",
      },
    ]),
  ],
  rules: [
    {
      title: "What Duck Gets Up To",
      detail:
        "Duck wanders, chews, flops for a belly rub, sniffs for the door, gets the zoomies and naps. An emergency (potty, chewing or zoomies) stops your work and costs Good Boy until you answer it. Picking him up does not end one: he holds on a little longer in your arms, then carries on when you put him down.",
      badge: "Behaviour",
    },
    {
      title: "Hazard Interception",
      detail:
        "If Duck finishes chewing a prop you lose 25 Good Boy and that star. Call Drop It (E), drop a Kong (2), squeak a toy (3) or carry him away from it.",
      badge: "Hazard Penalty",
    },
    {
      title: "Food, Water & the Door",
      detail:
        "Duck visits his bowls by himself. Once one is empty and he wants it, Good Boy drains until you fill it. Drinking fills his bladder, and a trip to the Back Door only pays when he needed to go.",
      badge: "Care",
    },
    {
      title: "Score and Par",
      detail:
        "Every unit of work shipped pays the same points, whether it ticks in on its own or comes from a coding burst, scaled by the Good Boy multiplier. Tricks, saves and bath time add to that. Each sprint has a par time, and every second you ship under it earns a speed bonus, so a fast, calm sprint beats a slow one. The result card compares your score with your best on that same sprint.",
      badge: "Scoring",
    },
    {
      title: "5-Sprint Campaign & Accessories",
      detail:
        "Progress across 5 story-driven sprints to unlock wearable cosmetics: Adidas Bucket Hat, Blue Vet Cone (available right away for post-neuter recovery shenanigans), Tech CEO Bowtie, Adventure Bandana, and Yellow Mud Boots.",
      badge: "Wardrobe Unlocks",
    },
    {
      title: "Sprint Twists",
      detail:
        "Sprints 2 to 5 each add one twist, named on the opening banner. Sprint 2, Cable Alert: every few seconds Duck goes for the power cable, so answer with Drop It (E) or a Kong (2). Sprint 3, Window Watch: squirrels visit the window; call Sit (Q) while one is there for 400 points, or Duck barks, winds up and loses Good Boy. Sprint 4, Mud Storm: storms muddy Duck, and muddy paws halve your coding bursts until a bath. Sprint 5, Launch Standup: 20 seconds in, Excitement climbs faster for 15 seconds; get through it with no zoomies, chews or potty runs for a 1,500 bonus.",
      badge: "Campaign",
    },
    {
      title: "Endless Quarters",
      detail:
        "Endless mode runs in quarters. Every 120 work units a new quarter starts (Q1, Q2, Q3...): the meters fill faster, impulses come sooner, and one hazard joins for the rest of the run. Q2 brings more frequent surprises, Q3 tracks mud in after every potty trip (a muddy Duck slows work until bathed), and Q4 sets Duck chewing faster, power cable first. The run ends at a time-out and scores 1,000 per quarter survived plus the work done, with its own endless best.",
      badge: "Endless",
    },
    {
      title: "Puppy Hiccups",
      detail:
        "From sprint 2, and in endless mode, Duck can catch the hiccups for four seconds. A trick called mid-hic slips and breaks the combo; call it in the gap between hics and it lands as normal.",
      badge: "Surprise",
    },
    {
      title: "Polaroid Scrapbook",
      detail:
        "Capturing milestone moments unlocks 10 high-resolution real photos in your persistent scrapbook.",
      badge: "Collectibles",
    },
  ],
  proTips: [
    "Use 'Drop It!' (E) as soon as Duck targets a hazard to save items without switching toys.",
    "Equip the Blue Vet Cone right away if cables keep getting chewed: the plastic rim blocks chews with a *CLONK!* and widens bone-scooping at the Dog Park.",
    "Wear Yellow Mud Boots to provide complete mud puddle immunity at the Dog Park.",
    "Equip the Tech CEO Bowtie for an extra 0.2x speed boost during active sprint crunch periods.",
  ],
  lore: {
    title: "A Puppy in a State Machine",
    story:
      "Duck runs on a finite state machine that steps 60 times a second. His meters decide which state comes next, a seeded random generator decides which prop looks tastiest, and the room, the park and the bath are drawn on a 2D canvas. The rules are a pure function of the last frame, so the same seed and the same moves always play out the same way.",
    realWorldTech: [
      "Finite State Machines",
      "Seeded Random Generators",
      "Web Audio API Synths",
      "Canvas 2D",
    ],
  },
};
