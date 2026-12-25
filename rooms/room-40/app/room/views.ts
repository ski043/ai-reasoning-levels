export const views = {
  suite: "The suite",
  window: "Panoramic window",
  desk: "Writing desk",
  bed: "The bed",
  tree: "Christmas tree",
  fireside: "Fireside",
  pass: "Railway ticket",
};
export type ViewName = keyof typeof views;
export const viewNames = Object.keys(views) as ViewName[];
export type RoomAction = "button" | "lights" | "sound" | "booking" | "ticket";
