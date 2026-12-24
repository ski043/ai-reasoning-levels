export const room = {
  name: "Aurora Suite",
  description:
    "A private alpine observatory with a brass sky window, a fireside library and a front-row seat for the northern lights.",
  pricePerNight: 36000,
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
export const dateAt = (time: number) => new Date(time).toISOString().slice(0, 10);
export const nightsBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / day;
