/** The hotel sets these. Nothing a guest sends can change them. */
export const ROOM = {
  name: "The Paperweight Suite",
  description:
    "A warm top-floor room in deep snow, five minutes before midnight. " +
    "It has a fire, a balcony, and a snow globe on the table that you should look at closely. " +
    "Please do not disturb the globe.",
  // One dollar for every day of the year that is about to end.
  pricePerNight: 36_500,
} as const;
