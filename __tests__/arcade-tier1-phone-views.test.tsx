import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ForBetterOrBulkSessionProvider } from "@/components/for-better-or-bulk/ForBetterOrBulkSession";
import { DesktopView as FbbDesktopView } from "@/components/for-better-or-bulk/views/DesktopView";
import { TabletView as FbbTabletView } from "@/components/for-better-or-bulk/views/TabletView";
import { PhoneView as FbbPhoneView } from "@/components/for-better-or-bulk/views/PhoneView";
import { StudyDirectorSessionProvider } from "@/components/study-director/StudyDirectorSession";
import { DesktopView as SdDesktopView } from "@/components/study-director/views/DesktopView";
import { TabletView as SdTabletView } from "@/components/study-director/views/TabletView";
import { PhoneView as SdPhoneView } from "@/components/study-director/views/PhoneView";
import { PattySessionProvider } from "@/components/patty-drive-thru/PattySession";
import { DesktopView as PattyDesktopView } from "@/components/patty-drive-thru/views/DesktopView";
import { TabletView as PattyTabletView } from "@/components/patty-drive-thru/views/TabletView";
import { PhoneView as PattyPhoneView } from "@/components/patty-drive-thru/views/PhoneView";

vi.mock("@/components/patty-drive-thru/BoothScene", () => ({
  default: () => <div data-testid="mock-booth-scene" />,
}));

afterEach(cleanup);

describe("Arcade Daily Tier 1 three-view modules (ADR 0062)", () => {
  describe("For Better or Bulk", () => {
    it("renders PhoneView, TabletView, and DesktopView inside a shared session", () => {
      const { container, rerender } = render(
        <ForBetterOrBulkSessionProvider>
          <FbbPhoneView />
        </ForBetterOrBulkSessionProvider>
      );
      expect(screen.getByTestId("fbb-phone-view")).toBeTruthy();
      expect(container.querySelector('[data-fbb-cabinet=""]')).toBeTruthy();

      rerender(
        <ForBetterOrBulkSessionProvider>
          <FbbTabletView />
        </ForBetterOrBulkSessionProvider>
      );
      expect(screen.getByTestId("fbb-game")).toBeTruthy();

      rerender(
        <ForBetterOrBulkSessionProvider>
          <FbbDesktopView />
        </ForBetterOrBulkSessionProvider>
      );
      expect(screen.getByTestId("fbb-game")).toBeTruthy();
    });
  });

  describe("Study Director", () => {
    it("renders PhoneView, TabletView, and DesktopView and preserves session across swaps", () => {
      const { container, rerender } = render(
        <StudyDirectorSessionProvider officeFirst={false}>
          <SdPhoneView />
        </StudyDirectorSessionProvider>
      );
      const startButtons = screen.getAllByRole("button", {
        name: /phase|start|study|begin|take/i,
      });
      fireEvent.click(startButtons[0]!);
      expect(screen.getByTestId("sd-phone-view")).toBeTruthy();
      expect(container.querySelector('[data-stage="phone"]')).toBeTruthy();

      rerender(
        <StudyDirectorSessionProvider officeFirst={false}>
          <SdTabletView />
        </StudyDirectorSessionProvider>
      );
      expect(container.querySelector('[data-sd-desk=""]')).toBeTruthy();

      rerender(
        <StudyDirectorSessionProvider officeFirst={false}>
          <SdDesktopView />
        </StudyDirectorSessionProvider>
      );
      expect(container.querySelector('[data-sd-desk=""]')).toBeTruthy();
    });
  });

  describe("Patty's Drive-Thru", () => {
    it("renders PhoneView, TabletView, and DesktopView and preserves shift state across swaps", () => {
      const { container, rerender } = render(
        <PattySessionProvider>
          <PattyPhoneView />
        </PattySessionProvider>
      );
      expect(container.querySelector('[data-stage="phone"]')).toBeTruthy();
      expect(screen.getByTestId("pdt-game")).toBeTruthy();

      const clockInBtn = screen.getByRole("button", { name: /clock in/i });
      fireEvent.click(clockInBtn);
      expect(screen.getByTestId("pdt-phone-dock")).toBeTruthy();

      rerender(
        <PattySessionProvider>
          <PattyTabletView />
        </PattySessionProvider>
      );
      expect(screen.getByTestId("pdt-touch-dock")).toBeTruthy();

      rerender(
        <PattySessionProvider>
          <PattyDesktopView />
        </PattySessionProvider>
      );
      expect(screen.getByTestId("pdt-game")).toBeTruthy();
    });
  });
});
