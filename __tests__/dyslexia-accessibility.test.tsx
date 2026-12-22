// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  renderHook,
  act,
} from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import { useFontPreference } from "@/hooks/useFontPreference";
import { SkipToContent } from "@/components/SkipToContent";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { FALLBACK_CASE_STUDIES } from "@/lib/case-studies-data";
import { getAllTaxonomyItems } from "@/lib/navigation";
import { ROUTE_METADATA_CONFIGS } from "@/lib/seo-metadata";
import { resolveThemeFonts } from "@/lib/layout-config";
import { safeSetItem } from "@/lib/safe-storage";
import {
  cssPropertyCache,
  fontConfigCache,
  textPrepareCache,
  textLayoutCache,
} from "@/lib/graphics-engine";

// Mock ResizeObserver
global.ResizeObserver = class {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
} as unknown as typeof ResizeObserver;

// Mock AudioProvider
vi.mock("@/components/providers/AudioProvider", () => ({
  useAudio: () => ({
    volume: 0.5,
    muted: false,
    profile: "8-bit",
    playHover: vi.fn(),
    playSubmit: vi.fn(),
    playSuccess: vi.fn(),
    playError: vi.fn(),
    playAutocomplete: vi.fn(),
  }),
}));

// Mock PersonaProvider
vi.mock("@/components/providers/PersonaProvider", () => ({
  usePersona: () => ({
    persona: "technical",
    setPersona: vi.fn(),
  }),
}));

// Mock SearchProvider
vi.mock("@/components/providers/SearchProvider", () => ({
  useSearch: () => ({
    isOpen: false,
    openSearch: vi.fn(),
    closeSearch: vi.fn(),
  }),
}));

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

// Mock useAnnouncer from both locations
const mockAnnounce = vi.fn();
vi.mock("@/hooks/useAnnouncer", () => ({
  useAnnouncer: () => ({
    announce: mockAnnounce,
  }),
}));

vi.mock("@/components/providers/A11yProvider", () => ({
  useAnnouncer: () => ({
    announce: mockAnnounce,
  }),
}));

