import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { canvasTexture, clockFace, painting, parquet, rnd, rug, sign, softDot, wallpaper } from "./textures";

export type Action = "switch" | "button" | "ledger" | "clock" | "gramophone" | "champagne" | "door";
export interface Floater {
  obj: THREE.Object3D;
  lift: number;
  tilt: number;
  phase: number;
  base: THREE.Vector3;
  rot: THREE.Euler;
}
export interface Obstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });

export function buildRoom() {
  const group = new THREE.Group();
  const floaters: Floater[] = [];
  const obstacles: Obstacle[] = [];

  const brass = std(0xd8a95a, { metalness: 0.95, roughness: 0.28 });
  const walnut = std(0x3b2014, { roughness: 0.45 });
  const linen = std(0xf1e9dc, { roughness: 0.95 });
  const velvet = std(0x7a1f2e, { roughness: 0.9 });
  const teal = std(0x1c555a, { roughness: 0.9 });
  const marble = std(0xffffff, {
    roughness: 0.2,
    map: canvasTexture(256, 256, (g) => {
      g.fillStyle = "#23272c";
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 26; i++) {
        g.strokeStyle = `rgba(225,215,200,${0.08 + rnd() * 0.3})`;
        g.lineWidth = rnd() * 1.6;
        g.beginPath();
        let x = rnd() * 256;
        let y = rnd() * 256;
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) g.lineTo((x += rnd() * 60 - 20), (y += rnd() * 60 - 30));
        g.stroke();
      }
    }),
  });

  function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group, shadow = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D, s?: boolean) =>
    mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, p, s);
  const soft = (w: number, h: number, d: number, r: number, mat: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D) =>
    mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat, x, y, z, p);
  const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D, seg = 20) =>
    mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, p);
  const ball = (r: number, mat: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D) =>
    mesh(new THREE.SphereGeometry(r, 20, 14), mat, x, y, z, p);
  const lathe = (pts: [number, number][], mat: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D) =>
    mesh(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 28), mat, x, y, z, p);

  /** A movable piece: its own group, standing at (x, 0, z). */
  function piece(x: number, z: number, lift: number, tilt = 0.12, y = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    group.add(g);
    if (lift) floaters.push({ obj: g, lift, tilt, phase: floaters.length * 1.7, base: g.position.clone(), rot: g.rotation.clone() });
    return g;
  }
  const block = (x0: number, x1: number, z0: number, z1: number) => obstacles.push({ x0, x1, z0, z1 });
  const action = (o: THREE.Object3D, a: Action, label: string) => (o.userData = { action: a, label });

  /* ---------- shell ---------- */
  const floorMat = std(0xffffff, { map: parquet(), roughness: 0.38 });
  box(10.3, 0.3, 8.3, floorMat, 0, -0.15, 0, group, false);

  const paper = wallpaper();
  const wallMat = (w: number, h: number) => {
    const t = paper.clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(w / 1.3, h / 1.3);
    return std(0xffffff, { map: t, roughness: 0.85 });
  };
  const H = 3.8;
  const wall = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    box(w, h, d, wallMat(Math.max(w, d), h), x, y, z);
  // north wall with the balcony doorway (x -1.2..1.2)
  wall(3.95, H, 0.2, -3.175, H / 2, -4.1);
  wall(3.95, H, 0.2, 3.175, H / 2, -4.1);
  wall(2.4, H - 2.8, 0.2, 0, 2.8 + (H - 2.8) / 2, -4.1);
  // east wall with the arched window (z -1.6..1.6, y 0.8..3.0)
  wall(0.2, H, 2.5, 5.1, H / 2, -2.85);
  wall(0.2, H, 2.5, 5.1, H / 2, 2.85);
  wall(0.2, 0.8, 3.2, 5.1, 0.4, 0);
  wall(0.2, H - 3.0, 3.2, 5.1, 3.0 + (H - 3.0) / 2, 0);
  wall(0.2, H, 8.4, -5.1, H / 2, 0);
  wall(10, H, 0.2, 0, H / 2, 4.1);

  // wainscot, skirting and cornice in walnut and brass
  const trim = (len: number, x: number, z: number, alongX: boolean) => {
    const s = (h: number, t: number, mat: THREE.Material, y: number) =>
      box(alongX ? len : t, h, alongX ? t : len, mat, x, y, z, group, false);
    s(0.22, 0.05, walnut, 0.11);
    s(0.04, 0.04, brass, 0.75);
    s(0.16, 0.08, walnut, H - 0.08);
    s(0.03, 0.1, brass, H - 0.18);
  };
  trim(3.8, -3.1, -3.99, true);
  trim(3.8, 3.1, -3.99, true);
  trim(10, 0, 3.99, true);
  trim(8, -4.99, 0, false);
  trim(2.3, 4.99, -2.85, false);
  trim(2.3, 4.99, 2.85, false);

  /* ---------- ceiling: two leaves that can open to the sky ---------- */
  const ceilMat = std(0x141a33, { roughness: 1 });
  const stars = canvasTexture(512, 800, (g) => {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = "#c9ffe9";
      g.beginPath();
      g.arc(rnd() * 512, rnd() * 800, rnd() * 1.6 + 0.4, 0, 7);
      g.fill();
    }
    g.strokeStyle = "rgba(160,255,220,.45)";
    let x = 60, y = 90;
    for (let i = 0; i < 22; i++) {
      const nx = Math.min(490, Math.max(20, x + rnd() * 160 - 70));
      const ny = i % 7 === 0 ? rnd() * 760 : Math.min(780, Math.max(20, y + rnd() * 110 - 40));
      if (i % 7) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
      }
      g.fillStyle = "#e8fff6";
      g.beginPath();
      g.arc(nx, ny, 3.5, 0, 7);
      g.fill();
      x = nx;
      y = ny;
    }
  });
  // glow-in-the-dark constellations, visible only with the lights off
  const glow = new THREE.MeshBasicMaterial({ map: stars, transparent: true, opacity: 0, depthWrite: false });
  const leaves = [-1, 1].map((side) => {
    const leaf = new THREE.Group();
    box(5.25, 0.14, 8.4, ceilMat, side * 2.625, H + 0.07, 0, leaf, false);
    const s = mesh(new THREE.PlaneGeometry(5, 8), glow, side * 2.5, H - 0.012, 0, leaf, false);
    s.rotation.x = Math.PI / 2;
    box(0.06, 0.05, 8.2, brass, side * 0.04, H - 0.02, 0, leaf, false);
    group.add(leaf);
    return { obj: leaf, side };
  });

  /* ---------- chandelier ---------- */
  const chandelier = new THREE.Group();
  group.add(chandelier);
  const bulb = std(0xfff0cf, { emissive: 0xffc774, emissiveIntensity: 1.5 });
  cyl(0.015, 0.015, 0.7, brass, 0, 3.45, 0, chandelier);
  for (const [r, y] of [[0.75, 3.05], [0.42, 2.9]]) {
    const ring = mesh(new THREE.TorusGeometry(r, 0.025, 10, 48), brass, 0, y, 0, chandelier, false);
    ring.rotation.x = Math.PI / 2;
    const n = r > 0.5 ? 12 : 7;
    const glass = std(0xdff4ff, { roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.7 });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      mesh(new THREE.SphereGeometry(0.05, 10, 8), bulb, x, y + 0.09, z, chandelier, false);
      mesh(new THREE.OctahedronGeometry(0.05), glass, x, y - 0.14, z, chandelier, false).scale.y = 2;
    }
  }

  /* ---------- rug ---------- */
  const rugPiece = piece(0, -0.3, 0.55, 0.05);
  const rugMesh = mesh(new THREE.PlaneGeometry(4.2, 3.4), std(0xffffff, { map: rug(), roughness: 1, side: THREE.DoubleSide }), 0, 0.008, 0, rugPiece, false);
  rugMesh.rotation.x = -Math.PI / 2;

  /* ---------- bed, along the west wall ---------- */
  const bed = piece(-3.75, -1.9, 0.9, 0.06);
  soft(2.5, 0.35, 2.3, 0.08, walnut, 0, 0.3, 0, bed);
  soft(2.35, 0.3, 2.15, 0.14, linen, 0.02, 0.6, 0, bed);
  soft(1.55, 0.14, 2.28, 0.07, velvet, 0.45, 0.76, 0, bed);
  soft(0.4, 0.06, 2.34, 0.03, std(0xd8a95a, { roughness: 0.6 }), 0.9, 0.84, 0, bed);
  soft(0.18, 1.6, 2.5, 0.09, teal, -1.18, 0.95, 0, bed);
  for (let i = -5; i <= 5; i++) box(0.02, 1.35, 0.02, brass, -1.08, 0.98, i * 0.21, bed, false);
  for (const z of [-0.55, 0.55]) {
    const pillow = piece(-4.55, -1.9 + z, 1.9, 0.5);
    soft(0.45, 0.22, 0.8, 0.11, linen, 0, 0.86, 0, pillow).rotation.z = -0.25;
  }
  block(-5, -2.45, -3.1, -0.7);

  // nightstand and lamp
  const stand = piece(-4.6, -3.55, 1.4, 0.3);
  soft(0.65, 0.55, 0.6, 0.03, walnut, 0, 0.3, 0, stand);
  ball(0.03, brass, 0.34, 0.38, 0, stand);
  lathe([[0.12, 0], [0.14, 0.03], [0.03, 0.08], [0.09, 0.2], [0.02, 0.36], [0.02, 0.45]], brass, 0, 0.57, 0, stand);
  const shade = std(0xf6d9a0, { emissive: 0xffb65c, emissiveIntensity: 1.2, side: THREE.DoubleSide });
  mesh(new THREE.CylinderGeometry(0.13, 0.23, 0.26, 24, 1, true), shade, 0, 1.1, 0, stand, false);
  block(-5, -4.2, -4, -3.15);

  /* ---------- fireplace, west wall ---------- */
  const fz = 1.55;
  box(0.45, 0.14, 2.1, marble, -4.75, 1.42, fz);
  box(0.35, 1.35, 0.35, marble, -4.82, 0.68, fz - 0.78);
  box(0.35, 1.35, 0.35, marble, -4.82, 0.68, fz + 0.78);
  box(0.35, 0.3, 1.2, marble, -4.82, 1.2, fz);
  box(0.05, 1.05, 1.22, std(0x0b0807), -4.97, 0.53, fz, group, false);
  box(0.6, 0.06, 2.1, marble, -4.7, 0.03, fz);
  for (const [dz, rz] of [[-0.2, 0.35], [0.2, -0.35], [0, 0]]) {
    const log = cyl(0.08, 0.09, 0.75, std(0x2b180d), -4.8, 0.14 + (dz ? 0 : 0.11), fz + dz);
    log.rotation.set(Math.PI / 2 + rz * 0.2, 0, 0);
    log.rotation.y = rz;
  }
  const fireUniforms = { uTime: { value: 0 } };
  const flameMat = new THREE.ShaderMaterial({
    uniforms: fireUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main(){ vec2 q = vec2(vUv.x*5.0, vUv.y*3.2 - uTime*2.4);
        float f = n(q)*0.65 + n(q*2.3)*0.35;
        float shape = (1.0 - abs(vUv.x-0.5)*2.0) * (1.0 - vUv.y);
        float a = smoothstep(0.12, 0.55, shape*f*1.9);
        gl_FragColor = vec4(mix(vec3(1.0,0.22,0.02), vec3(1.0,0.85,0.35), smoothstep(0.3,0.8,shape*f*1.6)), a); }`,
  });
  for (const [dx, s] of [[-4.82, 1], [-4.74, 0.7]]) {
    const f = mesh(new THREE.PlaneGeometry(0.95 * s, 0.85 * s), flameMat, dx, 0.14 + 0.42 * s, fz, group, false);
    f.rotation.y = Math.PI / 2;
    f.castShadow = f.receiveShadow = false;
  }
  const art = mesh(new THREE.PlaneGeometry(1.55, 0.97), new THREE.MeshStandardMaterial({ map: painting(), roughness: 0.6 }), -4.975, 2.3, fz, group, false);
  art.rotation.y = Math.PI / 2;
  box(0.04, 1.09, 1.67, brass, -4.998, 2.3, fz, group, false);
  for (const dz of [-0.75, 0.75]) {
    cyl(0.02, 0.05, 0.22, brass, -4.75, 1.6, fz + dz);
    cyl(0.018, 0.018, 0.16, linen, -4.75, 1.79, fz + dz);
    mesh(new THREE.SphereGeometry(0.022, 8, 8), bulb, -4.75, 1.9, fz + dz, group, false).scale.y = 1.8;
  }
  block(-5, -4.35, 0.4, 2.7);

  /* ---------- grandfather clock ---------- */
  const clock = new THREE.Group();
  clock.position.set(-2.35, 0, -3.75);
  group.add(clock);
  soft(0.75, 0.3, 0.45, 0.03, walnut, 0, 0.15, 0, clock);
  soft(0.52, 1.45, 0.34, 0.03, walnut, 0, 1.0, 0, clock);
  soft(0.72, 0.72, 0.42, 0.04, walnut, 0, 2.08, 0, clock);
  const crown = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 24, 1, false, -Math.PI / 2, Math.PI), walnut, 0, 2.43, 0, clock);
  crown.rotation.x = -Math.PI / 2;
  ball(0.05, brass, 0, 2.84, 0, clock);
  const faceTex = canvasTexture(256, 256, (g) => clockFace(g, 256, -90));
  mesh(new THREE.CircleGeometry(0.29, 40), new THREE.MeshStandardMaterial({ map: faceTex, emissive: 0xffffff, emissiveMap: faceTex, emissiveIntensity: 0.35 }), 0, 2.1, 0.216, clock, false);
  mesh(new THREE.TorusGeometry(0.3, 0.022, 8, 40), brass, 0, 2.1, 0.215, clock, false);
  box(0.34, 0.95, 0.01, std(0x0d0806, { roughness: 0.1 }), 0, 1.05, 0.172, clock, false);
  const pendulum = new THREE.Group();
  pendulum.position.set(0, 1.5, 0.19);
  clock.add(pendulum);
  box(0.015, 0.68, 0.008, brass, 0, -0.34, 0, pendulum, false);
  cyl(0.09, 0.09, 0.02, brass, 0, -0.7, 0, pendulum).rotation.x = Math.PI / 2;
  action(clock, "clock", "Wind the clock back to hear midnight again");
  block(-2.8, -1.9, -4, -3.4);

  /* ---------- balcony doors ---------- */
  const glassMat = new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.05, depthWrite: false }); // unlit: no hot spots
  const doors = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * 1.2, 0, -4.1);
    group.add(hinge);
    const cx = -side * 0.6;
    for (const y of [0.07, 0.9, 2.74]) box(1.19, y === 0.07 ? 0.14 : 0.07, 0.07, walnut, cx, y, 0, hinge);
    for (const x of [-0.56, 0, 0.56]) box(x === 0 ? 0.03 : 0.08, 2.76, x === 0 ? 0.04 : 0.07, walnut, cx + x, 1.39, 0, hinge);
    mesh(new THREE.PlaneGeometry(1.12, 2.65), glassMat, cx, 1.4, 0, hinge, false).castShadow = false;
    box(0.03, 0.22, 0.14, brass, -side * 1.1, 1.15, 0, hinge);
    action(hinge, "door", "Balcony doors");
    return { hinge, side };
  });
  box(2.6, 0.12, 0.26, brass, 0, 2.86, -4.1, group, false);

  /* ---------- curtains ---------- */
  function curtain(x: number, z: number, alongX: boolean, width = 0.7) {
    const g = new THREE.PlaneGeometry(width, 3.25, 28, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / width) * Math.PI * 9) * 0.06);
    g.computeVertexNormals();
    const c = mesh(g, std(0x6e1b2a, { side: THREE.DoubleSide, roughness: 0.95 }), x, 1.65, z);
    if (!alongX) c.rotation.y = Math.PI / 2;
  }
  curtain(-1.55, -3.88, true);
  curtain(1.55, -3.88, true, 0.6);
  curtain(4.88, -1.95, false);
  curtain(4.88, 1.95, false);

  /* ---------- window and window seat ---------- */
  for (const z of [-1.6, -0.53, 0.53, 1.6]) box(0.12, 2.2, 0.06, walnut, 5.06, 1.9, z);
  for (const y of [0.8, 2.35, 3.0]) box(0.12, 0.06, 3.26, walnut, 5.06, y, 0);
  const arch = mesh(new THREE.TorusGeometry(1.5, 0.035, 8, 48, Math.PI), brass, 4.98, 2.35, 0, group, false);
  arch.rotation.y = -Math.PI / 2;
  arch.scale.y = 0.42;
  const pane = mesh(new THREE.PlaneGeometry(3.2, 2.2), glassMat, 5.08, 1.9, 0, group, false);
  pane.rotation.y = -Math.PI / 2;
  pane.castShadow = false;
  soft(0.6, 0.45, 3.1, 0.03, walnut, 4.68, 0.23, 0);
  soft(0.6, 0.16, 3.05, 0.07, teal, 4.68, 0.53, 0);
  for (const z of [-1.2, 1.2]) soft(0.18, 0.42, 0.45, 0.09, std(0xd8a95a), 4.82, 0.82, z).rotation.x = 0.12;
  block(4.3, 5, -1.65, 1.65);

  /* ---------- armchair, champagne table ---------- */
  const chair = piece(2.9, 0.9, 1.3, 0.25);
  chair.rotation.y = -0.9;
  floaters[floaters.length - 1].rot.copy(chair.rotation);
  soft(0.9, 0.28, 0.85, 0.12, velvet, 0, 0.38, 0, chair);
  soft(0.9, 0.85, 0.24, 0.12, velvet, 0, 0.82, 0.37, chair).rotation.x = 0.1;
  for (const x of [-0.45, 0.45]) soft(0.2, 0.34, 0.85, 0.09, velvet, x, 0.62, 0, chair);
  for (const x of [-0.36, 0.36]) for (const z of [-0.33, 0.33]) cyl(0.03, 0.02, 0.24, brass, x, 0.12, z, chair);
  block(2.35, 3.45, 0.4, 1.45);

  const table = piece(3.35, -0.35, 1.7, 0.18);
  cyl(0.42, 0.42, 0.04, marble, 0, 0.66, 0, table, 32);
  cyl(0.025, 0.025, 0.66, brass, 0, 0.33, 0, table);
  cyl(0.26, 0.28, 0.03, brass, 0, 0.02, 0, table);
  const champagne = new THREE.Group();
  table.add(champagne);
  const silver = std(0xdfe4ea, { metalness: 0.95, roughness: 0.18 });
  lathe([[0, 0], [0.09, 0], [0.13, 0.22], [0.14, 0.24]], silver, -0.08, 0.68, -0.05, champagne);
  const bottle = lathe([[0, 0], [0.055, 0], [0.056, 0.2], [0.018, 0.3], [0.02, 0.38], [0, 0.39]], std(0x173d26, { roughness: 0.1, metalness: 0.3 }), -0.08, 0.76, -0.05, champagne);
  bottle.rotation.z = 0.22;
  cyl(0.021, 0.021, 0.08, brass, -0.155, 1.11, -0.05, champagne);
  const crystal = std(0xfdf3cf, { transparent: true, opacity: 0.45, roughness: 0.02, metalness: 0.5, side: THREE.DoubleSide });
  for (const [x, z] of [[0.18, 0.12], [0.22, -0.14]])
    lathe([[0.05, 0], [0.008, 0.008], [0.006, 0.11], [0.035, 0.14], [0.045, 0.24]], crystal, x, 0.68, z, champagne);
  action(table, "champagne", "Raise a toast");
  block(2.95, 3.8, -0.8, 0.1);

  /* ---------- the red button ---------- */
  const pedestal = new THREE.Group();
  pedestal.position.set(2.15, 0, -2.3);
  group.add(pedestal);
  lathe([[0, 0], [0.34, 0], [0.34, 0.06], [0.17, 0.14], [0.13, 0.85], [0.25, 0.94], [0.25, 1.0], [0, 1.0]], marble, 0, 0, 0, pedestal);
  cyl(0.2, 0.22, 0.06, brass, 0, 1.03, 0, pedestal, 32);
  const redMat = std(0xe01020, { emissive: 0xff1020, emissiveIntensity: 0.7, roughness: 0.25 });
  const button = new THREE.Group();
  pedestal.add(button);
  cyl(0.12, 0.13, 0.07, redMat, 0, 1.095, 0, button, 32);
  ball(0.12, redMat, 0, 1.125, 0, button).scale.y = 0.35;
  const dome = mesh(new THREE.SphereGeometry(0.21, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), glassMat, 0, 1.06, 0, pedestal, false);
  dome.scale.y = 1.15;
  dome.castShadow = false;
  const plaque = mesh(new THREE.PlaneGeometry(0.42, 0.14), new THREE.MeshStandardMaterial({ map: sign(["DO NOT PRESS", "(the whale is sleeping)"]), roughness: 0.4 }), 0, 0.72, 0.19, pedestal, false);
  plaque.rotation.x = -0.05;
  action(pedestal, "button", "Press the red button");
  block(1.75, 2.55, -2.7, -1.9);

  /* ---------- light switch beside the balcony doors ---------- */
  const lightSwitch = new THREE.Group();
  lightSwitch.position.set(2.15, 1.35, -3.985);
  group.add(lightSwitch);
  soft(0.2, 0.3, 0.03, 0.012, brass, 0, 0, 0, lightSwitch);
  const rocker = soft(0.075, 0.13, 0.04, 0.012, std(0xf6efe0, { emissive: 0xffd28a, emissiveIntensity: 0.25 }), 0, 0, 0.025, lightSwitch);
  // a generous invisible target, so the switch is easy to hit
  mesh(new THREE.BoxGeometry(0.34, 0.44, 0.08), new THREE.MeshBasicMaterial({ visible: false }), 0, 0, 0.03, lightSwitch, false);
  action(lightSwitch, "switch", "Light switch (L)");

  /* ---------- writing desk with the guest ledger ---------- */
  const desk = piece(3.9, 3.0, 1.1, 0.14);
  soft(1.7, 0.07, 0.8, 0.02, walnut, 0, 0.82, 0, desk);
  for (const x of [-0.76, 0.76]) for (const z of [-0.32, 0.32]) cyl(0.035, 0.022, 0.8, walnut, x, 0.4, z, desk);
  const ledger = new THREE.Group();
  ledger.position.set(0, 0.86, -0.05);
  desk.add(ledger);
  soft(0.78, 0.05, 0.52, 0.015, velvet, 0, 0, 0, ledger);
  const pageTex = canvasTexture(512, 340, (g) => {
    g.fillStyle = "#f4ead2";
    g.fillRect(0, 0, 512, 340);
    g.fillStyle = "#3a2615";
    g.textAlign = "center";
    g.font = "bold 34px Georgia, serif";
    g.fillText("Guest Ledger", 128, 60);
    g.font = "italic 22px Georgia, serif";
    g.fillText("Room 71", 128, 95);
    g.fillText("click to reserve", 128, 300);
    g.strokeStyle = "rgba(60,40,20,.35)";
    for (let y = 45; y < 320; y += 28) {
      g.beginPath();
      g.moveTo(280, y);
      g.lineTo(490, y);
      g.stroke();
      if (y < 210) {
        g.beginPath();
        let x = 285;
        g.moveTo(x, y - 6);
        while (x < 420 + rnd() * 60) g.lineTo((x += 6), y - 6 - rnd() * 10);
        g.stroke();
      }
    }
    g.fillRect(255, 0, 2, 340);
  });
  const pages = mesh(new THREE.PlaneGeometry(0.72, 0.47), new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.9 }), 0, 0.028, 0, ledger, false);
  pages.rotation.set(-Math.PI / 2, 0, Math.PI);
  cyl(0.035, 0.045, 0.07, std(0x0d1330, { roughness: 0.1 }), 0.55, 0.89, 0, desk);
  const quill = mesh(new THREE.ConeGeometry(0.035, 0.45, 6), linen, 0.58, 1.1, 0, desk);
  quill.rotation.z = -0.35;
  quill.scale.z = 0.2;
  action(desk, "ledger", "Open the guest ledger: book a stay (B)");
  // banker's lamp
  cyl(0.09, 0.1, 0.03, brass, -0.62, 0.87, 0.18, desk);
  cyl(0.012, 0.012, 0.32, brass, -0.62, 1.03, 0.18, desk);
  const lampHead = cyl(0.07, 0.07, 0.3, std(0x1e6b45, { emissive: 0x1e6b45, emissiveIntensity: 0.8 }), -0.62, 1.2, 0.14, desk);
  lampHead.rotation.z = Math.PI / 2;
  block(3.0, 4.8, 2.5, 3.5);

  /* ---------- gramophone ---------- */
  const gram = piece(-3.9, 3.35, 2.1, 0.35);
  soft(0.85, 0.7, 0.6, 0.03, walnut, 0, 0.35, 0, gram);
  soft(0.6, 0.14, 0.46, 0.02, walnut, 0, 0.77, 0, gram);
  const record = new THREE.Group();
  record.position.set(-0.04, 0.86, 0);
  gram.add(record);
  cyl(0.2, 0.2, 0.015, std(0x101010, { roughness: 0.25, metalness: 0.4 }), 0, 0, 0, record, 36);
  cyl(0.065, 0.065, 0.018, velvet, 0, 0.002, 0, record);
  box(0.02, 0.003, 0.05, linen, 0.04, 0.012, 0, record);
  const horn = lathe([[0.02, 0], [0.05, 0.15], [0.1, 0.3], [0.2, 0.42], [0.34, 0.5]], std(0xd8a95a, { metalness: 0.95, roughness: 0.28, side: THREE.DoubleSide }), 0.2, 0.92, -0.08, gram);
  horn.rotation.set(-0.5, 0, -0.55);
  action(gram, "gramophone", "Gramophone: play or stop the waltz");
  block(-4.4, -3.4, 2.95, 4);

  /* ---------- the hotel room door, sofa, books, luggage ---------- */
  box(1.25, 2.6, 0.06, walnut, -1.2, 1.3, 3.98);
  for (const y of [0.75, 1.9]) box(0.85, 0.85, 0.02, std(0x4a2a1a, { roughness: 0.5 }), -1.2, y, 3.94);
  ball(0.045, brass, -0.72, 1.2, 3.92);
  const number = mesh(new THREE.PlaneGeometry(0.34, 0.17), new THREE.MeshStandardMaterial({ map: sign(["71"], "#d6aa60", "#1d130a", 256, 128) }), -1.2, 2.34, 3.93, group, false);
  number.rotation.y = Math.PI;

  const sofa = piece(1.1, 3.4, 0.8, 0.1);
  soft(1.8, 0.35, 0.75, 0.12, teal, 0, 0.35, 0, sofa);
  soft(1.8, 0.6, 0.22, 0.1, teal, 0, 0.72, 0.32, sofa);
  for (const x of [-0.9, 0.9]) soft(0.22, 0.42, 0.75, 0.1, teal, x, 0.55, 0, sofa);
  block(0.1, 2.1, 2.95, 4);

  const colors = [0x7a1f2e, 0x1c555a, 0xb58a3c, 0x25385a, 0x5a3b22];
  for (let i = 0; i < 9; i++) {
    const b = piece(-4.55 + rnd() * 0.04, 0.05, 1.3 + rnd() * 1.6, 1.2, 1.49);
    box(0.24, 0.3 + rnd() * 0.08, 0.055, std(colors[i % 5]), 0, 0.18, 1.05 + i * 0.065 - 0.05, b);
  }
  const suitcase = piece(3.9, -3.55, 2.0, 0.6);
  soft(0.85, 0.55, 0.3, 0.06, std(0x6d4527), 0, 0.3, 0, suitcase);
  for (const x of [-0.22, 0.22]) box(0.06, 0.57, 0.32, brass, x, 0.3, 0, suitcase);
  mesh(new THREE.TorusGeometry(0.09, 0.02, 8, 20, Math.PI), walnut, 0, 0.57, 0, suitcase);
  block(3.4, 4.4, -4, -3.3);

  /* ---------- balcony ---------- */
  const stone = std(0x8b93a8, { roughness: 0.9 });
  const snowMat = std(0xe9efff, { roughness: 1, emissive: 0x1a2440 });
  box(6.4, 0.3, 3.0, stone, 0, -0.17, -5.7);
  for (let i = 0; i < 80; i++) {
    const x = (rnd() - 0.5) * 6;
    const z = -4.5 - rnd() * 2.5;
    if (Math.abs(x) < 1.1 && z > -5.6) continue;
    const s = ball(0.07 + rnd() * 0.16, snowMat, x, -0.03, z);
    s.scale.y = 0.18;
    s.castShadow = false;
  }
  const rail = (len: number, x: number, z: number, alongX: boolean) => {
    box(alongX ? len : 0.14, 0.09, alongX ? 0.14 : len, brass, x, 1.08, z);
    box(alongX ? len : 0.16, 0.05, alongX ? 0.16 : len, snowMat, x, 1.15, z, group, false);
    const n = Math.round(len / 0.19);
    const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.018, 1.05, 8), brass, n + 1);
    const m = new THREE.Matrix4();
    for (let i = 0; i <= n; i++) {
      const o = -len / 2 + (i / n) * len;
      bars.setMatrixAt(i, m.makeTranslation(x + (alongX ? o : 0), 0.53, z + (alongX ? 0 : o)));
    }
    group.add(bars);
  };
  rail(6.2, 0, -7.1, true);
  rail(2.9, -3.1, -5.65, false);
  rail(2.9, 3.1, -5.65, false);
  // two chairs' worth of company: a little iron table with a lantern
  cyl(0.3, 0.3, 0.03, brass, -2.25, 0.66, -6.3);
  cyl(0.02, 0.02, 0.66, brass, -2.25, 0.33, -6.3);
  const lantern = std(0xffd690, { emissive: 0xffa640, emissiveIntensity: 2.2 });
  cyl(0.06, 0.07, 0.17, lantern, -2.25, 0.77, -6.3);
  cyl(0.01, 0.09, 0.07, brass, -2.25, 0.9, -6.3);
  block(-2.65, -1.85, -6.7, -5.9);
  // brass telescope
  const scope = cyl(0.05, 0.08, 0.75, brass, 2.3, 1.25, -6.35);
  scope.rotation.set(-1.25, -0.4, 0);
  for (let i = 0; i < 3; i++) {
    const leg = cyl(0.015, 0.015, 1.25, walnut, 2.3 + Math.sin(i * 2.1) * 0.2, 0.6, -6.35 + Math.cos(i * 2.1) * 0.2);
    leg.rotation.set(-Math.cos(i * 2.1) * 0.3, 0, Math.sin(i * 2.1) * 0.3);
  }
  block(1.95, 2.65, -6.7, -5.95);
  // the hotel continues below
  const facade = std(0x2a2238, { roughness: 1 });
  box(11, 40, 8.6, facade, 0, -20.4, 0, group, false);

  // fairy lights along the balcony rail and the window
  const fairy: number[] = [];
  const hues: number[] = [];
  const string = (a: THREE.Vector3, b: THREE.Vector3, n: number, sag: number) => {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = a.clone().lerp(b, t);
      p.y -= Math.abs(Math.sin(t * Math.PI * 5)) * sag;
      fairy.push(p.x, p.y, p.z);
      const c = new THREE.Color([0xffd27a, 0xff8a7a, 0x9ad8ff, 0xfff2c8][i % 4]);
      hues.push(c.r, c.g, c.b);
    }
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  string(V(-3.05, 1.0, -7.02), V(3.05, 1.0, -7.02), 55, 0.16);
  string(V(4.95, 3.3, -1.9), V(4.95, 3.3, 1.9), 34, 0.18);
  string(V(-4.92, 3.45, -3.8), V(-4.92, 3.45, 3.8), 60, 0.24);
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(fairy, 3));
  fg.setAttribute("color", new THREE.Float32BufferAttribute(hues, 3));
  const fairyMat = new THREE.PointsMaterial({ map: softDot(), size: 0.11, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  group.add(new THREE.Points(fg, fairyMat));

  let lastClock = NaN;
  return {
    group,
    floaters,
    obstacles,
    leaves,
    chandelier,
    doors,
    pendulum,
    record,
    button,
    rocker,
    glow,
    fireUniforms,
    bulb,
    shade,
    redMat,
    setClock(seconds: number) {
      const s = Math.floor(seconds);
      if (s === lastClock) return;
      lastClock = s;
      clockFace((faceTex.image as HTMLCanvasElement).getContext("2d")!, 256, s);
      faceTex.needsUpdate = true;
    },
  };
}
