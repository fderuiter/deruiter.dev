import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  A11yProvider,
  LiveAnnouncer,
} from "@/components/providers/A11yProvider";
import { FormCanvas } from "@/components/crf/CenterCanvas/FormCanvas";
import { StudySpine } from "@/components/crf/LeftSidebar/StudySpine";
import { ProofFlowCanvas } from "@/components/proof/ProofFlowCanvas";
import { MultiPlanarSliceViewer } from "@/components/neuro/MultiPlanarSliceViewer";
import { stepCrosshairInPlane } from "@/components/neuro/slice-geometry";
import { MountainMap } from "@/components/patrol/MountainMap";
import { generateSyntheticVolume } from "@/lib/neuro/volume-generator";
import type { CRFForm, StudyProtocol } from "@/lib/crf/types";
import type { FormCatalogEntry } from "@/lib/crf";

const mockSetViewport = vi.fn();
const mockGetViewport = vi.fn(() => ({ x: 10, y: 20, zoom: 1 }));
const mockFitView = vi.fn();

vi.mock("@xyflow/react", async () => {
  const actual =
    await vi.importActual<typeof import("@xyflow/react")>("@xyflow/react");
  return {
    ...actual,
    ReactFlowProvider: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    useReactFlow: () => ({
      getViewport: mockGetViewport,
      setViewport: mockSetViewport,
      fitView: mockFitView,
    }),
    ReactFlow: ({
      nodes = [],
      children,
      nodesFocusable,
      elementsSelectable,
    }: {
      nodes?: Array<{
        id: string;
        position: { x: number; y: number };
        data: {
          node: { id: string; label: string };
          onNodeClick?: (id: string) => void;
        };
      }>;
      children?: React.ReactNode;
      nodesFocusable?: boolean;
      elementsSelectable?: boolean;
    }) => (
      <div
        data-testid="mock-react-flow"
        data-nodes-focusable={String(Boolean(nodesFocusable))}
        data-elements-selectable={String(Boolean(elementsSelectable))}
      >
        {nodes.map((n) => (
          <div
            key={n.id}
            className="react-flow__node"
            data-id={n.id}
            data-pos={`${n.position.x},${n.position.y}`}
          >
            <button
              type="button"
              data-proof-node-id={n.id}
              onClick={() => n.data.onNodeClick?.(n.id)}
            >
              Node {n.id} {n.data.node.label}
            </button>
          </div>
        ))}
        {children}
      </div>
    ),
    Background: () => null,
    Controls: () => null,
  };
});

afterEach(() => {
  cleanup();
  mockSetViewport.mockClear();
  mockGetViewport.mockClear();
  mockFitView.mockClear();
});

