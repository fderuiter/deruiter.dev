"use client";

import React from "react";
import { DEFAULT_SETUP, type Setup } from "@/lib/for-better-or-bulk";
import { useCabinetTouch } from "@/components/arcade/mobile";
import type { ControlMode } from "./input";
import { ForBetterOrBulkSessionProvider } from "./ForBetterOrBulkSession";
import { ForBetterOrBulkLayout } from "./parts/ForBetterOrBulkLayout";

interface ForBetterOrBulkGameProps {
  /** The plan the setup screen starts from; tests pass their own. */
  initialSetup?: Setup;
  initialMode?: ControlMode;
}

/**
 * Standalone wrapper around `ForBetterOrBulkSessionProvider` and
 * `ForBetterOrBulkLayout` for direct mounts and existing tests. Inside
 * `PlayCabinet`, `ForBetterOrBulkClient` mounts the session above
 * `DesktopView`, `TabletView`, and `PhoneView` via `defineGameViews`.
 */
export function ForBetterOrBulkGame({
  initialSetup = DEFAULT_SETUP,
  initialMode = "solo",
}: ForBetterOrBulkGameProps) {
  const touch = useCabinetTouch();
  return (
    <ForBetterOrBulkSessionProvider
      initialSetup={initialSetup}
      initialMode={initialMode}
      touch={touch}
    >
      <ForBetterOrBulkLayout touch={touch} />
    </ForBetterOrBulkSessionProvider>
  );
}
