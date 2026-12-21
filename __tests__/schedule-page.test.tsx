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

  it("renders a streamlined Copy agenda & open calendar handoff with Copy agenda only and a clean direct fallback link", async () => {
    // Per the HTML Living Standard, window.open with "noopener,noreferrer" returns null even on success
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);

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

    const directLink = container?.querySelector(
      `a[href^="${GOOGLE_CALENDAR_URL}"]`
    ) as HTMLAnchorElement | null;
    expect(directLink).not.toBeNull();
    expect(directLink?.textContent).toContain("Open Google Calendar directly");
    expect(directLink?.getAttribute("href")).toBe(GOOGLE_CALENDAR_URL);
    expect(directLink?.getAttribute("href")).not.toContain("?");
    expect(container?.textContent).toContain("Find a time that works");
    expect(container?.textContent).toContain("Copy agenda & open calendar");
    expect(container?.textContent).toContain("Copy agenda only");
    expect(container?.textContent).toContain("Google Meet");

    // No modal dialog rendered
    expect(container?.querySelector('[role="dialog"]')).toBeNull();

    // Clicking the direct fallback link does not touch the clipboard
    await act(async () => {
      directLink?.click();
    });
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();

    // Clicking the primary combined button copies the agenda and opens Google Calendar
    const primaryBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Copy agenda & open calendar"));
    expect(primaryBtn).toBeDefined();

    await act(async () => {
      primaryBtn?.click();
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("• Next.js & React 19 Architecture")
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining("Timezone: Europe/London")
    );
    expect(openSpy).toHaveBeenCalledWith(
      GOOGLE_CALENDAR_URL,
      "_blank",
      "noopener,noreferrer"
    );
    expect(container?.textContent).toContain(
      "Agenda copied and Google Calendar opening in a new tab."
    );
    expect(container?.textContent).toContain(
      "direct Google Calendar link below if your browser blocked the new tab"
    );
    const handoffRegion = Array.from(
      container?.querySelectorAll('[role="status"]') || []
    ).find((el) =>
      el.textContent?.includes(
        "Agenda copied and Google Calendar opening in a new tab."
      )
    );
    expect(handoffRegion?.className).toContain("bg-emerald-500/10");
    expect(container?.querySelector('[role="dialog"]')).toBeNull();
  });

  it("handles window.open errors and clipboard failures gracefully during booking handoff", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);

    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const primaryBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Copy agenda & open calendar"));
    expect(primaryBtn).toBeDefined();

    // Case 1: clipboard succeeds, window.open returns null (HTML spec for noopener,noreferrer) -> success
    await act(async () => {
      primaryBtn?.click();
    });
    expect(container?.textContent).toContain(
      "Agenda copied and Google Calendar opening in a new tab."
    );

    // Case 2: clipboard succeeds, window.open throws -> warning
    openSpy.mockImplementationOnce(() => {
      throw new Error("Popup blocked");
    });
    await act(async () => {
      primaryBtn?.click();
    });
    expect(container?.textContent).toContain(
      "Agenda copied, but your browser blocked opening the new tab."
    );

    // Case 3: clipboard fails, window.open does not throw (returns null) -> warning
    (
      navigator.clipboard.writeText as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error("Clipboard denied"));
    openSpy.mockReturnValueOnce(null);
    await act(async () => {
      primaryBtn?.click();
    });
    expect(container?.textContent).toContain(
      "Google Calendar opening in a new tab, but clipboard access failed."
    );

    // Case 4: both clipboard fails and window.open throws -> warning
    (
      navigator.clipboard.writeText as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error("Clipboard denied"));
    openSpy.mockImplementationOnce(() => {
      throw new Error("Popup blocked");
    });
    await act(async () => {
      primaryBtn?.click();
    });
    expect(container?.textContent).toContain(
      "Clipboard access failed and your browser blocked opening the new tab."
    );

    // Case 5: Copy agenda only fails
    const copyOnlyBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Copy agenda only"));
    expect(copyOnlyBtn).toBeDefined();
    (
      navigator.clipboard.writeText as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error("Clipboard denied"));
    await act(async () => {
      copyOnlyBtn?.click();
    });
    expect(container?.textContent).toContain("Clipboard access failed.");

    // Direct Google Calendar fallback link remains present and clean
    const directLink = container?.querySelector(
      `a[href="${GOOGLE_CALENDAR_URL}"]`
    );
    expect(directLink).not.toBeNull();
  });

  it("populates global region-grouped timezones from Intl.supportedValuesOf and falls back cleanly when unavailable", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const select = container?.querySelector(
      'select[aria-label="Select Timezone"]'
    ) as HTMLSelectElement;
    const optgroups = Array.from(select.querySelectorAll("optgroup"));
    const groupLabels = optgroups.map((g) => g.getAttribute("label"));
    expect(groupLabels).toContain("America");
    expect(groupLabels).toContain("Europe");
    expect(groupLabels).toContain("Asia");
    expect(groupLabels).toContain("UTC");

    const options = Array.from(select.querySelectorAll("option")).map(
      (o) => o.value
    );
    expect(options).toContain("Asia/Tokyo");
    expect(options).toContain("Australia/Sydney");
    expect(options).toContain("America/Chicago");
    expect(options).toContain("UTC");

    // Now simulate Intl.supportedValuesOf being unavailable and a custom detectedTimeZone
    await act(async () => {
      root?.unmount();
    });
    root = createRoot(container!);

    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Intl,
      "supportedValuesOf"
    );
    const originalDateTimeFormat = Intl.DateTimeFormat;
    try {
      Object.defineProperty(Intl, "supportedValuesOf", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
        this: unknown,
        ...args: ConstructorParameters<typeof Intl.DateTimeFormat>
      ) {
        const instance = new originalDateTimeFormat(...args);
        const originalResolved = instance.resolvedOptions.bind(instance);
        vi.spyOn(instance, "resolvedOptions").mockReturnValue({
          ...originalResolved(),
          timeZone: "Custom/Mars_Base",
        });
        return instance;
      } as unknown as typeof Intl.DateTimeFormat);

      await act(async () => {
        root?.render(<SchedulePage />);
      });

      const fallbackSelect = container?.querySelector(
        'select[aria-label="Select Timezone"]'
      ) as HTMLSelectElement;
      const fallbackGroups = Array.from(
        fallbackSelect.querySelectorAll("optgroup")
      ).map((g) => g.getAttribute("label"));
      expect(fallbackGroups).toContain("America");
      expect(fallbackGroups).toContain("Europe");
      expect(fallbackGroups).toContain("Asia");
      expect(fallbackGroups).toContain("Africa");
      expect(fallbackGroups).toContain("Custom");

      const fallbackOptions = Array.from(
        fallbackSelect.querySelectorAll("option")
      ).map((o) => o.value);
      expect(fallbackOptions).toContain("Asia/Tokyo");
      expect(fallbackOptions).toContain("Africa/Johannesburg");
      expect(fallbackOptions).toContain("Custom/Mars_Base");
      expect(fallbackSelect.value).toBe("Custom/Mars_Base");
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(Intl, "supportedValuesOf", originalDescriptor);
      }
    }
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
    expect(serverHtml).toContain("Timezone: America/Chicago");
    expect(serverHtml).not.toContain("Timezone: Europe/Berlin");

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

  it("copies agenda context on Copy agenda only button click without a modal", async () => {
    await act(async () => {
      root?.render(<SchedulePage />);
    });

    const copyBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Copy agenda only"));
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

  it("copies customized agenda without minute totals when Copy agenda only is clicked with selected topics and leaves direct booking link clean", async () => {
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
    ).find((btn) => btn.textContent?.includes("Copy agenda only"));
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
