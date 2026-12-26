export const room = {
  name: "Tsukimi Suite",
  description:
    "A private mountain ryokan above the lake. Watch the New Year lanterns rise over Mount Fuji from your own cedar balcony.",
  pricePerNight: 48000,
};

export type Status = "held" | "confirmed" | "waiting" | "cancelled" | "expired";
export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: Status;
  holdExpiresAt: string | null;
  refundAmount: number;
};
export type Night = { date: string; available: boolean };

export const DAY = 86_400_000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const utcDay = (ms: number) => Math.floor(ms / DAY) * DAY;
export const nightCount = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY;
export const addDays = (date: string, days: number) => isoDay(Date.parse(date) + days * DAY);

export function refund(checkIn: string, total: number, now: number) {
  const days = (Date.parse(checkIn) - utcDay(now)) / DAY;
  return days >= 7 ? total : days >= 2 ? Math.floor(total / 2) : 0;
}
