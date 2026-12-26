import * as THREE from "three";
import type { Night } from "@/lib/booking/types";
import type { Assets } from "./assets";
import { type Materials, build } from "./materials";
import type { Piece } from "./party";
import {
  canvasTexture, drawBoard, drawBook, drawDial, drawMural, drawPhoto, drawPlaque, drawSign, drawSleeve,
} from "./pictures";
import { at, shared } from "./shared";
import { type Mode, clamp01, smooth } from "./time";

const TAU = Math.PI * 2;
const SECOND = TAU / 60;
/** The lamps are turned down a little, so that the sky can be seen. */
const EVENING = 0.72;
/** Which of the leaning records stands in front. */
const FRONT = 5;

/**
 * Where a second hand stands: it jumps at every full second and quivers after.
 * One second before midnight it has just jumped, and quivers for ever.
 */
function ticks(t: number): number {
  const n = Math.max(-1, Math.floor(t));
  const f = Math.max(-0.05, t - n);
  const early = smooth(0.95, 1, f);
  return n + early + 0.55 * Math.exp(-Math.abs(f) * 13) * Math.sin(f * 46) * (1 - early);
}

/** A value that follows its target like something with weight. */
class Eased {
  value: number;
  target: number;
  private speed = 0;

  constructor(start: number, private readonly stiff = 60, private readonly damp = 13) {
    this.value = this.target = start;
  }

  update(dt: number): number {
    const steps = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.speed += ((this.target - this.value) * this.stiff - this.speed * this.damp) * h;
      this.value += this.speed * h;
    }
    return this.value;
  }
}

export class Clockwork {
  readonly object = new THREE.Group();
  /** How far each pair of balcony doors stands open. */
  readonly doors = [new Eased(0, 14, 7.5), new Eased(1, 14, 7.5)];
  readonly doorOpen = [{ value: 0 }, { value: 1 }];
  private readonly lamp = new Eased(1, 260, 24);
  private readonly press = new Eased(0, 300, 20);
  private readonly pieces: Piece[] = [];
  private readonly levers: THREE.Object3D[] = [];
  private readonly leaves: { leaf: THREE.Object3D; side: number; hand: number }[] = [];
  private readonly record: THREE.Object3D;
  private spin = 0;
  private push = 0;
  private readonly board;

