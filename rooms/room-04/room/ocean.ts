import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LAMP_Y, NOISE, SEA, U, mulberry, seaMaterial } from "./shared";

const rnd = mulberry(1911);
const between = (a: number, b: number) => a + (b - a) * rnd();

/* A small value noise in JS, used to shape the sea floor and to stand things on it. */
const lattice = Array.from({ length: 4096 }, () => rnd());
const at = (x: number, y: number) => lattice[((x & 63) << 6) | (y & 63)];
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
export function floorHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  const dunes = noise(x * 0.06 + 9, z * 0.06 + 4) * 3.2 + noise(x * 0.17, z * 0.17) * 0.9 + noise(x * 0.6, z * 0.6) * 0.14;
  const ridge = Math.max(0, r - 62) * 0.32 * noise(x * 0.035 + 30, z * 0.035 + 7) ** 1.4;
  return -5.6 + dunes + ridge;
}

const SAND = `
  float rip=sin(vP.x*3.1+vP.z*5.3+fbm(vP.xz*.35)*11.)*.5+.5; float q=fbm(vP.xz*1.7);
  alb=mix(vec3(.23,.21,.18),vec3(.42,.38,.31),q)*(.78+.3*rip);
  float e=.05; float n0=fbm(vP.xz*2.3);
  N=normalize(N+vec3(n0-fbm((vP.xz+vec2(e,0.))*2.3),0.,n0-fbm((vP.xz+vec2(0.,e))*2.3))*5.+vec3(.12,0.,.2)*(rip-.5));
  spec=.03;`;

function seabed() {
  const geo = new THREE.RingGeometry(4, 190, 180, 110);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), z = p.getY(i);
    const r = Math.hypot(x, z), k = 4 + 186 * Math.max(0, (r - 4) / 186) ** 1.9; // finer near the tower
    x *= k / r; z *= k / r;
    p.setXYZ(i, x, floorHeight(x, z), z);
  }
  geo.index!.array.reverse();
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, seaMaterial({ fragment: SAND }));
}

function lumpy(detail: number, seed: number, squash: number) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.62 + 0.75 * noise(v.x * 1.7 + seed, v.y * 1.7 + v.z * 2.1 + seed);
    p.setXYZ(i, v.x * k, v.y * k * squash, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

function scatter(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, place: (m: THREE.Object3D, i: number) => void) {
  const mesh = new THREE.InstancedMesh(geo, mat, n), o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.setScalar(1);
    place(o, i); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
  }
  mesh.frustumCulled = false;
  return mesh;
}

const ROCK = `
  float m=fbm3(vP*1.6); alb=mix(vec3(.10,.11,.12),vec3(.27,.24,.21),m); N=normalize(N+(vec3(vn3(vP*5.),vn3(vP*5.+9.),vn3(vP*5.+21.))-.5)*.9);
  alb=mix(alb,vec3(.36,.15,.10),smoothstep(.62,.7,fbm3(vP*.9+4.))*.6); spec=.12;`;

function rocks() {
  const mat = seaMaterial({ fragment: ROCK });
  const g = new THREE.Group();
  for (let k = 0; k < 3; k++)
    g.add(scatter(lumpy(3, k * 11, 0.75), mat, 70, (o) => {
      const a = rnd() * 6.283, r = 9 + 75 * rnd() ** 1.3, s = between(0.25, 1.1) * (rnd() < 0.15 ? 3.2 : 1);
      o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      o.position.y = floorHeight(o.position.x, o.position.z) + s * 0.15;
      o.rotation.y = rnd() * 6; o.scale.setScalar(s);
    }));
  return g;
}

