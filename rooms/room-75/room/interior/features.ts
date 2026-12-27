/** The red button, the light switch, the New Year balloons and drifting dust. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { motes } from "../fire";
import { Batch, box, cyl, lathe, rbox, sphere, torus, tube } from "../geom";
import { glow, plaque } from "../textures";
import { mulberry32, range } from "../util/random";

export const BUTTON_AT = { x: 1.66, z: -2.42 };
export const SWITCH_AT = { x: 4.975, y: 1.34, z: -0.6 };

export function buildRedButton(ctx: BuildContext, onPress: () => void) {
  const { scene, mats } = ctx;
  const { x, z } = BUTTON_AT;
  const b = new Batch();

  b.add(mats.walnutDark, cyl(0.3, 0.33, 0.07, 48), { p: [x, 0.035, z], uv: 0.7 });
  b.add(mats.brass, torus(0.3, 0.012, 8, 64), { p: [x, 0.072, z], r: [Math.PI / 2, 0, 0] });
  b.add(
    mats.walnut,
    lathe(
      [
        [0, 0],
        [0.2, 0],
        [0.17, 0.05],
        [0.09, 0.12],
        [0.075, 0.4],
        [0.105, 0.48],
        [0.07, 0.58],
        [0.062, 0.86],
        [0.12, 0.93],
        [0.16, 0.95],
        [0, 0.95],
      ],
      40,
    ),
    { p: [x, 0.07, z] },
  );
  b.add(mats.brass, cyl(0.215, 0.19, 0.05, 56), { p: [x, 1.045, z] });
  b.add(mats.brassAged, torus(0.218, 0.01, 8, 72), { p: [x, 1.07, z], r: [Math.PI / 2, 0, 0] });
  b.add(mats.gold, torus(0.125, 0.022, 12, 56), { p: [x, 1.082, z], r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.add(mats.ironGilt, box(0.008, 0.004, i % 3 ? 0.018 : 0.032), {
      p: [x + Math.sin(a) * 0.175, 1.072, z + Math.cos(a) * 0.175],
      r: [0, a, 0],
    });
  }
  b.build(scene);

  const red = new THREE.MeshPhysicalMaterial({
    color: 0xd4121c,
    roughness: 0.16,
    metalness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    emissive: 0x8a0008,
    emissiveIntensity: 0.5,
  });
  const cap = new THREE.Group();
  cap.position.set(x, 1.07, z);
  const skirt = new THREE.Mesh(cyl(0.098, 0.102, 0.05, 48), red);
  skirt.position.y = 0.022;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.098, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), red);
  dome.scale.y = 0.55;
  dome.position.y = 0.047;
  skirt.castShadow = dome.castShadow = true;
  cap.add(skirt, dome);
  scene.add(cap);

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.15),
    new THREE.MeshStandardMaterial({ map: plaque(["DO NOT", "STOP TIME"], 448, 200), metalness: 0.65, roughness: 0.32, emissive: 0x241800 }),
  );
  sign.position.set(x, 0.86, z + 0.215);
  sign.rotation.x = -0.28;
  scene.add(sign);
  const backing = new THREE.Mesh(rbox(0.37, 0.175, 0.02, 0.006), mats.walnutDark);
  backing.position.set(x, 0.858, z + 0.2);
  backing.rotation.x = -0.28;
  scene.add(backing);
  const bracket = new THREE.Mesh(box(0.04, 0.04, 0.14), mats.brassAged);
  bracket.position.set(x, 0.86, z + 0.13);
  scene.add(bracket);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow(), color: 0xff2a20, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  halo.position.set(x, 1.14, z);
  halo.scale.setScalar(0.55);
  scene.add(halo);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.3, 0.46), new THREE.MeshBasicMaterial());
  hit.position.set(x, 0.65, z);
  hit.visible = false;
  scene.add(hit);

  let pressedFor = 10;
  let stopped = false;
  ctx.interactables.push({
    id: "button",
    label: () => (stopped ? "Press again to let time run" : "The red button — do not stop time"),
    hit,
    act: onPress,
    spark: new THREE.Vector3(x, 1.5, z),
  });
  ctx.obstacles.push({ x0: x - 0.33, x1: x + 0.33, z0: z - 0.33, z1: z + 0.33 });

  ctx.updaters.push(({ dt, rt }) => {
    pressedFor += dt;
    // down fast, spring back with a bounce
    const p = pressedFor;
    const sink = p < 0.09 ? p / 0.09 : p < 0.3 ? 1 : p < 0.75 ? Math.exp(-(p - 0.3) * 12) * Math.cos((p - 0.3) * 30) : 0;
    cap.position.y = 1.07 - sink * 0.036;
    const beat = 0.5 + 0.5 * Math.sin(rt * (stopped ? 5 : 2.2));
    halo.material.opacity = 0.2 + beat * 0.3;
    red.emissiveIntensity = 0.3 + beat * (stopped ? 0.9 : 0.35);
  });

  return {
    push() {
      pressedFor = 0;
    },
    setStopped(value: boolean) {
      stopped = value;
    },
  };
}

export function buildLightSwitch(ctx: BuildContext, isOn: () => boolean, toggle: () => void) {
  const { scene, mats } = ctx;
  const { x, y, z } = SWITCH_AT;
  const b = new Batch();
  b.add(mats.walnutDark, rbox(0.035, 0.42, 0.3, 0.012), { p: [x, y - 0.02, z], uv: 0.6 });
  b.add(mats.brass, rbox(0.022, 0.3, 0.21, 0.008), { p: [x - 0.022, y + 0.02, z] });
  for (const dy of [-0.11, 0.15]) {
    for (const dz of [-0.075, 0.075]) b.add(mats.iron, sphere(0.009, 8, 6), { p: [x - 0.034, y + dy, z + dz] });
  }
  b.add(mats.ironGilt, rbox(0.008, 0.15, 0.064, 0.003), { p: [x - 0.034, y + 0.02, z] });
  b.build(scene);

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.062),
    new THREE.MeshStandardMaterial({ map: plaque(["LIGHTS"], 320, 100), metalness: 0.6, roughness: 0.35, emissive: 0x2a1c04 }),
  );
  label.position.set(x - 0.019, y - 0.183, z);
  label.rotation.y = -Math.PI / 2;
  scene.add(label);

  const lever = new THREE.Group();
  lever.position.set(x - 0.04, y + 0.02, z);
  const stem = new THREE.Mesh(cyl(0.012, 0.016, 0.1, 14).translate(0, 0.05, 0), mats.silver);
  const knob = new THREE.Mesh(sphere(0.027, 20, 14), mats.ceramic);
  knob.position.y = 0.11;
  lever.add(stem, knob);
  scene.add(lever);

  // A pilot lamp, so the switch can be found in the dark.
  const pilot = new THREE.Mesh(sphere(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffa02c }));
  pilot.position.set(x - 0.036, y + 0.135, z);
  scene.add(pilot);
  const pilotGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow(), color: 0xff9a26, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  pilotGlow.position.copy(pilot.position).x -= 0.01;
  pilotGlow.scale.setScalar(0.16);
  scene.add(pilotGlow);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.55, 0.42), new THREE.MeshBasicMaterial());
  hit.position.set(x - 0.06, y - 0.02, z);
  hit.visible = false;
  scene.add(hit);
  ctx.interactables.push({
    id: "switch",
    label: () => (isOn() ? "Switch the lights off" : "Switch the lights on"),
    hit,
    act: toggle,
    spark: new THREE.Vector3(x - 0.1, y + 0.33, z),
  });

  let angle = 0.65;
  ctx.updaters.push(({ dt }) => {
    const target = isOn() ? 0.65 : 2.45;
    angle += (target - angle) * Math.min(1, dt * 28);
    // lever swings in the X–Y plane, out from the wall
    lever.rotation.z = angle;
    pilotGlow.material.opacity = isOn() ? 0.12 : 0.95;
    pilot.visible = !isOn();
  });
}

/** Foil numerals for the year that is about to begin. */
export function buildBalloons(ctx: BuildContext, year: number) {
  const { scene, mats } = ctx;
  // Strokes on a 1 x 1.6 grid.
  const digits: Record<string, [number, number][][]> = {
    "0": [[[0.5, 1.6], [0.95, 1.3], [1, 0.8], [0.95, 0.3], [0.5, 0], [0.05, 0.3], [0, 0.8], [0.05, 1.3], [0.5, 1.6]]],
    "1": [[[0.15, 1.2], [0.6, 1.6], [0.6, 0.8], [0.6, 0]]],
    "2": [[[0.02, 1.25], [0.3, 1.58], [0.8, 1.55], [1, 1.2], [0.85, 0.85], [0.45, 0.5], [0.05, 0.03], [0.5, 0], [1, 0]]],
    "3": [[[0.05, 1.45], [0.5, 1.62], [0.95, 1.3], [0.75, 0.9], [0.4, 0.82], [0.8, 0.75], [1, 0.4], [0.6, 0], [0.05, 0.14]]],
    "4": [[[0.75, 0], [0.75, 0.8], [0.75, 1.6], [0.02, 0.5], [0.55, 0.48], [1, 0.48]]],
    "5": [[[0.92, 1.6], [0.45, 1.58], [0.14, 1.55], [0.08, 0.9], [0.55, 1.02], [0.98, 0.7], [0.9, 0.2], [0.45, 0], [0.02, 0.16]]],
    "6": [[[0.85, 1.55], [0.35, 1.3], [0.05, 0.7], [0.15, 0.15], [0.55, 0], [0.95, 0.3], [0.9, 0.75], [0.5, 0.9], [0.1, 0.65]]],
    "7": [[[0, 1.6], [0.55, 1.58], [1, 1.6], [0.7, 0.95], [0.45, 0.45], [0.34, 0]]],
    "8": [[[0.5, 0.85], [0.12, 1.2], [0.5, 1.6], [0.88, 1.2], [0.5, 0.85], [0.03, 0.42], [0.5, 0], [0.97, 0.42], [0.5, 0.85]]],
    "9": [[[0.9, 0.95], [0.5, 0.7], [0.1, 0.85], [0.05, 1.3], [0.45, 1.6], [0.85, 1.45], [0.95, 0.9], [0.65, 0.3], [0.15, 0.05]]],
  };
  const foil = new THREE.MeshStandardMaterial({ color: 0xf3c566, metalness: 1, roughness: 0.14, emissive: 0x2c1c02 });
  const text = String(year);
  const group = new THREE.Group();
  group.position.set(0.28, 2.82, 4.06);
  group.rotation.y = Math.PI;
  scene.add(group);
  const b = new Batch();
  const size = 0.29;
  const advance = 0.43;
  [...text].forEach((ch, i) => {
    const ox = (i - (text.length - 1) / 2) * advance - size / 2;
    const tilt = i % 2 ? 0.04 : -0.03;
    for (const stroke of digits[ch]) {
      const points = stroke.map(([px, py]) => [ox + px * size, (py - 0.8) * size + tilt, 0] as [number, number, number]);
      b.add(foil, tube(points, 0.062, 64, 14), { s: [1, 1, 0.75] });
      for (const end of [points[0], points[points.length - 1]]) {
        b.add(foil, sphere(0.062, 14, 10), { p: [end[0], end[1], 0], s: [1, 1, 0.75] });
      }
    }
  });
  b.add(mats.brass, box(advance * text.length + 0.1, 0.004, 0.004), { p: [0, 0.36, -0.02] });
  [...text].forEach((_, i) => {
    b.add(mats.brass, box(0.003, 0.11, 0.003), { p: [(i - (text.length - 1) / 2) * advance, 0.31, -0.02] });
  });
  b.build(group);

  // Loose balloons nudging the rafters.
  const rand = mulberry32(8);
  const colors = [0xe7b85a, 0x8c1c2c, 0xeee4cd, 0x17594a, 0xe7b85a, 0xeee4cd, 0x8c1c2c];
  const spots: [number, number, number][] = [
    [-4.35, 3.55, 3.5],
    [-3.8, 3.95, 3.65],
    [4.4, 3.6, 3.35],
    [3.85, 3.9, 3.8],
    [4.55, 3.45, -3.55],
    [-4.4, 3.5, 1.1],
    [2.6, 4.35, 3.6],
  ];
  const skin = sphere(0.21, 28, 22);
  const pos = skin.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const taper = y < 0 ? 1 - Math.pow(-y / 0.21, 2) * 0.22 : 1;
    pos.setXYZ(i, pos.getX(i) * taper, y * 1.18, pos.getZ(i) * taper);
  }
  skin.computeVertexNormals();
  const knot = cyl(0.008, 0.028, 0.035, 10);
  const balloons = spots.map(([x, y, z], i) => {
    const material = new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.18, metalness: i % 4 === 0 ? 0.85 : 0.15 });
    const balloon = new THREE.Group();
    const body = new THREE.Mesh(skin, material);
    const tie = new THREE.Mesh(knot, material);
    tie.position.y = -0.26;
    const length = range(rand, 0.9, 1.5);
    const string = new THREE.Mesh(
      tube([[0, -0.27, 0], [0.03, -0.27 - length * 0.35, 0.01], [-0.02, -0.27 - length * 0.7, -0.01], [0.01, -0.27 - length, 0]], 0.0022, 20, 4),
      mats.brassAged,
    );
    balloon.add(body, tie, string);
    balloon.position.set(x, y, z);
    scene.add(balloon);
    return { balloon, y, phase: rand() * 7 };
  });
  ctx.updaters.push(({ t }) => {
    for (const { balloon, y, phase } of balloons) {
      balloon.position.y = y + Math.sin(t * 0.7 + phase) * 0.05;
      balloon.rotation.z = Math.sin(t * 0.43 + phase * 2) * 0.05;
      balloon.rotation.x = Math.cos(t * 0.37 + phase) * 0.05;
    }
  });
}

/** Dust turning in the moonlight below the great window. */
export function buildDust(ctx: BuildContext) {
  const dust = motes({
    count: 260,
    color: 0x6f86b5,
    size: 0.009,
    speed: [0.015, 0.05],
    rise: 2.6,
    spread: [3.4, 3.6],
    sway: 0.22,
    seed: 77,
  });
  dust.position.set(0, 0.4, -1.8);
  ctx.scene.add(dust);
  ctx.updaters.push(({ t }) => {
    (dust.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
  });
}
