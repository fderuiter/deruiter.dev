"use client";

import React from "react";
import { ForBetterOrBulkLayout } from "@/components/for-better-or-bulk/parts/ForBetterOrBulkLayout";

/**
 * For Better or Bulk's tablet view (ADR 0062). Renders the touch-fitted venue
 * and dock without reading the device.
 */
export function TabletView() {
  return <ForBetterOrBulkLayout touch />;
}
