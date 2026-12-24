/** What the hotel lists. The price lives here and nowhere else. */
export const ROOM = {
  name: "The Drowned Light",
  description:
    "The lantern room of a lighthouse that slid to the bottom of the sea in 1911 and never went dark. " +
    "Sleep beside a tower of turning crystal while its beam sweeps the sea floor. " +
    "Guests are kindly asked not to sound the horn.",
  /** Whole US cents. */
  pricePerNight: 47_777,
} as const;

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
