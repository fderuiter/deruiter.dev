// @vitest-environment jsdom

import React, { act, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { GAME_MANUALS, type FieldManualData } from "@/lib/game-manuals";

const { loadGameManualMock, getCachedGameManualMock } = vi.hoisted(() => ({
  loadGameManualMock:
    vi.fn<(manualId: string) => Promise<FieldManualData | undefined>>(),
  getCachedGameManualMock:
    vi.fn<(manualId: string) => FieldManualData | undefined>(),
}));

vi.mock("@/lib/arcade/manual-loader", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/arcade/manual-loader")>();
  return {
    ...actual,
    loadGameManual: loadGameManualMock,
    getCachedGameManual: getCachedGameManualMock,
  };
});

vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    playNote: vi.fn(),
    playSuccess: vi.fn(),
    playHover: vi.fn(),
    playAutocomplete: vi.fn(),
  }),
  AudioProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

import { FieldManualButton } from "@/components/FieldManualButton";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("FieldManualButton lazy loading and stale async guards", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    loadGameManualMock.mockReset();
    getCachedGameManualMock.mockReset();
    getCachedGameManualMock.mockReturnValue(undefined);
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    consoleErrorSpy.mockRestore();
  });

  it("warms the manual loader on mouse enter and focus without opening the dialog", () => {
    loadGameManualMock.mockResolvedValue(GAME_MANUALS.proof);

    render(<FieldManualButton manualId="proof" />);
    const button = screen.getByRole("button", {
      name: /Open Field Manual for Logical Proof Canvas/i,
    });

    fireEvent.mouseEnter(button);
    fireEvent.focus(button);

    expect(loadGameManualMock).toHaveBeenCalledTimes(2);
    expect(loadGameManualMock).toHaveBeenCalledWith("proof");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("does not reopen the dialog if closed via Escape while loading is in flight", async () => {
    const deferred = createDeferred<FieldManualData | undefined>();
    loadGameManualMock.mockReturnValue(deferred.promise);
    const onOpenChange = vi.fn();

    render(<FieldManualButton manualId="proof" onOpenChange={onOpenChange} />);
    const button = screen.getByRole("button", {
      name: /Open Field Manual for Logical Proof Canvas/i,
    });

    fireEvent.click(button);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();

    // Press Escape while the manual chunk is still in flight
    fireEvent.keyDown(window, { key: "Escape", bubbles: true });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(button.getAttribute("aria-expanded")).toBe("false");

    // Stale async resolution arrives after close
    await act(async () => {
      deferred.resolve(GAME_MANUALS.proof);
      await deferred.promise;
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("does not reopen the dialog if closed via ? hotkey while loading is in flight", async () => {
    const deferred = createDeferred<FieldManualData | undefined>();
    loadGameManualMock.mockReturnValue(deferred.promise);
    const onOpenChange = vi.fn();

    render(<FieldManualButton manualId="crf" onOpenChange={onOpenChange} />);

    fireEvent.keyDown(window, { key: "?", bubbles: true });
    expect(onOpenChange).toHaveBeenCalledWith(true);

    // Toggle closed via ? before load completes
    fireEvent.keyDown(window, { key: "?", bubbles: true });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    await act(async () => {
      deferred.resolve(GAME_MANUALS.crf);
      await deferred.promise;
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("ignores async resolution cleanly if unmounted while loading is in flight", async () => {
    const deferred = createDeferred<FieldManualData | undefined>();
    loadGameManualMock.mockReturnValue(deferred.promise);
    const onOpenChange = vi.fn();

    const { unmount } = render(
      <FieldManualButton manualId="patrol" onOpenChange={onOpenChange} />
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /Open Field Manual for Patrol Shift/i,
      })
    );
    expect(onOpenChange).toHaveBeenCalledWith(true);

    unmount();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    await act(async () => {
      deferred.resolve(GAME_MANUALS.patrol);
      await deferred.promise;
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
