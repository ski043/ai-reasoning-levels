export const room = {
  name: "Whalesong Suite",
  description:
    "A brass-lined hideaway on the ocean floor, with a panoramic reef window, a resident cat and a front-row seat to the whale shark migration.",
  pricePerNight: 28500,
};

export const DAY = 86_400_000;

export function isoDate(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

export function nights(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / DAY;
}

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

export function refund(booking: Booking, today: string) {
  if (booking.status !== "confirmed") return 0;
  const days = nights(today, booking.checkIn);
  return days >= 7 ? booking.totalPrice : days >= 2 ? Math.floor(booking.totalPrice / 2) : 0;
}
