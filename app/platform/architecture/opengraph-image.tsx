import {
  createSocialImageResponse,
  OG_IMAGE_SIZE,
  OG_IMAGE_CONTENT_TYPE,
} from "@/lib/og-image";
export const runtime = "nodejs";
export const alt =
  "Clinical Data Platform architecture views | Frederick de Ruiter";
export const size = OG_IMAGE_SIZE;
export const contentType = OG_IMAGE_CONTENT_TYPE;
export default function Image() {
  return createSocialImageResponse({
    category: "CLINICAL DATA PLATFORM",
    title: "Platform architecture views",
    description:
      "One synthetic platform drawn as conceptual, logical and physical views from one data source.",
    badge: "ARCHITECTURE // SYNTHETIC",
    tags: ["Conceptual", "Logical", "Physical", "UML and BPMN"],
    systemStatus: "INTERACTIVE DIAGRAM",
  });
}
