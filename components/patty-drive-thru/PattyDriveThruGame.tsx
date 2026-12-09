"use client";

/**
 * Patty's Drive-Thru (ADR 0059, ADR 0062): standalone entry point wrapping
 * `PattySessionProvider` and `PattyLayout` so existing tests and direct
 * consumers continue to work while `PattyDriveThruClient` mounts dedicated
 * desktop, tablet, and phone views.
 */

import React from "react";
import type { ShiftConfig } from "@/lib/patty-drive-thru";
import { useCabinetTouch } from "@/components/arcade/mobile";
import { PattySessionProvider } from "./PattySession";
import { PattyLayout, type ViewChoice } from "./parts/PattyLayout";

interface PattyDriveThruGameProps {
  /** Shift settings; tests pass a fixed seed and duration. */
  config?: Partial<ShiftConfig>;
  /** Forces a view, for tests and for visitors who chose one. */
  initialView?: ViewChoice;
}

export function PattyDriveThruGame({
  config,
  initialView = "auto",
}: PattyDriveThruGameProps) {
  const touchCabinet = useCabinetTouch();

  return (
    <PattySessionProvider config={config}>
      <PattyLayout touch={touchCabinet} initialView={initialView} />
    </PattySessionProvider>
  );
}
