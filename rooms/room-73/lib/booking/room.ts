/** The room, as the hotel sells it. The price is fixed here; requests can never change it. */
export const ROOM = {
  name: "Room 73 · The Last Minute",
  description:
    "Behind the great clock of the hotel tower, where it is always almost midnight. " +
    "A balcony over the snowbound old town, a fire that never quite goes out, and one red button. " +
    "One dollar for every night of the year.",
  pricePerNight: 36500,
} as const;

export const MAX_STAY_NIGHTS = 30;