/** Sea whips: thin stalks that sway, with lights at their tips once the lamp is out. */
function whips() {
  const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector3(Math.sin(i * 0.5) * 0.05 * i, i * 0.3, 0));
  const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.028, 5);
  const tip = new THREE.SphereGeometry(0.075, 8, 6).translate(pts[8].x, pts[8].y, 0);
  const mat = seaMaterial({
    common: "varying float vT;",
    vertex: `vT=step(.99,p.y/2.4)*step(.03,length(p-vec3(${pts[8].x.toFixed(3)},p.y,0.))+.02); float sway=p.y*p.y*.045;
      p.x+=sin(uTime*.7+vI*40.)*sway+uPush*p.y*.1; p.z+=cos(uTime*.55+vI*23.)*sway;`,
    fragment: `alb=mix(vec3(.45,.12,.10),vec3(.50,.35,.16),vI); float tp=smoothstep(2.25,2.38,vO.y);
      glow=mix(vec3(.05,.9,.75),vec3(.25,.35,1.),step(.55,vI))*tp*uBio*(1.1+.9*sin(uTime*(.8+vI)+vI*60.));`,
  });
  return scatter(mergeGeometries([tube, tip])!, mat, 420, (o) => {
    const patch = Math.floor(rnd() * 15), a = patch * 2.4 + between(-0.13, 0.13), r = 9.5 + ((patch * 37) % 30) + between(-2, 2);
    o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    o.position.y = floorHeight(o.position.x, o.position.z) - 0.05;
    o.rotation.y = rnd() * 6; o.scale.setScalar(between(0.4, 1.35));
  });
}

/** The steamer the light failed to save. */
function wreck() {
  const g = new THREE.Group(), hull: THREE.BufferGeometry[] = [], ribs: THREE.BufferGeometry[] = [];
  const L = 34, half = (t: number) => 4.1 * Math.min(1, Math.sin(Math.min(1, t * 1.9) * Math.PI / 2) ** 0.8) * (t > 0.8 ? 1 - ((t - 0.8) / 0.2) ** 2 * 0.55 : 1);
  const section = (t: number, s: number) => { // s: -1 keel..1 rail
    const w = half(t), y = s * 6.4, k = Math.min(1, (s * 1.35)) ** 1;
    return [w * Math.pow(Math.max(0, Math.min(1, k)), 0.45) + 0.05, y + Math.max(0, 0.25 - t) * 5 * s] as const;
  };
  for (const [t0, t1, dx, tilt, yaw] of [[0, 0.52, 0, 0.16, 0], [0.56, 1, 3.5, -0.3, 0.32]]) {
    const parts: THREE.BufferGeometry[] = [], rib: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const n = 40, m = 14, pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
        const t = t0 + (t1 - t0) * (i / n), s = j / m, [w, y] = section(t, s);
        pos.push((t - 0.5) * L, y, side * w); uv.push(t * L, y);
        if (i < n && j < m) { const a = i * (m + 1) + j, b = a + m + 1; side > 0 ? idx.push(a, b, a + 1, b, b + 1, a + 1) : idx.push(a, a + 1, b, b, a + 1, b + 1); }
      }
      const h = new THREE.BufferGeometry();
      h.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); h.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); h.setIndex(idx); h.computeVertexNormals();
      parts.push(h);
      for (let t = t0 + 0.02; t < t1; t += 0.033) {
        const curve = new THREE.CatmullRomCurve3([0, 0.05, 0.15, 0.35, 0.6, 1.04].map((s) => { const [w, y] = section(t, s); return new THREE.Vector3((t - 0.5) * L, y, side * (w - 0.12)); }));
        rib.push(new THREE.TubeGeometry(curve, 10, 0.11, 5));
      }
      const rail = new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, i) => { const t = t0 + (t1 - t0) * i / 11, [w, y] = section(t, 1); return new THREE.Vector3((t - 0.5) * L, y + 0.1, side * w); }));
      rib.push(new THREE.TubeGeometry(rail, 30, 0.13, 5));
    }
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt * 0.9, yaw, tilt)).setPosition(dx, tilt < 0 ? -0.4 : 0, dx * 0.6);
    parts.forEach((h) => hull.push(h.applyMatrix4(m))); rib.forEach((h) => ribs.push(h.applyMatrix4(m)));
    if (t0 === 0) {
      ribs.push(new THREE.CylinderGeometry(0.16, 0.3, 13, 8).translate(-6, 11, 0).applyMatrix4(m));
      ribs.push(new THREE.CylinderGeometry(0.08, 0.1, 7, 6).rotateX(Math.PI / 2).translate(-6, 14.5, 0).applyMatrix4(m));
      ribs.push(new THREE.CylinderGeometry(1.1, 1.2, 4.5, 20, 1, true).translate(-0.6, 8.4, 0).applyMatrix4(m));
      ribs.push(new THREE.BoxGeometry(5, 2.4, 4.4).translate(-1.6, 6.8, 0).applyMatrix4(m));
    }
  }
  const rust = `float ru=fbm(vUv*vec2(.7,1.4)); alb=mix(vec3(.09,.09,.09),vec3(.34,.15,.07),ru); alb*=.7+.5*fbm(vUv*vec2(.6,6.)); N=normalize(N+(vec3(vn3(vP*3.),vn3(vP*3.+5.),vn3(vP*3.+8.))-.5)*.5); spec=.2;`;
  g.add(new THREE.Mesh(mergeGeometries(hull)!, seaMaterial({ side: THREE.DoubleSide, fragment: `float hole=fbm(vUv*vec2(.42,.6)+3.); if(hole>.60||(hole>.5&&vUv.y>4.6)) discard; ${rust}
    vec2 ph=vec2(mod(vUv.x,1.7)-.85,vUv.y-4.6); float port=1.-smoothstep(.2,.24,length(ph)); alb=mix(alb,vec3(.01),port); glow=vec3(1.,.42,.12)*port*step(.86,hash(vec2(floor(vUv.x/1.7),3.)))*.5*(.7+.3*sin(uTime*3.));` })));
  g.add(new THREE.Mesh(mergeGeometries(ribs)!, seaMaterial({ side: THREE.DoubleSide, fragment: rust })));
  g.position.set(4, floorHeight(4, 31) - 0.7, 31); g.rotation.y = 0.42;
  return g;
}

