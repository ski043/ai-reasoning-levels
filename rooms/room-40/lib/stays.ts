export const ROOM = {
  name: "The Northstar",
  description:
    "A private Christmas sleeper with a panoramic view of the snowbound peaks, a brass reading lamp and a fir lit with stars.",
  pricePerNight: 28000,
};

export const DAY = 86_400_000;
export const MAX_NIGHTS = 30;
export const dayOf = (instant: number) => Math.floor(instant / DAY);
export const isoDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
};

export type Night = { date: string; available: boolean };

export function refund(totalPrice: number, daysAhead: number) {
  if (daysAhead >= 7) return totalPrice;
  return daysAhead >= 2 ? Math.floor(totalPrice / 2) : 0;
}
