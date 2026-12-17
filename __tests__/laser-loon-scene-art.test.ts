// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
  ENEMY_SILHOUETTE_TYPES,
  drawActBackdrop,
  drawEnemySilhouette,
  drawLoon,
  drawStarPath,
} from "@/components/laser-loon/scene-art";
import { ENEMY_TYPES, CAMPAIGN_ACTS } from "@/lib/laser-loon";
import type { Target } from "@/lib/laser-loon";

const ctx = () =>
  document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;

/** Records geometric canvas calls so we can verify phase & reduced-motion diffs. */
function makeRecordingCtx() {
  const ops: string[] = [];
  const base = ctx();
  const wrapped = Object.create(base) as CanvasRenderingContext2D;
  const track = (name: keyof CanvasRenderingContext2D) => {
    (wrapped as unknown as Record<string, unknown>)[name] = (
      ...args: unknown[]
    ) => {
      ops.push(
        `${String(name)}(${args
          .map((a) => (typeof a === "number" ? a.toFixed(2) : String(a)))
          .join(",")})`
      );
    };
  };
  track("translate");
  track("rotate");
  track("arc");
  track("ellipse");
  track("moveTo");
  track("lineTo");
  track("quadraticCurveTo");
  track("fillRect");
  return { c: wrapped, ops };
}

describe("Laser Loon scene art (#1597)", () => {
  it("has a silhouette for every enemy template", () => {
    for (const t of ENEMY_TYPES) {
      expect(ENEMY_SILHOUETTE_TYPES).toContain(t.type);
    }
  });

  it("draws every enemy type, frozen or not, without throwing", () => {
    const c = ctx();
    for (const type of ENEMY_SILHOUETTE_TYPES) {
      for (const frozenTimer of [0, 30]) {
        const target = {
          x: 100,
          y: 100,
          radius: 18,
          type,
          color: "#f59e0b",
          pulsePhase: 1,
          frozenTimer,
        } as Target;
        expect(() => drawEnemySilhouette(c, target)).not.toThrow();
      }
    }
  });

  it("animates all 17 enemy painters with phase and freezes under reduced motion", () => {
    expect(ENEMY_SILHOUETTE_TYPES).toHaveLength(17);
    for (const type of ENEMY_SILHOUETTE_TYPES) {
      const a = makeRecordingCtx();
      const b = makeRecordingCtx();
      const rA = makeRecordingCtx();
      const rB = makeRecordingCtx();
      const baseTarget = {
        x: 100,
        y: 100,
        radius: 20,
        type,
        color: "#f59e0b",
        frozenTimer: 0,
      };
      drawEnemySilhouette(a.c, { ...baseTarget, pulsePhase: 0.2 } as Target);
      drawEnemySilhouette(b.c, { ...baseTarget, pulsePhase: 1.7 } as Target);
      expect(a.ops).not.toEqual(b.ops);

      drawEnemySilhouette(
        rA.c,
        { ...baseTarget, pulsePhase: 0.2 } as Target,
        true
      );
      drawEnemySilhouette(
        rB.c,
        { ...baseTarget, pulsePhase: 1.7 } as Target,
        true
      );
      expect(rA.ops).toEqual(rB.ops);
    }
  });

  it("paints a backdrop for every campaign act, moving or still", () => {
    const c = ctx();
    for (const act of CAMPAIGN_ACTS) {
      for (const animate of [true, false]) {
        expect(() =>
          drawActBackdrop(c, act.backgroundTheme, 768, 420, 5000, {
            scale: 2,
            animate,
          })
        ).not.toThrow();
      }
    }
  });

  it("draws the loon with wingbeat, wake ripples, recoil, muzzle flash, and reduced-motion freeze", () => {
    expect(() => drawLoon(ctx(), "#ef4444")).not.toThrow();

    const frame1 = makeRecordingCtx();
    const frame2 = makeRecordingCtx();
    drawLoon(frame1.c, "#ef4444", { timeMs: 100, isFiring: false, recoil: 0 });
    drawLoon(frame2.c, "#ef4444", {
      timeMs: 650,
      isFiring: true,
      recoil: 0.9,
    });
    expect(frame1.ops).not.toEqual(frame2.ops);
    // Firing frame emits extra muzzle flash vertices via drawStarPath.
    expect(frame2.ops.length).toBeGreaterThan(frame1.ops.length);

    const reduced1 = makeRecordingCtx();
    const reduced2 = makeRecordingCtx();
    drawLoon(reduced1.c, "#ef4444", {
      timeMs: 100,
      isFiring: false,
      recoil: 0,
      reducedMotion: true,
    });
    drawLoon(reduced2.c, "#ef4444", {
      timeMs: 650,
      isFiring: true,
      recoil: 0.9,
      reducedMotion: true,
    });
    expect(reduced1.ops).toEqual(reduced2.ops);
  });

  it("traces a true 5-point star polygon path (10 vertices)", () => {
    const { c, ops } = makeRecordingCtx();
    drawStarPath(c, 8, 5, 0.45);
    const moveTos = ops.filter((o) => o.startsWith("moveTo("));
    const lineTos = ops.filter((o) => o.startsWith("lineTo("));
    expect(moveTos).toHaveLength(1);
    expect(lineTos).toHaveLength(9);
  });
});
