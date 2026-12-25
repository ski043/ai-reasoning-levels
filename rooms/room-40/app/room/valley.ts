import * as THREE from "three";
import type { RoomUniforms } from "./interior";
import { randomStream } from "./random";

type Point = [number, number, number];
const TAU = Math.PI * 2;
const { sin, cos, PI } = Math;

// A single moving strip wraps behind the car. Each house and tree has one
// anchor, so the mesh moves as a unit when it passes the far end of the valley.
const transform = /* glsl */ `
  uniform float clockTime;
  uniform float flight;
  const float lengthOfValley=144.;
  float elevation(vec2 p){
    float s=smoothstep(3.,22.,abs(p.x));
    return -2.94+s*(1.94+1.04*sin(p.y*.10+p.x*.21)+.66*cos(p.x*.19-p.y*.23))
      + smoothstep(21.,69.,abs(p.x))*(3.8+1.85*sin(p.y*.135));
  }
  vec3 valley(vec3 p,vec3 anchor){
    float ds=mod(anchor.y+clockTime*4.4+30.,lengthOfValley)-30.;
    if(anchor.z==1.||anchor.z==2.||anchor.z==4.)p.z-=ds;
    if(anchor.z==2. && ds<4.72)p.y-=12.;
    if(anchor.z==0.||anchor.z==4.) p.y+=elevation(p.xz);
    if(anchor.z==1.) p.y+=elevation(vec2(anchor.x,-ds));
    p.x-=.00164*pow(max(0.,-p.z-8.),2.);
    p.y-=flight*39.;
    return p;
  }
`;

class Strip {
  positions: number[] = [];
  colors: number[] = [];
  anchors: number[] = [];
  indices: number[] = [];
  glow: number[] = [];
  shade: number[] = [];
  anchor: Point = [0, 0, 0];
  bearing = 0;
  origin: Point = [0, 0, 0];

  place(x: number, z: number, type: number, bearing = 0) {
    this.origin = [x, 0, 0];
    this.anchor = [x, z, type];
    this.bearing = bearing;
  }
  lamp([x, y, z]: Point, size: number, kind = 0) {
    const c = cos(this.bearing),
      s = sin(this.bearing);
    this.glow.push(this.origin[0] + x * c + z * s, y, -x * s + z * c, ...this.anchor, size, kind);
  }
  shadow(width: number, height: number) {
    this.shade.push(this.anchor[0], this.anchor[1], width, height);
  }
  vertex([x, y, z]: Point, hex: number, brightness = 1) {
    const c = cos(this.bearing),
      s = sin(this.bearing);
    this.positions.push(this.origin[0] + x * c + z * s, y, -x * s + z * c);
    this.colors.push(
      (((hex >> 16) & 255) * brightness) / 255,
      (((hex >> 8) & 255) * brightness) / 255,
      ((hex & 255) * brightness) / 255,
    );
    this.anchors.push(...this.anchor);
    return this.positions.length / 3 - 1;
  }
  face(color: number, a: Point, b: Point, c: Point, d?: Point, brightness = 1) {
    const i = this.vertex(a, color, brightness);
    this.indices.push(i, this.vertex(b, color, brightness), this.vertex(c, color, brightness));
    if (d) this.indices.push(i, i + 2, this.vertex(d, color, brightness));
  }
  block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    lit = 1,
    top = color,
  ) {
    const l = x - w / 2,
      r = x + w / 2,
      b = y - h / 2,
      t = y + h / 2,
      a = z - d / 2,
      f = z + d / 2;
    this.face(color, [l, b, f], [r, b, f], [r, t, f], [l, t, f], lit);
    this.face(color, [r, b, a], [l, b, a], [l, t, a], [r, t, a], 0.83 * lit);
    this.face(color, [r, b, f], [r, b, a], [r, t, a], [r, t, f], lit * 0.68);
    this.face(color, [l, b, a], [l, b, f], [l, t, f], [l, t, a], lit * 1.13);
    this.face(top, [l, t, f], [r, t, f], [r, t, a], [l, t, a], lit * 1.09);
  }
  geometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute("tint", new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute("anchor", new THREE.Float32BufferAttribute(this.anchors, 3));
    geo.setIndex(this.indices);
    return geo;
  }
}

