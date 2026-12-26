import * as T from "three";
import { brocade, carpet, dial, fabric, walnut } from "./art";
import {
  Studio,
  type Finish,
  type Paint,
  type V,
  brass,
  bronze,
  gold,
  glow,
  pearl,
  enamel,
  tau,
  sin,
  cos,
  surface,
} from "./studio";
import { furnish } from "./furniture";

const pi = Math.PI;
const cream = 0xffe4bb;
const black = 0x1c1515;
export const switchPoint: V = [-3.366, 1.48, -2.61];
export const buttonPoint: V = [1.329, 1.145, 0.009];

function arch(s: Studio, wall: Finish) {
  const z = -3.28;
  const w = 3.6,
    h = 1.56,
    b = 2.02;
  const point = (u: number, d: number, front: number): V => [
    (w + d) * cos(pi * u),
    b + (h + d) * sin(pi * u),
    z + front,
  ];
  s.add(
    surface(80, 1, (u, v) => [w * cos(pi * u), b + (1 - v) * h * sin(pi * u) + 2.01 * v, z]),
    { ...wall, repeat: [10, 2] },
    [0, 0, 0],
  );
  s.add(
    surface(80, 1, (u, v) => point(u, 0, v * 0.35 - 0.29)),
    bronze,
    [0, 0, 0],
  );
  s.add(
    surface(80, 1, (u, v) => point(u, 0.28 * v, 0.04)),
    enamel,
    [0, 0, 0],
  );
  for (const [d, r, offset, mat] of [
    [0.0, 0.079, 0.04, gold],
    [0.05, 0.018, 0.126, glow],
    [0.104, 0.034, 0.09, brass],
    [0.233, 0.023, 0.065, gold],
    [0.282, 0.048, 0.055, bronze],
    [-0.018, 0.023, -0.28, gold],
  ] as const) {
    const points = Array.from({ length: 49 }, (_, i) => point(i / 48, d, offset));
    s.line(points, r, mat, 108);
    for (const side of [-1, 1]) s.rod([side * (w + d), 0, z + offset], [side * (w + d), b, z + offset], r, mat);
  }
  for (let i = 0; i < 63; i++) {
    const v = (i + 0.5) / 63;
    s.ball(point(v, 0.172, 0.084), [0.026, 0.026, 0.014], gold, undefined, 8);
  }
  for (const side of [-1, 1]) {
    const x = side * 4.05;
    s.box([x, 2, z], [0.9, 4, 0.18], wall);
    s.box([side * 3.62, 1.03, z - 0.11], [0.1, 2.06, 0.48], bronze);
    const mullion = 2.28;
    const top = b + h * Math.sqrt(1 - (mullion / w) ** 2);
    s.box([side * mullion, top * 0.5, z - 0.12], [0.072, top, 0.14], enamel);
    for (const j of [-1, 1])
      s.rod(
        [side * mullion + 0.045 * j, 0, z - 0.043],
        [side * mullion + 0.045 * j, top, z - 0.043],
        0.018,
        brass,
      );
    s.box([side * 2.94, 0.19, z - 0.1], [1.34, 0.38, 0.25], enamel);
    s.box([side * 2.94, 0.4, z - 0.1], [1.4, 0.08, 0.32], brass, 0.022);
    s.box([side * 2.94, 0.11, z - 0.1], [1.36, 0.024, 0.32], gold);
    const pane = new T.Mesh(
      surface(20, 1, (u, v) => {
        const x = mullion + (w - mullion) * u;
        return [side * x, v * (b + h * Math.sqrt(1 - (x / w) ** 2)), z - 0.095];
      }),
      new T.MeshBasicMaterial({
        color: 0x75f3f9,
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    );
    s.scene.add(pane);
    for (let j = 0; j < 5; j++) {
      const x = side * (3.72 + 0.15 * j);
      s.box([x, 1.91, z + 0.13], [0.083, 3.8, 0.09], bronze, 0.018);
    }
    // Pleated, tied velvet curtains in the two window bays.
    const fold = (u: number, v: number): V => {
      const spread = 0.44 + 0.44 * Math.pow(Math.abs(v - 0.39) * 1.57, 1.35);
      const center = 3.73 - 0.63 * v ** 3 - 0.23 * (1 - v) ** 4;
      return [
        side * (center + (u - 0.5) * spread),
        0.035 + v * 3.88 + 0.026 * sin(u * 31) * (1 - v),
        -2.96 + (0.061 + 0.049 * (1 - v)) * cos(u * 43) + 0.12 * sin(v * 6.28),
      ];
    };
    s.add(surface(84, 34, fold), { color: 0x1a6063, gloss: 0.28 }, [0, 0, 0]);
    for (const j of [0.005, 0.037, 0.942, 0.99])
      s.line(
        Array.from({ length: 23 }, (_, i) => fold(j, i / 22)),
        j < 0.01 ? 0.019 : 0.009,
        brass,
      );
    for (let i = 0; i < 4; i++) s.torus([side * 3.687, 1.275 + 0.023 * i, -2.89], 0.264, 0.018, gold);
    s.line(
      [
        [side * 3.79, 1.29, -2.64],
        [side * 3.73, 1.175, -2.57],
        [side * 3.66, 1.035, -2.56],
      ],
      0.019,
      brass,
    );
    s.cyl([side * 3.66, 0.915, -2.56], 0.069, 0.24, brass, 0.026);
  }
  // Deco keystone and illuminated fan ribs.
  s.at([0, 3.59, -3.11], 0, () => {
    for (let i = -9; i <= 9; i++) {
      const angle = i * 0.148;
      s.rod([0, 0, 0], [sin(angle) * 0.34, cos(angle) * 0.34, 0.005], 0.022, brass, 0.009);
    }
    s.torus([0, 0, 0.004], 0.33, 0.018, gold, [0, 0, 0], pi);
    s.ball([0, 0, 0.03], [0.114, 0.114, 0.06], gold);
    s.ball([0, 0, 0.076], [0.08, 0.08, 0.05], pearl);
    s.halo([0, 0, 0.12], 0.94);
  });
}

function balcony(s: Studio, floor: Finish) {
  const path = (t: number, y: number): V => [3.58 * sin(t), y, -3.32 - 2.63 * cos(t)];
  const walk = surface(96, 16, (u, v) => [
    3.6 * sin((u - 0.5) * pi),
    -0.012,
    -3.27 - v * 2.7 * cos((u - 0.5) * pi),
  ]);
  s.add(walk, { ...floor, color: 0xb4ccdd, repeat: [1.68, 1] }, [0, 0, 0]);
  for (const [height, r, mat] of [
    [0.04, 0.064, bronze],
    [0.13, 0.018, gold],
    [0.68, 0.017, brass],
    [0.854, 0.052, gold],
  ] as const) {
    s.line(
      Array.from({ length: 49 }, (_, i) => path((i / 48 - 0.5) * pi, height)),
      r,
      mat,
      104,
    );
  }
  for (let i = 0; i <= 24; i++) {
    const t = (i / 24 - 0.5) * pi;
    const big = i % 4 === 0;
    s.rod(path(t, 0), path(t, 0.84), big ? 0.038 : 0.013, big ? brass : bronze);
    if (big) {
      for (const y of [0.12, 0.67, 0.85]) s.cyl(path(t, y), 0.066, 0.053, gold);
      s.ball(path(t, 0.931), [0.073, 0.073, 0.073], gold);
      if (i !== 12) {
        s.ball(path(t, 0.953), [0.063, 0.078, 0.063], pearl);
        s.halo(path(t, 1.01), 0.67, 0xff9533, 0.36);
      }
    }
  }
  // Transparent pressure canopy, ribbed at each side of the observation deck.
  for (const side of [-1, 1]) {
    const pts: V[] = Array.from({ length: 30 }, (_, i) => {
      const a = i / 29;
      return [side * (3.24 - 0.56 * a * a), a * 4.4, -4.4 + 0.98 * a * a];
    });
    s.line(pts, 0.034, bronze);
    s.line(
      pts.map(([x, y, z]) => [x * 0.988, y, z - 0.018]),
      0.012,
      brass,
    );
  }
  for (const z of [-3.26, -3.36]) s.box([0, 0.007, z], [4.48, 0.015, 0.048], gold);
}

function walls(s: Studio, wood: Finish, wall: Finish, floor: Finish) {
  s.box([0, -0.1, 0.64], [9.1, 0.2, 7.87], floor);
  s.box([0, 4.07, 0.64], [9.1, 0.24, 7.94], 0x33211f);
  s.box([0, 3.929, 0.57], [7.87, 0.055, 6.85], wall);
  for (const side of [-1, 1]) {
    s.at([side * 4.49, 0, 0.66], -pi * 0.5 * side, () => {
      s.box([0, 2, -0.09], [8, 4, 0.18], wall);
      s.box([0, 0.54, 0], [7.98, 1.08, 0.074], wood);
      for (let i = 0; i < 9; i++) {
        const x = (i - 4) * 0.88;
        s.box([x, 2.39, 0.023], [0.826, 2.64, 0.02], { ...wood, color: 0x93766a });
        s.box([x, 2.4, 0.04], [0.781, 2.51, 0.018], wall);
        s.box([x - 0.4, 2.4, 0.063], [0.016, 2.65, 0.02], brass);
        s.box([x, 0.51, 0.047], [0.76, 0.78, 0.02], bronze);
        s.box([x, 0.51, 0.065], [0.71, 0.73, 0.025], wood);
      }
      trim(7.98);
    });
  }
  s.at([0, 0, 4.55], pi, () => {
    s.box([0, 2, -0.09], [9, 4, 0.18], wall);
    s.box([0, 0.55, 0.01], [9, 1.1, 0.06], wood);
    for (let j = -4; j <= 4; j++) s.box([j, 1.9, 0.049], [0.035, 3.64, 0.042], bronze);
    trim(9);
  });
  function trim(width: number) {
    for (const [y, h, d, mat] of [
      [0.09, 0.18, 0.1, wood],
      [0.17, 0.023, 0.136, brass],
      [1.05, 0.145, 0.105, wood],
      [1.087, 0.038, 0.157, brass],
      [3.68, 0.12, 0.12, wood],
      [3.74, 0.035, 0.12, glow],
      [3.87, 0.19, 0.39, wood],
      [3.78, 0.028, 0.427, brass],
      [3.89, 0.091, 0.56, bronze],
      [3.899, 0.032, 0.63, gold],
    ] as const) {
      s.box([0, y, d / 2], [width, h, d], mat);
    }
  }
  for (let i = 0; i < 3; i++) {
    const y = 3.894;
    for (const side of [-1, 1]) {
      const a = 3.57 - i * 0.072,
        b = 2.87 - i * 0.072;
      s.box([side * a, y, 0.52], [0.021, 0.015, b * 2], brass);
      s.box([0, y, 0.52 + side * b], [2 * a, 0.015, 0.021], brass);
    }
  }
  for (const r of [1.2, 1.28, 1.59, 1.63, 1.83]) s.torus([0, 3.877, 0.11], r, 0.017, gold);
}

function chandelier(s: Studio) {
  s.at([0, 3.86, 0.09], 0, () => {
    s.cyl([0, -0.016, 0], 0.92, 0.045, bronze);
    for (let j = 0; j < 3; j++) {
      const rad = 0.77 - 0.185 * j;
      const h = -j * 0.164;
      for (const y of [h, h - 0.22]) s.torus([0, y, 0], rad, 0.026, gold);
      const count = 44 - 10 * j;
      for (let i = 0; i < count; i++) {
        const a = (i * tau) / count;
        s.cyl([sin(a) * rad, h - 0.114, cos(a) * rad], 0.041, 0.202, i % 4 === 0 ? glow : pearl, 0.047, 7);
      }
    }
    s.ball([0, -0.48, 0], [0.31, 0.18, 0.31], glow);
    s.ball([0, -0.665, 0], [0.081, 0.105, 0.081], gold);
    s.halo([0, -0.71, 0], 3.2, 0xff9a3b, 0.39);
  });
}

// Hand-cut brass stars suspended from the cornice for New Year's Eve.
function pendants(s: Studio) {
  const stars: { sprite: T.SpriteMaterial; phase: number }[] = [];
  for (const side of [-1, 1])
    for (const [x, y, z, r] of [
      [3.075, 3.255, -2.52, 0.142],
      [3.483, 2.965, -2.56, 0.183],
      [3.764, 3.42, -2.46, 0.089],
      [4.167, 2.78, -1.88, 0.12],
      [2.904, 3.019, -2.57, 0.067],
    ]) {
      const pos: V = [side * x, y, z];
      s.rod([side * x, 3.86, z], pos, 0.0045, gold, 0.0045, 5);
      for (const offset of [r * 1.49, r * 1.74])
        s.ball([side * x, y + offset, z], [0.026, 0.026, 0.026], brass, undefined, 9);
      s.at(pos, -side * 0.281, () => {
        for (let k = 0; k < 8; k++) {
          const a = (k * tau) / 8;
          const reach = r * (k % 2 ? 0.53 : k % 4 ? 0.86 : 1.34);
          for (const dir of [-1, 1]) {
            s.add(
              surface(1, 1, (u, v) => {
                const width = r * 0.19 * dir * u * (1 - v);
                return [
                  sin(a) * v * reach + width * cos(a),
                  cos(a) * v * reach - width * sin(a),
                  r * 0.178 * (1 - u) * (1 - v),
                ];
              }),
              dir === 1 ? gold : glow,
              [0, 0, 0],
            );
          }
        }
        s.ball([0, 0, 0.021], [0.023, 0.023, 0.022], pearl, undefined, 12);
      });
      const mat = new T.SpriteMaterial({
        map: s.lights.beam.value,
        color: 0xffad46,
        depthWrite: false,
        transparent: true,
        blending: T.AdditiveBlending,
      });
      const sprite = new T.Sprite(mat);
      sprite.position.set(side * x, y, z + 0.08);
      sprite.scale.setScalar(r * 6);
      s.scene.add(sprite);
      stars.push({ sprite: mat, phase: x * 35 + side });
    }
  return (t: number) =>
    stars.forEach(
      ({ sprite, phase }) => (sprite.opacity = s.lights.light.value * (0.47 + 0.29 * sin(t * 2.34 + phase))),
    );
}

export function suite(s: Studio) {
  const wood: Finish = { color: 0xffead9, map: walnut(), gloss: 0.42 };
  const floor: Finish = { color: 0xffebdc, map: walnut(true), gloss: 0.72, repeat: [2.1, 1.9] };
  const wall: Finish = { color: 0xe3dbb9, map: brocade(), repeat: [3, 6] };
  const cloth = fabric();
  walls(s, wood, wall, floor);
  arch(s, wall);
  balcony(s, floor);
  chandelier(s);
  const twinkle = pendants(s);
  s.cyl([0, 0.011, 0.53], 2.1, 0.019, 0x683e25, 2.098, 96);
  s.disk([0, 0.022, 0.53], 2.099, { color: 0xffffff, map: carpet() });
  furnish(s, wood, cloth);

  s.at(switchPoint, 0, () => {
    s.box([0, -0.14, -0.218], [0.301, 2.689, 0.24], wood, 0.032);
    for (const side of [-1, 1]) s.box([side * 0.133, -0.14, -0.091], [0.017, 2.68, 0.028], brass);
    for (const y of [-1.36, 1.06]) {
      s.box([0, y, -0.22], [0.371, 0.232, 0.334], enamel, 0.027);
      for (const j of [-1, 1]) s.box([0, y + 0.085 * j, -0.22], [0.383, 0.018, 0.356], brass);
    }
    s.box([0, 1.235, -0.32], [0.299, 0.15, 0.474], bronze, 0.018);
    for (const y of [-0.528, 0.488]) s.box([0, y, -0.079], [0.206, 0.413, 0.022], enamel, 0.009);
    for (const y of [-0.53, 0.49])
      for (let k = -1; k <= 1; k++) {
        s.box([k * 0.061, y, -0.063], [0.011, 0.321 - 0.081 * Math.abs(k), 0.014], brass);
      }
    s.ball([0, 1.29, -0.22], [0.136, 0.136, 0.136], brass);
    s.box([0, 0, -0.072], [0.263, 0.41, 0.076], brass, 0.029);
    s.box([0, 0, -0.034], [0.206, 0.345, 0.016], black, 0.018);
    s.box([0, 0, -0.017], [0.164, 0.23, 0.04], gold, 0.02);
    for (const i of [-1, 1]) s.ball([0, i * 0.142, -0.017], [0.014, 0.014, 0.014], gold);
    s.ball([0, 0, 0.013], [0.055, 0.055, 0.041], bronze);
    s.halo([0, 0.04, 0.07], 0.52, 0xffb453, 0.34, true);
  });
  const lever = new T.Group();
  const handle = new T.Mesh(
    new T.CylinderGeometry(0.022, 0.025, 0.123),
    new T.MeshBasicMaterial({ color: 0xb78648 }),
  );
  handle.position.z = 0.058;
  handle.rotation.x = pi / 2;
  const tip = new T.Mesh(new T.SphereGeometry(0.038, 16, 12), new T.MeshBasicMaterial({ color: cream }));
  tip.position.z = 0.127;
  lever.add(handle, tip);
  lever.position.set(...switchPoint);
  s.scene.add(lever);

  s.at([buttonPoint[0], 0, buttonPoint[2]], 0, () => {
    s.shadow([0, 0.029, 0], 1.23, 1.24);
    s.lathe(
      [0, 0, 0],
      [
        [0, 0.024],
        [0.32, 0.024],
        [0.32, 0.057],
        [0.265, 0.088],
        [0.25, 0.14],
        [0.15, 0.21],
        [0.117, 0.3],
        [0.117, 0.8],
        [0.165, 0.865],
        [0.26, 0.91],
        [0.29, 0.94],
        [0.29, 1.008],
        [0, 1.008],
      ],
      enamel,
    );
    for (const [r, y] of [
      [0.32, 0.055],
      [0.25, 0.14],
      [0.135, 0.25],
      [0.116, 0.31],
      [0.116, 0.79],
      [0.186, 0.87],
      [0.277, 0.93],
      [0.29, 0.996],
    ])
      s.torus([0, y, 0], r, 0.014, brass);
    for (let i = 0; i < 18; i++)
      s.rod(
        [0.12 * cos((i * tau) / 18), 0.29, 0.12 * sin((i * tau) / 18)],
        [0.12 * cos((i * tau) / 18), 0.8, 0.12 * sin((i * tau) / 18)],
        0.008,
        brass,
      );
    s.cyl([0, 1.024, 0], 0.201, 0.045, bronze, 0.186);
    s.torus([0, 1.048, 0], 0.177, 0.019, gold);
    s.torus([0, 1.055, 0], 0.147, 0.009, { color: 0xff3828, glow: 2 });
    s.halo([0, 1.194, 0], 0.9, 0xff1612, 0.58, true);
  });
  const button = new T.Mesh(
    new T.SphereGeometry(1, 48, 28),
    new T.ShaderMaterial({
      vertexShader: `varying vec3 n;void main(){n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 n;void main(){vec3 v=normalize(n);float k=pow(max(0.,dot(v,normalize(vec3(-.4,.7,.6)))),38.);gl_FragColor=vec4(.84+.17*v.z,.025+.029*v.y,.035,1.)+vec4(1.,.69,.59,0.)*k;}`,
    }),
  );
  button.scale.set(0.153, 0.12, 0.153);
  button.position.set(...buttonPoint);
  s.scene.add(button);

  const clockCenter: V = [0, 3.12, 4.36];
  s.at(clockCenter, pi, () => {
    s.cyl([0, 0, -0.063], 0.476, 0.113, bronze, 0.476, 64, [pi / 2, 0, 0]);
    s.disk([0, 0, 0.004], 0.458, { color: 0xffffff, map: dial(), glow: 0.92 }, [0, 0, 0]);
    s.torus([0, 0, 0.014], 0.468, 0.034, brass, [0, 0, 0]);
    s.ball([0, 0, 0.043], [0.043, 0.043, 0.024], gold);
  });
  const hands = [0.217, 0.337, 0.36].map((length, i) => {
    const hand = new T.Mesh(
      new T.BoxGeometry(i === 2 ? 0.008 : 0.023, length, 0.009).translate(0, length / 2, 0),
      new T.MeshBasicMaterial({ color: i === 2 ? 0xe2704c : 0xffdda1 }),
    );
    hand.position.set(0, 3.12, 4.33 - 0.008 * i);
    s.scene.add(hand);
    return hand;
  });
  s.finish();
  return (sec: number, pressed: number) => {
    hands.forEach((h, i) => (h.rotation.z = (sec * tau) / [43200, 3600, 60][i]));
    lever.rotation.x = (s.lights.light.value - 0.5) * 1.55;
    button.position.y = 1.076 - 0.047 * pressed;
    s.update();
    twinkle(s.lights.time.value);
  };
}
