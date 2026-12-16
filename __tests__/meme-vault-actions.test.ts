// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  act,
  cleanup,
  fireEvent,
} from "@testing-library/react";
import {
  actionKeyCodes,
  actionKeyLabel,
  controlsFromActions,
  findActionConflicts,
} from "@/lib/arcade";
import {
  MEME_VAULT_ACTIONS,
  MEME_VAULT_CONTROLS,
  memeVaultPadIndexForAction,
  memeVaultPadKeyLabel,
} from "@/components/arcade/meme-vault/actions";
import { resetMockStorage } from "./helpers/storage-mock";

const audio = vi.hoisted(() => ({
  muted: false,
  bypassActive: false,
  setMuted: vi.fn(),
  setReducedMotionOptIn: vi.fn(),
}));

const meme = vi.hoisted(() => ({
  playMemeSound: vi.fn(),
  stopAllMemeSounds: vi.fn(),
  unlockMemeAudio: vi.fn(),
}));

vi.mock("@/components/providers/AudioProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/providers/AudioProvider")
    >();
  return {
    ...actual,
    useAudio: () => ({
      muted: audio.muted,
      bypassActive: audio.bypassActive,
      setMuted: audio.setMuted,
      setReducedMotionOptIn: audio.setReducedMotionOptIn,
    }),
  };
});

vi.mock("@/lib/meme-audio", () => ({
  playMemeSound: meme.playMemeSound,
  stopAllMemeSounds: meme.stopAllMemeSounds,
  unlockMemeAudio: meme.unlockMemeAudio,
  getMemeSoundDuration: () => 400,
  isSoundAllowed: () => true,
  connectMemeAnalyser: () => null,
  releaseMemeAnalyser: vi.fn(),
}));

import { MemeVaultClient } from "@/components/arcade/MemeVaultClient";
import { A11yProvider } from "@/components/providers/A11yProvider";
import { ToastProvider } from "@/hooks/useToast";
import { SOUNDBOARD_BUTTONS } from "@/lib/meme-data";

function renderVault() {
  return render(
    React.createElement(
      A11yProvider,
      null,
      React.createElement(
        ToastProvider,
        null,
        React.createElement(MemeVaultClient)
      )
    )
  );
}

describe("Meme Vault action map (#3441)", () => {
  it("binds pad.1 through pad.8 to top-row and numpad digits, KeyE to echo.start, and Escape to stop.all", () => {
    const padActions = [
      "pad.1",
      "pad.2",
      "pad.3",
      "pad.4",
      "pad.5",
      "pad.6",
      "pad.7",
      "pad.8",
    ] as const;
    for (let i = 0; i < padActions.length; i++) {
      const name = padActions[i];
      const def = MEME_VAULT_ACTIONS.actions[name];
      expect(def.kind).toBe("press");
      expect(def.preventDefault).toBe(true);
      expect(def.group).toBe("pads");
      expect(actionKeyCodes(def)).toEqual([`Digit${i + 1}`, `Numpad${i + 1}`]);
      expect(actionKeyLabel(def)).toBe(String(i + 1));
      expect(memeVaultPadKeyLabel(i)).toBe(String(i + 1));
      expect(memeVaultPadIndexForAction(name)).toBe(i);
    }

    expect(memeVaultPadKeyLabel(-1)).toBe("");
    expect(memeVaultPadKeyLabel(8)).toBe("");

    const echoDef = MEME_VAULT_ACTIONS.actions["echo.start"];
    expect(echoDef).toMatchObject({
      kind: "press",
      match: "key",
      preventDefault: true,
      group: "echo",
    });
    expect(actionKeyCodes(echoDef)).toEqual(["KeyE"]);
    expect(actionKeyLabel(echoDef)).toBe("E");
    expect(memeVaultPadIndexForAction("echo.start")).toBeNull();

    const stopDef = MEME_VAULT_ACTIONS.actions["stop.all"];
    expect(stopDef).toMatchObject({
      kind: "press",
      yieldsToCabinet: true,
      group: "stop",
    });
    expect(stopDef.preventDefault).toBeUndefined();
    expect(actionKeyCodes(stopDef)).toEqual(["Escape"]);
    expect(actionKeyLabel(stopDef)).toBe("Esc");
    expect(memeVaultPadIndexForAction("stop.all")).toBeNull();
  });

  it("reports zero action conflicts and generates controlsFromActions rows", () => {
    expect(findActionConflicts(MEME_VAULT_ACTIONS)).toEqual([]);
    const controls = controlsFromActions(MEME_VAULT_ACTIONS);
    expect(controls).toEqual(MEME_VAULT_CONTROLS);
    expect(controls).toEqual([
      { key: "1–8", action: "Play pads" },
      { key: "E", action: "Start Echo" },
      { key: "Esc", action: "Stop all" },
    ]);
  });
});