/** A whale that came to rest beside the bath window long ago. */
function whaleFall() {
  const parts: THREE.BufferGeometry[] = [];
  const spine = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => new THREE.Vector3(i * 1.9 - 6, 2.2 - 0.03 * i * i, Math.sin(i * 0.6) * 0.6)));
  for (let i = 0; i < 34; i++) {
    const t = i / 33, p = spine.getPoint(t), s = 0.42 * (1 - t * 0.7);
    parts.push(new THREE.CylinderGeometry(s, s, 0.3, 10).rotateZ(Math.PI / 2).translate(p.x, p.y, p.z));
    parts.push(new THREE.BoxGeometry(0.12, s * 2.6, 0.1).translate(p.x, p.y + s * 1.6, p.z));
  }
  for (let i = 0; i < 13; i++) for (const s of [-1, 1]) {
    const p = spine.getPoint(0.03 + i * 0.043), k = 1.15 + 1.25 * Math.sin(Math.PI * Math.min(1, 0.28 + i / 15)), broken = (i * 7 + s) % 9 === 0 ? 0.55 : 1;
    const c = new THREE.CatmullRomCurve3([[0, 0], [0.55, 0.25], [1.0, -0.3], [1.12, -1.1], [0.85, -1.9]].slice(0, broken < 1 ? 3 : 5).map(([a, b]) => new THREE.Vector3(p.x + b * 0.25, p.y + b * k * 0.95 + 0.0, p.z + s * a * k)));
    parts.push(new THREE.TubeGeometry(c, 16, 0.09, 6));
  }
  const skull = new THREE.SphereGeometry(1, 28, 18), q = skull.attributes.position;
  for (let i = 0; i < q.count; i++) { const x = q.getX(i), y = q.getY(i), z = q.getZ(i), t = (x + 1) / 2; q.setXYZ(i, x * 2.7, y * (0.35 + t * 0.75) - (1 - t) * 0.4, z * (0.28 + t * 1.05) * (1 - 0.3 * Math.exp(-((y - 0.4) ** 2) * 12))); }
  skull.computeVertexNormals(); parts.push(skull.translate(-8.6, 1.35, 0));
  for (const s of [-1, 1]) parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-6.8, 0.6, s * 1.25), new THREE.Vector3(-9, 0.2, s * 1.5), new THREE.Vector3(-11.3, 0.35, s * 0.35)]), 14, 0.17, 7));
  const m = new THREE.Mesh(mergeGeometries(parts.map((p) => (p.index ? p : p)))!, seaMaterial({
    fragment: `float w=fbm3(vP*2.2); alb=mix(vec3(.58,.54,.44),vec3(.22,.24,.18),smoothstep(.4,.7,w)); N=normalize(N+(vec3(vn3(vP*7.),vn3(vP*7.+5.),vn3(vP*7.+8.))-.5)*.5);
      glow=vec3(.05,.55,.42)*smoothstep(.60,.72,fbm3(vP*3.1+7.))*uBio*.5;` }));
  m.position.set(-17, floorHeight(-17, 3) + 1.3, 5); m.rotation.set(0.1, 1.15, 0);
  return m;
}

