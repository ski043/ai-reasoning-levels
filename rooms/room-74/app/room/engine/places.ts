/** Where things are. Mirrors the dimensions in blender/scene.py. */
import * as THREE from "three";

export const EYE = 1.64;
export const PLAYER_RADIUS = 0.22;
export const DOOR_HALF = 0.95;

/** Rectangles the guest cannot walk into: [x0, x1, z0, z1]. */
export const COLLIDERS: [number, number, number, number][] = [
  // window wall either side of the doors
  [-4.6, -DOOR_HALF, -3.9, -3.56],
  [DOOR_HALF, 4.6, -3.9, -3.56],
  // window seats
  [-3.4, -1.6, -3.6, -3.34],
  [1.6, 3.4, -3.6, -3.34],
  [-4.2, -3.34, -1.46, 0.76], // fireplace
  [-2.55, -1.74, 0.58, 1.38], // armchair
  [-3.25, -2.72, 0.4, 1.04], // footstool
  [-2.4, -1.7, -1.9, -1.2], // champagne table
  [-3.72, -3.38, 1.45, 1.79], // floor lamp
  [-4.2, -3.45, 2.05, 2.86], // gramophone
  [-4.05, -2.18, 3.23, 3.6], // bookcase
  [1.58, 3.42, 2.84, 3.6], // desk
  [2.24, 2.76, 2.28, 2.78], // desk chair
  [1.95, 4.2, -1.58, 0.58], // bed
  [3.62, 4.2, -2.2, -1.68], // nightstand
  [3.62, 4.2, 0.68, 1.2],
  [3.12, 3.98, 1.66, 2.26], // suitcases
  [3.45, 4.2, 2.6, 3.2], // plant
  [1.15, 1.61, -2.95, -2.49], // the button's pedestal
  // balcony: balustrade, table, chairs, telescope, trees
  [-5, 5, -6.3, -5.68],
  [-5, -4.18, -6.3, -3.9],
  [4.18, 5, -6.3, -3.9],
  [-3.38, -2.72, -5.28, -4.62],
  [-3.95, -3.48, -4.98, -4.52],
  [-2.62, -2.18, -5.22, -4.78],
  [2.9, 3.6, -5.5, -4.8],
  [-4.25, -3.78, -5.7, -5.28],
  [3.76, 4.25, -4.4, -3.9],
  [-4.25, -3.82, -4.32, -3.9],
];

export const BOUNDS = { x0: -4.18, x1: 4.18, z0: -5.7, z1: 3.58 };

export interface Pose {
  position: [number, number, number];
  look: [number, number, number];
}

export type HotspotId =
  | "switch" | "button" | "doors" | "telescope" | "balconyChair" | "armchair" | "bed" | "diary" | "ledger"
  | "telephone" | "board" | "gramophone" | "champagne" | "clock" | "painting" | "sketches" | "roomDoor" | "horn";

export interface Hotspot {
  id: HotspotId;
  centre: [number, number, number];
  size: [number, number, number];
  label: string;
}

export const HOTSPOTS: Hotspot[] = [
  { id: "switch", centre: [0, 1.3, 3.52], size: [0.24, 0.3, 0.16], label: "Light switch" },
  { id: "button", centre: [1.38, 1.04, -2.72], size: [0.38, 0.3, 0.38], label: "The red button" },
  { id: "doors", centre: [0, 1.2, -3.72], size: [1.9, 2.4, 0.16], label: "Balcony doors" },
  { id: "telescope", centre: [3.25, 1.2, -5.15], size: [0.7, 0.45, 0.8], label: "Look through the telescope" },
  { id: "horn", centre: [1.98, 1.45, -6.0], size: [0.75, 0.75, 0.6], label: "The whale horn" },
  { id: "balconyChair", centre: [-2.4, 0.55, -5.0], size: [0.55, 0.9, 0.55], label: "Sit outside" },
  { id: "armchair", centre: [-2.15, 0.6, 0.98], size: [0.9, 1.1, 0.9], label: "Sit by the fire" },
  { id: "bed", centre: [2.9, 0.62, -0.5], size: [1.9, 0.5, 2.1], label: "Lie down" },
  { id: "diary", centre: [3.79, 0.7, 0.88], size: [0.3, 0.14, 0.36], label: "Read the old journal" },
  { id: "ledger", centre: [2.45, 0.86, 3.08], size: [0.66, 0.14, 0.44], label: "Guest ledger · book this room" },
  { id: "telephone", centre: [3.08, 1.0, 3.12], size: [0.3, 0.42, 0.3], label: "Ring the front desk" },
  { id: "board", centre: [2.5, 2.12, 3.52], size: [1.66, 1.08, 0.12], label: "Availability · book this room" },
  { id: "gramophone", centre: [-3.6, 1.25, 2.45], size: [0.75, 1.15, 0.7], label: "Gramophone" },
  { id: "champagne", centre: [-2.12, 0.86, -1.6], size: [0.34, 0.46, 0.34], label: "Open the champagne" },
  { id: "clock", centre: [-3.72, 1.47, -0.35], size: [0.26, 0.45, 0.44], label: "Wind the clock back" },
  { id: "painting", centre: [-3.77, 2.32, -0.35], size: [0.14, 1.1, 1.6], label: "The painting" },
  { id: "sketches", centre: [4.15, 2.4, -0.5], size: [0.12, 0.7, 1.9], label: "Pencil sketches" },
  { id: "roomDoor", centre: [-0.9, 1.2, 3.54], size: [1.0, 2.3, 0.14], label: "Room 74" },
];

export type SeatId = "bed" | "armchair" | "balconyChair";

export const SEATS: Record<SeatId, Pose> = {
  bed: { position: [3.58, 1.22, -0.5], look: [-1.5, 1.25, -2.3] },
  armchair: { position: [-2.22, 1.14, 0.96], look: [-4.2, 0.95, -0.15] },
  balconyChair: { position: [-2.42, 1.15, -4.92], look: [1.5, 1.9, -12] },
};

/** Where to stand up again. */
export const STAND: Record<SeatId, [number, number]> = {
  bed: [1.55, -0.5],
  armchair: [-1.4, 0.85],
  balconyChair: [-1.75, -4.6],
};

/** Good places to stand, used by the "take me there" list. */
export const VISITS: Record<string, Pose> = {
  switch: { position: [0.25, EYE, 2.3], look: [0, 1.3, 3.6] },
  button: { position: [0.6, EYE, -1.55], look: [1.45, 1.0, -2.85] },
  balcony: { position: [0.1, EYE, -4.55], look: [0.4, 1.75, -12] },
  booking: { position: [2.25, EYE, 1.45], look: [2.5, 1.55, 3.6] },
  diary: { position: [2.95, 1.45, 1.6], look: [3.82, 0.68, 0.85] },
  window: { position: [-1.3, EYE, -2.0], look: [-4.5, 1.2, -12] },
};

export function hotspotBox(h: Hotspot) {
  return new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...h.centre), new THREE.Vector3(...h.size));
}

export type Surface = "wood" | "rug" | "snow";

export function surfaceAt(x: number, z: number): Surface {
  if (z < -3.75) return "snow";
  if (x > -2.2 && x < 1.3 && z > -1.4 && z < 1.1) return "rug";
  return "wood";
}
