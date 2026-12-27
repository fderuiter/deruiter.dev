// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  buildRovingPanelId,
  buildRovingTabId,
  buildRovingTabpanelProps,
  useRovingTablist,
  type TablistOrientation,
} from "@/hooks/useRovingTablist";

afterEach(cleanup);

function TablistHarness({
  initialTabs = ["alpha", "beta", "gamma"],
  initialActive = "alpha",
  orientation = "horizontal",
  idPrefix,
  onSelectSpy,
}: {
  initialTabs?: string[];
  initialActive?: string;
  orientation?: TablistOrientation;
  idPrefix?: string;
  onSelectSpy?: (tab: string) => void;
}) {
  const [tabs, setTabs] = useState<string[]>(initialTabs);
  const [activeTab, setActiveTab] = useState<string>(initialActive);

  const handleSelect = (tab: string) => {
    setActiveTab(tab);
    onSelectSpy?.(tab);
  };

  const { tablistProps, getTabProps, activeTabpanelProps } = useRovingTablist({
    tabs,
    activeTab,
    onSelect: handleSelect,
    orientation,
    label: "Demo Tabs",
    idPrefix,
  });

  return (
    <div>
      <div {...tablistProps}>
        {tabs.map((tab) => (
          <button key={tab} {...getTabProps(tab)}>
            {tab}
          </button>
        ))}
      </div>
      <div {...activeTabpanelProps}>Panel for {activeTab}</div>
      <button
        type="button"
        onClick={() => setTabs((prev) => [...prev, `tab-${prev.length + 1}`])}
      >
        Add Tab
      </button>
      <button
        type="button"
        onClick={() => setTabs((prev) => prev.filter((t) => t !== "beta"))}
      >
        Remove Beta
      </button>
      <button
        type="button"
        onClick={() => setTabs((prev) => prev.filter((t) => t !== activeTab))}
      >
        Remove Active
      </button>
    </div>
  );
}

