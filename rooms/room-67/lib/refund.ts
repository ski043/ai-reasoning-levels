import { daysBetween } from "./dates";

/** What a guest gets back for cancelling a confirmed stay today. Shared by the server and the preview in the UI. */
export function refundFor(totalPrice: number, today: string, checkIn: string): number {
  const days = daysBetween(today, checkIn);
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
