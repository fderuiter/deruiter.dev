"use client";

import { useEffect, useRef } from "react";
import { getActiveFocusTrapContainer } from "@/hooks/useFocusTrap";

export interface UseDismissibleLayerOptions {
  /** Whether this overlay layer is currently open and eligible for Escape dismissal. */
  active: boolean;
  /** Callback invoked when this layer is topmost and Escape is pressed. */
  onDismiss: () => void;
  /**
   * Optional container ref for this layer. When provided, the layer is skipped
   * while it sits inside an inert subtree or outside an active focus trap
   * (for example, behind an open modal).
   */
  elementRef?: React.RefObject<HTMLElement | null>;
}

interface DismissibleLayerEntry {
  id: symbol;
  onDismissRef: React.RefObject<() => void>;
  elementRef?: React.RefObject<HTMLElement | null>;
}

const layerStack: DismissibleLayerEntry[] = [];
let listenerAttached = false;
let nativePopoverDismissedInTurn = false;

function isLayerInert(entry: DismissibleLayerEntry): boolean {
  const el = entry.elementRef?.current;
  if (!el) return false;
  return Boolean(el.closest("[inert]"));
}

function isLayerBlockedByFocusTrap(
  entry: DismissibleLayerEntry,
  activeTrapContainer: HTMLElement | null
): boolean {
  if (!activeTrapContainer) return false;
  const el = entry.elementRef?.current;
  return !el || !activeTrapContainer.contains(el);
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  if (event.defaultPrevented) return;

  if (nativePopoverDismissedInTurn) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    return;
  }

  const activeTrapContainer = getActiveFocusTrapContainer();

  for (let i = layerStack.length - 1; i >= 0; i--) {
    const entry = layerStack[i];
    if (isLayerInert(entry)) continue;
    if (isLayerBlockedByFocusTrap(entry, activeTrapContainer)) continue;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    entry.onDismissRef.current();
    return;
  }
}

function syncDocumentListener(): void {
  if (typeof document === "undefined") return;
  if (layerStack.length > 0 && !listenerAttached) {
    document.addEventListener("keydown", handleDocumentKeyDown);
    listenerAttached = true;
  } else if (layerStack.length === 0 && listenerAttached) {
    document.removeEventListener("keydown", handleDocumentKeyDown);
    listenerAttached = false;
  }
}

/**
 * Records that a browser-native popover light-dismissed during the current
 * event turn, preventing the same Escape keypress from also dismissing an
 * underlying layer on the dismissal stack.
 */
export function notifyNativePopoverDismissed(): void {
  nativePopoverDismissedInTurn = true;
  queueMicrotask(() => {
    nativePopoverDismissedInTurn = false;
  });
}

/**
 * Registers an active overlay on the shared LIFO Escape dismissal stack.
 *
 * Pressing Escape invokes only the topmost active, non-inert layer and stops
 * further propagation so underlying menus or dialogs remain open.
 *
 * @param options - Layer activation state, dismissal callback, and optional container ref.
 */
export function useDismissibleLayer({
  active,
  onDismiss,
  elementRef,
}: UseDismissibleLayerOptions): void {
  const layerIdRef = useRef<symbol>(Symbol("dismissible-layer"));
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!active) return;

    const id = layerIdRef.current;
    layerStack.push({ id, onDismissRef, elementRef });
    syncDocumentListener();

    return () => {
      const index = layerStack.findIndex((entry) => entry.id === id);
      if (index !== -1) {
        layerStack.splice(index, 1);
      }
      syncDocumentListener();
    };
  }, [active, elementRef]);
}
