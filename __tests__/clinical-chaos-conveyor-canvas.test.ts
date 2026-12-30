// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fromAny } from "@total-typescript/shoehorn";
import {
  createFloorAnimState,
  createFolderFx,
  drawConveyor,
  resetFloorAnimState,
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
    const drawImageSpy = vi.spyOn(ctx, "drawImage");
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
    const cachedSurface = drawImageSpy.mock.calls[0]?.[0] as HTMLCanvasElement;
    expect(cachedSurface?.width).toBe(330);
    expect(cachedSurface?.height).toBe(127);

    // Second frame with identical office key reuses the cached offscreen bitmap.
    drawImageSpy.mockClear();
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
    expect(drawImageSpy.mock.calls[0]?.[0]).toBe(cachedSurface);

    // Changing DPR or office invalidates and rebuilds the cached surface.
    drawImageSpy.mockClear();
    drawConveyor(ctx, 330, 127, auditor, SAMPLE_SUBJECTS, {
      selectedSubjectId: "subj-1",
      officeId: office.id,
      floorColor: office.floorColor,
      outfit,
      stations,
      acceptingDomains: ["VS"],
      beltOffset: 20,
      now: 1032,
      calm: false,
      anim,
      pixelRatio: 2,
    });
    const rebuiltSurface = drawImageSpy.mock.calls[0]?.[0] as HTMLCanvasElement;
    expect(rebuiltSurface).not.toBe(cachedSurface);
    expect(rebuiltSurface?.width).toBe(660);
    expect(rebuiltSurface?.height).toBe(254);
  });

  it("caches static player base and draws dynamic stamping/typing arm overlay", () => {
    const ctx = makeCtx();
    const drawImageSpy = vi.spyOn(ctx, "drawImage");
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
    const playerBaseSurface = drawImageSpy.mock.calls.at(-1)?.[0];
    expect(playerBaseSurface).toBeDefined();
    expect(strokeSpy).toHaveBeenCalled();

    // Stamping frame reuses the exact same cached player body layer
    drawImageSpy.mockClear();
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
    expect(drawImageSpy.mock.calls.at(-1)?.[0]).toBe(playerBaseSurface);
  });

  it("falls back cleanly to direct drawing when offscreen contexts lack clip", () => {
    const ctx = makeCtx();
    const drawImageSpy = vi.spyOn(ctx, "drawImage");
    const fillRectSpy = vi.spyOn(ctx, "fillRect");
    const origCreateElement = document.createElement.bind(document);
    const createSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tagName: string) => {
        const el = origCreateElement(tagName);
        if (tagName === "canvas") {
          const mockCtx = { ...makeCtx(), clip: undefined };
          vi.spyOn(el as HTMLCanvasElement, "getContext").mockReturnValue(
            fromAny<CanvasRenderingContext2D, typeof mockCtx>(mockCtx)
          );
        }
        return el;
      });
    try {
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
      expect(anim.layers.size).toBe(0);
      expect(drawImageSpy).not.toHaveBeenCalled();
      expect(fillRectSpy).toHaveBeenCalled();
    } finally {
      createSpy.mockRestore();
    }
  });

  it("spawns deterministic pooled particles, recycles them, and suppresses them under reduced motion", () => {
    const randomSpy = vi.spyOn(Math, "random");
    const animA = createFloorAnimState();
    const animB = createFloorAnimState();

    spawnFloorParticles(animA, "chute", 240, 150, "#10b981", false);
    spawnFloorParticles(animB, "chute", 240, 150, "#10b981", false);

    expect(randomSpy).not.toHaveBeenCalled();
    expect(animA.particles.activeCount).toBeGreaterThan(0);

    const snapshot = (anim: ReturnType<typeof createFloorAnimState>) => {
      const list: unknown[] = [];
      anim.particles.forEachActive((p) => list.push({ ...p }));
      return list;
    };
    expect(snapshot(animA)).toEqual(snapshot(animB));

    let firstRef: unknown = null;
    animA.particles.forEachActive((p, i) => {
      if (i === 0) firstRef = p;
    });
    const ctx = makeCtx();
    // Advance frames so particles decay and return to ParticleEmitter pool.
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
    expect(animA.particles.activeCount).toBe(0);

    // Next burst recycles objects from the pool without allocating new ones.
    const capBefore = animA.particles.capacity;
    spawnFloorParticles(animA, "stamp", 120, 140, "#f59e0b", false);
    expect(animA.particles.capacity).toBe(capBefore);
    let recycled = false;
    animA.particles.forEachActive((p) => {
      if (p === firstRef) recycled = true;
    });
    expect(recycled).toBe(true);

    // Reduced motion suppresses spawning and clears active particles.
    const calmAnim = createFloorAnimState();
    spawnFloorParticles(calmAnim, "stamp", 120, 140, "#f59e0b", true);
    expect(calmAnim.particles.activeCount).toBe(0);

    randomSpy.mockRestore();
  });

  it("resets transient animation buffers while keeping cached static layers warm", () => {
    const ctx = makeCtx();
    const anim = createFloorAnimState();

    drawConveyor(ctx, 760, 260, auditor, SAMPLE_SUBJECTS, {
      selectedSubjectId: "subj-1",
      officeId: office.id,
      floorColor: office.floorColor,
      outfit,
      stations,
      acceptingDomains: ["VS"],
      beltOffset: 10,
      now: 1500,
      calm: false,
      anim,
      pixelRatio: 1,
    });
    spawnFloorParticles(anim, "chute", 240, 150, "#10b981", false);
    anim.fx.push(
      createFolderFx(
        "bounce",
        SAMPLE_SUBJECTS[0],
        stations,
        120,
        240,
        1500,
        undefined
      )
    );
    anim.chuteFlash.push({ domain: "VS", tone: "bad", until: 2200 });
    anim.stampUntil = 1900;
    anim.typingUntil = 2500;

    expect(anim.particles.activeCount).toBeGreaterThan(0);
    expect(anim.folderX.size).toBeGreaterThan(0);
    expect(anim.fx.length).toBe(1);
    expect(anim.chuteFlash.length).toBe(1);
    expect(anim.stampUntil).toBe(1900);
    expect(anim.typingUntil).toBe(2500);
    expect(anim.lastDrawAt).toBe(1500);
    const cachedLayerCount = anim.layers.size;
    expect(cachedLayerCount).toBeGreaterThan(0);
    expect(anim.layers.has("back")).toBe(true);

    resetFloorAnimState(anim);

    expect(anim.particles.activeCount).toBe(0);
    expect(anim.folderX.size).toBe(0);
    expect(anim.fx).toHaveLength(0);
    expect(anim.chuteFlash).toHaveLength(0);
    expect(anim.stampUntil).toBe(0);
    expect(anim.typingUntil).toBe(0);
    expect(anim.lastDrawAt).toBe(0);
    expect(anim.layers.size).toBe(cachedLayerCount);
    expect(anim.layers.has("back")).toBe(true);
  });

  it("caches the FDA auditor sight-cone gradient across steady frames and rebuilds on state change", () => {
    const ctx = makeCtx();
    const gradientSpy = vi.spyOn(ctx, "createLinearGradient");
    const anim = createFloorAnimState();

    // Draw 5 consecutive frames with steady suspicion, behavior, and canvas size.
    for (let i = 0; i < 5; i++) {
      drawConveyor(
        ctx,
        760,
        260,
        {
          ...auditor,
          x: 0.2 + i * 0.08,
          suspicion: 25,
          behavior: "patrolling",
        },
        SAMPLE_SUBJECTS,
        {
          selectedSubjectId: "subj-1",
          officeId: office.id,
          floorColor: office.floorColor,
          outfit,
          stations,
          acceptingDomains: ["VS"],
          beltOffset: i * 4,
          now: 1000 + i * 16,
          calm: false,
          anim,
          pixelRatio: 1,
        }
      );
    }
    expect(gradientSpy).toHaveBeenCalledTimes(1);

    // Changing auditor behavior/suspicion invalidates and rebuilds the cached gradient once.
    drawConveyor(
      ctx,
      760,
      260,
      {
        ...auditor,
        x: 0.5,
        suspicion: 75,
        behavior: "suspicious",
      },
      SAMPLE_SUBJECTS,
      {
        selectedSubjectId: "subj-1",
        officeId: office.id,
        floorColor: office.floorColor,
        outfit,
        stations,
        acceptingDomains: ["VS"],
        beltOffset: 24,
        now: 1100,
        calm: false,
        anim,
        pixelRatio: 1,
      }
    );
    expect(gradientSpy).toHaveBeenCalledTimes(2);

    // Subsequent frame with the new steady state reuses the rebuilt gradient.
    drawConveyor(
      ctx,
      760,
      260,
      {
        ...auditor,
        x: 0.55,
        suspicion: 75,
        behavior: "suspicious",
      },
      SAMPLE_SUBJECTS,
      {
        selectedSubjectId: "subj-1",
        officeId: office.id,
        floorColor: office.floorColor,
        outfit,
        stations,
        acceptingDomains: ["VS"],
        beltOffset: 28,
        now: 1116,
        calm: false,
        anim,
        pixelRatio: 1,
      }
    );
    expect(gradientSpy).toHaveBeenCalledTimes(2);

    gradientSpy.mockRestore();
  });
});
