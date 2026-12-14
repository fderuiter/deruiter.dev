// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import React, { useRef, useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { useInertBackground } from "@/hooks/useInertBackground";
import { useFocusTrap } from "@/hooks/useFocusTrap";

afterEach(() => {
  cleanup();
});

function NestedModalHarness() {
  const [outerOpen, setOuterOpen] = useState(false);
  const [innerOpen, setInnerOpen] = useState(false);
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);

  useInertBackground(outerOpen, outerRef);
  useInertBackground(innerOpen, innerRef);

  return (
    <>
      <header data-testid="landmark-header">Header</header>
      <main data-testid="landmark-main">
        <button type="button" onClick={() => setOuterOpen(true)}>
          Open outer
        </button>
      </main>
      <footer data-testid="landmark-footer" aria-hidden="false">
        Footer
      </footer>
      <div data-testid="pre-hidden" aria-hidden="true">
        Decorative
      </div>
      {outerOpen && (
        <div ref={outerRef} role="dialog" aria-label="Outer modal">
          <button type="button" onClick={() => setInnerOpen(true)}>
            Open inner
          </button>
          <button type="button" onClick={() => setOuterOpen(false)}>
            Close outer
          </button>
        </div>
      )}
      {innerOpen && (
        <div ref={innerRef} role="dialog" aria-label="Inner modal">
          <button type="button" onClick={() => setInnerOpen(false)}>
            Close inner
          </button>
        </div>
      )}
    </>
  );
}

describe("useInertBackground", () => {
  it("marks non-ancestor siblings inert and aria-hidden and restores prior state with ref counting", () => {
    render(<NestedModalHarness />);

    const header = screen.getByTestId("landmark-header");
    const main = screen.getByTestId("landmark-main");
    const footer = screen.getByTestId("landmark-footer");
    const preHidden = screen.getByTestId("pre-hidden");

    expect(Boolean(header.inert)).toBe(false);
    expect(header.getAttribute("aria-hidden")).toBeNull();
    expect(footer.getAttribute("aria-hidden")).toBe("false");
    expect(preHidden.getAttribute("aria-hidden")).toBe("true");

    // Open outer modal
    fireEvent.click(screen.getByRole("button", { name: "Open outer" }));
    const outerDialog = screen.getByRole("dialog", { name: "Outer modal" });

    expect(header.inert).toBe(true);
    expect(header.getAttribute("aria-hidden")).toBe("true");
    expect(main.inert).toBe(true);
    expect(main.getAttribute("aria-hidden")).toBe("true");
    expect(footer.inert).toBe(true);
    expect(footer.getAttribute("aria-hidden")).toBe("true");
    expect(Boolean(outerDialog.inert)).toBe(false);

    // Open inner modal on top of outer modal
    fireEvent.click(screen.getByRole("button", { name: "Open inner" }));
    const innerDialog = screen.getByRole("dialog", { name: "Inner modal" });

    expect(outerDialog.inert).toBe(true);
    expect(outerDialog.getAttribute("aria-hidden")).toBe("true");
    expect(Boolean(innerDialog.inert)).toBe(false);
    expect(header.inert).toBe(true);

    // Close inner modal: outer modal becomes active again, landmarks stay inert
    fireEvent.click(screen.getByRole("button", { name: "Close inner" }));

    expect(outerDialog.inert).toBe(false);
    expect(outerDialog.getAttribute("aria-hidden")).toBeNull();
    expect(header.inert).toBe(true);
    expect(header.getAttribute("aria-hidden")).toBe("true");
    expect(main.inert).toBe(true);

    // Close outer modal: all landmarks restore original inert and aria-hidden
    fireEvent.click(screen.getByRole("button", { name: "Close outer" }));

    expect(header.inert).toBe(false);
    expect(header.getAttribute("aria-hidden")).toBeNull();
    expect(main.inert).toBe(false);
    expect(main.getAttribute("aria-hidden")).toBeNull();
    expect(footer.inert).toBe(false);
    expect(footer.getAttribute("aria-hidden")).toBe("false");
    expect(preHidden.inert).toBe(false);
    expect(preHidden.getAttribute("aria-hidden")).toBe("true");
  });

  it("integrates with useFocusTrap when inertBackground is enabled", () => {
    function TrapModal() {
      const [open, setOpen] = useState(false);
      const trapRef = useFocusTrap<HTMLDivElement>(open, {
        inertBackground: true,
        onEscape: () => setOpen(false),
      });

      return (
        <>
          <main data-testid="trap-main">
            <button type="button" onClick={() => setOpen(true)}>
              Open trap
            </button>
          </main>
          {open && (
            <div ref={trapRef} role="dialog" aria-label="Trap dialog">
              <button type="button" onClick={() => setOpen(false)}>
                Close trap
              </button>
            </div>
          )}
        </>
      );
    }

    render(<TrapModal />);
    const main = screen.getByTestId("trap-main");
    expect(Boolean(main.inert)).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Open trap" }));
    expect(main.inert).toBe(true);
    expect(main.getAttribute("aria-hidden")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Close trap" }));
    expect(main.inert).toBe(false);
    expect(main.getAttribute("aria-hidden")).toBeNull();
  });
});
