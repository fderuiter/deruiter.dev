"use client";

import React from "react";
import { ForBetterOrBulkLayout } from "@/components/for-better-or-bulk/parts/ForBetterOrBulkLayout";

/**
 * For Better or Bulk's desktop view (ADR 0062). Reads no device and preserves
 * the exact desktop venue, checklist, and keyboard controls.
 */
export function DesktopView() {
  return <ForBetterOrBulkLayout touch={false} />;
}