describe("useRovingTablist", () => {
  it("generates deterministic WAI-ARIA tablist, tab, and tabpanel attributes", () => {
    render(<TablistHarness idPrefix="custom:prefix" />);

    const tablist = screen.getByRole("tablist", { name: "Demo Tabs" });
    expect(tablist.getAttribute("aria-orientation")).toBe("horizontal");

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);

    expect(tabs[0].getAttribute("type")).toBe("button");
    expect(tabs[0].id).toBe(buildRovingTabId("custom:prefix", "alpha"));
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[0].getAttribute("aria-controls")).toBe(
      buildRovingPanelId("custom:prefix", "alpha")
    );
    expect(tabs[0].tabIndex).toBe(0);

    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
    expect(tabs[1].tabIndex).toBe(-1);
    expect(tabs[2].getAttribute("aria-selected")).toBe("false");
    expect(tabs[2].tabIndex).toBe(-1);

    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe(tabs[0].getAttribute("aria-controls"));
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0].id);
    expect(buildRovingTabpanelProps("custom:prefix", "alpha")).toEqual({
      id: panel.id,
      role: "tabpanel",
      "aria-labelledby": tabs[0].id,
    });
  });

  it("navigates with ArrowRight, ArrowLeft, Home, and End with wrap-around and focus movement", () => {
    const onSelectSpy = vi.fn();
    render(<TablistHarness onSelectSpy={onSelectSpy} />);

    const [alpha, beta, gamma] = screen.getAllByRole("tab");
    alpha.focus();
    expect(document.activeElement).toBe(alpha);

    // ArrowRight: alpha -> beta
    const notCanceled = fireEvent.keyDown(alpha, { key: "ArrowRight" });
    expect(notCanceled).toBe(false);
    expect(onSelectSpy).toHaveBeenLastCalledWith("beta");
    expect(document.activeElement).toBe(beta);
    expect(beta.tabIndex).toBe(0);
    expect(alpha.tabIndex).toBe(-1);

    // End: beta -> gamma
    fireEvent.keyDown(beta, { key: "End" });
    expect(onSelectSpy).toHaveBeenLastCalledWith("gamma");
    expect(document.activeElement).toBe(gamma);

    // ArrowRight wraps gamma -> alpha
    fireEvent.keyDown(gamma, { key: "ArrowRight" });
    expect(onSelectSpy).toHaveBeenLastCalledWith("alpha");
    expect(document.activeElement).toBe(alpha);

    // ArrowLeft wraps alpha -> gamma
    fireEvent.keyDown(alpha, { key: "ArrowLeft" });
    expect(onSelectSpy).toHaveBeenLastCalledWith("gamma");
    expect(document.activeElement).toBe(gamma);

    // Home: gamma -> alpha
    fireEvent.keyDown(gamma, { key: "Home" });
    expect(onSelectSpy).toHaveBeenLastCalledWith("alpha");
    expect(document.activeElement).toBe(alpha);
  });

  it("ignores arrow keys when browser modifier keys are held", () => {
    const onSelectSpy = vi.fn();
    render(<TablistHarness onSelectSpy={onSelectSpy} />);

    const [alpha] = screen.getAllByRole("tab");
    alpha.focus();

    fireEvent.keyDown(alpha, { key: "ArrowRight", altKey: true });
    fireEvent.keyDown(alpha, { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(alpha, { key: "ArrowRight", metaKey: true });

    expect(onSelectSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(alpha);
  });

  it("supports vertical orientation with ArrowDown and ArrowUp", () => {
    render(<TablistHarness orientation="vertical" />);

    const tablist = screen.getByRole("tablist");
    expect(tablist.getAttribute("aria-orientation")).toBe("vertical");

    const [alpha, beta, gamma] = screen.getAllByRole("tab");
    alpha.focus();

    fireEvent.keyDown(alpha, { key: "ArrowDown" });
    expect(document.activeElement).toBe(beta);

    fireEvent.keyDown(beta, { key: "ArrowUp" });
    expect(document.activeElement).toBe(alpha);

    fireEvent.keyDown(alpha, { key: "ArrowUp" });
    expect(document.activeElement).toBe(gamma);
  });

  it("handles dynamic tab additions and removals without stale refs or broken roving tabIndex", () => {
    render(<TablistHarness />);

    // Add a 4th tab and navigate to it with End
    fireEvent.click(screen.getByRole("button", { name: "Add Tab" }));
    const tabsAfterAdd = screen.getAllByRole("tab");
    expect(tabsAfterAdd).toHaveLength(4);

    tabsAfterAdd[0].focus();
    fireEvent.keyDown(tabsAfterAdd[0], { key: "End" });
    expect(document.activeElement).toBe(tabsAfterAdd[3]);
    expect(tabsAfterAdd[3].getAttribute("aria-selected")).toBe("true");

    // Remove inactive tab ("beta") and ensure ArrowRight wraps cleanly
    fireEvent.click(screen.getByRole("button", { name: "Remove Beta" }));
    const tabsAfterRemoveBeta = screen.getAllByRole("tab");
    expect(tabsAfterRemoveBeta.map((t) => t.textContent)).toEqual([
      "alpha",
      "gamma",
      "tab-4",
    ]);

    tabsAfterRemoveBeta[0].focus();
    fireEvent.keyDown(tabsAfterRemoveBeta[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabsAfterRemoveBeta[1]);
    expect(tabsAfterRemoveBeta[1].textContent).toBe("gamma");

    // Remove the currently active tab without parent resetting activeTab yet:
    // hook falls back to the first remaining tab so roving tabIndex stays valid.
    fireEvent.click(screen.getByRole("button", { name: "Remove Active" }));
    const remainingTabs = screen.getAllByRole("tab");
    expect(remainingTabs).toHaveLength(2);
    expect(remainingTabs[0].tabIndex).toBe(0);
    expect(remainingTabs[1].tabIndex).toBe(-1);

    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe(remainingTabs[0].getAttribute("aria-controls"));
    expect(panel.getAttribute("aria-labelledby")).toBe(remainingTabs[0].id);
  });
});
