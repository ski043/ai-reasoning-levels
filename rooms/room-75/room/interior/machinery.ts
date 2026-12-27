/** The clockwork on the tower wall, the pendulum and the wheel chandelier. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { Batch, box, cyl, extrude, gear, rod, sphere, torus } from "../geom";
import type { Lamps } from "../lamps";
import { SUITE } from "../layout";

/** Position after whole-second ticks, with a short eased step and a tiny recoil. */
export function ticked(t: number): number {
  const whole = Math.floor(t);
  const f = Math.min(1, (t - whole) * 4.5);
  const eased = f * f * (3 - 2 * f);
  return whole + eased + Math.sin(Math.PI * f) * 0.09 * (f < 1 ? f : 0);
}

export function buildClockwork(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const z = -SUITE.halfD;
  const spinning: { mesh: THREE.Object3D; step: number }[] = [];

  // [x, y, radius, teeth, spokes, direction, material, depth offset]
  const wheels: [number, number, number, number, number, 1 | -1, THREE.Material, number][] = [
    [-3.85, 3.4, 0.86, 36, 6, 1, mats.brassAged, 0.13],
    [-2.86, 2.55, 0.44, 18, 5, -1, mats.brass, 0.13],
    [-4.35, 2.05, 0.58, 24, 5, -1, mats.copper, 0.13],
    [-2.8, 3.86, 0.3, 12, 4, -1, mats.brass, 0.13],
    [-3.85, 3.4, 0.3, 12, 4, 1, mats.iron, 0.23],
    [3.7, 3.72, 0.7, 30, 6, 1, mats.brassAged, 0.13],
    [2.9, 2.97, 0.42, 18, 4, -1, mats.copper, 0.13],
    [4.52, 3.18, 0.34, 14, 4, -1, mats.brass, 0.13],
    [3.7, 3.72, 0.26, 10, 3, 1, mats.iron, 0.23],
  ];
  const plates = new Batch();
  for (const [x, y, radius, teeth, spokes, dir, material, out] of wheels) {
    const wheel = new THREE.Mesh(gear(teeth, radius, 0.075, spokes), material);
    wheel.position.set(x, y, z + out);
    wheel.castShadow = false;
    wheel.receiveShadow = true;
    scene.add(wheel);
    spinning.push({ mesh: wheel, step: (dir * Math.PI * 2) / teeth });
    plates.add(mats.iron, cyl(0.055, 0.055, out + 0.1, 16), { p: [x, y, z + (out + 0.05) / 2], r: [Math.PI / 2, 0, 0] });
    plates.add(mats.brass, sphere(0.038, 14, 10), { p: [x, y, z + out + 0.07] });
  }
  // iron straps that carry the axles
  plates.add(mats.ironGilt, rod([-4.35, 2.05, z + 0.04], [-3.85, 3.4, z + 0.04], 0.035));
  plates.add(mats.ironGilt, rod([-3.85, 3.4, z + 0.04], [-2.86, 2.55, z + 0.04], 0.035));
  plates.add(mats.ironGilt, rod([-3.85, 3.4, z + 0.04], [-2.8, 3.86, z + 0.04], 0.03));
  plates.add(mats.ironGilt, rod([2.9, 2.97, z + 0.04], [3.7, 3.72, z + 0.04], 0.035));
  plates.add(mats.ironGilt, rod([3.7, 3.72, z + 0.04], [4.52, 3.18, z + 0.04], 0.03));
  // driving shaft up into the roof
  plates.add(mats.iron, rod([-3.85, 3.4, z + 0.09], [-4.6, 4.4, z + 0.09], 0.028));
  plates.add(mats.iron, rod([3.7, 3.72, z + 0.09], [4.4, 4.5, z + 0.09], 0.028));

  // Weights on their chains, right of the face.
  const link = torus(0.028, 0.006, 6, 12);
  const weights: [number, number, number][] = [
    [2.98, 1.22, 2.9],
    [3.3, 0.82, 3.3],
  ];
  for (const [wx, wy, top] of weights) {
    let flip = false;
    for (let y = wy + 0.3; y < top; y += 0.042) {
      plates.add(mats.iron, link, { p: [wx, y, z + 0.17], r: [0, flip ? Math.PI / 2 : 0, 0], s: [0.8, 1, 0.8] });
      flip = !flip;
    }
    plates.add(mats.brass, cyl(0.085, 0.085, 0.42, 24), { p: [wx, wy, z + 0.17] });
    for (const s of [-1, 1]) {
      plates.add(mats.brassAged, cyl(0.095, 0.095, 0.035, 24), { p: [wx, wy + s * 0.21, z + 0.17] });
    }
    plates.add(mats.brass, torus(0.035, 0.009), { p: [wx, wy + 0.27, z + 0.17] });
  }
  plates.build(scene, { cast: false });

  // Pendulum case, left of the face.
  const px = -3.05;
  const pz = z + 0.2;
  const caseBatch = new Batch();
  for (const s of [-1, 1]) {
    caseBatch.add(mats.walnut, box(0.08, 2.05, 0.34), { p: [px + s * 0.42, 1.03, pz], uv: 1 });
    caseBatch.add(mats.brass, cyl(0.012, 0.012, 1.7, 10), { p: [px + s * 0.37, 1.05, pz + 0.17] });
  }
  caseBatch.add(mats.walnutDark, box(0.9, 0.16, 0.4), { p: [px, 0.08, pz], uv: 1 });
  caseBatch.add(mats.walnutDark, box(0.98, 0.12, 0.42), { p: [px, 2.08, pz], uv: 1 });
  caseBatch.add(mats.walnut, box(1.06, 0.05, 0.46), { p: [px, 2.16, pz], uv: 1 });
  caseBatch.add(mats.walnutDark, box(0.8, 1.9, 0.03), { p: [px, 1.08, z + 0.05], uv: 1 });
  caseBatch.add(mats.brass, sphere(0.06, 16, 12), { p: [px, 2.24, pz] });
  caseBatch.build(scene);
  ctx.obstacles.push({ x0: px - 0.53, x1: px + 0.53, z0: z, z1: pz + 0.24 });

  const pendulum = new THREE.Group();
  pendulum.position.set(px, 1.95, pz + 0.04);
  const rodMesh = new THREE.Mesh(box(0.022, 1.25, 0.012), mats.brass);
  rodMesh.position.y = -0.62;
  const bob = new THREE.Mesh(cyl(0.19, 0.19, 0.055, 40).rotateX(Math.PI / 2), mats.brassAged);
  bob.position.y = -1.32;
  const boss = new THREE.Mesh(sphere(0.07, 20, 14).scale(1, 1, 0.55), mats.gold);
  boss.position.set(0, -1.32, 0.035);
  const rim = new THREE.Mesh(torus(0.19, 0.016, 8, 40), mats.brassAged);
  rim.position.y = -1.32;
  pendulum.add(rodMesh, bob, boss, rim);
  scene.add(pendulum);

  ctx.updaters.push(({ t }) => {
    const phase = ticked(t);
    for (const w of spinning) w.mesh.rotation.z = phase * w.step;
    // one swing per second, turning at the tick
    pendulum.rotation.z = Math.cos(Math.PI * t) * 0.13;
  });
}

