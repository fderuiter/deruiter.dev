"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { TooltipButton } from "@/components/ui/Tooltip";

export interface MoveTransferMenuItem {
  /** Unique identifier passed to `onSelect`. */
  readonly id: string;
  /** Primary visible label for the destination target. */
  readonly label: string;
  /** Optional secondary metadata displayed alongside the label. */
  readonly description?: string;
  /** Optional group heading used to visually cluster related targets. */
  readonly group?: string;
  /** Disables selection of this item when true. */
  readonly disabled?: boolean;
}

interface MoveTransferMenuProps {
  /** Accessible label for the trigger button. */
  readonly triggerLabel: string;
  /** Optional tooltip shown on hover/focus of the trigger button. */
  readonly triggerTooltip?: string;
  /** Icon rendered inside the trigger button. */
  readonly triggerIcon?: React.ReactNode;
  /** Optional visible text rendered inside the trigger button. */
  readonly triggerText?: string;
  /** Additional classes for the trigger button. */
  readonly triggerClassName?: string;
  /** Accessible label for the menu container. */
  readonly menuLabel: string;
  /** Destination targets displayed in the menu. */
  readonly items: readonly MoveTransferMenuItem[];
  /** Callback invoked when the user activates a destination target. */
  readonly onSelect: (itemId: string) => void;
  /** Message displayed when `items` is empty. */
  readonly emptyMessage?: string;
  /** Horizontal alignment of the popup menu relative to the trigger. */
  readonly align?: "left" | "right";
  /** Disables the trigger button when true. */
  readonly disabled?: boolean;
  /** Restores focus to the trigger button after selecting an item. Defaults to true. */
  readonly restoreFocusOnSelect?: boolean;
  /** Optional test identifier for the wrapper element. */
  readonly "data-testid"?: string;
}

/**
 * Accessible single-pointer and keyboard transfer menu built on TooltipButton.
 * Supports ArrowUp/ArrowDown/Home/End navigation, Escape dismissal, outside
 * click dismissal, and focus restoration to satisfy WCAG 2.2 SC 2.5.7 & 2.1.1.
 */
export const MoveTransferMenu: React.FC<MoveTransferMenuProps> = ({
  triggerLabel,
  triggerTooltip,
  triggerIcon,
  triggerText,
  triggerClassName = "",
  menuLabel,
  items,
  onSelect,
  emptyMessage = "No destinations available",
  align = "right",
  disabled = false,
  restoreFocusOnSelect = true,
  "data-testid": testId,
}) => {
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [initialFocusEdge, setInitialFocusEdge] = useState<"first" | "last">(
    "first"
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setIsOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const focusEnabledItem = useCallback(
    (startIndex: number, direction: 1 | -1) => {
      const total = items.length;
      if (total === 0) return;
      for (let offset = 0; offset < total; offset++) {
        const idx = (startIndex + offset * direction + total) % total;
        if (!items[idx]?.disabled) {
          itemRefs.current[idx]?.focus();
          return;
        }
      }
    },
    [items]
  );

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      if (initialFocusEdge === "last") {
        focusEnabledItem(items.length - 1, -1);
      } else {
        focusEnabledItem(0, 1);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, initialFocusEdge, focusEnabledItem, items.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen]);

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      setInitialFocusEdge("first");
      setIsOpen(true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      setInitialFocusEdge("last");
      setIsOpen(true);
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const focusedIndex = itemRefs.current.findIndex(
      (el) => el === document.activeElement
    );

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === "Tab") {
      setIsOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      focusEnabledItem(focusedIndex < 0 ? 0 : focusedIndex + 1, 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      focusEnabledItem(
        focusedIndex < 0 ? items.length - 1 : focusedIndex - 1,
        -1
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      focusEnabledItem(0, 1);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      focusEnabledItem(items.length - 1, -1);
    }
  };

  const handleSelectItem = (
    event: React.MouseEvent<HTMLButtonElement>,
    itemId: string
  ) => {
    event.stopPropagation();
    setIsOpen(false);
    onSelect(itemId);
    if (restoreFocusOnSelect) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  };

  let lastGroup: string | undefined;

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className="relative inline-flex"
    >
      <TooltipButton
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        tooltip={triggerTooltip ?? triggerLabel}
        onClick={(event) => {
          event.stopPropagation();
          setInitialFocusEdge("first");
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center justify-center gap-1 min-h-6 min-w-6 rounded transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed pointer-coarse:min-h-11 pointer-coarse:min-w-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan ${triggerClassName}`}
      >
        {triggerIcon}
        {triggerText ? <span>{triggerText}</span> : null}
      </TooltipButton>

      {isOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label={menuLabel}
          tabIndex={-1}
          onKeyDown={handleMenuKeyDown}
          onClick={(event) => event.stopPropagation()}
          className={`absolute top-full mt-1 z-50 min-w-52 max-w-xs max-h-64 overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 p-1 text-left shadow-2xl ${
            align === "left" ? "left-0" : "right-0"
          }`}
        >
          {items.length === 0 ? (
            <div className="px-2.5 py-2 text-xs font-mono text-zinc-400">
              {emptyMessage}
            </div>
          ) : (
            items.map((item, idx) => {
              const showGroupHeader =
                item.group && item.group !== lastGroup ? item.group : null;
              if (item.group) {
                lastGroup = item.group;
              }
              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader ? (
                    <div
                      role="presentation"
                      className="px-2.5 pt-1.5 pb-1 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400"
                    >
                      {showGroupHeader}
                    </div>
                  ) : null}
                  <button
                    ref={(node) => {
                      itemRefs.current[idx] = node;
                    }}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(event) => handleSelectItem(event, item.id)}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 pointer-coarse:min-h-11 text-left text-xs text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan"
                  >
                    <span className="truncate font-medium">{item.label}</span>
                    {item.description ? (
                      <span className="shrink-0 text-[10px] font-mono text-zinc-400">
                        {item.description}
                      </span>
                    ) : null}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
};