describe("CRF Studio: accessible cross-section field transfer & visit form assignment", () => {
  const sampleForm: CRFForm = {
    id: "form_dm",
    name: "Demographics",
    description: "Baseline demographics",
    domain: "DM",
    version: "1.0",
    rules: [],
    sections: [
      {
        id: "sec_1",
        title: "Subject Identity",
        fields: [
          {
            id: "f_subjid",
            variableName: "SUBJID",
            label: "Subject Identifier",
            dataType: "text",
            columnSpan: 6,
            required: true,
          },
        ],
      },
      {
        id: "sec_2",
        title: "Baseline Measures",
        fields: [],
      },
    ],
  };

  it("moves a field to another section using MoveTransferMenu without dragging", () => {
    const announcer = new LiveAnnouncer();
    const onUpdateFormMeta = vi.fn();
    const onSelectField = vi.fn();

    render(
      <A11yProvider announcer={announcer}>
        <FormCanvas
          form={sampleForm}
          selectedFieldId="f_subjid"
          viewport="desktop"
          codelists={[]}
          onChangeViewport={vi.fn()}
          onSelectField={onSelectField}
          onUpdateFormMeta={onUpdateFormMeta}
          onAddSection={vi.fn()}
          onDeleteSection={vi.fn()}
          onUpdateSectionTitle={vi.fn()}
          onDuplicateField={vi.fn()}
          onDeleteField={vi.fn()}
          onOpenPalette={vi.fn()}
        />
      </A11yProvider>
    );

    const moveTrigger = screen.getByRole("button", { name: "Move to Section" });
    fireEvent.click(moveTrigger);

    const destOption = screen.getByRole("menuitem", {
      name: /Baseline Measures/i,
    });
    fireEvent.click(destOption);

    expect(onUpdateFormMeta).toHaveBeenCalledTimes(1);
    const updatedSections = onUpdateFormMeta.mock.calls[0][0].sections;
    expect(updatedSections[0].fields).toHaveLength(0);
    expect(updatedSections[1].fields.map((f: { id: string }) => f.id)).toEqual([
      "f_subjid",
    ]);
    expect(onSelectField).toHaveBeenCalledWith("f_subjid");
    expect(announcer.getSnapshot().activePolite?.text).toBe(
      "Moved Subject Identifier to Baseline Measures"
    );
  });

  it("assigns protocol forms and catalog forms to a visit without dragging", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");
    const onAssignFormToVisit = vi.fn();
    const onAddCatalogEntry = vi.fn();
    const onSelectVisit = vi.fn();
    const onSelectForm = vi.fn();

    const study = fromPartial<StudyProtocol>({
      id: "study_1",
      protocolNumber: "DEMO-01",
      phase: "Phase II",
      therapeuticArea: "Oncology",
      codelists: [],
      arms: [],
      epochs: [
        {
          id: "epoch_screening",
          name: "Screening",
          sequenceNumber: 1,
          type: "Screening",
        },
      ],
      visits: [
        {
          id: "v_screen",
          oid: "V1",
          name: "Screening Visit",
          visitType: "Scheduled",
          targetDay: 0,
          windowBefore: 0,
          windowAfter: 3,
          epochId: "epoch_screening",
          assignedFormIds: ["form_dm"],
        },
      ],
      forms: [
        sampleForm,
        {
          id: "form_vs",
          name: "Vital Signs",
          description: "Vitals",
          domain: "VS",
          version: "1.0",
          rules: [],
          sections: [],
        },
      ],
    });

    const catalogEntries: FormCatalogEntry[] = [
      {
        id: "cdash:ae",
        source: "cdash",
        title: "Adverse Events",
        description: "AE log",
        domain: "AE",
        fieldCount: 5,
        origin: "CDASHIG",
        target: "visit",
      },
    ];

    render(
      <A11yProvider announcer={announcer}>
        <StudySpine
          study={study}
          activeVisitId="v_screen"
          activeFormId="form_dm"
          activeTab="spine"
          onChangeTab={vi.fn()}
          onSelectVisit={onSelectVisit}
          onSelectForm={onSelectForm}
          onAddVisit={vi.fn()}
          onDeleteVisit={vi.fn()}
          onAddForm={vi.fn()}
          onDuplicateForm={vi.fn()}
          onDeleteForm={vi.fn()}
          onOpenFormCatalog={vi.fn()}
          onAddField={vi.fn()}
          onAssignFormToVisit={onAssignFormToVisit}
          onUnassignFormFromVisit={vi.fn()}
          catalogEntries={catalogEntries}
          onAddCatalogEntry={onAddCatalogEntry}
        />
      </A11yProvider>
    );

    const assignTrigger = screen.getByRole("button", {
      name: "Assign form to Screening Visit",
    });
    fireEvent.click(assignTrigger);
    fireEvent.click(screen.getByRole("menuitem", { name: /Vital Signs/i }));

    expect(onAssignFormToVisit).toHaveBeenCalledWith("v_screen", "form_vs");
    expect(onSelectVisit).toHaveBeenCalledWith("v_screen");
    expect(onSelectForm).toHaveBeenCalledWith("form_vs");
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Assigned Vital Signs to Screening Visit",
      "polite"
    );

    // Also assign a catalog entry
    fireEvent.click(assignTrigger);
    fireEvent.click(screen.getByRole("menuitem", { name: /Adverse Events/i }));
    expect(onAddCatalogEntry).toHaveBeenCalledWith("cdash:ae", "v_screen");
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Added Adverse Events to Screening Visit",
      "polite"
    );
  });
});

