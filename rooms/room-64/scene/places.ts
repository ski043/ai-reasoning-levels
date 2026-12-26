import { Vector3 } from "three";

// Shared by the physical fixtures, keyboard controls, projected hit areas
// and the two viewpoints for the midnight procession. Distances are metres.
export const positions = {
  button: new Vector3(1.49, 0.735, 1.083),
  light: new Vector3(-3.02, 1.294, -2.214),
  phone: new Vector3(-3.193, 1.102, 4.888),
  tea: new Vector3(2.135, 0.731, 0.485),
};

export type Item = keyof typeof positions;
export const threshold = -2.52;
export const viewingZ = 1.295;
export const balconyZ = -3.65;
export const showOffset = balconyZ - viewingZ;
