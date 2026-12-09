"use client";

import React, {
  createContext,
  useContext,
  useRef,
  type ReactNode,
} from "react";
import { DEFAULT_SETUP, type Setup } from "@/lib/for-better-or-bulk";
import { useCabinetTutorial } from "@/components/arcade/tutorial";
import { useFbbLoud } from "./bursts";
import type { ControlMode } from "./input";
import { useForBetterOrBulkSession } from "./useForBetterOrBulkSession";

/**
 * The page's opening plan: the default cart with the helper on, so a
 * one-player day starts with the other person working too.
 */
export const FBB_PAGE_SETUP: Setup = { ...DEFAULT_SETUP, assist: true };

export type ForBetterOrBulkSession = ReturnType<
  typeof useForBetterOrBulkSession
>;

interface ForBetterOrBulkSessionValue {
  readonly session: ForBetterOrBulkSession;
  readonly loud: boolean;
  readonly boundaryRef: React.RefObject<HTMLDivElement | null>;
}

const ForBetterOrBulkSessionContext =
  createContext<ForBetterOrBulkSessionValue | null>(null);

interface ForBetterOrBulkSessionProviderProps {
  readonly initialSetup?: Setup;
  readonly initialMode?: ControlMode;
  readonly touch?: boolean;
  readonly children: ReactNode;
}

/**
 * Hosts For Better or Bulk's session above its desktop, tablet, and phone
 * views (ADR 0062) so live view swaps preserve the active run.
 */
export function ForBetterOrBulkSessionProvider({
  initialSetup = FBB_PAGE_SETUP,
  initialMode = "solo",
  touch = false,
  children,
}: ForBetterOrBulkSessionProviderProps) {
  const loud = useFbbLoud();
  const tutorial = useCabinetTutorial();
  const boundaryRef = useRef<HTMLDivElement | null>(null);
  const session = useForBetterOrBulkSession({
    initialSetup,
    initialMode,
    loud,
    touch,
    boundaryRef,
    tutorial,
  });

  return (
    <ForBetterOrBulkSessionContext.Provider
      value={{ session, loud, boundaryRef }}
    >
      {children}
    </ForBetterOrBulkSessionContext.Provider>
  );
}

/** Session slot for `defineGameViews` in `ForBetterOrBulkClient`. */
export function ForBetterOrBulkCabinetSession({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <ForBetterOrBulkSessionProvider initialSetup={FBB_PAGE_SETUP}>
      {children}
    </ForBetterOrBulkSessionProvider>
  );
}

/** Reads the nearest For Better or Bulk session, or null outside one. */
export function useOptionalForBetterOrBulkSession(): ForBetterOrBulkSessionValue | null {
  return useContext(ForBetterOrBulkSessionContext);
}

/** Reads the active For Better or Bulk session; throws outside a provider. */
export function useForBetterOrBulkCabinetSession(): ForBetterOrBulkSessionValue {
  const value = useContext(ForBetterOrBulkSessionContext);
  if (!value) {
    throw new Error(
      "A For Better or Bulk view rendered outside ForBetterOrBulkSessionProvider."
    );
  }
  return value;
}
