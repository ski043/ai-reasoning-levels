// THE YEAR WHALE. Builds the animal and choreographs its two appearances: the full flight
// for the red button, and a far breach over the city at midnight.
import * as THREE from 'three';
import type { FrameState, WorldContext, YearWhale } from '../types';
import { ROOT_Z, buildWhaleGeometry, surfacePoint } from './anatomy';
import { createCargo } from './cargo';
import { createCompanions } from './companions';
import { createEffects } from './effects';
import { createEyes } from './eyes';
import { Motes } from './motes';
import { createSkinPattern } from './pattern';
import { Rig, type Pose } from './rig';
import { createLightUniforms, monotone, rng, smooth } from './shared';
import { createSkinDepthMaterial, createSkinMaterial, type SkinUniforms } from './skin';
import { Trajectory } from './trajectory';

export const FLY_DURATION = 28;
export const CAMEO_DURATION = 9;
/** The far breach is drawn larger than life so it still reads from 290 m. */
const CAMEO_SCALE = 1.8;

const SONGS = [5.3, 11.4, 18.1, 23.4];
const SPOUT_AT = 15.6;
const SPOUT_LENGTH = 2.2;
/** Golden motes shaken off over the open room. */
const SNOW_FROM = 16.8;
const SNOW_TO = 23.5;
const SLOW_BLINK_AT = 6.3;

/** Optional extras for tests and tuning; the app only needs the YearWhale contract. */
export interface YearWhaleDebug extends YearWhale {
  /** Seconds into the current flight or cameo, -1 when idle. */
  readonly time: number;
  readonly mesh: THREE.SkinnedMesh;
  /** Draws the animal alone, straight, at the origin, for looking at its anatomy. */
  inspect(t: number): void;
}

type Mode = 'idle' | 'fly' | 'cameo';

