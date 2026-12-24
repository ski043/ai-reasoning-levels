import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  framedSketch, gaugeDial, glowWriting, labelPlate, ledgerPages, noise3, rng, rugTexture,
  softDot, starChart, wallpaperTexture, woodTexture, canvasTexture,
} from "./textures";

export const PORTHOLE = { x: 0, y: 2.15, r: 1.85 };

export interface Interactive {
  id: string;
  label: string;
}

export interface Room {
  group: THREE.Group;
  interactives: THREE.Object3D[];
  colliders: { x0: number; x1: number; z0: number; z1: number }[];
  /** k = 1 lamps on, 0 lamps off. */
  setLight(k: number): void;
  update(t: number, dt: number, state: RoomState): void;
}

export interface RoomState {
  lightsOn: boolean;
  music: boolean;
  /** 0..1, how far the glass dome over the red button is open. */
  dome: number;
  /** 0..1, how far the red button is pushed in. */
  press: number;
  shake: number;
}

const WALL_H = 3;
const ARCH = 1.6;

export function buildRoom(): Room {
  const group = new THREE.Group();
  const interactives: THREE.Object3D[] = [];
  const colliders: Room["colliders"] = [];
  const lights: { light: THREE.Light; on: number; off: number }[] = [];
  const glows: { mat: THREE.MeshStandardMaterial; on: number; off: number }[] = [];
  const darkPaint: { mat: THREE.MeshBasicMaterial; opacity: number }[] = [];
  const updaters: ((t: number, dt: number, s: RoomState) => void)[] = [];
  const R = rng(1234);

  // ---------------------------------------------------------- materials
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const brass = std({ color: 0xc69a52, metalness: 0.92, roughness: 0.3 });
  const darkBrass = std({ color: 0x7a5b2e, metalness: 0.85, roughness: 0.45 });
  const iron = std({ color: 0x2c3234, metalness: 0.7, roughness: 0.55 });
  const wood = std({ map: woodTexture([92, 52, 28], 6, 31, [1, 1]), roughness: 0.42, metalness: 0.05 });
  const darkWood = std({ map: woodTexture([58, 30, 18], 10, 32, [3, 0.5]), roughness: 0.38 });
  const floorMat = std({ map: woodTexture([104, 66, 38], 12, 30, [2, 2]), roughness: 0.34, metalness: 0.08 });
  const paper = std({ color: 0xe8dcc0, roughness: 0.9 });
  const velvet = (color: number) =>
    new THREE.MeshPhysicalMaterial({ color, roughness: 0.85, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(color).multiplyScalar(2.4) });
  const lamp = (color: number, on = 2.4, off = 0.02) => {
    const mat = std({ color: 0x3a2a18, emissive: color, emissiveIntensity: on, roughness: 0.4 });
    glows.push({ mat, on, off });
    return mat;
  };

  // ---------------------------------------------------------- helpers
  const add = <T extends THREE.Object3D>(obj: T, parent: THREE.Object3D = group): T => {
    parent.add(obj);
    return obj;
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = group, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    return add(m, parent);
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D, r = 0.02) =>
    mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat, x, y, z, parent);
  const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D, seg = 24) =>
    mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  const interactive = (obj: THREE.Object3D, id: string, label: string) => {
    obj.userData.interact = { id, label } satisfies Interactive;
    interactives.push(obj);
  };
  const hitbox = (w: number, h: number, d: number, x: number, y: number, z: number, parent: THREE.Object3D = group) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    m.position.set(x, y, z);
    return add(m, parent);
  };
  const collide = (x0: number, x1: number, z0: number, z1: number) => colliders.push({ x0, x1, z0, z1 });

  // ---------------------------------------------------------- hull
  const floor = mesh(new THREE.PlaneGeometry(10, 9), floorMat, 0, 0, 0, group, false);
  floor.rotation.x = -Math.PI / 2;

  const archShape = () => {
    const s = new THREE.Shape();
    s.moveTo(-5, 0);
    s.lineTo(5, 0);
    s.lineTo(5, WALL_H);
    s.absellipse(0, WALL_H, 5, ARCH, 0, Math.PI, false, 0);
    s.lineTo(-5, 0);
    return s;
  };
  const wallpaper = std({ map: wallpaperTexture([0.62, 0.62]), roughness: 0.7, metalness: 0.1 });
  const windowShape = archShape();
  const hole = new THREE.Path();
  hole.absarc(PORTHOLE.x, PORTHOLE.y, PORTHOLE.r, 0, Math.PI * 2, true);
  windowShape.holes.push(hole);
  mesh(new THREE.ExtrudeGeometry(windowShape, { depth: 0.4, bevelEnabled: false, curveSegments: 64 }), wallpaper, 0, 0, -4.9, group, false);

  const back = mesh(new THREE.ShapeGeometry(archShape(), 48), wallpaper, 0, 0, 4.5, group, false);
  back.rotation.y = Math.PI;

  const sideMat = std({ map: wallpaperTexture([6, 2]), roughness: 0.7, metalness: 0.1 });
  for (const sx of [-1, 1]) {
    const w = mesh(new THREE.PlaneGeometry(9, WALL_H), sideMat, sx * 5, WALL_H / 2, 0, group, false);
    w.rotation.y = (-sx * Math.PI) / 2;
  }

  const vaultPatch = (a0: number, a1: number, z0: number, z1: number, inset: number) => {
    const geo = new THREE.PlaneGeometry(1, 1, 48, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5;
      const v = pos.getY(i) + 0.5;
      const a = a0 + (a1 - a0) * u;
      pos.setXYZ(i, Math.cos(a) * (5 - inset), WALL_H + Math.sin(a) * (ARCH - inset), z0 + (z1 - z0) * v);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const ceilingMat = std({ map: woodTexture([46, 48, 46], 16, 40, [1, 1]), roughness: 0.6, metalness: 0.35, side: THREE.DoubleSide });
  mesh(vaultPatch(0, Math.PI, -4.5, 4.5, 0), ceilingMat, 0, 0, 0, group, false);

  // wainscot and rails
  for (const sx of [-1, 1]) {
    box(0.08, 1, 9, darkWood, sx * 4.96, 0.5, 0);
    box(0.14, 0.07, 9, brass, sx * 4.93, 1.02, 0);
    box(0.12, 0.09, 9, brass, sx * 4.94, WALL_H, 0);
    box(2.85, 1, 0.08, darkWood, sx * 3.57, 0.5, -4.47);
    box(2.9, 0.07, 0.14, brass, sx * 3.55, 1.02, -4.45);
  }
  box(10, 1, 0.08, darkWood, 0, 0.5, 4.47);
  box(10, 0.07, 0.14, brass, 0, 1.02, 4.44);

  // brass ribs with rivets
  const rivets: THREE.Vector3[] = [];
  for (const z of [-4.42, -1.55, 1.55, 4.42]) {
    const pts: THREE.Vector3[] = [];
    for (let y = 0; y < WALL_H; y += 0.5) pts.push(new THREE.Vector3(4.93, y, z));
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      pts.push(new THREE.Vector3(Math.cos(a) * 4.93, WALL_H + Math.sin(a) * (ARCH - 0.06), z));
    }
    for (let y = WALL_H - 0.5; y >= 0; y -= 0.5) pts.push(new THREE.Vector3(-4.93, y, z));
    const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.1);
    mesh(new THREE.TubeGeometry(curve, 160, 0.085, 10), darkBrass, 0, 0, 0, group, false);
    for (let i = 1; i < 60; i++) {
      const p = curve.getPointAt(i / 60);
      const inward = new THREE.Vector3(-p.x, Math.min(0, WALL_H - p.y) * 3, 0).normalize();
      rivets.push(p.addScaledVector(inward, 0.085));
    }
  }
  // porthole frame
  const rim = mesh(new THREE.TorusGeometry(PORTHOLE.r + 0.07, 0.15, 20, 96), brass, PORTHOLE.x, PORTHOLE.y, -4.46);
  rim.castShadow = false;
  mesh(new THREE.TorusGeometry(PORTHOLE.r + 0.34, 0.05, 10, 96), darkBrass, PORTHOLE.x, PORTHOLE.y, -4.47, group, false);
  mesh(new THREE.TorusGeometry(PORTHOLE.r - 0.03, 0.06, 12, 96), darkBrass, PORTHOLE.x, PORTHOLE.y, -4.82, group, false);
  const reveal = mesh(
    new THREE.CylinderGeometry(PORTHOLE.r, PORTHOLE.r, 0.4, 96, 1, true),
    std({ color: 0x8a6a34, metalness: 0.85, roughness: 0.4, side: THREE.BackSide }),
    PORTHOLE.x, PORTHOLE.y, -4.7, group, false,
  );
  reveal.rotation.x = Math.PI / 2;
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const bolt = cyl(0.055, 0.065, 0.07, brass, PORTHOLE.x + Math.cos(a) * (PORTHOLE.r + 0.23), PORTHOLE.y + Math.sin(a) * (PORTHOLE.r + 0.23), -4.46, undefined, 6);
    bolt.rotation.x = Math.PI / 2;
    bolt.rotation.y = a;
  }
  const rivetMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.028, 8, 6), brass, rivets.length);
  const m4 = new THREE.Matrix4();
  rivets.forEach((p, i) => rivetMesh.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
  add(rivetMesh);

  // glass: a faint pair of reflections
  const glassTex = canvasTexture(512, 512, (ctx, w) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, w);
    const g = ctx.createLinearGradient(0, 0, w, w);
    g.addColorStop(0.18, "rgba(160,220,255,0)");
    g.addColorStop(0.27, "rgba(160,220,255,0.55)");
    g.addColorStop(0.36, "rgba(160,220,255,0)");
    g.addColorStop(0.4, "rgba(255,210,150,0.3)");
    g.addColorStop(0.44, "rgba(255,210,150,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
  const glassMat = new THREE.MeshBasicMaterial({ map: glassTex, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false });
  mesh(new THREE.CircleGeometry(PORTHOLE.r, 64), glassMat, PORTHOLE.x, PORTHOLE.y, -4.78, group, false);

  // ---------------------------------------------------------- rug
  const rug = mesh(new THREE.CircleGeometry(2.1, 72), std({ map: rugTexture(), roughness: 0.97 }), 0.2, 0.012, -0.5, group, false);
  rug.rotation.x = -Math.PI / 2;

  // ---------------------------------------------------------- bed
  {
    const bed = add(new THREE.Group());
    box(2.55, 0.34, 2.3, darkWood, -3.68, 0.27, 1.55, bed, 0.06);
    box(2.45, 0.24, 2.2, std({ color: 0xe9e2d2, roughness: 0.9 }), -3.68, 0.55, 1.55, bed, 0.1);
    // duvet with real folds
    const duvet = new RoundedBoxGeometry(1.85, 0.16, 2.34, 6, 0.07);
    const p = duvet.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let ny = y;
      if (y > 0) ny += noise3(x * 2.4, z * 1.6, 3) * 0.05 + noise3(x * 6, z * 5, 8) * 0.018;
      const edge = Math.max(0, Math.abs(z) - 1.04) / 0.13;
      p.setXYZ(i, x, ny - edge * edge * 0.2, z);
    }
    duvet.computeVertexNormals();
    mesh(duvet, velvet(0x14565c), -3.38, 0.72, 1.55, bed);
    box(0.34, 0.07, 2.36, velvet(0xb98a3e), -4.22, 0.79, 1.55, bed, 0.03);
    for (const z of [1.02, 2.08]) {
      const pillow = box(0.5, 0.2, 0.88, std({ color: 0xf1ead9, roughness: 0.92 }), -4.57, 0.78, z, bed, 0.1);
      pillow.rotation.z = -0.28;
    }
    const cushion = box(0.14, 0.42, 0.46, velvet(0x8e2236), -4.3, 0.95, 1.55, bed, 0.07);
    cushion.rotation.z = 0.25;
    // scalloped brass headboard
    for (let i = 1; i <= 5; i++) {
      const arc = mesh(new THREE.TorusGeometry(i * 0.22, 0.028, 8, 40, Math.PI), brass, -4.9, 0.72, 1.55, bed);
      arc.rotation.y = Math.PI / 2;
    }
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      const ray = cyl(0.014, 0.014, 0.9, brass, -4.9, 0.72 + Math.sin(a) * 0.65, 1.55 + Math.cos(a) * 0.65, bed, 8);
      ray.rotation.x = Math.PI / 2 - a;
    }
    box(0.1, 0.55, 2.4, darkWood, -4.92, 0.45, 1.55, bed);
    for (const z of [0.42, 2.68]) {
      cyl(0.05, 0.05, 0.8, brass, -2.42, 0.4, z, bed);
      mesh(new THREE.SphereGeometry(0.085, 16, 12), brass, -2.42, 0.84, z, bed);
    }
    interactive(bed, "bed", "Lie down and look up");
    collide(-5, -2.3, 0.3, 2.85);
  }

  // nightstand and pearl lamp
  {
    box(0.65, 0.62, 0.6, wood, -4.55, 0.31, 3.3, undefined, 0.04);
    mesh(new THREE.SphereGeometry(0.035, 12, 8), brass, -4.2, 0.45, 3.3);
    cyl(0.14, 0.17, 0.04, brass, -4.55, 0.64, 3.3);
    cyl(0.022, 0.022, 0.34, brass, -4.55, 0.82, 3.3);
    mesh(new THREE.SphereGeometry(0.17, 32, 20), lamp(0xffa860, 1.7, 0.015), -4.55, 1.12, 3.3, group, false);
    const l = new THREE.PointLight(0xff9a50, 5, 7, 1.8);
    l.position.set(-4.3, 1.3, 3.2);
    add(l);
    lights.push({ light: l, on: 5, off: 0 });
    collide(-5, -4.2, 2.95, 3.65);
  }

  // ---------------------------------------------------------- armchair
  {
    const chair = add(new THREE.Group());
    chair.position.set(-1.75, 0, -1.7);
    chair.rotation.y = -0.45;
    const v = velvet(0x8e2236);
    box(0.92, 0.26, 0.86, v, 0, 0.42, 0, chair, 0.12);
    box(0.78, 0.13, 0.72, v, 0, 0.59, -0.04, chair, 0.06);
    const backrest = box(0.94, 0.9, 0.24, v, 0, 0.98, 0.42, chair, 0.12);
    backrest.rotation.x = 0.16;
    for (const sx of [-1, 1]) {
      box(0.2, 0.34, 0.86, v, sx * 0.52, 0.64, 0, chair, 0.09);
      const roll = cyl(0.13, 0.13, 0.88, v, sx * 0.54, 0.83, 0, chair, 20);
      roll.rotation.x = Math.PI / 2;
      const cap = cyl(0.1, 0.1, 0.02, brass, sx * 0.54, 0.83, -0.445, chair, 20);
      cap.rotation.x = Math.PI / 2;
      for (const sz of [-1, 1]) cyl(0.045, 0.025, 0.3, darkBrass, sx * 0.44, 0.15, sz * 0.36, chair, 10);
    }
    for (let ix = -2; ix <= 2; ix++)
      for (let iy = 0; iy < 3; iy++)
        mesh(new THREE.SphereGeometry(0.022, 8, 6), brass, ix * 0.16 + (iy % 2) * 0.08 - 0.04, 0.88 + iy * 0.17, 0.29 + iy * 0.027, chair);
    interactive(chair, "chair", "Sit and watch the window");
    collide(-2.4, -1.1, -2.35, -1.05);

    // side table with a cooling cup of tea
    cyl(0.3, 0.3, 0.04, wood, -2.8, 0.66, -1.75);
    cyl(0.03, 0.03, 0.64, brass, -2.8, 0.33, -1.75);
    cyl(0.2, 0.24, 0.04, darkBrass, -2.8, 0.02, -1.75);
    const china = std({ color: 0xf2ecdf, roughness: 0.2 });
    cyl(0.12, 0.1, 0.015, china, -2.75, 0.688, -1.72);
    cyl(0.065, 0.045, 0.085, china, -2.75, 0.74, -1.72);
    const handle = mesh(new THREE.TorusGeometry(0.028, 0.009, 8, 16), china, -2.68, 0.745, -1.72);
    handle.castShadow = false;
    cyl(0.058, 0.058, 0.004, std({ color: 0x4a2408, roughness: 0.1 }), -2.75, 0.776, -1.72);
    const steamTex = softDot("rgba(255,255,255,0.7)");
    const steam = Array.from({ length: 7 }, (_, i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
      add(s);
      return { s, i };
    });
    updaters.push((t) => {
      for (const { s, i } of steam) {
        const k = (t * 0.22 + i / 7) % 1;
        s.position.set(-2.75 + Math.sin(k * 7 + i) * 0.03 * k, 0.8 + k * 0.42, -1.72);
        s.scale.setScalar(0.04 + k * 0.11);
        s.material.opacity = 0.2 * Math.sin(Math.PI * k);
      }
    });
  }

  // ---------------------------------------------------------- the red button
  {
    const ped = add(new THREE.Group());
    ped.position.set(2.25, 0, -3.45);
    ped.rotation.y = -0.4;
    cyl(0.36, 0.4, 0.08, darkBrass, 0, 0.04, 0, ped, 32);
    cyl(0.12, 0.19, 0.88, brass, 0, 0.5, 0, ped, 12);
    cyl(0.34, 0.26, 0.1, darkWood, 0, 0.99, 0, ped, 32);
    cyl(0.25, 0.25, 0.04, brass, 0, 1.055, 0, ped, 32);
    const plate = mesh(new THREE.PlaneGeometry(0.5, 0.156), std({ map: labelPlate("THE CALL", "she may answer"), roughness: 0.35, metalness: 0.4 }), 0, 0.83, 0.2, ped, false);
    plate.rotation.x = -0.1;
    const red = std({ color: 0xc8131d, roughness: 0.22, metalness: 0.15, emissive: 0xff1010, emissiveIntensity: 0.25 });
    const cap = add(new THREE.Group(), ped);
    cap.position.y = 1.075;
    cyl(0.14, 0.15, 0.07, red, 0, 0.035, 0, cap, 40);
    const top = mesh(new THREE.SphereGeometry(0.14, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, 0.07, 0, cap);
    top.scale.y = 0.4;
    mesh(new THREE.TorusGeometry(0.175, 0.022, 10, 40), darkBrass, 0, 1.08, 0, ped).rotation.x = Math.PI / 2;
    const hinge = add(new THREE.Group(), ped);
    hinge.position.set(0, 1.09, -0.22);
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfe8ff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, depthWrite: false });
    const dome = mesh(new THREE.SphereGeometry(0.22, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, 0, 0.22, hinge, false);
    mesh(new THREE.TorusGeometry(0.22, 0.012, 8, 40), brass, 0, 0, 0.22, hinge, false).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.03, 12, 8), brass, 0, 0.23, 0.22, hinge, false);
    dome.renderOrder = 3;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xff2a20, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.2 }));
    halo.position.set(0, 1.16, 0);
    halo.scale.setScalar(0.75);
    add(halo, ped);
    interactive(hitbox(0.62, 0.62, 0.62, 0, 1.15, 0, ped), "button", "Press the red button");
    updaters.push((t, _dt, s) => {
      hinge.rotation.x = -s.dome * 1.9;
      cap.position.y = 1.075 - s.press * 0.05;
      red.emissiveIntensity = 0.22 + s.press * 1.6 + (s.lightsOn ? 0 : 0.25);
      halo.material.opacity = (s.lightsOn ? 0.1 : 0.28) * (0.75 + 0.25 * Math.sin(t * 2.2)) + s.press * 0.5;
    });
    collide(1.85, 2.65, -3.85, -3.05);
  }

  // ---------------------------------------------------------- lectern with the register
  {
    const lec = add(new THREE.Group());
    lec.position.set(3.75, 0, -1.75);
    lec.rotation.y = -0.95;
    box(0.7, 0.08, 0.55, darkWood, 0, 0.04, 0, lec);
    box(0.28, 0.98, 0.22, wood, 0, 0.55, -0.03, lec, 0.04);
    const top = add(new THREE.Group(), lec);
    top.position.set(0, 1.12, 0.02);
    top.rotation.x = 0.48;
    box(1.04, 0.07, 0.72, wood, 0, 0, 0, top);
    box(1.04, 0.05, 0.04, brass, 0, 0.05, 0.36, top);
    box(0.94, 0.045, 0.6, velvet(0x1f3a2b), 0, 0.055, 0, top);
    const pages = std({ map: ledgerPages(), roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0.0 });
    const pageGeo = new THREE.PlaneGeometry(0.9, 0.56, 32, 1);
    const pp = pageGeo.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i);
      pp.setZ(i, Math.sin((Math.min(Math.abs(x), 0.45) / 0.45) * Math.PI) * 0.03);
    }
    pageGeo.computeVertexNormals();
    mesh(pageGeo, pages, 0, 0.082, 0, top, false).rotation.x = -Math.PI / 2;
    const plate = mesh(new THREE.PlaneGeometry(0.6, 0.188), std({ map: labelPlate("RESERVATIONS"), roughness: 0.35, metalness: 0.4 }), 0, 0.82, 0.095, lec, false);
    plate.renderOrder = 1;
    // banker's lamp
    cyl(0.018, 0.018, 0.34, brass, -0.4, 0.17, -0.3, top, 8);
    const shade = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.34, 20, 1, false, 0, Math.PI), std({ color: 0x0d5c3d, roughness: 0.2, emissive: 0x0c3a26, side: THREE.DoubleSide }), -0.24, 0.36, -0.29, top);
    shade.rotation.z = Math.PI / 2;
    const tube = cyl(0.022, 0.022, 0.3, lamp(0xffd28a, 1.5, 0.25), -0.24, 0.35, -0.29, top, 10);
    tube.rotation.z = Math.PI / 2;
    const l = new THREE.PointLight(0xffc06a, 0.6, 3.5, 1.8);
    l.position.set(3.35, 2.05, -1.5);
    add(l);
    lights.push({ light: l, on: 0.6, off: 0.2 });
    interactive(lec, "register", "Open the reservations book");
    collide(3.25, 4.3, -2.3, -1.2);
  }

  // ---------------------------------------------------------- writing desk, gramophone, journal
  {
    const desk = add(new THREE.Group());
    box(0.9, 0.08, 1.75, wood, 4.45, 0.82, 0.35, desk, 0.03);
    box(0.8, 0.2, 1.65, darkWood, 4.48, 0.69, 0.35, desk);
    for (const dz of [-0.78, 0.78])
      for (const dx of [-0.36, 0.36]) cyl(0.045, 0.028, 0.62, darkBrass, 4.47 + dx, 0.31, 0.35 + dz, desk, 10);
    const gramo = add(new THREE.Group());
    box(0.55, 0.2, 0.55, darkWood, 4.45, 0.96, -0.1, gramo, 0.03);
    const disc = add(new THREE.Group(), gramo);
    disc.position.set(4.45, 1.075, -0.1);
    cyl(0.23, 0.23, 0.015, std({ color: 0x0b0b0d, roughness: 0.25, metalness: 0.4 }), 0, 0, 0, disc, 40);
    cyl(0.075, 0.075, 0.018, std({ color: 0xa3271f, roughness: 0.6 }), 0, 0.002, 0, disc, 24);
    box(0.02, 0.004, 0.1, paper, 0, 0.013, 0.13, disc);
    const hornPts = [new THREE.Vector2(0.025, 0), new THREE.Vector2(0.04, 0.2), new THREE.Vector2(0.075, 0.38), new THREE.Vector2(0.15, 0.53), new THREE.Vector2(0.27, 0.63), new THREE.Vector2(0.4, 0.68)];
    const horn = mesh(new THREE.LatheGeometry(hornPts, 40), std({ color: 0xc69a52, metalness: 0.9, roughness: 0.28, side: THREE.DoubleSide }), 4.62, 1.38, -0.2, gramo);
    horn.rotation.set(-0.15, 0, 1.15);
    cyl(0.025, 0.025, 0.36, brass, 4.64, 1.22, -0.2, gramo, 10);
    interactive(gramo, "gramophone", "Wind the gramophone");
    updaters.push((_t, dt, s) => {
      if (s.music) disc.rotation.y -= dt * 8;
    });

    const journal = add(new THREE.Group());
    journal.position.set(4.3, 0.875, 0.68);
    journal.rotation.y = 0.3;
    box(0.34, 0.07, 0.44, velvet(0x3b2415), 0, 0, 0, journal, 0.015);
    box(0.33, 0.045, 0.43, paper, -0.012, 0, 0, journal, 0.005);
    box(0.34, 0.012, 0.44, velvet(0x3b2415), 0, 0.034, 0, journal, 0.004);
    box(0.14, 0.004, 0.1, brass, 0, 0.042, 0, journal);
    interactive(journal, "journal", "Read Dr. Vane's journal");
    const pen = cyl(0.008, 0.008, 0.3, darkBrass, 4.18, 0.87, 0.3, desk, 8);
    pen.rotation.set(Math.PI / 2, 0, 0.6);
    cyl(0.05, 0.06, 0.08, std({ color: 0x0b1030, roughness: 0.05, metalness: 0.3 }), 4.62, 0.9, 0.55, desk);
    collide(3.95, 5, -0.55, 1.25);
  }

  // ---------------------------------------------------------- bookshelf with curiosities
  {
    const shelf = add(new THREE.Group());
    box(0.06, 2.3, 1.7, darkWood, 4.9, 1.15, 2.85, shelf);
    for (const dz of [-0.85, 0.85]) box(0.4, 2.3, 0.07, darkWood, 4.72, 1.15, 2.85 + dz, shelf);
    const colors = [0x6d1f24, 0x1e4a45, 0x93712f, 0x2a2f55, 0x54351d, 0xcabb94, 0x3f5a2a];
    for (let row = 0; row < 5; row++) {
      const y = 0.12 + row * 0.53;
      box(0.4, 0.06, 1.7, wood, 4.72, y, 2.85, shelf);
      if (row === 4) break;
      let z = 2.07;
      while (z < 3.55) {
        const w = 0.045 + R() * 0.07;
        const h = 0.27 + R() * 0.17;
        if (R() < 0.09) {
          z += 0.2;
          continue;
        }
        const b = box(0.24, h, w, std({ color: colors[Math.floor(R() * colors.length)], roughness: 0.65 }), 4.74, y + 0.03 + h / 2, z + w / 2, shelf, 0.008);
        if (R() < 0.08) b.rotation.x = 0.12;
        box(0.004, 0.012, w * 0.8, brass, 4.618, y + 0.03 + h * 0.75, z + w / 2, shelf);
        z += w + 0.008;
      }
    }
    // nautilus shell on top
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 5;
      const r = 0.015 * Math.exp(0.17 * a);
      pts.push(new THREE.Vector3(0, Math.sin(a) * r, Math.cos(a) * r));
    }
    for (let i = 4; i <= 120; i += 3) {
      const p = pts[i];
      mesh(new THREE.SphereGeometry(p.length() * 0.42, 12, 10), std({ color: i % 6 ? 0xf0dcc0 : 0xb5623c, roughness: 0.3 }), 4.72, 2.47 + p.y, 2.5 + p.z, shelf);
    }
    cyl(0.13, 0.13, 0.015, brass, 4.72, 2.27, 3.2, shelf);
    const jar = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 24), new THREE.MeshPhysicalMaterial({ color: 0xbdf5ff, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }), 4.72, 2.43, 3.2, shelf, false);
    jar.renderOrder = 3;
    const pearlMat = std({ color: 0xdffcff, emissive: 0x58f0ff, emissiveIntensity: 1, roughness: 0.2 });
    glows.push({ mat: pearlMat, on: 0.6, off: 2.6 });
    const pearl = mesh(new THREE.SphereGeometry(0.055, 20, 14), pearlMat, 4.72, 2.4, 3.2, shelf, false);
    updaters.push((t) => (pearl.position.y = 2.42 + Math.sin(t * 1.3) * 0.035));
    interactive(shelf, "shelf", "Look at the shelf");
    collide(4.45, 5, 1.95, 3.75);
  }

  // ---------------------------------------------------------- light switch
  {
    const sw = add(new THREE.Group());
    sw.position.set(-2.85, 1.55, -4.47);
    box(0.5, 0.74, 0.07, darkWood, 0, 0, 0, sw, 0.03);
    box(0.4, 0.62, 0.03, brass, 0, 0, 0.045, sw, 0.02);
    const pivot = add(new THREE.Group(), sw);
    pivot.position.z = 0.07;
    cyl(0.028, 0.028, 0.26, iron, 0, 0.13, 0, pivot, 10);
    mesh(new THREE.SphereGeometry(0.062, 20, 14), std({ color: 0x151010, roughness: 0.2 }), 0, 0.28, 0, pivot);
    for (const sx of [-1, 1]) box(0.04, 0.12, 0.08, darkBrass, sx * 0.07, 0, 0.08, sw);
    mesh(new THREE.PlaneGeometry(0.36, 0.113), std({ map: labelPlate("LAMPS"), roughness: 0.4, metalness: 0.3 }), 0, -0.47, 0.01, sw, false);
    const pip = mesh(new THREE.SphereGeometry(0.028, 12, 8), std({ color: 0x102018, emissive: 0x39ffb0, emissiveIntensity: 2 }), 0.14, -0.24, 0.07, sw, false);
    interactive(hitbox(0.7, 1.1, 0.5, 0, 0, 0.15, sw), "switch", "Work the lamp switch");
    let lever = 0.55;
    updaters.push((t, dt, s) => {
      lever += ((s.lightsOn ? 0.55 : 2.6) - lever) * Math.min(1, dt * 16);
      pivot.rotation.x = lever;
      (pip.material as THREE.MeshStandardMaterial).emissiveIntensity = s.lightsOn ? 0.6 : 2 + Math.sin(t * 3) * 1.2;
    });
  }

  // ---------------------------------------------------------- depth gauge
  {
    const g = add(new THREE.Group());
    g.position.set(2.95, 2.3, -4.45);
    mesh(new THREE.CircleGeometry(0.42, 48), std({ map: gaugeDial(), roughness: 0.35 }), 0, 0, 0.04, g, false);
    mesh(new THREE.TorusGeometry(0.44, 0.06, 14, 56), brass, 0, 0, 0.03, g);
    const needle = add(new THREE.Group(), g);
    needle.position.z = 0.065;
    box(0.022, 0.3, 0.008, std({ color: 0x9a1515 }), 0, 0.12, 0, needle);
    mesh(new THREE.CircleGeometry(0.035, 20), brass, 0, 0, 0.008, needle, false);
    updaters.push((t, _dt, s) => {
      // 3.812 km on a 0..5 dial sweeping 270 degrees clockwise from lower left.
      const angle = Math.PI * 0.75 - (3.812 / 5) * Math.PI * 1.5;
      needle.rotation.z = angle + Math.sin(t * 0.7) * 0.012 + s.shake * Math.sin(t * 30) * 0.5;
    });
    interactive(g, "gauge", "Read the depth gauge");
  }

  // ---------------------------------------------------------- pictures
  const frame = (kind: "whale" | "chart" | "portrait", x: number, y: number, z: number, ry: number, w: number, label: string) => {
    const f = add(new THREE.Group());
    f.position.set(x, y, z);
    f.rotation.y = ry;
    const h = w * 0.75;
    box(w + 0.14, h + 0.14, 0.06, darkBrass, 0, 0, 0, f, 0.025);
    box(w + 0.05, h + 0.05, 0.03, brass, 0, 0, 0.025, f);
    mesh(new THREE.PlaneGeometry(w, h), std({ map: framedSketch(kind), roughness: 0.75 }), 0, 0, 0.042, f, false);
    interactive(f, `frame-${kind}`, label);
  };
  frame("whale", -4.93, 2.15, 1.55, Math.PI / 2, 1.35, "Study a drawing");
  frame("chart", -2.3, 2.05, 4.45, Math.PI, 1.1, "Study a chart");
  frame("portrait", 4.93, 2.15, 0.45, -Math.PI / 2, 0.85, "Look at the portrait");

  // ---------------------------------------------------------- door
  {
    const d = add(new THREE.Group());
    d.position.set(1.4, 0, 4.42);
    d.rotation.y = Math.PI;
    const s = new THREE.Shape();
    s.moveTo(-0.65, 0);
    s.lineTo(0.65, 0);
    s.lineTo(0.65, 1.85);
    s.absarc(0, 1.85, 0.65, 0, Math.PI, false);
    s.lineTo(-0.65, 0);
    mesh(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 32 }), std({ color: 0x3f5a55, metalness: 0.65, roughness: 0.45 }), 0, 0.04, -0.03, d);
    const wheel = add(new THREE.Group(), d);
    wheel.position.set(0, 1.25, 0.15);
    mesh(new THREE.TorusGeometry(0.25, 0.035, 12, 48), brass, 0, 0, 0, wheel);
    for (let i = 0; i < 3; i++) cyl(0.02, 0.02, 0.5, brass, 0, 0, 0, wheel, 8).rotation.z = (i / 3) * Math.PI;
    cyl(0.06, 0.06, 0.1, darkBrass, 0, 0, -0.02, wheel).rotation.x = Math.PI / 2;
    mesh(new THREE.PlaneGeometry(0.42, 0.131), std({ map: labelPlate("10"), roughness: 0.35, metalness: 0.45 }), 0, 1.92, 0.12, d, false);
    for (let i = 0; i < 9; i++)
      for (const sx of [-0.55, 0.55]) mesh(new THREE.SphereGeometry(0.025, 8, 6), brass, sx, 0.2 + i * 0.2, 0.1, d);
    interactive(d, "door", "Try the hatch");
  }

  // ---------------------------------------------------------- jellyfish chandelier
  {
    const j = add(new THREE.Group());
    j.position.set(0, 3.55, 0);
    cyl(0.02, 0.02, 0.85, brass, 0, 0.62, 0, j, 8);
    cyl(0.16, 0.16, 0.05, brass, 0, 1.03, 0, j);
    const bellMat = new THREE.MeshPhysicalMaterial({ color: 0xffd8ae, emissive: 0xff9c5a, emissiveIntensity: 0.55, roughness: 0.15, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    glows.push({ mat: bellMat, on: 0.55, off: 0.05 });
    const bell = mesh(new THREE.SphereGeometry(0.52, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.52), bellMat, 0, 0, 0, j, false);
    bell.scale.y = 0.72;
    mesh(new THREE.TorusGeometry(0.52, 0.018, 8, 64), brass, 0, -0.022, 0, j, false).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.14, 24, 16), lamp(0xffc27a, 1.15, 0.02), 0, 0.08, 0, j, false);
    const tentMat = lamp(0xffb070, 0.45, 0.03);
    const tentacles = Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2;
      const r = i % 2 ? 0.46 : 0.22;
      const len = 0.35 + R() * 0.4;
      const pts = Array.from({ length: 6 }, (_, k) => new THREE.Vector3(Math.sin(k * 1.7 + i) * 0.035 * (k / 3), -(k / 5) * len, Math.cos(k * 1.3 + i) * 0.035 * (k / 3)));
      const tm = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.008, 5), tentMat, Math.cos(a) * r, -0.02, Math.sin(a) * r, j, false);
      for (let k = 2; k < 6; k += 3) mesh(new THREE.SphereGeometry(0.017, 8, 6), tentMat, pts[k].x, pts[k].y, pts[k].z, tm, false);
      return tm;
    });
    updaters.push((t, _dt, s) => {
      const sway = 0.06 + s.shake * 0.35;
      tentacles.forEach((tm, i) => {
        tm.rotation.x = Math.sin(t * 0.9 + i) * sway;
        tm.rotation.z = Math.cos(t * 0.7 + i * 2) * sway;
      });
      j.rotation.z = Math.sin(t * 2.1) * s.shake * 0.08;
      bell.scale.set(1 + Math.sin(t * 1.2) * 0.012, 0.72 - Math.sin(t * 1.2) * 0.015, 1 + Math.sin(t * 1.2) * 0.012);
    });
  }

  // ---------------------------------------------------------- what only the dark shows
  const paint = (tex: THREE.Texture, geo: THREE.BufferGeometry, opacity = 1) => {
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    darkPaint.push({ mat, opacity });
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 2;
    add(m);
    return m;
  };
  paint(starChart(), vaultPatch(Math.PI * 0.8, Math.PI * 0.2, -3.6, 3.6, 0.02));
  paint(glowWriting(["Put out the lamps,", "sit where you can see her,", "and call."], "#8effe0"), new THREE.PlaneGeometry(2.6, 1.3)).position.set(-1, 3.25, 4.4);
  darkPaint[darkPaint.length - 1].mat.side = THREE.DoubleSide;
  group.children[group.children.length - 1].rotation.y = Math.PI;
  paint(glowWriting(["she likes it dark"], "#8effe0", 1024, 256, 96), new THREE.PlaneGeometry(2.2, 0.55)).position.set(3.15, 3.15, -4.44);
  paint(glowWriting(["31 years · 11,302 nights"], "#ffe3a0", 1024, 256, 68), new THREE.PlaneGeometry(2.3, 0.575)).position.set(-3.25, 2.65, -4.44);
  {
    // a painted tide line of dots circling the porthole
    const pts: number[] = [];
    for (let i = 0; i < 260; i++) {
      const a = (i / 260) * Math.PI * 2;
      const rr = PORTHOLE.r + 0.5 + Math.sin(a * 11) * 0.07 + (R() - 0.5) * 0.06;
      const y = PORTHOLE.y + Math.sin(a) * rr;
      if (y > 0.05) pts.push(Math.cos(a) * rr, y, -4.44);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.PointsMaterial({ map: softDot(), color: 0x7dffd8, size: 0.075, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    add(new THREE.Points(geo, mat));
    darkPaint.push({ mat: mat as unknown as THREE.MeshBasicMaterial, opacity: 1 });
  }

  // ---------------------------------------------------------- light
  const hemi = new THREE.HemisphereLight(0xffe2bd, 0x2c2420, 0.8);
  add(hemi);
  lights.push({ light: hemi, on: 0.8, off: 0.09 });
  const chand = new THREE.PointLight(0xffbe78, 17, 15, 1.6);
  chand.position.set(0, 2.85, 0);
  add(chand);
  lights.push({ light: chand, on: 17, off: 0 });
  const spot = new THREE.SpotLight(0xffd2a0, 26, 12, 1.3, 0.9, 1.5);
  spot.position.set(0.1, 3.4, 0.1);
  spot.target.position.set(0, 0, -0.2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0005;
  spot.shadow.radius = 4;
  add(spot);
  add(spot.target);
  lights.push({ light: spot, on: 26, off: 0 });
  const sea = new THREE.PointLight(0x2fb4d8, 5, 9, 1.5);
  sea.position.set(0, 2.3, -2.9);
  add(sea);
  lights.push({ light: sea, on: 3, off: 2.6 });

  const setLight = (k: number) => {
    for (const { light, on, off } of lights) light.intensity = off + (on - off) * k;
    for (const { mat, on, off } of glows) mat.emissiveIntensity = off + (on - off) * k;
    for (const { mat, opacity } of darkPaint) mat.opacity = opacity * Math.max(0, 1 - k * 1.6);
    glassMat.opacity = 0.03 + 0.11 * k;
  };
  setLight(1);

  return {
    group,
    interactives,
    colliders,
    setLight,
    update: (t, dt, s) => updaters.forEach((u) => u(t, dt, s)),
  };
}
