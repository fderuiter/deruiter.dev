import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlatformWorkbenchNav } from "@/components/platform/PlatformWorkbenchNav";
import { PLATFORM_TOOL_ITEMS } from "@/lib/navigation";

afterEach(cleanup);

describe("PlatformWorkbenchNav", () => {
  it("renders the hub link, Step 5 link, and all platform tools with aria-current on the active route", () => {
    for (const activeTool of PLATFORM_TOOL_ITEMS) {
      const { unmount } = render(
        <PlatformWorkbenchNav path={activeTool.href} />
      );

      const nav = screen.getByRole("navigation", {
        name: "Platform workbenches",
      });
      const hubLink = within(nav).getByRole("link", { name: "Platform hub" });
      expect(hubLink.getAttribute("href")).toBe("/platform");
      expect(hubLink.className).toContain("pointer-coarse:min-h-11");

      const stepFiveLink = within(nav).getByRole("link", {
        name: /Step 5 of 5: Clinical Data Platform/,
      });
      expect(stepFiveLink.getAttribute("href")).toBe("/platform");
      expect(stepFiveLink.className).toContain("pointer-coarse:min-h-11");

      for (const tool of PLATFORM_TOOL_ITEMS) {
        const link = within(nav).getByRole("link", { name: tool.title });
        expect(link.getAttribute("href")).toBe(tool.href);
        expect(link.className).toContain("pointer-coarse:min-h-11");
        expect(link.getAttribute("aria-current")).toBe(
          tool.href === activeTool.href ? "page" : null
        );
      }

      const currentLinks = nav.querySelectorAll('[aria-current="page"]');
      expect(currentLinks).toHaveLength(1);
      expect(currentLinks[0]?.getAttribute("href")).toBe(activeTool.href);

      unmount();
    }
  });
});
