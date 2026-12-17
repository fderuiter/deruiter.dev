/**
 * Shared procedural Canvas 2D particle renderer for Working With Duck.
 *
 * Renders distinct vector glyphs for all nine `Particle["shape"]` variants
 * (`heart`, `circle`, `sweat`, `star`, `spark`, `bone`, `bubble`, `mud`,
 * `water`) across the Office, Dog Park, and Bathtub scenes without external
 * assets.
 */
import { clamp, gameFont } from "@/lib/game-utils";
import type { Particle } from "@/lib/working-with-duck-engine";

type Ctx = CanvasRenderingContext2D;

/** Engine colours that fall outside the arcade palette, mapped at draw time. */
const TONE_MAP: Record<string, string> = {
  "#a855f7": "#fbbf24",
  "#c084fc": "#cbd5e1",
};

/** The engine marks snores as purple star particles; they draw as a "z". */
const SNORE_COLOR = "#c084fc";

function tone(color: string): string {
  return TONE_MAP[color.toLowerCase()] ?? color;
}

/** Draws a procedural vector heart centred at `(x, y)`. */
export function drawHeartGlyph(
  ctx: Ctx,
  x: number,
  y: number,
  size: number
): void {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.8);
  ctx.bezierCurveTo(
    x - s * 1.4,
    y - s * 0.2,
    x - s * 0.6,
    y - s * 1.3,
    x,
    y - s * 0.45
  );
  ctx.bezierCurveTo(
    x + s * 0.6,
    y - s * 1.3,
    x + s * 1.4,
    y - s * 0.2,
    x,
    y + s * 0.8
  );
  ctx.fill();
}

/** Draws a procedural translucent soap bubble with rim and highlight. */
export function drawBubbleGlyph(
  ctx: Ctx,
  x: number,
  y: number,
  radius: number,
  alpha: number
): void {
  const a = clamp(alpha, 0, 1);
  ctx.fillStyle = `rgba(255, 255, 255, ${0.35 * a})`;
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * a})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * a})`;
  ctx.beginPath();
  ctx.ellipse(
    x - radius * 0.35,
    y - radius * 0.35,
    radius * 0.22,
    radius * 0.16,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
}

function drawSparkleStar(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function drawSparkBurst(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = Math.max(1.2, r * 0.24);
  ctx.lineCap = "round";
  // Four crisp rays (cardinal + diagonal) around a bright core
  const diag = r * 0.72;
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r);
  ctx.lineTo(x, y + r);
  ctx.moveTo(x - diag, y - diag);
  ctx.lineTo(x + diag, y + diag);
  ctx.moveTo(x + diag, y - diag);
  ctx.lineTo(x - diag, y + diag);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1.2, r * 0.25), 0, Math.PI * 2);
  ctx.fill();
}

function drawSweatDrop(ctx: Ctx, x: number, y: number, size: number): void {
  const r = Math.max(2, size * 0.42);
  ctx.beginPath();
  ctx.moveTo(x, y - r * 1.45);
  ctx.quadraticCurveTo(x + r * 1.05, y + r * 0.1, x, y + r);
  ctx.quadraticCurveTo(x - r * 1.05, y + r * 0.1, x, y - r * 1.45);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
  ctx.beginPath();
  ctx.ellipse(
    x - r * 0.26,
    y + r * 0.15,
    r * 0.18,
    r * 0.34,
    -0.25,
    0,
    Math.PI * 2
  );
  ctx.fill();
}

function drawBoneGlyph(ctx: Ctx, x: number, y: number, size: number): void {
  const halfLen = Math.max(3, size * 0.46);
  const shaftH = Math.max(2, size * 0.28);
  const knobR = Math.max(1.8, size * 0.24);
  ctx.fillRect(x - halfLen, y - shaftH / 2, halfLen * 2, shaftH);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        x + sx * halfLen,
        y + sy * (shaftH * 0.55),
        knobR,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }
}

function drawMudSplatter(ctx: Ctx, x: number, y: number, size: number): void {
  const r = Math.max(2.2, size * 0.42);
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.15, r * 0.85, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 0.95, y - r * 0.55, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + r * 0.9, y + r * 0.45, r * 0.34, 0, Math.PI * 2);
  ctx.fill();
}

function drawWaterDroplet(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  vx: number,
  vy: number
): void {
  const r = Math.max(2, size * 0.45);
  const angle = Math.hypot(vx, vy) > 0.1 ? Math.atan2(vy, vx) + Math.PI / 2 : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.35);
  ctx.bezierCurveTo(r * 0.9, -r * 0.1, r * 0.85, r * 0.95, 0, r * 0.95);
  ctx.bezierCurveTo(-r * 0.85, r * 0.95, -r * 0.9, -r * 0.1, 0, -r * 1.35);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-r * 0.22, -r * 0.25);
  ctx.quadraticCurveTo(-r * 0.32, r * 0.2, -r * 0.1, r * 0.45);
  ctx.stroke();
  ctx.restore();
}

/** Options controlling particle rendering density and motion comfort. */
interface DrawParticlesOptions {
  /** Scales down particle bursts under reduced motion or reduced effects. */
  reduced?: boolean;
}

/**
 * Renders an array of engine particles using distinct Canvas 2D vector paths
 * for every `Particle["shape"]` variant.
 */
export function drawParticles(
  ctx: Ctx,
  particles: readonly Particle[],
  options: DrawParticlesOptions = {}
): void {
  const reduced = options.reduced ?? false;

  for (let i = 0; i < particles.length; i++) {
    // Under reduced motion / reduced effects, thin out dense bursts.
    if (reduced && i % 2 === 1) continue;

    const p = particles[i];
    const alpha = clamp(p.alpha * (reduced ? 0.78 : 1), 0, 1);
    const size = reduced ? p.size * 0.85 : p.size;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = tone(p.color);

    switch (p.shape) {
      case "heart":
        drawHeartGlyph(ctx, p.x, p.y, size);
        break;
      case "star":
        if (p.color.toLowerCase() === SNORE_COLOR) {
          ctx.font = gameFont(size, "bold");
          ctx.textAlign = "center";
          ctx.fillText("z", p.x, p.y);
        } else {
          drawSparkleStar(ctx, p.x, p.y, size / 2);
        }
        break;
      case "spark":
        drawSparkBurst(ctx, p.x, p.y, size * 0.55);
        break;
      case "sweat":
        drawSweatDrop(ctx, p.x, p.y, size);
        break;
      case "bone":
        drawBoneGlyph(ctx, p.x, p.y, size);
        break;
      case "bubble":
        ctx.globalAlpha = 1;
        drawBubbleGlyph(ctx, p.x, p.y, Math.max(2, size / 2), alpha);
        break;
      case "mud":
        drawMudSplatter(ctx, p.x, p.y, size);
        break;
      case "water":
        drawWaterDroplet(ctx, p.x, p.y, size, p.vx, p.vy);
        break;
      case "circle":
      default:
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, size / 2, size / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
    }

    ctx.restore();
  }
}
