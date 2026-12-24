export const room = {
  name: "Aurelia Suite",
  description:
    "A private suite on the ocean floor with a panoramic reef window, a king bed and a front-row seat to the moon jellies.",
  pricePerNight: 48000,
};

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "cancelled" | "expired" | "waiting";
  holdExpiresAt: string | null;
  refundAmount: number;
};

export const DAY = 86_400_000;
export const dateKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const nightsBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

export function refundFor(booking: Booking, today: string) {
  if (booking.status !== "confirmed") return 0;
  const days = nightsBetween(today, booking.checkIn);
  return days >= 7 ? booking.totalPrice : days >= 2 ? Math.floor(booking.totalPrice / 2) : 0;
}
