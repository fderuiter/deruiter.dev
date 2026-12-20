"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/**
 * Target accepted by `useFormErrorFocus`: a DOM element, a React ref to an
 * element, an element ID string resolved via `document.getElementById`, or a
 * lazy resolver function returning the element after React commits.
 */
export type FormErrorFocusTarget =
  | HTMLElement
  | RefObject<HTMLElement | null>
  | string
  | (() => HTMLElement | null)
  | null
  | undefined;

/**
 * Return contract for `useFormErrorFocus`.
 */
export interface UseFormErrorFocusResult {
  /**
   * Schedules focus on the provided invalid field after the next React DOM
   * commit so `aria-invalid` and `aria-describedby` are already present when
   * assistive technology reads the focused control.
   */
  requestErrorFocus: (target: FormErrorFocusTarget) => void;
  /**
   * Clears any pending post-commit focus request before it runs.
   */
  clearPendingFocus: () => void;
}

function resolveFocusTarget(target: FormErrorFocusTarget): HTMLElement | null {
  if (!target) return null;
  if (typeof target === "string") {
    return typeof document !== "undefined"
      ? document.getElementById(target)
      : null;
  }
  if (typeof target === "function") {
    return target();
  }
  if ("current" in target) {
    return target.current;
  }
  return target;
}

/**
 * Defers moving focus to an invalid form field until after React commits
 * validation attributes (`aria-invalid`, `aria-describedby`, and inline error
 * text) to the DOM.
 */
export function useFormErrorFocus(): UseFormErrorFocusResult {
  const pendingTargetRef = useRef<FormErrorFocusTarget>(null);
  const [focusRequestId, setFocusRequestId] = useState(0);

  const requestErrorFocus = useCallback((target: FormErrorFocusTarget) => {
    pendingTargetRef.current = target;
    setFocusRequestId((prev) => prev + 1);
  }, []);

  const clearPendingFocus = useCallback(() => {
    pendingTargetRef.current = null;
  }, []);

  useEffect(() => {
    if (focusRequestId === 0) return;
    const target = pendingTargetRef.current;
    pendingTargetRef.current = null;
    const element = resolveFocusTarget(target);
    element?.focus();
  }, [focusRequestId]);

  return { requestErrorFocus, clearPendingFocus };
}
