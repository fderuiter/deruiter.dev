import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";

describe("font-cache-registry", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("safely no-ops when invalidateFontCaches is called with an empty registry", async () => {
    const { invalidateFontCaches } = await import("@/lib/font-cache-registry");
    expect(() => invalidateFontCaches()).not.toThrow();
  });

  it("invokes all registered callbacks and supports unsubscribe cleanup", async () => {
    const { registerFontCacheInvalidator, invalidateFontCaches } =
      await import("@/lib/font-cache-registry");

    const first = vi.fn();
    const second = vi.fn();

    const unsubscribeFirst = registerFontCacheInvalidator(first);
    const unsubscribeSecond = registerFontCacheInvalidator(second);

    invalidateFontCaches();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    unsubscribeFirst();
    // Repeated unsubscribe is a safe no-op
    unsubscribeFirst();

    invalidateFontCaches();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);

    unsubscribeSecond();
    invalidateFontCaches();
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("deduplicates identical callback references via Set", async () => {
    const { registerFontCacheInvalidator, invalidateFontCaches } =
      await import("@/lib/font-cache-registry");

    const callback = vi.fn();
    const unsub1 = registerFontCacheInvalidator(callback);
    registerFontCacheInvalidator(callback);

    invalidateFontCaches();
    expect(callback).toHaveBeenCalledTimes(1);

    unsub1();
    invalidateFontCaches();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("keeps lib/font-cache-registry.ts free of imports", () => {
    const registrySource = fs.readFileSync(
      path.join(process.cwd(), "lib/font-cache-registry.ts"),
      "utf8"
    );
    expect(registrySource).not.toMatch(/^\s*import\s+/m);
    expect(registrySource).not.toMatch(/\brequire\s*\(/);
  });

  it("isolates hooks/useFontPreference.tsx from static Pretext and graphics-engine imports", () => {
    const hookSource = fs.readFileSync(
      path.join(process.cwd(), "hooks/useFontPreference.tsx"),
      "utf8"
    );
    expect(hookSource).not.toContain("@chenglou/pretext");
    expect(hookSource).not.toContain("@/lib/graphics-engine");
    expect(hookSource).not.toContain("lib/graphics-engine");
    expect(hookSource).toContain("@/lib/font-cache-registry");
  });
});
