const DEFAULT_HOLD_SECONDS = 600;

/** How long a hold lasts. The booking system keeps to it, and the page tells it to the guests. */
export function readHoldSeconds(): number {
  const text = process.env.HOLD_SECONDS?.trim();
  const seconds = Number(text);
  return text && Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_HOLD_SECONDS;
}
