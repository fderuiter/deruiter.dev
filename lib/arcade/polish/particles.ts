/**
 * Pooled Canvas 2D particle emitter built directly on `ObjectPool` and
 * deterministic seeded randomness from `lib/arcade/rng.ts`.
 *
 * Pre-allocates particle objects and reuses an internal expiration scratch
 * buffer so stepping and recycling particles produces zero per-frame array
 * allocations.
 */

import { ObjectPool, type PoolOverflowPolicy } from "../core/pool";
import { createRng, type RngSeed, type SessionRng } from "../rng";
import { clamp } from "../utils";
import {
  DEFAULT_REDUCED_EFFECTS_POLICY,
  type ReducedEffectsSnapshot,
} from "./policy";

/** Mutable pooled particle record managed by {@link ParticleEmitter}. */
export interface PooledParticle {
  /** Horizontal position in logical canvas pixels. */
  x: number;
  /** Vertical position in logical canvas pixels. */
  y: number;
  /** Horizontal velocity in pixels per second. */
  vx: number;
  /** Vertical velocity in pixels per second. */
  vy: number;
  /** Horizontal acceleration in pixels per second squared. */
  ax: number;
  /** Vertical acceleration (gravity) in pixels per second squared. */
  ay: number;
  /** Visual diameter or glyph size in pixels. */
  size: number;
  /** Current opacity in `[0, 1]`. */
  alpha: number;
  /** CSS fill or stroke color. */
  color: string;
  /** Remaining lifetime in seconds. */
  life: number;
  /** Initial lifetime in seconds. */
  maxLife: number;
  /** Shape identifier consumed by default or custom renderers. */
  shape: string;
  /** Velocity damping factor per second in `[0, 1]`. */
  drag: number;
  /** Current rotation angle in radians. */
  rotation: number;
  /** Angular velocity in radians per second. */
  vRot: number;
}

/** Configuration options for {@link ParticleEmitter}. */
export interface ParticleEmitterOptions {
  /** Initial pre-allocated pool capacity. Defaults to `128`. */
  readonly capacity?: number;
  /** Maximum pool capacity. Defaults to `capacity`. */
  readonly maxCapacity?: number;
  /** Overflow behavior when pool is saturated. Defaults to `"fifo"`. */
  readonly overflowPolicy?: PoolOverflowPolicy;
  /** Seed for the emitter's deterministic RNG stream when `rng` is omitted. */
  readonly seed?: RngSeed;
  /** Optional explicit seeded RNG stream. */
  readonly rng?: SessionRng;
}

/** Parameters for emitting a radial or directional particle burst. */
export interface ParticleBurstConfig {
  /** Origin X coordinate in logical canvas pixels. */
  readonly x: number;
  /** Origin Y coordinate in logical canvas pixels. */
  readonly y: number;
  /** Number of particles to emit before reduced-effects scaling. */
  readonly count: number;
  /** Minimum launch speed in pixels per second. Defaults to `40`. */
  readonly speedMin?: number;
  /** Maximum launch speed in pixels per second. Defaults to `140`. */
  readonly speedMax?: number;
  /** Minimum launch angle in radians. Defaults to `0`. */
  readonly angleMin?: number;
  /** Maximum launch angle in radians. Defaults to `2 * Math.PI`. */
  readonly angleMax?: number;
  /** Minimum particle lifetime in seconds. Defaults to `0.3`. */
  readonly lifeMin?: number;
  /** Maximum particle lifetime in seconds. Defaults to `0.7`. */
  readonly lifeMax?: number;
  /** Minimum particle size in pixels. Defaults to `3`. */
  readonly sizeMin?: number;
  /** Maximum particle size in pixels. Defaults to `7`. */
  readonly sizeMax?: number;
  /** Vertical gravity in pixels per second squared. Defaults to `0`. */
  readonly gravity?: number;
  /** Per-second drag damping in `[0, 1]`. Defaults to `0`. */
  readonly drag?: number;
  /** Single CSS color or palette sampled deterministically. Defaults to `"#fbbf24"`. */
  readonly color?: string | readonly string[];
  /** Shape name assigned to emitted particles. Defaults to `"circle"`. */
  readonly shape?: string;
  /** Optional reduced-effects flag to scale down burst count. */
  readonly reducedEffects?: boolean;
  /** Optional pre-evaluated reduced-effects policy snapshot. */
  readonly policy?: ReducedEffectsSnapshot;
}

