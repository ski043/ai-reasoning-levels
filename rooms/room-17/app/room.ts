export const room = {
  name: "Manta Suite",
  description:
    "A walnut and brass sanctuary on the ocean floor, with a panoramic view of the manta migration.",
  pricePerNight: 32000,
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
export const day = 86400000;
export const dateString = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const nights = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / day;
export function refund(booking: Booking, today: string) {
  const days = nights(today, booking.checkIn);
  return booking.status !== "confirmed" || days < 2
    ? 0
    : days >= 7
      ? booking.totalPrice
      : Math.floor(booking.totalPrice / 2);
}
