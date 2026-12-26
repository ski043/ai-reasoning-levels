import type { RoomInfo } from "./types";

/** The hotel's side of the bargain. Guests never send a price. */
export const ROOM: RoomInfo = {
  name: "Room 68, The Last Second",
  description:
    "A suite behind the great clock of the hotel, where it has been one second to midnight for a very long time. " +
    "The champagne is still pouring, the fireworks are still open over the river, and nobody has touched the red button. " +
    "One double bed, one fireplace, two balcony doors, one cat.",
  pricePerNight: 36500,
};

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** A century. Far beyond any real calendar, small enough to answer at once. */
export const MAX_AVAILABILITY_NIGHTS = 36_525;
