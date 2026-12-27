/** The bed, the bookshelf, the gramophone, the trunk, the globe and the rug. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { Batch, box, cushion, cyl, lathe, rbox, rod, sphere, torus, tube } from "../geom";
import type { Lamps } from "../lamps";
import { contactShadow } from "../textures";
import { mulberry32, pick, range } from "../util/random";

export function buildBed(ctx: BuildContext, lamps: Lamps) {
  const { scene, mats } = ctx;
  const b = new Batch();
  const cz = 2.76;

  // Frame and legs.
  b.add(mats.walnut, box(2.24, 0.24, 2.12), { p: [-3.8, 0.29, cz], uv: 1.2 });
  for (const x of [-4.86, -2.73]) {
    for (const z of [cz - 1.02, cz + 1.02]) {
      b.add(mats.walnutDark, cyl(0.055, 0.035, 0.18, 14), { p: [x, 0.09, z] });
      b.add(mats.brass, cyl(0.04, 0.04, 0.03, 14), { p: [x, 0.015, z] });
    }
  }
  b.add(mats.walnutDark, box(0.08, 0.5, 2.2), { p: [-2.68, 0.45, cz], uv: 1.2 });
  b.add(mats.walnut, cyl(0.055, 0.055, 2.22, 16), { p: [-2.68, 0.72, cz], r: [Math.PI / 2, 0, 0], uv: 1 });
  for (const z of [cz - 1.11, cz + 1.11]) b.add(mats.brass, sphere(0.07, 20, 14), { p: [-2.68, 0.72, z] });

  // Mattress, turned-back sheet, duvet, pillows, runner.
  b.add(mats.linen, rbox(2.14, 0.24, 2.0, 0.09), { p: [-3.8, 0.52, cz], uv: 0.8 });
  b.add(mats.duvet, cushion(1.62, 0.21, 2.18, 0.16, 0.014), { p: [-3.55, 0.7, cz] });
  for (const s of [-1, 1]) {
    b.add(mats.duvet, rbox(1.56, 0.34, 0.07, 0.03), { p: [-3.53, 0.53, cz + s * 1.03], uv: 0.8 });
  }
  b.add(mats.linen, rbox(0.24, 0.07, 2.12, 0.03), { p: [-4.3, 0.8, cz], uv: 0.8 });
  for (const [z, turn] of [
    [cz - 0.48, 0.06],
    [cz + 0.48, -0.05],
  ]) {
    b.add(mats.linen, cushion(0.52, 0.2, 0.8, 0.3, 0.006), { p: [-4.6, 0.82, z], r: [0, turn, -0.42] });
    b.add(mats.velvetRed, cushion(0.34, 0.14, 0.42, 0.34, 0.004), { p: [-4.37, 0.86, z * 0.9 + cz * 0.1], r: [0, -turn, -0.75] });
  }
  b.add(mats.velvetRed, rbox(0.52, 0.05, 2.22, 0.022), { p: [-3.02, 0.82, cz], uv: 0.6 });
  for (const s of [-1, 1]) {
    b.add(mats.velvetRed, rbox(0.52, 0.34, 0.045, 0.02), { p: [-3.02, 0.65, cz + s * 1.1], uv: 0.6 });
    b.add(mats.brassAged, box(0.5, 0.012, 0.05), { p: [-3.02, 0.48, cz + s * 1.1] });
  }

  // Tufted headboard.
  b.add(mats.walnut, box(0.08, 1.62, 2.34), { p: [-4.96, 0.81, cz], uv: 1.2 });
  b.add(mats.velvet, rbox(0.14, 1.04, 2.1, 0.065), { p: [-4.87, 1.04, cz], uv: 0.6 });
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6 - (row % 2); col++) {
      b.add(mats.brass, sphere(0.02, 10, 8), {
        p: [-4.798, 0.8 + row * 0.25, cz - 0.82 + col * 0.33 + (row % 2) * 0.165],
      });
    }
  }
  b.add(mats.brassAged, cyl(0.035, 0.035, 2.36, 14), { p: [-4.93, 1.66, cz], r: [Math.PI / 2, 0, 0] });

  // Nightstand with a little lamp.
  const nx = -4.7;
  const nz = 1.38;
  b.add(mats.walnut, rbox(0.46, 0.5, 0.44, 0.02), { p: [nx, 0.36, nz], uv: 0.8 });
  b.add(mats.walnutDark, box(0.5, 0.035, 0.48), { p: [nx, 0.625, nz], uv: 0.8 });
  b.add(mats.brass, sphere(0.022, 12, 10), { p: [nx + 0.245, 0.45, nz] });
  for (const dx of [-0.19, 0.19]) {
    for (const dz of [-0.18, 0.18]) b.add(mats.walnutDark, cyl(0.022, 0.014, 0.11, 8), { p: [nx + dx, 0.055, nz + dz] });
  }
  b.add(
    mats.brass,
    lathe(
      [
        [0, 0],
        [0.09, 0],
        [0.085, 0.015],
        [0.02, 0.04],
        [0.03, 0.12],
        [0.012, 0.16],
        [0.01, 0.3],
        [0, 0.3],
      ],
      24,
    ),
    { p: [nx, 0.643, nz] },
  );
  const shade = new THREE.MeshStandardMaterial({
    color: 0xf2d9a8,
    emissive: 0xff9c3c,
    emissiveIntensity: 0.85,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  b.add(shade, cyl(0.1, 0.17, 0.2, 32, true), { p: [nx, 1.0, nz] });
  b.add(mats.brass, torus(0.1, 0.006), { p: [nx, 1.1, nz], r: [Math.PI / 2, 0, 0] });
  b.add(mats.brass, torus(0.17, 0.006), { p: [nx, 0.9, nz], r: [Math.PI / 2, 0, 0] });
  // a pocket watch left on the nightstand
  b.add(mats.gold, cyl(0.045, 0.045, 0.016, 24), { p: [nx + 0.12, 0.652, nz + 0.11] });
  b.add(mats.ceramic, cyl(0.036, 0.036, 0.004, 24), { p: [nx + 0.12, 0.662, nz + 0.11] });
  b.add(mats.gold, torus(0.014, 0.004, 6, 16), { p: [nx + 0.12, 0.652, nz + 0.16], r: [Math.PI / 2, 0, 0] });
  b.build(scene);

  const light = new THREE.PointLight(0xffad5c, 3.2, 6, 1.8);
  light.position.set(nx + 0.05, 0.98, nz);
  scene.add(light);
  lamps.register({
    light,
    emissive: [{ material: shade, intensity: 0.85 }],
    sprites: [lamps.halo(scene, [nx, 0.99, nz], 0.62, 0xff9c3c, 0.22)],
  });

  ctx.obstacles.push({ x0: -5, x1: -2.6, z0: cz - 1.15, z1: cz + 1.15 });
  ctx.obstacles.push({ x0: -5, x1: nx + 0.26, z0: nz - 0.26, z1: nz + 0.26 });
}

export function buildBookshelf(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();
  const x = -2.0;
  const z = 3.99;
  const w = 1.24;
  const d = 0.34;
  for (const s of [-1, 1]) b.add(mats.walnut, box(0.06, 2.62, d), { p: [x + (s * w) / 2, 1.31, z], uv: 1 });
  b.add(mats.walnutDark, box(w, 2.62, 0.03), { p: [x, 1.31, z + d / 2], uv: 1 });
  b.add(mats.walnutDark, box(w + 0.14, 0.1, d + 0.05), { p: [x, 2.66, z], uv: 1 });
  const shelves = [0.08, 0.6, 1.12, 1.64, 2.16];
  for (const y of shelves) b.add(mats.walnut, box(w, 0.045, d), { p: [x, y, z], uv: 1 });

  const bindings = [0x5a1620, 0x123b32, 0x1d2b4f, 0x6b4a1f, 0x2b1b12, 0x7a6a4d].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.55 }),
  );
  const rand = mulberry32(19);
  for (const [i, y] of shelves.entries()) {
    let at = x - w / 2 + 0.05;
    const end = x + w / 2 - 0.05;
    while (at < end - 0.06) {
      // leave a gap now and then for an ornament
      if (i === 2 && at > x - 0.05 && at < x + 0.28) {
        at = x + 0.28;
        continue;
      }
      if (i === 4 && at > x - 0.3 && at < x + 0.08) {
        at = x + 0.08;
        continue;
      }
      const bw = range(rand, 0.025, 0.06);
      const bh = range(rand, 0.26, 0.42);
      const lean = rand() < 0.06 ? 0.22 : 0;
      const material = pick(rand, bindings);
      const depth = range(rand, 0.18, 0.24);
      b.add(material, box(bw, bh, depth), { p: [at + bw / 2 + lean * 0.12, y + 0.023 + bh / 2, z - 0.02], r: [0, 0, -lean] });
      for (const band of [0.32, -0.3]) {
        b.add(mats.brassAged, box(bw * 0.96, 0.008, 0.002), {
          p: [at + bw / 2 + lean * 0.12, y + 0.023 + bh * (0.5 + band), z - 0.02 - depth / 2 - 0.001],
          r: [0, 0, -lean],
        });
      }
      at += bw + 0.003 + lean * 0.3;
    }
  }
  // Hourglass on the middle shelf.
  const hx = x + 0.11;
  for (const y of [1.14, 1.47]) b.add(mats.brass, cyl(0.085, 0.085, 0.022, 28), { p: [hx, y + 0.01, z - 0.02] });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.add(mats.brassAged, cyl(0.006, 0.006, 0.33, 8), {
      p: [hx + Math.cos(a) * 0.07, 1.315, z - 0.02 + Math.sin(a) * 0.07],
    });
  }
  const glassHalf = lathe(
    [
      [0.006, 0],
      [0.014, 0.02],
      [0.056, 0.08],
      [0.06, 0.12],
      [0.05, 0.15],
    ],
    28,
  );
  b.add(mats.crystal, glassHalf, { p: [hx, 1.315, z - 0.02] });
  b.add(mats.crystal, glassHalf.clone().rotateX(Math.PI), { p: [hx, 1.315, z - 0.02] });
  b.add(mats.gold, cyl(0.004, 0.05, 0.07, 20), { p: [hx, 1.2, z - 0.02] });
  // A brass armillary sphere on the top shelf.
  const ax = x - 0.11;
  b.add(mats.walnutDark, cyl(0.07, 0.09, 0.05, 20), { p: [ax, 2.21, z] });
  b.add(mats.brass, cyl(0.008, 0.008, 0.09, 8), { p: [ax, 2.27, z] });
  for (const r of [
    [0, 0, 0],
    [Math.PI / 2, 0, 0],
    [1.1, 0.7, 0],
  ] as const) {
    b.add(mats.brass, torus(0.12, 0.007, 6, 40), { p: [ax, 2.42, z], r: [...r] });
  }
  b.add(mats.gold, sphere(0.04, 16, 12), { p: [ax, 2.42, z] });
  b.build(scene);
  ctx.obstacles.push({ x0: x - w / 2 - 0.06, x1: x + w / 2 + 0.06, z0: z - d / 2, z1: 4.2 });
}

export interface Gramophone {
  playing: boolean;
  spot: THREE.Vector3;
}

export function buildGramophone(ctx: BuildContext, onToggle: (playing: boolean) => void): Gramophone {
  const { scene, mats } = ctx;
  const b = new Batch();
  const x = -0.55;
  const z = 3.84;

  b.add(mats.walnut, rbox(0.72, 0.62, 0.48, 0.015), { p: [x, 0.43, z], uv: 0.9 });
  for (const s of [-1, 1]) {
    b.add(mats.panel, rbox(0.3, 0.46, 0.02, 0.008), { p: [x + s * 0.17, 0.43, z - 0.243], uv: 0.8 });
    b.add(mats.brass, sphere(0.018, 12, 8), { p: [x + s * 0.05, 0.45, z - 0.265] });
    for (const dz of [-0.19, 0.19]) b.add(mats.walnutDark, cyl(0.03, 0.02, 0.12, 8), { p: [x + s * 0.31, 0.06, z + dz] });
  }
  b.add(mats.walnutDark, box(0.78, 0.035, 0.52), { p: [x, 0.757, z], uv: 0.9 });
  b.add(mats.walnut, rbox(0.46, 0.13, 0.4, 0.02), { p: [x, 0.84, z], uv: 0.7 });
  b.add(mats.brass, cyl(0.012, 0.012, 0.12, 8), { p: [x + 0.27, 0.85, z - 0.04], r: [0, 0, Math.PI / 2] });
  b.add(mats.walnutDark, sphere(0.022, 10, 8), { p: [x + 0.33, 0.85, z - 0.04] });
  b.add(mats.silver, cyl(0.165, 0.165, 0.012, 40), { p: [x - 0.035, 0.912, z - 0.01] });
  // tone arm
  b.add(mats.brass, cyl(0.022, 0.028, 0.07, 14), { p: [x + 0.18, 0.94, z + 0.13] });
  b.add(mats.brass, rod([x + 0.18, 0.975, z + 0.13], [x + 0.07, 0.95, z - 0.03], 0.009));
  b.add(mats.brass, cyl(0.032, 0.032, 0.022, 18), { p: [x + 0.07, 0.945, z - 0.03] });
  // neck of the horn
  b.add(mats.brass, tube([[x + 0.18, 0.96, z + 0.13], [x + 0.2, 1.1, z + 0.15], [x + 0.16, 1.2, z + 0.09], [x + 0.09, 1.25, z]], 0.028, 24, 10));
  b.build(scene);

  // The morning-glory horn, fluted, turned into the room.
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const f = i / 24;
    profile.push(new THREE.Vector2(0.028 + Math.pow(f, 2.6) * 0.27 + f * 0.03, f * 0.46));
  }
  const hornGeometry = new THREE.LatheGeometry(profile, 72);
  const pos = hornGeometry.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const k = 1 + Math.cos(Math.atan2(pz, px) * 9) * 0.075 * Math.pow(py / 0.46, 2);
    pos.setXYZ(i, px * k, py, pz * k);
  }
  hornGeometry.computeVertexNormals();
  const horn = new THREE.Mesh(
    hornGeometry,
    new THREE.MeshStandardMaterial({ color: 0xd0a44e, metalness: 1, roughness: 0.3, side: THREE.DoubleSide }),
  );
  horn.position.set(x + 0.09, 1.25, z);
  horn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.35, 0.42, -0.84).normalize());
  horn.castShadow = true;
  scene.add(horn);

  const record = new THREE.Group();
  record.position.set(x - 0.035, 0.921, z - 0.01);
  const vinyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.155, 0.155, 0.006, 48),
    new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.25, metalness: 0.45 }),
  );
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.008, 28),
    new THREE.MeshStandardMaterial({ color: 0x9a1f26, roughness: 0.6 }),
  );
  const mark = new THREE.Mesh(box(0.05, 0.002, 0.012), mats.gold);
  mark.position.set(0.026, 0.005, 0);
  record.add(vinyl, label, mark);
  scene.add(record);

  const state: Gramophone = { playing: true, spot: new THREE.Vector3(x, 1.75, z) };
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 0.6), new THREE.MeshBasicMaterial());
  hit.position.set(x, 0.85, z);
  hit.visible = false;
  scene.add(hit);
  ctx.interactables.push({
    id: "gramophone",
    label: () => (state.playing ? "Stop the gramophone" : "Play the waltz"),
    hit,
    spark: state.spot,
    act: () => {
      state.playing = !state.playing;
      onToggle(state.playing);
    },
  });
  ctx.obstacles.push({ x0: x - 0.4, x1: x + 0.4, z0: z - 0.27, z1: 4.2 });
  ctx.updaters.push(({ wdt }) => {
    if (state.playing) record.rotation.y -= wdt * 8.2;
  });
  return state;
}

export function buildOddments(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();

  // A travelling trunk at the foot of the bed.
  const tx = -2.28;
  const tz = 2.62;
  b.add(mats.leather, rbox(0.5, 0.34, 0.98, 0.04), { p: [tx, 0.21, tz], uv: 0.6 });
  b.add(mats.leather, rbox(0.52, 0.12, 1.0, 0.05), { p: [tx, 0.43, tz], uv: 0.6 });
  for (const s of [-1, 1]) {
    b.add(mats.walnutDark, box(0.53, 0.47, 0.05), { p: [tx, 0.255, tz + s * 0.26], uv: 0.6 });
    b.add(mats.brass, box(0.02, 0.09, 0.07), { p: [tx + 0.265, 0.37, tz + s * 0.26] });
    for (const y of [0.07, 0.47]) {
      for (const dx of [-0.25, 0.25]) b.add(mats.brassAged, sphere(0.028, 10, 8), { p: [tx + dx, y, tz + s * 0.48] });
    }
  }
  b.add(mats.brassAged, torus(0.09, 0.012, 6, 24, Math.PI), { p: [tx + 0.27, 0.27, tz], r: [0, Math.PI / 2, Math.PI] });
  ctx.obstacles.push({ x0: tx - 0.28, x1: tx + 0.28, z0: tz - 0.52, z1: tz + 0.52 });

  // A floor globe in the corner by the desk.
  const gx = 4.3;
  const gz = 2.5;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.add(mats.walnut, rod([gx + Math.cos(a) * 0.3, 0, gz + Math.sin(a) * 0.3], [gx + Math.cos(a) * 0.08, 0.62, gz + Math.sin(a) * 0.08], 0.024));
  }
  b.add(mats.walnutDark, cyl(0.1, 0.1, 0.05, 20), { p: [gx, 0.62, gz] });
  b.add(mats.brass, cyl(0.014, 0.014, 0.14, 10), { p: [gx, 0.71, gz] });
  b.add(mats.brass, torus(0.34, 0.014, 8, 64, Math.PI * 1.25), { p: [gx, 1.05, gz], r: [0, 0, -Math.PI * 0.86] });
  b.add(mats.brass, torus(0.37, 0.012, 8, 64), { p: [gx, 1.05, gz], r: [Math.PI / 2, 0, 0] });
  ctx.obstacles.push({ x0: gx - 0.38, x1: gx + 0.38, z0: gz - 0.38, z1: gz + 0.38 });

  // Coat stand with a long scarf.
  const sx = 4.45;
  const sz = 3.7;
  b.add(mats.walnutDark, cyl(0.03, 0.04, 1.85, 12), { p: [sx, 0.93, sz] });
  b.add(mats.walnutDark, cyl(0.22, 0.26, 0.05, 20), { p: [sx, 0.03, sz] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.5;
    b.add(mats.brass, rod([sx, 1.72, sz], [sx + Math.cos(a) * 0.17, 1.83, sz + Math.sin(a) * 0.17], 0.012));
    b.add(mats.brass, sphere(0.024, 10, 8), { p: [sx + Math.cos(a) * 0.17, 1.83, sz + Math.sin(a) * 0.17] });
  }
  b.add(mats.wool, tube([[sx - 0.13, 1.0, sz - 0.14], [sx - 0.14, 1.5, sz - 0.15], [sx - 0.08, 1.79, sz - 0.07], [sx + 0.08, 1.79, sz - 0.12], [sx + 0.13, 1.45, sz - 0.15], [sx + 0.12, 0.92, sz - 0.14]], 0.04, 40, 8), {});
  b.add(mats.velvet, lathe([[0, 0], [0.28, 0.02], [0.24, 0.5], [0.15, 0.82], [0.07, 0.9], [0, 0.9]], 24), { p: [sx + 0.02, 0.86, sz + 0.04] });
  ctx.obstacles.push({ x0: sx - 0.3, x1: sx + 0.3, z0: sz - 0.3, z1: sz + 0.3 });
  b.build(scene);

  // The globe's painted sphere.
  const globe = new THREE.Mesh(sphere(0.3, 48, 32), new THREE.MeshStandardMaterial({ map: globeMap(), roughness: 0.45 }));
  globe.position.set(gx, 1.05, gz);
  globe.rotation.z = 0.41;
  globe.castShadow = true;
  scene.add(globe);
  ctx.updaters.push(({ wdt }) => {
    globe.rotation.y += wdt * 0.05;
  });

  // The carpet.
  const rug = new THREE.Mesh(new THREE.CircleGeometry(2.15, 96), mats.rug);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.05, 0.008, -0.15);
  rug.receiveShadow = true;
  scene.add(rug);
  const fringe = new THREE.Mesh(
    new THREE.RingGeometry(2.14, 2.22, 180, 1),
    new THREE.MeshStandardMaterial({ map: fringeMap(), transparent: true, roughness: 1 }),
  );
  fringe.rotation.x = -Math.PI / 2;
  fringe.position.copy(rug.position).setY(0.006);
  fringe.receiveShadow = true;
  scene.add(fringe);
}

/** Soft patches of darkness that seat the furniture on the floor. */
export function buildContactShadows(ctx: BuildContext) {
  const material = new THREE.MeshBasicMaterial({
    map: contactShadow(),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const patches: [number, number, number, number][] = [
    [-3.8, 2.76, 3.1, 2.9],
    [-3.05, -2.45, 1.5, 1.5],
    [-3.05, 0.62, 1.5, 1.5],
    [-2.92, -0.92, 1.0, 1.0],
    [1.65, -2.35, 0.95, 0.95],
    [4.45, 0.55, 1.35, 2.2],
    [3.72, 0.55, 0.85, 0.85],
    [-2.28, 2.62, 0.95, 1.4],
    [4.3, 2.5, 1.0, 1.0],
    [-0.55, 3.84, 1.15, 0.85],
    [-2.0, 3.95, 1.8, 0.75],
    [-3.05, -3.9, 1.5, 0.9],
    [-4.7, 1.38, 0.8, 0.8],
    [-4.55, -0.9, 1.3, 2.6],
  ];
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (const [x, z, w, d] of patches) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, 0.011, z);
    m.scale.set(w, 1, d);
    m.renderOrder = 1;
    ctx.scene.add(m);
  }
}

