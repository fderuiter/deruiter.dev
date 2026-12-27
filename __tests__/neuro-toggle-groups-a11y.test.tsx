// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import * as THREE from "three";
import { ToggleButton, ToggleGroup } from "@/components/ui/ToggleGroup";
import { NeuroToolbar } from "@/components/neuro/NeuroToolbar";
import { Brain3DViewer } from "@/components/neuro/Brain3DViewer";
import { NeuroReconClient } from "@/components/neuro/NeuroReconClient";
import type { NeuroEditLayer, SurfaceMode, ToolMode } from "@/lib/neuro/types";

class MockWebGLRenderer {
  domElement = document.createElement("canvas");
  setSize = vi.fn();
  setPixelRatio = vi.fn();
  render = vi.fn();
  dispose = vi.fn();
}

vi.mock("@/lib/neuro/engine-loader", () => {
  const fakeThree = {
    ...THREE,
    WebGLRenderer: function MockRendererCtor() {
      return new MockWebGLRenderer();
    },
  };
  return {
    loadGraphicsEngine: vi.fn(async () => fakeThree),
    createMeshGroupFromBuffers: vi.fn(() => new THREE.Group()),
  };
});

vi.mock("@/lib/neuro/mesh-generator", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/neuro/mesh-generator")
  >("@/lib/neuro/mesh-generator");
  return {
    ...actual,
    createCorticalSurfaceMeshBuffersAsync: vi.fn(async () => ({})),
    getAnatomicalParcelAtCoordinate: vi.fn(() => null),
  };
});

vi.mock("@/lib/neuro/asset-loader", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/neuro/asset-loader")
  >("@/lib/neuro/asset-loader");
  return {
    ...actual,
    loadExternalBrainBuffers: vi.fn(() => new Promise(() => {})),
  };
});

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playClick: vi.fn(),
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
    playAutocomplete: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ToggleGroup and ToggleButton primitives", () => {
  it("renders role=group with aria-label or aria-labelledby and enforces type=button and aria-pressed", () => {
    render(
      <>
        <span id="custom-group-heading">Custom group</span>
        <ToggleGroup aria-labelledby="custom-group-heading">
          <ToggleButton pressed tooltip="First hint">
            First
          </ToggleButton>
          <ToggleButton pressed={false} disabled tooltip="Disabled hint">
            Second
          </ToggleButton>
        </ToggleGroup>
      </>
    );

    const group = screen.getByRole("group", { name: "Custom group" });
    const first = within(group).getByRole("button", { name: "First" });
    const second = within(group).getByRole("button", { name: "Second" });

    expect(first.getAttribute("type")).toBe("button");
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(first.dataset.tooltip).toBe("First hint");

    expect(second.getAttribute("type")).toBe("button");
    expect(second.getAttribute("aria-pressed")).toBe("false");
    expect(second.hasAttribute("disabled")).toBe(true);
    expect(second.dataset.tooltip).toBe("Disabled hint");
  });
});

