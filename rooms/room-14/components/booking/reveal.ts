/*
 * Scroll something into view inside the ledger's own page only. scrollIntoView
 * would also scroll the hotel's page around an iframe.
 */
export function reveal(element: Element | null): void {
  const page = element?.closest<HTMLElement>("[data-scroll]");
  if (!element || !page) return;
  const box = element.getBoundingClientRect();
  const view = page.getBoundingClientRect();
  if (!box.height) return;
  const below = box.bottom - view.bottom + 16;
  const above = box.top - view.top - 16;
  const by = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
  if (!by) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  page.scrollBy({ top: by, behavior: calm ? "auto" : "smooth" });
}
