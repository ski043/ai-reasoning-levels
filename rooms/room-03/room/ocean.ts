import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { reseed, rnd } from "./textures";

export const oceanUniforms = {
  uTime: { value: 0 }, uBeamA: { value: 0 }, uBeam: { value: 1 }, uGlow: { value: 0.3 }, uScare: { value: 0 }, uFlash: { value: 0 }, uRoom: { value: 1 }, uDeep: { value: 1 },
};
/** Water, fog and the rotating beam. The beam is solved per ray, so its volume costs no overdraw. */
export const OCEAN = /* glsl */ `
uniform float uTime,uBeamA,uBeam,uGlow,uScare,uFlash,uRoom,uDeep;
const vec3 LAMP=vec3(0.,3.75,0.); const vec3 WARM=vec3(1.,.80,.48);
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
vec3 water(vec3 d){float u=d.y;vec3 c=mix(vec3(.0060,.046,.072),vec3(.022,.135,.175),smoothstep(.0,.9,u));return uDeep*mix(c,vec3(.0010,.009,.017),smoothstep(.04,-.40,u));}
float beamAt(vec3 P){vec3 d=P-LAMP;float r=length(d.xz)+.001;float s=dot(d.xz,vec2(-sin(uBeamA),cos(uBeamA)))/r;float v=(d.y+r*.10)/(1.+r*.42);
 return uBeam*exp(-s*s*130.)*exp(-v*v)*exp(-r*.016)*smoothstep(5.,8.,r);}
vec3 scatter(vec3 C,vec3 D,float dist){vec2 n=vec2(-sin(uBeamA),cos(uBeamA));float dn=dot(D.xz,n);float t=-dot(C.xz-LAMP.xz,n)/(abs(dn)<1e-4?1e-4:dn);
 if(t<0.)return vec3(0.);vec3 P=C+D*t;float r=length(P.xz);float w=.35+r*.055;float v=(P.y-LAMP.y+r*.05)/(.75+r*.085);
 float I=w/max(abs(dn),.16)*exp(-v*v)*exp(-t*.030)*smoothstep(5.6,7.5,r)*smoothstep(-w,w,dist-t);
 float dust=.72+.55*vn(vec2(r*.35-uTime*.25,P.y*.9+uTime*.1));return WARM*(uBeam*I*dust*.030);}
vec3 lit(vec3 alb,vec3 N,vec3 P){vec3 c=alb*(vec3(.028,.125,.150)*(.45+.55*N.y)+vec3(.010,.035,.045))*uDeep;vec3 L=LAMP-P;float d2=dot(L,L);float nl=max(dot(N,normalize(L)),0.);
 c+=alb*WARM*(beamAt(P)*(.35+nl)*3.2);c+=alb*WARM*uRoom*nl*7./(d2+12.);return c;}
vec3 veil(vec3 c,vec3 P){vec3 D=P-cameraPosition;float d=length(D);D/=d;float f=exp(-max(d-5.,0.)*.0185);return c*f+water(D)*(1.-f)+scatter(cameraPosition,D,d);}
`;
const OUT = `\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n`;
export const oceanMat = (o: { vert: string; frag: string; uniforms?: Record<string, THREE.IUniform> } & THREE.ShaderMaterialParameters) => {
  const { vert, frag, uniforms, ...rest } = o;
  return new THREE.ShaderMaterial({ uniforms: { ...oceanUniforms, ...uniforms }, vertexShader: OCEAN + vert, fragmentShader: OCEAN + frag + OUT.replace(/#include.*\n/g, "") + "", ...rest });
};

// ── terrain
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return (hash(i, j) * (1 - f) + hash(i + 1, j) * f) * (1 - g) + (hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f) * g; };
const fb = (x: number, y: number) => vnoise(x, y) * 0.5 + vnoise(x * 2.1, y * 2.1) * 0.25 + vnoise(x * 4.3, y * 4.3) * 0.125 + vnoise(x * 9, y * 9) * 0.06;
export function ground(x: number, z: number) {
  const r = Math.hypot(x, z), ridge = 1 - Math.abs(vnoise(x * 0.035 + 9, z * 0.035) * 2 - 1);
  const village = Math.exp(-(((x + 6) / 26) ** 2 + ((z + 42) / 22) ** 2));
  let h = -11 + 12.5 * THREE.MathUtils.smoothstep(-z, 20, 64) * Math.exp(-(((x + 6) / 40) ** 2)) + (fb(x * 0.06, z * 0.06) - 0.45) * 7 * (1 - village * 0.85) + Math.max(0, (r - 48) / 40) ** 1.4 * 15 * ridge * (0.5 + fb(x * 0.05, z * 0.05));
  h += Math.exp(-((r / 7) ** 2)) * 5 * (0.6 + 0.8 * fb(x * 0.4, z * 0.4));
  return h + Math.sin(x * 2.1 + fb(x * 0.3, z * 0.3) * 9) * 0.05;
}

type Col = [number, number, number];
/** Paints a geometry with a colour and a glow so everything static shares one draw call. */
function paint(g: THREE.BufferGeometry, c: Col, glow = 0, m?: THREE.Matrix4) {
  let q = g.index ? g.toNonIndexed() : g; q = q.clone(); if (m) q.applyMatrix4(m); q.computeVertexNormals();
  const n = q.attributes.position.count, col = new Float32Array(n * 3), gl = new Float32Array(n).fill(glow); for (let i = 0; i < n; i++) col.set(c, i * 3);
  const out = new THREE.BufferGeometry(); out.setAttribute("position", q.attributes.position); out.setAttribute("normal", q.attributes.normal); out.setAttribute("color", new THREE.BufferAttribute(col, 3)); out.setAttribute("glow", new THREE.BufferAttribute(gl, 1)); return out;
}
const M = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s: number | Col = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
const boxG = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const AMBER: Col = [1, 0.42, 0.09];

function house(parts: THREE.BufferGeometry[], x: number, z: number, ry: number, w: number, d: number, h: number) {
  const base = M(x, ground(x, z) - 0.4, z, ry, (rnd() - 0.5) * 0.13, (rnd() - 0.5) * 0.13), at = (m: THREE.Matrix4) => base.clone().multiply(m);
  const s = 0.16 + rnd() * 0.12, wall: Col = [s, s * 0.95, s * 0.82], roof: Col = [0.09, 0.075, 0.08];
  parts.push(paint(boxG(w, h + 2.4, d), wall, 0, at(M(0, h / 2 - 1.2, 0))));
  const rh = w * 0.55, sh = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.25, 0), new THREE.Vector2(w / 2 + 0.25, 0), new THREE.Vector2(0, rh)]);
  parts.push(paint(new THREE.ExtrudeGeometry(sh, { depth: d + 0.5, bevelEnabled: false }), roof, 0, at(M(0, h, -d / 2 - 0.25))));
  parts.push(paint(boxG(0.5, 1.6, 0.5), wall, 0, at(M(w * 0.25, h + rh * 0.8, d * 0.2))));
  const on = rnd() < 0.72;
  for (const side of [-1, 1]) for (let i = 0; i < 2; i++) for (let f = 0; f < Math.floor(h / 2.2); f++) {
    const g = on && rnd() < 0.62 ? 1.1 : 0; parts.push(paint(boxG(0.62, 0.85, 0.06), g ? AMBER : [0.02, 0.03, 0.04], g, at(M((i - 0.5) * w * 0.48, 1.3 + f * 2.1, side * (d / 2 + 0.02)))));
    const g2 = on && rnd() < 0.5 ? 1.0 : 0; parts.push(paint(boxG(0.06, 0.85, 0.62), g2 ? AMBER : [0.02, 0.03, 0.04], g2, at(M(side * (w / 2 + 0.02), 1.3 + f * 2.1, (i - 0.5) * d * 0.5))));
  }
}

