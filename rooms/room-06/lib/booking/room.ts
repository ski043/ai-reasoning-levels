/** The room as the hotel sells it. The price lives here and nowhere else. */
export const ROOM = {
  name: "The Drowned Light",
  description:
    "The lantern room of a lighthouse that slid off its rock in the storm of November 1911, " +
    "sank standing up, and came to rest on the sea floor with its lamp still burning. " +
    "One bed, one keeper's logbook, windows most of the way round, and a fog signal you are asked not to sound.",
  pricePerNight: 42_000,
} as const;
