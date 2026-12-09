"use client";

import React, { createContext, useContext, type ReactNode } from "react";
import { useStudyDirectorSession } from "./useStudyDirectorSession";

export type StudyDirectorSession = ReturnType<typeof useStudyDirectorSession>;

const StudyDirectorSessionContext = createContext<StudyDirectorSession | null>(
  null
);

interface StudyDirectorSessionProviderProps {
  readonly officeFirst?: boolean;
  readonly touch?: boolean;
  readonly children: ReactNode;
}

/**
 * Hosts Study Director's session above its desktop, tablet, and phone views
 * (ADR 0062) so live view swaps preserve the active study and inbox state.
 */
export function StudyDirectorSessionProvider({
  officeFirst = true,
  touch = false,
  children,
}: StudyDirectorSessionProviderProps) {
  const session = useStudyDirectorSession({ touch, officeFirst });
  return (
    <StudyDirectorSessionContext.Provider value={session}>
      {children}
    </StudyDirectorSessionContext.Provider>
  );
}

/** Session slot for `defineGameViews` in `StudyDirectorClient`. */
export function StudyDirectorCabinetSession({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <StudyDirectorSessionProvider officeFirst>
      {children}
    </StudyDirectorSessionProvider>
  );
}

/** Reads the active Study Director session; throws outside a provider. */
export function useStudyDirectorCabinetSession(): StudyDirectorSession {
  const session = useContext(StudyDirectorSessionContext);
  if (!session) {
    throw new Error(
      "A Study Director view rendered outside StudyDirectorSessionProvider."
    );
  }
  return session;
}
