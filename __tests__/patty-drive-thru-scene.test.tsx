import React, { useEffect } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import type { MeshBasicMaterial, PerspectiveCamera, PointLight } from "three";
import { OffscreenSurfaceCache } from "@/lib/arcade/polish";
import { LOOK_PRESETS } from "@/lib/patty-drive-thru";
import {
  BOOTH_CAMERA,
  BoothWorld,
} from "@/components/patty-drive-thru/BoothWorld";
import * as posTexture from "@/components/patty-drive-thru/pos-texture";
import {
  createBoothStore,
  type BoothStore,
} from "@/components/patty-drive-thru/store";

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const renderers: Renderer[] = [];
let camera: PerspectiveCamera | null = null;

/** Hands the test the scene's camera. */
function CameraProbe() {
  const sceneCamera = useThree((state) => state.camera);
  useEffect(() => {
    camera = sceneCamera as PerspectiveCamera;
  }, [sceneCamera]);
  return null;
}

async function renderBooth(store: BoothStore, onOpenRegister = vi.fn()) {
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <CameraProbe />
      <BoothWorld store={store} onOpenRegister={onOpenRegister} />
    </>,
    { camera: BOOTH_CAMERA }
  );
  renderers.push(renderer);
  return { renderer, onOpenRegister };
}

function clockedIn(seed = "e2e-4"): BoothStore {
  const store = createBoothStore({ seed, durationSec: 180 });
  store.getState().clockIn();
  return store;
}

function run(store: BoothStore, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 10); i++) store.getState().tick(0.1);
}

/** Every mesh whose geometry is of the given type. */
function meshesWith(renderer: Renderer, geometry: string) {
  return renderer.scene
    .findAll((node) => node.type === "Mesh")
    .filter((mesh) =>
      mesh.allChildren.some((child) => child.type === geometry)
    );
}

/**
 * Every unlit material in the booth: the screens and the LEDs. Checked by
 * three's type flags, because the renderer loads three's CommonJS build and
 * the test its ES module build, so `instanceof` is always false.
 */
function basicMaterials(renderer: Renderer): MeshBasicMaterial[] {
  return renderer.scene
    .findAll((node) => node.type === "MeshBasicMaterial")
    .map((node): unknown => node.instance)
    .filter(
      (material): material is MeshBasicMaterial =>
        typeof material === "object" &&
        material !== null &&
        "isMeshBasicMaterial" in material
    );
}

afterEach(async () => {
  while (renderers.length > 0) {
    await renderers.pop()?.unmount();
  }
  vi.useRealTimers();
});

