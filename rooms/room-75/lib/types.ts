export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

/** A booking exactly as the API returns it (see SPEC.md). */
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