const VENTS = [[21, 11], [23.4, 13.2], [19.6, 14.6]] as const;
function vents() {
  const g = new THREE.Group(), parts: THREE.BufferGeometry[] = [];
  for (const [i, [x, z]] of VENTS.entries()) {
    const h = [6.4, 4.6, 3.4][i], c = new THREE.CylinderGeometry(0.34, 1.35, h, 22, 26, true), p = c.attributes.position;
    for (let k = 0; k < p.count; k++) { const a = Math.atan2(p.getZ(k), p.getX(k)), y = p.getY(k), n = 0.7 + 0.85 * noise(a * 2 + i * 9 + 20, y * 1.4 + 20); p.setX(k, p.getX(k) * n + Math.sin(y * 0.8 + i) * 0.2); p.setZ(k, p.getZ(k) * n); }
    c.computeVertexNormals(); parts.push(c.translate(x, floorHeight(x, z) + h / 2 - 0.3, z));
  }
  g.add(new THREE.Mesh(mergeGeometries(parts)!, seaMaterial({ side: THREE.DoubleSide, fragment: `float m=fbm3(vP*2.4); alb=mix(vec3(.07,.065,.06),vec3(.35,.25,.12),m*m*1.6); N=normalize(N+(vec3(vn3(vP*6.),vn3(vP*6.+5.),vn3(vP*6.+8.))-.5)*1.1);
     float cr=smoothstep(.035,.0,abs(fbm3(vP*1.5+3.)-.5)); glow=vec3(1.6,.32,.04)*cr*(.35+.65*vUv.y)*(.75+.25*sin(uTime*2.+vP.y*3.))+vec3(2.2,.5,.08)*smoothstep(.93,1.,vUv.y);` })));
  // smoke
  const n = 420, geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), s = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const k = i % 3, [x, z] = VENTS[k]; pos.set([x + Math.sin([6.4, 4.6, 3.4][k] * 0.4 + k) * 0.2, floorHeight(x, z) + [6.4, 4.6, 3.4][k] - 0.4, z], i * 3); s.set([rnd(), rnd()], i * 2); }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("s", new THREE.BufferAttribute(s, 2));
  const smoke = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    vertexShader: `${NOISE} uniform float uTime; attribute vec2 s; varying float vL; varying vec3 vP;
      void main(){ float t=fract(s.x+uTime*.045); vL=t; vec3 p=position; p.y+=t*15.; float w=.15+t*2.6;
      p.x+=(vn(vec2(s.y*40.,uTime*.12+t*3.))-.5)*w*2.+t*t*4.; p.z+=(vn(vec2(s.y*70.+9.,uTime*.1+t*3.))-.5)*w*2.; vP=p;
      vec4 v=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v; gl_PointSize=min(400.,(26.+t*150.)*22./-v.z); }`,
    fragmentShader: `${NOISE} ${SEA} varying float vL; varying vec3 vP;
      void main(){ vec2 q=gl_PointCoord-.5; float a=smoothstep(.5,.0,length(q)); a*=a*.32*(1.-vL)*smoothstep(0.,.03,vL);
      vec3 c=mix(vec3(1.4,.35,.06),vec3(.02,.03,.035),smoothstep(0.,.10,vL))+beamLight(vP)*.12; gl_FragColor=vec4(throughWater(c,vP),a); }`,
  }));
  smoke.frustumCulled = false; g.add(smoke);
  return g;
}

