import * as T from "three";
import { clockDial } from "./art";
import { Studio, P, pi, tau, vec, Finish } from "./studio";
import { jewel } from "./suite";

export function gift(
  s: Studio,
  g: T.Object3D,
  p: P,
  w: number,
  h: number,
  d: number,
  col: Finish,
  ribbon: Finish,
  a: number,
) {
  const box = s.group(g, p, a);
  s.block(box, col, [0, h * 0.5, 0], [w, h, d], 0.009);
  s.block(box, col, [0, h * 0.92, 0], [w + 0.018, h * 0.18, d + 0.018], 0.008);
  s.block(box, ribbon, [0, h * 0.51, 0], [w * 0.16, h * 1.025, d + 0.024]);
  s.block(box, ribbon, [0, h * 0.51, 0], [w + 0.024, h * 1.026, d * 0.15]);
  for (const k of [-1, 1])
    for (const j of [-1, 1]) {
      s.tube(
        box,
        ribbon,
        [
          [0, h, 0],
          [w * 0.23 * k, h + 0.11 * w, d * 0.09 * j],
          [w * 0.16 * k, h + 0.23 * w, d * 0.06 * j],
          [0, h + 0.017, 0],
        ],
        w * 0.027,
        13,
      );
    }
  s.ball(box, ribbon, [0, h + 0.03, 0], w * 0.069, 9);
}
export function firTree(s: Studio) {
  const {
    root,
    group,
    block,
    ball,
    cylinder,
    tube,
    rand,
    bough,
    glow,
    basic,
    shadow,
    brass,
    gold,
    finish,
    ring,
  } = s;
  const g = group(root, [-3.045, 0, 1.26]);
  const red = finish("#d21122", undefined, 43),
    pearl = finish("#fff3de", undefined, 34);
  const evergreen = finish("#113427", s.fabric);
  cylinder(g, s.walnut, [0, 0.46, 0], 0.17, 0.91, 0.13);
  shadow(g, 0, 0.03, 3.68, 3.3);
  const radius = (y: number) => 1.3 * (1 - (y - 0.45) / 3.39) ** 0.82;
  for (let tier = 0; tier < 14; tier++) {
    const y = 0.49 + tier * 0.222,
      r = radius(y);
    cylinder(g, evergreen, [0, y + 0.222, 0], r * 0.827, 0.512, r * 0.36, 14);
    const count = 10 + Math.floor(15 * r);
    for (let j = 0; j < count; j++) {
      const angle = tau * (j / count + tier * 0.033),
        length = r * (0.84 + 0.17 * rand());
      const pos = (a: number, d: number, h: number): P => [Math.sin(a) * d, h, Math.cos(a) * d];
      const start = pos(angle, length * 0.49, y + 0.38);
      const end = pos(angle, length, y + rand() * 0.15 - 0.08);
      const width = 0.43 - (0.12 * tier) / 14;
      bough(g, start, end, width, rand() * pi);
      for (const side of [-1, 1]) {
        const e = pos(angle + side * 0.14, length * 1.025, y + 0.12 * rand() + 0.07);
        bough(g, start, e, width, side * 0.69);
        bough(
          g,
          pos(angle, length * 0.67, y + 0.29),
          pos(angle + side * 0.12, length * 1.07, y - 0.04 + rand() * 0.06),
          width * 0.87,
          angle + rand(),
        );
      }
    }
  }
  for (let j = 0; j < 12; j++)
    bough(g, [0, 3.27, 0], [0.11 * Math.cos(j), 3.78, 0.11 * Math.sin(j)], 0.22, j * 0.95);
  const wire: P[] = [];
  for (let i = 0; i < 267; i++) {
    const t = i / 266,
      y = 0.635 + t * 2.985;
    const a = t * tau * 7.65,
      h = y + 0.065 * Math.sin(a * 3);
    const r = radius(y) * 1.058;
    const p = vec(Math.sin(a) * r, h, Math.cos(a) * r);
    wire.push(p);
    ball(g, basic(i % 4 ? "#fffbc1" : "#ffbc47"), p, 0.018 + rand() * 0.009, 7);
    glow(g, p, 0.255 + rand() * 0.16, i % 4 ? "#ffb22f" : "#ff8026", 1.45, true);
  }
  tube(g, s.bronze, wire, 0.008, 420);
  const ornaments = [red, gold, red, brass, pearl];
  for (let i = 0; i < 115; i++) {
    const h = 0.62 + (i / 115) ** 1.28 * 2.924,
      a = i * 2.399;
    const r = radius(h) * 1.033,
      size = (0.065 + 0.057 * rand()) * (1.07 - 0.129 * h);
    const x = r * Math.cos(a),
      z = r * Math.sin(a);
    cylinder(g, brass, [x, h + size, z], size * 0.33, 0.034);
    ball(g, ornaments[i % 5], [x, h, z], size, 13);
    ball(
      g,
      basic(i % 2 ? "#ffdb9d" : "#fff5ba"),
      [x - size * 0.39, h + size * 0.57, z + size * 0.69],
      size * 0.105,
      6,
    );
    if (i % 4 === 0) ring(g, gold, [x, h, z], size, 0.005, true);
  }
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4,
      y = 0.93 + i * 0.146,
      r = radius(y) * 1.13;
    const candy = group(g, [r * Math.sin(a), y, r * Math.cos(a)], a);
    candy.rotation.z = (i % 2 ? 1 : -1) * 0.39;
    const path = new T.CatmullRomCurve3(
      [
        [0, -0.145, 0],
        [0, 0.038, 0],
        [0.017, 0.085, 0],
        [0.06, 0.095, 0],
        [0.096, 0.067, 0],
        [0.096, 0.025, 0],
      ].map((p) => new T.Vector3(...p)),
    );
    for (let j = 0; j < 16; j++)
      s.beam(
        candy,
        j % 2 ? pearl : red,
        path.getPointAt(j / 16).toArray(),
        path.getPointAt((j + 1) / 16).toArray(),
        0.019,
        0.019,
        7,
      );
  }
  const topper = group(g, [0, 3.941, 0], 0.34);
  jewel(s, topper, [0, 0, 0], 0.35, 5);
  glow(topper, [0, 0, 0.13], 1.6, "#ffb039", 1.4);
  glow(topper, [0, 0, 0.14], 0.56, "#ffdf8b", 1.8);
  const colors = [s.velvet, s.spruce, s.knit, s.cedar, s.wool, red];
  for (const [i, [x, z, w, h, d, a]] of [
    [-1.12, 0.65, 0.64, 0.48, 0.51, 0.21],
    [-0.72, 0.93, 0.47, 0.68, 0.45, -0.11],
    [-0.46, 1.4, 0.69, 0.43, 0.55, 0.22],
    [0.05, 1.15, 0.57, 0.62, 0.48, -0.21],
    [0.38, 1.54, 0.48, 0.27, 0.42, 0.34],
    [0.8, 1.08, 0.6, 0.57, 0.5, -0.2],
    [1.16, 0.68, 0.41, 0.44, 0.4, 0.42],
    [1.42, 1.03, 0.36, 0.25, 0.29, -0.29],
    [0.68, 1.64, 0.25, 0.21, 0.3, 0.02],
  ].entries()) {
    gift(s, g, [x, 0.014, z], w, h, d, colors[i % 6], i % 3 === 0 ? s.wool : gold, a);
    shadow(g, x, z, w * 1.7, d * 1.8, 0.021);
  }
  block(g, s.walnut, [0, 0.1, 0], [0.72, 0.2, 0.7]);
}

