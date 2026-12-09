"use client";

import React from "react";
import { StudyDirectorLayout } from "@/components/study-director/parts/StudyDirectorLayout";

/**
 * Study Director's tablet view (ADR 0062). Renders the touch-fitted office and
 * desk without reading the device.
 */
export function TabletView() {
  return <StudyDirectorLayout touch />;
}