function staticSea() {
  reseed(303); const parts: THREE.BufferGeometry[] = [];
  // ground: polar grid, dense near the tower
  const nr = 90, na = 180, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nr; i++) for (let j = 0; j < na; j++) { const r = 2 + 128 * (i / nr) ** 1.7, a = (j / na) * 6.28318, x = r * Math.cos(a), z = r * Math.sin(a); pos.push(x, ground(x, z), z); }
  for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) { const a = i * na + j, b = i * na + ((j + 1) % na), c = a + na, d = b + na; idx.push(a, b, c, b, d, c); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); tg.setIndex(idx); tg.computeVertexNormals();
  const t2 = tg.toNonIndexed(), n = t2.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const x = t2.attributes.position.getX(i), z = t2.attributes.position.getZ(i), k = 0.75 + fb(x * 0.2, z * 0.2) * 0.6; col.set([0.30 * k, 0.27 * k, 0.21 * k], i * 3); }
  t2.setAttribute("color", new THREE.BufferAttribute(col, 3)); t2.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(n), 1)); parts.push(t2);
  // the tower below us
  const tower: Col = [0.55, 0.52, 0.46], red: Col = [0.38, 0.06, 0.045];
  for (let i = 0; i < 5; i++) { const y0 = -0.6 - i * 2.4, r0 = 5.1 + i * 0.28; parts.push(paint(new THREE.CylinderGeometry(r0, r0 + 0.28, 2.4, 48, 1, true), i % 2 ? red : tower, 0, M(0, y0 - 1.2, 0))); }
  parts.push(paint(new THREE.CylinderGeometry(6.75, 6.4, 0.22, 64), [0.05, 0.07, 0.07], 0, M(0, -0.12, 0)), paint(new THREE.CylinderGeometry(6.3, 5.1, 0.6, 64, 1, true), tower, 0, M(0, -0.5, 0)));
  for (const y of [0.3, 0.55]) parts.push(paint(new THREE.TorusGeometry(6.62, 0.022, 6, 96), [0.06, 0.09, 0.08], 0, M(0, y, 0, 0, Math.PI / 2)));
  for (let i = 0; i < 48; i++) { const a = (i / 48) * 6.2832; parts.push(paint(boxG(0.035, 0.6, 0.035), [0.06, 0.09, 0.08], 0, M(6.62 * Math.cos(a), 0.28, 6.62 * Math.sin(a), -a))); }
  // rocks
  for (let i = 0; i < 150; i++) {
    const a = rnd() * 6.283, r = 11 + rnd() * 75, x = r * Math.cos(a), z = r * Math.sin(a); if (Math.hypot((x + 6) / 22, (z + 40) / 15) < 1) continue;
    const s = 0.5 + rnd() ** 4 * (r > 28 ? 9 : 3), g = new THREE.IcosahedronGeometry(1, s > 2 ? 3 : 1), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const q = 0.7 + 0.65 * fb(p.getX(k) * 1.4 + i * 3 + 20, p.getY(k) * 1.4 + p.getZ(k) * 1.7 + 20); p.setXYZ(k, p.getX(k) * q, p.getY(k) * q, p.getZ(k) * q); }
    const c = 0.14 + rnd() * 0.1; parts.push(paint(g, [c, c * 0.95, c * 0.9], 0, M(x, ground(x, z), z, rnd() * 6, 0, 0, [s, s * (0.7 + rnd() * 1.2), s])));
  }
  // the drowned village
  for (let i = 0; i < 40; i++) {
    const t = (i % 20) / 20, row = i < 20 ? 0 : -15, side = i % 2 ? 1 : -1, x = -30 + t * 50 + (rnd() - 0.5) * 2, z = -37 - Math.sin(t * 5) * 6 + (side * (4.6 + rnd()) ) + row;
    house(parts, x, z, Math.cos(t * 5) * 0.5 + (rnd() - 0.5) * 0.25, 3.2 + rnd() * 1.4, 4 + rnd() * 2, rnd() < 0.55 ? 4.6 : 2.7);
  }
  for (let i = 0; i < 12; i++) { const t = i / 12, x = -29 + t * 50, z = -37 - Math.sin(t * 5) * 6, y = ground(x, z); parts.push(paint(new THREE.CylinderGeometry(0.05, 0.08, 3.4, 6), [0.05, 0.06, 0.06], 0, M(x, y + 1.7, z, 0, 0, (rnd() - 0.5) * 0.2)), paint(new THREE.IcosahedronGeometry(0.15, 1), [1, 0.5, 0.14], 3.2, M(x, y + 3.5, z))); }
  { const x = 5, z = -47, b = M(x, ground(x, z) - 0.3, z, 0.35, 0.02, 0.07), at = (m: THREE.Matrix4) => b.clone().multiply(m), st: Col = [0.24, 0.23, 0.2]; // church
    parts.push(paint(boxG(5, 5.5, 9), st, 0, at(M(0, 2.7, 0))), paint(boxG(3.4, 10, 3.4), st, 0, at(M(0, 5, 5.6))), paint(new THREE.ConeGeometry(2.5, 7.5, 4), [0.08, 0.1, 0.1], 0, at(M(0, 13.7, 5.6, Math.PI / 4))));
    const sh = new THREE.Shape([new THREE.Vector2(-2.8, 0), new THREE.Vector2(2.8, 0), new THREE.Vector2(0, 3)]); parts.push(paint(new THREE.ExtrudeGeometry(sh, { depth: 9, bevelEnabled: false }), [0.08, 0.08, 0.09], 0, at(M(0, 5.4, -4.5))));
    parts.push(paint(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 24), [1, 0.5, 0.16], 0.9, at(M(0, 7.6, 7.32, 0, Math.PI / 2)))); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) parts.push(paint(boxG(0.08, 2.4, 0.8), [0.5, 0.3, 0.85], 0.8, at(M(s * 2.53, 3, -2.8 + i * 2.6)))); }
  // the wreck
  { const sec = 26, ring = 13, p: number[] = [], ix: number[] = [], len = 21;
    for (let i = 0; i <= sec; i++) { const t = i / sec, w = 3.1 * Math.pow(Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI * 0.5 + (t > 0.76 ? (t - 0.76) * 5.6 : 0)), 0.8) || 0.02, sheer = 1.5 * (t * 2 - 1) ** 2; for (let j = 0; j <= ring; j++) { const a = (j / ring) * Math.PI; p.push((t - 0.5) * len, -Math.sin(a) * 2.6 + sheer, Math.cos(a) * w * (0.75 + 0.25 * Math.sin(a) ** 0.5)); } }
    for (let i = 0; i < sec; i++) { if (i === 9 || i === 10) continue; for (let j = 0; j < ring; j++) { const a = i * (ring + 1) + j; ix.push(a, a + 1, a + ring + 1, a + 1, a + ring + 2, a + ring + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); const x = -31, z = -9, b = M(x, ground(x, z) + 1.4, z, 1.0, 0.42, 0.12), at = (m: THREE.Matrix4) => b.clone().multiply(m), rust: Col = [0.25, 0.12, 0.07];
    parts.push(paint(g, rust, 0, b), paint(boxG(12, 0.15, 4.6), [0.13, 0.1, 0.07], 0, at(M(1.5, 0.1, 0))), paint(boxG(4, 2.6, 3), [0.2, 0.19, 0.17], 0, at(M(5, 1.4, 0))), paint(new THREE.CylinderGeometry(0.12, 0.2, 11, 8), rust, 0, at(M(-2, 5, 0, 0, 0, 0.12))), paint(new THREE.CylinderGeometry(0.08, 0.1, 6, 6), rust, 0, at(M(-0.4, 5.5, 0, 0, 0, -0.9))));
    for (let i = 0; i < 3; i++) parts.push(paint(boxG(0.08, 0.6, 0.7), [0.35, 1, 0.75], 0.7, at(M(2.97, 1.9, -1 + i)))); }
  // the other rooms of the hotel
  for (const [x, z, r] of [[27, -22, 3.4], [37, -31, 4.2], [42, -14, 3], [31, 12, 3.6], [-26, 26, 4]] as const) {
    const y = ground(x, z) + r * 0.9; for (let k = 0; k < 6; k++) for (let j = 0; j < 14; j++) { const a0 = (j / 14) * 6.2832, glowW = (hash(k * 3 + x, j * 7) > 0.35 ? 0.75 : 0.18) * (k < 4 ? 1 : 0.2); parts.push(paint(new THREE.SphereGeometry(r, 3, 2, a0 + 0.025, 0.40, 0.25 + k * 0.23, 0.2), k % 2 ? [1, 0.62, 0.3] : [0.95, 0.7, 0.42], glowW, M(x, y, z))); }
    parts.push(paint(new THREE.SphereGeometry(r * 0.985, 28, 14), [0.08, 0.12, 0.13], 0, M(x, y, z)), paint(new THREE.CylinderGeometry(r * 1.05, r * 1.12, 0.6, 28), [0.12, 0.15, 0.15], 0, M(x, y - r * 0.15, z)));
    for (let j = 0; j < 4; j++) { const a = j * 1.57 + 0.7; parts.push(paint(new THREE.CylinderGeometry(0.2, 0.3, r * 1.6, 8), [0.1, 0.12, 0.12], 0, M(x + Math.cos(a) * r * 0.75, y - r * 0.9, z + Math.sin(a) * r * 0.75))); }
  }
  for (const [a, b] of [[[27, -22], [37, -31]], [[37, -31], [42, -14]], [[27, -22], [5, -5]]] as [number, number][][]) {
    const y = (q: number[]) => ground(q[0], q[1]) + 1.2, A = new THREE.Vector3(a[0], y(a), a[1]), B2 = new THREE.Vector3(b[0], y(b), b[1]), l = A.distanceTo(B2), cv = new THREE.LineCurve3(A, B2);
    parts.push(paint(new THREE.TubeGeometry(cv, 1, 0.8, 14), [0.13, 0.17, 0.17]));
    for (let i = 1; i < l / 2.2; i++) { const p = cv.getPoint((i * 2.2) / l); parts.push(paint(new THREE.IcosahedronGeometry(0.17, 1), [1, 0.5, 0.16], 2.4, M(p.x, p.y + 0.8, p.z)), paint(new THREE.CylinderGeometry(0.12, 0.2, 4, 6), [0.1, 0.12, 0.12], 0, M(p.x, p.y - 2.4, p.z))); }
  }
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(g, oceanMat({
    vert: `attribute vec3 color;attribute float glow;varying vec3 vP,vN,vC;varying float vG;void main(){vP=position;vN=normal;vC=color;vG=glow;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    frag: `varying vec3 vP,vN,vC;varying float vG;void main(){vec3 N=normalize(vN);if(!gl_FrontFacing)N=-N;float n=vn(vP.xz*1.7+vP.y*1.3)*.6+vn(vP.xz*7.+vP.y*5.)*.4;vec3 a=vC*(.6+.75*n);
      vec3 c=vG>0.?vC*vG*(.75+.25*sin(uTime*.6+vP.x*3.))*(1.-.8*uFlash):lit(a,N,vP);gl_FragColor=vec4(veil(c,vP),1.);}`, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false; return mesh;
}

function instanced(g: THREE.BufferGeometry, count: number, attrs: Record<string, [number, (i: number) => number[]]>, mat: THREE.Material) {
  const ig = new THREE.InstancedBufferGeometry(); ig.index = g.index; for (const k in g.attributes) ig.setAttribute(k, g.attributes[k]); ig.instanceCount = count;
  for (const k in attrs) { const [n, f] = attrs[k], a = new Float32Array(count * n); for (let i = 0; i < count; i++) a.set(f(i), i * n); ig.setAttribute(k, new THREE.InstancedBufferAttribute(a, n)); }
  const m = new THREE.Mesh(ig, mat); m.frustumCulled = false; return m;
}

export function buildOcean() {
  const root = new THREE.Group(); root.add(staticSea());
  const sky = new THREE.Mesh(new THREE.SphereGeometry(170, 32, 20), oceanMat({
    vert: `varying vec3 vP;void main(){vP=position+cameraPosition;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    frag: `varying vec3 vP;void main(){vec3 D=normalize(vP-cameraPosition);float a=atan(D.z,D.x);float ray=vn(vec2(a*9.+uTime*.03,3.))*vn(vec2(a*23.-uTime*.05,8.));
      gl_FragColor=vec4(water(D)*(1.+.9*ray*smoothstep(.0,.7,D.y))+scatter(cameraPosition,D,1e3),1.);}`, side: THREE.BackSide, depthWrite: false,
  })); sky.renderOrder = -10; sky.frustumCulled = false; root.add(sky);

  reseed(88);
  const spot = (r0: number, r1: number) => { const a = rnd() * 6.283, r = r0 + (r1 - r0) * Math.sqrt(rnd()); return [r * Math.cos(a), r * Math.sin(a)]; };
  // kelp, tall enough to reach the windows
  const kg = new THREE.PlaneGeometry(1, 1, 2, 72); kg.translate(0, 0.5, 0);
  const kelpAt = Array.from({ length: 210 }, () => { let p: number[]; do p = spot(17, 46); while (Math.abs(Math.atan2(p[0], -p[1])) < 0.55 || Math.hypot(p[0] + 31, p[1] + 9) < 9); return [p[0], ground(p[0], p[1]) - 0.3, p[1], rnd()]; });
  root.add(instanced(kg, 210, { aP: [4, (i) => kelpAt[i]] }, oceanMat({
    vert: `attribute vec4 aP;varying vec3 vP,vN;varying vec2 vU;void main(){vU=uv;float t=uv.y;float H=11.+aP.w*14.;float a=aP.w*40.;float leaf=.07+.30*pow(abs(sin(t*H*1.3+a)),.8)*(1.-t*.55);
      vec2 d=vec2(cos(a+t*5.),sin(a+t*5.));float sw=t*t*(1.6+aP.w);vec3 p=aP.xyz+vec3(0.,t*H,0.)+vec3(d.x,0.,d.y)*position.x*leaf*2.;p.x+=sin(uTime*.45+aP.x*.2+t*3.)*sw;p.z+=cos(uTime*.37+aP.z*.2+t*2.4)*sw;
      p.y+=abs(position.x)*leaf*.5;vN=vec3(-d.y,.25,d.x);vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    frag: `varying vec3 vP,vN;varying vec2 vU;void main(){vec3 N=normalize(vN);if(dot(N,cameraPosition-vP)<0.)N=-N;vec3 a=mix(vec3(.16,.17,.04),vec3(.35,.29,.07),vU.y)*(.7+.5*abs(vU.x-.5)*2.);vec3 c=lit(a,N,vP)+a*WARM*beamAt(vP)*1.5;gl_FragColor=vec4(veil(c,vP),1.);}`, side: THREE.DoubleSide,
  })));

  // glowing garden
  const sg = new THREE.CylinderGeometry(0.35, 1, 1, 5, 6, true); sg.translate(0, 0.5, 0);
  const tip = new THREE.IcosahedronGeometry(1, 1); tip.translate(0, 0, 0);
  const kind = (g: THREE.BufferGeometry, k: number) => { const q = g.index ? g.toNonIndexed() : g; q.setAttribute("k", new THREE.BufferAttribute(new Float32Array(q.attributes.position.count).fill(k), 1)); return q; };
  const gg = mergeGeometries([kind(sg, 0), kind(tip, 1)])!; const NC = 1500; const clusters = Array.from({ length: 95 }, () => [...spot(8, 58), rnd()]);
  const gp = Array.from({ length: NC }, () => { const c = clusters[Math.floor(rnd() * 95)], x = c[0] + (rnd() - 0.5) * 3.4, z = c[1] + (rnd() - 0.5) * 3.4; return [x, ground(x, z) - 0.05, z, c[2]]; });
  root.add(instanced(gg, NC, { aP: [4, (i) => gp[i]], aS: [2, () => [0.35 + rnd() * rnd() * 2.2, rnd()]] }, oceanMat({
    vert: `attribute vec4 aP;attribute vec2 aS;attribute float k;varying vec3 vP,vN;varying float vK,vH,vS;void main(){float H=aS.x;float t=k>.5?1.:position.y;vec3 p=k>.5?position*(.05+.05*H)+vec3(0.,H,0.):vec3(position.x*.035,position.y*H,position.z*.035);
      float s=t*t*H*.28;p.x+=sin(uTime*.7+aP.x+aS.y*6.)*s+(aS.y-.5)*t*H*.7;p.z+=cos(uTime*.6+aP.z)*s;vP=p+aP.xyz;vN=normal;vK=k;vH=aP.w;vS=aS.y;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    frag: `varying vec3 vP,vN;varying float vK,vH,vS;void main(){vec3 g=vH<.45?vec3(.08,.85,1.):vH<.7?vec3(.55,.22,1.):vH<.88?vec3(.15,1.,.5):vec3(1.,.28,.5);float p=.55+.45*sin(uTime*1.1+vS*6.+vP.x*.4);
      vec3 c=vK>.5?g*(.25+uGlow*2.4*p)*(1.-uScare*.9):lit(vec3(.2,.14,.18),normalize(vN),vP)+g*uGlow*.12;gl_FragColor=vec4(veil(c,vP),1.);}`,
  })));

  // fish: three shoals circling the light
  const f = new THREE.SphereGeometry(1, 10, 6); f.scale(0.2, 0.075, 0.028); const tail = new THREE.BufferGeometry(); tail.setAttribute("position", new THREE.Float32BufferAttribute([-0.16, 0, 0, -0.3, 0.09, 0, -0.26, 0, 0, -0.16, 0, 0, -0.26, 0, 0, -0.3, -0.09, 0], 3)); tail.computeVertexNormals();
  const fg0 = f.toNonIndexed(); fg0.deleteAttribute("uv"); const fg = mergeGeometries([fg0, tail])!;
  root.add(instanced(fg, 330, { aS: [4, () => [rnd(), rnd(), rnd(), rnd()]], aK: [1, (i) => [i % 3]] }, oceanMat({
    vert: `attribute vec4 aS;attribute float aK;varying vec3 vP,vN;varying float vY,vK;void main(){float dir=aK==1.?-1.:1.;float sp=(.11+.02*aK)*dir;float ph=aK*2.3+(aS.x-.5)*(1.1+.4*aK);float a=ph+uTime*sp+sin(uTime*.3+aS.y*6.)*.05;
      float R=8.6+aK*3.2+(aS.y-.5)*5.+sin(uTime*.21+aK*2.)*1.2+uScare*(26.+aS.z*20.);float y=1.6+aK*.7-1.*step(1.5,aK)*3.+(aS.z-.5)*4.0*(1.-pow(abs(aS.x-.5)*2.,2.)*.7)+sin(uTime*.5+aK*2.+a*2.)*.7;vec3 c=vec3(cos(a)*R,y,sin(a)*R);
      vec3 T=vec3(-sin(a),.12*cos(uTime*.5+a*2.),cos(a))*dir;if(uScare>.02)T=normalize(mix(T,vec3(cos(a),0.,sin(a)),min(1.,uScare*4.)*.8));T=normalize(T);vec3 S=normalize(cross(T,vec3(0,1,0)));vec3 U=cross(S,T);
      vec3 p=position*(.42+aS.w*.42)*(aK==2.?2.1:1.);p.z+=sin(uTime*(9.+aS.w*4.)+position.x*14.+aS.y*20.)*.05*smoothstep(.12,-.3,position.x);vY=position.y/.075;vK=aK;vN=normalize(T*normal.x+U*normal.y+S*normal.z);vP=c+T*p.x+U*p.y+S*p.z;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    frag: `varying vec3 vP,vN;varying float vY,vK;void main(){vec3 N=normalize(vN);if(!gl_FrontFacing)N=-N;vec3 a=vK<.5?mix(vec3(.34,.40,.42),vec3(.03,.06,.09),smoothstep(-.1,.5,vY)):vK<1.5?mix(vec3(.9,.55,.2),vec3(.5,.13,.05),smoothstep(-.2,.6,vY)):vec3(.45,.55,.6);
      vec3 V=normalize(cameraPosition-vP);float s=pow(max(dot(reflect(-V,N),normalize(LAMP-vP)),0.),12.);vec3 c=min(lit(a,N,vP)*1.3,vec3(.8,.7,.5))+WARM*s*uRoom*.3+vec3(.1,.9,1.)*uGlow*.42*smoothstep(.10,.0,abs(vY+.1))*(vK==0.?1.:.25);gl_FragColor=vec4(veil(c,vP),1.);}`, side: THREE.DoubleSide,
  })));

  // jellyfish
  const prof: THREE.Vector2[] = []; for (let i = 0; i <= 14; i++) { const t = i / 14; prof.push(new THREE.Vector2(Math.sin(t * 1.75) * 1.0, Math.cos(t * 1.75) * 0.8)); }
  const bell = kind(new THREE.LatheGeometry(prof, 28), 0), arms: THREE.BufferGeometry[] = [bell];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, inner = i % 3 === 0, q = new THREE.PlaneGeometry(inner ? 0.34 : 0.05, inner ? 2.6 : 4.4, 1, 22); q.translate(0, inner ? -1.3 : -2.2, 0); q.rotateY(a); q.translate(Math.cos(a) * (inner ? 0.2 : 0.86), -0.1, Math.sin(a) * (inner ? 0.2 : 0.86)); arms.push(kind(q, inner ? 2 : 1)); }
  root.add(instanced(mergeGeometries(arms)!, 26, { aS: [4, () => [rnd(), rnd(), rnd(), rnd()]] }, oceanMat({
    vert: `attribute vec4 aS;attribute float k;varying vec3 vP,vN;varying float vK,vH,vD;varying vec2 vU;void main(){float ph=uTime*(1.3+aS.w*.6)+aS.x*20.;float b=.5+.5*sin(ph);vec3 p=position;float sz=.35+aS.z*aS.z*1.1;
      if(k<.5){float e=smoothstep(.7,-.2,p.y);p.xz*=1.-.28*b*e;p.y+=b*.10;}else{float d=-p.y;p.xz*=1.-.22*sin(ph-d*.9)*.6;p.x+=sin(uTime*.9+d*1.6+aS.y*9.)*d*.10;p.z+=cos(uTime*.8+d*1.3+aS.x*9.)*d*.10;}
      float a=aS.x*6.283+uTime*.012*(aS.y-.3);float R=8.6+aS.y*20.+uScare*9.;float y=mod(aS.w*26.+uTime*.16+sin(ph-1.)*.02,26.)-11.;vD=clamp(-position.y/3.,0.,1.);vK=k;vH=aS.z;vU=uv;vN=normal;vP=p*sz+vec3(cos(a)*R,y,sin(a)*R);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    frag: `varying vec3 vP,vN;varying float vK,vH,vD;varying vec2 vU;void main(){vec3 V=normalize(cameraPosition-vP);float d=distance(cameraPosition,vP);float f=pow(1.-abs(dot(normalize(vN),V)),1.8);vec3 g=vH<.4?vec3(.2,.75,1.):vH<.75?vec3(.75,.35,1.):vec3(1.,.5,.35);
      float rib=.6+.4*pow(abs(sin(vU.x*50.26)),6.);float a=vK<.5?(.10+f*.9)*rib:(1.-vD)*(vK>1.5?.35:.5);float w=(.22+uGlow*.9)*(1.-uScare*.7)+beamAt(vP)*1.4;gl_FragColor=vec4(g*a*w*exp(-d*.03),1.);}`, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  })));

  // marine snow, bright where the beam passes
  const N = 3600, sp = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) sp[i] = rnd(); const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  const snow = new THREE.Points(pg, oceanMat({
    vert: `varying float vA;varying vec3 vC;void main(){vec3 p=position*vec3(44.,24.,44.);p+=vec3(sin(uTime*.1+position.y*30.)*.8,-uTime*.12,cos(uTime*.13+position.x*30.)*.8);p=mod(p,vec3(44.,24.,44.))-vec3(22.,9.,22.);float r=length(p.xz);vec4 v=viewMatrix*vec4(p,1.);float s=.5+fract(position.x*91.);
      gl_Position=projectionMatrix*v;gl_PointSize=r<6.3?0.:clamp(s*26./-v.z,1.,5.);float b=beamAt(p);vA=smoothstep(22.,15.,r)*(.35+s*.4);vC=vec3(.10,.24,.28)+WARM*b*3.+vec3(.0,.35,.45)*uGlow*step(.86,fract(position.z*57.))*(.6+.6*sin(uTime*2.+position.x*90.));}`,
    frag: `varying float vA;varying vec3 vC;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vC*vA*smoothstep(.5,.1,d),1.);}`, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  })); snow.frustumCulled = false; root.add(snow);

  // a whale that goes by every couple of minutes
  const wg = new THREE.SphereGeometry(1, 40, 24), wp = wg.attributes.position;
  for (let i = 0; i < wp.count; i++) { const x = wp.getX(i), t = (x + 1) / 2, k = t < 0.62 ? Math.pow(t / 0.62, 1.2) * 0.95 + 0.07 : 1; wp.setXYZ(i, x * 8, wp.getY(i) * 1.75 * k * (wp.getY(i) < 0 ? 1.1 : 0.85), wp.getZ(i) * 1.7 * k); }
  const flat = (pts: number[][]) => { const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))); const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false }); g.rotateX(Math.PI / 2); return g; };
  const fluke = flat([[-7.2, 0], [-8.1, 1.4], [-9.4, 2.7], [-9.1, 1.2], [-8.7, 0], [-9.1, -1.2], [-9.4, -2.7], [-8.1, -1.4]]), fin = (s: number) => { const g = flat([[3.6, 0], [2.4, 0], [0.4, 4], [1.2, 4.1]]); if (s < 0) g.scale(1, 1, -1); g.rotateX(s * 0.45); g.translate(0, -0.9, s * 1.1); return g; };
  const wm = mergeGeometries([paint(wg, [0.17, 0.2, 0.22]), paint(fluke, [0.15, 0.18, 0.2]), paint(fin(1), [0.3, 0.33, 0.34]), paint(fin(-1), [0.3, 0.33, 0.34])])!;
  const whale = new THREE.Mesh(wm, oceanMat({
    vert: `attribute vec3 color;varying vec3 vP,vN,vC,vL;void main(){vec3 p=position;float b=smoothstep(3.,-9.,p.x);p.y+=sin(uTime*.9+p.x*.22)*b*b*1.5;vL=position;vC=color;vec4 w=modelMatrix*vec4(p,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`,
    frag: `varying vec3 vP,vN,vC,vL;void main(){float g=smoothstep(-.2,-.9,vL.y)*step(0.,vL.x)*(.75+.25*sin(vL.z*26.));vec3 a=mix(vC,vec3(.5,.52,.5),g)*(.75+.5*vn(vL.xz*3.+vL.y*2.));gl_FragColor=vec4(veil(lit(a,normalize(vN),vP)*1.5,vP),1.);}`, side: THREE.DoubleSide,
  })); whale.frustumCulled = false; root.add(whale);
  const update = (t: number) => { const T = 100, k = ((t + 78) % T) / T, a = -0.5 - k * Math.PI * 2, r = 22 + 40 * Math.abs(k - 0.5) * 2; whale.position.set(Math.cos(a) * r, 5 + Math.sin(k * 6.28) * 3, Math.sin(a) * r); whale.rotation.set(0, -a + Math.PI / 2, 0.06 * Math.sin(t * 0.3)); whale.visible = oceanUniforms.uScare.value < 0.02; };
  return { root, update };
}
