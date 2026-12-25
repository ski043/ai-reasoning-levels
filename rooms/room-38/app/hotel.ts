export const room = {
  name: "Northstar Express",
  description:
    "A Christmas sleeper suite with a panoramic view of the snowy peaks, a velvet window seat and a tree all aglow.",
  pricePerNight: 38500,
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

export type Night = { date: string; available: boolean };
export const day = 86_400_000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const nights = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / day;
export const addDays = (start: string, n: number) => isoDay(Date.parse(start) + n * day);

export function refund(booking: Booking, today: string) {
  if (booking.status !== "confirmed") return 0;
  const until = nights(today, booking.checkIn);
  return until >= 7 ? booking.totalPrice : until >= 2 ? Math.floor(booking.totalPrice / 2) : 0;
}
