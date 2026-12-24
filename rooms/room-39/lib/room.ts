export const room = {
  name: "The Snowglobe Suite",
  description:
    "A glass-roofed hideaway above a snowbound Alpine village, with a fireside bed and a front-row view of the northern lights.",
  pricePerNight: 39500,
};

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "waiting" | "confirmed" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
};
