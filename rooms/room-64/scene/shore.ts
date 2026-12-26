import {
  Painted,
  Glows,
  cos,
  sin,
  add,
  scale,
  mix,
  TAU,
  PI,
  rgb,
  type V3,
  type RGB,
  generator,
} from "./primitives";

export function coastline(m: Painted, halo: Glows, water: number, lowPower: boolean) {
  // A separate seed lets the forest and architecture be laid out independently.
  const rnd = generator(29173);
  const random = (a: number, b: number) => a + (b - a) * rnd();
  const stone = rgb(0x203553),
    darkStone = rgb(0x0c1b32),
    ice = rgb(0x98a9cd),
    shade = rgb(0x4c6391);
  const wood = rgb(0x372333),
    red = rgb(0xb6372a),
    scarlet = rgb(0xd95332),
    metal = rgb(0x291c2b),
    gold = rgb(0xe29545);
  const lamp = rgb(0xffcb6f);
  const radial = (x: number, y: number, z: number, d: number, a: number): V3 => [
    x + d * sin(a),
    y,
    z + d * cos(a),
  ];

  function boulder(p: V3, rx: number, ry: number, rz: number, frost: boolean, sides = 7) {
    const [x, y, z] = p;
    const angle = random(0, TAU),
      tilt = random(-0.34, 0.34),
      lean = random(-0.26, 0.26);
    const cold = scale(ice, random(0.69, 0.955));
    const stoneShade = scale(stone, random(0.49, 1.37));
    const edge: V3[] = [],
      mid: V3[] = [],
      ridge: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i * TAU) / sides + angle,
        j = random(0.86, 1.18);
      const u = sin(a) * rx * j,
        v = cos(a) * rz * j;
      edge.push([x + u * 0.91 - tilt * rx, y - ry * 0.96, z + v * 0.91 - lean * rz]);
      mid.push([x + u, y + ry * random(-0.24, 0.25), z + v]);
      ridge.push([
        x + u * random(0.52, 0.75) + tilt * rx,
        y + ry * random(0.52, 0.91),
        z + v * random(0.55, 0.87) + lean * rz,
      ]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const col = scale(stoneShade, random(0.75, 1.16));
      const cap = frost ? cold : mix(col, shade, 0.24);
      m.quad(edge[i], edge[j], mid[j], mid[i], darkStone, darkStone, col, col);
      m.quad(mid[i], mid[j], ridge[j], ridge[i], col, col, mix(col, cap, 0.38), mix(col, cap, 0.18));
      m.tri(ridge[i], ridge[j], [x + rx * tilt, y + ry, z + rz * lean], cap, cap, frost ? ice : col);
      if (frost && !lowPower) {
        const a = mix(mid[i], ridge[i], 0.82),
          b = mix(mid[j], ridge[j], 0.72);
        m.quad(a, b, ridge[j], ridge[i], shade, shade, cold, cold);
      }
    }
  }
  function rocks(x: number, z: number, w: number, d: number, y: number, n: number) {
    if (lowPower) n = Math.ceil(n * 0.69);
    for (let i = 0; i < n; i++) {
      const a = (TAU * (i + random(-0.17, 0.17))) / n;
      const k = random(0.828, 1.009);
      const r = ((w + d) / n) * random(1.53, 2.66);
      const px = x + sin(a) * w * k,
        pz = z + cos(a) * d * k;
      const dy = y - water;
      const h = dy * random(0.39, 0.74);
      boulder([px, water + h * 0.679, pz], r * 0.84, h, r * 0.79, true, 6);
      if (!lowPower && rnd() < 0.72)
        boulder(
          [px + sin(a) * r * 0.84, water - 0.04, pz + cos(a) * r * 0.84],
          r * 0.67,
          random(0.24, 0.51) * dy,
          r * 0.591,
          rnd() < 0.61,
          5
        );
    }
  }

  function cedar(x: number, y: number, z: number, h: number, fine: boolean) {
    const trunk: RGB = rgb(0x1d1c2d),
      dark = rgb(0x0e2036),
      spruce = rgb(0x184053),
      blue = rgb(0x35516a);
    const a = rnd() * TAU,
      skew = random(-0.076, 0.076),
      layers = lowPower ? (fine ? 7 : 5) : fine ? 11 : 7;
    const width = random(0.18, 0.27) * h;
    const bark = scale(trunk, random(0.51, 1.05));
    m.pole([x, y - 0.09, z], [x + skew * h, y + h, z], h * 0.034, bark, h * 0.004, 7);
    for (let i = 0; i < layers; i++) {
      const k = i / layers;
      const dy = (0.21 + k * 0.74) * h;
      const tip: V3 = [x + dy * skew, y + dy, z];
      const branches = lowPower ? 5 : fine ? 10 : 7;
      const radius = width * (1 - k * 0.883) * random(0.86, 1.08);
      const peak = add(tip, [h * 0.18 * skew, h * 0.184, 0]);
      // The dark inner sprays connect the snow-covered boughs to the trunk.
      for (let j = 0; j < branches; j++) {
        const yaw = (TAU * j) / branches + i * 1.766 + a;
        const edge = (t: number) => radial(tip[0], tip[1] - h * 0.061, tip[2], radius * 0.622, t);
        m.tri(edge(yaw), edge(yaw + TAU / branches), peak, blue, dark, dark);
      }
      for (let j = 0; j < branches; j++) {
        const yaw = (TAU * j) / branches + i * 1.766 + a + random(-0.126, 0.116);
        const reach = random(0.841, 1.23) * radius;
        const spread = random(0.31, 0.47) * reach;
        const weight = reach * random(0.172, 0.58);
        const body = scale(spruce, random(0.68, 0.97));
        const c = scale(blue, random(0.76, 1.21));
        const snow = rnd() < 0.78 - i * 0.01;
        const snowtone = scale(ice, random(0.76, 1.12));
        const q = (v: number, off: number, jitter = 0): V3 =>
          add(tip, [
            sin(yaw) * v * reach + cos(yaw) * off * spread,
            -weight * v - 0.175 * Math.abs(off) * reach + (1 - v) * h * 0.047 + jitter * reach,
            cos(yaw) * v * reach - sin(yaw) * off * spread,
          ]);
        const end = q(1, 0),
          center = q(0.565, 0, 0.071),
          side1 = q(0.55, -1),
          side2 = q(0.55, 1);
        const start = q(-0.073, 0, 0.011);
        if (!lowPower) {
          m.tri(start, side1, end, dark, body, spruce);
          m.tri(start, side2, end, dark, body, spruce);
        }
        m.tri(start, side1, center, dark, body, c);
        m.tri(start, side2, center, dark, body, c);
        m.tri(side1, end, center, body, c, c);
        m.tri(end, side2, center, c, body, c);
        if (snow) {
          const snowStart = q(0.065, 0, 0.086),
            snowEnd = q(0.901, 0, 0.062);
          const right = q(0.537, 0.644, 0.133),
            left = q(0.537, -0.649, 0.145);
          m.tri(snowStart, right, center, shade, snowtone, snowtone);
          m.tri(snowStart, left, center, shade, snowtone, snowtone);
          m.tri(left, snowEnd, center, shade, snowtone, snowtone);
          m.tri(right, snowEnd, center, shade, snowtone, snowtone);
        }
        if (fine && !lowPower) {
          for (const s of [-1, 1])
            for (let j = 0; j < 3; j++) {
              const amount = 0.25 + j * 0.2;
              const branchEnd = q(amount + 0.35, s * (1.02 - 0.22 * j), -0.093);
              const tint = rnd() < 0.51 ? dark : body;
              m.tri(q(amount, 0), q(amount + 0.322, 0), branchEnd, tint, c, tint);
              m.tri(q(amount + 0.29, s * (0.81 - 0.2 * j)), q(amount + 0.324, 0), branchEnd, c, tint, tint);
            }
        }
      }
    }
    for (let i = 0; i < 8; i++) {
      const edge = (j: number) =>
        radial(x + skew * h, y + h * (0.928 - 0.039 * (j % 2)), z, width * (0.179 + 0.04 * (j % 2)), (j * PI) / 4);
      m.tri([x + skew * h, y + h * 1.038, z], edge(i), edge(i + 1), ice, scale(shade, 0.83), dark);
    }
  }
  function stoneLight(x: number, y: number, z: number, s: number) {
    m.pole([x, y - 0.07, z], [x, y + 0.65 * s, z], 0.204 * s, stone, 0.158 * s, 6);
    m.box(x, y + 0.602 * s, z, 0.645 * s, 0.109 * s, 0.645 * s, stone);
    m.box(x, y + 0.925 * s, z, 0.47 * s, 0.53 * s, 0.47 * s, lamp);
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        m.box(x + i * 0.235 * s, y + 0.925 * s, z + j * 0.238 * s, 0.065 * s, 0.561 * s, 0.065 * s, stone);
    m.pole([x, y + 1.178 * s, z], [x, y + 1.463 * s, z], 0.566 * s, shade, 0.169 * s, 6, ice);
    m.pole([x, y + 1.433 * s, z], [x, y + 1.74 * s, z], 0.119 * s, stone, 0.008 * s, 7);
    halo.add(x, y + 0.94 * s, z + 0.31 * s, 3.34 * s, [0.77, 0.391, 0.112]);
  }

  function bridge() {
    const n = 27;
    const p = (t: number, s: number, h: number): V3 => [
      10.41 + t * 7.18 + 0.897 * s,
      -2.531 + 1.686 * sin(t * PI) + t * 1.156 + h,
      -28.789 + t * 12.16 - 0.514 * s,
    ];
    for (let i = 0; i < n; i++) {
      const a = i / n,
        b = (i + 1) / n;
      m.quad(p(a, -1.127, 0), p(b, -1.127, 0), p(b, 1.127, 0), p(a, 1.127, 0), i % 2 ? wood : scale(wood, 1.21));
      for (const side of [-1, 1]) {
        m.quad(
          p(a, side * 1.127, 0),
          p(b, side * 1.127, 0),
          p(b, side * 1.127, -0.37),
          p(a, side * 1.127, -0.37),
          red,
          scarlet,
          red,
          red
        );
        for (const y of [0.25, 0.932])
          m.pole(p(a, side, y), p(b, side, y), y > 0.5 ? 0.086 : 0.049, y > 0.5 ? scarlet : red, undefined, 6);
        m.pole(p(a, side, 0.993), p(b, side, 0.993), 0.044, metal, 0.045, 5);
        if (i % 3 === 0) {
          m.pole(p(a, side, -0.17), p(a, side, 1.061), 0.097, red, 0.075, 8);
          m.pole(p(a, side, 1.045), p(a, side, 1.176), 0.099, gold, 0.019, 8);
        }
        if (i % 9 === 0) {
          const u = p(a, side, 0);
          m.pole([u[0], water - 0.05, u[2]], u, 0.124, metal, 0.127, 6);
          const light = p(a, side, 1.303);
          m.box(...light, 0.269, 0.417, 0.269, lamp);
          m.box(...p(a, side, 1.553), 0.406, 0.077, 0.406, metal);
          halo.add(light[0] - 0.17, light[1], light[2] + 0.155, 2.603, [0.851, 0.345, 0.079]);
        }
      }
    }
  }
  function rope() {
    const p = (t: number, dy: number): V3 => [
      -13.17 + 2.417 * t,
      water + 4.981 - 0.69 * (1 - t * t) + dy,
      -36.406,
    ];
    for (let i = -20; i < 20; i++) {
      const s = i / 20;
      m.pole(p(s, 0), p(s + 0.05, 0), 0.062, i % 2 ? gold : rgb(0xbb7835), 0.067, 7);
      if (i % 5 === 0 && i > -20) {
        const [x, y, z] = p(s, -0.078);
        for (let j = 0; j < 4; j++) {
          const a = ((j % 2) - 0.5) * 0.133,
            b = -a,
            t = y - j * 0.19;
          m.quad(
            [x + a - 0.048, t, z],
            [x + a + 0.048, t, z],
            [x + b + 0.051, t - 0.19, z],
            [x + b - 0.052, t - 0.19, z],
            ice,
            ice,
            rgb(0xffdeb3),
            ice
          );
        }
      }
    }
  }
  return { boulder, rocks, cedar, stoneLight, bridge, rope };
}
