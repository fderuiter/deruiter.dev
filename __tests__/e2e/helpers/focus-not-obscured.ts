import type { Page } from "@playwright/test";

/**
 * Shift+Tabs from the end of the site footer back up the page, as a keyboard
 * reader returning to the content does, and lists every focused control that
 * the browser leaves under the fixed navbar (#2325, WCAG 2.2 SC 2.4.11).
 * Controls inside a fixed or sticky box are skipped, the navbar's own links
 * among them, and so are controls taller than the room under the navbar. It
 * stops once focus reaches the navbar.
 */
export async function shiftTabUnderNavbar(
  page: Page,
  presses: number
): Promise<{ checked: number; offenders: string[] }> {
  await page.locator("footer").last().locator("a[href], button").last().focus();
  const offenders: string[] = [];
  let checked = 0;
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Shift+Tab");
    const result = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return { kind: "skip" as const };
      const header = document.querySelector("body header");
      if (header?.contains(el)) return { kind: "navbar" as const };
      for (let n: Element | null = el; n; n = n.parentElement) {
        const position = getComputedStyle(n).position;
        if (position === "fixed" || position === "sticky") {
          return { kind: "skip" as const };
        }
      }
      const navBottom = header?.getBoundingClientRect().bottom ?? 0;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0)
        return { kind: "skip" as const };
      if (rect.height > window.innerHeight - navBottom) {
        return { kind: "skip" as const };
      }
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 48);
      return rect.top < navBottom - 1
        ? {
            kind: "under" as const,
            text: `${el.tagName.toLowerCase()} "${name}" top ${Math.round(rect.top)} < navbar bottom ${Math.round(navBottom)}`,
          }
        : { kind: "clear" as const };
    });
    if (result.kind === "navbar") break;
    if (result.kind === "skip") continue;
    checked++;
    if (result.kind === "under") offenders.push(result.text);
  }
  return { checked, offenders };
}
