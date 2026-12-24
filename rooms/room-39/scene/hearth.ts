import * as T from "three";
import { basic, canvas, group, Kit, Paint, Parent, PI, rng, TAU, V } from "./craft";
import type { Textiles } from "./textiles";
import { swag } from "./shell";

export function ribbon(k: Kit, p: Parent, m: Paint, x: number, y: number, z: number, s: number) {
  const g = group(p, x, y, z);
  g.scale.setScalar(s);
  for (const a of [-1, 1]) {
    const pts = [
      V(0, 0, 0.04),
      V(a * 0.58, 0.29, 0.05),
      V(a, 0.38, 0),
      V(a * 0.96, -0.07, 0.05),
      V(a * 0.43, -0.14, 0.21),
      V(0, 0, 0.2),
    ];
    k.tube(g, m, pts, 0.123, 24, 7);
    k.ball(g, m, a * 0.6, 0.08, 0.06, 0.456, 0.204, 0.119).rotation.z = a * 0.27;
    const l = k.box(g, m, a * 0.346, -0.631, -0.06, 0.376, 1.41, 0.095, 0.041);
    l.rotation.z = a * 0.44;
  }
  k.ball(g, m, 0, 0, 0.14, 0.28, 0.254, 0.208);
  return g;
}

export function presents(k: Kit, p: Parent, f: Textiles) {
  const random = rng(298);
  const palette = [f.velvet, f.emerald, 0xb71326, 0xf5c481, 0x1d6560, 0x8b1c2b];
  const paper = canvas(256, 256, (c) => {
    c.fillStyle = "#bc2328";
    c.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 32)
      for (let y = 0; y < 256; y += 32) {
        c.fillStyle = "#ffe49b";
        c.beginPath();
        c.arc(x + (y % 64 ? 16 : 0), y, 4, 0, TAU);
        c.fill();
      }
  });
  const spotted = new T.MeshLambertMaterial({ map: paper });
  function parcel(x: number, y: number, z: number, w: number, h: number, d: number, index: number) {
    const g = group(p, x, y, z, random() * 1.34 - 0.67);
    const body = index === 6 ? spotted : palette[index % 6],
      stripe = [k.gold, k.bone, k.gold, f.velvet, k.gold, k.bone, k.bone][index % 7];
    k.box(g, body, 0, h / 2, 0, w, h, d, 0.012);
    k.box(g, body, 0, h - 0.042, 0, w + 0.018, 0.084, d + 0.018, 0.01);
    k.box(g, stripe, 0, h / 2, 0, w + 0.026, h + 0.01, d * 0.16);
    k.box(g, stripe, 0, h / 2, 0, w * 0.135, h + 0.015, d + 0.026);
    ribbon(k, g, stripe, 0, h + 0.033, 0, Math.min(w, d) * 0.32).rotation.x = -1.31;
    k.shadow(g, 0, 0.018, 0, w * 1.88, d * 1.88, 0.91);
  }
  parcel(-2.21, 0.02, -1.62, 0.73, 0.411, 0.52, 6);
  parcel(-2.14, 0.43, -1.62, 0.45, 0.225, 0.34, 1);
  parcel(-2.96, 0.021, -1.72, 0.56, 0.597, 0.46, 0);
  parcel(-2.68, 0.02, -1.237, 0.42, 0.33, 0.32, 3);
  parcel(-1.51, 0.02, -1.93, 0.498, 0.499, 0.47, 4);
  parcel(-1.312, 0.02, -1.44, 0.333, 0.276, 0.319, 2);
  parcel(-1.15, 0.02, -2.47, 0.417, 0.244, 0.32, 0);
  parcel(-2.9, 0.019, -3.26, 0.68, 0.36, 0.428, 4);
}

export function candle(k: Kit, p: Parent, x: number, y: number, z: number, h: number, w = 0.052) {
  k.cyl(p, k.brass, x, y + 0.019, z, w * 1.32, 0.041, w * 1.4);
  k.cyl(p, 0xffdfaa, x, y + 0.028 + h / 2, z, w, h);
  k.ball(p, k.bright, x, y + 0.087 + h, z, 0.019, 0.057, 0.02);
  k.halo(p, x, y + 0.079 + h, z, 0xff9628, 0.551, 0.89);
}

