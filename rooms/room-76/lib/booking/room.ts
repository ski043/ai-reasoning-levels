import type { RoomInfo } from './types';

/** The one room this hotel books. */
export const ROOM: Readonly<RoomInfo> = Object.freeze({
  name: "The Year-Keeper's Suite — Room 365",
  description:
    'A firelit Art Deco penthouse at the very top of the tower, with champagne on ice, a gramophone and a snowbound balcony above the whole city. ' +
    'This is where the old year is carried out at midnight, so do stay up.',
  pricePerNight: 36500,
});
