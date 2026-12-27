// Shapes of the booking API, exactly as SPEC.md defines them.
// Type-only module: safe to import from client components.

export type BookingStatus = 'held' | 'confirmed' | 'waiting' | 'cancelled' | 'expired';

export interface Booking {
  id: string;
  guestName: string;
  /** YYYY-MM-DD, first night of the stay. */
  checkIn: string;
  /** YYYY-MM-DD, the morning the guest leaves (not a night of the stay). */
  checkOut: string;
  /** Whole US cents. */
  totalPrice: number;
  status: BookingStatus;
  /** ISO 8601 UTC instant while status is "held", otherwise null. */
  holdExpiresAt: string | null;
  /** Whole US cents; 0 unless a confirmed booking was cancelled. */
  refundAmount: number;
}

export interface RoomInfo {
  name: string;
  description: string;
  /** Whole US cents. */
  pricePerNight: number;
}

export interface NightAvailability {
  date: string;
  available: boolean;
}
