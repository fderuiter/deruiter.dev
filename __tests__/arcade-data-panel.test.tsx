// @vitest-environment jsdom
//
// #2549: "Your arcade data" panel UI, modals, and WCAG 2.1/2.2 AA axe checks.
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArcadeDataPanel } from "@/components/arcade/ArcadeDataPanel";
import {
  arcadeCoreSlice,
  laserLoonStarsSlice,
  read,
  workingWithDuckUnlockedFactsSlice,
  write,
} from "@/lib/arcade";
import { exportArcadeBackup, serializeArcadeBackup } from "@/lib/arcade/backup";
import { safeStorage } from "@/lib/safe-storage";

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  }),
}));

function createJsonFile(content: string, name = "arcade-backup.json"): File {
  const file = new File([content], name, { type: "application/json" });
  Object.defineProperty(file, "text", {
    value: async () => content,
  });
  return file;
}

describe("ArcadeDataPanel (#2549)", () => {
  beforeEach(() => {
    safeStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders with zero WCAG 2.1/2.2 AA axe violations", async () => {
    const { container } = render(<ArcadeDataPanel />);
    expect(
      screen.getByRole("heading", { name: /your arcade data/i })
    ).toBeTruthy();

    const results = await axe.run(container, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
      rules: {
        // jsdom does not implement getComputedStyle(elt, pseudoElt); real
        // browser color-contrast is checked via Playwright audit:a11y.
        "color-contrast": { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  });

  it("downloads a backup JSON file when Download backup is clicked", async () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-backup");
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    render(<ArcadeDataPanel />);

    const ghostsToggle = screen.getByLabelText(
      /include garmin virtual partner ghosts/i
    );
    fireEvent.click(ghostsToggle);

    fireEvent.click(screen.getByRole("button", { name: /download backup/i }));

    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:mock-backup");
    });
    expect(screen.getByRole("status").textContent).toMatch(/downloaded/i);
  });

  it("shows a validation alert for invalid JSON backup files", async () => {
    render(<ArcadeDataPanel />);

    const fileInput = screen.getByTestId("arcade-backup-file-input");
    fireEvent.change(fileInput, {
      target: { files: [createJsonFile("not-json")] },
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/valid JSON/i);
    });
  });

  it("previews gains, resolves a save conflict, and applies a valid backup", async () => {
    // Build a valid backup containing a higher score and a save slot.
    write(arcadeCoreSlice, {
      highScores: { "laser-loon": 4000 },
      unlockedTrophies: { laser_loon_novice: 1_700_000_000_000 },
      updatedAt: 1_700_000_000_000,
    });
    localStorage.setItem(
      "quasi_perfect_puzzler_progress_v1",
      JSON.stringify({ completedLevels: { l1: true, l2: true } })
    );
    const backupJson = serializeArcadeBackup(await exportArcadeBackup());

    // Set conflicting local state.
    safeStorage.clear();
    localStorage.clear();
    write(arcadeCoreSlice, {
      highScores: { "laser-loon": 1000 },
      unlockedTrophies: {},
      updatedAt: 1_600_000_000_000,
    });
    localStorage.setItem(
      "quasi_perfect_puzzler_progress_v1",
      JSON.stringify({ completedLevels: { l1: true } })
    );

    render(<ArcadeDataPanel />);

    const fileInput = screen.getByTestId("arcade-backup-file-input");
    fireEvent.change(fileInput, {
      target: { files: [createJsonFile(backupJson)] },
    });

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /review backup restore/i })
      ).toBeTruthy();
    });

    // Choose "Use backup copy" for the conflicting Quasi-Perfect Puzzler slot.
    const useBackupRadio = screen.getByLabelText(/use backup copy/i);
    fireEvent.click(useBackupRadio);

    fireEvent.click(screen.getByRole("button", { name: /apply restore/i }));

    await waitFor(() => {
      expect(read(arcadeCoreSlice).highScores["laser-loon"]).toBe(4000);
    });
    expect(
      JSON.parse(
        localStorage.getItem("quasi_perfect_puzzler_progress_v1") ?? "{}"
      )
    ).toEqual({ completedLevels: { l1: true, l2: true } });
  });

  it("displays per-game profile progress updates in the restore preview modal and confirmation summary with zero axe violations", async () => {
    write(workingWithDuckUnlockedFactsSlice, [1, 4, 8]);
    write(laserLoonStarsSlice, {
      "1": { stars: 3, bestSeconds: 39 },
    });
    const backupJson = serializeArcadeBackup(await exportArcadeBackup());

    safeStorage.clear();
    localStorage.clear();

    const { container } = render(<ArcadeDataPanel />);

    const fileInput = screen.getByTestId("arcade-backup-file-input");
    fireEvent.change(fileInput, {
      target: { files: [createJsonFile(backupJson)] },
    });

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /review backup restore/i })
      ).toBeTruthy();
    });

    expect(screen.getByText(/game profile progress updates/i)).toBeTruthy();
    expect(screen.getByText(/unlocked facts/i)).toBeTruthy();
    expect(screen.getByText(/campaign act stars/i)).toBeTruthy();

    const axeResults = await axe.run(container, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
      rules: {
        "color-contrast": { enabled: false },
      },
    });
    expect(axeResults.violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /apply restore/i }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toMatch(
        /2 game profiles/i
      );
    });
    expect(read(workingWithDuckUnlockedFactsSlice)).toEqual([1, 4, 8]);
    expect(read(laserLoonStarsSlice)).toEqual({
      "1": { stars: 3, bestSeconds: 39 },
    });
  });

  it("gates reset behind the typed confirmation phrase", async () => {
    write(arcadeCoreSlice, {
      highScores: { "laser-loon": 2500 },
      unlockedTrophies: { laser_loon_novice: 1_700_000_000_000 },
      updatedAt: 1_700_000_000_000,
    });

    render(<ArcadeDataPanel />);

    fireEvent.click(screen.getByRole("button", { name: /reset progress/i }));

    const confirmButton = await screen.findByRole("button", {
      name: /delete progress/i,
    });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true);

    const input = screen.getByPlaceholderText("RESET ALL");
    fireEvent.change(input, { target: { value: "RESET" } });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "RESET ALL" } });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(read(arcadeCoreSlice).highScores).toEqual({});
    });
  });
});