export function buildChandelier(ctx: BuildContext, lamps: Lamps) {
  const { scene, mats } = ctx;
  const group = new THREE.Group();
  group.position.set(0, 3.82, 0);
  scene.add(group);

  const ring = new THREE.Shape();
  const teeth = 48;
  for (let i = 0; i < teeth; i++) {
    const step = (Math.PI * 2) / teeth;
    for (const [f, r] of [
      [0, 0.74],
      [0.18, 0.8],
      [0.55, 0.8],
      [0.73, 0.74],
    ]) {
      const a = (i + f) * step;
      if (i === 0 && f === 0) ring.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ring.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  const inner = new THREE.Path();
  inner.absarc(0, 0, 0.64, 0, Math.PI * 2, true);
  ring.holes.push(inner);

  const b = new Batch();
  b.add(mats.brass, extrude(ring, 0.055, 0.008, 4), { r: [Math.PI / 2, 0, 0] });
  b.add(mats.brassAged, torus(0.35, 0.02, 8, 48), { r: [Math.PI / 2, 0, 0] });
  b.add(mats.brass, sphere(0.09, 20, 14), {});
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add(mats.brassAged, rod([0, 0, 0], [Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68], 0.012));
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    b.add(mats.iron, rod([Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68], [0, 0.95, 0], 0.008));
  }
  b.add(mats.iron, cyl(0.012, 0.012, 0.9, 8), { p: [0, 1.38, 0] });

  const glass = new THREE.MeshStandardMaterial({
    color: 0x2a1606,
    emissive: 0xffa640,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    transparent: true,
    opacity: 0.86,
  });
  const emissive = [{ material: glass, intensity: 1.5 }];
  const sprites = [];
  const bulb = sphere(0.055, 16, 12).scale(1, 1.35, 1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = Math.cos(a) * 0.71;
    const z = Math.sin(a) * 0.71;
    const drop = i % 2 ? 0.2 : 0.13;
    b.add(mats.iron, cyl(0.004, 0.004, drop, 6), { p: [x, -drop / 2, z] });
    b.add(mats.brass, cyl(0.026, 0.03, 0.055, 12), { p: [x, -drop - 0.02, z] });
    const m = new THREE.Mesh(bulb, glass);
    m.position.set(x, -drop - 0.11, z);
    group.add(m);
    sprites.push(lamps.halo(group, [x, -drop - 0.11, z], 0.32, 0xffa84a, 0.22));
  }
  b.build(group, { cast: false });

  const light = new THREE.PointLight(0xffc178, 14, 14, 1.7);
  light.position.set(0, -0.42, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.004;
  light.shadow.radius = 4;
  light.shadow.camera.near = 0.1;
  light.shadow.camera.far = 12;
  group.add(light);
  lamps.register({ light, emissive, sprites });
}