describe("Meme Vault keyboard wiring via useActionInput (#3441)", () => {
  beforeEach(() => {
    resetMockStorage();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    audio.muted = false;
    audio.bypassActive = false;
    meme.playMemeSound.mockClear();
    meme.stopAllMemeSounds.mockClear();
    meme.unlockMemeAudio.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("triggers every pad from both Digit1-Digit8 and Numpad1-Numpad8", () => {
    renderVault();
    for (let i = 0; i < SOUNDBOARD_BUTTONS.length; i++) {
      meme.playMemeSound.mockClear();
      fireEvent.keyDown(window, {
        key: String(i + 1),
        code: `Digit${i + 1}`,
      });
      expect(meme.playMemeSound).toHaveBeenCalledWith(
        SOUNDBOARD_BUTTONS[i].synthType
      );

      meme.playMemeSound.mockClear();
      fireEvent.keyDown(window, {
        key: String(i + 1),
        code: `Numpad${i + 1}`,
      });
      expect(meme.playMemeSound).toHaveBeenCalledWith(
        SOUNDBOARD_BUTTONS[i].synthType
      );
    }
  });

  it("starts Echo on KeyE (matching by typed letter) and stops everything on Escape without preventing default", () => {
    renderVault();
    // Play pad 1 first so a sample is lit.
    fireEvent.keyDown(window, { key: "1", code: "Digit1" });
    expect(
      screen
        .getAllByRole("button", { name: /^Play / })[0]
        .getAttribute("data-lit")
    ).toBe("true");

    // Start Echo with letter 'e' even on a non-QWERTY physical code.
    fireEvent.keyDown(window, { key: "e", code: "KeyD" });
    expect(screen.getByTestId("meme-echo").dataset.echoPhase).toBe("showing");

    // Escape stops Echo, stops all sounds, clears lit pad, and does not preventDefault.
    const escEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(escEvent);
    });
    expect(escEvent.defaultPrevented).toBe(false);
    expect(meme.stopAllMemeSounds).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("meme-echo").dataset.echoPhase).toBe("idle");
    expect(
      document.querySelectorAll('.meme-pad[data-lit="true"]')
    ).toHaveLength(0);
  });

  it("ignores actions while a modal dialog is open", () => {
    renderVault();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);

    try {
      fireEvent.keyDown(window, { key: "1", code: "Digit1" });
      fireEvent.keyDown(window, { key: "e", code: "KeyE" });
      const escEvent = new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        window.dispatchEvent(escEvent);
      });

      expect(meme.playMemeSound).not.toHaveBeenCalled();
      expect(meme.stopAllMemeSounds).not.toHaveBeenCalled();
      expect(screen.getByTestId("meme-echo").dataset.echoPhase).toBe("idle");
      expect(escEvent.defaultPrevented).toBe(false);
    } finally {
      dialog.remove();
    }
  });

  it("renders generated MEME_VAULT_CONTROLS in the sampler metadata legend", () => {
    renderVault();
    const meta = screen.getByTestId("meme-sampler-meta");
    for (const control of MEME_VAULT_CONTROLS) {
      expect(meta.textContent).toContain(control.key);
      expect(meta.textContent).toContain(control.action);
    }
    expect(meta.textContent).not.toContain("8 · keys 1–8");
  });
});
