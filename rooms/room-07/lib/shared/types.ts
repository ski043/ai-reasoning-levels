export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export type Booking = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
};

export type Night = { date: string; available: boolean };

export type RoomInfo = { name: string; description: string; pricePerNight: number };
