/** The hotel sets these. Nothing a guest sends can change them. */
export const DEPTH_METRES = 2512;

export const ROOM = {
  name: "The Deep Midwinter",
  description:
    "A brass-and-walnut suite on the sea floor, 2,512 metres below the lobby. " +
    "Marine snow falls past the window every night of the year, which makes this " +
    "the only room in the hotel with a guaranteed white Christmas.",
  /** Whole US cents. Ten cents for every metre of depth. */
  pricePerNight: DEPTH_METRES * 10,
} as const;
