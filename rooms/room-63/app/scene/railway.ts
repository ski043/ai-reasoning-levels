import * as T from "three";
import { batch, box, canvas, curve, group, orb, plane, rod, type XYZ } from "./craft";

// The railway depicted on the travel poster crosses the ravine below the deck.
export function railway(scene: T.Scene) {
  const basic = (color: number) => new T.MeshBasicMaterial({ color });
  const metal = basic(0x131d31),
    snow = basic(0x8fadd5),
    red = basic(0xbb2d32);
  const rim = basic(0x6c1d31),
    gold = basic(0xffd98a);
  const height = (x: number) => 0.0035 * x * x - 0.036 * x - 0.85;
  const wire = group(scene);
  for (const gap of [0, 0.115]) {
    const coords: XYZ[] = Array.from({ length: 17 }, (_, i) => {
      const x = i * 6 - 48;
      return [x, height(x) + gap, -26];
    });
    curve(wire, metal, coords, 0.017, 72, 5);
  }
  for (const s of [-1, 1]) {
    const x = 48 * s,
      y = height(x);
    rod(wire, metal, [x, -14, -26], [x, y + 0.6, -26], 0.33, 8, 0.15);
    rod(wire, metal, [x - s * 1.7, y + 0.1, -26], [x + s * 0.35, y + 0.1, -26], 0.16);
  }
  batch(wire);

  const carriage = group(scene),
    cabin = group(carriage);
  const glass = canvas(256, 128, (c) => {
    const g = c.createLinearGradient(0, 0, 30, 128);
    g.addColorStop(0, "#ffd893");
    g.addColorStop(0.6, "#dc7d3f");
    g.addColorStop(1, "#753535");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = "#32293c";
    for (const [x, y, r] of [
      [63, 57, 19],
      [102, 75, 16],
      [193, 62, 18],
    ]) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(x, y + 57, r * 1.6, 44, 0, 0, Math.PI * 2);
      c.fill();
    }
  });
  const windows = new T.MeshBasicMaterial({ map: glass });
  const label = canvas(256, 64, (c) => {
    c.fillStyle = "#bb2d32";
    c.fillRect(0, 0, 256, 64);
    c.font = "41px Georgia";
    c.fillStyle = "#ffebbd";
    c.textAlign = "center";
    c.fillText("A U R O R A", 128, 45);
  });
  box(carriage, metal, 0, 0.052, 0, 1, 0.14, 0.23, 0.054);
  for (const s of [-1, 1]) {
    orb(carriage, snow, s * 0.36, 0.051, 0.117, 0.07, 0.07, 0.014);
    rod(cabin, metal, [s * 0.15, 0.03, 0], [s * 0.41, -0.77, 0.01], 0.048);
    rod(cabin, metal, [s * 0.41, -0.77, 0.01], [s * 0.49, -0.94, 0.04], 0.06);
  }
  box(cabin, rim, 0, -1.61, 0, 2.1, 1.51, 1.55, 0.126);
  box(cabin, red, 0, -1.51, 0, 2.15, 1.53, 1.6, 0.087);
  box(cabin, metal, 0, -0.804, 0, 2.28, 0.153, 1.79, 0.05);
  box(cabin, snow, 0, -0.736, 0, 2.25, 0.09, 1.77, 0.039);
  box(cabin, gold, 0, -1.955, 0, 2.154, 0.057, 1.606);
  box(cabin, metal, 0, -1.362, 0, 2.164, 0.93, 1.623, 0.023);
  plane(cabin, windows, 0, -1.366, 0.818, 2.033, 0.796);
  plane(cabin, new T.MeshBasicMaterial({ map: label }), 0, -2.12, 0.813, 0.976, 0.244);
  for (const s of [-1, 1]) {
    box(cabin, red, s * 0.354, -1.365, 0.837, 0.044, 0.84, 0.047);
    plane(cabin, windows, s * 1.086, -1.365, 0, 1.494, 0.789).rotation.y = (s * Math.PI) / 2;
    box(cabin, red, s * 1.096, -1.365, 0, 0.04, 0.84, 0.05);
    for (const y of [-2.13, -0.823]) orb(cabin, gold, s * 0.97, y, 0.878, 0.042);
  }
  batch(cabin);
  return (t: number) => {
    const x = ((t * 1.89 + 29) % 94) - 47;
    carriage.position.set(x, height(x), -26);
    carriage.rotation.z = Math.atan(0.007 * x - 0.036);
    cabin.rotation.z = -carriage.rotation.z + 0.031 * Math.sin(t * 2.3);
  };
}
