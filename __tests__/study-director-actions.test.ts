// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
  CABINET_KEYS,
  controlsFromActions,
  findActionConflicts,
} from "@/lib/arcade";
import type { GameViews } from "@/components/arcade/views";
import {
  STUDY_DIRECTOR_ACTIONS,
  STUDY_DIRECTOR_CONTROLS,
  resolveStudyDirectorDeskEvent,
  resolveStudyDirectorWorldEvent,
} from "@/components/study-director/actions";
import { requestStudyDirectorAutoPause } from "@/components/study-director-world/auto-pause";

const cabinetProps = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));

vi.mock("@/components/arcade/PlayCabinet", () => ({
  PlayCabinet: (props: Record<string, unknown>) => {
    cabinetProps.current = props;
    return null;
  },
}));

import { StudyDirectorClient } from "@/components/arcade/StudyDirectorClient";

describe("STUDY_DIRECTOR_ACTIONS (#3446)", () => {
  it("reports zero action or cabinet conflicts against CABINET_KEYS", () => {
    expect(findActionConflicts(STUDY_DIRECTOR_ACTIONS)).toEqual([]);
    expect(
      findActionConflicts(STUDY_DIRECTOR_ACTIONS, { reserved: CABINET_KEYS })
    ).toEqual([]);
    expect(STUDY_DIRECTOR_ACTIONS.actions.ask.yieldsToCabinet).toBe(true);
    expect(
      STUDY_DIRECTOR_ACTIONS.actions["world-dismiss"].yieldsToCabinet
    ).toBe(true);
    expect(STUDY_DIRECTOR_ACTIONS.actions["desk-dismiss"].yieldsToCabinet).toBe(
      true
    );
  });

  it("generates all 6 PlayCabinet control rows from the action map", () => {
    expect(controlsFromActions(STUDY_DIRECTOR_ACTIONS)).toEqual(
      STUDY_DIRECTOR_CONTROLS
    );
    expect(STUDY_DIRECTOR_CONTROLS).toEqual([
      { key: "W A S D or ↑ ← ↓ →", action: "Walk" },
      { key: "E", action: "Use what you face, or talk" },
      { key: "E at the EDC", action: "Work the query queue" },
      { key: "F", action: "Ask yourself how you are" },
      { key: "Classic desk: 1 - 5", action: "Choose an option" },
      { key: "Classic desk: E", action: "End the day" },
    ]);
  });

  it("resolves every classic desk and panel key binding, including Shift+? and synthetic events", () => {
    for (let i = 1; i <= 5; i += 1) {
      expect(
        resolveStudyDirectorDeskEvent({
          code: `Digit${i}`,
          key: String(i),
          shiftKey: false,
        })
      ).toEqual({ action: `option-${i}`, optionIndex: i - 1 });
      expect(
        resolveStudyDirectorDeskEvent({
          code: `Numpad${i}`,
          key: String(i),
          shiftKey: false,
        })
      ).toEqual({ action: `option-${i}`, optionIndex: i - 1 });
      expect(
        resolveStudyDirectorDeskEvent({
          code: "",
          key: String(i),
          shiftKey: false,
        })
      ).toEqual({ action: `option-${i}`, optionIndex: i - 1 });
    }

    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyE", key: "e", shiftKey: false })
    ).toEqual({ action: "end-day" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "", key: "E", shiftKey: false })
    ).toEqual({ action: "end-day" });

    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyD", key: "d", shiftKey: false })
    ).toEqual({ action: "toggle-document" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "", key: "d", shiftKey: false })
    ).toEqual({ action: "toggle-document" });

    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyJ", key: "j", shiftKey: false })
    ).toEqual({ action: "inbox-next", step: 1 });
    expect(
      resolveStudyDirectorDeskEvent({
        code: "ArrowDown",
        key: "ArrowDown",
        shiftKey: false,
      })
    ).toEqual({ action: "inbox-next", step: 1 });
    expect(
      resolveStudyDirectorDeskEvent({
        code: "",
        key: "ArrowDown",
        shiftKey: false,
      })
    ).toEqual({ action: "inbox-next", step: 1 });

    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyK", key: "k", shiftKey: false })
    ).toEqual({ action: "inbox-prev", step: -1 });
    expect(
      resolveStudyDirectorDeskEvent({
        code: "ArrowUp",
        key: "ArrowUp",
        shiftKey: false,
      })
    ).toEqual({ action: "inbox-prev", step: -1 });
    expect(
      resolveStudyDirectorDeskEvent({
        code: "",
        key: "k",
        shiftKey: false,
      })
    ).toEqual({ action: "inbox-prev", step: -1 });

    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyN", key: "n", shiftKey: false })
    ).toEqual({ action: "skip-quiet-days" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "", key: "n", shiftKey: false })
    ).toEqual({ action: "skip-quiet-days" });

    // ? via Shift+Slash and via synthetic key: "?" without code
    expect(
      resolveStudyDirectorDeskEvent({ code: "Slash", key: "?", shiftKey: true })
    ).toEqual({ action: "shortcuts" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "Slash", key: "", shiftKey: true })
    ).toEqual({ action: "shortcuts" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "", key: "?", shiftKey: false })
    ).toEqual({ action: "shortcuts" });
    // Unshifted Slash must not open shortcuts
    expect(
      resolveStudyDirectorDeskEvent({
        code: "Slash",
        key: "/",
        shiftKey: false,
      })
    ).toBeNull();

    expect(
      resolveStudyDirectorDeskEvent({
        code: "Escape",
        key: "Escape",
        shiftKey: false,
      })
    ).toEqual({ action: "desk-dismiss" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "", key: "Esc", shiftKey: false })
    ).toEqual({ action: "desk-dismiss" });

    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyZ", key: "z", shiftKey: false })
    ).toBeNull();
  });

  it("matches desk letter shortcuts by typed letter on non-QWERTY layouts and ignores Shift+1 (!)", () => {
    // Dvorak: E sits on physical KeyD, D on KeyH, J on KeyC, K on KeyV, N on KeyL
    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyD", key: "e", shiftKey: false })
    ).toEqual({ action: "end-day" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyH", key: "d", shiftKey: false })
    ).toEqual({ action: "toggle-document" });
    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyC", key: "j", shiftKey: false })
    ).toEqual({ action: "inbox-next", step: 1 });
    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyV", key: "k", shiftKey: false })
    ).toEqual({ action: "inbox-prev", step: -1 });
    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyL", key: "n", shiftKey: false })
    ).toEqual({ action: "skip-quiet-days" });
    // Dvorak physical KeyE produces ".", so it must not trigger end-day
    expect(
      resolveStudyDirectorDeskEvent({ code: "KeyE", key: ".", shiftKey: false })
    ).toBeNull();
    // Dvorak Shift+Slash produces "Z", so it must not open shortcuts
    expect(
      resolveStudyDirectorDeskEvent({ code: "Slash", key: "Z", shiftKey: true })
    ).toBeNull();

    // QWERTY Shift+1 ("!") must not choose option 1
    expect(
      resolveStudyDirectorDeskEvent({
        code: "Digit1",
        key: "!",
        shiftKey: true,
      })
    ).toBeNull();
    // AZERTY unshifted number row ("&") and shifted ("1") both choose option 1
    expect(
      resolveStudyDirectorDeskEvent({
        code: "Digit1",
        key: "&",
        shiftKey: false,
      })
    ).toEqual({ action: "option-1", optionIndex: 0 });
    expect(
      resolveStudyDirectorDeskEvent({
        code: "Digit1",
        key: "1",
        shiftKey: true,
      })
    ).toEqual({ action: "option-1", optionIndex: 0 });
  });

  it("resolves every world walk, use, ask, and Escape key binding, including synthetic events", () => {
    const walkCases = [
      { code: "KeyW", key: "w", direction: "up" },
      { code: "ArrowUp", key: "ArrowUp", direction: "up" },
      { code: "", key: "W", direction: "up" },
      { code: "KeyS", key: "s", direction: "down" },
      { code: "ArrowDown", key: "ArrowDown", direction: "down" },
      { code: "", key: "s", direction: "down" },
      { code: "KeyA", key: "a", direction: "left" },
      { code: "ArrowLeft", key: "ArrowLeft", direction: "left" },
      { code: "", key: "a", direction: "left" },
      { code: "KeyD", key: "d", direction: "right" },
      { code: "ArrowRight", key: "ArrowRight", direction: "right" },
      { code: "", key: "ArrowRight", direction: "right" },
    ] as const;

    for (const { code, key, direction } of walkCases) {
      expect(resolveStudyDirectorWorldEvent({ code, key })).toEqual({
        action: "walk",
        direction,
      });
    }

    expect(resolveStudyDirectorWorldEvent({ code: "KeyE", key: "e" })).toEqual({
      action: "use",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "", key: "E" })).toEqual({
      action: "use",
    });

    expect(resolveStudyDirectorWorldEvent({ code: "KeyF", key: "f" })).toEqual({
      action: "ask",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "", key: "F" })).toEqual({
      action: "ask",
    });

    expect(
      resolveStudyDirectorWorldEvent({ code: "Escape", key: "Escape" })
    ).toEqual({ action: "world-dismiss" });
    expect(resolveStudyDirectorWorldEvent({ code: "", key: "Esc" })).toEqual({
      action: "world-dismiss",
    });

    expect(
      resolveStudyDirectorWorldEvent({ code: "KeyQ", key: "q" })
    ).toBeNull();
  });

  it("matches world use/ask by typed letter while keeping positional walking on non-QWERTY layouts", () => {
    // AZERTY ZQSD walks by physical position
    expect(resolveStudyDirectorWorldEvent({ code: "KeyW", key: "z" })).toEqual({
      action: "walk",
      direction: "up",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "KeyA", key: "q" })).toEqual({
      action: "walk",
      direction: "left",
    });

    // Dvorak: E sits on physical KeyD (must use, not walk right), F on KeyY
    expect(resolveStudyDirectorWorldEvent({ code: "KeyD", key: "e" })).toEqual({
      action: "use",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "KeyY", key: "f" })).toEqual({
      action: "ask",
    });
    // Dvorak physical KeyE (".") and KeyF ("u") must not trigger use/ask
    expect(
      resolveStudyDirectorWorldEvent({ code: "KeyE", key: "." })
    ).toBeNull();
    expect(
      resolveStudyDirectorWorldEvent({ code: "KeyF", key: "u" })
    ).toBeNull();

    // Colemak: E on KeyK, F on KeyE, while physical KeyS ("r") and KeyD ("s") walk
    expect(resolveStudyDirectorWorldEvent({ code: "KeyK", key: "e" })).toEqual({
      action: "use",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "KeyE", key: "f" })).toEqual({
      action: "ask",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "KeyS", key: "r" })).toEqual({
      action: "walk",
      direction: "down",
    });
    expect(resolveStudyDirectorWorldEvent({ code: "KeyD", key: "s" })).toEqual({
      action: "walk",
      direction: "right",
    });
  });

  describe("StudyDirectorClient defineGameViews mount", () => {
    beforeEach(() => {
      cabinetProps.current = null;
    });
    afterEach(() => {
      cleanup();
    });

    it("mounts through defineGameViews with generated controls and unchanged cabinet options", () => {
      render(React.createElement(StudyDirectorClient));
      const props = cabinetProps.current;
      expect(props).not.toBeNull();
      expect(props?.controls).toEqual([...STUDY_DIRECTOR_CONTROLS]);
      expect(props?.children).toBeUndefined();
      expect(props?.fullscreenKey).toBe(false);
      expect(props?.mobileLayout).toBe("fit");
      expect(props?.onAutoPause).toBe(requestStudyDirectorAutoPause);

      const views = props?.views as GameViews | undefined;
      expect(views).toBeDefined();
      expect(views?.resolved).toEqual({
        desktop: "desktop",
        tablet: "desktop",
        phone: "desktop",
      });
      expect(views?.components.tablet).toBe(views?.components.desktop);
      expect(views?.components.phone).toBe(views?.components.desktop);
      expect(views?.loaders.tablet).toBe(views?.loaders.desktop);
      expect(views?.loaders.phone).toBe(views?.loaders.desktop);

      const clientSource = fs.readFileSync(
        path.join(process.cwd(), "components/arcade/StudyDirectorClient.tsx"),
        "utf8"
      );
      expect(clientSource).toContain("defineGameViews");
      expect(clientSource).not.toContain("next/dynamic");
    });
  });
});
