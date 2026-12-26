export const ROOM = {
  name: "Room 67 · The Keepsake",
  description:
    "The attic room of a hotel inside a snow globe. A matchbox for a bed, a teacup for a bath, a balcony over the village, and a very large neighbour asleep beyond the glass. Please do not press the red button.",
  /** US cents. The hotel sets this; nothing a guest sends can change it. */
  pricePerNight: 36_700,
} as const;

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