export function candle(s: Studio, g: T.Object3D, p: P, h: number, r = 0.058) {
  const holder = s.group(g, p);
  s.cylinder(holder, s.brass, [0, 0.02, 0], r * 1.33, 0.036);
  s.cylinder(holder, "#ffdf9e", [0, h / 2 + 0.016, 0], r, h);
  s.ball(holder, s.basic("#fff4a9"), [0, h + 0.076, 0], [0.023, 0.058, 0.022], 10);
  s.glow(holder, [0, h + 0.08, 0.025], 0.54, "#ff922b", 1.3, true);
}

function stocking(s: Studio, g: T.Object3D, p: P, i: number) {
  const foot = s.group(g, p);
  foot.rotation.z = 0.12 + i * 0.075;
  const col = i % 2 ? s.spruce : s.velvet;
  s.tube(
    foot,
    col,
    [
      [0, 0, 0],
      [0, -0.25, 0],
      [0.01, -0.389, 0],
      [0.19, -0.441, 0.012],
    ],
    0.107,
    15,
  );
  s.ball(foot, col, [0.168, -0.437, 0.01], [0.124, 0.105, 0.111]);
  s.ball(foot, s.wool, [0.218, -0.445, 0.01], [0.083, 0.092, 0.106]);
  s.cylinder(foot, s.wool, [0, -0.023, 0], 0.137, 0.14, 0.14);
  for (let j = 0; j < 10; j++)
    s.ball(
      foot,
      s.wool,
      [Math.sin((j * tau) / 10) * 0.118, -0.065, Math.cos((j * tau) / 10) * 0.118],
      0.036,
      8,
    );
  s.tube(
    foot,
    s.brass,
    [
      [-0.08, 0, 0],
      [-0.103, 0.136, 0],
      [-0.03, 0.139, 0],
      [0, 0, 0],
    ],
    0.012,
  );
  jewel(s, foot, [0, -0.204, 0.106], 0.077, 6);
}

