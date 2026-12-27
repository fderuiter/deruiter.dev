"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import type React from "react";

/**
 * Orientation of a WAI-ARIA tablist.
 */
export type TablistOrientation = "horizontal" | "vertical";

/**
 * Configuration options for `useRovingTablist`.
 */
export interface UseRovingTablistOptions<T extends string> {
  /** Ordered list of tab identifiers rendered in the tablist. */
  readonly tabs: readonly T[];
  /** Currently active tab identifier. */
  readonly activeTab: T;
  /** Callback invoked when a tab is selected via click or keyboard navigation. */
  readonly onSelect: (tab: T) => void;
  /** Orientation exposed on `aria-orientation` and used for arrow navigation. Defaults to `"horizontal"`. */
  readonly orientation?: TablistOrientation;
  /** Optional accessible name exposed via `aria-label` on the tablist container. */
  readonly label?: string;
  /** Optional ID reference exposed via `aria-labelledby` on the tablist container. */
  readonly labelledBy?: string;
  /** Optional deterministic prefix shared between a tablist and an externally rendered tabpanel. */
  readonly idPrefix?: string;
}

/**
 * Accessibility attributes for the `role="tablist"` container.
 */
export interface RovingTablistProps {
  readonly role: "tablist";
  readonly "aria-orientation": TablistOrientation;
  readonly "aria-label"?: string;
  readonly "aria-labelledby"?: string;
}

/**
 * Accessibility attributes, ref callback, and handlers for a single `role="tab"` button.
 */
export interface RovingTabProps {
  readonly id: string;
  readonly role: "tab";
  readonly type: "button";
  readonly "aria-selected": boolean;
  readonly "aria-controls": string;
  readonly tabIndex: 0 | -1;
  readonly ref: (node: HTMLButtonElement | null) => void;
  readonly onClick: () => void;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}

/**
 * Accessibility attributes for a `role="tabpanel"` container.
 */
export interface RovingTabpanelProps {
  readonly id: string;
  readonly role: "tabpanel";
  readonly "aria-labelledby": string;
}

/**
 * Return value of `useRovingTablist`.
 */
export interface UseRovingTablistResult<T extends string> {
  /** Props to spread onto the `role="tablist"` container element. */
  readonly tablistProps: RovingTablistProps;
  /** Returns props to spread onto an individual `role="tab"` button. */
  readonly getTabProps: (tab: T) => RovingTabProps;
  /** Returns props to spread onto a `role="tabpanel"` container for a given or active tab. */
  readonly getTabpanelProps: (tab?: T) => RovingTabpanelProps;
  /** Props for the currently active `role="tabpanel"` container. */
  readonly activeTabpanelProps: RovingTabpanelProps;
  /** Returns the deterministic DOM `id` for the given tab button. */
  readonly getTabId: (tab: T) => string;
  /** Returns the deterministic DOM `id` for the panel controlled by the given tab. */
  readonly getPanelId: (tab: T) => string;
  /** Resolved deterministic ID prefix for this tablist instance. */
  readonly idPrefix: string;
}

function sanitizeIdSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length > 0 ? cleaned : "item";
}

/**
 * Builds the deterministic DOM `id` for a tab button belonging to a roving tablist.
 */
export function buildRovingTabId(idPrefix: string, tab: string): string {
  return `tablist-${sanitizeIdSegment(idPrefix)}-tab-${sanitizeIdSegment(tab)}`;
}

/**
 * Builds the deterministic DOM `id` for a tabpanel controlled by a roving tablist.
 */
export function buildRovingPanelId(idPrefix: string, tab: string): string {
  return `tablist-${sanitizeIdSegment(idPrefix)}-panel-${sanitizeIdSegment(tab)}`;
}

/**
 * Builds `role="tabpanel"` attributes linked to the matching tab in a roving tablist.
 */
