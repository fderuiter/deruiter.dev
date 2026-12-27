// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fromPartial } from "@total-typescript/shoehorn";
import { printAcrfHtml } from "@/lib/crf/print-html";

describe("printAcrfHtml", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("prints via a hidden same-origin iframe on load without calling window.open and removes the iframe on afterprint", async () => {
    const openSpy = vi.spyOn(window, "open");
    const focusSpy = vi.fn();
    const printSpy = vi.fn();
    let afterPrintListener: (() => void) | null = null;

    const mockFrameWindow = fromPartial<Window>({
      focus: focusSpy,
      print: printSpy,
      addEventListener: vi.fn(
        (event: string, listener: EventListenerOrEventListenerObject) => {
          if (event === "afterprint" && typeof listener === "function") {
            afterPrintListener = () => listener(new Event("afterprint"));
          }
        }
      ),
      removeEventListener: vi.fn(),
    });

    const originalCreateElement = document.createElement.bind(document);
    let createdIframe: HTMLIFrameElement | null = null;
    vi.spyOn(document, "createElement").mockImplementation(((
      tagName: string
    ) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        createdIframe = el as HTMLIFrameElement;
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          get: () => mockFrameWindow,
        });
      }
      return el;
    }) as typeof document.createElement);

    const resultPromise = printAcrfHtml(
      "<html><body><h1>aCRF</h1></body></html>"
    );

    expect(createdIframe).not.toBeNull();
    expect(document.body.contains(createdIframe)).toBe(true);
    expect(createdIframe!.getAttribute("aria-hidden")).toBe("true");
    expect(createdIframe!.tabIndex).toBe(-1);
    expect(createdIframe!.srcdoc).toContain("<h1>aCRF</h1>");
    expect(openSpy).not.toHaveBeenCalled();

    createdIframe!.dispatchEvent(new Event("load"));
    const result = await resultPromise;

    expect(result).toEqual({ ok: true });
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
    expect(document.body.contains(createdIframe)).toBe(true);

    // afterprint removes the hidden iframe cleanly
    expect(afterPrintListener).not.toBeNull();
    afterPrintListener!();
    expect(document.body.contains(createdIframe)).toBe(false);
  });

  it("removes the hidden iframe after the safety timeout when afterprint never fires", async () => {
    const printSpy = vi.fn();
    const mockFrameWindow = fromPartial<Window>({
      focus: vi.fn(),
      print: printSpy,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const originalCreateElement = document.createElement.bind(document);
    let createdIframe: HTMLIFrameElement | null = null;
    vi.spyOn(document, "createElement").mockImplementation(((
      tagName: string
    ) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        createdIframe = el as HTMLIFrameElement;
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          get: () => mockFrameWindow,
        });
      }
      return el;
    }) as typeof document.createElement);

    const resultPromise = printAcrfHtml("<p>Study Book</p>", {
      loadFallbackMs: 250,
      cleanupTimeoutMs: 5_000,
    });

    // Trigger via load fallback timer
    vi.advanceTimersByTime(250);
    const result = await resultPromise;

    expect(result).toEqual({ ok: true });
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.body.contains(createdIframe)).toBe(true);

    vi.advanceTimersByTime(5_000);
    expect(document.body.contains(createdIframe)).toBe(false);
  });

  it("returns an error immediately for empty HTML without creating an iframe", async () => {
    const result = await printAcrfHtml("   ");
    expect(result.ok).toBe(false);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("returns an error and cleans up the iframe when contentWindow.print throws", async () => {
    const mockFrameWindow = fromPartial<Window>({
      focus: vi.fn(),
      print: vi.fn(() => {
        throw new Error("Print blocked");
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const originalCreateElement = document.createElement.bind(document);
    let createdIframe: HTMLIFrameElement | null = null;
    vi.spyOn(document, "createElement").mockImplementation(((
      tagName: string
    ) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        createdIframe = el as HTMLIFrameElement;
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          get: () => mockFrameWindow,
        });
      }
      return el;
    }) as typeof document.createElement);

    const resultPromise = printAcrfHtml("<p>Blocked</p>");
    createdIframe!.dispatchEvent(new Event("load"));
    const result = await resultPromise;

    expect(result.ok).toBe(false);
    expect(document.body.contains(createdIframe)).toBe(false);
  });

  it("returns an error and cleans up when contentWindow is unavailable", async () => {
    const originalCreateElement = document.createElement.bind(document);
    let createdIframe: HTMLIFrameElement | null = null;
    vi.spyOn(document, "createElement").mockImplementation(((
      tagName: string
    ) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        createdIframe = el as HTMLIFrameElement;
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          get: () => null,
        });
      }
      return el;
    }) as typeof document.createElement);

    const resultPromise = printAcrfHtml("<p>No frame window</p>");
    createdIframe!.dispatchEvent(new Event("load"));
    const result = await resultPromise;

    expect(result.ok).toBe(false);
    expect(document.body.contains(createdIframe)).toBe(false);
  });
});
