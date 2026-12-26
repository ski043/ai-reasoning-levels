import { addDays } from "./dates";

/** 7 days or more: everything. 2 to 6 days: half. Later than that: nothing. */
export function refundFor(totalPrice: number, today: string, checkIn: string): number {
  if (checkIn >= addDays(today, 7)) return totalPrice;
  if (checkIn >= addDays(today, 2)) return Math.floor(totalPrice / 2);
  return 0;
}
