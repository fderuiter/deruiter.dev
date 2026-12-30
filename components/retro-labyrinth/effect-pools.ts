/**
 * Pre-allocated ObjectPool buffers and zero-allocation helpers for Retro
 * Labyrinth particles and floating notifications.
 */

import { ObjectPool } from "@/lib/arcade";
import type { FloatingNotification, ParticleEffect } from "@/lib/dungeon";

/**
 * Creates a FIFO-bounded ObjectPool for Retro Labyrinth weapon particles.
 */
export function createLabyrinthParticlePool(
  initialCapacity: number = 96,
  maxCapacity: number = 160
): ObjectPool<ParticleEffect> {
  return new ObjectPool<ParticleEffect>({
    initialCapacity,
    maxCapacity,
    overflowPolicy: "fifo",
    factory: () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      color: "#ffffff",
      alpha: 0,
      decay: 0.03,
      radius: 3,
      char: undefined,
    }),
    reset: (p) => {
      p.x = 0;
      p.y = 0;
      p.vx = 0;
      p.vy = 0;
      p.color = "#ffffff";
      p.alpha = 0;
      p.decay = 0.03;
      p.radius = 3;
      p.char = undefined;
    },
  });
}

/**
 * Creates a FIFO-bounded ObjectPool for Retro Labyrinth floating text lines.
 */
export function createLabyrinthFloatingTextPool(
  initialCapacity: number = 16,
  maxCapacity: number = 32
): ObjectPool<FloatingNotification> {
  return new ObjectPool<FloatingNotification>({
    initialCapacity,
    maxCapacity,
    overflowPolicy: "fifo",
    factory: () => ({
      id: "",
      x: 0,
      y: 0,
      text: "",
      color: "#f59e0b",
      alpha: 0,
      vy: 0,
    }),
    reset: (ft) => {
      ft.id = "";
      ft.x = 0;
      ft.y = 0;
      ft.text = "";
      ft.color = "#f59e0b";
      ft.alpha = 0;
      ft.vy = 0;
    },
  });
}

/**
 * Acquires a pooled particle, populates it in-place without heap allocation,
 * and registers it in `active` if not already tracked (FIFO eviction reuses
 * an existing active slot in-place). Under `calmMotion`, places the particle
 * along its path with zero velocity so it fades in place.
 */
export function spawnPooledParticle(
  pool: ObjectPool<ParticleEffect>,
  active: ParticleEffect[],
  x: number,
  y: number,
  vx: number,
  vy: number,
  color: string,
  alpha: number,
  decay: number,
  radius: number,
  char?: string,
  calmMotion: boolean = false
): ParticleEffect | null {
  const p = pool.acquire();
  if (!p) return null;
  if (calmMotion) {
    p.x = x + vx * 0.4;
    p.y = y + vy * 0.4;
    p.vx = 0;
    p.vy = 0;
  } else {
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
  }
  p.color = color;
  p.alpha = alpha;
  p.decay = decay;
  p.radius = radius;
  p.char = char;
  if (!active.includes(p)) {
    active.push(p);
  }
  return p;
}

/**
 * Acquires a pooled floating notification, populates it in-place, and
 * registers it in `active` if not already tracked.
 */
export function spawnPooledFloatingText(
  pool: ObjectPool<FloatingNotification>,
  active: FloatingNotification[],
  id: string,
  x: number,
  y: number,
  text: string,
  color: string,
  alpha: number,
  vy: number
): FloatingNotification | null {
  const ft = pool.acquire();
  if (!ft) return null;
  ft.id = id;
  ft.x = x;
  ft.y = y;
  ft.text = text;
  ft.color = color;
  ft.alpha = alpha;
  ft.vy = vy;
  if (!active.includes(ft)) {
    active.push(ft);
  }
  return ft;
}

/**
 * Releases all active pooled effects back to `pool` and clears `active`
 * in-place without allocating a replacement array.
 */
export function clearPooledEffects<T>(pool: ObjectPool<T>, active: T[]): void {
  pool.clear();
  active.length = 0;
}
