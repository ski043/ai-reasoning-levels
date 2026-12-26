import {
  Effects,
  Parent,
  box,
  brass,
  cyl,
  ebony,
  gold,
  group,
  ink,
  ivory,
  light,
  mat,
  metal,
  orb,
  pi,
  plane,
  ring,
  rod,
  ruby,
  tau,
  teak,
  v,
  fabric,
} from "./craft"
import { label } from "./patterns"

export const redPosition = v(1.856, 1.123, 2.582)

export function plinth(root: Parent, fx: Effects) {
  const g = group(root, redPosition.x, 0, redPosition.z, -0.49)
  fx.shadow(g, 0, 0, 1.55, 1.55)
  cyl(g, ebony, 0, 0.07, 0, 0.33, 0.134, 0.37)
  cyl(g, gold, 0, 0.143, 0, 0.28, 0.057, 0.34)
  cyl(g, ink, 0, 0.533, 0, 0.246, 0.78, 0.219)
  for (let j = 0; j < 20; j++) {
    const a = (tau * j) / 20
    rod(
      g,
      brass,
      v(0.218 * Math.sin(a), 0.164, 0.218 * Math.cos(a)),
      v(0.25 * Math.sin(a), 0.913, 0.25 * Math.cos(a)),
      0.011,
    )
  }
  cyl(g, brass, 0, 0.89, 0, 0.351, 0.108, 0.249)
  cyl(g, ebony, 0, 0.971, 0, 0.356, 0.092)
  ring(g, gold, 0, 1.016, 0, 0.34, 0.018)
  ring(g, gold, 0, 0.97, 0, 0.359, 0.009)
  cyl(g, gold, 0, 1.046, 0, 0.221, 0.07, 0.26)
  cyl(g, ink, 0, 1.081, 0, 0.203, 0.02)
  const gem = group(g, 0, 1.088)
  cyl(gem, mat(0xff0c13, ruby), 0, 0.047, 0, 0.178, 0.093, 0.179)
  orb(gem, mat(0xff0a0d, ruby), 0, 0.087, 0, 0.178, 0.079, 0.178)
  ring(gem, mat(0xff4b32, 4), 0, 0.053, 0, 0.178, 0.006)
  fx.glow(g, 0, 1.22, 0.108, 0.947, 0xff1311, 0.52, false)
  fx.glow(g, 0, 1.14, 0.194, 0.55, 0xff1205, 0.48, false)
  box(g, ebony, 0, 0.763, 0.253, 0.416, 0.148, 0.056, 0.018)
  plane(g, label("M I D N I G H T", "#31121a", "#f6d38b", 78, 4), 0, 0.763, 0.283, 0.405, 0.13)
  return gem
}