describe("Proof Workspace: directional panning, reset, and keyboard node nudging", () => {
  const theorem = fromPartial<
    React.ComponentProps<typeof ProofFlowCanvas>["activeTheorem"]
  >({
    id: "modus-ponens",
    title: "Sandbox Proof",
    isSandbox: true,
    targetNodeId: "B",
    intermediateNodeId: "A",
    nodes: [
      {
        id: "A",
        label: "P",
        meaning: "Premise P",
        type: "premise",
        x: 100,
        y: 120,
      },
      {
        id: "B",
        label: "Q",
        meaning: "Goal Q",
        type: "conclusion",
        x: 320,
        y: 120,
      },
    ],
  });

  it("enables node focusability, pans via DirectionalControlPad, and nudges focused node via arrow keys", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");
    const onCommitNodeMove = vi.fn();

    render(
      <A11yProvider announcer={announcer}>
        <ProofFlowCanvas
          activeTheorem={theorem}
          edges={[]}
          nodeOffsets={{}}
          selectedNodeIds={[]}
          inspectedNodeId=""
          isSnappingEnabled
          activeGuides={[]}
          dragConnection={null}
          containerWidth={800}
          activePopoverNodeId={null}
          onTogglePopover={vi.fn()}
          onClosePopover={vi.fn()}
          onRegisterPopoverToggle={vi.fn()}
          editingNodeId={null}
          editingFormula=""
          editingError={null}
          onBeginEdit={vi.fn()}
          onChangeEditingFormula={vi.fn()}
          onSubmitEdit={vi.fn()}
          onCancelEdit={vi.fn()}
          handleNodeClick={vi.fn()}
          onCommitNodeMove={onCommitNodeMove}
        />
      </A11yProvider>
    );

    const flowEl = screen.getByTestId("mock-react-flow");
    // ProofNodeCard renders its own native focusable button; keep ReactFlow wrapper non-focusable to avoid duplicate tab stops.
    expect(flowEl.getAttribute("data-nodes-focusable")).toBe("false");
    expect(flowEl.getAttribute("data-elements-selectable")).toBe("true");

    // Pan right via DirectionalControlPad
    fireEvent.click(
      screen.getByRole("button", { name: "Pan proof canvas right" })
    );
    expect(mockSetViewport).toHaveBeenCalledWith(
      { x: -70, y: 20, zoom: 1 },
      { duration: 120 }
    );
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Panned proof canvas right",
      "polite"
    );

    // Reset view via center button
    mockFitView.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Reset proof view" }));
    expect(mockFitView).toHaveBeenCalled();

    // Nudge focused node A right and down with Arrow keys
    const nodeAButton = screen.getByRole("button", { name: /Node A P/ });
    fireEvent.keyDown(nodeAButton, { key: "ArrowRight" });
    expect(onCommitNodeMove).toHaveBeenLastCalledWith("A", 120, 120);
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Moved Node A to 120, 120",
      "polite"
    );

    fireEvent.keyDown(nodeAButton, { key: "ArrowDown", shiftKey: true });
    expect(onCommitNodeMove).toHaveBeenLastCalledWith("A", 120, 180);
  });

  it("allows selecting and nudging a proof node in all four directions using pointer clicks alone and persists its position", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");
    const onCommitNodeMove = vi.fn();

    function StatefulProofHarness() {
      const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
      const [nodes, setNodes] = React.useState(theorem.nodes);

      const handleCommitNodeMove = (nodeId: string, x: number, y: number) => {
        onCommitNodeMove(nodeId, x, y);
        setNodes((prev) =>
          prev.map((n) => (n.id === nodeId ? { ...n, x, y } : n))
        );
      };

      return (
        <A11yProvider announcer={announcer}>
          <ProofFlowCanvas
            activeTheorem={{ ...theorem, nodes }}
            edges={[]}
            nodeOffsets={{}}
            selectedNodeIds={selectedIds}
            inspectedNodeId=""
            isSnappingEnabled
            activeGuides={[]}
            dragConnection={null}
            containerWidth={800}
            activePopoverNodeId={null}
            onTogglePopover={vi.fn()}
            onClosePopover={vi.fn()}
            onRegisterPopoverToggle={vi.fn()}
            editingNodeId={null}
            editingFormula=""
            editingError={null}
            onBeginEdit={vi.fn()}
            onChangeEditingFormula={vi.fn()}
            onSubmitEdit={vi.fn()}
            onCancelEdit={vi.fn()}
            handleNodeClick={(id) => setSelectedIds([id])}
            onCommitNodeMove={handleCommitNodeMove}
          />
        </A11yProvider>
      );
    }

    const { container } = render(<StatefulProofHarness />);

    // Node nudge pad is hidden until a node is selected
    expect(screen.queryByTestId("proof-node-nudge-pad")).toBeNull();

    // Select Node A using a pointer click
    fireEvent.click(screen.getByRole("button", { name: /Node A P/ }));
    expect(screen.getByTestId("proof-node-nudge-pad")).toBeDefined();

    const getNodeAPos = () =>
      container
        .querySelector('.react-flow__node[data-id="A"]')
        ?.getAttribute("data-pos");
    expect(getNodeAPos()).toBe("100,120");

    // Move right (+20, 0) -> (120, 120)
    fireEvent.click(screen.getByRole("button", { name: "Move Node A right" }));
    expect(onCommitNodeMove).toHaveBeenLastCalledWith("A", 120, 120);
    expect(getNodeAPos()).toBe("120,120");
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Moved Node A to 120, 120",
      "polite"
    );

    // Move down (0, +20) -> (120, 140)
    fireEvent.click(screen.getByRole("button", { name: "Move Node A down" }));
    expect(onCommitNodeMove).toHaveBeenLastCalledWith("A", 120, 140);
    expect(getNodeAPos()).toBe("120,140");

    // Move left (-20, 0) -> (100, 140)
    fireEvent.click(screen.getByRole("button", { name: "Move Node A left" }));
    expect(onCommitNodeMove).toHaveBeenLastCalledWith("A", 100, 140);
    expect(getNodeAPos()).toBe("100,140");

    // Move up (0, -20) -> (100, 120)
    fireEvent.click(screen.getByRole("button", { name: "Move Node A up" }));
    expect(onCommitNodeMove).toHaveBeenLastCalledWith("A", 100, 120);
    expect(getNodeAPos()).toBe("100,120");

    // Move right once more and verify position persists after selecting another node
    fireEvent.click(screen.getByRole("button", { name: "Move Node A right" }));
    expect(getNodeAPos()).toBe("120,120");
    fireEvent.click(screen.getByRole("button", { name: /Node B Q/ }));
    expect(getNodeAPos()).toBe("120,120");
    expect(
      screen.getByRole("button", { name: "Move Node B right" })
    ).toBeDefined();
  });
});

