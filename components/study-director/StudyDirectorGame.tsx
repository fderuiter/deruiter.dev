"use client";

import React from "react";
import { useCabinetTouch } from "@/components/arcade/mobile/CabinetTouchContext";
import { StudyDirectorSessionProvider } from "./StudyDirectorSession";
import { StudyDirectorLayout } from "./parts/StudyDirectorLayout";

/**
 * Standalone wrapper around `StudyDirectorSessionProvider` and
 * `StudyDirectorLayout` for direct mounts and existing tests. Inside
 * `PlayCabinet`, `StudyDirectorClient` mounts the session above
 * `DesktopView`, `TabletView`, and `PhoneView` via `defineGameViews`.
 */
export const StudyDirectorGame: React.FC<{ officeFirst?: boolean }> = ({
  officeFirst = false,
}) => {
  const touch = useCabinetTouch();
  return (
    <StudyDirectorSessionProvider officeFirst={officeFirst} touch={touch}>
      <StudyDirectorLayout touch={touch} />
    </StudyDirectorSessionProvider>
  );
};
