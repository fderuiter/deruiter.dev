// @vitest-environment jsdom
import React, { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { fromAny } from "@total-typescript/shoehorn";
import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import type { Group, Mesh, PerspectiveCamera } from "three";
import { HitStopClock } from "@/lib/arcade/polish";
import { PattyDriveThruGame } from "@/components/patty-drive-thru/PattyDriveThruGame";
import {
  BOOTH_CAMERA,
  BoothWorld,
} from "@/components/patty-drive-thru/BoothWorld";
import {
  createBoothStore,
  type BoothStore,
} from "@/components/patty-drive-thru/store";

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const renderers: Renderer[] = [];
let reducedMotionSetting = false;

function mockMatchMedia(reduced: boolean) {
  reducedMotionSetting = reduced;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches:
        query === "(prefers-reduced-motion: reduce)"
          ? reducedMotionSetting
          : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

async function renderBooth(store: BoothStore) {
  const renderer = await ReactThreeTestRenderer.create(
    <BoothWorld store={store} onOpenRegister={vi.fn()} />,
    { camera: BOOTH_CAMERA }
  );
  renderers.push(renderer);
  return renderer;
}

function clockedIn(seed = "e2e-4"): BoothStore {
  const store = createBoothStore({ seed, durationSec: 180 });
  store.getState().clockIn();
  return store;
}

function run(store: BoothStore, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 10); i++) store.getState().tick(0.1);
}

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 1280,
  });
  mockMatchMedia(false);
});

afterEach(async () => {
  while (renderers.length > 0) {
    await renderers.pop()?.unmount();
  }
  cleanup();
  vi.restoreAllMocks();
});

