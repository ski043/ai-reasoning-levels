import * as THREE from "three";
import { CAT_HEAD_ASLEEP, CAT_HEAD_CURIOUS, type Quality } from "./layout";
import { setFlashUniforms } from "./flashUniforms";
import type { Flash } from "./types";
import { loadCatAsset, type CatAsset, type CatPart } from "./cat/asset";
import { createEyes, eyeUniforms } from "./cat/eyes";
import { shellGeometry, shellMaterial, skinMaterial, type FurStyle } from "./cat/fur";
import { createCatHairs, createPawHairs, thinOut } from "./cat/hairs";
import { lightUniforms, setLightLevels } from "./cat/light.glsl";
import { PawRig, PRESS_RADIUS } from "./cat/paw";
import { poseUniforms } from "./cat/skin.glsl";
import { clamp01, ease, easeInOut, limit, mix, Spring, SpringVector } from "./cat/springs";
import { randomizer, strandTexture } from "./cat/strands";
import { createWhiskers, whiskerUniforms } from "./cat/whiskers";

const DETAIL = {
  low: { shells: 10, pawShells: 8, hairs: 5000, pawHairs: 1200, segments: 3 },
  medium: { shells: 18, pawShells: 13, hairs: 14000, pawHairs: 3000, segments: 4 },
  high: { shells: 28, pawShells: 20, hairs: 26000, pawHairs: 5000, segments: 5 },
} as const;

const HEAD_FUR: FurStyle = { spacing: 0.052, lock: 0.42 };
const BODY_FUR: FurStyle = { spacing: 0.095, lock: 0.85 };
const PAW_FUR: FurStyle = { spacing: 0.1, lock: 0.5 };

/** Angles of the lids in degrees. Shut they meet, open they leave an almost round eye. */
const LID_SHUT = { upper: -12.5, lower: -10.5 };
const LID_OPEN = { upper: 64, lower: -47 };

/** Where the engine should draw the cat among other transparent things: before all of them. */
const RENDER_ORDER = -60;

const ONE = new THREE.Vector3(1, 1, 1);
const { degToRad } = THREE.MathUtils;

/** Something that happens now and then: twitches, blinks, small eye movements. */
class Now {
  private wait: number;
  constructor(private readonly random: () => number, private readonly min: number, private readonly max: number) {
    this.wait = min + random() * (max - min);
  }
  due(dt: number, rate = 1) {
    this.wait -= dt * rate;
    if (this.wait > 0) return false;
    this.wait = this.min + this.random() * (this.max - this.min);
    return true;
  }
}

/** Mitzi: a colossal black cat outside the snow globe. */
export class Cat {
  /** World coordinates; add it to the scene as it is. May be turned around the middle of the globe. */
  readonly group = new THREE.Group();
  readonly gaze = new THREE.Vector3(0, 1.62, -3);
  readonly headPosition = new THREE.Vector3();
  readonly paw = { position: new THREE.Vector3(), press: 0 };
  wake = 0;
  approach = 0;
  excitement = 0;
  pupilLight = 0.4;

  private readonly random = randomizer(2412);
  private readonly light;
  private readonly pose;
  private readonly pawPose;
  private readonly eyes = eyeUniforms();
  private readonly whiskers = whiskerUniforms();
  private readonly bones: THREE.Matrix4[];
  private readonly rig: PawRig;
  private readonly hairs: THREE.Mesh;
  private readonly pawHairs: THREE.Mesh;
  private readonly disposables: { dispose(): void }[] = [];

  // Slow states that follow the public targets.
  private readonly awake = new Spring(0);
  private readonly near = new Spring(0);
  private readonly thrill = new Spring(0);
  private readonly pupil = new Spring(0.3);

