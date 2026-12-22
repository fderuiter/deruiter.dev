/**
 * Lightweight depth-2 public facade for the shared arcade visual polish kit
 * (`@/lib/arcade/polish`).
 *
 * Kept strictly separate from `lib/arcade/index.ts` and free of React,
 * clinical modules, game registries, and CRT pipeline code so standalone
 * and isolated arcade games can import it without bundle bloat or boundary
 * violations.
 *
 * @module
 */

export {
  OffscreenSurfaceCache,
  type OffscreenSurface,
  type OffscreenSurfaceCacheOptions,
} from "./polish/surface-cache";

export {
  ParticleEmitter,
  type ParticleBurstConfig,
  type ParticleEmitterOptions,
  type ParticleRenderFn,
  type PooledParticle,
} from "./polish/particles";

export {
  FloatingTextPool,
  type FloatingTextPoolOptions,
  type FloatingTextRenderFn,
  type FloatingTextSpawnConfig,
  type PooledFloatingText,
} from "./polish/floating-text";

export {
  CameraImpulse,
  HitStopClock,
  type CameraImpulseOptions,
  type CameraOffset,
} from "./polish/tactile";

export {
  DEFAULT_REDUCED_EFFECTS_POLICY,
  ReducedEffectsPolicy,
  resolveReducedEffectsPolicy,
  type ReducedEffectsEvaluateOptions,
  type ReducedEffectsPolicyOptions,
  type ReducedEffectsSnapshot,
} from "./polish/policy";
