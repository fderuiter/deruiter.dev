// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { fireEvent } from "@testing-library/react";
import SchedulePage from "@/app/schedule/page";
import { CONTACT_FORM_DRAFT_KEY } from "@/components/ContactForm";
import { safeStorage } from "@/lib/safe-storage";

const GOOGLE_CALENDAR_URL = "https://calendar.app.google/YnR5oxos7ZTLyvUp8";

describe("SchedulePage Component & Interactive Agenda Customizer", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    safeStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
      container = null;
    }
    safeStorage.clear();
  });

  it("renders the consultation header, topic categories, focus guidance, and timezone selector without minute badges or Select All buttons", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    expect(container?.textContent).toContain("Say Hi & Book a Chat");
    expect(container?.textContent).toContain("30 minutes on Google Meet");
    expect(container?.textContent).toContain("Interactive Agenda Customizer");
    expect(container?.textContent).toContain(
      "Pick up to 3 focus topics to guide our 30-minute chat."
    );
    expect(container?.textContent).toContain("Code, Systems & Web Craft");
    expect(container?.textContent).toContain("Healthcare & Clinical Data");
    expect(container?.textContent).toContain("Saying Hi & Bouncing Ideas");
    expect(container?.textContent).toContain("Time Zone:");
    expect(container?.textContent).toContain("0/3 selected");
    expect(container?.textContent).not.toContain("Select All");
    expect(container?.textContent).not.toContain("+10m");
    expect(container?.textContent).not.toContain("+15m");
    expect(container?.textContent).not.toContain("Est.");
  });

  it("renders a clean Google Calendar booking link without query parameters and preserves the 2-step clipboard workflow", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const subtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) =>
      btn.textContent?.includes("Next.js & React 19 Architecture")
    );
    const timezoneSelect = container?.querySelector(
      'select[aria-label="Select Timezone"]'
    ) as HTMLSelectElement;

    await act(async () => {
      subtopicBtn?.click();
      fireEvent.change(timezoneSelect, { target: { value: "Europe/London" } });
    });

    const bookingBtn = container?.querySelector(
      `a[href^="${GOOGLE_CALENDAR_URL}"]`
    ) as HTMLAnchorElement | null;
    expect(bookingBtn).not.toBeNull();
    expect(bookingBtn?.textContent).toContain("Choose a time");
    expect(bookingBtn?.getAttribute("href")).toBe(GOOGLE_CALENDAR_URL);
    expect(bookingBtn?.getAttribute("href")).not.toContain("?");
    expect(container?.textContent).toContain("Find a time that works");
    expect(container?.textContent).toContain("Copy the agenda");
    expect(container?.textContent).toContain("Google Meet");

    // No modal dialog rendered
    expect(container?.querySelector('[role="dialog"]')).toBeNull();

    // Trigger booking action directly - should not overwrite visitor's clipboard without asking
    await act(async () => {
      bookingBtn?.click();
    });

    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
    expect(container?.querySelector('[role="dialog"]')).toBeNull();
  });

  it("omits the redundant /contact link above ContactForm while keeping the LinkedIn shortcut", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const contactLink = container?.querySelector('a[href="/contact"]');
    expect(contactLink).toBeNull();

    const emailLink = container?.querySelector(
      'a[href="mailto:fpderuiter@gmail.com"]'
    );
    expect(emailLink).toBeNull();

    const linkedinLink = container?.querySelector(
      'a[href="https://www.linkedin.com/in/frederick-de-ruiter-88012467/"]'
    );
    expect(linkedinLink).not.toBeNull();
    expect(linkedinLink?.textContent).toContain("LinkedIn Profile");

    const contactForm = container?.querySelector(
      'form[aria-label="Direct contact inquiry form"]'
    );
    expect(contactForm).not.toBeNull();
  });

  it("toggles subtopic items, updates card badges and summary, and keeps session duration fixed at 30 minutes", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    // Initially no subtopics selected -> default 30-min settings
    expect(container?.textContent).toContain("Default 30-min settings");
    expect(container?.textContent).toContain("30-Min General Chat");
    expect(container?.textContent).toContain("30-min Google Meet");
    expect(container?.textContent).toContain("30-Minute Session");

    // Click first subtopic button
    const subtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) =>
      btn.textContent?.includes("Next.js & React 19 Architecture")
    );
    expect(subtopicBtn).toBeDefined();

    await act(async () => {
      subtopicBtn?.click();
    });

    expect(container?.textContent).toContain("1 topic selected");
    expect(container?.textContent).toContain("1/3 selected");
    expect(container?.textContent).toContain(
      "Chat Agenda: Code, Systems & Web Craft"
    );
    expect(container?.textContent).toContain("30-min Google Meet");
    expect(container?.textContent).toContain("30-Minute Session");

    // Click second subtopic button in a different category
    const secondSubtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("GxP & eClinical Architecture"));
    expect(secondSubtopicBtn).toBeDefined();

    await act(async () => {
      secondSubtopicBtn?.click();
    });

    expect(container?.textContent).toContain("2 topics selected");
    expect(container?.textContent).toContain("30-min Google Meet");
    expect(container?.textContent).toContain("30-Minute Session");
  });

  it("shows a non-blocking focus helper note when more than 3 topics are selected and resets cleanly via Clear selection", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const topicsToSelect = [
      "Next.js & React 19 Architecture",
      "Canvas Physics & UI Engineering",
      "Open-Source Tooling & DX",
      "GxP & eClinical Architecture",
    ];

    for (const title of topicsToSelect.slice(0, 3)) {
      const btn = Array.from(container?.querySelectorAll("button") || []).find(
        (b) => b.textContent?.includes(title)
      );
      expect(btn).toBeDefined();
      await act(async () => {
        btn?.click();
      });
    }

    // 3 topics selected: agenda summary live region is mounted, no over-selection note yet
    expect(container?.textContent).toContain("3 topics selected");
    expect(container?.textContent).toContain("3/3 selected");
    const statusRegionsAtThree = Array.from(
      container?.querySelectorAll('[role="status"]') || []
    );
    expect(statusRegionsAtThree.length).toBeGreaterThanOrEqual(1);
    expect(
      statusRegionsAtThree.some((el) =>
        el.textContent?.includes("3 topics selected")
      )
    ).toBe(true);
    expect(
      statusRegionsAtThree.some((el) =>
        el.textContent?.includes("1 to 3 focus topics")
      )
    ).toBe(false);

    // 4th topic selected: show gentle non-blocking note, keep 30-Minute Session fixed
    const fourthBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((b) => b.textContent?.includes(topicsToSelect[3]));
    expect(fourthBtn).toBeDefined();
    await act(async () => {
      fourthBtn?.click();
    });

    expect(container?.textContent).toContain("4 topics selected");
    expect(container?.textContent).toContain("30-Minute Session");
    const helperNote = Array.from(
      container?.querySelectorAll('[role="status"]') || []
    ).find((el) => el.textContent?.includes("1 to 3 focus topics"));
    expect(helperNote).toBeDefined();
    expect(helperNote?.textContent).toContain("1 to 3 focus topics");
    expect(helperNote?.textContent).toContain("message form below");

    // Clear selection resets all selections and clears the note
    const clearBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((b) => b.textContent?.includes("Clear selection"));
    expect(clearBtn).toBeDefined();

    await act(async () => {
      clearBtn?.click();
    });

    expect(container?.textContent).toContain("Default 30-min settings");
    expect(container?.textContent).toContain("30-Min General Chat");
    expect(
      Array.from(container?.querySelectorAll('[role="status"]') || []).some(
        (el) => el.textContent?.includes("1 to 3 focus topics")
      )
    ).toBe(false);
    expect(
      Array.from(container?.querySelectorAll("button") || []).find((b) =>
        b.textContent?.includes("Clear selection")
      )
    ).toBeUndefined();
  });

  it("pre-fills ContactForm with dynamic subject and clean 30-minute bulleted agenda without minute totals", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const subjectInput = container?.querySelector(
      'input[name="subject"]'
    ) as HTMLInputElement;
    const messageInput = container?.querySelector(
      'textarea[name="message"]'
    ) as HTMLTextAreaElement;

    expect(subjectInput).not.toBeNull();
    expect(messageInput).not.toBeNull();

    expect(subjectInput.value).toBe("30-Min General Chat");
    expect(messageInput.value).toContain("30-minute general chat");

    // Toggle a subtopic
    const subtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Open-Source Tooling & DX"));

    await act(async () => {
      subtopicBtn?.click();
    });

    expect(subjectInput.value).toBe("Chat Agenda: Code, Systems & Web Craft");
    expect(messageInput.value).toContain("30-Minute Chat Agenda");
    expect(messageInput.value).toContain("• Open-Source Tooling & DX");
    expect(messageInput.value).not.toContain("(10m)");
    expect(messageInput.value).not.toContain("Estimated Duration");
  });

  it("isolates schedule drafts from /contact drafts and syncs subtopics and timezone until manually edited", async () => {
    safeStorage.setItem(CONTACT_FORM_DRAFT_KEY, {
      name: "Contact Route Draft",
      email: "contact@example.com",
      intent: "general",
      subject: "",
      message: "",
    });

    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const nameInput = container?.querySelector(
      'input[name="name"]'
    ) as HTMLInputElement;
    const subjectInput = container?.querySelector(
      'input[name="subject"]'
    ) as HTMLInputElement;
    const messageInput = container?.querySelector(
      'textarea[name="message"]'
    ) as HTMLTextAreaElement;
    const timezoneSelect = container?.querySelector(
      'select[aria-label="Select Timezone"]'
    ) as HTMLSelectElement;

    expect(nameInput.value).toBe("");
    expect(subjectInput.value).toBe("30-Min General Chat");
    expect(messageInput.value).toContain("30-minute general chat");

    await act(async () => {
      fireEvent.change(nameInput, { target: { value: "Ada Lovelace" } });
    });

    expect(
      safeStorage.getItem("portfolio_contact_form_draft_schedule")
    ).toEqual({
      name: "Ada Lovelace",
      email: "",
    });

    await act(async () => {
      fireEvent.change(timezoneSelect, {
        target: { value: "Europe/London" },
      });
    });

    expect(messageInput.value).toContain("Timezone: Europe/London");

    const dxSubtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Open-Source Tooling & DX"));

    await act(async () => {
      dxSubtopicBtn?.click();
    });

    expect(subjectInput.value).toBe("Chat Agenda: Code, Systems & Web Craft");
    expect(messageInput.value).toContain("• Open-Source Tooling & DX");
    expect(messageInput.value).toContain("Timezone: Europe/London");

    await act(async () => {
      fireEvent.change(subjectInput, {
        target: { value: "Custom Consultation Subject" },
      });
    });

    const gxpSubtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("GxP & eClinical Architecture"));

    await act(async () => {
      gxpSubtopicBtn?.click();
      fireEvent.change(timezoneSelect, { target: { value: "UTC" } });
    });

    expect(subjectInput.value).toBe("Custom Consultation Subject");
    expect(messageInput.value).toContain("• GxP & eClinical Architecture");
    expect(messageInput.value).toContain("Timezone: UTC");

    await act(async () => {
      fireEvent.change(messageInput, {
        target: { value: "Custom consultation message notes." },
      });
    });

    await act(async () => {
      dxSubtopicBtn?.click();
    });

    expect(subjectInput.value).toBe("Custom Consultation Subject");
    expect(messageInput.value).toBe("Custom consultation message notes.");
  });

  it("hydrates without mismatch across different server and browser timezones and syncs timezone after mount", async () => {
    // Unmount the default createRoot before running an SSR + hydrateRoot check
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }

    const originalDateTimeFormat = Intl.DateTimeFormat;
    const mockTimeZone = (tz: string) =>
      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
        this: unknown,
        ...args: ConstructorParameters<typeof Intl.DateTimeFormat>
      ) {
        const instance = new originalDateTimeFormat(...args);
        const originalResolved = instance.resolvedOptions.bind(instance);
        vi.spyOn(instance, "resolvedOptions").mockReturnValue({
          ...originalResolved(),
          timeZone: tz,
        });
        return instance;
      } as unknown as typeof Intl.DateTimeFormat);

    // Server renders in UTC
    mockTimeZone("UTC");
    const serverHtml = renderToString(<SchedulePage />);
    expect(serverHtml).toContain("America/Chicago");
    expect(serverHtml).not.toContain("Europe/Berlin");

    // Client hydrates in Europe/Berlin
    vi.restoreAllMocks();
    mockTimeZone("Europe/Berlin");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const hydrateContainer = document.createElement("div");
    hydrateContainer.innerHTML = serverHtml;
    document.body.appendChild(hydrateContainer);

    let hydratedRoot: Root | null = null;
    try {
      await act(async () => {
        hydratedRoot = hydrateRoot(hydrateContainer, <SchedulePage />);
      });

      // Zero React hydration errors
      expect(errorSpy).not.toHaveBeenCalled();

      // Post-mount effect synced select and unedited ContactForm message to Europe/Berlin
      const timezoneSelect = hydrateContainer.querySelector(
        'select[aria-label="Select Timezone"]'
      ) as HTMLSelectElement;
      const messageInput = hydrateContainer.querySelector(
        'textarea[name="message"]'
      ) as HTMLTextAreaElement;

      expect(timezoneSelect.value).toBe("Europe/Berlin");
      expect(messageInput.value).toContain("Timezone: Europe/Berlin");
    } finally {
      if (hydratedRoot) {
        await act(async () => {
          hydratedRoot?.unmount();
        });
      }
      hydrateContainer.remove();
    }
  });

  it("copies agenda context on Copy agenda button click without a modal", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const copyBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Copy agenda"));
    expect(copyBtn).toBeDefined();

    await act(async () => {
      copyBtn?.click();
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("30-minute general chat")
    );
    expect(copyBtn?.textContent).toContain("Agenda copied");
    expect(container?.querySelector('[role="dialog"]')).toBeNull();
  });

  it("copies customized agenda without minute totals when copy button is clicked with selected topics and leaves booking link clean", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const subtopicBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) =>
      btn.textContent?.includes("Next.js & React 19 Architecture")
    );
    expect(subtopicBtn).toBeDefined();

    await act(async () => {
      subtopicBtn?.click();
    });

    const copyBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Copy agenda"));
    expect(copyBtn).toBeDefined();

    await act(async () => {
      copyBtn?.click();
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("• Next.js & React 19 Architecture")
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.not.stringContaining("(10m)")
    );

    const bookingBtn = container?.querySelector(
      `a[href="${GOOGLE_CALENDAR_URL}"]`
    ) as HTMLAnchorElement | null;
    expect(bookingBtn).not.toBeNull();

    await act(async () => {
      bookingBtn?.click();
    });

    // writeText was called only once (by the explicit copy button, not by the booking link)
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(container?.querySelector('[role="dialog"]')).toBeNull();
  });
});