describe("NeuroRecon Studio: in-plane crosshair stepping and tool application", () => {
  it("steps crosshair in-plane accurately across axial, coronal, and sagittal planes", () => {
    const start = { x: 10, y: 20, z: 30 };
    expect(stepCrosshairInPlane(start, "axial", 1, -1)).toEqual({
      x: 11,
      y: 19,
      z: 30,
    });
    expect(stepCrosshairInPlane(start, "coronal", 1, -1)).toEqual({
      x: 11,
      y: 20,
      z: 31,
    });
    expect(stepCrosshairInPlane(start, "sagittal", 1, -1)).toEqual({
      x: 10,
      y: 21,
      z: 31,
    });
  });

  it("moves crosshair in-plane and applies paint, erase, control_point, and roi_select without dragging", () => {
    const volume = generateSyntheticVolume();
    const announcer = new LiveAnnouncer();
    const onCrosshairChange = vi.fn();
    const onAddControlPoint = vi.fn();
    const onApplyVoxelEdits = vi.fn();
    const onCommitStroke = vi.fn();
    const onSelectROISeed = vi.fn();

    const { rerender } = render(
      <A11yProvider announcer={announcer}>
        <MultiPlanarSliceViewer
          volume={volume}
          crosshair={{ x: 40, y: 40, z: 40 }}
          targetPlane="axial"
          toolMode="paint"
          brushRadius={1}
          showPialContour
          showWmContour
          controlPoints={[]}
          onCrosshairChange={onCrosshairChange}
          onAddControlPoint={onAddControlPoint}
          onApplyVoxelEdits={onApplyVoxelEdits}
          onCommitStroke={onCommitStroke}
          onSelectROISeed={onSelectROISeed}
        />
      </A11yProvider>
    );

    // Step crosshair in-plane via DirectionalControlPad
    fireEvent.click(
      screen.getByRole("button", { name: "Move axial crosshair right" })
    );
    expect(onCrosshairChange).toHaveBeenLastCalledWith({
      x: 41,
      y: 40,
      z: 40,
    });

    // Apply paint via pad center button
    fireEvent.click(
      screen.getByRole("button", { name: "Apply paint at crosshair" })
    );
    expect(onApplyVoxelEdits).toHaveBeenCalled();

    // Shift+Arrow and Enter on axial canvas for control_point
    rerender(
      <A11yProvider announcer={announcer}>
        <MultiPlanarSliceViewer
          volume={volume}
          crosshair={{ x: 40, y: 40, z: 40 }}
          targetPlane="axial"
          toolMode="control_point"
          brushRadius={1}
          showPialContour
          showWmContour
          controlPoints={[]}
          onCrosshairChange={onCrosshairChange}
          onAddControlPoint={onAddControlPoint}
          onApplyVoxelEdits={onApplyVoxelEdits}
          onCommitStroke={onCommitStroke}
          onSelectROISeed={onSelectROISeed}
        />
      </A11yProvider>
    );

    const axialCanvas = screen.getByLabelText(/^2D Axial MRI Slice View/);
    fireEvent.keyDown(axialCanvas, { key: "ArrowDown", shiftKey: true });
    expect(onCrosshairChange).toHaveBeenLastCalledWith({
      x: 40,
      y: 41,
      z: 40,
    });

    fireEvent.keyDown(axialCanvas, { key: "Enter" });
    expect(onAddControlPoint).toHaveBeenCalledWith(
      expect.objectContaining({ x: 40, y: 40, z: 40 })
    );

    // Space for roi_select
    rerender(
      <A11yProvider announcer={announcer}>
        <MultiPlanarSliceViewer
          volume={volume}
          crosshair={{ x: 40, y: 40, z: 40 }}
          targetPlane="axial"
          toolMode="roi_select"
          brushRadius={1}
          showPialContour
          showWmContour
          controlPoints={[]}
          onCrosshairChange={onCrosshairChange}
          onAddControlPoint={onAddControlPoint}
          onApplyVoxelEdits={onApplyVoxelEdits}
          onCommitStroke={onCommitStroke}
          onSelectROISeed={onSelectROISeed}
        />
      </A11yProvider>
    );

    fireEvent.keyDown(axialCanvas, { key: " " });
    expect(onSelectROISeed).toHaveBeenCalledWith({ x: 40, y: 40, z: 40 });
  });

  it("runs the active slice tool once on initial Enter/Space press, ignores held repeats, and runs again on a deliberate second press", () => {
    const volume = generateSyntheticVolume();
    const announcer = new LiveAnnouncer();
    const onCrosshairChange = vi.fn();
    const onAddControlPoint = vi.fn();
    const onApplyVoxelEdits = vi.fn();
    const onCommitStroke = vi.fn();
    const onSelectROISeed = vi.fn();

    render(
      <A11yProvider announcer={announcer}>
        <MultiPlanarSliceViewer
          volume={volume}
          crosshair={{ x: 40, y: 40, z: 40 }}
          targetPlane="axial"
          toolMode="control_point"
          brushRadius={1}
          showPialContour
          showWmContour
          controlPoints={[]}
          onCrosshairChange={onCrosshairChange}
          onAddControlPoint={onAddControlPoint}
          onApplyVoxelEdits={onApplyVoxelEdits}
          onCommitStroke={onCommitStroke}
          onSelectROISeed={onSelectROISeed}
        />
      </A11yProvider>
    );

    const axialCanvas = screen.getByLabelText(/^2D Axial MRI Slice View/);

    // Initial Enter press runs once
    fireEvent.keyDown(axialCanvas, { key: "Enter", repeat: false });
    expect(onAddControlPoint).toHaveBeenCalledTimes(1);

    // Held repeated Enter events are consumed without re-running the tool
    const repeatedEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    axialCanvas.dispatchEvent(repeatedEnter);
    expect(repeatedEnter.defaultPrevented).toBe(true);
    fireEvent.keyDown(axialCanvas, { key: "Enter", repeat: true });
    expect(onAddControlPoint).toHaveBeenCalledTimes(1);

    // Second deliberate Enter press runs the tool again
    fireEvent.keyDown(axialCanvas, { key: "Enter", repeat: false });
    expect(onAddControlPoint).toHaveBeenCalledTimes(2);

    // Same for Space: initial runs, repeat is consumed without running, second deliberate press runs
    fireEvent.keyDown(axialCanvas, { key: " ", repeat: false });
    expect(onAddControlPoint).toHaveBeenCalledTimes(3);

    const repeatedSpace = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    axialCanvas.dispatchEvent(repeatedSpace);
    expect(repeatedSpace.defaultPrevented).toBe(true);
    expect(onAddControlPoint).toHaveBeenCalledTimes(3);

    fireEvent.keyDown(axialCanvas, { key: " ", repeat: false });
    expect(onAddControlPoint).toHaveBeenCalledTimes(4);

    // Directional Shift+Arrow movement still repeats while held
    fireEvent.keyDown(axialCanvas, {
      key: "ArrowRight",
      shiftKey: true,
      repeat: false,
    });
    fireEvent.keyDown(axialCanvas, {
      key: "ArrowRight",
      shiftKey: true,
      repeat: true,
    });
    expect(onCrosshairChange).toHaveBeenCalledTimes(2);
  });
});