  private readonly headAt = new SpringVector(new THREE.Vector3(...CAT_HEAD_ASLEEP));
  private readonly headYaw = new Spring(0);
  private readonly headPitch = new Spring(0);
  private readonly headRoll = new Spring(0);
  private readonly lids = [new Spring(0), new Spring(0)];
  private readonly look = [new Spring(0), new Spring(0)]; // yaw and pitch of the eyes in the head
  private readonly ears = [
    { turn: new Spring(0), tilt: new Spring(0) },
    { turn: new Spring(0), tilt: new Spring(0) },
  ];
  private readonly tail = [new Spring(0), new Spring(0)]; // sway, lift
  private readonly whiskerLag = new SpringVector(new THREE.Vector3());
  private readonly furLag = new SpringVector(new THREE.Vector3());

  private onContact: () => void = () => {};
  private blink = Infinity; // seconds since a blink started
  private softBlink = Infinity;
  private sniffing = Infinity;
  private twitch = 0;
  private flick = 0;
  private breath = 0;
  private readonly fixation = new THREE.Vector2();
  private readonly tremor = new THREE.Vector2();
  private readonly nextBlink: Now;
  private readonly nextEar: Now;
  private readonly nextWhisker: Now;
  private readonly nextFlick: Now;
  private readonly nextSaccade: Now;

  // Scratch objects, so that a frame allocates nothing.
  private readonly inverse = new THREE.Matrix4();
  private readonly shift = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly headCentre: THREE.Vector3;
  private readonly headWas = new THREE.Vector3();
  private readonly localFlashes: Flash[] = Array.from({ length: 4 }, () => ({ position: new THREE.Vector3(), color: new THREE.Color() }));
  private readonly shownFlashes: Flash[] = [];

  static async load(opts: { quality: Quality; base?: string; onProgress?(f: number): void }): Promise<Cat> {
    const asset = await loadCatAsset(`${opts.base ?? "/assets/"}cat.bin`, (f) => opts.onProgress?.(f * 0.9));
    const cat = new Cat(asset, opts.quality);
    opts.onProgress?.(1);
    return cat;
  }

  private constructor(private readonly asset: CatAsset, quality: Quality) {
    const { header } = asset;
    const detail = DETAIL[quality];
    this.headCentre = new THREE.Vector3(...header.head.centre);
    this.bones = header.bones.map(() => new THREE.Matrix4());
    this.rig = new PawRig(header);
    this.light = lightUniforms(header);
    this.pose = poseUniforms(header, this.bones);
    this.pawPose = poseUniforms(header, this.rig.bones);
    const strands = strandTexture(quality);
    this.disposables.push(strands);

    const add = (mesh: THREE.Mesh, order: number) => {
      mesh.frustumCulled = false;
      mesh.renderOrder = RENDER_ORDER + order;
      mesh.matrixAutoUpdate = false;
      mesh.onBeforeRender = this.beforeRender;
      this.group.add(mesh);
      this.disposables.push(mesh.geometry, mesh.material as THREE.Material);
    };
    const skin = (part: CatPart, pose: typeof this.pose) => new THREE.Mesh(part.geometry, skinMaterial(part, this.light, pose, strands));
    const fur = (part: CatPart, pose: typeof this.pose, shells: number, style: FurStyle, which: "short" | "long" | "all" = "all") => {
      const layers = which === "short" ? 2 : 1;
      return new THREE.Mesh(shellGeometry(part, shells / layers, which), shellMaterial(part, this.light, pose, strands, shells, layers, style));
    };
    const { parts } = asset;

    // Opaque: the skin and the eyes. Then the coat from far to near, because it is blended.
    add(skin(parts.body, this.pose), 0);
    add(skin(parts.head, this.pose), 0);
    add(skin(parts.paw, this.pawPose), 0);
    add(createEyes(header, this.light, this.pose, this.eyes), 0);
    add(fur(parts.bodyFur, this.pose, detail.shells, BODY_FUR), 1);
    add(fur(parts.headFur, this.pose, detail.shells, HEAD_FUR, "long"), 2);
    add(fur(parts.headFur, this.pose, detail.shells, HEAD_FUR, "short"), 2);
    this.hairs = createCatHairs(asset, this.light, this.pose, detail.hairs, detail.segments);
    this.pawHairs = createPawHairs(asset, this.light, this.pawPose, detail.pawHairs, detail.segments);
    add(this.hairs, 3);
    add(createWhiskers(asset, this.light, this.pose, this.whiskers), 4);
    add(fur(parts.pawFur, this.pawPose, detail.pawShells, PAW_FUR), 5);
    add(this.pawHairs, 6);

    this.nextBlink = new Now(this.random, 3.5, 11);
    this.nextEar = new Now(this.random, 2.5, 9);
    this.nextWhisker = new Now(this.random, 2, 7);
    this.nextFlick = new Now(this.random, 2.5, 8);
    this.nextSaccade = new Now(this.random, 0.35, 1.7);
    this.move(1 / 60, 0);
  }