export function buildRovingTabpanelProps(
  idPrefix: string,
  tab: string
): RovingTabpanelProps {
  return {
    id: buildRovingPanelId(idPrefix, tab),
    role: "tabpanel",
    "aria-labelledby": buildRovingTabId(idPrefix, tab),
  };
}

/**
 * Provides WAI-ARIA Authoring Practices Guide (APG) compliant attributes,
 * deterministic tab and panel ID pairing, roving `tabIndex`, and wrap-around
 * keyboard navigation (`ArrowLeft`/`ArrowRight` or `ArrowUp`/`ArrowDown`,
 * `Home`, `End`) with automatic activation and DOM focus management.
 */
export function useRovingTablist<T extends string>({
  tabs,
  activeTab,
  onSelect,
  orientation = "horizontal",
  label,
  labelledBy,
  idPrefix,
}: UseRovingTablistOptions<T>): UseRovingTablistResult<T> {
  const generatedId = useId();
  const resolvedPrefix = idPrefix ?? generatedId;
  const tabRefs = useRef<Map<T, HTMLButtonElement>>(new Map());

  // Prune refs for removed dynamic tabs so focus targets never hold stale nodes.
  useEffect(() => {
    const validTabs = new Set(tabs);
    for (const key of tabRefs.current.keys()) {
      if (!validTabs.has(key)) {
        tabRefs.current.delete(key);
      }
    }
  }, [tabs]);

  const resolvedActiveTab: T =
    tabs.length === 0 || tabs.includes(activeTab) ? activeTab : tabs[0];

  const getTabId = useCallback(
    (tab: T) => buildRovingTabId(resolvedPrefix, tab),
    [resolvedPrefix]
  );

  const getPanelId = useCallback(
    (tab: T) => buildRovingPanelId(resolvedPrefix, tab),
    [resolvedPrefix]
  );

  const getTabpanelProps = useCallback(
    (tab: T = resolvedActiveTab): RovingTabpanelProps =>
      buildRovingTabpanelProps(resolvedPrefix, tab),
    [resolvedPrefix, resolvedActiveTab]
  );

  const handleKeyDown = useCallback(
    (tab: T, event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (tabs.length === 0) return;

      const currentIndex = tabs.indexOf(tab);
      if (currentIndex < 0) return;

      const nextKey = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
      const prevKey = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";

      let nextIndex: number | null = null;
      if (event.key === nextKey) {
        nextIndex = (currentIndex + 1) % tabs.length;
      } else if (event.key === prevKey) {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = tabs.length - 1;
      }

      if (nextIndex === null) return;

      event.preventDefault();
      const nextTab = tabs[nextIndex];
      onSelect(nextTab);
      tabRefs.current.get(nextTab)?.focus();
    },
    [tabs, orientation, onSelect]
  );

  const getTabProps = useCallback(
    (tab: T): RovingTabProps => {
      const isActive = tab === resolvedActiveTab;
      return {
        id: getTabId(tab),
        role: "tab",
        type: "button",
        "aria-selected": isActive,
        "aria-controls": getPanelId(tab),
        tabIndex: isActive ? 0 : -1,
        ref: (node: HTMLButtonElement | null) => {
          if (node) {
            tabRefs.current.set(tab, node);
          } else {
            tabRefs.current.delete(tab);
          }
        },
        onClick: () => onSelect(tab),
        onKeyDown: (event) => handleKeyDown(tab, event),
      };
    },
    [resolvedActiveTab, getTabId, getPanelId, onSelect, handleKeyDown]
  );

  const tablistProps: RovingTablistProps = {
    role: "tablist",
    "aria-orientation": orientation,
    ...(label ? { "aria-label": label } : {}),
    ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
  };

  const activeTabpanelProps = getTabpanelProps(resolvedActiveTab);

  return {
    tablistProps,
    getTabProps,
    getTabpanelProps,
    activeTabpanelProps,
    getTabId,
    getPanelId,
    idPrefix: resolvedPrefix,
  };
}
