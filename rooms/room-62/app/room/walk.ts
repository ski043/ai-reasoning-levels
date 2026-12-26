// Collision shapes include space for the visitor's shoulders.
const walls = [
  [-4.6, -1.3, -1.94, 1.345],
  [-4.6, -2.986, -2.94, -1.9],
  [-4.6, -2.99, 1.286, 2.08],
  [-4.6, -2.98, 2.98, 4.6],
  [3.375, 4.6, 0.31, 3.79],
  [3.31, 4.6, -3.26, -0.69],
];
const furniture = [
  [2.902, -1.811, 0.93],
  [3.05, 0.526, 0.89],
  [2.23, -0.692, 0.699],
  [1.329, 0.009, 0.51],
];

export function fits(x: number, z: number) {
  if (x < -4.04 || x > 4.06 || z > 3.99 || z < -5.57) return false;
  if (z < -2.94 && z > -3.67 && Math.abs(x) > 2.034) return false;
  if (z < -3.27 && (x / 3.26) ** 2 + ((z + 3.27) / 2.3) ** 2 > 1) return false;
  if (walls.some(([a, b, c, d]) => x > a && x < b && z > c && z < d)) return false;
  return !furniture.some(([cx, cz, r]) => (x - cx) ** 2 + (z - cz) ** 2 < r * r);
}

export type Point = { x: number; z: number };
type Step = Point & { parent?: Step };
const direct = (a: Point, b: Point) => {
  const n = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) * 17);
  for (let i = 1; i <= n; i++)
    if (!fits(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
  return true;
};

// Search only on click, then skip intermediate steps wherever a straight walk fits.
export function pathTo(start: Point, destination: Point): Point[] {
  if (direct(start, destination)) return [destination];
  const todo: Step[] = [{ x: start.x, z: start.z }];
  const visited = new Set<number>();
  for (let i = 0; i < todo.length; i++) {
    const p = todo[i];
    if (Math.hypot(p.x - destination.x, p.z - destination.z) < 0.33 && direct(p, destination)) {
      const result: Point[] = [destination];
      let prev: Step | undefined = p;
      while (prev?.parent) {
        if (!direct(prev.parent, result[0])) result.unshift(prev);
        prev = prev.parent;
      }
      return result;
    }
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = p.x + dx * 0.16,
        z = p.z + dz * 0.16;
      const key = Math.round(x / 0.16) * 100 + Math.round(z / 0.16);
      if (!visited.has(key) && fits(x, z)) {
        visited.add(key);
        todo.push({ x, z, parent: p });
      }
    }
  }
  return [];
}
