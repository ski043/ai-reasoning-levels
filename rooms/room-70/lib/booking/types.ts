/** A calendar day as "YYYY-MM-DD". Such strings compare and sort in date order. */
export type IsoDate = string;

/** Covers every night from `checkIn` up to, but not including, `checkOut`. */
export interface Stay {
  checkIn: IsoDate;
  checkOut: IsoDate;
}

export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

/** A booking exactly as the API shows it. Money is in US cents. */
export interface Booking extends Stay {
  id: string;
  guestName: string;
  totalPrice: number;
  status: BookingStatus;
  /** UTC time while the status is "held", otherwise null. */
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface NightAvailability {
  date: IsoDate;
  available: boolean;
}

export interface RoomDetails {
  name: string;
  description: string;
  /** US cents. */
  pricePerNight: number;
}
