import React from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { ProofWorkspaceClient } from "@/app/proof/ProofWorkspaceClient";
import {
  ProofNodeCard,
  type ProofFlowNode,
} from "@/components/proof/ProofNodeCard";
import { ProofLedger } from "@/components/proof/ProofLedger";
import { THEOREMS, type LedgerStep } from "@/lib/proof";

beforeAll(async () => {
  globalThis.Worker = class {
    postMessage = vi.fn();
    terminate = vi.fn();
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
  } as unknown as typeof Worker;
  const { unmount } = render(<ProofWorkspaceClient />);
  await screen.findByRole("button", { name: /^Node A / }, { timeout: 10000 });
  unmount();
  cleanup();
});

beforeEach(() => {
  window.history.replaceState(null, "", "/proof");
  vi.stubGlobal(
    "Worker",
    class {
      postMessage = vi.fn();
      terminate = vi.fn();
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Proof graph keyboard controls (#1228)", () => {
  it("names and focuses node controls, connects them, and reports actual completion", () => {
    render(<ProofWorkspaceClient />);
    const intermediate = screen.getByRole("button", {
      name: /^Node C PROVEN Q .* intermediate$/,
    });
    const goal = screen.getByRole("button", {
      name: /^Node E PENDING R .* conclusion$/,
    });
    expect(goal.getAttribute("aria-label")).toBeNull();
    intermediate.focus();
    fireEvent.click(intermediate);
    expect(intermediate.getAttribute("aria-pressed")).toBe("true");
    goal.focus();
    fireEvent.click(goal);
    expect(
      screen.getByRole("button", {
        name: /^Node E PENDING R .* conclusion$/,
      })
    ).toBe(goal);
    const premise = screen.getByRole("button", {
      name: /^Node D GIVEN Q → R .* premise$/,
    });
    premise.focus();
    fireEvent.click(premise);
    goal.focus();
    fireEvent.click(goal);
    expect(
      screen.getByRole("button", {
        name: /^Node E PROVEN R .* conclusion$/,
      })
    ).toBe(goal);
    expect(document.activeElement).toBe(goal);
  });

  it("enforces 24px fine-pointer and 44px coarse-pointer hit targets on ProofNodeCard target Handle and ProofLedger delete button", () => {
    const sampleTheorem = Object.values(THEOREMS)[0];
    const nodeData: ProofFlowNode["data"] = {
      node: sampleTheorem.nodes[0],
      isSelected: false,
      isInspected: false,
      isGivenPremise: true,
      isNodeProven: true,
      isDimmed: false,
      isHoveredInDrag: false,
      dragIsValid: false,
      compatibleBadgeLabel: null,
      isFallacyTargetNode: false,
      currentFallacy: null,
      hasCommittedFallacyEdge: false,
      isPopoverOpen: false,
      isSandbox: false,
      isEditing: false,
      editingFormula: "",
      editingError: null,
      canEditSandboxNode: false,
      onNodeClick: vi.fn(),
      onTogglePopover: vi.fn(),
      onClosePopover: vi.fn(),
      onBeginEdit: vi.fn(),
      onChangeEditingFormula: vi.fn(),
      onSubmitEdit: vi.fn(),
      onCancelEdit: vi.fn(),
    };

    const { container: cardContainer } = render(
      <ReactFlowProvider>
        <ProofNodeCard
          id="B"
          type="proofNode"
          data={nodeData}
          selected={false}
          zIndex={0}
          isConnectable={true}
          positionAbsoluteX={0}
          positionAbsoluteY={0}
          dragging={false}
          selectable={true}
          deletable={false}
          draggable={true}
        />
      </ReactFlowProvider>
    );

    const targetHandle = cardContainer.querySelector(
      ".react-flow__handle.target"
    );
    expect(targetHandle).not.toBeNull();
    expect(targetHandle?.className).toContain("!w-6");
    expect(targetHandle?.className).toContain("!h-6");
    expect(targetHandle?.className).toContain("!-left-3");
    expect(targetHandle?.className).toContain("pointer-coarse:!w-11");
    expect(targetHandle?.className).toContain("pointer-coarse:!h-11");
    expect(targetHandle?.className).toContain("pointer-coarse:!-left-[22px]");
    expect(targetHandle?.querySelector("span")?.className).toContain("w-3 h-3");

    const ledgerSteps: LedgerStep[] = [
      {
        stepNumber: 3,
        nodeId: "C",
        formula: "Q",
        rule: "Modus Ponens",
        premises: "1, 2",
        plainEnglish: "Derived Q from P and P -> Q",
        isGiven: false,
        isProven: true,
        isDeletable: true,
      },
    ];
    render(
      <ProofLedger
        activeTab="ledger"
        setActiveTab={vi.fn()}
        mobileActiveView="ledger"
        setMobileActiveView={vi.fn()}
        deductionLedger={ledgerSteps}
        handleDeleteStep={vi.fn()}
        activeTheorem={sampleTheorem}
        currentFallacy={null}
        setCurrentFallacy={vi.fn()}
      />
    );

    const deleteStepBtn = screen.getByRole("button", {
      name: "Delete Step 3 and prune downstream dependencies",
    });
    expect(deleteStepBtn.className).toContain("inline-flex");
    expect(deleteStepBtn.className).toContain("items-center");
    expect(deleteStepBtn.className).toContain("justify-center");
    expect(deleteStepBtn.className).toContain("min-h-6");
    expect(deleteStepBtn.className).toContain("min-w-6");
    expect(deleteStepBtn.className).toContain("pointer-coarse:min-h-11");
    expect(deleteStepBtn.className).toContain("pointer-coarse:min-w-11");
  });
});