/** The rest of the hotel: other rooms, far off, with their lights on. */
function neighbours() {
  const g = new THREE.Group(), domes: THREE.BufferGeometry[] = [], strings: number[] = [];
  const spots = [[-34, 40], [-46, 28], [-29, 56], [38, 48], [52, 34], [48, -30], [-44, -34], [-60, 10], [27, 63]];
  spots.forEach(([x, z], i) => {
    const y = floorHeight(x, z), r = 2.2 + (i % 3) * 0.5;
    domes.push(new THREE.SphereGeometry(r, 24, 12, 0, 6.2832, 0, 1.5708).translate(x, y + 1.6, z), new THREE.CylinderGeometry(r, r * 1.05, 2.2, 24, 1, true).translate(x, y + 0.6, z));
    const [a, b] = spots[(i + 1) % spots.length];
    if (i < 8) for (let k = 0; k <= 26; k++) { const t = k / 26, px = x + (a - x) * t, pz = z + (b - z) * t; if (Math.hypot(px, pz) > 24) strings.push(px, floorHeight(px, pz) + 1.6 + Math.abs(Math.sin(t * 15)) * 0.4, pz); }
  });
  g.add(new THREE.Mesh(mergeGeometries(domes)!, seaMaterial({ side: THREE.DoubleSide, fragment: `alb=vec3(.18,.2,.2); vec2 w=vec2(fract(vUv.x*12.),fract(vUv.y*3.)); float win=step(.16,w.x)*step(w.x,.84)*step(.22,w.y)*step(w.y,.8);
     float on=step(.34,hash(floor(vUv*vec2(12.,3.))+floor(vP.xz*.08))); glow=mix(vec3(3.4,.72,.16),vec3(.3,.9,.8),step(.8,hash(floor(vP.xz*.08))))*win*on*2.6;` })));
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.Float32BufferAttribute(strings, 3));
  g.add(new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying float d; void main(){ vec4 v=viewMatrix*vec4(position,1.); d=-v.z; gl_Position=projectionMatrix*v; gl_PointSize=clamp(330./d,2.,16.); }`,
    fragmentShader: `varying float d; void main(){ float a=smoothstep(.5,0.,length(gl_PointCoord-.5)); gl_FragColor=vec4(vec3(1.,.6,.25)*a*a*2.2*exp(-d*.022),1.); }` })));
  return g;
}

export type Jelly = { o: THREE.Object3D; r: number; a: number; y: number; v: number; s: number; ph: number };
function jellies() {
  const g = new THREE.Group(), list: Jelly[] = [];
  const bell = new THREE.SphereGeometry(1, 40, 24, 0, 6.2832, 0, 1.75);
  const strips: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) { // tentacles, and frilled arms in the middle
    const arm = i >= 12, a = i * 0.5236 * (arm ? 3 : 1), r = arm ? 0.16 : 0.86, l = arm ? 2.3 : 3.6;
    const s = new THREE.PlaneGeometry(arm ? 0.34 : 0.035, l, 1, 26); s.translate(0, -l / 2, 0).rotateY(a).translate(Math.cos(a) * r, arm ? 0.25 : 0, Math.sin(a) * r); strips.push(s);
  }
  const skirts = mergeGeometries(strips)!;
  const base = (id: THREE.IUniform, tint: THREE.IUniform, tent: boolean) => new THREE.ShaderMaterial({
    uniforms: { ...U, uId: id, uTint: tint }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime,uId; varying vec3 vN,vP,vO; varying vec2 vUv;
      void main(){ vec3 p=position; vO=p; vUv=uv; float ph=uTime*1.5+uId*7.;
      ${tent ? `float d=-p.y; float k=smoothstep(0.,1.,d); p.xz*=1.-.22*max(0.,sin(ph-d*.9))*(1.-k*.6); p.x+=sin(uTime*.9+d*1.7+uId*9.)*.14*k*d*.6; p.z+=cos(uTime*.8+d*1.4+uId*5.)*.14*k*d*.6;`
        : `float rim=1.-smoothstep(-.2,.8,p.y); float sq=sin(ph)*.5+.5; p.xz*=1.-rim*.24*sq; p.y+=rim*.13*sq; p.y*=.82; float lob=abs(sin(atan(p.z,p.x)*8.)); p.y-=lob*.05*rim;`}
      vec4 w=modelMatrix*vec4(p,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${NOISE} ${SEA} uniform float uId; uniform vec3 uTint; varying vec3 vN,vP,vO; varying vec2 vUv;
      void main(){ vec3 V=normalize(cameraPosition-vP); float f=1.-abs(dot(normalize(vN),V)); float b;
      ${tent ? `b=.35*(1.-smoothstep(1.,3.4,-vO.y))*(.6+.4*sin(-vO.y*9.-uTime*3.+uId*4.));`
        : `float a=atan(vO.z,vO.x); float rib=pow(abs(sin(a*8.)),14.)*(1.-vO.y*vO.y); b=pow(f,2.2)*1.0+.10+rib*.35+smoothstep(.12,.0,abs(vO.y+.02))*.8; b+=.5*exp(-dot(vO.xz,vO.xz)*9.)*step(0.,vO.y);`}
      float pulse=.75+.25*sin(uTime*1.5+uId*7.); vec3 c=uTint*b*pulse*(.22+uBio*1.05)+beamLight(vP)*b*.45;
      float d=length(cameraPosition-vP); gl_FragColor=vec4(c*exp(-d*vec3(.04,.022,.02)),1.); }`,
  });
  const tints = [[0.2, 0.75, 1.0], [0.95, 0.28, 0.62], [0.35, 1.0, 0.72], [0.62, 0.38, 1.0], [1.0, 0.55, 0.25]];
  for (let i = 0; i < 20; i++) {
    const o = new THREE.Object3D(), id = { value: rnd() }, tint = { value: new THREE.Color(...(tints[i % 5] as [number, number, number])) };
    o.add(new THREE.Mesh(bell, base(id, tint, false)), new THREE.Mesh(skirts, base(id, tint, true)));
    const j = { o, r: i < 8 ? between(7.8, 11) : between(12, 34), a: rnd() * 6.283, y: between(0.2, 7), v: between(0.006, 0.02) * (rnd() < 0.5 ? -1 : 1), s: i < 8 ? between(0.22, 0.5) : between(0.4, 1.5), ph: id.value };
    o.scale.setScalar(j.s); g.add(o); list.push(j);
  }
  return { g, list };
}

