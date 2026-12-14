"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { IntentLink } from "@/components/ui/IntentLink";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isModifiedClick, scrollToElement } from "@/lib/scroll";
import { useAudio } from "@/components/providers/AudioProvider";
import { useSearch } from "@/components/providers/SearchProvider";
import { usePersona } from "@/components/providers/PersonaProvider";
import { isNavGroupActive, isNavMenu, PRIMARY_NAV } from "@/lib/navigation";
import { DesktopNavMenu } from "@/components/nav/DesktopNavMenu";
import { MobileNavSections } from "@/components/nav/MobileNavSections";
import {
  PreferencesMenu,
  PreferencesPanel,
} from "@/components/nav/PreferencesMenu";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useDismissibleLayer } from "@/hooks/useDismissibleLayer";
import { useResizeObserver } from "@/hooks/useResizeObserver";
import { IconSearch, IconX } from "@tabler/icons-react";

const noopSubscribe = () => () => {};
const supportsScrollTimeline = () =>
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("animation-timeline: scroll()");

export const Navbar: React.FC = () => {
  const supportsCssScroll = useSyncExternalStore(
    noopSubscribe,
    supportsScrollTimeline,
    () => false
  );
  const [isOpen, setIsOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState("hero");
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);

  const { playHover } = useAudio();
  const { openSearch } = useSearch();
  const { persona } = usePersona();
  const [showPreferences, setShowPreferences] = useState(false);

  const pathname = usePathname();
  const [prevPathname, setPrevPathname] = useState(pathname);

  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setIsOpen(false);
    setActiveDropdown(null);
    setShowPreferences(false);
  }

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.body.style.overflow = "";
    }
  }, [pathname]);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const preferencesTriggerRef = useRef<HTMLButtonElement>(null);
  const navContainerRef = useRef<HTMLDivElement>(null);

  const handleLinkHover = (e: React.MouseEvent<HTMLElement>) => {
    if (typeof window === "undefined") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pan = ((rect.left + rect.width / 2) / window.innerWidth) * 2 - 1;
    playHover(pan);
  };

  // 1. Scroll-driven backdrop color transition
  useEffect(() => {
    if (supportsCssScroll) return;

    const handleScroll = () => {
      if (window.scrollY > 20) {
        setIsScrolled(true);
      } else {
        setIsScrolled(false);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [supportsCssScroll]);

  // 2. Scroll Spy: active section observer
  useEffect(() => {
    if (pathname !== "/" || typeof IntersectionObserver === "undefined") return;

    const sections = ["hero", "case-studies", "about", "contact"];

    const callback = (entries: IntersectionObserverEntry[]) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          setActiveSection(entry.target.id);
        }
      });
    };

    const observer = new IntersectionObserver(callback, {
      rootMargin: "-25% 0px -55% 0px",
      threshold: 0.1,
    });

    sections.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        observer.observe(el);
      }
    });

    return () => {
      observer.disconnect();
    };
  }, [pathname]);

  // 3. Click outside dropdown handler
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        navContainerRef.current &&
        !navContainerRef.current.contains(e.target as Node)
      ) {
        setActiveDropdown(null);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const mobileMenuTrapRef = useFocusTrap<HTMLDivElement>(isOpen, {
    onEscape: () => {
      setIsOpen(false);
    },
    returnFocus: true,
    returnFocusTo: triggerRef,
    inertBackground: true,
  });

  // Body scroll locking and backdrop click dismissal when mobile menu is open
  useEffect(() => {
    if (!isOpen) return;
    document.body.style.overflow = "hidden";
    const drawer = mobileMenuTrapRef.current;
    const handleBackdropClick = (e: MouseEvent) => {
      if (e.target === e.currentTarget) {
        setIsOpen(false);
        document.body.style.overflow = "";
      }
    };
    drawer?.addEventListener("click", handleBackdropClick);
    return () => {
      drawer?.removeEventListener("click", handleBackdropClick);
      document.body.style.overflow = "";
    };
  }, [isOpen, mobileMenuTrapRef]);

  // A section picked from the mobile drawer is scrolled to once the drawer has
  // closed. Closing the drawer releases its focus trap, which queues a focus
  // restoration to the hamburger trigger; this timer is queued after it (all
  // effect cleanups in a commit run before any effect setup), so focus lands
  // on the section rather than being pulled back to the trigger.
  const pendingAnchorRef = useRef<string | null>(null);
  useEffect(() => {
    if (isOpen) return;
    const targetId = pendingAnchorRef.current;
    if (!targetId) return;
    pendingAnchorRef.current = null;
    const timer = setTimeout(() => scrollToElement(targetId), 0);
    return () => clearTimeout(timer);
  }, [isOpen]);

  // Accessibility: Layered Escape dismissal for desktop disclosures and the
  // preferences panel so tooltips dismiss first without closing the menu.
  useDismissibleLayer({
    active: showPreferences,
    onDismiss: () => {
      setShowPreferences(false);
      preferencesTriggerRef.current?.focus();
    },
    elementRef: navContainerRef,
  });

  useDismissibleLayer({
    active: Boolean(activeDropdown),
    onDismiss: () => {
      if (!activeDropdown) return;
      const trigger = menuTriggerRefs.current[activeDropdown];
      setActiveDropdown(null);
      trigger?.focus();
    },
    elementRef: navContainerRef,
  });

  // Handle smooth scroll clicks on homepage and universal mobile drawer dismissal
  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string
  ) => {
    setActiveDropdown(null);
    setIsOpen(false);
    setShowPreferences(false);
    if (typeof document !== "undefined") {
      document.body.style.overflow = "";
    }
    // Off the homepage, or with a modifier key (open in a new tab), the link
    // navigates as usual.
    if (pathname !== "/" || !href.startsWith("/#") || isModifiedClick(e)) {
      return;
    }
    e.preventDefault();
    const targetId = href.substring(2);
    if (!document.getElementById(targetId)) return;
    setActiveSection(targetId);
    if (isOpen) {
      pendingAnchorRef.current = targetId;
    } else {
      scrollToElement(targetId);
    }
  };

  const headerObserverRef = useResizeObserver<HTMLElement>(
    (entry) => {
      const h = Math.round(entry.contentRect.height);
      if (typeof document !== "undefined" && h > 0) {
        // Skip the :root write when the value is unchanged, so hydration does
        // not invalidate styles page-wide for nothing (ADR 0052, #817). The
        // comparison is against the current inline value, not the CSS
        // default, so a return to a previous height is never dropped.
        const root = document.documentElement.style;
        if (root.getPropertyValue("--header-height") !== `${h}px`) {
          root.setProperty("--header-height", `${h}px`);
          root.setProperty("--navbar-height", `${h}px`);
        }
      }
    },
    { trackVertical: true }
  );

  return (
    <>
      {/* Navbar Container */}
      <header
        ref={headerObserverRef}
        className={cn(
          "fixed top-0 inset-x-0 z-50 transition-all duration-300 w-full select-none pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]",
          supportsCssScroll
            ? "navbar-scroll-driven bg-transparent py-5"
            : isScrolled
              ? "bg-[#0d0e11]/95 backdrop-blur-xl border-b border-zinc-800/60 py-3 shadow-[0_4px_30px_rgba(0,0,0,0.5)]"
              : "bg-transparent py-5"
        )}
      >
        <div
          ref={navContainerRef}
          className="@container max-w-6xl 2xl:max-w-[85rem] mx-auto px-4 sm:px-6 md:px-10 flex flex-wrap justify-between items-center w-full gap-4 sm:gap-6 lg:gap-8"
        >
          {/* Logo / Wordmark */}
          <IntentLink
            href="/"
            onClick={(e) => handleNavClick(e, "/#hero")}
            onMouseEnter={handleLinkHover}
            className="group flex min-h-6 pointer-coarse:min-h-11 items-center gap-2.5 font-mono text-sm tracking-widest font-extrabold text-foreground cursor-pointer focus-visible:ring-2 focus-visible:ring-accent rounded-md shrink-0"
            aria-label="FDERUITER, Frederick de Ruiter home page"
          >
            <span className="relative flex h-2 w-2">
              <span className="motion-safe:animate-ping-settle absolute inline-flex h-full w-full rounded-full bg-accent/70 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-accent"></span>
            </span>
            <span className="tracking-wider">FDERUITER</span>
          </IntentLink>

          {/* Desktop Navigation Links. Media queries ignore the page's root
              font size, so at 200% text a 1440px viewport still matches xl
              while the group needs twice the room (#1643). The group therefore
              also requires enough header row to sit beside the wordmark on one
              row, measured in the root font size by the container query;
              otherwise the mobile bar below takes over. The logo plus the row
              gap take about 8.25rem. From xl to 2xl the row is 67rem at 100%
              text and the xl group about 54.6rem, so 66rem leaves room. At 2xl
              the row widens to 80rem (#1659); the group is narrower now that
              one Preferences menu replaces the reading-mode, dyslexia and
              sound controls, but the breakpoints are kept (#1847). */}
          <div
            data-testid="navbar-desktop-group"
            className="hidden xl:max-2xl:@min-[66rem]:flex 2xl:@min-[78rem]:flex items-center gap-2.5 lg:gap-3.5 2xl:gap-5 shrink-0"
          >
            <nav
              className="flex items-center gap-2.5 md:gap-3.5 lg:gap-4.5 shrink-0"
              aria-label="Main Navigation"
            >
              {PRIMARY_NAV.map((group) => {
                if (isNavMenu(group)) {
                  return (
                    <DesktopNavMenu
                      key={group.id}
                      group={group}
                      isCurrent={
                        isNavGroupActive(group, pathname) ||
                        (group.id === "about" &&
                          pathname === "/" &&
                          activeSection === "about")
                      }
                      isOpen={activeDropdown === group.id}
                      pathname={pathname}
                      persona={persona}
                      onToggle={() => {
                        setShowPreferences(false);
                        setActiveDropdown(
                          activeDropdown === group.id ? null : group.id
                        );
                      }}
                      onNavigate={handleNavClick}
                      onLinkHover={handleLinkHover}
                      triggerRef={(node) => {
                        menuTriggerRefs.current[group.id] = node;
                      }}
                    />
                  );
                }
                const isCurrent =
                  isNavGroupActive(group, pathname) ||
                  (group.id === "contact" &&
                    pathname === "/" &&
                    activeSection === "contact");
                const onHome = group.id === "contact" && pathname === "/";
                return (
                  <IntentLink
                    key={group.id}
                    href={onHome ? "/#contact" : group.href}
                    aria-current={isCurrent ? "page" : undefined}
                    onClick={(e) => {
                      if (onHome) {
                        handleNavClick(e, "/#contact");
                      } else {
                        setActiveDropdown(null);
                      }
                    }}
                    onMouseEnter={handleLinkHover}
                    className={cn(
                      "py-1 text-xs font-mono tracking-wider font-semibold transition-all duration-200 hover:text-foreground cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0",
                      isCurrent ? "text-accent font-bold" : "text-muted"
                    )}
                  >
                    {group.label}
                  </IntentLink>
                );
              })}
            </nav>

            {/* Quick-Access ⌘K Command Palette Trigger Button */}
            <button
              type="button"
              onClick={openSearch}
              onMouseEnter={handleLinkHover}
              className="flex items-center gap-1.5 md:gap-2 px-2.5 md:px-3 py-1.5 rounded-xl border border-zinc-800 bg-zinc-900/60 hover:border-accent/40 hover:bg-zinc-900 text-zinc-400 hover:text-white transition-all cursor-pointer shadow-sm focus:outline-none focus:ring-2 focus:ring-accent/40 shrink-0 whitespace-nowrap"
              aria-keyshortcuts="Meta+K"
            >
              <IconSearch
                className="w-3.5 h-3.5 text-zinc-400 shrink-0"
                aria-hidden="true"
              />
              <span className="text-xs font-mono hidden lg:inline">Search</span>
              <kbd className="kbd-badge text-[10px] text-zinc-400 font-mono">
                ⌘K
              </kbd>
              <span className="sr-only">: search portfolio and commands</span>
            </button>

            <PreferencesMenu
              isOpen={showPreferences}
              onToggle={() => {
                setActiveDropdown(null);
                setShowPreferences((isVisible) => !isVisible);
              }}
              onClose={() => setShowPreferences(false)}
              triggerRef={preferencesTriggerRef}
            />
          </div>

          {/* Mobile Header Actions (Search Button + Hamburger) */}
          <div
            data-testid="navbar-mobile-bar"
            className="xl:max-2xl:@min-[66rem]:hidden 2xl:@min-[78rem]:hidden flex flex-wrap items-center justify-end gap-2 min-w-0 max-w-full ml-auto relative z-50"
          >
            <button
              type="button"
              onClick={openSearch}
              className="flex items-center justify-center min-w-12 min-h-12 rounded-xl border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:text-accent transition-colors cursor-pointer"
              aria-label="Open Command Search"
            >
              <IconSearch className="w-4 h-4" />
            </button>

            {/* Mobile Hamburger Trigger */}
            <button
              ref={triggerRef}
              type="button"
              aria-expanded={isOpen}
              aria-controls="mobile-navigation"
              aria-label={
                isOpen ? "Close navigation menu" : "Open navigation menu"
              }
              onClick={() => setIsOpen(!isOpen)}
              className="flex items-center justify-center min-w-12 min-h-12 rounded-xl border border-zinc-800 bg-zinc-900/60 text-muted hover:text-foreground transition-colors cursor-pointer"
            >
              <svg
                className="w-5 h-5 fill-current"
                viewBox="0 0 24 24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  y="4"
                  width="24"
                  height="2"
                  rx="1"
                  className={cn(
                    "origin-center transition-all duration-300",
                    isOpen ? "rotate-45 translate-y-[6px]" : ""
                  )}
                />
                <rect
                  y="11"
                  width="24"
                  height="2"
                  rx="1"
                  className={cn(
                    "transition-all duration-300",
                    isOpen ? "opacity-0" : ""
                  )}
                />
                <rect
                  y="18"
                  width="24"
                  height="2"
                  rx="1"
                  className={cn(
                    "origin-center transition-all duration-300",
                    isOpen ? "-rotate-45 -translate-y-[8px]" : ""
                  )}
                />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Full-Screen Navigation Slide-out */}
      {isOpen && (
        <div
          ref={mobileMenuTrapRef}
          id="mobile-navigation"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation overlay"
          className="fixed inset-0 z-50 bg-zinc-950/98 backdrop-blur-2xl flex flex-col justify-between pt-[max(1.5rem,env(safe-area-inset-top)+1rem)] pb-[max(2rem,env(safe-area-inset-bottom)+1.5rem)] px-[max(1.5rem,env(safe-area-inset-left)+1rem)] overflow-y-auto"
        >
          <div className="relative z-10 flex flex-col gap-6">
            <div className="flex items-center justify-between border-b border-zinc-900/80 pb-3">
              <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-zinc-400">
                Navigation
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close navigation menu"
                className="flex items-center justify-center gap-1.5 min-w-12 min-h-12 px-3 rounded-xl border border-zinc-800 bg-zinc-900/70 text-xs font-mono font-bold text-zinc-300 hover:border-accent/40 hover:text-white transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <IconX className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>

            {/* Primary navigation: the same groups as the top bar */}
            <MobileNavSections
              pathname={pathname}
              persona={persona}
              onNavigate={handleNavClick}
            />

            {/* Preferences: reading mode, sound and text, the same panel as
                the desktop menu */}
            <div className="border-t border-zinc-900/80 pt-4">
              <PreferencesPanel variant="drawer" />
            </div>
          </div>

          <div className="relative z-10 pt-4 border-t border-zinc-900 flex items-center justify-between text-xs font-mono text-zinc-500">
            <span>© 2026 FREDERICK DE RUITER</span>
            <a
              href="https://github.com/fderuiter/deruiter.dev"
              target="_blank"
              rel="noopener noreferrer"
              className="text-zinc-400 hover:text-accent flex items-center gap-1 min-h-11 px-2 py-2"
            >
              GitHub ↗
            </a>
          </div>
        </div>
      )}
    </>
  );
};
