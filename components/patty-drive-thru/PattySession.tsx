"use client";

import React, {
  createContext,
  useContext,
  useRef,
  type ReactNode,
} from "react";
import type { ShiftConfig } from "@/lib/patty-drive-thru";
import { usePrefersReducedMotion } from "@/hooks/useMediaQuery";
import { usePattySession } from "./usePattySession";

export type PattySession = ReturnType<typeof usePattySession>;

interface PattySessionValue {
  readonly session: PattySession;
  readonly reducedMotion: boolean;
  readonly boundaryRef: React.RefObject<HTMLDivElement | null>;
}

const PattySessionContext = createContext<PattySessionValue | null>(null);

interface PattySessionProviderProps {
  readonly config?: Partial<ShiftConfig>;
  readonly children: ReactNode;
}

/**
 * Hosts Patty's Drive-Thru session above its desktop, tablet, and phone views
 * (ADR 0062) so live view swaps preserve the active shift and booth store.
 */
export function PattySessionProvider({
  config,
  children,
}: PattySessionProviderProps) {
  const reducedMotion = usePrefersReducedMotion();
  const boundaryRef = useRef<HTMLDivElement | null>(null);
  const session = usePattySession({ config, reducedMotion, boundaryRef });

  return (
    <PattySessionContext.Provider
      value={{ session, reducedMotion, boundaryRef }}
    >
      {children}
    </PattySessionContext.Provider>
  );
}

/** Session slot for `defineGameViews` in `PattyDriveThruClient`. */
export function PattyCabinetSession({
  children,
}: {
  readonly children: ReactNode;
}) {
  return <PattySessionProvider>{children}</PattySessionProvider>;
}

/** Reads the active Patty's Drive-Thru session; throws outside a provider. */
export function usePattyCabinetSession(): PattySessionValue {
  const value = useContext(PattySessionContext);
  if (!value) {
    throw new Error(
      "A Patty's Drive-Thru view rendered outside PattySessionProvider."
    );
  }
  return value;
}
