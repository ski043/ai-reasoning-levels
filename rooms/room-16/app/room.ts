export const room = {
  name: "The Manta Suite",
  description:
    "A walnut and brass sanctuary overlooking a deep-sea manta migration.",
  pricePerNight: 48000,
};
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