function railway(g: Strip) {
  const tie = 0x252237,
    wood = 0x3d3440,
    steel = 0x838fb1,
    snow = 0xb9d1ed;
  g.place(0, 0, 3);
  function strip(x: number, y: number, w: number, color: number) {
    for (let i = 0; i < 69; i++) {
      const z1 = -4 - i * 2,
        z2 = z1 - 2;
      g.face(color, [x - w / 2, y, z1], [x + w / 2, y, z1], [x + w / 2, y, z2], [x - w / 2, y, z2]);
    }
  }
  strip(0, -1.21, 4.94, 0x9cb7dc);
  strip(0, -1.193, 2.81, 0x435373);
  strip(0, -1.171, 1.63, 0x697fa8);
  for (const s of [-1, 1]) {
    strip(s * 0.925, -1.079, 0.211, 0x151926);
    strip(s * 0.91, -1.061, 0.081, 0xa4b9d4);
    strip(s * 1.566, -1.179, 0.267, 0x8ea6c8);
    strip(s * 2.19, -0.796, 0.189, 0xc9daf2);
    strip(s * 2.18, -1.162, 0.421, 0x5c7092);
    strip(s * 2.21, -0.974, 0.09, wood);
  }
  for (let i = 0; i < 180; i++) {
    g.place(0, i * 0.8, 2);
    g.face(
      tie,
      [-1.39, -1.155, -0.124],
      [1.39, -1.155, -0.124],
      [1.39, -1.155, 0.124],
      [-1.39, -1.155, 0.124],
    );
  }
  for (let i = 0; i < 72; i++)
    for (const s of [-1, 1]) {
      g.place(s * 2.223, i * 2, 2);
      g.block(0, -1.04, 0, 0.17, 0.772, 0.199, wood, 1, snow);
      if (i % 5 === 0) {
        g.block(0, -0.253, 0, 0.082, 1.159, 0.083, tie);
        g.block(0, -0.439, 0, 0.164, 0.326, 0.163, tie);
        g.block(0, 0.166, 0, 0.329, 0.066, 0.319, wood);
        g.block(0, 0.358, 0, 0.253, 0.348, 0.247, 0xffc871, 1.42);
        for (let edge of [-1, 1]) g.block(edge * 0.129, 0.367, 0.126, 0.026, 0.392, 0.029, tie);
        g.block(0, 0.548, 0, 0.355, 0.078, 0.35, tie, 1, snow);
        for (let k = 0; k < 4; k++) {
          const p = (j: number): Point => [
            0.287 * sin(((j + 0.5) * TAU) / 4),
            0.576,
            0.287 * cos(((j + 0.5) * TAU) / 4),
          ];
          g.face(steel, p(k), p(k + 1), [0, 0.775, 0], undefined, 0.95 - 0.24 * sin((k * TAU) / 4));
        }
        g.block(0, 0.79, 0, 0.064, 0.122, 0.064, 0x624526);
        g.lamp([0, 0.356, 0.155], 2.974);
        g.lamp([-0.45 * s, -1.165, 0], 3.114, 1);
      }
    }
}