describe("Patty's Drive-Thru booth scene (#1813)", () => {
  it("builds the booth with lights, screens and no car before the first order", async () => {
    const store = clockedIn();
    const { renderer } = await renderBooth(store);
    const lights = renderer.scene.findAll((n) => n.type === "PointLight");
    expect(lights.length).toBeGreaterThanOrEqual(5);
    expect(
      renderer.scene.findAll((n) => n.type === "HemisphereLight")
    ).toHaveLength(1);
    // The car is the only extruded geometry in the booth.
    expect(meshesWith(renderer, "ExtrudeGeometry")).toHaveLength(0);
  });

  it("pulls a car up to the window when an order arrives", async () => {
    const store = clockedIn();
    const { renderer } = await renderBooth(store);
    await ReactThreeTestRenderer.act(async () => run(store, 2.5));
    expect(meshesWith(renderer, "ExtrudeGeometry")).toHaveLength(2);
  });

  it("points the camera where the head is and zooms into the register", async () => {
    const store = clockedIn();
    const { renderer } = await renderBooth(store);
    await ReactThreeTestRenderer.act(async () => {
      store.getState().setRegisterOpen(true);
      for (let i = 0; i < 40; i++) {
        store.getState().moveHead({ turn: 0, dragYaw: 0, dragPitch: 0 }, 0.05);
      }
    });
    await renderer.advanceFrames(30, 0.05);
    const cam = camera;
    expect(cam).not.toBeNull();
    expect(cam?.rotation.y).toBeCloseTo(LOOK_PRESETS.register.yaw, 2);
    expect(cam?.rotation.x).toBeCloseTo(LOOK_PRESETS.register.pitch, 2);
    expect(cam?.fov).toBeLessThan(BOOTH_CAMERA.fov);
  });

  it("opens the register from a click on its screen, but not from a drag", async () => {
    const store = clockedIn();
    const { renderer, onOpenRegister } = await renderBooth(store);
    const clickable = renderer.scene
      .findAll((n) => n.type === "Mesh")
      .filter((mesh) => typeof mesh.props.onClick === "function");
    expect(clickable.length).toBeGreaterThanOrEqual(2);
    for (const mesh of clickable) {
      await renderer.fireEvent(mesh, "onClick", { delta: 20 });
    }
    expect(onOpenRegister).not.toHaveBeenCalled();
    for (const mesh of clickable) {
      await renderer.fireEvent(mesh, "onClick", { delta: 0 });
    }
    expect(onOpenRegister).toHaveBeenCalledTimes(clickable.length);
  });

  it("flickers the troffers when the manager yells, then restores them", async () => {
    vi.useFakeTimers();
    const store = clockedIn();
    const { renderer } = await renderBooth(store);
    const troffers = () =>
      renderer.scene
        .findAll((n) => n.type === "PointLight")
        .map((n) => n.instance)
        .filter((light): light is PointLight => "isPointLight" in light)
        .filter((light) => light.color.getHexString() === "e6f0d0");
    const full = troffers().map((light) => light.intensity);
    await ReactThreeTestRenderer.act(async () => run(store, 16));
    expect(store.getState().yells).toBeGreaterThan(0);
    expect(troffers()[0].intensity).toBeLessThan(full[0]);
    await ReactThreeTestRenderer.act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(troffers().map((light) => light.intensity)).toEqual(full);
  });

  it("redraws the screens as the shift changes and frees them on unmount", async () => {
    vi.useFakeTimers();
    const store = clockedIn("e2e-1");
    const { renderer } = await renderBooth(store);
    const screens = basicMaterials(renderer).filter((material) => material.map);
    expect(screens.length).toBe(3);
    const versions = screens.map((material) => material.map?.version ?? 0);
    await ReactThreeTestRenderer.act(async () => {
      run(store, 2.5);
      store.getState().act({ type: "selectOrder", orderId: 1 });
      vi.advanceTimersByTime(300);
    });
    const after = screens.map((material) => material.map?.version ?? 0);
    expect(after.every((version, i) => version > versions[i])).toBe(true);
    // An unchanged picture is not drawn again.
    await ReactThreeTestRenderer.act(async () => {
      vi.advanceTimersByTime(300);
    });
    const pos = screens.map((material) => material.map?.version ?? 0);
    expect(pos.some((version, i) => version === after[i])).toBe(true);

    await renderers.pop()?.unmount();
    expect(screens.every((material) => material.map === null)).toBe(true);
  });

  it("lights the dispenser red for a dropped drink and the brewer amber while Dale brews", async () => {
    const store = clockedIn("e2e-5");
    const { renderer } = await renderBooth(store);
    const ledColors = () =>
      basicMaterials(renderer).map((material) => material.color.getHexString());
    expect(ledColors()).not.toContain("f59e0b");
    await ReactThreeTestRenderer.act(async () => {
      run(store, 2.5);
      store.getState().act({ type: "flagCoworker", orderId: 1 });
    });
    expect(ledColors()).toContain("f59e0b");

    expect(ledColors()).not.toContain("ef4444");
    await ReactThreeTestRenderer.act(async () => {
      const { shift } = store.getState();
      const [order] = shift.orders;
      store.setState({
        shift: {
          ...shift,
          orders: [
            {
              ...order,
              items: order.items.map((item, index) =>
                index === 0 ? { ...item, dropped: true } : item
              ),
            },
          ],
        },
      });
    });
    expect(ledColors()).toContain("ef4444");
  });

  it("paints static textures deterministically via OffscreenSurfaceCache and degrades cleanly without a 2D context", async () => {
    const getOrCreateSpy = vi.spyOn(
      OffscreenSurfaceCache.prototype,
      "getOrCreate"
    );
    const fillRectCallsFirst: Array<[number, number, number, number]> = [];
    const fillRectCallsSecond: Array<[number, number, number, number]> = [];

    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    let activeLog = fillRectCallsFirst;
    const contextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(function (
        this: HTMLCanvasElement,
        contextId: string
      ) {
        if (contextId !== "2d") {
          return originalGetContext.call(this, contextId as "2d");
        }
        const ctx = originalGetContext.call(this, "2d");
        if (!ctx || !("fillRect" in ctx)) return ctx;
        const originalFillRect = ctx.fillRect.bind(ctx);
        ctx.fillRect = (x: number, y: number, w: number, h: number) => {
          activeLog.push([x, y, w, h]);
          return originalFillRect(x, y, w, h);
        };
        return ctx;
      } as typeof HTMLCanvasElement.prototype.getContext);

    const store1 = clockedIn("det-1");
    await renderBooth(store1);
    const firstKeys = getOrCreateSpy.mock.calls.map(([key]) => String(key));
    expect(firstKeys).toEqual(
      expect.arrayContaining([
        "floor",
        "wall",
        "ceiling",
        "speed-sign",
        "handwash-sign",
        "live-screen",
      ])
    );

    activeLog = fillRectCallsSecond;
    const store2 = clockedIn("det-1");
    await renderBooth(store2);
    expect(fillRectCallsSecond).toEqual(fillRectCallsFirst);

    // Headless fallback: when 2D context is unavailable, BoothWorld mounts cleanly.
    contextSpy.mockImplementation(() => null);
    const store3 = clockedIn("det-headless");
    const { renderer } = await renderBooth(store3);
    const screensWithMap = basicMaterials(renderer).filter(
      (material) => material.map !== null
    );
    expect(screensWithMap).toHaveLength(0);
    contextSpy.mockRestore();
    getOrCreateSpy.mockRestore();
  });

  it("redraws LiveScreen immediately on BoothStore shift updates without setInterval polling", async () => {
    const setIntervalSpy = vi.spyOn(window, "setInterval");
    const store = clockedIn("store-driven-1");
    const { renderer } = await renderBooth(store);
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const screens = basicMaterials(renderer).filter((material) => material.map);
    expect(screens).toHaveLength(3);
    const before = screens.map((material) => material.map?.version ?? 0);

    // Head movement alone does not touch shift state and should not redraw screens.
    await ReactThreeTestRenderer.act(async () => {
      store.getState().moveHead({ turn: 1, dragYaw: 0, dragPitch: 0 }, 0.1);
    });
    const afterLook = screens.map((material) => material.map?.version ?? 0);
    expect(afterLook).toEqual(before);

    // Advancing shift state redraws screens immediately with no timer advancement.
    await ReactThreeTestRenderer.act(async () => {
      run(store, 2.5);
      store.getState().act({ type: "selectOrder", orderId: 1 });
    });
    const afterShift = screens.map((material) => material.map?.version ?? 0);
    expect(afterShift.every((version, i) => version > before[i])).toBe(true);
    setIntervalSpy.mockRestore();
  });

  it("skips LiveScreen redraws and readPosPicture on sub-second ticks while redrawing on whole-second and coworkerReadyAt transitions", async () => {
    const readPosSpy = vi.spyOn(posTexture, "readPosPicture");
    const store = clockedIn("e2e-5");
    const { renderer } = await renderBooth(store);

    const screens = basicMaterials(renderer).filter((material) => material.map);
    expect(screens).toHaveLength(3);
    const findScreen = (width: number) => {
      const match = screens.find((material) => {
        const image = material.map?.image as { width?: number } | undefined;
        return image?.width === width;
      });
      if (!match) throw new Error(`Expected screen texture of width ${width}`);
      return match;
    };
    const timerScreen = findScreen(256);
    const kdsScreen = findScreen(1024);
    const posScreen = findScreen(posTexture.POS_TEXTURE_WIDTH);

    // Advance until order 1 (which includes an age-locked coffee) arrives, then flag Dale.
    await ReactThreeTestRenderer.act(async () => {
      run(store, 2.5);
      store.getState().act({ type: "flagCoworker", orderId: 1 });
      // Ensure order age is mid-second so a small sub-second tick stays within the same second.
      store.getState().tick(0.05);
    });

    const initialOrder = store.getState().shift.orders[0];
    expect(initialOrder).toBeDefined();
    expect(initialOrder.coworkerReadyAt).not.toBeNull();
    const readyAt = initialOrder.coworkerReadyAt as number;

    const timerBeforeSub = timerScreen.map?.version ?? 0;
    const kdsBeforeSub = kdsScreen.map?.version ?? 0;
    const posBeforeSub = posScreen.map?.version ?? 0;
    const posCallsBeforeSub = readPosSpy.mock.calls.length;

    // Sub-second ticks within the same whole second should not redraw any screen or call readPosPicture.
    await ReactThreeTestRenderer.act(async () => {
      store.getState().tick(0.05);
      store.getState().tick(0.05);
      store.getState().tick(0.05);
    });
    expect(timerScreen.map?.version ?? 0).toBe(timerBeforeSub);
    expect(kdsScreen.map?.version ?? 0).toBe(kdsBeforeSub);
    expect(posScreen.map?.version ?? 0).toBe(posBeforeSub);
    expect(readPosSpy.mock.calls.length).toBe(posCallsBeforeSub);

    // Crossing a whole second redraws timer and KDS, but still skips POS.
    await ReactThreeTestRenderer.act(async () => {
      store.getState().tick(1.0);
    });
    expect(timerScreen.map?.version ?? 0).toBeGreaterThan(timerBeforeSub);
    expect(kdsScreen.map?.version ?? 0).toBeGreaterThan(kdsBeforeSub);
    expect(posScreen.map?.version ?? 0).toBe(posBeforeSub);
    expect(readPosSpy.mock.calls.length).toBe(posCallsBeforeSub);

    // Advance to just before coworkerReadyAt, then step across it without replacing shift.orders.
    await ReactThreeTestRenderer.act(async () => {
      while (store.getState().shift.time < readyAt - 0.15) {
        store.getState().tick(0.1);
      }
    });
    const ordersBeforeReady = store.getState().shift.orders;
    const posBeforeReady = posScreen.map?.version ?? 0;
    const kdsBeforeReady = kdsScreen.map?.version ?? 0;
    const posCallsBeforeReady = readPosSpy.mock.calls.length;

    await ReactThreeTestRenderer.act(async () => {
      const remaining = readyAt - store.getState().shift.time + 0.02;
      store.getState().tick(remaining);
    });

    expect(store.getState().shift.orders).toBe(ordersBeforeReady);
    expect(posScreen.map?.version ?? 0).toBeGreaterThan(posBeforeReady);
    expect(kdsScreen.map?.version ?? 0).toBeGreaterThan(kdsBeforeReady);
    expect(readPosSpy.mock.calls.length).toBeGreaterThan(posCallsBeforeReady);

    readPosSpy.mockRestore();
  });
});
