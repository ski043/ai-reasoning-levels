export interface RoomDetails {
  name: string;
  description: string;
  pricePerNight: number;
}

export const ROOM_DETAILS: RoomDetails = {
  name: "The Bathysphere Suite",
  description:
    "An Art Deco brass-and-walnut abyssal observatory 3,800 meters beneath the sea, with a panoramic dome overlooking glowing hydrothermal vents and deep-ocean life.",
  pricePerNight: 35000,
};
