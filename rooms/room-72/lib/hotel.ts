/** Facts about the room that both the server and the 3D room use. */
export const ROOM = {
  name: "The Tidewater Suite (Room 72)",
  description:
    "A seventh-floor suite with a balcony over the old harbour town. A fire, a gramophone, a long-case clock, " +
    "a ceiling that remembers the stars, and a red button under glass. On New Year's Eve, something swims past.",
  pricePerNight: 36000,
} as const;

export const MAX_NIGHTS = 30;
export const MAX_NAME = 100;