/** A shoal of lanternfish that circles the light, and bolts when the horn sounds. */
function shoal() {
  const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.quadraticCurveTo(-0.1, 0.24, 0.5, 0.02); s.lineTo(0.72, 0.17); s.lineTo(0.66, 0); s.lineTo(0.72, -0.17); s.lineTo(0.5, -0.02); s.quadraticCurveTo(-0.1, -0.24, -0.5, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.05, bevelSegments: 2, steps: 1 }).translate(0, 0, -0.01);
  const n = 460, seeds = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seeds.set([rnd(), rnd(), rnd(), i % 3], i * 4);
  geo.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  const mat = seaMaterial({
    common: "attribute vec4 seed; varying float vS; uniform float uFlee;", uniforms: { uFlee: { value: 0 } },
    vertex: `vS=seed.y; float g=seed.w; float sp=(g<.5?.085:g<1.5?-.06:.045); float R0=(g<.5?10.5:g<1.5?16.:24.);
      float a=uTime*sp+g*2.1+(seed.x-.5)*(1.1+uFlee*2.); float R=R0+(seed.y-.5)*3.4+sin(uTime*.4+seed.z*30.)*.5+uFlee*26.;
      float Y=(g<.5?1.8:g<1.5?4.5:1.)+(seed.z-.5)*2.6+sin(a*3.+seed.x*5.)*.8; float dir=sp>0.?1.:-1.;
      float sz=.16+.16*seed.y; p.z+=sin(uTime*(9.+uFlee*14.)+seed.x*60.+p.x*4.)*.12*(p.x+.5); p*=sz; p.x*=-1.; n.x*=-1.;
      vec3 f=normalize(vec3(-sin(a),.12*cos(a*3.),cos(a)))*dir; vec3 rt=normalize(cross(f,vec3(0,1,0))); vec3 up=cross(rt,f);
      p=vec3(cos(a)*R,Y,sin(a)*R)+f*p.x+up*p.y+rt*p.z; n=normalize(f*n.x+up*n.y+rt*n.z);`,
    fragment: `alb=mix(vec3(.55,.62,.66),vec3(.12,.18,.24),smoothstep(-.05,.12,vO.y)); spec=1.6; float dots=smoothstep(.045,.02,length(vec2(mod(vO.x+.5,.14)-.07,vO.y+.07))); glow=vec3(.15,.75,1.)*dots*(.25+uBio*2.2)*step(vO.x,.4);`.replace("vec3 f", "vec3 f"),
  });
  mat.vertexShader = mat.vertexShader.replace("mat4 im=mat4(1.);", "mat4 im=mat4(1.);").replace("im=instanceMatrix;", "im=mat4(1.);");
  mat.fragmentShader = mat.fragmentShader.replace("attribute vec4 seed;", "");
  const mesh = new THREE.InstancedMesh(geo, mat, n); mesh.frustumCulled = false;
  return { mesh, flee: mat.uniforms.uFlee };
}

