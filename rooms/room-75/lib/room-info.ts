/** The room as the hotel sells it. Shared by the booking API and the 3D room. */
export const ROOM = {
  name: "The Last Minute — Suite XII",
  description:
    "The clockmaker's suite, hidden inside the hotel's great clock. Sleep behind the numerals, " +
    "step out onto the tower balcony above the old town, and watch the year end through the face of time itself. " +
    "A red button on a brass pedestal stops the clock, if you'd like to keep the last minute a little longer.",
  /** US cents. 31/12 — the last night of the year. */
  pricePerNight: 31200,
} as const;

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
