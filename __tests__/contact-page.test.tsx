// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ContactPage from "@/app/contact/page";

describe("ContactPage Component", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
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
  });

  it("renders the contact page header and breadcrumbs", async () => {
    await act(async () => {
      root?.render(<ContactPage />);
    });

    expect(container?.textContent).toContain("Let’s talk.");
    expect(container?.textContent).toContain("Say hello");
    expect(container?.textContent).toContain("Contact");
    expect(container?.textContent).toContain("Send me a message");
  });

  it("renders the integrated contact form", async () => {
    await act(async () => {
      root?.render(<ContactPage />);
    });

    const nameInput = container?.querySelector('input[name="name"]');
    expect(nameInput).not.toBeNull();

    const emailInput = container?.querySelector('input[name="email"]');
    expect(emailInput).not.toBeNull();

    const messageTextarea = container?.querySelector(
      'textarea[name="message"]'
    );
    expect(messageTextarea).not.toBeNull();
  });

  it("renders alternative channels including Google Meet sync, Newsletter, and LinkedIn", async () => {
    await act(async () => {
      root?.render(<ContactPage />);
    });

    expect(container?.textContent).toContain("More of a talking person?");
    expect(container?.textContent).toContain("Book a Chat");
    expect(container?.textContent).toContain("Notes from my projects");
    expect(container?.textContent).toContain("LinkedIn");
    expect(container?.textContent).toContain("GitHub");

    // Zero raw mailto links
    const mailtoLinks = container?.querySelectorAll('a[href^="mailto:"]');
    expect(mailtoLinks?.length).toBe(0);
    expect(container?.textContent).not.toContain("fpderuiter@gmail.com");
  });

  it("renders a single card frame around ContactForm and aligns surface and --accent tokens", async () => {
    await act(async () => {
      root?.render(<ContactPage />);
    });

    const mainCol = container?.querySelector(".lg\\:col-span-7");
    expect(mainCol).not.toBeNull();
    expect(mainCol?.className).not.toContain("bg-surface-1");
    expect(mainCol?.className).not.toContain("shadow-2xl");
    expect(mainCol?.className).not.toContain("rounded-2xl");

    const form = mainCol?.querySelector("form");
    expect(form).not.toBeNull();
    expect(form?.className).toContain("bg-surface-1");
    expect(form?.innerHTML).not.toContain("#13151a");
    expect(form?.innerHTML).not.toContain("#0d0e11");

    // Schedule card uses via-surface-1 to-surface-1 and page uses no brand-cyan
    const scheduleCard = container
      ?.querySelector('a[href="/schedule"]')
      ?.closest("div");
    expect(scheduleCard?.className).toContain("via-surface-1 to-surface-1");
    expect(scheduleCard?.className).not.toContain("#13151a");
    expect(container?.innerHTML).not.toContain("brand-cyan");

    const linkedinLink = container?.querySelector(
      'a[href="https://www.linkedin.com/in/frederick-de-ruiter-88012467/"]'
    );
    const githubLink = container?.querySelector(
      'a[href="https://github.com/fderuiter"]'
    );
    for (const link of [linkedinLink, githubLink]) {
      expect(link).not.toBeNull();
      expect(link?.className).toContain("hover:text-accent");
      expect(link?.className).toContain("hover:border-accent/40");
      expect(link?.querySelector("svg")?.getAttribute("class")).toContain(
        "text-accent"
      );
    }

    const flipBtn = Array.from(
      container?.querySelectorAll("button") || []
    ).find((btn) => btn.textContent?.includes("Based in Minnesota"));
    expect(flipBtn).toBeDefined();
    await act(async () => {
      flipBtn?.click();
    });
    expect(container?.textContent).toContain("Tactical Flame Mode");
    await act(async () => {
      flipBtn?.click();
    });
    expect(container?.textContent).toContain("Based in Minnesota");
  });
});
