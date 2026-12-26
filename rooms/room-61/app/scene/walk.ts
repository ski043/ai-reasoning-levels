import { Vector3 } from "three"
import { v } from "./craft"

// Furniture footprints include a little space for a guest's shoulders.
const obstacles = [
  [-5.2, -1.39, -1.27, 2.18],
  [-5.2, -3.5, -2.29, -0.87],
  [-5.2, -3.5, 1.81, 3.219],
  [1.61, 3.87, -2.65, -0.59],
  [1.36, 3.22, -0.866, 0.793],
  [3.73, 5.2, -3.1, 0.069],
  [4.01, 5.2, 0.522, 3.55],
  [1.31, 4.91, 5.71, 6.8],
  [-4.91, -1.3, 5.71, 6.8],
  [1.32, 2.409, 2.027, 3.14],
  [-3.821, -2.793, -3.16, -1.96],
  [-5.2, -1.57, -3.72, -3.08],
  [1.57, 5.2, -3.72, -3.08],
]
export function valid(x: number, z: number) {
  return (
    Math.abs(x) < (z < -3.39 ? 4.54 : 4.81) &&
    z > -5.48 &&
    z < 6.17 &&
    !obstacles.some(([l, r, a, b]) => x > l && x < r && z > a && z < b)
  )
}
// Link only corners that can see one another. This keeps click-to-walk
// paths clear of the table, the plinth and both sides of the glass facade.
const corners: Vector3[] = []
for (const [l, r, a, b] of obstacles)
  for (const x of [l - 0.06, r + 0.06])
    for (const z of [a - 0.06, b + 0.06]) if (valid(x, z)) corners.push(v(x, 1.63, z))

function visible(p: Vector3, q: Vector3) {
  const dx = q.x - p.x,
    dz = q.z - p.z
  for (const [l, r, a, b] of obstacles) {
    if (
      Math.max(p.x, q.x) <= l ||
      Math.min(p.x, q.x) >= r ||
      Math.max(p.z, q.z) <= a ||
      Math.min(p.z, q.z) >= b
    )
      continue
    if (dx === 0 || dz === 0) return false
    const x1 = (l - p.x) / dx,
      x2 = (r - p.x) / dx,
      z1 = (a - p.z) / dz,
      z2 = (b - p.z) / dz
    if (Math.max(Math.min(x1, x2), Math.min(z1, z2)) < Math.min(Math.max(x1, x2), Math.max(z1, z2)))
      return false
  }
  return true
}

export function routeTo(p: Vector3, x: number, z: number) {
  const target = v(x, 1.63, z)
  const origin = v(p.x, 1.63, p.z)
  if (!valid(x, z)) {
    // A click on furniture takes you to its closest reachable edge.
    while (!valid(target.x, target.z) && target.distanceTo(origin) > 0.065) {
      target.addScaledVector(origin.clone().sub(target).normalize(), 0.054)
    }
    if (!valid(target.x, target.z)) return []
  }
  if (visible(origin, target)) return [target]
  const nodes = [origin, target, ...corners]
  const cost = nodes.map(() => Infinity),
    prev = nodes.map(() => -1)
  const pending = new Set(nodes.keys())
  cost[0] = 0
  while (pending.size) {
    let best = -1
    for (const i of pending) if (cost[i] < (best < 0 ? Infinity : cost[best])) best = i
    if (best === -1) return []
    if (best === 1) break
    pending.delete(best)
    for (const next of pending) {
      const length = cost[best] + nodes[best].distanceTo(nodes[next])
      if (length < cost[next] && visible(nodes[best], nodes[next])) {
        prev[next] = best
        cost[next] = length
      }
    }
  }
  const path: Vector3[] = []
  for (let i = 1; i > 0; i = prev[i]) path.unshift(nodes[i])
  return path
}