export function createYearWhale(ctx: WorldContext): YearWhaleDebug {
  const group = new THREE.Group();
  group.name = 'year-whale';
  group.visible = false;
  const body = new THREE.Group();
  group.add(body);

  const light = createLightUniforms();
  const pattern = createSkinPattern(Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy()));
  const uniforms: SkinUniforms = {
    ...light,
    uPattern: { value: pattern },
    uTime: { value: 0 },
    uSong: { value: 0 },
    uRipple: { value: -1 },
    uAlpha: { value: 1 },
    uGlow: { value: 1 },
    uHaze: { value: new THREE.Color().setRGB(0.028, 0.036, 0.075) },
  };

  const anatomy = buildWhaleGeometry();
  const rig = new Rig();
  const skinMaterial = createSkinMaterial(uniforms);
  const depthMaterial = createSkinDepthMaterial();
  const mesh = new THREE.SkinnedMesh(anatomy.geometry, skinMaterial);
  const depth = new THREE.SkinnedMesh(anatomy.geometry, depthMaterial);
  for (const m of [depth, mesh]) {
    m.bind(rig.skeleton, new THREE.Matrix4());
    m.frustumCulled = false;
  }
  depth.visible = false;
  // The depth pre-pass must come after the city and sky (renderOrder up to 8), or a
  // half-faded whale hides them and blends over black.
  depth.renderOrder = 9;
  mesh.renderOrder = 10;
  body.add(rig.container, depth, mesh);

  const eyes = createEyes(light, uniforms);
  for (const e of eyes.eyes) {
    e.mesh.renderOrder = 10;
    body.add(e.mesh);
  }
  const cargo = createCargo(light, uniforms);
  body.add(cargo.group);
  const fadeMaterials: THREE.Material[] = [];
  body.traverse((o) => {
    const material = (o as THREE.Mesh).material;
    if (material && o !== depth) for (const m of Array.isArray(material) ? material : [material]) if (!fadeMaterials.includes(m)) fadeMaterials.push(m);
  });

  const companions = createCompanions();
  group.add(companions.group);
  const cloudCentre = new THREE.Vector3(54, -10, -93);
  const effects = createEffects(cloudCentre);
  group.add(effects.group);
  const motes = new Motes(14000);
  group.add(motes.points);

  const glowBelow = effects.glow([0.05, 0.19, 0.6], 0.6);
  const glowSpout = effects.glow([1.5, 0.85, 0.24], 1);
  const glowSplashA = effects.glow([0.6, 1.1, 2.4], 1);
  const glowSplashB = effects.glow([0.6, 1.1, 2.4], 1);

  // ---- choreography ------------------------------------------------------

  const flight = new Trajectory(
    [
      { p: [-24, -96, -21] },
      { p: [-15, -50, -18], t: 0 },
      { p: [-11, -20, -15.8], t: 2.4 },
      { p: [-1.5, 2.1, -15.2], t: 5.9 },
      { p: [12.5, 9.5, -17.5], t: 8.5 },
      { p: [22, 18, -28], t: 10.1 },
      { p: [16.5, 23.5, -42], t: 11.5 },
      { p: [-2, 25.5, -49], t: 13.0 },
      { p: [-17, 25.5, -44], t: 14.15 },
      { p: [-25, 24.5, -33], t: 15.1 },
      { p: [-23, 23, -21], t: 16.15 },
      { p: [-15, 21.5, -11], t: 17.3 },
      { p: [0, 20.5, 0.5], t: 19.3 },
      { p: [13, 21.5, 10], t: 20.8 },
      { p: [29, 22.5, 9], t: 22.1 },
      { p: [42, 21.5, -4], t: 23.4 },
      { p: [50, 16, -30], t: 25.0 },
      { p: [55, 3, -63], t: 26.5 },
      { p: [59, -17, -96], t: 27.9 },
      { p: [65, -50, -142] },
    ],
    9,
    0.42,
  );
  // High enough that the breach and its splash clear the balcony railing when seen from inside.
  const breach = new Trajectory(
    [
      { p: [-96, -138, -306] },
      { p: [-72, -72, -302], t: 0 },
      { p: [-56, -22, -298], t: 1.9 },
      { p: [-40, 24, -294], t: 3.3 },
      { p: [-20, 48, -290], t: 4.8 },
      { p: [2, 38, -288], t: 6.1 },
      { p: [17, -4, -287], t: 7.3 },
      { p: [28, -58, -286], t: 9 },
      { p: [37, -118, -285] },
    ],
    4,
    0.3,
  );

  // Keyframes for the body language during the flight.
  const swimPhase = monotone([0, 6, 10, 19, 23, 28], [0, 11.5, 18, 31.5, 38, 50]);
  const swimAmp = monotone([0, 4, 7, 10.5, 17, 20, 24, 28], [1.15, 1, 0.55, 1.05, 0.85, 0.75, 1.1, 1.15]);
  const roll = monotone([0, 10, 12, 14.3, 16.3, 28], [0, 0, 0.24, 0.24, 0, 0]);
  // The fin on the room side folds back politely while passing the balcony.
  const sweepR = monotone([0, 3, 4.6, 8.8, 11, 17, 19, 23, 28], [0.2, 0.3, 0.82, 0.82, 0.05, 0.05, -0.12, 0, 0]);
  const sweepL = monotone([0, 6, 11, 17, 19, 23, 28], [0.1, 0.1, 0.05, 0.05, -0.12, 0, 0]);
  const raiseR = monotone([0, 4.6, 9, 11, 16.5, 18.8, 21.5, 23.5, 28], [0, -0.12, -0.12, 0, 0.05, 0.36, 0.3, 0, 0]);
  const raiseL = monotone([0, 6, 11, 16.5, 18.8, 21.5, 23.5, 28], [0, 0.05, 0, 0.05, 0.36, 0.3, 0, 0]);
  // The body follows the curve closely past the balcony, so the tail cannot swing into the room.
  const follow = monotone([0, 3, 5, 10.8, 13, 28], [0.85, 0.9, 1, 1, 0.82, 0.82]);
  const breachRoll = monotone([0, 2.2, 4.8, 7, 9], [0, 0, 1.25, 2.3, 2.5]);

  const pose: Pose = { d: 0, scale: 1, phase: 0, amp: 1, follow: 0.8, roll: 0, raiseL: 0, raiseR: 0, sweepL: 0, sweepR: 0 };

  let mode: Mode = 'idle';
  let time = 0;
  let clock = 0;
  let linger = 0;
  /** The bank of cloud the whale dives into; only the long flight raises it. */
  let cloud = 0;
  let songIndex = 0;
  let songStart = -100;
  let spouted = false;
  let burstIndex = 0;
  let splashIndex = 0;
  let sang = false;
  let dustCarry = 0;
  let riseCarry = 0;
  let spoutCarry = 0;
  let snowCarry = 0;
  let blinkAt = 3;
  let blinkStart = -100;
  let blinkLength = 0.3;
  const rand = rng(2027);

  const singers: ((p: THREE.Vector3) => void)[] = [];
  const spouters: ((p: THREE.Vector3) => void)[] = [];
  const head = new THREE.Vector3(0, -200, 0);
  const snoutRest = new THREE.Vector3(0, 0.2, 16.5);
  const mouthRest = new THREE.Vector3(0, -0.5, 19.5);
  const blowRest = surfacePoint(0.205, 0, new THREE.Vector3()).add(new THREE.Vector3(0, 0.1, 0));
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const blow = new THREE.Vector3();
  const headUp = new THREE.Vector3();
  const viewer = new THREE.Vector3();
  const watchAnchors = [new THREE.Vector3(), new THREE.Vector3()];
  const lanternAnchors = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const roomWarm = new THREE.Color().setRGB(0.28, 0.2, 0.15);

  let transparent = false;
  function setAlpha(alpha: number) {
    uniforms.uAlpha.value = alpha;
    const fade = alpha < 0.999;
    if (fade !== transparent) {
      transparent = fade;
      for (const m of fadeMaterials) m.transparent = fade;
      depth.visible = fade;
    }
    body.visible = alpha > 0.002;
  }

  // ---- particles -----------------------------------------------------------

  function emitStardust(dt: number, rate: number) {
    dustCarry += dt * rate;
    const { fluke, finTips, back } = anatomy.emitters;
    path().tangent(pose.d, tmp2);
    while (dustCarry >= 1) {
      dustCarry -= 1;
      const pick = rand();
      const list = pick < 0.46 ? fluke : pick < 0.72 ? finTips : back;
      rig.vertex(anatomy.geometry, list[(rand() * list.length) | 0], tmp);
      const c = rand();
      const r = c < 0.55 ? 0.9 : c < 0.82 ? 3.4 : 1.9;
      const g = c < 0.55 ? 1.9 : c < 0.82 ? 2.2 : 1.0;
      const b = c < 0.55 ? 3.6 : c < 0.82 ? 0.8 : 3.4;
      const s = pose.scale;
      motes.emit(
        tmp.x + (rand() - 0.5) * 0.8,
        tmp.y + (rand() - 0.5) * 0.8,
        tmp.z + (rand() - 0.5) * 0.8,
        (rand() - 0.5) * 1.1 - tmp2.x * 0.7,
        (rand() - 0.5) * 0.9 - tmp2.y * 0.5,
        (rand() - 0.5) * 1.1 - tmp2.z * 0.7,
        2.4 + rand() * rand() * 4.5,
        r,
        g,
        b,
        (0.09 + rand() * rand() * 0.34) * s,
        0.85,
        0.16,
        rand(),
      );
    }
  }

  /** Motes rising from the depths before the whale can be seen. */
  function emitRising(dt: number, rate: number) {
    riseCarry += dt * rate;
    while (riseCarry >= 1) {
      riseCarry -= 1;
      const gold = rand() < 0.4;
      motes.emit(
        -14 + rand() * 22,
        -12 + rand() * 10,
        -17 + rand() * 9,
        (rand() - 0.5) * 0.9,
        4 + rand() * rand() * 11,
        (rand() - 0.5) * 0.9,
        2.8 + rand() * 2.8,
        gold ? 3.2 : 0.8,
        gold ? 2.1 : 1.9,
        gold ? 0.8 : 3.6,
        0.07 + rand() * rand() * 0.2,
        0.35,
        -0.1,
        rand(),
      );
    }
  }

  function emitSpout(dt: number, rate: number) {
    spoutCarry += dt * rate;
    headUp.set(0, 1, 0).applyQuaternion(rig.bones[0].quaternion);
    while (spoutCarry >= 1) {
      spoutCarry -= 1;
      const pale = rand() < 0.16;
      const r = pale ? 3.4 : 3.6;
      const g = pale ? 2.9 : 1.75;
      const b = pale ? 2.0 : 0.36;
      const jet = rand() < 0.45;
      const up = jet ? 20 + rand() * 12 : 13 + rand() * 15;
      const spread = jet ? rand() * 1.5 : 2.5 + rand() * rand() * 7;
      const a = rand() * Math.PI * 2;
      motes.emit(
        blow.x + (rand() - 0.5) * 0.7,
        blow.y,
        blow.z + (rand() - 0.5) * 0.7,
        headUp.x * up + Math.cos(a) * spread,
        headUp.y * up,
        headUp.z * up + Math.sin(a) * spread,
        2.8 + rand() * 3.8,
        r,
        g,
        b,
        0.12 + rand() * rand() * 0.42,
        1.25,
        6,
        rand(),
      );
    }
  }

  /** Gold that has been shaken loose drifts down into the room and settles on the floor. */
  function emitSnow(dt: number, rate: number) {
    snowCarry += dt * rate;
    while (snowCarry >= 1) {
      snowCarry -= 1;
      const pale = rand() < 0.3;
      motes.emit(
        (rand() - 0.5) * 9.6,
        4.5 + rand() * rand() * 11,
        -6.5 + rand() * 10.2,
        (rand() - 0.5) * 0.5,
        -rand() * 0.5,
        (rand() - 0.5) * 0.5,
        11 + rand() * 7,
        pale ? 3.4 : 4.4,
        pale ? 3.0 : 2.4,
        pale ? 2.3 : 0.65,
        0.014 + rand() * rand() * 0.05,
        0.9,
        0.75 + rand() * 0.7,
        rand(),
        1,
      );
    }
  }

  /** A small starburst where the fountain breaks into sparks. */
  function starburst(x: number, y: number, z: number, r: number, g: number, b: number, count: number, speed: number, size: number) {
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const k = Math.sqrt(1 - u * u);
      const v = speed * (0.75 + rand() * 0.4);
      motes.emit(x, y, z, Math.cos(a) * k * v, u * v + 1, Math.sin(a) * k * v, 1.5 + rand() * 1.4, r, g, b, size * (0.6 + rand() * 0.8), 1.7, 3.6, rand());
    }
  }

  function splash(position: THREE.Vector3) {
    effects.splash(position);
    for (let i = 0; i < 1100; i++) {
      const a = rand() * Math.PI * 2;
      const spread = 2 + rand() * rand() * 22;
      const white = rand() < 0.5;
      motes.emit(
        position.x + Math.cos(a) * rand() * 7,
        position.y,
        position.z + Math.sin(a) * rand() * 7,
        Math.cos(a) * spread,
        6 + rand() * rand() * 38,
        Math.sin(a) * spread,
        1.6 + rand() * 2.6,
        white ? 2.6 : 0.7,
        white ? 3.0 : 1.7,
        white ? 3.8 : 4.0,
        0.7 + rand() * rand() * 1.9,
        0.8,
        9,
        rand(),
      );
    }
  }

  // ---- shared per-frame work -----------------------------------------------

  const path = () => (mode === 'cameo' ? breach : flight);

  function updateAnimal(dt: number, s: FrameState, song: number, cargoOn: boolean) {
    rig.pose(path(), pose);
    rig.transform(0, snoutRest, head);
    viewer.setFromMatrixPosition(ctx.camera.matrixWorld);
    const bone = rig.bones[0];

    // Blinking: a slow, fond one while passing the balcony, quick ones otherwise.
    if (time > blinkAt) {
      blinkStart = time;
      blinkLength = 0.28;
      blinkAt = time + 3.2 + rand() * 3.5;
    }
    const bt = (time - blinkStart) / blinkLength;
    const blink = bt < 0 || bt > 1 ? 0 : smooth(0, 0.35, bt) * (1 - smooth(0.6, 1, bt));
    for (const e of eyes.eyes) {
      e.uniforms.uBlink.value = blink;
      e.pose(bone.position, bone.quaternion, pose.scale, viewer, dt);
    }

    if (cargoOn) {
      for (let i = 0; i < 2; i++) rig.vertex(anatomy.geometry, anatomy.anchors.watch[i], watchAnchors[i]);
      for (let i = 0; i < 4; i++) rig.vertex(anatomy.geometry, anatomy.anchors.lanterns[i], lanternAnchors[i]);
      cargo.update(dt, clock, watchAnchors, lanternAnchors, bone.quaternion, pose.scale, s.storySeconds);
    }
    cargo.group.visible = cargoOn;
    uniforms.uSong.value = song;
  }

  function updateLight(s: FrameState) {
    light.uFlash.value.copy(s.flash).multiplyScalar(0.8);
    const near = 1 - smooth(20, 75, head.length());
    light.uRoomCol.value.copy(roomWarm).multiplyScalar(near * (0.35 + 0.65 * s.lamps));
  }

  // ---- the flight -------------------------------------------------------------

  function updateFly(dt: number, s: FrameState) {
    time += dt;
    const t = time;
    pose.d = flight.distanceAt(t);
    pose.scale = 1;
    pose.phase = swimPhase(t);
    pose.amp = swimAmp(t);
    pose.follow = follow(t);
    pose.roll = roll(t);
    pose.raiseL = raiseL(t);
    pose.raiseR = raiseR(t);
    pose.sweepL = sweepL(t);
    pose.sweepR = sweepR(t);

    // Song.
    let newSong = false;
    if (songIndex < SONGS.length && t >= SONGS[songIndex]) {
      songStart = SONGS[songIndex];
      songIndex++;
      newSong = true;
    }
    const st = t - songStart;
    const song = smooth(0, 0.45, st) * (1 - smooth(1.5, 3.3, st));
    uniforms.uRipple.value = st >= 0 && st < 3.3 ? -0.12 + st * 0.52 : -1;

    if (t >= SLOW_BLINK_AT && t - dt < SLOW_BLINK_AT) {
      blinkStart = t;
      blinkLength = 1.35;
      blinkAt = t + 5;
    }

    updateAnimal(dt, s, song, true);
    uniforms.uGlow.value = 1;
    setAlpha(smooth(0, 0.5, t) * (1 - smooth(26.1, 27.9, t)));

    if (newSong) {
      rig.transform(0, mouthRest, tmp);
      effects.song(tmp);
      const p = head.clone();
      for (const cb of singers) cb(p);
    }

    // Spout.
    rig.transform(0, blowRest, blow);
    if (!spouted && t >= SPOUT_AT) {
      spouted = true;
      const p = blow.clone();
      for (const cb of spouters) cb(p);
    }
    const sp = t - SPOUT_AT;
    if (sp >= 0 && sp < SPOUT_LENGTH) emitSpout(dt, 1500 * smooth(0, 0.2, sp) * (1 - smooth(1.3, SPOUT_LENGTH, sp)));
    glowSpout.set(blow, 6.5, sp < 0 ? 0 : smooth(0, 0.2, sp) * (1 - smooth(1.1, 2.8, sp)) * 0.42);
    while (burstIndex < 7 && sp >= 0.55 + burstIndex * 0.2) {
      const i = burstIndex++;
      const a = i * 2.4;
      const gold = i % 3 !== 2;
      starburst(
        blow.x + Math.cos(a) * (2.2 + (i % 3)),
        blow.y + 9 + (i % 4) * 1.6,
        blow.z + Math.sin(a) * (2.2 + (i % 3)),
        gold ? 5.2 : 1.2,
        gold ? 3.0 : 3.4,
        gold ? 0.8 : 4.6,
        110,
        11,
        0.24,
      );
    }

    if (t > SNOW_FROM && t < SNOW_TO) emitSnow(dt, 170 * smooth(SNOW_FROM, SNOW_FROM + 1.2, t) * (1 - smooth(SNOW_TO - 2, SNOW_TO, t)));

    if (t > 0.6 && t < 27) emitStardust(dt, 430 * (1 - smooth(25.5, 27, t)));
    if (t < 4.6) emitRising(dt, 330 * smooth(0, 0.8, t) * (1 - smooth(3.4, 4.6, t)));
    glowBelow.set(tmp.set(-6, -10, -16.5), 19, smooth(0.1, 1.8, t) * (1 - smooth(3.4, 6.2, t)) * 0.55);

    companions.group.visible = true;
    companions.update(clock, t, pose.d, flight, smooth(1, 3, t) * (1 - smooth(25.8, 27.7, t)));
    cloud = smooth(22.6, 25.4, t);
    effects.clouds(cloud);
    updateLight(s);

    if (t >= FLY_DURATION) {
      mode = 'idle';
      linger = 0;
      body.visible = false;
      companions.group.visible = false;
      glowSpout.set(blow, 1, 0);
    }
  }

  // ---- the far breach ----------------------------------------------------------

  function updateCameo(dt: number, s: FrameState) {
    time += dt;
    const t = time;
    pose.d = breach.distanceAt(t);
    pose.scale = CAMEO_SCALE;
    pose.phase = t * 1.7;
    pose.amp = 0.9;
    pose.follow = 0.85;
    pose.roll = breachRoll(t);
    pose.raiseL = 0.3 * smooth(2, 4, t);
    pose.raiseR = 0.5 * smooth(2.4, 4.6, t);
    pose.sweepL = -0.1;
    pose.sweepR = -0.25;
    const st = t - 3.4;
    const song = smooth(0, 0.45, st) * (1 - smooth(1.8, 3.6, st));
    uniforms.uRipple.value = st >= 0 && st < 3.3 ? -0.12 + st * 0.52 : -1;
    updateAnimal(dt, s, song, false);
    uniforms.uGlow.value = 2.3;
    setAlpha(smooth(0, 0.7, t) * (1 - smooth(8.1, 9, t)));
    if (!sang && st >= 0) {
      sang = true;
      const p = head.clone();
      for (const cb of singers) cb(p);
    }
    if (splashIndex === 0 && t >= 2.05) {
      splashIndex = 1;
      splash(tmp.set(-53, -18, -297));
    } else if (splashIndex === 1 && t >= 7.35) {
      splashIndex = 2;
      splash(tmp.set(17, -18, -287));
    }
    glowSplashA.set(tmp.set(-53, -16, -297), 44, 0.75 * smooth(1.7, 2.1, t) * (1 - smooth(2.2, 4.2, t)));
    glowSplashB.set(tmp.set(17, -16, -287), 50, 0.8 * smooth(7.1, 7.45, t) * (1 - smooth(7.6, 9, t)));
    if (t > 1.6 && t < 8) emitStardust(dt, 190);
    updateLight(s);
    if (t >= CAMEO_DURATION) {
      mode = 'idle';
      linger = 0;
      body.visible = false;
      glowSplashA.set(tmp, 1, 0);
      glowSplashB.set(tmp, 1, 0);
    }
  }

  function begin(next: Mode) {
    effects.reset();
    cloud = 0;
    mode = next;
    time = 0;
    songIndex = 0;
    songStart = -100;
    spouted = false;
    burstIndex = 0;
    splashIndex = 0;
    sang = false;
    dustCarry = riseCarry = spoutCarry = snowCarry = 0;
    blinkAt = 3;
    blinkStart = -100;
    group.visible = true;
    cargo.reset();
    body.visible = false;
    companions.group.visible = false;
    uniforms.uSong.value = 0;
    uniforms.uRipple.value = -1;
    // Pose at once so nothing flashes at a stale spot before the first update.
    pose.d = path().distanceAt(0);
    pose.scale = next === 'cameo' ? CAMEO_SCALE : 1;
    rig.pose(path(), pose);
    rig.transform(0, snoutRest, head);
  }

  return {
    group,
    mesh,
    duration: FLY_DURATION,
    position: head,
    get flying() {
      return mode === 'fly';
    },
    get time() {
      return mode === 'idle' ? -1 : time;
    },
    fly() {
      if (mode === 'fly') return;
      if (mode === 'cameo') motes.clear();
      begin('fly');
    },
    cameo() {
      if (mode !== 'idle') return;
      begin('cameo');
    },
    stop() {
      mode = 'idle';
      time = 0;
      motes.clear();
      effects.reset();
      cloud = 0;
      body.visible = false;
      companions.group.visible = false;
      group.visible = false;
    },
    update(s) {
      if (!group.visible) return;
      const dt = s.dt;
      clock += dt;
      uniforms.uTime.value = clock;
      if (mode === 'fly') updateFly(dt, s);
      else if (mode === 'cameo') updateCameo(dt, s);
      motes.update(dt);
      effects.update(dt, clock);
      if (mode === 'idle') {
        // The golden motes and the cloud outlast the whale for a little while.
        linger += dt;
        cloud = Math.max(0, cloud - dt / 4);
        effects.clouds(cloud);
        if (!motes.alive && !effects.busy && linger > 4) {
          group.visible = false;
          effects.reset();
        }
      }
    },
    onSing(cb) {
      singers.push(cb);
    },
    onSpout(cb) {
      spouters.push(cb);
    },
    inspect(t) {
      mode = 'idle';
      group.visible = true;
      body.visible = true;
      companions.group.visible = false;
      effects.reset();
      motes.clear();
      clock = t;
      time = t;
      uniforms.uTime.value = t;
      const straight = new Trajectory(
        [
          { p: [0, 0, -120] },
          { p: [0, 0, -60], t: 0 },
          { p: [0, 0, ROOT_Z], t: 5 },
          { p: [0, 0, 70], t: 10 },
          { p: [0, 0, 130] },
        ],
        0,
        0,
      );
      // Find the distance at which the eye sits at its model position.
      let d = straight.distanceAt(5);
      for (let i = 0; i < 4; i++) d += ROOT_Z - straight.position(d, tmp).z;
      Object.assign(pose, { d, scale: 1, phase: t, amp: 0.35, follow: 0.8, roll: 0, raiseL: 0, raiseR: 0, sweepL: 0, sweepR: 0 });
      rig.pose(straight, pose);
      rig.transform(0, snoutRest, head);
      viewer.setFromMatrixPosition(ctx.camera.matrixWorld);
      for (let k = 0; k < 40; k++) for (const e of eyes.eyes) e.pose(rig.bones[0].position, rig.bones[0].quaternion, 1, viewer, 0.1);
      for (let i = 0; i < 2; i++) rig.vertex(anatomy.geometry, anatomy.anchors.watch[i], watchAnchors[i]);
      for (let i = 0; i < 4; i++) rig.vertex(anatomy.geometry, anatomy.anchors.lanterns[i], lanternAnchors[i]);
      cargo.group.visible = true;
      cargo.reset();
      for (let k = 0; k < 90; k++) cargo.update(1 / 30, t, watchAnchors, lanternAnchors, rig.bones[0].quaternion, 1, -12);
      setAlpha(1);
      uniforms.uGlow.value = 1;
      light.uRoomCol.value.copy(roomWarm).multiplyScalar(0.4);
    },
    dispose() {
      anatomy.geometry.dispose();
      skinMaterial.dispose();
      depthMaterial.dispose();
      pattern.dispose();
      rig.skeleton.dispose();
      eyes.dispose();
      cargo.dispose();
      companions.dispose();
      effects.dispose();
      motes.dispose();
      group.removeFromParent();
    },
  };
}
