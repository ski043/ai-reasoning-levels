export const room = {
  name: "The Blue Hour",
  description:
    "An Art Deco hideaway 42 metres below the waves, with a private observation balcony on the humpback migration route.",
  pricePerNight: 42000,
};

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "expired" | "cancelled";
  holdExpiresAt: string | null;
  refundAmount: number;
};

export const DAY = 86_400_000;
export const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);
export const daysBetween = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY;
export const plusDays = (start: string, days: number) => isoDate(Date.parse(start) + days * DAY);

export function refund(booking: Booking, today: string) {
  if (booking.status !== "confirmed") return 0;
  const until = daysBetween(today, booking.checkIn);
  return until >= 7 ? booking.totalPrice : until >= 2 ? Math.floor(booking.totalPrice / 2) : 0;
}
