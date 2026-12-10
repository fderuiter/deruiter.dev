import type { ComponentPropsWithoutRef, Ref } from "react";

interface InteractiveCanvasProps extends Omit<
  ComponentPropsWithoutRef<"canvas">,
  "role"
> {
  ref?: Ref<HTMLCanvasElement>;
  /**
   * ARIA role for interactive game/simulator canvases. Defaults to
   * `"application"` so keyboard-operated playfields keep their ARIA landmark
   * contract across tests and assistive technologies.
   */
  canvasRole?: "application" | "img";
}

/**
 * Shared interactive `<canvas>` primitive for keyboard- and pointer-driven
 * studios and arcade playfields.
 */
export function InteractiveCanvas({
  canvasRole = "application",
  tabIndex = 0,
  ...props
}: InteractiveCanvasProps) {
  return <canvas role={canvasRole} tabIndex={tabIndex} {...props} />;
}