/** Custom renderer callback for drawing a single {@link PooledParticle}. */
export type ParticleRenderFn = (
  ctx: CanvasRenderingContext2D,
  particle: Readonly<PooledParticle>
) => void;

function createParticle(): PooledParticle {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    ax: 0,
    ay: 0,
    size: 4,
    alpha: 1,
    color: "#fbbf24",
    life: 0,
    maxLife: 1,
    shape: "circle",
    drag: 0,
    rotation: 0,
    vRot: 0,
  };
}

function resetParticle(p: PooledParticle): void {
  p.x = 0;
  p.y = 0;
  p.vx = 0;
  p.vy = 0;
  p.ax = 0;
  p.ay = 0;
  p.size = 4;
  p.alpha = 1;
  p.color = "#fbbf24";
  p.life = 0;
  p.maxLife = 1;
  p.shape = "circle";
  p.drag = 0;
  p.rotation = 0;
  p.vRot = 0;
}

function defaultRenderParticle(
  ctx: CanvasRenderingContext2D,
  particle: Readonly<PooledParticle>
): void {
  const radius = Math.max(0.5, particle.size * 0.5);
  ctx.save();
  ctx.globalAlpha = clamp(particle.alpha, 0, 1);
  ctx.fillStyle = particle.color;
  if (particle.shape === "spark") {
    ctx.strokeStyle = particle.color;
    ctx.lineWidth = Math.max(1, radius * 0.45);
    ctx.beginPath();
    ctx.moveTo(particle.x - radius, particle.y);
    ctx.lineTo(particle.x + radius, particle.y);
    ctx.moveTo(particle.x, particle.y - radius);
    ctx.lineTo(particle.x, particle.y + radius);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Zero-allocation particle system backed by `ObjectPool`.
 */
export class ParticleEmitter {
  private readonly pool: ObjectPool<PooledParticle>;
  private readonly rng: SessionRng;
  private readonly expiredBuffer: PooledParticle[] = [];

  /**
   * Creates a pooled particle emitter.
   *
   * @param options - Pool capacity, overflow policy, and deterministic RNG seed.
   */
  constructor(options: ParticleEmitterOptions = {}) {
    const capacity = Math.max(1, Math.floor(options.capacity ?? 128));
    this.pool = new ObjectPool<PooledParticle>({
      factory: createParticle,
      reset: resetParticle,
      initialCapacity: capacity,
      maxCapacity: options.maxCapacity ?? capacity,
      overflowPolicy: options.overflowPolicy ?? "fifo",
    });
    this.rng =
      options.rng ?? createRng(options.seed ?? "arcade-polish-particles");
  }

  /**
   * Emits a deterministic burst of pooled particles.
   *
   * @param config - Burst origin, velocity, lifetime, palette, and policy options.
   * @returns The number of particles actually acquired and spawned.
   */
  public emit(config: ParticleBurstConfig): number {
    const requested = Math.max(0, Math.floor(config.count));
    if (requested === 0) return 0;

    let count = requested;
    if (config.policy) {
      count = Math.max(0, Math.round(requested * config.policy.particleScale));
    } else if (config.reducedEffects !== undefined) {
      count = DEFAULT_REDUCED_EFFECTS_POLICY.scaleParticleCount(requested, {
        reducedEffects: config.reducedEffects,
      });
    }

    const speedMin = config.speedMin ?? 40;
    const speedMax = config.speedMax ?? 140;
    const angleMin = config.angleMin ?? 0;
    const angleMax = config.angleMax ?? Math.PI * 2;
    const lifeMin = Math.max(0.01, config.lifeMin ?? 0.3);
    const lifeMax = Math.max(lifeMin, config.lifeMax ?? 0.7);
    const sizeMin = Math.max(0.5, config.sizeMin ?? 3);
    const sizeMax = Math.max(sizeMin, config.sizeMax ?? 7);
    const gravity = config.gravity ?? 0;
    const drag = clamp(config.drag ?? 0, 0, 1);
    const shape = config.shape ?? "circle";
    const palette = config.color ?? "#fbbf24";

    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const p = this.pool.acquire();
      if (!p) break;
      const angle = this.rng.range(angleMin, angleMax);
      const speed = this.rng.range(speedMin, speedMax);
      const life = this.rng.range(lifeMin, lifeMax);
      p.x = config.x;
      p.y = config.y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.ax = 0;
      p.ay = gravity;
      p.size = this.rng.range(sizeMin, sizeMax);
      p.alpha = 1;
      p.color =
        typeof palette === "string"
          ? palette
          : palette.length > 0
            ? this.rng.pick(palette)
            : "#fbbf24";
      p.life = life;
      p.maxLife = life;
      p.shape = shape;
      p.drag = drag;
      p.rotation = angle;
      p.vRot = 0;
      spawned += 1;
    }

    return spawned;
  }

  /**
   * Acquires and initializes a single particle directly from the pool.
   *
   * @param init - Partial initial state applied to the pooled particle.
   * @returns The initialized particle, or `null` when rejected by overflow policy.
   */
  public spawn(init: Partial<PooledParticle>): PooledParticle | null {
    const p = this.pool.acquire();
    if (!p) return null;
    p.x = init.x ?? 0;
    p.y = init.y ?? 0;
    p.vx = init.vx ?? 0;
    p.vy = init.vy ?? 0;
    p.ax = init.ax ?? 0;
    p.ay = init.ay ?? 0;
    p.size = init.size ?? 4;
    p.alpha = init.alpha ?? 1;
    p.color = init.color ?? "#fbbf24";
    const life = Math.max(0.01, init.life ?? init.maxLife ?? 0.5);
    p.life = life;
    p.maxLife = Math.max(life, init.maxLife ?? life);
    p.shape = init.shape ?? "circle";
    p.drag = clamp(init.drag ?? 0, 0, 1);
    p.rotation = init.rotation ?? 0;
    p.vRot = init.vRot ?? 0;
    return p;
  }

  /**
   * Advances all active particles by `dtSec` seconds and recycles expired ones.
   *
   * @param dtSec - Fixed or frame delta time in seconds.
   */
  public update(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return;

    this.expiredBuffer.length = 0;
    this.pool.forEachActive((p) => {
      p.life -= dtSec;
      if (p.life <= 0) {
        this.expiredBuffer.push(p);
        return;
      }
      p.vx += p.ax * dtSec;
      p.vy += p.ay * dtSec;
      if (p.drag > 0) {
        const damping = Math.max(0, 1 - p.drag * dtSec);
        p.vx *= damping;
        p.vy *= damping;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.rotation += p.vRot * dtSec;
      p.alpha = clamp(p.life / Math.max(0.001, p.maxLife), 0, 1);
    });

    for (let i = 0; i < this.expiredBuffer.length; i++) {
      this.pool.release(this.expiredBuffer[i]);
    }
    this.expiredBuffer.length = 0;
  }

  /**
   * Iterates over all currently active particles without allocating.
   *
   * @param callback - Visitor invoked for each active particle.
   */
  public forEachActive(
    callback: (particle: Readonly<PooledParticle>, index: number) => void
  ): void {
    this.pool.forEachActive(callback);
  }

  /**
   * Renders all active particles to a 2D canvas context.
   *
   * @param ctx - Target 2D rendering context.
   * @param drawParticle - Optional custom glyph painter.
   */
  public render(
    ctx: CanvasRenderingContext2D,
    drawParticle: ParticleRenderFn = defaultRenderParticle
  ): void {
    this.pool.forEachActive((particle) => {
      drawParticle(ctx, particle);
    });
  }

  /** Number of currently active particles. */
  public get activeCount(): number {
    return this.pool.getActiveCount();
  }

  /** Current allocated capacity of the underlying object pool. */
  public get capacity(): number {
    return this.pool.getCapacity();
  }

  /** Releases all active particles back to the pool. */
  public clear(): void {
    this.pool.clear();
  }
}
