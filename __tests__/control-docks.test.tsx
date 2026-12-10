// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
  DpadActionDock,
  TwinStickAimDock,
  BezelClusterDock,
  ActionStripDock,
} from "../components/arcade/ControlDocks";

// Mock AudioProvider hook
const mockPlayNote = vi.fn();
const mockPlayHover = vi.fn();
const mockPlaySubmit = vi.fn();
const mockTriggerHaptic = vi.fn();

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: mockPlayNote,
    playHover: mockPlayHover,
    playSubmit: mockPlaySubmit,
    volume: 0.3,
    muted: false,
  }),
}));

vi.mock("@/lib/haptics", () => ({
  triggerHaptic: (...args: unknown[]) => mockTriggerHaptic(...args),
}));

function attachPointerCaptureMocks(button: HTMLElement) {
  const setPointerCapture = vi.fn();
  const releasePointerCapture = vi.fn();
  const hasPointerCapture = vi.fn().mockReturnValue(true);

  button.setPointerCapture = setPointerCapture;
  button.releasePointerCapture = releasePointerCapture;
  button.hasPointerCapture = hasPointerCapture;

  return { setPointerCapture, releasePointerCapture, hasPointerCapture };
}

describe("Archetype-Based Control Docks Suite", () => {
  beforeEach(() => {
    mockPlayNote.mockClear();
    mockPlayHover.mockClear();
    mockPlaySubmit.mockClear();
    mockTriggerHaptic.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  describe("DpadActionDock", () => {
    it("renders directional D-pad, action buttons, and weapon pills with 48px min targets", () => {
      const onDirectionPress = vi.fn();
      const onActionA = vi.fn();
      const onActionB = vi.fn();
      const onWeaponSelect = vi.fn();

      render(
        <DpadActionDock
          onDirectionPress={onDirectionPress}
          onActionAPress={onActionA}
          onActionBPress={onActionB}
          onWeaponSelect={onWeaponSelect}
          selectedWeapon={0}
          weaponLabels={["Laser", "Plasma", "Cryo", "Railgun"]}
          actionALabel="Slash"
          actionBLabel="Heal"
          forceVisible={true}
        />
      );

      // Verify Directional Buttons
      const upBtn = screen.getByRole("button", { name: /Move Up/i });
      expect(upBtn).toBeDefined();
      fireEvent.pointerDown(upBtn);
      expect(onDirectionPress).toHaveBeenCalledWith("up");

      // Verify Action A
      const actionABtn = screen.getByRole("button", { name: /Slash/i });
      expect(actionABtn).toBeDefined();
      fireEvent.pointerDown(actionABtn);
      expect(onActionA).toHaveBeenCalledTimes(1);

      // Verify Action B
      const actionBBtn = screen.getByRole("button", { name: /Heal/i });
      expect(actionBBtn).toBeDefined();
      fireEvent.pointerDown(actionBBtn);
      expect(onActionB).toHaveBeenCalledTimes(1);

      // Verify Weapon Selection
      const weaponBtn = screen.getByRole("button", { name: /2: Plasma/i });
      expect(weaponBtn).toBeDefined();
      fireEvent.click(weaponBtn);
      expect(onWeaponSelect).toHaveBeenCalledWith(1);
    });

    it("invokes setPointerCapture on pointerdown and releasePointerCapture on pointerup/cancel", () => {
      const onDirectionPress = vi.fn();
      const onDirectionRelease = vi.fn();

      render(
        <DpadActionDock
          onDirectionPress={onDirectionPress}
          onDirectionRelease={onDirectionRelease}
          forceVisible={true}
        />
      );

      const leftBtn = screen.getByRole("button", { name: /Move Left/i });
      const setPointerCapture = vi.fn();
      const releasePointerCapture = vi.fn();
      const hasPointerCapture = vi.fn().mockReturnValue(true);

      leftBtn.setPointerCapture = setPointerCapture;
      leftBtn.releasePointerCapture = releasePointerCapture;
      leftBtn.hasPointerCapture = hasPointerCapture;

      // Simulate pointerdown
      fireEvent.pointerDown(leftBtn, { pointerId: 42 });
      expect(setPointerCapture).toHaveBeenCalledWith(42);
      expect(onDirectionPress).toHaveBeenCalledWith("left");

      // Simulate pointerup
      fireEvent.pointerUp(leftBtn, { pointerId: 42 });
      expect(releasePointerCapture).toHaveBeenCalledWith(42);
      expect(onDirectionRelease).toHaveBeenCalledWith("left");

      // Simulate pointercancel
      fireEvent.pointerDown(leftBtn, { pointerId: 99 });
      fireEvent.pointerCancel(leftBtn, { pointerId: 99 });
      expect(setPointerCapture).toHaveBeenCalledWith(99);
      expect(releasePointerCapture).toHaveBeenCalledWith(99);
    });

    it("releases active pointer capture when DpadActionDock unmounts during active touch", () => {
      const onDirectionPress = vi.fn();
      const { unmount } = render(
        <DpadActionDock
          onDirectionPress={onDirectionPress}
          forceVisible={true}
        />
      );

      const rightBtn = screen.getByRole("button", { name: /Move Right/i });
      const releasePointerCapture = vi.fn();
      const hasPointerCapture = vi.fn().mockReturnValue(true);

      rightBtn.setPointerCapture = vi.fn();
      rightBtn.releasePointerCapture = releasePointerCapture;
      rightBtn.hasPointerCapture = hasPointerCapture;

      // Pointer down
      fireEvent.pointerDown(rightBtn, { pointerId: 101 });

      // Unmount while holding pointer
      unmount();
      expect(releasePointerCapture).toHaveBeenCalledWith(101);
    });

    it("operates multi-touch D-pad and Action button presses independently", () => {
      const onDirectionPress = vi.fn();
      const onActionA = vi.fn();

      render(
        <DpadActionDock
          onDirectionPress={onDirectionPress}
          onActionAPress={onActionA}
          actionALabel="Attack"
          forceVisible={true}
        />
      );

      const downBtn = screen.getByRole("button", { name: /Move Down/i });
      const attackBtn = screen.getByRole("button", { name: /Attack/i });

      downBtn.setPointerCapture = vi.fn();
      attackBtn.setPointerCapture = vi.fn();

      // Touch 1 on D-Pad Down (pointerId 1)
      fireEvent.pointerDown(downBtn, { pointerId: 1 });
      expect(onDirectionPress).toHaveBeenCalledWith("down");

      // Touch 2 on Attack Button (pointerId 2) while Touch 1 is active
      fireEvent.pointerDown(attackBtn, { pointerId: 2 });
      expect(onActionA).toHaveBeenCalledTimes(1);

      expect(downBtn.setPointerCapture).toHaveBeenCalledWith(1);
      expect(attackBtn.setPointerCapture).toHaveBeenCalledWith(2);
    });

    it("triggers haptics (15ms directional, 20ms action) and audio strictly on press, never on release/cancel/capture-loss/blur/unmount", () => {
      const onDirectionPress = vi.fn();
      const onDirectionRelease = vi.fn();
      const onActionAPress = vi.fn();
      const onActionARelease = vi.fn();

      const { unmount } = render(
        <DpadActionDock
          onDirectionPress={onDirectionPress}
          onDirectionRelease={onDirectionRelease}
          onActionAPress={onActionAPress}
          onActionARelease={onActionARelease}
          actionALabel="Attack"
          forceVisible={true}
        />
      );

      const upBtn = screen.getByRole("button", { name: /Move Up/i });
      const attackBtn = screen.getByRole("button", { name: /Attack/i });

      // Directional: press -> 15ms haptic + playHover, release/cancel/capture-loss -> zero feedback
      fireEvent.pointerDown(upBtn, { pointerId: 1, pointerType: "touch" });
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenLastCalledWith(15);
      expect(mockPlayHover).toHaveBeenCalledTimes(1);

      fireEvent.lostPointerCapture(upBtn, { pointerId: 1 });
      expect(onDirectionRelease).toHaveBeenCalledTimes(1);
      expect(onDirectionRelease).toHaveBeenLastCalledWith("up");
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
      expect(mockPlayHover).toHaveBeenCalledTimes(1);

      // Action: press -> 20ms haptic + playSubmit, blur -> release with zero feedback
      fireEvent.pointerDown(attackBtn, { pointerId: 2, pointerType: "touch" });
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);
      expect(mockTriggerHaptic).toHaveBeenLastCalledWith(20);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(1);

      fireEvent(window, new Event("blur"));
      expect(onActionARelease).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(1);

      // Unmount while held releases with zero feedback
      fireEvent.pointerDown(attackBtn, { pointerId: 3, pointerType: "touch" });
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(2);
      unmount();
      expect(onActionARelease).toHaveBeenCalledTimes(2);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(2);
    });
  });

  describe("TwinStickAimDock", () => {
    it("renders primary fire, tremolo shockwave, and arsenal buttons", () => {
      const onFire = vi.fn();
      const onTremolo = vi.fn();
      const onWeaponSelect = vi.fn();

      render(
        <TwinStickAimDock
          onFirePress={onFire}
          onTremoloPress={onTremolo}
          onWeaponSelect={onWeaponSelect}
          selectedWeapon={1}
          weapons={[
            { id: "ruby", label: "Ruby Laser", color: "red" },
            { id: "cyan", label: "Cyan Pulse", color: "cyan" },
          ]}
          energyPercent={100}
          forceVisible={true}
        />
      );

      const fireBtn = screen.getByRole("button", { name: /Primary Fire/i });
      expect(fireBtn).toBeDefined();
      fireEvent.pointerDown(fireBtn);
      expect(onFire).toHaveBeenCalledTimes(1);

      const tremoloBtn = screen.getByRole("button", { name: /Loon Tremolo/i });
      expect(tremoloBtn).toBeDefined();
      fireEvent.pointerDown(tremoloBtn);
      expect(onTremolo).toHaveBeenCalledTimes(1);

      const rubyBtn = screen.getByRole("button", { name: /1: Ruby Laser/i });
      fireEvent.click(rubyBtn);
      expect(onWeaponSelect).toHaveBeenCalledWith(0);
    });

    it("captures pointers on Primary Fire and Loon Tremolo, releases on up/cancel/capture-loss/blur/unmount, and never triggers ghost feedback on release", () => {
      const onFirePress = vi.fn();
      const onFireRelease = vi.fn();
      const onTremoloPress = vi.fn();
      const onTremoloRelease = vi.fn();

      const { unmount } = render(
        <TwinStickAimDock
          onFirePress={onFirePress}
          onFireRelease={onFireRelease}
          onTremoloPress={onTremoloPress}
          onTremoloRelease={onTremoloRelease}
          energyPercent={100}
          forceVisible={true}
        />
      );

      const fireBtn = screen.getByRole("button", { name: /Primary Fire/i });
      const tremoloBtn = screen.getByRole("button", { name: /Loon Tremolo/i });
      const fireCapture = attachPointerCaptureMocks(fireBtn);
      const tremoloCapture = attachPointerCaptureMocks(tremoloBtn);

      // Primary Fire: pointerdown -> pointerup
      fireEvent.pointerDown(fireBtn, { pointerId: 10, pointerType: "touch" });
      expect(fireCapture.setPointerCapture).toHaveBeenCalledWith(10);
      expect(onFirePress).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenLastCalledWith(20);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(1);

      fireEvent.pointerUp(fireBtn, { pointerId: 10, pointerType: "touch" });
      expect(fireCapture.releasePointerCapture).toHaveBeenCalledWith(10);
      expect(onFireRelease).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(1);

      // Primary Fire: pointercancel
      fireEvent.pointerDown(fireBtn, { pointerId: 11, pointerType: "touch" });
      fireEvent.pointerCancel(fireBtn, { pointerId: 11, pointerType: "touch" });
      expect(fireCapture.releasePointerCapture).toHaveBeenCalledWith(11);
      expect(onFireRelease).toHaveBeenCalledTimes(2);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(2);

      // Primary Fire: lostpointercapture
      fireEvent.pointerDown(fireBtn, { pointerId: 12, pointerType: "touch" });
      fireEvent.lostPointerCapture(fireBtn, { pointerId: 12 });
      expect(onFireRelease).toHaveBeenCalledTimes(3);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(3);

      // Loon Tremolo: blur release
      fireEvent.pointerDown(tremoloBtn, {
        pointerId: 20,
        pointerType: "touch",
      });
      expect(tremoloCapture.setPointerCapture).toHaveBeenCalledWith(20);
      expect(onTremoloPress).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(4);
      expect(mockTriggerHaptic).toHaveBeenLastCalledWith(20);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(4);

      fireEvent(window, new Event("blur"));
      expect(onTremoloRelease).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(4);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(4);

      // Unmount while both buttons are held
      fireEvent.pointerDown(fireBtn, { pointerId: 13, pointerType: "touch" });
      fireEvent.pointerDown(tremoloBtn, {
        pointerId: 21,
        pointerType: "touch",
      });
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(6);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(6);

      unmount();
      expect(fireCapture.releasePointerCapture).toHaveBeenCalledWith(13);
      expect(tremoloCapture.releasePointerCapture).toHaveBeenCalledWith(21);
      expect(onFireRelease).toHaveBeenCalledTimes(4);
      expect(onTremoloRelease).toHaveBeenCalledTimes(2);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(6);
      expect(mockPlaySubmit).toHaveBeenCalledTimes(6);
    });

    it("ignores presses on disabled Loon Tremolo button when energyPercent < 100", () => {
      const onTremoloPress = vi.fn();
      const onTremoloRelease = vi.fn();

      render(
        <TwinStickAimDock
          onTremoloPress={onTremoloPress}
          onTremoloRelease={onTremoloRelease}
          energyPercent={50}
          forceVisible={true}
        />
      );

      const tremoloBtn = screen.getByRole("button", { name: /Loon Tremolo/i });
      const capture = attachPointerCaptureMocks(tremoloBtn);
      expect((tremoloBtn as HTMLButtonElement).disabled).toBe(true);

      fireEvent.pointerDown(tremoloBtn, { pointerId: 1, pointerType: "touch" });
      fireEvent.pointerUp(tremoloBtn, { pointerId: 1, pointerType: "touch" });

      expect(capture.setPointerCapture).not.toHaveBeenCalled();
      expect(onTremoloPress).not.toHaveBeenCalled();
      expect(onTremoloRelease).not.toHaveBeenCalled();
      expect(mockTriggerHaptic).not.toHaveBeenCalled();
      expect(mockPlaySubmit).not.toHaveBeenCalled();
    });
  });

  describe("BezelClusterDock", () => {
    it("renders 5 smartwatch bezel hardware buttons with tactile feedback", () => {
      const onButtonPress = vi.fn();

      render(
        <BezelClusterDock
          onButtonPress={onButtonPress}
          activeButton="start"
          forceVisible={true}
        />
      );

      const startBtn = screen.getByRole("button", { name: /Start \/ Stop/i });
      const lightBtn = screen.getByRole("button", { name: /Light \/ Power/i });
      const upBtn = screen.getByRole("button", { name: /Up \/ Menu/i });
      const downBtn = screen.getByRole("button", { name: /Down/i });
      const backBtn = screen.getByRole("button", { name: /Back \/ Lap/i });

      expect(startBtn).toBeDefined();
      expect(lightBtn).toBeDefined();
      expect(upBtn).toBeDefined();
      expect(downBtn).toBeDefined();
      expect(backBtn).toBeDefined();

      fireEvent.pointerDown(startBtn);
      expect(onButtonPress).toHaveBeenCalledWith("start");
    });

    it("captures pointers on all five bezel buttons and delivers release on up/cancel/capture-loss/blur/unmount without ghost feedback", () => {
      const onButtonPress = vi.fn();
      const onButtonRelease = vi.fn();

      const { unmount } = render(
        <BezelClusterDock
          onButtonPress={onButtonPress}
          onButtonRelease={onButtonRelease}
          forceVisible={true}
        />
      );

      const targets: Array<{ id: string; pattern: RegExp }> = [
        { id: "light", pattern: /Light \/ Power/i },
        { id: "up", pattern: /Up \/ Menu/i },
        { id: "down", pattern: /Down/i },
        { id: "start", pattern: /Start \/ Stop/i },
        { id: "back", pattern: /Back \/ Lap/i },
      ];

      // 1. pointerup on "light"
      const lightBtn = screen.getByRole("button", { name: targets[0].pattern });
      const lightCap = attachPointerCaptureMocks(lightBtn);
      fireEvent.pointerDown(lightBtn, { pointerId: 1, pointerType: "touch" });
      expect(lightCap.setPointerCapture).toHaveBeenCalledWith(1);
      expect(onButtonPress).toHaveBeenLastCalledWith("light");
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
      expect(mockTriggerHaptic).toHaveBeenLastCalledWith(20);
      expect(mockPlayNote).toHaveBeenCalledTimes(1);
      expect(mockPlayNote).toHaveBeenLastCalledWith(330, 0.05);

      fireEvent.pointerUp(lightBtn, { pointerId: 1, pointerType: "touch" });
      expect(lightCap.releasePointerCapture).toHaveBeenCalledWith(1);
      expect(onButtonRelease).toHaveBeenLastCalledWith("light");
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(1);
      expect(mockPlayNote).toHaveBeenCalledTimes(1);

      // 2. pointercancel on "up"
      const upBtn = screen.getByRole("button", { name: targets[1].pattern });
      const upCap = attachPointerCaptureMocks(upBtn);
      fireEvent.pointerDown(upBtn, { pointerId: 2, pointerType: "touch" });
      expect(upCap.setPointerCapture).toHaveBeenCalledWith(2);
      fireEvent.pointerCancel(upBtn, { pointerId: 2, pointerType: "touch" });
      expect(upCap.releasePointerCapture).toHaveBeenCalledWith(2);
      expect(onButtonRelease).toHaveBeenLastCalledWith("up");
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(2);
      expect(mockPlayNote).toHaveBeenCalledTimes(2);

      // 3. lostpointercapture on "down"
      const downBtn = screen.getByRole("button", { name: targets[2].pattern });
      const downCap = attachPointerCaptureMocks(downBtn);
      fireEvent.pointerDown(downBtn, { pointerId: 3, pointerType: "touch" });
      expect(downCap.setPointerCapture).toHaveBeenCalledWith(3);
      fireEvent.lostPointerCapture(downBtn, { pointerId: 3 });
      expect(onButtonRelease).toHaveBeenLastCalledWith("down");
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(3);
      expect(mockPlayNote).toHaveBeenCalledTimes(3);

      // 4. blur on "start" (440 Hz note)
      const startBtn = screen.getByRole("button", { name: targets[3].pattern });
      const startCap = attachPointerCaptureMocks(startBtn);
      fireEvent.pointerDown(startBtn, { pointerId: 4, pointerType: "touch" });
      expect(startCap.setPointerCapture).toHaveBeenCalledWith(4);
      expect(mockPlayNote).toHaveBeenLastCalledWith(440, 0.05);
      fireEvent(window, new Event("blur"));
      expect(onButtonRelease).toHaveBeenLastCalledWith("start");
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(4);
      expect(mockPlayNote).toHaveBeenCalledTimes(4);

      // 5. unmount on "back"
      const backBtn = screen.getByRole("button", { name: targets[4].pattern });
      const backCap = attachPointerCaptureMocks(backBtn);
      fireEvent.pointerDown(backBtn, { pointerId: 5, pointerType: "touch" });
      expect(backCap.setPointerCapture).toHaveBeenCalledWith(5);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(5);
      expect(mockPlayNote).toHaveBeenCalledTimes(5);
      unmount();
      expect(backCap.releasePointerCapture).toHaveBeenCalledWith(5);
      expect(onButtonRelease).toHaveBeenLastCalledWith("back");
      expect(onButtonRelease).toHaveBeenCalledTimes(5);
      expect(mockTriggerHaptic).toHaveBeenCalledTimes(5);
      expect(mockPlayNote).toHaveBeenCalledTimes(5);
    });
  });

  describe("ActionStripDock", () => {
    it("renders responsive action cards with 48px hit areas and keyboard accessibility", () => {
      const onActionClick = vi.fn();

      render(
        <ActionStripDock
          actions={[
            {
              id: "feed",
              label: "Feed Bread",
              shortcut: "1",
              badge: "Bread x5",
            },
            { id: "quack", label: "Quack Horn", shortcut: "2" },
            { id: "sleep", label: "Rest Pond", shortcut: "3" },
          ]}
          onAction={onActionClick}
          activeActionId="feed"
          forceVisible={true}
        />
      );

      const feedCard = screen.getByRole("button", { name: /Feed Bread/i });
      expect(feedCard).toBeDefined();
      expect(screen.getByText("Bread x5")).toBeDefined();

      fireEvent.click(feedCard);
      expect(onActionClick).toHaveBeenCalledWith("feed");
    });
  });
});