describe("NeuroToolbar accessible toggle groups", () => {
  function ToolbarHarness() {
    const [toolMode, setToolMode] = useState<ToolMode>("inspect");
    const [brushRadius, setBrushRadius] = useState(2);
    const [activeLayer, setActiveLayer] = useState<NeuroEditLayer>("brainmask");
    const [showPialContour, setShowPialContour] = useState(true);
    const [showWmContour, setShowWmContour] = useState(false);
    const [showOverlayMask, setShowOverlayMask] = useState(true);

    return (
      <NeuroToolbar
        toolMode={toolMode}
        brushRadius={brushRadius}
        activeLayer={activeLayer}
        hasOverlayMask
        overlayMaskName="lesion.nii"
        showPialContour={showPialContour}
        showWmContour={showWmContour}
        showOverlayMask={showOverlayMask}
        isProcessing={false}
        onToolModeChange={setToolMode}
        onBrushRadiusChange={setBrushRadius}
        onActiveLayerChange={setActiveLayer}
        onTogglePialContour={() => setShowPialContour((prev) => !prev)}
        onToggleWmContour={() => setShowWmContour((prev) => !prev)}
        onToggleOverlayMask={() => setShowOverlayMask((prev) => !prev)}
        onRunRecon={vi.fn()}
        onReset={vi.fn()}
        onOpenFieldManual={vi.fn()}
      />
    );
  }

  it("exposes group names, type=button, and dynamic aria-pressed across tool, brush, layer, and contour groups", () => {
    render(<ToolbarHarness />);

    const toolGroup = screen.getByRole("group", { name: "Editing tools" });
    const inspectBtn = within(toolGroup).getByRole("button", {
      name: /Inspect/i,
    });
    const paintBtn = within(toolGroup).getByRole("button", { name: /Paint/i });

    expect(inspectBtn.getAttribute("type")).toBe("button");
    expect(inspectBtn.getAttribute("aria-pressed")).toBe("true");
    expect(paintBtn.getAttribute("type")).toBe("button");
    expect(paintBtn.getAttribute("aria-pressed")).toBe("false");
    expect(paintBtn.dataset.tooltip).toContain("Voxel Paint Brush");

    fireEvent.click(paintBtn);
    expect(inspectBtn.getAttribute("aria-pressed")).toBe("false");
    expect(paintBtn.getAttribute("aria-pressed")).toBe("true");

    // Brush radius group
    const brushGroup = screen.getByRole("group", { name: "Brush radius" });
    const radius2 = within(brushGroup).getByRole("button", {
      name: "Brush radius 2",
    });
    const radius3 = within(brushGroup).getByRole("button", {
      name: "Brush radius 3",
    });
    expect(radius2.getAttribute("type")).toBe("button");
    expect(radius2.getAttribute("aria-pressed")).toBe("true");
    expect(radius3.getAttribute("type")).toBe("button");
    expect(radius3.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(radius3);
    expect(radius2.getAttribute("aria-pressed")).toBe("false");
    expect(radius3.getAttribute("aria-pressed")).toBe("true");

    // Edit layer group
    const layerGroup = screen.getByRole("group", { name: "Edit layer" });
    const brainmaskBtn = within(layerGroup).getByRole("button", {
      name: "Edit Brainmask layer",
    });
    const wmLayerBtn = within(layerGroup).getByRole("button", {
      name: "Edit WM layer",
    });
    expect(brainmaskBtn.getAttribute("type")).toBe("button");
    expect(brainmaskBtn.getAttribute("aria-pressed")).toBe("true");
    expect(wmLayerBtn.getAttribute("type")).toBe("button");
    expect(wmLayerBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(wmLayerBtn);
    expect(brainmaskBtn.getAttribute("aria-pressed")).toBe("false");
    expect(wmLayerBtn.getAttribute("aria-pressed")).toBe("true");

    // Surface contour overlays group
    const contourGroup = screen.getByRole("group", {
      name: "Surface contour overlays",
    });
    const pialBtn = within(contourGroup).getByRole("button", {
      name: /Pial \(Red\)/i,
    });
    const wmBtn = within(contourGroup).getByRole("button", {
      name: /WM \(Yellow\)/i,
    });
    const overlayBtn = within(contourGroup).getByRole("button", {
      name: /Overlay \(lesion\.nii\): toggle mask visibility/i,
    });

    expect(pialBtn.getAttribute("type")).toBe("button");
    expect(pialBtn.getAttribute("aria-pressed")).toBe("true");
    expect(wmBtn.getAttribute("type")).toBe("button");
    expect(wmBtn.getAttribute("aria-pressed")).toBe("false");
    expect(overlayBtn.getAttribute("type")).toBe("button");
    expect(overlayBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(pialBtn);
    fireEvent.click(wmBtn);
    fireEvent.click(overlayBtn);

    expect(pialBtn.getAttribute("aria-pressed")).toBe("false");
    expect(wmBtn.getAttribute("aria-pressed")).toBe("true");
    expect(overlayBtn.getAttribute("aria-pressed")).toBe("false");
  });
});

describe("Brain3DViewer accessible toggle groups", () => {
  function ViewerHarness() {
    const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>("pial");
    return (
      <Brain3DViewer
        surfaceMode={surfaceMode}
        crosshair={{ x: 48, y: 48, z: 48 }}
        onSurfaceChange={setSurfaceMode}
      />
    );
  }

  it("exposes labeled groups and dynamic aria-pressed for surface mode, hemisphere filter, and wireframe", () => {
    render(<ViewerHarness />);

    const surfaceGroup = screen.getByRole("group", {
      name: "3D surface mode",
    });
    const pialBtn = within(surfaceGroup).getByRole("button", { name: /pial/i });
    const inflatedBtn = within(surfaceGroup).getByRole("button", {
      name: /inflated/i,
    });

    expect(pialBtn.getAttribute("type")).toBe("button");
    expect(pialBtn.getAttribute("aria-pressed")).toBe("true");
    expect(inflatedBtn.getAttribute("type")).toBe("button");
    expect(inflatedBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(inflatedBtn);
    expect(pialBtn.getAttribute("aria-pressed")).toBe("false");
    expect(inflatedBtn.getAttribute("aria-pressed")).toBe("true");

    const hemiGroup = screen.getByRole("group", { name: "Hemisphere filter" });
    const bothBtn = within(hemiGroup).getByRole("button", { name: "Both" });
    const leftBtn = within(hemiGroup).getByRole("button", {
      name: "Left (lh)",
    });
    const rightBtn = within(hemiGroup).getByRole("button", {
      name: "Right (rh)",
    });

    expect(bothBtn.getAttribute("type")).toBe("button");
    expect(bothBtn.getAttribute("aria-pressed")).toBe("true");
    expect(leftBtn.getAttribute("type")).toBe("button");
    expect(leftBtn.getAttribute("aria-pressed")).toBe("false");
    expect(rightBtn.getAttribute("type")).toBe("button");
    expect(rightBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(leftBtn);
    expect(bothBtn.getAttribute("aria-pressed")).toBe("false");
    expect(leftBtn.getAttribute("aria-pressed")).toBe("true");

    const wireframeBtn = screen.getByRole("button", { name: /Wireframe/i });
    expect(wireframeBtn.getAttribute("type")).toBe("button");
    expect(wireframeBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(wireframeBtn);
    expect(wireframeBtn.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("NeuroReconClient accessible toggle groups", () => {
  it("exposes labeled groups and dynamic aria-pressed for dataset source, defect scenarios, and viewport layout", async () => {
    await act(async () => {
      render(<NeuroReconClient />);
    });

    // Dataset source group
    const datasetGroup = screen.getByRole("group", { name: "Dataset source" });
    const qaBtn = within(datasetGroup).getByRole("button", {
      name: "QA Scenarios",
    });
    const mniBtn = within(datasetGroup).getByRole("button", {
      name: "MNI152 (Synthetic)",
    });
    expect(qaBtn.getAttribute("type")).toBe("button");
    expect(qaBtn.getAttribute("aria-pressed")).toBe("true");
    expect(mniBtn.getAttribute("type")).toBe("button");
    expect(mniBtn.getAttribute("aria-pressed")).toBe("false");
    expect(mniBtn.dataset.tooltip).toBeTruthy();

    // Defect scenarios group
    const scenarioGroup = screen.getByRole("group", {
      name: "Defect scenarios",
    });
    const case01Btn = within(scenarioGroup).getByRole("button", {
      name: /Case 01/i,
    });
    const case02Btn = within(scenarioGroup).getByRole("button", {
      name: /Case 02/i,
    });
    expect(case01Btn.getAttribute("type")).toBe("button");
    expect(case01Btn.getAttribute("aria-pressed")).toBe("true");
    expect(case02Btn.getAttribute("type")).toBe("button");
    expect(case02Btn.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      fireEvent.click(case02Btn);
    });
    expect(case01Btn.getAttribute("aria-pressed")).toBe("false");
    expect(case02Btn.getAttribute("aria-pressed")).toBe("true");

    // Switching dataset to MNI152 updates dataset aria-pressed state
    await act(async () => {
      fireEvent.click(mniBtn);
    });
    expect(qaBtn.getAttribute("aria-pressed")).toBe("false");
    expect(mniBtn.getAttribute("aria-pressed")).toBe("true");

    // Viewport layout group
    const layoutGroup = screen.getByRole("group", { name: "Viewport layout" });
    const splitBtn = within(layoutGroup).getByRole("button", {
      name: "Split 3D/2D",
    });
    const only3dBtn = within(layoutGroup).getByRole("button", {
      name: "3D Only",
    });
    const only2dBtn = within(layoutGroup).getByRole("button", {
      name: "2D Only",
    });
    expect(splitBtn.getAttribute("type")).toBe("button");
    expect(splitBtn.getAttribute("aria-pressed")).toBe("true");
    expect(only3dBtn.getAttribute("type")).toBe("button");
    expect(only3dBtn.getAttribute("aria-pressed")).toBe("false");
    expect(only2dBtn.getAttribute("type")).toBe("button");
    expect(only2dBtn.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      fireEvent.click(only3dBtn);
    });
    expect(splitBtn.getAttribute("aria-pressed")).toBe("false");
    expect(only3dBtn.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      fireEvent.click(only2dBtn);
    });
    expect(only3dBtn.getAttribute("aria-pressed")).toBe("false");
    expect(only2dBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
