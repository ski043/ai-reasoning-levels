export const room = {
  name: "The North Star",
  description:
    "An alpine Christmas suite with a crackling hearth, a starlit fir and a front-row seat to the northern lights.",
  pricePerNight: 32500,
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
export const day = 86400000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const duration = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / day;

export function refund(b: Booking, today: string) {
  if (b.status !== "confirmed") return 0;
  const lead = duration(today, b.checkIn);
  return lead >= 7 ? b.totalPrice : lead >= 2 ? Math.floor(b.totalPrice / 2) : 0;
}
