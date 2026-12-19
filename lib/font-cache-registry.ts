const invalidators = new Set<() => void>();

/**
 * Registers a callback to be invoked whenever global font preferences change
 * and font-dependent caches must be cleared.
 *
 * Returns an unsubscribe function that removes the callback from the registry.
 */
export function registerFontCacheInvalidator(callback: () => void): () => void {
  invalidators.add(callback);
  return () => {
    invalidators.delete(callback);
  };
}

/**
 * Invokes every registered font cache invalidator callback.
 * Safely no-ops when no font-dependent modules have registered invalidators.
 */
export function invalidateFontCaches(): void {
  for (const invalidate of invalidators) {
    invalidate();
  }
}