export function valley(uniforms: RoomUniforms) {
  const g = new Strip();
  const rand = randomStream(98891);
  for (let x = -82; x <= 82; x += 2)
    for (let z = -136; z <= 30; z += 2) {
      const p = g.positions.length / 3;
      const frost = (x: number, z: number) =>
        0.91 + 0.049 * cos(x * 0.329 - 0.41 * z) + 0.05 * sin(x * 1.281 + 0.17 * z) + rand(-0.012, 0.012);
      for (const [u, v] of [
        [x, z],
        [x + 2, z],
        [x + 2, z + 2],
        [x, z + 2],
      ])
        g.vertex([u, 0, v], 0x829dc7, frost(u, v));
      g.indices.push(p, p + 1, p + 2, p, p + 2, p + 3);
    }
  railway(g);
  forest(g);
  village(g);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${transform}
      attribute vec3 anchor;
      attribute vec3 tint;
      varying vec3 rgb;
      varying vec3 place;
      void main(){
        vec3 p=valley(position,anchor);
        place=p;
        rgb=tint;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 rgb;
      varying vec3 place;
      void main(){
        float d=length(place-cameraPosition);
        float fog=1.-exp(-d*.018);
        float lit=smoothstep(.75,1.16,rgb.r);
        vec3 atmospheric=mix(vec3(.13,.22,.42),vec3(.38,.49,.72),fog);
        vec3 cool=rgb*vec3(.807,.89,.99);
        vec3 color=mix(cool,atmospheric,fog*.887);
        color=mix(color,rgb,lit*(1.-.41*fog));
        gl_FragColor=vec4(color,1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(g.geometry(), mat);
  mesh.frustumCulled = false;
  const area = new THREE.Group();
  area.add(mesh, contactShadows(g, uniforms), villageLights(g, uniforms));
  return area;
}

export function snowfall(uniforms: RoomUniforms) {
  const rnd = randomStream(24631);
  const data: number[] = [];
  for (let i = 0; i < 2800; i++) data.push(rnd(-17, 17), rnd(0, 14.5), rnd(-27, 9), rnd(0.53, 1.48));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("flake", new THREE.Float32BufferAttribute(data, 4));
  geo.setDrawRange(0, data.length / 4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float clockTime;
      uniform float flight;
      attribute vec4 flake;
      varying float strength;
      void main(){
        vec3 p=flake.xyz;
        p.y=mod(p.y-clockTime*(.16+.48*flake.w),14.5)-5.;
        p.z=mod(p.z-clockTime*(3.36+.68*flake.w)+27.,36.)-27.;
        p.x+=.36*sin(clockTime*1.87+p.z*.18+flake.x);
        vec4 center=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*center;
        float edge=max(abs(p.x)-3.18,abs(p.z)-4.72);
        strength=smoothstep(.02,1.05,edge)*(.43+.25*flake.w)*(1.-flight*.9);
        gl_PointSize=clamp(36.*flake.w/max(1.,-center.z),1.,13.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float strength;
      void main(){
        float f=length(gl_PointCoord-.5);
        gl_FragColor=vec4(.81,.91,1.,strength*(1.-smoothstep(.06,.48,f)));
      }
    `,
  });
  const snow = new THREE.Points(geo, mat);
  snow.frustumCulled = false;
  snow.renderOrder = 4;
  return snow;
}

function forest(g: Strip) {
  const rand = randomStream(412997);
  function fir(x: number, z: number, h: number, ratio: number, near: boolean) {
    const n = near ? 20 : 7;
    const w = h * ratio;
    g.place(x, z, 1, rand(0, TAU));
    g.shadow(w * 2.76, w * 2.28);
    if (near) g.block(0, h * 0.096, 0, w * 0.177, h * 0.372, w * 0.179, 0x281f31);
    const green = rand(0.801, 1.13);
    const first = rand(0.065, 0.152);
    const levels = near ? 5 : 3;
    for (let i = 0; i < levels; i++) {
      const a = i / levels;
      const base = (a * 0.855 + first) * h;
      const peak = i === levels - 1 ? h : base + h * (near ? 0.358 : 0.532);
      const rad = (1 - a * 0.8) * w;
      const start = rand(0.1, 1.4);
      const profile = near
        ? [
            [0, 0.947, 0x0f2939],
            [0.093, 1.056, 0x163c4d],
            [0.204, 0.963, 0x4b6e9b],
            [0.29, 0.914, 0x8caaca],
            [0.55, 0.533, 0xa0c3df],
            [1.01, 0, 0xd3e7ff],
          ]
        : [
            [0, 1, 0x0e263a],
            [0.22, 0.881, 0x395981],
            [1, 0, 0x95b2d6],
          ];
      let last = 0;
      const arms = Array.from({ length: n }, () => rand(0.891, 1.073));
      for (let k = 0; k < profile.length; k++) {
        const [v, width, tint] = profile[k];
        const firstIndex = g.positions.length / 3;
        for (let j = 0; j < n; j++) {
          const A = (j * TAU) / n + start;
          const lobe = near ? Math.cos(j * PI) : 0;
          const r = rad * width * arms[j] * (1 + (0.083 - 0.038 * v) * lobe);
          const y = base + (peak - base) * v - (1 - v) * rad * (0.074 * lobe + 0.077 * cos(3 * A));
          const shine = (0.86 - 0.21 * sin(A + g.bearing) + 0.07 * lobe) * green;
          g.vertex([sin(A) * r, y, cos(A) * r], tint, shine);
          if (k > 0) {
            const next = (j + 1) % n;
            g.indices.push(
              last + j,
              last + next,
              firstIndex + j,
              firstIndex + j,
              last + next,
              firstIndex + next,
            );
          }
        }
        last = firstIndex;
      }
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 35; i++) {
      const x = rand(5.3, 12.33);
      const h = rand(2.36, 6.74) * Math.min(1, x / 7.7);
      fir(x * sign, rand(-24, 120), h, rand(0.212, 0.267), true);
    }
    for (let i = 0; i < 142; i++)
      fir(sign * rand(16, 56), rand(-30, 114), rand(3.31, 8.9), rand(0.16, 0.253), false);
    for (let i = 0; i < 81; i++) fir(sign * rand(54, 81), rand(-30, 114), rand(3.4, 10.1), 0.255, false);
  }
}

function village(g: Strip) {
  const rand = randomStream(7182);
  function chalet(x: number, z: number, s: number, tower = false) {
    const w = 1.88 * s,
      h = 2.49 * s,
      d = 1.61 * s;
    const color = [0x672f37, 0x703b3b, 0x323557, 0x684234][Math.floor(rand(0, 4))];
    const snow = 0xb8d1f0,
      edge = 0x302538;
    g.place(x, z, 1, rand(-0.37, 0.99) * -Math.sign(x));
    g.shadow(w * 3.863, d * 3.882);
    g.block(0, h * 0.39, 0, 2 * w, h * 1.28, d * 2, color);
    g.block(0, h * 0.041, 0, 2.17 * w, h * 0.214, d * 2.13, 0x4b4661);
    g.block(0, h * 0.128, 0, 2.21 * w, 0.18, d * 2.16, 0x64799d, 1, snow);
    for (const b of [-1, 1]) {
      const sides = (axis: number, u: number, y: number, q: number): Point =>
        axis === 0 ? [u, y, b * q] : [b * q, y, u];
      // Half-timbered gables and warm divided window panes.
      for (const axis of [0, 1]) {
        const W = axis === 0 ? w : d,
          D = axis === 0 ? d : w;
        function panel(
          u: number,
          y: number,
          off: number,
          width: number,
          height: number,
          tint: number,
          k = 1,
        ) {
          const p = (a: number, c: number) =>
            sides(axis, u + width * a * 0.5, y + height * c * 0.5, D + off);
          g.face(tint, p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), k);
        }
        panel(0, h * 0.877, 0.015, W * 2, 0.121, edge);
        panel(0, h * 0.918, 0.011, W * 2, h * 0.166, edge, 0.82);
        for (const j of [-1, 0, 1]) {
          const u = j * W * 0.599;
          const y = 0.514 * h,
            ww = 0.259 * W,
            hh = 0.326 * h;
          const k = rand(0.944, 1.508) * (rand() > 0.101 ? 1 : 0.36);
          panel(u, y, 0.018, ww * 1.29, hh * 1.208, edge);
          panel(u, y, 0.041, ww, hh, 0xffae4d, k);
          if (axis === 0 || Math.abs(x) < 22) {
            panel(u, y, 0.056, 0.049, hh, edge);
            panel(u, y + 0.034 * h, 0.058, ww, 0.048, edge);
            panel(u, 0.327 * h, 0.045, ww * 1.48, 0.063, snow);
          }
          if (k > 0.8) g.lamp(sides(axis, u, y, D + 0.091), ww * 4.2);
        }
      }
      g.face(color, [-w, h, d * b], [w, h, d * b], [0, h * 1.656, d * b]);
      for (const side of [-1, 1]) {
        g.block(w * 0.944 * side, h * 0.52, d * b, 0.142, h * 0.895, 0.139, edge);
        const X = side * w * 1.159,
          Z = d * b * 1.18;
        g.face(edge, [X, h * 0.887, Z], [0, h * 1.57, Z], [0, h * 1.66, Z], [X, h * 0.971, Z]);
        g.face(
          0x8da6cc,
          [X, h * 0.969, Z + 0.008 * b],
          [0, h * 1.66, Z + 0.008 * b],
          [0, h * 1.771, Z + 0.008 * b],
          [X, h * 1.041, Z + 0.008 * b],
        );
        for (let j = 0; j <= 4; j++) {
          const t = (j + 0.24) / 5;
          const u = X * t,
            y = h * (1.594 - 0.67 * t);
          const lamp = j % 2 ? 0xff9e46 : 0xffdc7e;
          g.face(
            lamp,
            [u - 0.055, y + 0.044, Z + 0.04 * b],
            [u + 0.055, y + 0.044, Z + 0.04 * b],
            [u + 0.055, y - 0.044, Z + 0.04 * b],
            [u - 0.055, y - 0.044, Z + 0.04 * b],
            1.34,
          );
          g.lamp([u, y, Z + 0.07 * b], 0.779);
        }
      }
      // Snow on the roof, with two alternating faces in moonlight.
      g.face(
        snow,
        [b * w * 1.159, h * 1.041, d * 1.18],
        [0, h * 1.771, d * 1.18],
        [0, h * 1.771, -d * 1.18],
        [b * w * 1.159, h * 1.041, -d * 1.18],
        b < 0 ? 1 : 0.72,
      );
      g.block(b * w * 1.153, h * 0.961, 0, 0.12, h * 0.149, d * 2.36, edge, 1, snow);
      g.face(
        0xffd36d,
        [0, h, b * d * 1.01],
        [0.14 * w, h * 1.157, b * d * 1.01],
        [0, h * 1.29, b * d * 1.01],
        [-0.14 * w, h * 1.157, b * d * 1.01],
      );
      g.lamp([0, h * 1.132, b * d + 0.071], 1.541);
    }
    g.block(0.512 * w, h * 1.54, -0.2, 0.37 * s, h * 0.517, 0.464 * s, edge, 1, snow);
    g.block(0.512 * w, h * 1.795, -0.2, 0.51 * s, h * 0.079, 0.551 * s, 0x5a5470, 1, snow);
    if (tower) {
      const X = w * 0.57;
      g.block(X, h * 1.204, 0, w * 0.736, h * 2.5, w * 0.736, 0x72646c);
      g.block(X, h * 2.181, 0, w * 0.754, h * 0.308, w * 0.754, 0xffbf53, 1.42);
      for (const b of [-1, 1])
        for (const a of [-1, 1])
          g.block(X + 0.349 * b * w, h * 2.183, 0.349 * a * w, 0.151, h * 0.413, 0.151, edge);
      g.block(X, h * 2.414, 0, w * 0.896, h * 0.109, w * 0.896, edge, 1, snow);
      g.block(X, h * 1.99, 0, w * 0.862, h * 0.086, w * 0.862, edge, 1, snow);
      g.lamp([X, h * 2.2, w * 0.408], 4.1);
      for (let j = 0; j < 8; j++) {
        const p = (k: number): Point => [
          X + w * 0.603 * sin((k * TAU) / 8),
          h * 2.462,
          w * 0.603 * cos((k * TAU) / 8),
        ];
        g.face(0x405276, p(j), p(j + 1), [X, h * 3.61, 0], undefined, 0.97 + 0.36 * cos((j * TAU) / 8));
      }
      g.block(X, h * 3.647, 0, 0.144, 0.281, 0.144, 0xffdb64, 1.6);
      g.lamp([X, h * 3.647, 0], 1.61);
    }
  }
  for (const sign of [-1, 1])
    for (let j = 0; j < 12; j++) {
      chalet(sign * rand(12.5, 20.673), j * 12 + rand(-2, 2), rand(0.726, 1.091), j % 7 === 1);
      chalet(sign * rand(25.4, 37), j * 12 + rand(-3, 3), rand(0.752, 1.42), j % 8 === 4);
    }
}

function contactShadows(g: Strip, uniforms: RoomUniforms) {
  const geo = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1, 4, 4);
  geo.setIndex(plane.index);
  geo.setAttribute("position", plane.attributes.position);
  geo.setAttribute("base", new THREE.InstancedBufferAttribute(new Float32Array(g.shade), 4));
  geo.instanceCount = g.shade.length / 4;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    depthWrite: false,
    transparent: true,
    vertexShader: /* glsl */ `
      ${transform}
      attribute vec4 base;
      varying vec2 coord;
      void main(){
        coord=position.xy*2.;
        vec3 v=vec3(base.x+position.x*base.z,.081,-position.y*base.w);
        vec3 p=valley(v,vec3(base.xy,4.));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 coord;
      void main(){
        float a=(1.-smoothstep(.02,1.,length(coord)))*.546;
        gl_FragColor=vec4(.034,.053,.176,a);
      }
    `,
  });
  const result = new THREE.Mesh(geo, mat);
  result.frustumCulled = false;
  return result;
}

function villageLights(g: Strip, uniforms: RoomUniforms) {
  const geo = new THREE.BufferGeometry();
  const buffer = new THREE.InterleavedBuffer(new Float32Array(g.glow), 8);
  geo.setAttribute("position", new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geo.setAttribute("anchor", new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  geo.setAttribute("params", new THREE.InterleavedBufferAttribute(buffer, 2, 6));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, height: { value: 1000 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${transform}
      attribute vec3 anchor;
      attribute vec2 params;
      uniform float height;
      varying float energy;
      void main(){
        vec3 p=valley(position,anchor);
        vec4 v=viewMatrix*vec4(p,1.);
        v.xyz-=normalize(v.xyz)*min(.28,params.x*.087);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(.5*height*projectionMatrix[1][1]*params.x/max(1.,-v.z),1.,318.);
        energy=(params.y>0.?.217:.97)*(1.-smoothstep(56.,103.,-v.z));
      }
    `,
    fragmentShader: /* glsl */ `
      varying float energy;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        float glow=exp(-5.242*r)+.135*exp(-2.724*r);
        gl_FragColor=vec4(1.,.508,.116,glow*energy*(1.-smoothstep(.617,1.,r)));
      }
    `,
  });
  const result = new THREE.Points(geo, mat);
  result.onBeforeRender = (r) => {
    mat.uniforms.height.value = r.domElement.height;
  };
  result.frustumCulled = false;
  result.renderOrder = 2;
  return result;
}
