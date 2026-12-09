"use client";

import React from "react";
import { PattyLayout } from "../parts/PattyLayout";

/**
 * Desktop view for Patty's Drive-Thru (ADR 0062).
 */
export function DesktopView() {
  return <PattyLayout touch={false} />;
}

export default DesktopView;