export function controls(root: Parent, fx: Effects) {
  const g = group(root, 5.06, 0, 2.04, -pi / 2)
  box(g, teak, 0, 0.533, 0.47, 2.41, 0.741, 0.771, 0.048)
  box(g, gold, 0, 0.895, 0.47, 2.456, 0.031, 0.814)
  box(g, ebony, 0, 0.944, 0.47, 2.494, 0.081, 0.844, 0.032)
  fx.shadow(g, 0, 0.5, 3.4, 1.8)
  for (const dx of [-1.064, -0.42, 0.42, 1.064]) {
    box(g, gold, dx, 0.53, 0.858, 0.03, 0.657, 0.026)
    cyl(g, brass, dx, 0.114, 0.761, 0.052, 0.228)
  }
  for (let i = 0; i < 16; i++) box(g, brass, -0.38 + i * 0.051, 0.52, 0.861, 0.009, 0.62, 0.023)
  for (const s of [-1, 1]) orb(g, gold, 0.53 * s, 0.554, 0.883, 0.04)
  const phono = group(g, -0.405, 0.986, 0.482, 0.1)
  box(phono, teak, 0, 0.14, 0, 0.819, 0.27, 0.602, 0.044)
  box(phono, brass, 0, 0.273, 0, 0.813, 0.035, 0.607, 0.013)
  cyl(phono, ink, 0, 0.32, 0, 0.284, 0.061)
  cyl(phono, gold, 0, 0.355, 0, 0.098, 0.01)
  for (let j = 0; j < 6; j++) ring(phono, ebony, 0, 0.353, 0, 0.139 + j * 0.022, 0.004)
  rod(phono, gold, v(0.334, 0.352, 0.14), v(0.134, 0.389, 0.044), 0.021)
  cyl(phono, gold, 0, 0.513, -0.215, 0.053, 0.497)
  const horn = group(phono, 0, 0.765, -0.209, -0.14)
  horn.rotation.x = -0.592
  fabric(horn, mat(0xf0a833, metal), 64, 24, (u, t) => {
    const a = u * tau,
      r = 0.049 + 0.395 * t ** 3 * (0.946 + 0.054 * Math.cos(a * 12))
    return v(r * Math.cos(a), r * Math.sin(a), t * 0.824)
  })
  ring(horn, gold, 0, 0, 0.824, 0.43, 0.017, false)
  orb(horn, ebony, 0, 0, 0.224, 0.058)
  const switchPos = v(5.026, 1.54, 4.032)
  const panel = group(root, switchPos.x, switchPos.y, switchPos.z, -pi / 2)
  box(panel, gold, 0, 0, 0, 0.304, 0.436, 0.059, 0.029)
  box(panel, ink, 0, 0, 0.031, 0.24, 0.357, 0.026, 0.018)
  const rocker = group(panel, 0, 0, 0.056)
  box(rocker, ivory, 0, 0, 0, 0.129, 0.216, 0.072, 0.02)
  box(rocker, light, 0, 0.048, 0.039, 0.066, 0.012, 0.004)
  plane(panel, label("L I G H T S", "#131c25", "#f9c476", 93), 0, 0.326, 0.006, 0.466, 0.129)
  return { rocker, switchPos }
}

export function clock(root: Parent) {
  const g = group(root, 4.968, 2.836, 2.79, -pi / 2)
  const disc = (r: number, z: number, m: typeof gold, h: number) => {
    cyl(g, m, 0, 0, z, r, h, r, 80).rotation.x = pi / 2
  }
  disc(0.938, 0, ebony, 0.148)
  disc(0.877, 0.09, ink, 0.046)
  ring(g, gold, 0, 0, 0.068, 0.92, 0.04, false)
  ring(g, brass, 0, 0, 0.117, 0.852, 0.011, false)
  ring(g, brass, 0, 0, 0.123, 0.586, 0.009, false)
  ring(g, gold, 0, 0, 0.123, 0.552, 0.006, false)
  for (let i = 0; i < 60; i++) {
    const a = (i * tau) / 60,
      x = Math.sin(a),
      y = Math.cos(a)
    const length = i % 5 ? 0.062 : 0.22
    rod(
      g,
      i % 5 ? brass : gold,
      v(x * 0.824, y * 0.824, 0.128),
      v(x * (0.824 - length), y * (0.824 - length), 0.128),
      i % 5 ? 0.008 : 0.026,
      i % 5 ? 0.008 : 0.012,
    )
    if (i % 5 === 0) orb(g, gold, x * 0.475, y * 0.475, 0.126, 0.026)
  }
  plane(g, label("S T A R L I G H T", "#151a24", "#ffe0ad", 75, 4), 0, -0.23, 0.136, 0.434, 0.112)
  const hands = group(g, 0, 0, 0.158)
  rod(hands, ivory, v(0, -0.137, 0), v(0, 0.745, 0), 0.03, 0.009)
  orb(hands, gold, 0, 0.49, 0, 0.051, 0.087, 0.02)
  rod(hands, gold, v(0, 0, 0.015), v(0.022, 0.497, 0.015), 0.038, 0.02)
  orb(g, gold, 0, 0, 0.203, 0.061)
  return hands
}
