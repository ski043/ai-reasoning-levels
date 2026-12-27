// The suite: baked model, materials, moving parts and effects.
import * as THREE from 'three';
import type { Collider, FrameState, Interactive, InteractionId, Room, RoomAnchors, WorldContext } from '../types';
import { loadInfo, loadLightmaps, loadModel, mergeModel, type Marker } from './assets';
import { createBalloons } from './balloons';
import { Bodies } from './bodies';
import { createFlames } from './flames';
import { createMotion, type Fittings } from './motion';
import { createProbes, nightDome } from './probes';
import { createChampagne, createClocks, createNotes, createSeams } from './props';
import { createShared, type GlassShared, type LitMaterial } from './shading';
import { createCrystals, createFairyLights } from './sparkles';
import { createSurfaceKit } from './surfaces';
import { grunge, noise } from './textures';

/** Brightness of the baked groups. Exposed for tuning from the test harness. */
export const GAIN = {
  lamps: new THREE.Color(1.0, 0.96, 0.915).multiplyScalar(1.45),
  fire: new THREE.Color(1.0, 0.93, 0.84).multiplyScalar(1.35),
  moon: new THREE.Color(0.34, 0.5, 1.0).multiplyScalar(1.35),
  flash: 1.0,
};

/**
 * The switched-off look: eyes used to the dark, firelight and moonlight. None of
 * it applies while the lamps are on, so the lit room is exactly the bake.
 */