  constructor(assets: Assets, private readonly materials: Materials, nights: Night[]) {
    const get = (name: string) => materials.get(name);
    const add = (name: string, parent: THREE.Object3D = this.object) => {
      const part = build(assets, name, get);
      parent.add(part);
      return part;
    };

    // The great dial. Seen from inside, its hands go the other way round.
    const hour = add("hand_hour");
    const minute = add("hand_minute");
    const second = add("hand_second");
    hour.position.copy(at(0, 4.66, 2.8));
    minute.position.copy(at(0, 4.62, 2.8));
    second.position.copy(at(0, 4.58, 2.8));
    const centre = add("gear_centre");
    const third = add("gear_third");
    const escape = add("gear_escape");
    centre.position.copy(at(0, 4.06, 2.8));
    third.position.copy(at(0.283, 4.06, 3.083));
    escape.position.copy(at(0.283, 4.06, 3.333));
    for (const g of [third, escape]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 12), get("iron"));
      pin.rotation.x = Math.PI / 2;
      pin.position.z = -0.02;
      g.add(pin);
    }
    const pendulum = add("pendulum");
    pendulum.position.copy(at(0, 4.2, 2.8));
    this.pieces.push({
      object: pendulum,
      update: (t) => {
        const s = ticks(t);
        second.rotation.z = s * SECOND;
        minute.rotation.z = (Math.max(t, -1) * SECOND) / 60;
        hour.rotation.z = (Math.max(t, -1) * SECOND) / 720;
        const g = s * 0.42;
        centre.rotation.z = g * (24 / 40);
        third.rotation.z = -g + 0.13;
        escape.rotation.z = g * (24 / 16) + 0.05;
        pendulum.rotation.z = 0.22 * Math.cos(Math.PI * (t + 1));
      },
    });

    // The red button.
    const button = add("button");
    const tilt = (24 * Math.PI) / 180;
    this.pieces.push({
      object: button,
      update: () => {
        const down = this.press.value * 0.026;
        button.position.set(0, 1.005 + (0.036 - down) * Math.cos(tilt), -3.72 + (0.036 - down) * Math.sin(tilt));
        button.rotation.x = tilt;
      },
    });

    // Two switches for the same lamps: one by the bed, one by the balcony.
    for (const [place, turn] of [[at(-2.72, -4.502, 1.28), Math.PI], [at(4.80, 4.498, 1.28), 0]] as const) {
      const holder = new THREE.Group();
      holder.position.copy(place);
      holder.rotation.y = turn;
      this.levers.push(add("switch_lever", holder));
      this.object.add(holder);
    }

    [-1, 1].forEach((x, side) => {
      for (const hand of [-1, 1]) {
        const leaf = new THREE.Group();
        add("door_leaf", leaf);
        add("door_glass", leaf);
        leaf.position.set(x * 3.75 + hand * 0.75, 0, -4.707);
        this.leaves.push({ leaf, side, hand });
        this.object.add(leaf);
      }
    });

    this.record = add("record");
    this.record.position.copy(at(3.38, -4.22, 0.971));

    // Everything with writing or paint on it.
    const show = (name: string, w: number, h: number, draw: Parameters<typeof canvasTexture>[2], extra = {}) => {
      const picture = canvasTexture(w, h, draw);
      this.object.add(build(assets, name, () => materials.picture(picture.texture, extra)));
      return picture;
    };
    this.board = show("screen_board", 1100, 800, drawBoard(nights), { rough: 0.3, glow: [0.9, 0.8, 0.7], glowAlways: 0.75 });
    show("screen_book", 1024, 720, drawBook, { rough: 0.85 });
    show("screen_button", 512, 256, drawPlaque, { metal: 0.6, rough: 0.35, tint: [1.2, 1.1, 1] });
    show("screen_sign", 256, 540, drawSign, { rough: 0.6 });
    show("screen_photo", 420, 512, drawPhoto, { rough: 0.5 });
    show("screen_mural", 1536, 910, drawMural, { rough: 0.55 });
    this.wallClocks(assets);

    // The cover of the first record in the row, leaning against the wall.
    const cover = canvasTexture(512, 512, drawSleeve).texture;
    cover.flipY = true;
    const sleeve = new THREE.Mesh(new THREE.PlaneGeometry(0.306, 0.306).rotateY(Math.PI).translate(0, 0.155, -0.0052), materials.picture(cover, { rough: 0.55 }));
    sleeve.position.copy(at(2.88 + FRONT * 0.004, -4.40 + FRONT * 0.013, 0.836));
    sleeve.rotation.set((-(9 + FRONT) * Math.PI) / 180, (FRONT * 1.3 * Math.PI) / 180, 0, "YXZ");
    this.object.add(sleeve);
  }

  private wallClocks(assets: Assets): void {
    const iron = this.materials.get("iron");
    const red = this.materials.get("ribbon.red");
    const seconds: THREE.Object3D[] = [];
    for (let i = 0; i < 9; i++) {
      const picture = canvasTexture(320, 320, drawDial(i));
      const dial = build(assets, `screen_dial${i}`, () => this.materials.picture(picture.texture, { rough: 0.35, disc: true }));
      this.object.add(dial);
      const box = new THREE.Box3().setFromObject(dial);
      const r = (box.max.y - box.min.y) / 2;
      const middle = box.getCenter(new THREE.Vector3());
      const hand = (length: number, width: number, lift: number, material: THREE.Material) => {
        const g = new THREE.BoxGeometry(0.0015, length * 1.18, width);
        g.translate(0, length * 0.41, 0);
        const mesh = new THREE.Mesh(g, material);
        mesh.position.copy(middle);
        mesh.position.x -= lift;
        this.object.add(mesh);
        return mesh;
      };
      hand(r * 0.48, r * 0.055, 0.003, iron).rotation.x = -0.02;
      hand(r * 0.70, r * 0.040, 0.005, iron).rotation.x = -0.006;
      seconds.push(hand(r * 0.76, r * 0.016, 0.007, red));
    }
    this.pieces.push({
      object: this.object,
      update: (t) => {
        const angle = ticks(t) * SECOND;
        for (const s of seconds) s.rotation.x = angle;
      },
    });
  }

  setNights(nights: Night[]): void {
    this.board.redraw(drawBoard(nights));
  }

  get lampsOn(): boolean {
    return this.lamp.target > 0.5;
  }

  set lampsOn(on: boolean) {
    this.lamp.target = on ? 1 : 0;
  }

  pushRecord(): void {
    this.push = 1;
  }

  update(dt: number, t: number, mode: Mode, midnight: number): void {
    this.press.target = mode === "still" ? 0 : 1;
    this.press.update(dt);
    this.lamp.update(dt);
    // The hotel dims its lamps for midnight, whatever the switch says.
    shared.uLamp.value = clamp01(this.lamp.value) * midnight * EVENING;
    for (const lever of this.levers) lever.rotation.x = 0.42 - 0.84 * clamp01(this.lamp.value);
    this.doors.forEach((door, i) => (this.doorOpen[i].value = clamp01(door.update(dt))));
    for (const { leaf, side, hand } of this.leaves) {
      const angle = this.doors[side].value * 1.54;
      leaf.rotation.y = hand < 0 ? -angle : Math.PI + angle;
    }
    this.push = Math.max(0, this.push - dt / 2.6);
    this.spin += dt * 6 * this.push ** 0.7;
    this.record.rotation.y = -this.spin - (t + 1) * 8.17;
    for (const piece of this.pieces) piece.update?.(t);
  }
}