  get eyeOpen() {
    return clamp01((this.lids[0].value + this.lids[1].value) / 2);
  }

  /** The sign of trust: eyes close softly, stay shut for a moment and open slowly. */
  slowBlink() {
    this.softBlink = 0;
  }

  /** Raises a paw, wiggles, strikes the glass and slides off it: about 3.5 s. Returns false, and does nothing, during a bat. */
  bat(onContact: () => void): boolean {
    if (!this.rig.start()) return false;
    this.onContact = onContact;
    return true;
  }

  sniff() {
    this.sniffing = 0;
  }

  update(f: { dt: number; time: number; camera: THREE.Camera; flashes: readonly Flash[]; fire: number; night: number; tree: number }) {
    const dt = Math.min(f.dt, 0.1);
    this.group.updateWorldMatrix(true, false);
    this.inverse.copy(this.group.matrixWorld).invert();

    this.shownFlashes.length = Math.min(f.flashes.length, this.localFlashes.length);
    for (let i = 0; i < this.shownFlashes.length; i++) {
      const flash = (this.shownFlashes[i] = this.localFlashes[i]);
      flash.position.copy(f.flashes[i].position).applyMatrix4(this.inverse);
      flash.color.copy(f.flashes[i].color);
    }
    setFlashUniforms(this.light, this.shownFlashes);
    this.light.uTime.value = f.time;
    this.move(dt, f.time);
    setLightLevels(this.light, f.fire, f.tree, f.night, ease(0, 0.7, this.awake.value), f.time);
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }

  /** The hair needs to know the size of a pixel and where the eye is, for whichever camera draws it. */
  private readonly beforeRender: THREE.Object3D["onBeforeRender"] = (renderer, _scene, camera) => {
    const target = renderer.getRenderTarget();
    const height = target ? target.height : renderer.domElement.height;
    const pixel = 2 / (camera.projectionMatrix.elements[5] * height), eye = this.light.uEye.value;
    this.light.uPixel.value = pixel;
    eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse);
    thinOut(this.hairs, pixel * eye.distanceTo(this.headAt.value));
    thinOut(this.pawHairs, pixel * eye.distanceTo(this.rig.position));
  };

  private move(dt: number, time: number) {
    const batting = this.rig.effort;
    // A paw at the glass needs an awake cat close to it, whatever the engine asked for.
    this.awake.target = Math.max(clamp01(this.wake), this.rig.busy ? 1 : 0);
    this.near.target = Math.max(clamp01(this.approach), this.rig.busy ? 0.85 : 0);
    this.thrill.target = Math.max(clamp01(this.excitement), batting);
    const awake = clamp01(this.awake.step(dt, this.rig.busy ? 6 : 1.45));
    const near = this.near.step(dt, this.rig.busy ? 4.2 : 1.7);
    const thrill = this.thrill.step(dt, 6, 0.8);

    this.moveBreath(dt, awake);
    this.moveHead(dt, time, awake, near, thrill, batting);
    this.moveLids(dt, awake, thrill);
    this.moveGaze(dt, time, awake, thrill);
    this.moveEars(dt, time, awake, thrill);
    this.moveTail(dt, time, awake, thrill);
    this.moveWhiskers(dt, awake, thrill);

    const hit = this.rig.update(dt, time, this.shift, awake);
    this.pawPose.uGlass.value = this.rig.onGlass ? PRESS_RADIUS : 0;
    this.pawPose.uFurScale.value = this.rig.scale;
    this.paw.press = this.rig.press;
    this.paw.position.copy(this.rig.position).applyMatrix4(this.group.matrixWorld);
    if (hit) this.onContact();
  }

  private moveBreath(dt: number, awake: number) {
    this.breath += dt * mix(1.12, 1.75, awake); // radians: about 5.6 s asleep, 3.6 s awake
    // In a little faster than out, with a rest at the end.
    const s = Math.sin(this.breath + 0.35 * Math.sin(this.breath));
    this.pose.uBreath.value = (0.5 + 0.5 * s) * mix(0.62, 0.36, awake);
  }

  private moveHead(dt: number, time: number, awake: number, near: number, thrill: number, batting: number) {
    // The body creeps closer, the neck does the rest.
    this.shift.set(-2 * near, 0.4 * near + 0.35 * awake * (1 - near), 16.5 * near);
    this.bones[0].makeTranslation(this.shift.x, this.shift.y, this.shift.z);

    const breath = this.pose.uBreath.value;
    const [ax, ay, az] = CAT_HEAD_ASLEEP, [cx, cy, cz] = CAT_HEAD_CURIOUS;
    const target = this.headAt.target;
    target.set(mix(ax, cx, near), mix(ay - 1.1 * (1 - awake), cy, near) + 0.9 * awake * (1 - near), mix(az, cz, near));
    target.y += breath * mix(0.5, 0.25, awake);
    target.x += Math.sin(time * 0.31) * 0.25 * awake - batting * 2.6;
    target.y += Math.sin(time * 0.43 + 1) * 0.12 * awake - batting * 0.5;
    const sniff = this.sniffing < 1.8 ? Math.sin((this.sniffing / 1.8) * Math.PI) : 0;
    this.sniffing += dt;
    target.z += sniff * 0.9 - batting * 1.5;
    target.y += sniff * 0.5;
    this.headAt.step(dt, 5, 0.85);

    // Direction of the guest seen from the head; the head follows about half of it.
    this.v.copy(this.gaze).applyMatrix4(this.inverse).sub(this.headAt.value);
    const yaw = Math.atan2(this.v.x, this.v.z), pitch = -Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z));
    this.headYaw.target = awake * limit(yaw * 0.62, 0.55);
    this.headPitch.target = mix(0.17, limit(pitch * 0.62, 0.42), awake) - thrill * 0.03 - sniff * 0.08;
    this.headRoll.target = mix(0.055, 0.02 * Math.sin(time * 0.23), awake) + batting * 0.13;
    const pace = mix(1.6, 3.4, awake) + thrill * 2.5;
    this.euler.set(this.headPitch.step(dt, pace, 0.9), this.headYaw.step(dt, pace, 0.9), this.headRoll.step(dt, pace, 0.9), "YXZ");

    const head = this.bones[1];
    head.compose(this.headAt.value, this.q.setFromEuler(this.euler), ONE);
    head.multiply(this.m.makeTranslation(-this.headCentre.x, -this.headCentre.y, -this.headCentre.z));
    this.eyes.uHeadBone.value.copy(head);
    this.headPosition.copy(this.headAt.value).applyMatrix4(this.group.matrixWorld);

    // The nose works while sniffing.
    const work = sniff > 0 ? sniff * Math.sin(this.sniffing * 34) * 0.05 : 0;
    this.bones[4].copy(head).multiply(this.m.makeTranslation(0, work + sniff * 0.05, sniff * 0.08));

    // Whiskers and long fur come after the head.
    const speed = this.v.copy(this.headAt.value).sub(this.headWas).divideScalar(Math.max(dt, 1e-3));
    this.headWas.copy(this.headAt.value);
    if (speed.lengthSq() > 1e4) speed.set(0, 0, 0); // first frame
    this.whiskerLag.target.copy(speed).multiplyScalar(-0.035);
    this.whiskerLag.step(dt, 16, 0.25);
    this.whiskers.uWhiskerLag.value.copy(this.whiskerLag.value).clampLength(0, 0.6);
    this.furLag.target.copy(speed).multiplyScalar(-0.03);
    this.furLag.step(dt, 9, 0.35);
    this.pose.uSway.value.copy(this.furLag.value).clampLength(0, 0.45);
  }

  private moveLids(dt: number, awake: number, thrill: number) {
    if (awake > 0.85 && this.nextBlink.due(dt, 1 - 0.7 * thrill) && this.softBlink > 3) this.blink = 0;
    // Waking up: a slit first, one more blink, then open.
    let open = 0.30 * ease(0.10, 0.45, awake) + 0.70 * ease(0.62, 0.97, awake);
    this.blink += dt;
    if (this.blink < 0.11) open = 0;
    let frequency = 30;

    // Slow blink: down in half a second, shut for a while, half open, and only then all the way.
    const s = this.softBlink;
    this.softBlink += dt;
    if (s < 3) {
      const down = 1 - easeInOut(0, 0.75, s) + easeInOut(1.35, 2.7, s);
      open = Math.min(open, down * open);
      frequency = 14;
    }
    if (awake < 0.6) frequency = 7;
    this.lids[0].target = this.lids[1].target = open;
    const left = clamp01(this.lids[0].step(dt, frequency * 0.94)), right = clamp01(this.lids[1].step(dt, frequency));
    const upper = (o: number) => degToRad(mix(LID_SHUT.upper, LID_OPEN.upper + 5 * thrill, o));
    const lower = (o: number) => degToRad(mix(LID_SHUT.lower, LID_OPEN.lower - 4 * thrill, o));
    this.pose.uLids.value.set(lower(left), lower(right), upper(left), upper(right));
    const third = (o: number) => 0.62 * (1 - ease(0.18, 0.62, o)) * (s < 3 ? 0.7 : 1);
    this.eyes.uThirdLid.value.set(third(left), third(right));
  }

  private moveGaze(dt: number, time: number, awake: number, thrill: number) {
    // Where the eyes would have to point, measured in the head.
    const { centre } = this.asset.header.eye;
    this.m.copy(this.bones[1]).invert();
    this.v.copy(this.gaze).applyMatrix4(this.inverse).applyMatrix4(this.m).sub(this.headCentre);
    this.v.y -= centre[1];
    const yaw = Math.atan2(this.v.x, this.v.z), pitch = Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z));

    // Eyes jump: they rest on a point and correct it in quick steps.
    const off = Math.hypot(yaw - this.fixation.x, pitch - this.fixation.y);
    if (off > 0.03) this.fixation.set(yaw, pitch);
    if (this.nextSaccade.due(dt, 1 + thrill)) {
      this.fixation.set(yaw, pitch);
      this.tremor.set((this.random() - 0.5) * 0.034, (this.random() - 0.5) * 0.022);
    }
    this.look[0].target = limit(this.fixation.x + this.tremor.x, 0.5) * awake;
    this.look[1].target = limit(this.fixation.y + this.tremor.y, 0.36) * awake - 0.25 * (1 - awake);
    const lookYaw = this.look[0].step(dt, 42, 0.95), lookPitch = this.look[1].step(dt, 42, 0.95);

    const distance = Math.max(this.v.length(), 12);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      // Turned out a little further than geometry asks for: the lids open sideways, and a cat must not squint.
      this.euler.set(-lookPitch, lookYaw - side * (centre[0] / distance - 0.17), 0, "YXZ");
      const eye = this.eyes.uEyeToGroup.value[i];
      this.v.set(side * centre[0], centre[1], centre[2]).add(this.headCentre);
      eye.compose(this.v, this.q.setFromEuler(this.euler), ONE);
      eye.premultiply(this.bones[1]);
    }

    // Pupils: narrow in bright light, wide when something is exciting. They never stand quite still.
    let width = mix(0.60, 0.075, Math.pow(clamp01(this.pupilLight), 0.7));
    width = mix(width, 0.70, thrill * 0.92);
    width *= 1 + 0.045 * Math.sin(time * 2.3) * Math.sin(time * 0.71) + 0.02 * Math.sin(time * 7.1);
    this.pupil.target = width;
    const w = this.pupil.step(dt, width < this.pupil.value ? 7 : 4.5, 0.75);
    const round = ease(0.10, 0.55, w);
    this.eyes.uPupil.value.set(w, mix(0.70, 0.735, round), mix(1.05, 0.5, round), 0.35 + 0.9 * round);
  }

  private moveEars(dt: number, time: number, awake: number, thrill: number) {
    const { base } = this.asset.header.ear;
    const twitchy = this.nextEar.due(dt, mix(0.55, 1, awake));
    const which = this.random() < 0.5 ? 0 : 1;
    for (let i = 0; i < 2; i++) {
      const ear = this.ears[i];
      const side = i ? 1 : -1;
      if (twitchy && i === which) {
        ear.turn.kick((this.random() < 0.5 ? -1 : 1) * mix(5, 8, awake));
        ear.tilt.kick(-3 * this.random());
      }
      // turn > 0 looks outwards, tilt > 0 leans forward.
      const listen = 0.10 * Math.sin(time * 0.37 + i * 2.4) * Math.sin(time * 0.21 + i);
      ear.turn.target = mix(0.22, 0.02, awake) - 0.20 * thrill + listen * awake - this.near.value * 0.06;
      ear.tilt.target = mix(-0.10, 0.02, awake) + 0.10 * thrill;
      const turn = ear.turn.step(dt, 17, 0.42), tilt = ear.tilt.step(dt, 15, 0.45);
      this.v.set(side * base[0], base[1], base[2]).add(this.headCentre);
      this.euler.set(tilt, side * turn, -side * Math.abs(turn) * 0.18, "YXZ");
      const bone = this.bones[2 + i];
      bone.compose(this.v, this.q.setFromEuler(this.euler), ONE);
      bone.multiply(this.m.makeTranslation(-this.v.x, -this.v.y, -this.v.z)).premultiply(this.bones[1]);
    }
  }

  private moveTail(dt: number, time: number, awake: number, thrill: number) {
    if (this.nextFlick.due(dt, mix(0.35, 1, awake) + thrill)) this.flick = 1;
    this.flick = Math.max(0, this.flick - dt * 1.6);
    this.tail[0].target = Math.sin(time * 0.6) * 0.05 * awake + Math.sin(this.flick * 9) * this.flick * 0.22 + Math.sin(time * 3.1) * 0.10 * thrill;
    this.tail[1].target = this.flick * 0.16 + thrill * 0.06;
    const sway = this.tail[0].step(dt, 11, 0.5), lift = this.tail[1].step(dt, 11, 0.6);
    // Each joint turns the rest of the tail a little more than the one before.
    let parent = this.bones[0];
    const { tail } = this.asset.header;
    for (let i = 0; i < tail.length; i++) {
      const [x, y, z] = tail[i];
      const k = ((i + 1) / 5) ** 1.6;
      this.euler.set(-lift * k, sway * k * 1.3, 0);
      const bone = this.bones[5 + i];
      bone.makeRotationFromEuler(this.euler).setPosition(x, y, z);
      bone.multiply(this.m.makeTranslation(-x, -y, -z)).premultiply(parent);
      parent = bone;
    }
  }

  private moveWhiskers(dt: number, awake: number, thrill: number) {
    if (this.nextWhisker.due(dt, mix(0.6, 1, awake))) this.twitch = 1;
    this.twitch = Math.max(0, this.twitch - dt * 3);
    const sniff = this.sniffing < 1.8 ? 1 : 0;
    const w = this.whiskers.uWhiskers.value;
    w.x = Math.max(thrill, 0.45 * clamp01(this.near.value), 0.6 * sniff) * awake;
    w.y = 0.25 * thrill;
    w.z = Math.sin(this.twitch * 19) * this.twitch;
    w.w = 1 - awake;
  }
}
