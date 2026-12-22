/**
 * Keyed offscreen canvas surface cache for static or infrequently rebuilt
 * procedural arcade backdrops, atlases, and layers.
 *
 * Automatically invalidates cached surfaces when scale, logical dimensions,
 * or cache keys change, and degrades safely to `null` in headless or partial
 * Canvas 2D environments where `document` or `ctx.clip` is unavailable.
 */

/** Offscreen canvas surface managed by {@link OffscreenSurfaceCache}. */
export type OffscreenSurface = HTMLCanvasElement | OffscreenCanvas;

/** Configuration options for {@link OffscreenSurfaceCache}. */
export interface OffscreenSurfaceCacheOptions<TKey = number> {
  /**
   * Maximum number of distinct keys retained simultaneously before evicting
   * the least recently used entry. Defaults to `1`.
   */
  readonly maxEntries?: number;
  /**
   * When `true` (default), requires `typeof ctx.clip === "function"` on the
   * offscreen 2D context so partial headless mocks fall back to direct drawing.
   */
  readonly requireClip?: boolean;
  /**
   * When `true`, prefers `OffscreenCanvas` when available and gracefully falls
   * back to `HTMLCanvasElement` (or `null` when `document` is unavailable).
   * Defaults to `false`.
   */
  readonly preferOffscreenCanvas?: boolean;
  /**
   * Custom serializer mapping a cache key to a stable string identifier.
   * Defaults to joining array tuples with `":"` or coercing primitives via `String(key)`.
   */
  readonly serializeKey?: (key: TKey) => string;
}

interface SurfaceEntry {
  readonly canvas: OffscreenSurface;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly scale: number;
}

function defaultSerializeKey<TKey>(key: TKey): string {
  if (Array.isArray(key)) {
    return key.map((part) => String(part)).join(":");
  }
  return String(key);
}

/**
 * Reusable keyed offscreen `<canvas>` cache that eliminates duplicated
 * offscreen surface management across arcade renderers.
 */
export class OffscreenSurfaceCache<TKey = number> {
  private readonly maxEntries: number;
  private readonly requireClip: boolean;
  private readonly preferOffscreenCanvas: boolean;
  private readonly serializeKey: (key: TKey) => string;
  private readonly entries = new Map<string, SurfaceEntry>();

  /**
   * Creates a new offscreen surface cache.
   *
   * @param options - Optional capacity, headless guard, surface preference, and key serialization settings.
   */
  constructor(options: OffscreenSurfaceCacheOptions<TKey> = {}) {
    const requestedMax = options.maxEntries ?? 1;
    this.maxEntries = Number.isFinite(requestedMax)
      ? Math.max(1, Math.floor(requestedMax))
      : 1;
    this.requireClip = options.requireClip ?? true;
    this.preferOffscreenCanvas = options.preferOffscreenCanvas ?? false;
    this.serializeKey = options.serializeKey ?? defaultSerializeKey;
  }

  private createSurface(
    pixelWidth: number,
    pixelHeight: number
  ): { canvas: OffscreenSurface; ctx: CanvasRenderingContext2D } | null {
    if (this.preferOffscreenCanvas && typeof OffscreenCanvas !== "undefined") {
      try {
        const offscreen = new OffscreenCanvas(pixelWidth, pixelHeight);
        const offCtx = offscreen.getContext("2d");
        if (
          offCtx &&
          (!this.requireClip || typeof offCtx.clip === "function")
        ) {
          return {
            canvas: offscreen,
            ctx: offCtx as unknown as CanvasRenderingContext2D,
          };
        }
      } catch {
        // Fall through to HTMLCanvasElement when OffscreenCanvas construction fails.
      }
    }

    if (typeof document === "undefined") {
      return null;
    }

    try {
      const canvas = document.createElement("canvas");
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx || (this.requireClip && typeof ctx.clip !== "function")) {
        return null;
      }
      return { canvas, ctx };
    } catch {
      return null;
    }
  }

  /**
   * Returns a cached offscreen canvas for `key`, or creates and paints one if
   * missing or invalidated by changed dimensions or `scale`.
   *
   * Returns `null` when running without a usable offscreen surface or when the
   * 2D context is unavailable (or lacks `clip` when `requireClip` is enabled).
   *
   * @param key - Cache key (for example a scale, theme string, or dimension tuple).
   * @param width - Logical width in CSS pixels.
   * @param height - Logical height in CSS pixels.
   * @param paint - Painter invoked once with the scaled offscreen 2D context on cache miss.
   * @param scale - Device pixel scale multiplier applied before painting. Defaults to `1`.
   * @returns The cached offscreen surface, or `null` if offscreen rendering is unavailable.
   */
  public getOrCreate(
    key: TKey,
    width: number,
    height: number,
    paint: (ctx: CanvasRenderingContext2D) => void,
    scale = 1
  ): OffscreenSurface | null {
    const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const pixelWidth = Math.max(1, Math.round(width * safeScale));
    const pixelHeight = Math.max(1, Math.round(height * safeScale));
    const id = this.serializeKey(key);

    const existing = this.entries.get(id);
    if (
      existing &&
      existing.pixelWidth === pixelWidth &&
      existing.pixelHeight === pixelHeight &&
      existing.scale === safeScale
    ) {
      // Refresh LRU position on hit.
      this.entries.delete(id);
      this.entries.set(id, existing);
      return existing.canvas;
    }

    const created = this.createSurface(pixelWidth, pixelHeight);
    if (!created) {
      return null;
    }
    const { canvas, ctx } = created;

    if (typeof ctx.scale === "function") {
      ctx.scale(safeScale, safeScale);
    }

    paint(ctx);

    if (existing) {
      this.entries.delete(id);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }

    this.entries.set(id, {
      canvas,
      pixelWidth,
      pixelHeight,
      scale: safeScale,
    });
    return canvas;
  }

  /**
   * Returns `true` if a surface is currently cached under `key`.
   *
   * @param key - Cache key to inspect.
   * @returns Whether an entry exists for `key`.
   */
  public has(key: TKey): boolean {
    return this.entries.has(this.serializeKey(key));
  }

  /**
   * Invalidates a single cached key, or clears all cached surfaces when `key` is omitted.
   *
   * @param key - Optional specific key to evict.
   */
  public invalidate(key?: TKey): void {
    if (key === undefined) {
      this.entries.clear();
      return;
    }
    this.entries.delete(this.serializeKey(key));
  }

  /** Clears all cached offscreen surfaces. */
  public clear(): void {
    this.entries.clear();
  }

  /** Number of surfaces currently retained in the cache. */
  public get size(): number {
    return this.entries.size;
  }
}