export function hearth(s: Studio) {
  const {
    root,
    group,
    block,
    ball,
    beam,
    cylinder,
    ring,
    basic,
    brass,
    walnut,
    oak,
    ebony,
    gold,
    bronze,
    black,
    garland,
    glow,
    rand,
    shadow,
  } = s;
  const g = group(root, [3.422, 0, 0.015]);
  const mantel = s.finish("#2b4942", s.wood);
  block(g, ebony, [0, 2.58, 0.15], [2.62, 5.16, 0.42]);
  block(g, mantel, [0, 3.4, 0.374], [2.42, 2.98, 0.033]);
  for (const k of [-1, 1]) {
    block(g, oak, [k * 1.236, 3.4, 0.44], [0.123, 3.08, 0.134]);
    block(g, brass, [k * 1.133, 3.42, 0.423], [0.026, 2.74, 0.045]);
    block(g, brass, [0, 3.42 + k * 1.37, 0.423], [2.283, 0.028, 0.045]);
    block(g, bronze, [k * 1.074, 3.41, 0.424], [0.014, 2.617, 0.04]);
    block(g, bronze, [0, 3.41 + k * 1.307, 0.424], [2.16, 0.014, 0.044]);
    for (const y of [2.29, 4.552]) jewel(s, g, [k * 0.912, y, 0.43], 0.082, 4);
  }
  // Gilded dial and working hands.
  const dial = group(g, [0, 3.385, 0.512]);
  cylinder(dial, walnut, [0, 0, 0.009], 0.847, 0.16, 0.847, 64).rotation.x = pi / 2;
  for (const [r, d, m] of [
    [0.844, 0.035, bronze],
    [0.801, 0.043, brass],
    [0.749, 0.024, gold],
  ] as [number, number, Finish][])
    ring(dial, m, [0, 0, 0.105], r, d);
  const face = s.mesh(
    dial,
    new T.CircleGeometry(0.747, 96),
    s.basic("#fae2b8", clockDial()),
    [0, 0, 0.111],
  );
  face.rotation.z = 0;
  for (let j = 0; j < 60; j++)
    ball(
      dial,
      gold,
      [0.797 * Math.sin((j * tau) / 60), 0.797 * Math.cos((j * tau) / 60), 0.15],
      0.013,
      6,
    );
  const hands = s.group(s.scene, dial.localToWorld(new T.Vector3(0, 0, 0.165)).toArray());
  const minute = group(hands, [0, 0, 0]),
    hour = group(hands, [0, 0, 0.019]);
  for (const [arm, len] of [
    [minute, 0.61],
    [hour, 0.408],
  ] as [T.Group, number][]) {
    beam(arm, basic("#ffdc87"), [0, -0.122, 0], [0, len, 0], 0.03, 0.009, 7);
    ball(arm, basic("#ffdc87"), [0, len * 0.77, 0], [0.046, 0.071, 0.018]);
  }
  ball(hands, brass, [0, 0, 0.036], 0.061);
  // Carved mantelpiece.
  block(g, "#160e13", [0, 0.8, 0.542], [2.42, 1.54, 0.31]);
  block(g, black, [0, 0.092, 0.905], [2.73, 0.177, 1.309], 0.047);
  block(g, bronze, [0, 0.046, 0.92], [2.8, 0.069, 1.32], 0.025);
  shadow(g, 0, 1.17, 4.02, 2.18);
  for (const k of [-1, 1]) {
    block(g, walnut, [k * 1.054, 0.866, 0.865], [0.445, 1.45, 0.57], 0.026);
    block(g, oak, [k * 1.056, 0.877, 1.166], [0.363, 1.051, 0.084], 0.023);
    for (let j = -2; j <= 2; j++)
      block(g, walnut, [k * 1.056 + j * 0.061, 0.876, 1.213], [0.028, 0.914, 0.018], 0.008);
    for (const y of [0.29, 1.42]) {
      block(g, oak, [k * 1.05, y, 0.919], [0.529, 0.211, 0.71], 0.023);
      block(g, brass, [k * 1.05, y + 0.089, 0.932], [0.513, 0.029, 0.721]);
      block(g, bronze, [k * 1.05, y - 0.095, 0.932], [0.513, 0.021, 0.711]);
    }
    block(g, brass, [k * 0.803, 0.816, 1.022], [0.036, 1.311, 0.174]);
    block(g, black, [k * 0.749, 0.866, 0.87], [0.069, 1.32, 0.32]);
  }
  for (const [y, w, h, d, m] of [
    [1.466, 2.51, 0.141, 0.891, walnut],
    [1.579, 2.61, 0.157, 0.921, oak],
    [1.679, 2.7, 0.056, 1, brass],
    [1.738, 2.78, 0.092, 1.07, walnut],
    [1.84, 2.88, 0.141, 1.17, oak],
    [1.89, 2.91, 0.024, 1.18, brass],
  ] as [number, number, number, number, Finish][])
    block(g, m, [0, y, 0.803], [w, h, d], 0.012);
  for (let i = 0; i < 8; i++) {
    const y = 0.29 + i * 0.143;
    for (let j = 0; j < 5; j++)
      block(
        g,
        i % 2 ? "#4e241c" : "#43201b",
        [(j - 2) * 0.397 + (i % 2) * 0.181, y, 0.703],
        [0.383, 0.134, 0.06],
        0.01,
      );
  }
  // Animated layers of flame, embers and a wrought-iron grate.
  const flameTime = { value: 0 };
  for (const layer of [0, 1]) {
    const flameMat = new T.ShaderMaterial({
      uniforms: { time: flameTime, offset: { value: layer * 37.51 } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      vertexShader: `varying vec2 st;
        void main(){
          st=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `varying vec2 st;
        uniform float time,offset;
        float hash(vec2 p){
          vec3 q=fract(p.xyx*.1031);
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float noise(vec2 p){
          vec2 a=floor(p),b=fract(p);
          b=b*b*(3.-2.*b);
          return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),
                     mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
        }
        void main(){
          float y=st.y;
          vec2 p=vec2(st.x*10.+offset,y*3.4-time*2.4);
          p.x+=1.6*(noise(p*.71)-.5)+.7*sin(8.*y-3.*time+offset)*y;
          float flame=noise(p)*.67+noise(p*2.15)*.26+noise(p*4.7)*.07;
          float edge=abs(st.x-.5)*2.;
          float heat=(flame*.89+.18-y*.97-.29*pow(edge,3.))
                      *smoothstep(0.,.118,y)*(1.-smoothstep(.8,1.,edge));
          float glow=smoothstep(.004,.17,heat);
          vec3 col=mix(vec3(1.,.13,.008),vec3(1.,.58,.038),smoothstep(.02,.36,heat));
          col=mix(col,vec3(1.,.9,.31),smoothstep(.34,.72,heat));
          gl_FragColor=vec4(col,.88*glow);
        }`,
    });
    s.plane(
      s.scene,
      flameMat,
      [3.422, 0.835 - layer * 0.126, 0.963 + layer * 0.236],
      1.425 - layer * 0.146,
      1.114 - layer * 0.27,
    );
  }
  const sparks = Array.from({ length: 18 }, () => ball(s.scene, basic("#ffc561"), [0, 0, 0], 0.008, 6));
  for (let j = 0; j < 7; j++) {
    const x = (j - 3) * 0.167;
    beam(
      g,
      j % 2 ? "#462322" : "#2b1716",
      [x, 0.272, 1.257],
      [x * 0.44, 0.36 + rand() * 0.162, 0.826],
      0.103,
      0.08,
      11,
    );
    beam(g, "#a24a27", [x, 0.272, 1.257], [x, 0.269, 1.268], 0.083);
  }
  for (let i = 0; i < 66; i++) {
    const p = vec((rand() - 0.5) * 1.167, 0.3 + rand() * 0.167, 1.143 + rand() * 0.1);
    ball(g, basic(i % 3 ? "#ff681c" : "#ffe175"), p, 0.018 + rand() * 0.015, 6);
    if (i % 4 === 0) glow(g, p, 0.37, "#ff5500", 1, true);
  }
  for (const y of [0.274, 0.415]) beam(g, black, [-0.716, y, 1.31], [0.716, y, 1.31], 0.029);
  for (let j = -5; j <= 5; j++)
    beam(g, black, [j * 0.134, 0.244, 1.303], [j * 0.134, 0.46, 1.354], 0.015);
  glow(g, [0, 0.53, 1.391], 2.868, "#ff610b", 1.035, true);
  for (const k of [-1, 1]) {
    cylinder(g, bronze, [k * 0.684, 0.419, 1.361], 0.035, 0.48);
    ball(g, gold, [k * 0.684, 0.672, 1.363], 0.069);
    for (let j = 0; j < 3; j++)
      candle(s, g, [k * (1.204 - j * 0.174), 1.921, 0.946 + (j % 2) * 0.16], [0.435, 0.284, 0.186][j]);
  }
  const plants: P[] = [
    [-1.431, 1.621, 1.175],
    [-1.311, 1.94, 1.313],
    [-0.721, 1.751, 1.411],
    [0, 1.895, 1.397],
    [0.721, 1.751, 1.411],
    [1.311, 1.94, 1.313],
    [1.431, 1.621, 1.175],
  ];
  garland(g, plants, 0.141, 47);
  for (let i = 0; i < 3; i++) stocking(s, g, [-0.62 + i * 0.493, i === 1 ? 1.694 : 1.591, 1.524], i);
  const fire = s.point([3.41, 0.68, 1.469], "#ff7823", 3.86, 4.81);
  return (t: number) => {
    const date = new Date();
    minute.rotation.z = (-(date.getMinutes() + date.getSeconds() / 60) * pi) / 30;
    hour.rotation.z = (-(date.getHours() + date.getMinutes() / 60) * pi) / 6;
    fire.intensity =
      3.73 + Math.sin(15 * t) * 0.27 + 0.32 * Math.sin(8.7 * t) + 0.15 * Math.sin(20.88 * t);
    flameTime.value = t;
    for (const [i, spark] of sparks.entries()) {
      const f = (t * (0.83 + 0.217 * (i % 3)) + i * 0.143) % 1;
      spark.position.set(
        3.422 + 0.518 * Math.sin(i * 71) + 0.05 * Math.sin(8 * t + i),
        0.41 + 0.888 * f,
        1.217 + 0.073 * Math.sin(i),
      );
      spark.scale.setScalar(0.009 * Math.sin(pi * f));
      spark.scale.y *= 1.911;
    }
  };
}