export const NIGHT = {
  /** how far the indoor bake gives way to an even, moonlit fill shaped by its occlusion */
  fill: 0.55,
  /** extra strength of the baked fire and moon light */
  fire: 2.6,
  moon: 1.5,
  /** how much further the glow of the fire reaches into a dark room */
  glow: 2.4,
  sky: new THREE.Color(0.27, 0.37, 0.7),
  ground: new THREE.Color(0.3, 0.19, 0.12),
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => t * t * (3 - 2 * t);
const toward = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

const COLLIDERS: Collider[] = [
  { minX: 2.62, maxX: 5, minZ: -1.75, maxZ: 0.55 }, // bed
  { minX: 4.5, maxX: 5, minZ: -2.5, maxZ: -1.9 }, // nightstands
  { minX: 4.5, maxX: 5, minZ: 0.7, maxZ: 1.3 },
  { minX: -5, maxX: -4.2, minZ: -1.55, maxZ: 0.55 }, // chimney piece
  { minX: -3.45, maxX: -2.52, minZ: -2.2, maxZ: -1.28 }, // armchairs
  { minX: -3.45, maxX: -2.52, minZ: 0.4, maxZ: 1.32 },
  { minX: -3.73, maxX: -2.87, minZ: -0.88, maxZ: -0.02 }, // round table
  { minX: -3.62, maxX: -1.98, minZ: 2.45, maxZ: 4 }, // desk and chair
  { minX: -5, maxX: -4.12, minZ: 3.22, maxZ: 4 }, // grandfather clock
  { minX: 2.1, maxX: 3.1, minZ: 3.28, maxZ: 4 }, // gramophone
  { minX: 4.6, maxX: 5, minZ: 1.73, maxZ: 3.8 }, // bookshelf
  { minX: 1.22, maxX: 1.88, minZ: -2.93, maxZ: -2.27 }, // button pedestal
  { minX: 2.6, maxX: 3.4, minZ: -6.5, maxZ: -5.7 }, // telescope
  { minX: -3.85, maxX: -1.85, minZ: -6.0, maxZ: -5.15 }, // bistro
  { minX: -4.8, maxX: -4.1, minZ: -6.65, maxZ: -5.95 }, // fir trees
  { minX: 4.1, maxX: 4.8, minZ: -6.65, maxZ: -5.95 },
];

export async function createRoom(
  ctx: WorldContext, onProgress?: (p: number) => void,
): Promise<Room> {
  const { renderer } = ctx;
  const progress = (p: number) => onProgress?.(clamp01(p));
  progress(0.01);

  const info = await loadInfo();
  const [model, lightmaps] = await Promise.all([
    loadModel((f) => progress(0.02 + f * 0.2)),
    loadLightmaps(info, renderer.capabilities.getMaxAnisotropy(), (f) => progress(0.22 + f * 0.18)),
  ]);

  const bodies = new Bodies(info.roots);
  const grain = grunge();
  const shared = createShared(bodies.texture, grain);
  const probes = createProbes(renderer);
  const glassEnv: GlassShared = { envOn: { value: probes.indoor.on.texture }, envOff: { value: probes.indoor.off.texture } };
  const kit = await createSurfaceKit(shared, glassEnv, probes.maxLod, (f) => progress(0.4 + f * 0.42));

  const group = new THREE.Group();
  group.name = 'room';
  const geometries: THREE.BufferGeometry[] = [];
  const materials = new Set<THREE.Material>();
  const useProbe = (m: LitMaterial) => {
    const set = m.userData.outdoor ? probes.outdoor : probes.indoor;
    m.envMap = set.on.texture;
    m.userData.envOff.value = set.off.texture;
  };

  for (const part of mergeModel(model, bodies)) {
    const lm = part.atlas >= 0 ? lightmaps[part.atlas] : null;
    const material = kit.material(part.cls, lm, part.atlas === 2 || part.atlas === -2);
    if ((material as LitMaterial).isMeshStandardMaterial) useProbe(material as LitMaterial);
    materials.add(material);
    geometries.push(part.geometry);
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.name = `${part.cls}|${part.atlas}`;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    if (part.cls === 'window') mesh.renderOrder = 2;
    if (part.cls === 'glass') mesh.renderOrder = 3;
    group.add(mesh);
  }

  // ---------------------------------------------------------------- moving parts and effects
  const marker = (name: string): Marker => info.markers.find((m) => m.name === name)!;
  const motion = createMotion(bodies);
  const flames = createFlames(shared, bodies, info.markers);
  const crystals = createCrystals(shared, glassEnv, probes.maxLod, bodies, marker('m_chandelier'));
  const fairy = createFairyLights(shared, bodies, info.markers);
  const balloons = createBalloons(shared);
  const clocks = createClocks(shared, bodies, info.markers);
  const champagne = createChampagne(shared, bodies, info.markers, group);
  const notes = createNotes(shared, bodies, info.markers);
  const seams = createSeams(shared, bodies);
  group.add(flames.group, fairy.group, balloons.group, seams.mesh);
  // ---------------------------------------------------------------- click targets
  const interactives: Interactive[] = [];
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  materials.add(hidden);
  const box = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    geometries.push(g);
    const mesh = new THREE.Mesh(g, hidden);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  };
  const target = (id: InteractionId, body: string) => {
    const g = new THREE.Group();
    g.name = `interact:${id}`;
    bodies.follow(body).add(g);
    interactives.push({ id, object: g });
    return g;
  };
  /** box around a loose object, from the bounds recorded in the model */
  const around = (parent: THREE.Object3D, body: string, pad = 0.03) => {
    const { min, max } = info.roots[body].extras as { min: number[]; max: number[] };
    box(parent, (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2,
      max[0] - min[0] + pad * 2, max[1] - min[1] + pad * 2, max[2] - min[2] + pad * 2);
  };
  box(target('switch', 'wall_s'), 0.85, 1.2, 3.93, 0.26, 0.34, 0.14);
  // A small amber locator lamp, so the switch can be found again in the dark.
  const pilotMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.8, 0.5) });
  const pilotGeometry = new THREE.SphereGeometry(0.0065, 10, 8);
  materials.add(pilotMaterial);
  geometries.push(pilotGeometry);
  const pilot = new THREE.Mesh(pilotGeometry, pilotMaterial);
  pilot.position.set(0.85, 1.146, 3.966);
  bodies.follow('wall_s').add(pilot);
  const button = target('button', 'int_button');
  box(button, 1.55, 1.18, -2.6, 0.44, 0.42, 0.44);
  box(button, 1.55, 0.55, -2.6, 0.34, 0.86, 0.34);
  around(target('ledger', 'loose_ledger'), 'loose_ledger', 0.04);
  around(target('phone', 'loose_phone'), 'loose_phone', 0.04);
  const gramophone = target('gramophone', 'loose_gramophone');
  around(gramophone, 'loose_gramophone', 0.02);
  box(target('clock', 'int_clock'), -4.5, 1.2, 3.6, 0.6, 2.4, 0.6);
  const bucket = target('champagne', 'loose_bucket');
  around(bucket, 'loose_bucket', 0.04);
  around(bucket, 'loose_bottle', 0.03);
  around(bucket, 'loose_glass0', 0.02);
  around(bucket, 'loose_glass1', 0.02);
  box(target('telescope', 'int_telescope'), 3.0, 0.95, -6.1, 0.66, 1.3, 0.9);
  box(target('fireplace', 'wall_w'), -4.74, 0.5, -0.5, 0.36, 0.95, 1.25);
  around(target('note', 'loose_guestcard'), 'loose_guestcard', 0.04);
  const doorTarget = new THREE.Group();
  doorTarget.name = 'interact:doors';
  group.add(doorTarget);
  for (const [name, x] of [['door_l', -0.6], ['door_r', 0.6]] as const) {
    const leaf = bodies.track(name);
    box(leaf, x, 1.5, -4.1, 1.22, 2.9, 0.14); // the leaves overlap, so the middle seam is clickable
    doorTarget.add(leaf);
  }
  interactives.push({ id: 'doors', object: doorTarget });

  // every group that rides on a body, then reflections for what was added by hand
  for (const g of bodies.groups) if (!g.parent) group.add(g);
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as LitMaterial | undefined;
    if (m?.isMeshStandardMaterial && !m.envMap) useProbe(m);
  });

  const anchors: RoomAnchors = {
    fire: new THREE.Vector3(-4.75, 0.35, -0.5),
    gramophone: new THREE.Vector3(2.55, 1.15, 3.45),
    clock: new THREE.Vector3(-4.5, 1.97, 3.6),
    champagne: new THREE.Vector3(-3.38, 0.75, -0.57),
    button: new THREE.Vector3(1.55, 1.15, -2.6),
    ledger: new THREE.Vector3(-2.62, 0.82, 3.45),
    telescope: new THREE.Vector3(3.0, 1.34, -6.1),
  };
  const anchored = (
    [['fire', 'wall_w'], ['gramophone', 'loose_gramophone'], ['champagne', 'loose_bucket'], ['ledger', 'loose_ledger']] as const
  ).map(([key, body]) => ({ v: anchors[key], home: anchors[key].clone(), body: bodies.id(body) }));

  // ---------------------------------------------------------------- state
  const fittings: Fittings = { doors: 0, lever: 1, recordAngle: 0, tonearm: 0, pendulum: 0, cloche: 0, cap: 0, night: 0 };
  let dark = 0;
  let doorGoal = 0, doorT = 0, leverGoal = 1, pressed = false, pressT = 0, playing = false, spin = 0, arm = 0, pokeAt = -100, now = 0;

  const lightHome = [
    { p: new THREE.Vector3(-4.55, 0.55, -0.5), body: bodies.id('wall_w') },
    { p: new THREE.Vector3(0, 2.7, 0), body: bodies.id('ceiling') },
    { p: new THREE.Vector3(4.6, 1.2, -2.15), body: bodies.id('loose_lamp_bed1') },
    { p: new THREE.Vector3(4.6, 1.2, 1.05), body: bodies.id('loose_lamp_bed2') },
    { p: new THREE.Vector3(-3.35, 1.1, 3.55), body: bodies.id('loose_lamp_desk') },
  ];
  const size = new THREE.Vector2();
  const flash = new THREE.Color();
  const hemiSky = shared.uHemiSky.value.clone();
  const hemiGround = shared.uHemiGround.value.clone();
  const auroraSky = new THREE.Color(0.16, 0.34, 0.42);

  const light = (lamps: number, fireLevel: number, unwrap: number, skyFlash: THREE.Color, off: number) => {
    const peak = Math.max(skyFlash.r, skyFlash.g, skyFlash.b);
    flash.copy(skyFlash).multiplyScalar(GAIN.flash / (1 + peak * 0.4));
    shared.uLamps.value = lamps;
    shared.uLampsCol.value.copy(GAIN.lamps).multiplyScalar(lamps);
    shared.uFire.value = fireLevel;
    shared.uFireCol.value.copy(GAIN.fire).multiplyScalar(fireLevel * (1 + off * NIGHT.fire));
    shared.uFlash.value.copy(flash);
    shared.uSkyCol.value.copy(GAIN.moon).multiplyScalar(1 + off * NIGHT.moon).add(flash);
    shared.uEnvMix.value = lamps;
    shared.uBox.value = 1 - clamp01(unwrap * 4);
    // Under the open sky the aurora fills in the shadows.
    shared.uUnwrap.value = unwrap;
    shared.uHemiSky.value.copy(hemiSky).lerp(NIGHT.sky, off).lerp(auroraSky, unwrap);
    shared.uHemiGround.value.copy(hemiGround).lerp(NIGHT.ground, off).multiplyScalar(1 + unwrap * 0.7);
    const pos = shared.uLightPos.value, col = shared.uLightCol.value;
    for (let i = 0; i < lightHome.length; i++) pos[i].copy(lightHome[i].p).applyMatrix4(bodies.world[lightHome[i].body]);
    col[0].setRGB(1.3, 0.55, 0.18).multiplyScalar(fireLevel * (1 + off * NIGHT.glow));
    col[1].setRGB(2.6, 1.9, 1.15).multiplyScalar(lamps);
    col[2].setRGB(0.55, 0.34, 0.17).multiplyScalar(lamps);
    col[3].copy(col[2]);
    col[4].copy(col[2]).multiplyScalar(0.8);
  };

  // ---------------------------------------------------------------- reflections
  progress(0.84);
  motion.update(0, 0, 0, fittings);
  balloons.update(0, 0);
  shared.uTime.value = 1.3;
  {
    const stage = new THREE.Scene();
    const dome = nightDome();
    stage.add(dome, group);
    stage.updateMatrixWorld(true);
    const inside = new THREE.Vector3(0.2, 1.6, 0.4), outside = new THREE.Vector3(0, 1.5, -5.4);
    notes.set(0);
    for (let pass = 0; pass < 2; pass++) {
      for (const [lamps, state] of [[1, 'on'], [0, 'off']] as const) {
        fittings.night = (1 - lamps) * NIGHT.fill;
        motion.update(0, 0, 0, fittings);
        light(lamps, 1, 0, flash.setRGB(0, 0, 0), 1 - lamps);
        // while capturing, both mix ends show the state being captured
        shared.uEnvMix.value = lamps;
        probes.capture(stage, inside, probes.indoor[state]);
        probes.capture(stage, outside, probes.outdoor[state]);
        progress(0.85 + (pass * 2 + (lamps ? 1 : 2)) * 0.03);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    stage.remove(group);
    dome.geometry.dispose();
    (dome.material as THREE.Material).dispose();
  }
  light(1, 1, 0, flash.setRGB(0, 0, 0), 0);
  fittings.night = 0;
  motion.update(0, 0, 0, fittings);
  progress(1);

  const room: Room = {
    group,
    interactives,
    colliders: COLLIDERS,
    anchors,

    update(s: FrameState) {
      const { dt, t } = s;
      now = t;
      shared.uTime.value = t;

      doorT = toward(doorT, doorGoal, dt / 1.7);
      fittings.doors = ease(doorT);
      fittings.lever = toward(fittings.lever, leverGoal, dt * 12);
      pressT = toward(pressT, pressed ? 1 : 0, dt / (pressed ? 1.5 : 1.1));
      fittings.cloche = ease(clamp01(pressT / 0.75));
      fittings.cap = ease(clamp01((pressT - 0.62) / 0.2));
      arm = toward(arm, playing ? 1 : 0, dt / 0.9);
      spin = toward(spin, playing ? 1 : 0, dt / 1.2);
      fittings.tonearm = ease(arm);
      fittings.recordAngle = (fittings.recordAngle + dt * spin * 3.49) % (Math.PI * 2);
      fittings.pendulum = Math.sin(t * Math.PI) * 0.085;
      dark = toward(dark, leverGoal < 0 ? 1 : 0, dt * 6);
      fittings.night = dark * NIGHT.fill;
      motion.update(s.unwrap, s.gravity, t, fittings);

      // firelight breathes; a poke makes it flare
      const age = t - pokeAt;
      const flare = age >= 0 && age < 4 ? 0.45 * Math.min(1, age * 5) * Math.exp(-age * 1.1) : 0;
      const flicker = 0.78 + 0.3 * noise(t * 5.3, 0.5) + 0.16 * noise(t * 13.7, 7.5) + flare;
      light(s.lamps, flicker, s.unwrap, s.flash, dark);

      renderer.getDrawingBufferSize(size);
      const pixelScale = size.y * 0.5;
      flames.update(t, pixelScale);
      champagne.update(t, dt, pixelScale);
      notes.set(spin * arm);
      balloons.update(t, s.gravity);
      pilot.visible = s.lamps < 0.5;
      seams.set(s.unwrap);
      for (const a of anchored) a.v.copy(a.home).applyMatrix4(bodies.world[a.body]);
    },

    setLampSwitch(on) {
      leverGoal = on ? 1 : -1;
    },
    setDoorsOpen(open) {
      doorGoal = open ? 1 : 0;
    },
    doorsOpenAmount: () => ease(doorT),
    pressButton() {
      pressed = true;
    },
    resetButton() {
      pressed = false;
    },
    setRecordPlaying(on) {
      playing = on;
    },
    popCork() {
      champagne.pop();
    },
    pokeFire() {
      pokeAt = now;
      flames.poke(now);
    },
    setClock(h, m, sec) {
      clocks.set(h, m, sec);
    },

    dispose() {
      for (const g of geometries) g.dispose();
      for (const g of balloons.geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const d of [
        ...flames.disposables, ...crystals.disposables, ...fairy.disposables, ...balloons.disposables, ...clocks.disposables,
        ...champagne.disposables, ...notes.disposables, ...seams.disposables,
      ]) d.dispose();
      for (const t of kit.textures) t.dispose();
      for (const l of lightmaps) for (const t of [l.lamps, l.fire, l.sky, l.ao]) t.dispose();
      grain.dispose();
      bodies.texture.dispose();
      probes.dispose();
      group.removeFromParent();
    },
  };
  return room;
}
