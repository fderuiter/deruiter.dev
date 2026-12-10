import type { ComponentPropsWithoutRef, Ref } from "react";

interface ScrollableRegionProps extends Omit<
  ComponentPropsWithoutRef<"div">,
  "ref"
> {
  ref?: Ref<HTMLElement>;
  as?: "div" | "pre" | "nav" | "ul";
}

/**
 * Shared keyboard-focusable scrollable region (default `role="region"`,
 * `tabIndex={0}`) satisfying WCAG 2.1.1 Keyboard and axe-core
 * `scrollable-region-focusable`.
 */
export function ScrollableRegion({
  as = "div",
  role,
  tabIndex = 0,
  ref,
  children,
  ...props
}: ScrollableRegionProps) {
  if (as === "pre") {
    return (
      <pre
        ref={ref as Ref<HTMLPreElement>}
        role={role}
        tabIndex={tabIndex}
        {...(props as ComponentPropsWithoutRef<"pre">)}
      >
        {children}
      </pre>
    );
  }
  if (as === "nav") {
    return (
      <nav
        ref={ref as Ref<HTMLElement>}
        role={role}
        tabIndex={tabIndex}
        {...(props as ComponentPropsWithoutRef<"nav">)}
      >
        {children}
      </nav>
    );
  }
  if (as === "ul") {
    return (
      <ul
        ref={ref as Ref<HTMLUListElement>}
        role={role}
        tabIndex={tabIndex}
        {...(props as ComponentPropsWithoutRef<"ul">)}
      >
        {children}
      </ul>
    );
  }
  return (
    <div
      ref={ref as Ref<HTMLDivElement>}
      role={role ?? "region"}
      tabIndex={tabIndex}
      {...props}
    >
      {children}
    </div>
  );
}
