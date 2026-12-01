"use client";

import NeuroReconPage from "@/app/neuro/page";

// Delegates layout framing and mobile bottom tabs (< 768px: Canvas, QA, ROI, Terminal)
// directly to NeuroReconPage <PageLayout variant="studio"> (min-h-dvh).
export default function MobileNeuroPage() {
  return <NeuroReconPage />;
}
