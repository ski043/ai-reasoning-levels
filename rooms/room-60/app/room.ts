export const room = {
  name: "Tsukimi Suite",
  description: "A moon-viewing suite with a private cedar balcony above a snowy mountain lake.",
  pricePerNight: 38000,
};

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "waiting" | "confirmed" | "expired" | "cancelled";
  holdExpiresAt: string | null;
  refundAmount: number;
};
export const day = 86400000;
export const dateAt = (time: number) => new Date(time).toISOString().slice(0, 10);