/** Marine snow, falling for ever; and plankton that sparks when the lamp is out. */
function snow(n: number, glow: boolean) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = rnd() * 6.283, r = 5.6 + 34 * rnd() ** 1.5; p.set([Math.cos(a) * r, rnd() * 18, Math.sin(a) * r], i * 3); s[i] = rnd(); }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("s", new THREE.BufferAttribute(s, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...U, uPx: PX }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${NOISE} uniform float uTime,uPush,uPx; attribute float s; varying float vS,vD; varying vec3 vP;
      void main(){ vec3 p=position; vS=s; p.y=mod(p.y-uTime*(.09+.12*s),18.)-5.; float r=length(p.xz); p.x+=sin(uTime*.3+s*50.+p.y)*.25; p.z+=cos(uTime*.26+s*80.+p.y*.7)*.25;
      r=length(p.xz); p.xz*=max(1.,5.6/r); p.xz*=1.+uPush*exp(-r*.06)*.5; vP=p; vec4 v=viewMatrix*vec4(p,1.); vD=-v.z; gl_Position=projectionMatrix*v; gl_PointSize=clamp(uPx*(${glow ? ".055" : ".026"}+.03*s*s)/vD,1.,${glow ? "14." : "9."}); }`,
    fragmentShader: `${NOISE} ${SEA} varying float vS,vD; varying vec3 vP; void main(){ float a=smoothstep(.5,.05,length(gl_PointCoord-.5));
      ${glow ? `float f=pow(max(0.,sin(uTime*(.5+vS)+vS*90.)),10.); vec3 c=mix(vec3(.08,.7,1.),vec3(.2,1.,.6),vS)*f*uBio*2.4;` : `vec3 c=beamLight(vP)*.85+vec3(.02,.06,.075)*uSea;`}
      gl_FragColor=vec4(c*a*exp(-vD*.045),1.); }` }));
  m.frustumCulled = false; return m;
}
export const PX = { value: 900 };

function beams() {
  const g = new THREE.CylinderGeometry(1, 1, 1, 40, 60, true).translate(0, 0.5, 0).rotateX(Math.PI / 2); // along +z, 0..1
  const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uAng; varying vec3 vP,vN; varying float vL;
      void main(){ float l=1.02+position.z*position.z*95.; vL=l; float w=.40+l*.045,h=.42+l*.050; float a=uAng+float(gl_InstanceID)*1.5707963;
      vec3 d=vec3(cos(a),0.,sin(a)),s=vec3(-sin(a),0.,cos(a)); vec3 p=d*l+s*position.x*w+vec3(0.,${LAMP_Y.toFixed(2)}+position.y*h,0.);
      vP=p; vN=normalize(s*position.x+vec3(0.,position.y,0.)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `${NOISE} ${SEA} varying vec3 vP,vN; varying float vL; void main(){ if(!(vL>.9&&vL<99.&&dot(vP,vP)<2e4&&dot(vN,vN)<2.)) discard; /* sliver triangles at the lens interpolate to infinity */ vec3 V=normalize(cameraPosition-vP); vec3 ax=normalize(vec3(vP.x,0.,vP.z));
      vec3 Vp=V-ax*dot(V,ax); Vp/=max(length(Vp),1e-3); float f=pow(clamp(abs(dot(vN,Vp)),1e-4,1.),2.6); float dust=.62+.75*fbm3(vP*vec3(.55,.8,.55)+vec3(uTime*.09,-uTime*.13,0.));
      float fall=exp(-vL*.034)*smoothstep(.95,1.5,vL)*(vL<5.1?.34:1.); vec3 tint=mix(uLampCol*vec3(1.35,.95,.6),vec3(.25,.80,.85),smoothstep(5.,36.,vL));
      gl_FragColor=vec4(tint*uLamp*f*dust*fall*.24,1.); }` }), 4);
  m.frustumCulled = false; m.renderOrder = 5; return m;
}

function sky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(230, 24, 16), new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }`,
    fragmentShader: `${NOISE} ${SEA} varying vec3 d; void main(){ vec3 c=fogColor(normalize(d)); gl_FragColor=vec4(c+(hash(gl_FragCoord.xy)-.5)*.0015,1.); }` }));
  m.renderOrder = -10; m.frustumCulled = false; return m;
}

