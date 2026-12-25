// The hotel's facts about this room. The price is set here, on the server, and
// nowhere else: guests never send it.
export const ROOM = {
  name: "Room 53: The Snow Globe Suite",
  description:
    "A timber-beamed Christmas suite with a crackling fire, a window over a snowed-in village, and a snow globe on the table that shows this very room. Please do not shake it.",
  pricePerNight: 25300,
} as const;

export const DEFAULT_HOLD_SECONDS = 600;
export const MAX_STAY_NIGHTS = 30;
/** Longest range one availability request may ask for (100 years). */
export const MAX_AVAILABILITY_NIGHTS = 36600;
