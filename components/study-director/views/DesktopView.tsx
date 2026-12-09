"use client";

import React from "react";
import { StudyDirectorLayout } from "@/components/study-director/parts/StudyDirectorLayout";

/**
 * Study Director's desktop view (ADR 0062). Reads no device and preserves the
 * desktop office and classic desk layouts.
 */
export function DesktopView() {
  return <StudyDirectorLayout touch={false} />;
}
