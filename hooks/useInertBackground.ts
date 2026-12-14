"use client";

import { useEffect } from "react";

interface SavedInertState {
  count: number;
  inert: boolean;
  hadInertAttr: boolean;
  ariaHidden: string | null;
}

const inertStateMap = new WeakMap<HTMLElement, SavedInertState>();

function acquireInert(element: HTMLElement): void {
  const existing = inertStateMap.get(element);
  if (existing) {
    existing.count += 1;
    element.inert = true;
    element.setAttribute("inert", "");
    element.setAttribute("aria-hidden", "true");
    return;
  }

  inertStateMap.set(element, {
    count: 1,
    inert: Boolean(element.inert),
    hadInertAttr: element.hasAttribute("inert"),
    ariaHidden: element.getAttribute("aria-hidden"),
  });
  element.inert = true;
  element.setAttribute("inert", "");
  element.setAttribute("aria-hidden", "true");
}

function releaseInert(element: HTMLElement): void {
  const existing = inertStateMap.get(element);
  if (!existing) return;

  existing.count -= 1;
  if (existing.count > 0) return;

  inertStateMap.delete(element);
  element.inert = existing.inert;
  if (!existing.hadInertAttr) {
    element.removeAttribute("inert");
  }
  if (existing.ariaHidden === null) {
    element.removeAttribute("aria-hidden");
  } else {
    element.setAttribute("aria-hidden", existing.ariaHidden);
  }
}

/**
 * Marks every non-ancestor sibling from the active modal container up to
 * document.body as inert and aria-hidden="true", using reference counting so
 * nested or stacked modals restore prior DOM state cleanly on close.
 *
 * @param active - Whether background isolation is currently active.
 * @param containerRef - Ref pointing to the active modal or drawer element.
 */
export function useInertBackground(
  active: boolean,
  containerRef: React.RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const container = containerRef.current;
    if (!container || !document.body.contains(container)) return;

    const affected: HTMLElement[] = [];
    let current: HTMLElement | null = container;

    while (current && current !== document.body) {
      const parent: HTMLElement | null = current.parentElement;
      if (!parent) break;

      for (const child of Array.from(parent.children)) {
        if (child instanceof HTMLElement && child !== current) {
          acquireInert(child);
          affected.push(child);
        }
      }

      current = parent;
    }

    return () => {
      for (const element of affected) {
        releaseInert(element);
      }
    };
  }, [active, containerRef]);
}