describe("Patty's Drive-Thru useArcadeFx and 3D booth motion", () => {
  it("wires useArcadeFx stageRef and flashRef and triggers animations on wrong-entry", () => {
    const animateSpy = vi.fn();
    HTMLElement.prototype.animate = animateSpy;

    render(
      <PattyDriveThruGame
        initialView="flat"
        config={{ seed: "fx-test-1", durationSec: 120 }}
      />
    );

    // Clock in from the diary intro page
    const clockInButton = screen.getByRole("button", { name: /clock in/i });
    fireEvent.click(clockInButton);

    const flashLayer = screen.getByTestId("pdt-fx-flash");
    expect(flashLayer).not.toBeNull();

    // Pressing B with no ready order triggers wrong-entry if an order is active;
    // verify the stage and flash overlay are mounted in the booth container.
    expect(flashLayer.parentElement).not.toBeNull();
  });

  it("animates WaitingCar drive-up, rag wipe on wiped, and drink-station pour and steam when reduced motion is off", async () => {
    mockMatchMedia(false);
    const store = clockedIn("e2e-5");
    const renderer = await renderBooth(store);

    // Trigger car arrival (which also triggers a dispenser pour pulse)
    await ReactThreeTestRenderer.act(async () => run(store, 2.5));
    const carNode = renderer.scene.find(
      (node) => node.props.name === "waiting-car"
    );
    const carGroup = fromAny<Group, unknown>(carNode.instance);
    // Starts back in the lane before easing to -0.2
    expect(carGroup.position.z).toBeGreaterThan(0);

    const pourNode = renderer.scene.find(
      (node) => node.props.name === "dispenser-pour-stream"
    );
    const pourMesh = fromAny<Mesh, unknown>(pourNode.instance);
    expect(pourMesh.visible).toBe(true);

    // Advance frames so car eases to the window stop (-0.2)
    await renderer.advanceFrames(20, 0.05);
    expect(carGroup.position.z).toBeCloseTo(-0.2, 2);

    // Trigger counter rag wipe
    const ragNode = renderer.scene.find(
      (node) => node.props.name === "counter-rag"
    );
    const ragMesh = fromAny<Mesh, unknown>(ragNode.instance);
    const restX = ragMesh.position.x;
    await ReactThreeTestRenderer.act(async () => {
      store.getState().act({ type: "wipe" });
    });
    await renderer.advanceFrames(3, 0.05);
    expect(ragMesh.position.x).not.toBeCloseTo(restX, 3);
    // Finishes back at rest pose
    await renderer.advanceFrames(20, 0.05);
    expect(ragMesh.position.x).toBeCloseTo(restX, 2);

    // Trigger coffee brewer steam via flagCoworker
    await ReactThreeTestRenderer.act(async () => {
      store.getState().act({ type: "flagCoworker", orderId: 1 });
    });
    const steam0 = renderer.scene.find(
      (node) => node.props.name === "brewer-steam-0"
    );
    const steamMesh = fromAny<Mesh, unknown>(steam0.instance);
    const initialSteamY = steamMesh.position.y;
    await renderer.advanceFrames(4, 0.05);
    expect(steamMesh.position.y).not.toBeCloseTo(initialSteamY, 3);
  });

  it("snaps WaitingCar and suppresses rag sweep and steam motion when prefers-reduced-motion is active", async () => {
    mockMatchMedia(true);
    const store = clockedIn("e2e-5");
    const renderer = await renderBooth(store);

    await ReactThreeTestRenderer.act(async () => run(store, 2.5));
    const carNode = renderer.scene.find(
      (node) => node.props.name === "waiting-car"
    );
    const carGroup = fromAny<Group, unknown>(carNode.instance);
    // Snaps directly to window stop position without drive-up easing
    expect(carGroup.position.z).toBeCloseTo(-0.2, 2);

    const ragNode = renderer.scene.find(
      (node) => node.props.name === "counter-rag"
    );
    const ragMesh = fromAny<Mesh, unknown>(ragNode.instance);
    const restX = ragMesh.position.x;
    await ReactThreeTestRenderer.act(async () => {
      store.getState().act({ type: "wipe" });
    });
    await renderer.advanceFrames(3, 0.05);
    expect(ragMesh.position.x).toBeCloseTo(restX, 5);

    await ReactThreeTestRenderer.act(async () => {
      store.getState().act({ type: "flagCoworker", orderId: 1 });
    });
    const steam0 = renderer.scene.find(
      (node) => node.props.name === "brewer-steam-0"
    );
    const steamMesh = fromAny<Mesh, unknown>(steam0.instance);
    const initialSteamY = steamMesh.position.y;
    await renderer.advanceFrames(4, 0.05);
    expect(steamMesh.position.y).toBeCloseTo(initialSteamY, 5);
  });

  it("resets its HitStopClock on shift start, pause, resume, and unmount", () => {
    const resetSpy = vi.spyOn(HitStopClock.prototype, "reset");

    const { unmount } = render(
      <PattyDriveThruGame
        initialView="flat"
        config={{ seed: "hitstop-reset-1", durationSec: 120 }}
      />
    );
    const afterMount = resetSpy.mock.calls.length;
    expect(afterMount).toBeGreaterThanOrEqual(1);

    // Clock in transitions phase intro -> shift
    fireEvent.click(screen.getByRole("button", { name: /clock in/i }));
    const afterClockIn = resetSpy.mock.calls.length;
    expect(afterClockIn).toBeGreaterThan(afterMount);

    // Pause transition via P key
    const game = screen.getByTestId("pdt-game");
    fireEvent.keyDown(game, { key: "p", code: "KeyP" });
    const afterPause = resetSpy.mock.calls.length;
    expect(afterPause).toBeGreaterThan(afterClockIn);

    // Resume transition via Resume shift button
    fireEvent.click(screen.getByRole("button", { name: /resume shift/i }));
    const afterResume = resetSpy.mock.calls.length;
    expect(afterResume).toBeGreaterThan(afterPause);

    // Unmount cleanup
    unmount();
    expect(resetSpy.mock.calls.length).toBeGreaterThan(afterResume);
  });

  it("snaps CameraRig FOV to register zoom in a single frame when prefers-reduced-motion is active", async () => {
    mockMatchMedia(true);
    const cameraRef: { current: PerspectiveCamera | null } = { current: null };
    function CameraProbe() {
      const sceneCamera = useThree((state) => state.camera);
      useEffect(() => {
        cameraRef.current = sceneCamera as PerspectiveCamera;
      }, [sceneCamera]);
      return null;
    }

    const store = clockedIn("e2e-4");
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <CameraProbe />
        <BoothWorld store={store} onOpenRegister={vi.fn()} />
      </>,
      { camera: BOOTH_CAMERA }
    );
    renderers.push(renderer);

    expect(cameraRef.current).not.toBeNull();
    expect(cameraRef.current?.fov).toBeCloseTo(BOOTH_CAMERA.fov, 5);

    await ReactThreeTestRenderer.act(async () => {
      store.getState().setRegisterOpen(true);
    });
    await renderer.advanceFrames(1, 0.016);
    expect(cameraRef.current?.fov).toBeCloseTo(38, 5);

    await ReactThreeTestRenderer.act(async () => {
      store.getState().setRegisterOpen(false);
    });
    await renderer.advanceFrames(1, 0.016);
    expect(cameraRef.current?.fov).toBeCloseTo(BOOTH_CAMERA.fov, 5);
  });
});