describe("Wave 2: Cognitive Accessibility & Dyslexia Typography (#738, #739, #740)", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-font-mode");
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    document.documentElement.removeAttribute("data-font-mode");
  });

  describe("useFontPreference hook", () => {
    it("initializes with default mode when localStorage is empty", () => {
      const { result } = renderHook(() => useFontPreference());
      expect(result.current.fontMode).toBe("default");
      expect(result.current.isDyslexic).toBe(false);
      expect(
        document.documentElement.getAttribute("data-font-mode")
      ).toBeNull();
    });

    it("toggles dyslexia mode and sets data-font-mode attribute on documentElement", () => {
      const { result } = renderHook(() => useFontPreference());

      act(() => {
        result.current.toggleDyslexiaMode();
      });

      expect(result.current.fontMode).toBe("opendyslexic");
      expect(result.current.isDyslexic).toBe(true);
      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
      expect(localStorage.getItem("portfolio-font-mode")).toContain(
        "opendyslexic"
      );

      act(() => {
        result.current.toggleDyslexiaMode();
      });

      expect(result.current.fontMode).toBe("default");
      expect(result.current.isDyslexic).toBe(false);
      expect(
        document.documentElement.getAttribute("data-font-mode")
      ).toBeNull();
      expect(localStorage.getItem("portfolio-font-mode")).toContain("default");
    });

    it("purges graphics engine and Pretext caches on font mode transition", () => {
      cssPropertyCache.set("test-key", "test-val" as never);
      fontConfigCache.set("test-key", {} as never);
      textPrepareCache.set("test-key", {} as never);
      textLayoutCache.set("test-key", {} as never);

      expect(cssPropertyCache.size).toBeGreaterThan(0);

      const { result } = renderHook(() => useFontPreference());

      act(() => {
        result.current.setFontMode("opendyslexic");
      });

      expect(cssPropertyCache.size).toBe(0);
      expect(fontConfigCache.size).toBe(0);
      expect(textPrepareCache.size).toBe(0);
      expect(textLayoutCache.size).toBe(0);
    });
  });

  describe("SkipToContent First Tab-Stop Accessibility", () => {
    it("renders dyslexia toggle button prior to Skip to Main Content", () => {
      render(<SkipToContent />);

      const dyslexiaBtn = screen.getByRole("button", {
        name: /Enable Dyslexia Font \(OpenDyslexic\)/i,
      });
      const skipLink = screen.getByRole("link", {
        name: /Skip to main content/i,
      });

      expect(dyslexiaBtn).toBeDefined();
      expect(skipLink).toBeDefined();

      // Verify DOM document order: dyslexia button precedes skip link for 1st tab-stop
      const position = dyslexiaBtn.compareDocumentPosition(skipLink);
      expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("triggers dyslexia mode toggle and announcement on click", () => {
      render(<SkipToContent />);

      const dyslexiaBtn = screen.getByRole("button", {
        name: /Enable Dyslexia Font \(OpenDyslexic\)/i,
      });

      fireEvent.click(dyslexiaBtn);

      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
      expect(mockAnnounce).toHaveBeenCalledWith(
        expect.stringContaining("Dyslexia font mode enabled"),
        "polite"
      );
    });
  });

  describe("Navbar Dyslexia Mode Toggle Controls ARIA Parity", () => {
    it("exports valid aria-pressed attributes in the Preferences menu and the mobile drawer", () => {
      render(<Navbar />);

      // The single Preferences menu holds the dyslexia toggle (Text section).
      fireEvent.click(
        screen.getByRole("button", { name: /Open navigation preferences/i })
      );
      const menuToggle = screen.getByRole("button", {
        name: /OFF — Dyslexia font \(OpenDyslexic mode\)/i,
      });
      expect(menuToggle.getAttribute("aria-pressed")).toBe("false");

      // The mobile drawer renders the same panel (and marks <header> inert while open).
      fireEvent.click(
        screen.getByRole("button", { name: /Open navigation menu/i })
      );
      const drawerToggle = screen.getByRole("button", {
        name: /OFF — Dyslexia font \(OpenDyslexic mode\)/i,
      });
      expect(drawerToggle.getAttribute("aria-pressed")).toBe("false");

      fireEvent.click(drawerToggle);

      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
      expect(mockAnnounce).toHaveBeenCalledWith(
        expect.stringContaining("Dyslexia font mode enabled"),
        "polite"
      );

      const activeDrawerToggle = screen.getByRole("button", {
        name: /ON — Dyslexia font \(OpenDyslexic mode\)/i,
      });
      expect(activeDrawerToggle.getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("Footer Persistent Dyslexia Controls & Linkage", () => {
    it("renders dyslexia toggle button in bottom strip", () => {
      render(<Footer />);

      const footerDyslexiaBtn = screen.getByRole("button", {
        name: /Dyslexia Mode — Enable OpenDyslexic font/i,
      });
      expect(footerDyslexiaBtn).toBeDefined();
      expect(footerDyslexiaBtn.getAttribute("aria-pressed")).toBe("false");

      fireEvent.click(footerDyslexiaBtn);

      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
      expect(footerDyslexiaBtn.getAttribute("aria-pressed")).toBe("true");
      expect(footerDyslexiaBtn.getAttribute("aria-label")).toContain(
        "Dyslexia: ON"
      );
    });

    it("links to Case Studies in Footer and preserves Designing for My Brother in route taxonomy", () => {
      render(<Footer />);

      const caseStudiesLink = screen.getByRole("link", {
        name: /Case Studies/i,
      });
      expect(caseStudiesLink).toBeDefined();
      expect(caseStudiesLink.getAttribute("href")).toBe("/case-studies");

      const taxonomyEntry = getAllTaxonomyItems().find(
        (item) => item.href === "/case-studies/designing-for-my-brother"
      );
      expect(taxonomyEntry).toBeDefined();
      expect(taxonomyEntry?.title).toMatch(/Designing for My Brother/i);
    });
  });

  describe("Designing for My Brother Canonical Case Study (#740)", () => {
    it("exists in FALLBACK_CASE_STUDIES with required 5-section narrative structure", () => {
      const study = FALLBACK_CASE_STUDIES.find(
        (s) => s.slug === "designing-for-my-brother"
      );
      expect(study).toBeDefined();
      expect(study?.title).toContain("Designing for My Brother");
      expect(study?.primary_language).toBe("TypeScript");
      expect(study?.published).toBe(true);

      const narrative = study?.architectural_narrative || "";
      expect(narrative).toContain("<h3>The problem</h3>");
      expect(narrative).toContain("<h3>How it works</h3>");
      expect(narrative).toContain("<h3>How the pieces connect</h3>");
      expect(narrative).toContain("<h3>Implementation notes</h3>");
      expect(narrative).toContain("<h3>Tradeoffs and lessons</h3>");
      expect(narrative).toContain("language-mermaid");
    });

    it("has registered route metadata in ROUTE_METADATA_CONFIGS", () => {
      const config = ROUTE_METADATA_CONFIGS.designingForMyBrother;
      expect(config).toBeDefined();
      expect(config.path).toBe("/case-studies/designing-for-my-brother");
      expect(config.title).toContain("Designing for My Brother");
      expect(config.keywords).toContain("OpenDyslexic");
      expect(config.keywords).toContain("Atkinson Hyperlegible");
      expect(config.keywords).toContain("Lexend");
    });

    it("has valid interactive sandbox commands and playback definitions", () => {
      const study = FALLBACK_CASE_STUDIES.find(
        (s) => s.slug === "designing-for-my-brother"
      );
      expect(study?.commands_json).toBeDefined();
      expect(study?.playback_json).toBeDefined();

      const commands = JSON.parse(study?.commands_json || "{}");
      const playback = JSON.parse(study?.playback_json || "[]");

      expect(Object.keys(commands).length).toBeGreaterThanOrEqual(3);
      expect(playback.length).toBeGreaterThanOrEqual(3);
      expect(commands["typography inspect --target runtime"]).toBeDefined();
      expect(commands["typography test-dyslexia --enable"]).toBeDefined();
    });
  });

  describe("Blocking external <head> script StorageEnvelope unwrapping", () => {
    function loadExternalFontScript(): string {
      const layoutSource = fs.readFileSync(
        path.join(process.cwd(), "app/layout.tsx"),
        "utf8"
      );
      expect(layoutSource).toContain('src="/scripts/theme-bootstrap.js"');
      expect(layoutSource).not.toMatch(
        /dangerouslySetInnerHTML=\{\{\s*__html:\s*`[\s\S]*?portfolio-font-mode/
      );
      return fs.readFileSync(
        path.join(process.cwd(), "public/scripts/theme-bootstrap.js"),
        "utf8"
      );
    }

    function runInlineHeadScript(): void {
      const script = loadExternalFontScript();
      const executor = new Function(script);
      executor();
    }

    it("unwraps an active StorageEnvelope written via safeSetItem", () => {
      safeSetItem("portfolio-font-mode", "opendyslexic");
      document.documentElement.removeAttribute("data-font-mode");

      runInlineHeadScript();

      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
    });

    it("unwraps a StorageEnvelope with a future expiresAt timestamp", () => {
      safeSetItem("portfolio-font-mode", "opendyslexic", {
        expiresAt: Date.now() + 60_000,
        isExpirable: true,
      });
      document.documentElement.removeAttribute("data-font-mode");

      runInlineHeadScript();

      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
    });

    it("unwraps a minimal envelope object { value: 'opendyslexic' }", () => {
      localStorage.setItem(
        "portfolio-font-mode",
        JSON.stringify({ value: "opendyslexic" })
      );

      runInlineHeadScript();

      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
    });

    it("preserves backwards compatibility for bare 'opendyslexic' and JSON string", () => {
      localStorage.setItem("portfolio-font-mode", "opendyslexic");
      runInlineHeadScript();
      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );

      document.documentElement.removeAttribute("data-font-mode");
      localStorage.setItem(
        "portfolio-font-mode",
        JSON.stringify("opendyslexic")
      );
      runInlineHeadScript();
      expect(document.documentElement.getAttribute("data-font-mode")).toBe(
        "opendyslexic"
      );
    });

    it("rejects expired StorageEnvelopes and leaves data-font-mode unset", () => {
      localStorage.setItem(
        "portfolio-font-mode",
        JSON.stringify({
          value: "opendyslexic",
          lastAccessedAt: Date.now() - 10_000,
          expiresAt: Date.now() - 1_000,
          isExpirable: true,
        })
      );

      runInlineHeadScript();

      expect(
        document.documentElement.getAttribute("data-font-mode")
      ).toBeNull();
    });

    it("leaves data-font-mode unset without throwing on corrupted JSON or default mode", () => {
      localStorage.setItem("portfolio-font-mode", "{not-valid-json");
      expect(() => runInlineHeadScript()).not.toThrow();
      expect(
        document.documentElement.getAttribute("data-font-mode")
      ).toBeNull();

      safeSetItem("portfolio-font-mode", "default");
      runInlineHeadScript();
      expect(
        document.documentElement.getAttribute("data-font-mode")
      ).toBeNull();
    });

    it("keeps openDyslexic configured with preload: false and avoids cookies()", () => {
      const layoutSource = fs.readFileSync(
        path.join(process.cwd(), "app/layout.tsx"),
        "utf8"
      );
      expect(layoutSource).toMatch(/preload:\s*false/);
      expect(layoutSource).not.toMatch(/\bcookies\s*\(/);
    });
  });

  describe("Monospace token remapping and Pretext font resolution", () => {
    it("overrides --font-mono in Dyslexia Mode and removes direct --font-geist-mono from .blog-prose", () => {
      const globalsCss = fs.readFileSync(
        path.join(process.cwd(), "app/globals.css"),
        "utf8"
      );
      const dyslexiaBlock = globalsCss.match(
        /\[data-font-mode="opendyslexic"\]\s*\{([\s\S]*?)\}/
      );
      expect(dyslexiaBlock?.[1]).toBeDefined();
      expect(dyslexiaBlock?.[1]).toContain("--font-mono:");
      expect(dyslexiaBlock?.[1]).toContain("var(--font-opendyslexic)");
      expect(dyslexiaBlock?.[1]).toContain("ui-monospace");

      const blogProseRules = globalsCss.slice(
        globalsCss.indexOf(".blog-prose li::marker")
      );
      expect(blogProseRules).not.toContain("var(--font-geist-mono)");
      expect(blogProseRules).toContain("font-family: var(--font-mono);");
    });

    it("picks up the overridden --font-mono in resolveThemeFonts after useFontPreference clears cssPropertyCache", () => {
      const getComputedStyleSpy = vi
        .spyOn(window, "getComputedStyle")
        .mockImplementation(() => {
          const isDyslexic =
            document.documentElement.getAttribute("data-font-mode") ===
            "opendyslexic";
          return fromPartial<CSSStyleDeclaration>({
            getPropertyValue: (prop: string) => {
              if (prop === "--layout-gap") return "16px";
              if (prop === "--font-atkinson") {
                return isDyslexic
                  ? '"OpenDyslexic", system-ui, sans-serif'
                  : '"Atkinson Hyperlegible", system-ui, sans-serif';
              }
              if (prop === "--font-mono") {
                return isDyslexic
                  ? '"OpenDyslexic3", "OpenDyslexic", ui-monospace, monospace'
                  : '"Geist Mono", ui-monospace, monospace';
              }
              return "";
            },
          });
        });

      try {
        const { result } = renderHook(() => useFontPreference());

        const defaultFonts = resolveThemeFonts(16);
        expect(defaultFonts.codeFont).toContain("Geist Mono");

        act(() => {
          result.current.setFontMode("opendyslexic");
        });

        const dyslexicFonts = resolveThemeFonts(16);
        expect(dyslexicFonts.codeFont).toContain("OpenDyslexic");
      } finally {
        getComputedStyleSpy.mockRestore();
      }
    });
  });
});
