import type { RoomInfo } from "./types.ts";

/** One dime for every metre of water overhead. */
export const DEPTH_METRES = 3800;

export const ROOM: RoomInfo = {
  name: "The Lantern Room",
  description:
    "The top of a lighthouse that sank standing up. It is 3,800 metres down and still lit. " +
    "Sleep beneath the great lens, switch the lamp off to see who lives out there, " +
    "and leave the red button alone unless you miss the sky.",
  pricePerNight: DEPTH_METRES * 10,
};