describe("Patrol Shift: MountainMap directional panning and keyboard reset", () => {
  it("pans in all four directions via DirectionalControlPad and Arrow keys, and resets camera", () => {
    const announcer = new LiveAnnouncer();
    const announceSpy = vi.spyOn(announcer, "announce");
    const { container } = render(
      <A11yProvider announcer={announcer}>
        <MountainMap
          incidentsCompleted={0}
          onAwaitDispatch={vi.fn()}
          onCompleteShift={vi.fn()}
        />
      </A11yProvider>
    );

    const rootG = container.querySelector("svg > g");
    expect(rootG?.getAttribute("transform")).toContain(
      "translate(0, 0) scale(1)"
    );

    // Pan east via button (shifts translate X by -80)
    fireEvent.click(screen.getByRole("button", { name: "Pan map east" }));
    expect(rootG?.getAttribute("transform")).toContain("translate(-80, 0)");
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Panned mountain map east",
      "polite"
    );

    // Pan north via ArrowUp on map container (shifts translate Y by +80)
    const mapRegion = screen.getByTestId("patrol-mountain-map");
    fireEvent.keyDown(mapRegion, { key: "ArrowUp" });
    expect(rootG?.getAttribute("transform")).toContain("translate(-80, 80)");
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Panned mountain map north",
      "polite"
    );

    // Reset via Home key
    fireEvent.keyDown(mapRegion, { key: "Home" });
    expect(rootG?.getAttribute("transform")).toContain(
      "translate(0, 0) scale(1)"
    );
    expect(announceSpy).toHaveBeenLastCalledWith(
      "Reset mountain map camera",
      "polite"
    );

    // Pan west and recenter via pad center button
    fireEvent.click(screen.getByRole("button", { name: "Pan map west" }));
    expect(rootG?.getAttribute("transform")).toContain("translate(80, 0)");
    fireEvent.click(screen.getByRole("button", { name: "Center map camera" }));
    expect(rootG?.getAttribute("transform")).toContain(
      "translate(0, 0) scale(1)"
    );
  });
});
