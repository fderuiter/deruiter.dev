// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
  createFloorAnimState,
  drawConveyor,
  spawnFloorParticles,
} from "@/components/clinical-trial-chaos/conveyor-canvas";
import {
  createInitialAuditorState,
  getStationsForPhase,
  OFFICES,
  OUTFITS,
  type ClinicalSubject,
} from "@/lib/clinical-trial-chaos";

const makeCtx = () =>
  document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;

const SAMPLE_SUBJECTS: ClinicalSubject[] = [
  {
    id: "subj-1",
    subjectLabel: "SUBJ-1001",
    studySite: "SITE-01",
    status: "queued",
    createdAt: 1000,
    maxTime: 30,
    timeRemaining: 24,
    isSAE: false,
    observations: [
      {
        id: "obs-1",
        field: "VS_SYSBP",
        rawValue: "120",
        currentValue: "120",
        destination: "VS",
        isResolved: true,
      },
    ],
  },
];

describe("Clinical Trial Chaos conveyor canvas upgrades", () => {
  const stations = getStationsForPhase(1, "campaign");
  const auditor = createInitialAuditorState();
  const office = OFFICES[0];
  const outfit = OUTFITS[0];

  it("caches compact-office backdrop instead of drawing a bare rectangle", () => {
    const ctx = makeCtx();
    const anim = createFloorAnimState();

    drawConveyor(ctx, 330, 127, auditor, SAMPLE_SUBJECTS, {
      selectedSubjectId: "subj-1",
      officeId: office.id,
      floorColor: office.floorColor,
      outfit,
      stations,
      acceptingDomains: ["VS"],
      beltOffset: 12,
      now: 1000,
      calm: false,
      anim,
      pixelRatio: 1,
    });

    expect(anim.layers.has("compact-office")).toBe(true);
    const cachedCanvas = anim.layers.get("compact-office")?.canvas;
    expect(cachedCanvas?.width).toBe(330);
    expect(cachedCanvas?.height).toBe(127);

    // Second frame with identical office key reuses the cached offscreen bitmap.
    drawConveyor(ctx, 330, 127, auditor, SAMPLE_SUBJECTS, {
      selectedSubjectId: "subj-1",
      officeId: office.id,
      floorColor: office.floorColor,
      outfit,
      stations,
      acceptingDomains: ["VS"],
      beltOffset: 16,
      now: 1016,
      calm: false,
      anim,
      pixelRatio: 1,
    });
    expect(anim.layers.get("compact-office")?.canvas).toBe(cachedCanvas);
  });

  it("caches static player base and draws dynamic stamping/typing arm overlay", () => {
    const ctx = makeCtx();
    const anim = createFloorAnimState();
    const strokeSpy = vi.spyOn(ctx, "stroke");

    // Typing frame
    anim.typingUntil = 2000;
    drawConveyor(ctx, 760, 260, auditor, SAMPLE_SUBJECTS, {
      selectedSubjectId: "subj-1",
      officeId: office.id,
      floorColor: office.floorColor,
      outfit,
      stations,
      acceptingDomains: ["VS"],
      beltOffset: 10,
      now: 1200,
      calm: false,
      anim,
      pixelRatio: 1,
    });
    expect(anim.layers.has("player")).toBe(true);
    const playerBaseCanvas = anim.layers.get("player")?.canvas;
    expect(strokeSpy).toHaveBeenCalled();

    // Stamping frame reuses the exact same cached player body layer
    anim.stampUntil = 1600;
    drawConveyor(ctx, 760, 260, auditor, SAMPLE_SUBJECTS, {
      selectedSubjectId: "subj-1",
      officeId: office.id,
      floorColor: office.floorColor,
      outfit,
      stations,
      acceptingDomains: ["VS"],
      beltOffset: 14,
      now: 1300,
      calm: false,
      anim,
      pixelRatio: 1,
    });
    expect(anim.layers.get("player")?.canvas).toBe(playerBaseCanvas);
  });

  it("spawns deterministic pooled particles, recycles them, and suppresses them under reduced motion", () => {
    const randomSpy = vi.spyOn(Math, "random");
    const animA = createFloorAnimState();
    const animB = createFloorAnimState();

    spawnFloorParticles(animA, "chute", 240, 150, "#10b981", false);
    spawnFloorParticles(animB, "chute", 240, 150, "#10b981", false);

    expect(randomSpy).not.toHaveBeenCalled();
    expect(animA.particles.length).toBeGreaterThan(0);
    expect(animA.particles).toEqual(animB.particles);

    const firstRef = animA.particles[0];
    const ctx = makeCtx();
    // Advance frames so particles decay and return to ObjectPool.
    let now = 1000;
    for (let i = 0; i < 40; i++) {
      now += 60;
      drawConveyor(ctx, 760, 260, auditor, SAMPLE_SUBJECTS, {
        selectedSubjectId: "subj-1",
        officeId: office.id,
        floorColor: office.floorColor,
        outfit,
        stations,
        acceptingDomains: ["VS"],
        beltOffset: i * 4,
        now,
        calm: false,
        anim: animA,
        pixelRatio: 1,
      });
    }
    expect(animA.particles.length).toBe(0);
    expect(animA.particlePool.getActiveCount()).toBe(0);

    // Next burst recycles objects from the pool without allocating new ones.
    const capBefore = animA.particlePool.getCapacity();
    spawnFloorParticles(animA, "stamp", 120, 140, "#f59e0b", false);
    expect(animA.particlePool.getCapacity()).toBe(capBefore);
    expect(animA.particles).toContain(firstRef);

    // Reduced motion suppresses spawning and clears active particles.
    const calmAnim = createFloorAnimState();
    spawnFloorParticles(calmAnim, "stamp", 120, 140, "#f59e0b", true);
    expect(calmAnim.particles.length).toBe(0);

    randomSpy.mockRestore();
  });
});