export function hearth(root: T.Group, scene: T.Scene, k: Kit, f: Textiles) {
  const g = group(root, -4.016, 0, -0.61, 1.074);
  const fx = group(scene, g.position.x, 0, g.position.z, g.rotation.y);
  k.shadow(g, 0, 0.019, 0.227, 4.189, 2.491, 0.91);
  // Chimney breast, inset firebox, and raised hearth.
  const stone = 0x684338,
    black = 0x271817;
  k.box(g, f.trim, 0, 2.507, -0.285, 2.063, 4.744, 0.706);
  k.box(g, f.walnut, 0, 2.667, 0.064, 1.99, 2.326, 0.119);
  k.box(g, f.trim, 0, 2.684, 0.111, 1.835, 2.141, 0.102);
  k.box(g, f.emerald, 0, 2.669, 0.144, 1.66, 1.998, 0.112);
  for (const x of [-0.858, 0.858]) k.box(g, k.brass, x, 2.664, 0.178, 0.031, 2.063, 0.042);
  k.box(g, f.walnut, 0, 3.731, 0.083, 2.159, 0.178, 0.394);
  k.box(g, k.brass, 0, 3.65, 0.175, 2.139, 0.046, 0.23);
  k.box(g, f.trim, 0, 0.089, 0.31, 2.49, 0.18, 0.979, 0.031);
  k.box(g, stone, 0, 0.17, 0.316, 2.451, 0.107, 0.964, 0.03);
  k.box(g, black, 0, 0.761, 0.073, 1.743, 1.111, 0.116);
  const coals = [0x43251f, 0x331819, 0x552924, 0x2e1a19],
    random = rng(260);
  for (let i = 0; i < 9; i++)
    for (let j = -3; j <= 3; j++) {
      k.box(
        g,
        coals[~~(random() * 4)],
        j * 0.25 + (i % 2 ? 0.12 : 0),
        0.26 + i * 0.119,
        0.135,
        0.238,
        0.111,
        0.039,
      );
    }
  for (const side of [-1, 1]) {
    const x = side * 0.937;
    k.box(g, f.walnut, x, 0.803, 0.264, 0.411, 1.237, 0.561);
    k.box(g, f.trim, x, 0.84, 0.552, 0.318, 1.061, 0.041);
    for (let i = -2; i < 3; i++) k.cyl(g, f.oak, x + i * 0.052, 0.812, 0.591, 0.021, 0.823);
    for (const [h, w, d, m] of [
      [0.28, 0.462, 0.148, f.oak],
      [0.384, 0.415, 0.07, f.trim],
      [0.427, 0.432, 0.03, k.brass],
      [1.221, 0.394, 0.039, k.gold],
      [1.271, 0.431, 0.072, f.oak],
      [1.337, 0.461, 0.076, f.trim],
    ] as const) {
      k.box(g, m, x, h, 0.303, w, d, 0.63);
    }
    k.box(g, k.brass, side * 0.74, 0.76, 0.411, 0.041, 1.096, 0.193);
  }
  k.box(g, f.walnut, 0, 1.364, 0.266, 2.272, 0.195, 0.644);
  k.box(g, k.brass, 0, 1.441, 0.333, 2.42, 0.052, 0.738);
  k.box(g, f.oak, 0, 1.501, 0.325, 2.51, 0.102, 0.81, 0.034);
  k.box(g, black, 0, 0.268, 0.397, 1.43, 0.097, 0.49);
  const orange = basic(0xfc5715),
    hot = basic(0xffda56);
  for (let i = 0; i < 26; i++) {
    k.ball(
      g,
      i % 2 ? hot : orange,
      (random() - 0.5) * 1.29,
      0.318,
      0.271 + random() * 0.29,
      0.085,
      0.041,
      0.067,
    );
  }
  for (let j = 0; j < 4; j++) {
    const a = V(-0.61, 0.334 + random() * 0.093, 0.243 + j * 0.083);
    const b = V(0.556, 0.321 + random() * 0.097, 0.37 + random() * 0.165);
    k.rod(g, j % 2 ? black : 0x54261e, a, b, 0.089, 0.071);
  }
  for (let j = -4; j <= 4; j++) {
    k.rod(g, black, V(0.146 * j, 0.243, 0.615), V(0.151 * j, 0.498, 0.638), 0.018);
    k.ball(g, k.brass, 0.151 * j, 0.498, 0.638, 0.029);
  }
  k.box(g, black, 0, 0.366, 0.641, 1.411, 0.041, 0.033);
  for (const x of [-0.67, 0.67]) {
    k.cyl(g, k.brass, x, 0.428, 0.656, 0.037, 0.394);
    k.ball(g, k.gold, x, 0.661, 0.656, 0.053);
  }
  const fire = new T.ShaderMaterial({
    uniforms: { tick: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec2 vUv; uniform float tick;
      float hash(vec2 p){return fract(sin(dot(p,vec2(121.22,183.91)))*41728.37);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=vUv;float t=tick*2.7;
        p.x+=sin(19.*p.y-t*1.3)*p.y*.024+.053*sin(p.x*23.+7.*p.y+t);
        float f= .59*noise(vec2(p.x*11.,p.y*3.-t))+.29*noise(vec2(p.x*26.,p.y*4.-t*1.6))+.12*noise(vec2(p.x*57.,p.y*9.-t*2.44));
        float a= (f*1.45-.068-p.y*1.04-pow(abs(vUv.x-.5)*2.,2.)*.51);
        float alpha=smoothstep(-.094,.07,a)*smoothstep(.01,.18,vUv.y)*smoothstep(0.,.13,1.-vUv.y);
        vec3 c=mix(vec3(.95,.073,.002),vec3(1.,.64,.052),smoothstep(0.,.39,a));
        c=mix(c,vec3(1.,.99,.72),smoothstep(.34,.81,a));gl_FragColor=vec4(c,alpha);
      }`,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  });
  k.plane(fx, fire, 0, 0.74, 0.452, 1.39, 0.963);
  const glow = k.halo(fx, 0, 0.672, 0.688, 0xff6921, 2.83, 0.678, 2.29);
  k.halo(fx, 0, 0.456, 0.58, 0xffad24, 1.46, 0.72, 0.663);
  const sparks = Array.from({ length: 23 }, () =>
    k.ball(fx, hot, random() - 0.5, 0.37, 0.571, 0.006, 0.014, 0.006),
  );
  swag(
    k,
    g,
    [
      V(-1.19, 1.539, 0.72),
      V(-0.684, 1.483, 0.726),
      V(0, 1.543, 0.71),
      V(0.684, 1.483, 0.726),
      V(1.19, 1.539, 0.72),
    ],
    0.103,
  );
  // Hand-knit stockings hanging from the edge of the mantel.
  for (let i = -1; i <= 1; i++) {
    const sock = group(g, i * 0.51, 1.473, 0.721);
    sock.rotation.z = 0.22 - i * 0.12;
    const mat = i === 0 ? f.emerald : f.velvet;
    k.cyl(sock, mat, 0, -0.204, 0, 0.117, 0.391, 0.116, 16).scale.z = 0.59;
    k.ball(sock, mat, -0.052, -0.388, 0, 0.168, 0.106, 0.077).rotation.z = 0.1;
    k.ball(sock, f.knit, -0.171, -0.408, 0, 0.083, 0.084, 0.077);
    k.box(sock, f.knit, 0, -0.066, 0.01, 0.282, 0.138, 0.18, 0.042);
    for (let j = 0; j < 3; j++)
      k.box(sock, k.bone, 0, -0.24, 0.07, 0.013, 0.14, 0.009).rotation.z = (j * PI) / 3;
  }
  for (const s of [-1, 1]) {
    candle(k, g, s * 0.95, 1.552, 0.412, 0.344);
    candle(k, g, s * 0.788, 1.552, 0.473, 0.225);
    candle(k, g, s * 1.112, 1.552, 0.49, 0.171);
  }
  const points = Array.from({ length: 41 }, (_, i) =>
    V(Math.cos((i * TAU) / 40) * 0.484, 2.606 + Math.sin((i * TAU) / 40) * 0.484, 0.302),
  );
  swag(k, g, points, 0.158);
  ribbon(k, g, f.velvet, 0, 2.144, 0.53, 0.241);
  return (t: number) => {
    fire.uniforms.tick.value = t;
    glow.material.opacity = 0.66 + 0.065 * Math.sin(t * 21) + 0.057 * Math.sin(t * 8);
    sparks.forEach((s, i) => {
      const u = (t * (0.31 + (i % 5) * 0.12) + i * 0.32) % 1;
      s.position.y = 0.346 + u * 0.863;
      s.position.x = 0.109 * Math.sin(i * 14 + t * 1.6) + 0.526 * Math.sin(i * 11);
      s.scale.setScalar(0.008 * Math.sin(PI * u));
    });
  };
}
