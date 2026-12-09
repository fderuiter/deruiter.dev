"use client";

import React from "react";
import type { AlignmentGuide } from "@/lib/proof";

interface ProofAlignmentGuidesProps {
  guides: AlignmentGuide[];
  containerWidth: number;
  maxHeight?: number;
}

export function ProofAlignmentGuides({
  guides,
  containerWidth,
  maxHeight = 520,
}: ProofAlignmentGuidesProps) {
  const maxGuideX = containerWidth || 760;

  return (
    <>
      {guides.map((guide, idx) => {
        if (guide.type === "vertical") {
          return (
            <line
              key={`guide-v-${idx}`}
              x1={guide.pos}
              y1={Math.max(0, guide.start)}
              x2={guide.pos}
              y2={Math.min(maxHeight, guide.end)}
              stroke="#06b6d4"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          );
        }
        return (
          <line
            key={`guide-h-${idx}`}
            x1={Math.max(0, guide.start)}
            y1={guide.pos}
            x2={Math.min(maxGuideX, guide.end)}
            y2={guide.pos}
            stroke="#10b981"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        );
      })}
    </>
  );
}
