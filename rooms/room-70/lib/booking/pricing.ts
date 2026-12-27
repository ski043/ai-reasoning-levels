import { daysBetween, nightCount } from "./dates.ts";
import { ROOM_DETAILS } from "./roomDetails.ts";
import type { IsoDate, Stay } from "./types.ts";

export function totalPrice(stay: Stay): number {
  return nightCount(stay) * ROOM_DETAILS.pricePerNight;
}

/** What a guest gets back who cancels a confirmed stay today. */
export function refundFor(stay: Stay, today: IsoDate): number {
  const daysUntilCheckIn = daysBetween(today, stay.checkIn);
  if (daysUntilCheckIn >= 7) return totalPrice(stay);
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice(stay) / 2);
  return 0;
}
