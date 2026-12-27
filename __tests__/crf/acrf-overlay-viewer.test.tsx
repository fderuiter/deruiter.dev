// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
  waitFor,
} from "@testing-library/react";
import { getOncologyPresetSync } from "@/lib/crf/presets";

const mockPrintAcrfHtml = vi.fn();
vi.mock("@/lib/crf/print-html", () => ({
  printAcrfHtml: (...args: unknown[]) => mockPrintAcrfHtml(...args),
}));

const mockDownloadFile = vi.fn<(...args: unknown[]) => boolean>(() => true);
vi.mock("@/lib/download", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/download")>();
  return {
    ...actual,
    downloadFile: (...args: unknown[]) => mockDownloadFile(...args),
  };
});

import { AcrfOverlayViewer } from "@/components/crf/Modes/AcrfOverlayViewer";

describe("AcrfOverlayViewer accessibility and iframe printing", () => {
  const study = getOncologyPresetSync();

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrintAcrfHtml.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("declares explicit type='button' on all non-submit buttons", async () => {
    const { container } = render(
      <AcrfOverlayViewer
        study={study}
        activeFormId={study.forms[0].id}
        onOpenBranding={vi.fn()}
        onOpenExportModal={vi.fn()}
      />
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.getAttribute("type")).toBe("button");
    }
  });

  it("exposes role='group', aria-label, and accurate aria-pressed states for view mode and form selectors", async () => {
    render(
      <AcrfOverlayViewer study={study} activeFormId={study.forms[0].id} />
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const modeGroup = screen.getByRole("group", { name: /aCRF view mode/i });
    expect(modeGroup).toBeTruthy();

    const singleFormBtn = screen.getByRole("button", {
      name: /Single Form aCRF/i,
    });
    const studyBookBtn = screen.getByRole("button", {
      name: /Unified Study aCRF Book/i,
    });
    const sdtmMatrixBtn = screen.getByRole("button", {
      name: /SDTM Mapping Matrix/i,
    });

    expect(singleFormBtn.getAttribute("aria-pressed")).toBe("true");
    expect(studyBookBtn.getAttribute("aria-pressed")).toBe("false");
    expect(sdtmMatrixBtn.getAttribute("aria-pressed")).toBe("false");

    const formGroup = screen.getByRole("group", { name: /Select CRF form/i });
    const formButtons = Array.from(formGroup.querySelectorAll("button"));
    expect(formButtons.length).toBe(study.forms.length);
    expect(formButtons[0].getAttribute("aria-pressed")).toBe("true");
    if (formButtons.length > 1) {
      expect(formButtons[1].getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(formButtons[1]);
      expect(formButtons[0].getAttribute("aria-pressed")).toBe("false");
      expect(formButtons[1].getAttribute("aria-pressed")).toBe("true");
    }

    fireEvent.click(studyBookBtn);
    expect(singleFormBtn.getAttribute("aria-pressed")).toBe("false");
    expect(studyBookBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(sdtmMatrixBtn);
    expect(studyBookBtn.getAttribute("aria-pressed")).toBe("false");
    expect(sdtmMatrixBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("exposes keyboard-focusable scroll regions for the form selector strip and SDTM mapping matrix", async () => {
    render(
      <AcrfOverlayViewer study={study} activeFormId={study.forms[0].id} />
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const formScrollRegion = screen.getByRole("region", {
      name: /Study forms/i,
    });
    expect(formScrollRegion.getAttribute("tabindex")).toBe("0");

    const sdtmMatrixBtn = screen.getByRole("button", {
      name: /SDTM Mapping Matrix/i,
    });
    fireEvent.click(sdtmMatrixBtn);

    const matrixScrollRegion = screen.getByRole("region", {
      name: /CDISC SDTM mapping matrix/i,
    });
    expect(matrixScrollRegion.getAttribute("tabindex")).toBe("0");
    expect(matrixScrollRegion.querySelector("table")).not.toBeNull();
  });

  it("prints via shared iframe helper without calling window.open", async () => {
    const openSpy = vi.spyOn(window, "open");

    render(
      <AcrfOverlayViewer study={study} activeFormId={study.forms[0].id} />
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const printBtn = screen.getByRole("button", { name: /Print Form aCRF/i });
    fireEvent.click(printBtn);

    await waitFor(() => {
      expect(mockPrintAcrfHtml).toHaveBeenCalledTimes(1);
    });
    expect(typeof mockPrintAcrfHtml.mock.calls[0][0]).toBe("string");
    expect(mockPrintAcrfHtml.mock.calls[0][0].length).toBeGreaterThan(0);
    expect(openSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a dismissible role='alert' banner with HTML download fallback without stealing focus on print failure", async () => {
    mockPrintAcrfHtml.mockResolvedValueOnce({
      ok: false,
      error: "Unable to open the browser print dialog.",
    });

    render(
      <AcrfOverlayViewer study={study} activeFormId={study.forms[0].id} />
    );

    const printBtn = screen.getByRole("button", { name: /Print Form aCRF/i });
    printBtn.focus();
    expect(document.activeElement).toBe(printBtn);

    fireEvent.click(printBtn);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Unable to open the browser print dialog."
    );
    // WCAG 2.2 SC 4.1.3: status/alert notice must not steal keyboard focus
    expect(document.activeElement).toBe(printBtn);

    const downloadBtn = screen.getByRole("button", { name: /Download HTML/i });
    expect(downloadBtn.getAttribute("type")).toBe("button");
    fireEvent.click(downloadBtn);

    expect(mockDownloadFile).toHaveBeenCalledTimes(1);
    const [htmlArg, filenameArg, optionsArg] = mockDownloadFile.mock.calls[0];
    expect(typeof htmlArg).toBe("string");
    expect((htmlArg as string).length).toBeGreaterThan(0);
    expect(filenameArg).toMatch(/\.html$/);
    expect(optionsArg).toEqual({ mimeType: "text/html;charset=utf-8" });

    const dismissBtn = screen.getByRole("button", {
      name: /Dismiss print error/i,
    });
    expect(dismissBtn.getAttribute("type")).toBe("button");
    fireEvent.click(dismissBtn);

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
