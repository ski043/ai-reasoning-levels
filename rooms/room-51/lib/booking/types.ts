export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface Night {
  date: string;
  available: boolean;
}

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}