function fringeMap() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 16;
  const g = c.getContext("2d")!;
  g.fillStyle = "#cdb783";
  for (let x = 0; x < 1024; x += 5) g.fillRect(x, 0, 3, 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** An old map of a world that never was: continents from noise. */
function globeMap() {
  const w = 512;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1f4a57";
  g.fillRect(0, 0, w, h);
  const rand = mulberry32(31);
  for (let k = 0; k < 14; k++) {
    let x = rand() * w;
    let y = 30 + rand() * (h - 60);
    g.fillStyle = pick(rand, ["#c8a96a", "#b98f55", "#a3a467", "#d1b77c"]);
    for (let i = 0; i < 90; i++) {
      x += (rand() - 0.5) * 22;
      y += (rand() - 0.5) * 15;
      g.beginPath();
      g.arc((x + w) % w, y, 3 + rand() * 11, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.strokeStyle = "rgba(240,220,170,0.35)";
  g.lineWidth = 1;
  for (let i = 0; i <= 12; i++) {
    g.beginPath();
    g.moveTo((i / 12) * w, 0);
    g.lineTo((i / 12) * w, h);
    g.stroke();
  }
  for (let i = 1; i < 6; i++) {
    g.beginPath();
    g.moveTo(0, (i / 6) * h);
    g.lineTo(w, (i / 6) * h);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
