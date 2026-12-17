/**
 * Pooled floating-text callout manager built directly on `ObjectPool`.
 *
 * Recycles floating score popups and status alerts with zero per-frame array
 * allocations.
 */

import { ObjectPool, type PoolOverflowPolicy } from "../core/pool";
import { clamp } from "../utils";

/** Mutable pooled floating-text entry managed by {@link FloatingTextPool}. */
export interface PooledFloatingText {
  /** Callout label text. */
  text: string;
  /** Horizontal position in logical canvas pixels. */
  x: number;
  /** Vertical position in logical canvas pixels. */
  y: number;
  /** Horizontal drift velocity in pixels per second. */
  vx: number;
  /** Vertical drift velocity in pixels per second (negative rises upward). */
  vy: number;
  /** CSS text fill color. */
  color: string;
  /** Font size in logical pixels. */
  fontSize: number;
  /** Current opacity in `[0, 1]`. */
  alpha: number;
  /** Remaining lifetime in seconds. */
  life: number;
  /** Initial lifetime in seconds. */
  maxLife: number;
  /** Optional uniform draw scale. */
  scale: number;
}

/** Configuration options for {@link FloatingTextPool}. */
export interface FloatingTextPoolOptions {
  /** Initial pre-allocated pool capacity. Defaults to `32`. */
  readonly capacity?: number;
  /** Maximum pool capacity. Defaults to `capacity`. */
  readonly maxCapacity?: number;
  /** Overflow behavior when pool is saturated. Defaults to `"fifo"`. */
  readonly overflowPolicy?: PoolOverflowPolicy;
}

/** Parameters for spawning a floating text callout. */
export interface FloatingTextSpawnConfig {
  /** Display text for the callout. */
  readonly text: string;
  /** Starting X coordinate in logical canvas pixels. */
  readonly x: number;
  /** Starting Y coordinate in logical canvas pixels. */
  readonly y: number;
  /** CSS fill color. Defaults to `"#f4f4f6"`. */
  readonly color?: string;
  /** Horizontal drift velocity in pixels per second. Defaults to `0`. */
  readonly vx?: number;
  /** Vertical drift velocity in pixels per second. Defaults to `-36`. */
  readonly vy?: number;
  /** Lifetime in seconds. Defaults to `0.9`. */
  readonly life?: number;
  /** Font size in logical pixels. Defaults to `12`. */
  readonly fontSize?: number;
  /** Uniform scale multiplier. Defaults to `1`. */
  readonly scale?: number;
}

/** Custom renderer callback for drawing a single {@link PooledFloatingText}. */
export type FloatingTextRenderFn = (
  ctx: CanvasRenderingContext2D,
  item: Readonly<PooledFloatingText>
) => void;

function createFloatingText(): PooledFloatingText {
  return {
    text: "",
    x: 0,
    y: 0,
    vx: 0,
    vy: -36,
    color: "#f4f4f6",
    fontSize: 12,
    alpha: 1,
    life: 0,
    maxLife: 0.9,
    scale: 1,
  };
}

function resetFloatingText(item: PooledFloatingText): void {
  item.text = "";
  item.x = 0;
  item.y = 0;
  item.vx = 0;
  item.vy = -36;
  item.color = "#f4f4f6";
  item.fontSize = 12;
  item.alpha = 1;
  item.life = 0;
  item.maxLife = 0.9;
  item.scale = 1;
}

function defaultRenderFloatingText(
  ctx: CanvasRenderingContext2D,
  item: Readonly<PooledFloatingText>
): void {
  ctx.save();
  ctx.globalAlpha = clamp(item.alpha, 0, 1);
  ctx.fillStyle = item.color;
  ctx.font = `bold ${Math.round(item.fontSize * item.scale)}px monospace`;
  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
  ctx.shadowBlur = 4;
  ctx.fillText(item.text, item.x, item.y);
  ctx.restore();
}

/**
 * Zero-allocation floating-text callout pool backed by `ObjectPool`.
 */
export class FloatingTextPool {
  private readonly pool: ObjectPool<PooledFloatingText>;
  private readonly expiredBuffer: PooledFloatingText[] = [];

  /**
   * Creates a pooled floating-text manager.
   *
   * @param options - Pool capacity and overflow configuration.
   */
  constructor(options: FloatingTextPoolOptions = {}) {
    const capacity = Math.max(1, Math.floor(options.capacity ?? 32));
    this.pool = new ObjectPool<PooledFloatingText>({
      factory: createFloatingText,
      reset: resetFloatingText,
      initialCapacity: capacity,
      maxCapacity: options.maxCapacity ?? capacity,
      overflowPolicy: options.overflowPolicy ?? "fifo",
    });
  }

  /**
   * Acquires and initializes a floating text callout.
   *
   * @param config - Text, starting position, drift velocity, color, and lifetime.
   * @returns The spawned callout, or `null` when rejected by overflow policy.
   */
  public spawn(config: FloatingTextSpawnConfig): PooledFloatingText | null {
    const item = this.pool.acquire();
    if (!item) return null;
    const life = Math.max(0.05, config.life ?? 0.9);
    item.text = config.text;
    item.x = config.x;
    item.y = config.y;
    item.vx = config.vx ?? 0;
    item.vy = config.vy ?? -36;
    item.color = config.color ?? "#f4f4f6";
    item.fontSize = config.fontSize ?? 12;
    item.alpha = 1;
    item.life = life;
    item.maxLife = life;
    item.scale = config.scale ?? 1;
    return item;
  }

  /**
   * Advances all active floating callouts by `dtSec` seconds and recycles expired ones.
   *
   * @param dtSec - Fixed or frame delta time in seconds.
   */
  public update(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return;

    this.expiredBuffer.length = 0;
    this.pool.forEachActive((item) => {
      item.life -= dtSec;
      if (item.life <= 0) {
        this.expiredBuffer.push(item);
        return;
      }
      item.x += item.vx * dtSec;
      item.y += item.vy * dtSec;
      item.alpha = clamp(item.life / Math.max(0.001, item.maxLife), 0, 1);
    });

    for (let i = 0; i < this.expiredBuffer.length; i++) {
      this.pool.release(this.expiredBuffer[i]);
    }
    this.expiredBuffer.length = 0;
  }

  /**
   * Iterates over all active floating callouts without allocating.
   *
   * @param callback - Visitor invoked for each active callout.
   */
  public forEachActive(
    callback: (item: Readonly<PooledFloatingText>, index: number) => void
  ): void {
    this.pool.forEachActive(callback);
  }

  /**
   * Renders all active floating callouts onto a 2D canvas context.
   *
   * @param ctx - Target 2D rendering context.
   * @param drawItem - Optional custom text painter.
   */
  public render(
    ctx: CanvasRenderingContext2D,
    drawItem: FloatingTextRenderFn = defaultRenderFloatingText
  ): void {
    this.pool.forEachActive((item) => {
      drawItem(ctx, item);
    });
  }

  /** Number of currently active floating text items. */
  public get activeCount(): number {
    return this.pool.getActiveCount();
  }

  /** Current allocated capacity of the underlying object pool. */
  public get capacity(): number {
    return this.pool.getCapacity();
  }

  /** Releases all active floating text items back to the pool. */
  public clear(): void {
    this.pool.clear();
  }
}
