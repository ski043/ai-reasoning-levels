/** Runs `work` when the page has nothing else to do, or after two seconds. */
export function whenQuiet(work: () => void): void {
  if (typeof requestIdleCallback === 'undefined') setTimeout(work, 100); else requestIdleCallback(work, { timeout: 2000 });
}
