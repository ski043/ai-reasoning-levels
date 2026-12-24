export const room = {
  name: "The Manta Suite",
  description:
    "A private ocean-floor observatory with a panoramic reef window, a king bed and a front-row view of the mantas.",
  pricePerNight: 42000,
};

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  status: "held" | "confirmed" | "cancelled" | "expired" | "waiting";
  holdExpiresAt: string | null;
  totalPrice: number;
  refundAmount: number;
};
export type Night = { date: string; available: boolean };

export const DAY = 86400000;
export const dateString = (time: number) => new Date(time).toISOString().slice(0, 10);
export const days = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY;
export function refund(booking: Booking, today: string) {
  if (booking.status !== "confirmed") return 0;
  const lead = days(today, booking.checkIn);
  return lead >= 7 ? booking.totalPrice : lead >= 2 ? Math.floor(booking.totalPrice / 2) : 0;
}