export function createOcean() {
  const group = new THREE.Group(), j = jellies(), f = shoal();
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(5.35, 6.1, 9, 48, 6, true).translate(0, -4.65, 0), seaMaterial({ fragment: `float br=step(.08,fract(vUv.y*14.))*step(.03,fract(vUv.x*40.+.5*floor(vUv.y*14.))); alb=mix(vec3(.1),mix(vec3(.45,.42,.37),vec3(.33,.05,.04),step(.5,fract(vUv.y*1.5))),br)*(.5+.7*fbm(vUv*vec2(40.,12.)));` }));
  group.add(sky(), seabed(), rocks(), whips(), wreck(), whaleFall(), vents(), neighbours(), tower, f.mesh, j.g, snow(3600, false), snow(1100, true), beams());
  return {
    group,
    flee: f.flee,
    update(dt: number, t: number) {
      for (const q of j.list) {
        q.a += q.v * dt * (1 + f.flee.value * 8);
        const r = q.r + f.flee.value * 14, beat = Math.sin(t * 1.5 + q.ph * 7);
        q.o.position.set(Math.cos(q.a) * r, q.y + Math.sin(t * 0.17 + q.ph * 20) * 1.1 + beat * 0.07 * q.s, Math.sin(q.a) * r);
        q.o.rotation.set(Math.sin(t * 0.2 + q.ph * 9) * 0.25, q.ph * 6, Math.cos(t * 0.23 + q.ph * 5) * 0.25);
      }
    },
  };
}
