// What the engine adds to each room level: the effects, and the objects that
// move or change (stockings, parcels, candles, the button, the train...).

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Assets, Probe, V3 } from "./assets";
import type { Painted } from "./canvases";
import {
  ALWAYS, FIRELIGHT, LAMPS, TWINKLE, type Ctx, type Flame, type FxShared, type Glow,
  fire, flameCloud, footprints, glowCloud, globeGlass, panes, puffs, setFlame, skirt, snow,
} from "./effects";
import { cubeUniforms, mixProbes, type CubeUniforms, type Shared } from "./materials";
import type { Level } from "./world";

export interface Canvases {
  board: Painted;
  ledger: Painted;
  clock: Painted;
  painting: Painted;
  letter: Painted;
  sign: Painted;
  plaque: Painted;
  stockings: Painted[];
  parcels: Painted[];
}

/** What the decorations should currently show. The same for every level. */
export interface DecorState {
  /** One entry per mantel hook: null hides the name tag. */
  stockingNames: (string | null)[];
  /** Waiting-list parcels: when each appeared (seconds), or null. */
  parcels: (number | null)[];
  /** Burning hold candles: remaining share 0..1, or null. */
  holds: (number | null)[];
  buttonPress: number;
  music: boolean;
  trainAngle: number;
  /** Strength of the floating (and shaking) from the button. */
  float: number;
  bursts: { at: V3; time: number }[];
}

const PARCEL_COLORS = ["ribbon_gold", "ribbon_red", "ribbon_white", "ribbon_gold", "ribbon_red", "ribbon_white"];
const STOCKING_COLORS = ["#a82533", "#2f6644", "#d8ccb2", "#8e1f2c", "#3a5a82"];

export class Decor {
  private level: Level;
  private assets: Assets;
  private shared: Shared;
  private probes: Record<string, Probe>;

  private stockings: { group: THREE.Group; tag: THREE.Mesh; home: THREE.Vector3 }[] = [];
  private parcels: { group: THREE.Group; home: THREE.Vector3; spin: number }[] = [];
  private holdWax: THREE.Mesh[] = [];
  private holdFlames!: THREE.Mesh;
  private button!: THREE.Mesh;
  private buttonHome = 0;
  private train: { group: THREE.Group; cube: CubeUniforms; offset: number }[] = [];
  private figurine!: THREE.Group;
  private burst!: THREE.Mesh;

  constructor(level: Level, assets: Assets, shared: Shared, fx: FxShared, canvases: Canvases, snowFlakes: number) {
    this.level = level;
    this.assets = assets;
    this.shared = shared;
    this.probes = assets.probes;
    const ctx: Ctx = { shared, level: level.uniforms, fx, order: level.order };
    this.addEffects(ctx, snowFlakes);
    this.addOrnaments();
    this.addButton(ctx);
    this.addPaintedThings(canvases);
    this.addStockings(canvases);
    this.addParcels(canvases);
    this.addHoldCandles(ctx);
    this.addTrain();
    this.addMusicBox();
    this.burst = makeBurst(ctx);
    level.add(this.burst);
  }

  // ── a small lit material for things baked nowhere ──

  private lit(
    probe: string | CubeUniforms,
    color: string,
    extra: {
      rough?: number; metal?: number; sheen?: number; tex?: string; normal?: string; double?: boolean;
      map?: THREE.Texture; alphaCut?: boolean; self?: { value: number };
    } = {},
  ): THREE.ShaderMaterial {
    const { map, alphaCut, self, ...spec } = extra;
    return this.level.kit.make({
      spec: { color, rough: 0.7, ...spec },
      light: "probe",
      cube: typeof probe === "string" ? cubeUniforms(this.probes[probe]) : probe,
      map,
      alphaCut,
      self,
    });
  }

  private place<T extends THREE.Object3D>(object: T, at: V3, parent?: THREE.Object3D): T {
    object.position.set(...at);
    if (parent) parent.add(object);
    else this.level.add(object);
    return object;
  }

  // ── effects ──

  private addEffects(ctx: Ctx, snowFlakes: number): void {
    const a = this.assets.manifest.anchors;
    const level = this.level;

    const bulbs: Glow[] = a.fairy.map(([x, y, z, group], i) => ({
      at: [x, y, z],
      color: group === "tree" && i % 4 === 0 ? "#ff6a4a" : group === "tree" && i % 4 === 2 ? "#ffd27a" : "#ffbe5c",
      strength: 1,
      size: 0.055,
      kind: TWINKLE,
      shell: group === "shell",
    }));
    level.add(glowCloud(ctx, bulbs, 7, 0.32));

    const halos: Glow[] = [];
    for (const s of a.sconces) halos.push({ at: [s[0], s[1], s[2]], color: "#ffac52", strength: 0.6, size: 0.3, kind: LAMPS, shell: true });
    for (const c of a.candles) {
      halos.push({
        at: [c[0], c[1] + 0.02, c[2]],
        color: "#ffa446",
        strength: 0.35,
        size: c[4] === "lamps" ? 0.17 : 0.14,
        kind: c[4] === "lamps" ? LAMPS : ALWAYS,
        shell: c[5] === "shell_roof",
      });
    }
    halos.push({ at: a.bedsideLamp, color: "#ffb566", strength: 0.22, size: 0.5, kind: LAMPS });
    halos.push({ at: [a.star[0] - 0.02, a.star[1], a.star[2] + 0.06], color: "#ffcf72", strength: 0.55, size: 0.36, kind: ALWAYS });
    halos.push({ at: [a.fire.c[0] - 0.22, 0.56, a.fire.c[2]], color: "#ff6a18", strength: 0.16, size: 0.95, kind: FIRELIGHT });
    halos.push({ at: a.lampPost, color: "#ffa640", strength: 0.75, size: 0.75, kind: ALWAYS });
    halos.push({ at: a.doorLantern, color: "#ffa640", strength: 0.6, size: 0.55, kind: LAMPS, shell: true });
    halos.push({ at: [a.deerNose[0], a.deerNose[1], a.deerNose[2] + 0.02], color: "#ff1c0c", strength: 1.4, size: 0.17, kind: TWINKLE });
    halos.push({ at: a.globe.c, color: "#ffb060", strength: 0.05, size: 0.42, kind: ALWAYS });
    level.add(glowCloud(ctx, halos, 0, 0.55));

    const flames: Flame[] = a.candles.map((c) => ({
      at: [c[0], c[1] - 0.012, c[2]],
      height: 0.062 * c[3],
      lamps: c[4] === "lamps",
      shell: c[5] === "shell_roof",
    }));
    level.add(flameCloud(ctx, flames));

    level.add(fire(ctx, a));
    level.add(
      puffs(ctx, { origin: a.smoke, drift: [0.9, 0, 0.35], count: 18, rate: 0.085, rise: 2.0, from: 0.11, to: 0.6, wobble: 0.14, opacity: 0.2, tint: "#8d9ac0" }),
    );
    level.add(
      puffs(ctx, { origin: a.steam, drift: [0.02, 0, 0], count: 9, rate: 0.22, rise: 0.22, from: 0.012, to: 0.05, wobble: 0.022, opacity: 0.16, tint: "#cfc4b4" }),
    );
    level.add(snow(ctx, snowFlakes));
    level.add(globeGlass(ctx));
    level.add(panes(ctx, a, this.assets.textures.get("frost")!));
    level.add(skirt(ctx));
    level.add(footprints(ctx, a));
  }

  private addOrnaments(): void {
    const list = this.assets.manifest.anchors.ornaments;
    const cube = cubeUniforms(undefined);
    const fill = (target: THREE.Vector3[], r: number, g: number, b: number) => target.forEach((v) => v.set(r, g, b));
    fill(cube.uCube0.value, 0.2, 0.13, 0.075);
    fill(cube.uCube1.value, 0.09, 0.035, 0.008);
    fill(cube.uCube2.value, 0.24, 0.17, 0.11);
    const balls = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 22, 16),
      this.lit(cube, "#ffffff", { rough: 0.16, metal: 0.72 }),
      list.length,
    );
    const caps = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.3, 12),
      this.lit(cube, "#d9ae58", { rough: 0.3, metal: 1 }),
      list.length,
    );
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    list.forEach(([x, y, z, size, hex], i) => {
      balls.setMatrixAt(i, m.makeScale(size, size, size).setPosition(x, y, z));
      balls.setColorAt(i, color.set(hex));
      caps.setMatrixAt(i, m.makeScale(size, size, size).setPosition(x, y + size * 1.02, z));
    });
    balls.computeBoundingSphere();
    caps.computeBoundingSphere();
    this.level.add(balls);
    this.level.add(caps);
  }

  private addButton(ctx: Ctx): void {
    const a = this.assets.manifest.anchors;
    const [x, y, z] = a.button;
    const cube = cubeUniforms(this.probes.button);
    const dome = new THREE.SphereGeometry(0.049, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.scale(1, 0.78, 1);
    this.button = new THREE.Mesh(dome, this.lit(cube, "#d1101e", { rough: 0.14, self: { value: 0.22 } }));
    this.buttonHome = y + 0.002;
    this.place(this.button, [x, this.buttonHome, z]);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0065, 10, 40), this.lit(cube, "#dcb45e", { rough: 0.28, metal: 1 }));
    collar.rotation.x = Math.PI / 2;
    this.place(collar, [x, y + 0.001, z]);
    this.level.add(glowCloud(ctx, [{ at: [x, y + 0.035, z], color: "#ff2a1a", strength: 0.5, size: 0.11, kind: TWINKLE }], 0, 0.6));
  }

  private addPaintedThings(c: Canvases): void {
    const a = this.assets.manifest.anchors;
    const paper = (probe: string, texture: THREE.Texture, self: number, extra: { alphaCut?: boolean; rough?: number; metal?: number } = {}) =>
      this.lit(probe, "#ffffff", { map: texture, rough: 0.85, self: { value: self }, ...extra });

    const board = new THREE.Mesh(new THREE.PlaneGeometry(a.board.w, a.board.h), paper("board", c.board.texture, 0.085));
    this.place(board, [a.board.c[0], a.board.c[1], a.board.c[2] + 0.004]);

    const clock = new THREE.Mesh(new THREE.CircleGeometry(a.clock.r, 48), paper("clock", c.clock.texture, 0.06, { alphaCut: true }));
    clock.rotation.y = -Math.PI / 2;
    this.place(clock, a.clock.c);

    const painting = new THREE.Mesh(new THREE.PlaneGeometry(a.painting.w, a.painting.h), paper("painting", c.painting.texture, 0.02, { rough: 0.55 }));
    painting.rotation.y = Math.PI;
    this.place(painting, [a.painting.c[0], a.painting.c[1], a.painting.c[2] - 0.004]);

    const letter = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.117), paper("letter", c.letter.texture, 0.05));
    letter.rotation.set(-Math.PI / 2, 0, 0.16);
    this.place(letter, [a.letter[0], a.letter[1] + 0.0025, a.letter[2]]);

    // a folded card, readable from both sides
    const card = new THREE.Group();
    const cardMaterial = paper("sign", c.sign.texture, 0.07);
    for (const side of [1, -1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.092), cardMaterial);
      face.position.set(0, 0.043, side * 0.016);
      face.rotation.order = "YXZ";
      face.rotation.y = side > 0 ? 0 : Math.PI;
      face.rotation.x = -0.36;
      card.add(face);
    }
    card.rotation.y = -0.22;
    this.place(card, a.sign);

    const plaque = new THREE.Mesh(
      new THREE.CylinderGeometry(a.plaque.r + 0.007, a.plaque.r + 0.007, 0.036, 48, 1, true, -0.62, 1.24),
      paper("plaque", c.plaque.texture, 0.1, { rough: 0.3, metal: 0.55 }),
    );
    this.place(plaque, a.plaque.c);
  }

  private addStockings(c: Canvases): void {
    const { meshes } = this.assets.manifest;
    const parts = meshes.map((entry, i) => ({ entry, geometry: this.assets.geometries[i] })).filter((p) => p.entry.group === "proto:stocking");
    this.assets.manifest.anchors.stockings.forEach((at, slot) => {
      const group = new THREE.Group();
      const cube = cubeUniforms(this.probes[`stocking${slot}`]);
      for (const { entry, geometry } of parts) {
        const spec = this.assets.manifest.materials[entry.mat];
        const color = entry.mat === "knit_red" ? STOCKING_COLORS[slot] : spec.color;
        const material = this.level.kit.make({ spec: { ...spec, color }, light: "probe", cube });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(...entry.centre);
        mesh.scale.setScalar(entry.scale);
        group.add(mesh);
      }
      const tag = new THREE.Mesh(
        new THREE.PlaneGeometry(0.19, 0.095),
        this.lit(cube, "#ffffff", { map: c.stockings[slot].texture, alphaCut: true, rough: 0.9, self: { value: 0.1 } }),
      );
      tag.rotation.y = -Math.PI / 2;
      this.place(tag, [-0.042, -0.05, 0], group);
      this.place(group, at);
      this.stockings.push({ group, tag, home: group.position.clone() });
    });
  }

  private addParcels(c: Canvases): void {
    const anchors = this.assets.manifest.anchors.waiting;
    anchors.forEach((at, i) => {
      const group = new THREE.Group();
      const cube = cubeUniforms(this.probes[`waiting${i}`]);
      const w = 0.19 + 0.05 * ((i * 0.618) % 1);
      const h = 0.14 + 0.07 * ((i * 0.414) % 1);
      const d = 0.18 + 0.04 * ((i * 0.732) % 1);
      const box = new RoundedBoxGeometry(w, h, d, 3, 0.012);
      const uv = box.getAttribute("uv");
      const du = (i % 2) * 0.5;
      const dv = 0.5 - (Math.floor(i / 2) % 2) * 0.5;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, du + 0.01 + uv.getX(k) * 0.48, dv + 0.01 + uv.getY(k) * 0.48);
      const wrap = this.lit(cube, "#ffffff", { tex: "wrap", rough: 0.34 });
      const ribbonColor = this.assets.manifest.materials[PARCEL_COLORS[i]].color;
      const ribbon = this.lit(cube, ribbonColor, { rough: 0.3, metal: PARCEL_COLORS[i] === "ribbon_gold" ? 0.7 : 0 });
      const parcel = new THREE.Group();
      parcel.add(new THREE.Mesh(box, wrap));
      parcel.add(new THREE.Mesh(new THREE.BoxGeometry(w * 0.14, h + 0.006, d + 0.006), ribbon));
      parcel.add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.006, h + 0.006, d * 0.14), ribbon));
      for (const side of [-1, 1]) {
        const loop = new THREE.Mesh(new THREE.TorusGeometry(Math.min(w, d) * 0.17, 0.006, 8, 24), ribbon);
        loop.position.set(side * Math.min(w, d) * 0.15, h / 2 + 0.022, 0);
        loop.rotation.set(Math.PI / 2 - 0.9 * side, 0.5 * side, 0, "YXZ");
        parcel.add(loop);
      }
      parcel.position.y = h / 2;
      group.add(parcel);
      // the tag faces somebody standing where guests usually stand
      const yaw = Math.atan2(0 - at[0], 2.0 - at[2]);
      const tag = new THREE.Mesh(
        new THREE.PlaneGeometry(0.2, 0.1),
        this.lit(cube, "#ffffff", { map: c.parcels[i].texture, alphaCut: true, self: { value: 0.16 }, double: true }),
      );
      tag.rotation.order = "YXZ";
      tag.rotation.set(-0.35, yaw, 0.05 * (i % 2 ? 1 : -1));
      tag.position.set(Math.sin(yaw) * (Math.max(w, d) * 0.62), h * 0.62 + 0.03, Math.cos(yaw) * (Math.max(w, d) * 0.62));
      group.add(tag);
      group.visible = false;
      this.place(group, at);
      this.parcels.push({ group, home: group.position.clone(), spin: (i % 2 ? 1 : -1) * (0.15 + i * 0.07) });
    });
  }

  private addHoldCandles(ctx: Ctx): void {
    const spots = this.assets.manifest.anchors.holdCandles;
    const geometry = new THREE.CylinderGeometry(0.0185, 0.02, 1, 18);
    geometry.translate(0, 0.5, 0);
    for (const at of spots) {
      const wax = new THREE.Mesh(geometry, this.lit("ledger", "#f3e3bf", { rough: 0.45, self: { value: 0.12 } }));
      wax.visible = false;
      this.place(wax, at);
      this.holdWax.push(wax);
    }
    this.holdFlames = flameCloud(ctx, spots.map((at) => ({ at, height: 0 })));
    this.level.add(this.holdFlames);
  }

  private addTrain(): void {
    const [cx, cy, cz] = this.assets.manifest.anchors.track.c;
    const offsets = [0, 0.215, 0.405];
    offsets.forEach((offset, car) => {
      const group = new THREE.Group();
      const cube = cubeUniforms(this.probes.train0);
      const paint = (color: string, extra: { rough?: number; metal?: number } = {}) =>
        this.lit(cube, color, { rough: 0.3, self: { value: 0.05 }, ...extra });
      const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        group.add(mesh);
        return mesh;
      };
      const black = paint("#17171b", { rough: 0.4 });
      const gold = paint("#dcb45e", { metal: 1 });
      const wheel = new THREE.CylinderGeometry(0.017, 0.017, 0.01, 16).rotateZ(Math.PI / 2);
      for (const x of [-0.031, 0.031]) for (const z of [-0.038, 0.038]) add(wheel, black, x, 0.017, z);
      add(new THREE.BoxGeometry(0.052, 0.012, 0.125), black, 0, 0.03, 0);
      if (car === 0) {
        const red = paint("#a3121f");
        add(new THREE.CylinderGeometry(0.029, 0.029, 0.082, 24).rotateX(Math.PI / 2), red, 0, 0.064, 0.02);
        add(new THREE.BoxGeometry(0.058, 0.07, 0.042), paint("#1f5a3c"), 0, 0.071, -0.042);
        add(new THREE.BoxGeometry(0.07, 0.009, 0.056), gold, 0, 0.111, -0.042);
        add(new THREE.CylinderGeometry(0.014, 0.009, 0.038, 16), black, 0, 0.108, 0.045);
        add(new THREE.SphereGeometry(0.011, 16, 10), gold, 0, 0.096, 0.012);
        add(new THREE.TorusGeometry(0.029, 0.0035, 8, 24), gold, 0, 0.064, 0.061);
        add(new THREE.SphereGeometry(0.008, 12, 8), this.lit(cube, "#fff0c0", { self: { value: 3.5 } }), 0, 0.064, 0.064);
      } else {
        add(new THREE.BoxGeometry(0.058, 0.035, 0.115), paint(car === 1 ? "#1f5a3c" : "#22406e"), 0, 0.053, 0);
        add(new THREE.BoxGeometry(0.064, 0.006, 0.121), gold, 0, 0.072, 0);
        const colors = car === 1 ? ["#a3121f", "#d6a84a"] : ["#efe4c8", "#a3121f"];
        add(new THREE.BoxGeometry(0.035, 0.032, 0.038), paint(colors[0]), 0.004, 0.091, -0.026);
        add(new THREE.BoxGeometry(0.03, 0.025, 0.03), paint(colors[1]), -0.006, 0.088, 0.027);
      }
      group.position.set(cx, cy - 0.008, cz);
      this.level.add(group);
      this.train.push({ group, cube, offset });
    });
  }

  private addMusicBox(): void {
    const at = this.assets.manifest.anchors.musicbox;
    const cube = cubeUniforms(this.probes.musicbox);
    const group = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, color: string, y: number, extra: { metal?: number; rough?: number } = {}) => {
      const mesh = new THREE.Mesh(geometry, this.lit(cube, color, { rough: 0.3, self: { value: 0.06 }, ...extra }));
      mesh.position.y = y;
      group.add(mesh);
      return mesh;
    };
    add(new THREE.CylinderGeometry(0.02, 0.022, 0.006, 24), "#dcb45e", 0.003, { metal: 1 });
    add(new THREE.ConeGeometry(0.02, 0.028, 20), "#c2182c", 0.026);
    add(new THREE.CylinderGeometry(0.0065, 0.008, 0.018, 12), "#f4efe4", 0.046);
    add(new THREE.SphereGeometry(0.0085, 16, 12), "#e8c7a8", 0.062);
    add(new THREE.ConeGeometry(0.0085, 0.014, 14), "#c2182c", 0.074);
    for (const side of [-1, 1]) {
      const arm = add(new THREE.CylinderGeometry(0.0022, 0.0022, 0.022, 8), "#f4efe4", 0.052);
      arm.position.x = side * 0.012;
      arm.rotation.z = side * 0.9;
    }
    this.figurine = group;
    this.place(group, at);
  }

  update(state: DecorState, dt: number): void {
    const t = this.shared.uTime.value;
    const up = state.float;

    this.stockings.forEach((s, i) => {
      s.tag.visible = state.stockingNames[i] !== null;
      s.group.rotation.x = Math.sin(t * 1.1 + i * 1.7) * 0.015 + up * Math.sin(t * 2.3 + i) * 0.5;
      s.group.position.y = s.home.y + up * (0.14 + 0.05 * i) + up * Math.sin(t * 2 + i * 2) * 0.05;
      s.group.position.x = s.home.x - up * 0.25;
    });

    this.parcels.forEach((p, i) => {
      const born = state.parcels[i];
      p.group.visible = born !== null;
      if (born === null) return;
      const age = t - born;
      // drops in and bounces once or twice
      const fall = age < 1.4 ? Math.abs(Math.cos(age * 6.5)) * Math.exp(-age * 3.2) * 0.5 : 0;
      p.group.position.y = p.home.y + fall + up * (0.5 + i * 0.11) + up * Math.sin(t * 1.7 + i) * 0.06;
      p.group.rotation.set(up * Math.sin(t * 0.9 + i) * 0.7, up * t * p.spin * 4, up * Math.cos(t * 0.7 + i) * 0.5);
    });

    const spots = this.assets.manifest.anchors.holdCandles;
    state.holds.forEach((share, i) => {
      const wax = this.holdWax[i];
      wax.visible = share !== null;
      const height = share === null ? 0 : 0.035 + 0.15 * share;
      wax.scale.y = Math.max(height, 0.001);
      setFlame(this.holdFlames, i, [spots[i][0], spots[i][1] + height - 0.004, spots[i][2]], share === null ? 0 : 0.058);
    });

    this.button.position.y = this.buttonHome - state.buttonPress * 0.022;

    const [cx, cy, cz] = this.assets.manifest.anchors.track.c;
    const r = this.assets.manifest.anchors.track.r;
    for (const car of this.train) {
      const a = state.trainAngle - car.offset;
      car.group.position.set(cx + r * Math.cos(a), cy - 0.008 + up * (0.55 + car.offset), cz + r * Math.sin(a));
      car.group.rotation.set(up * Math.sin(t * 1.3 + car.offset * 9) * 0.6, -a, up * Math.sin(t + car.offset * 7) * 0.5, "YXZ");
      const turn = (((a / (Math.PI / 2)) % 4) + 4) % 4;
      const from = Math.floor(turn) % 4;
      mixProbes(car.cube, this.probes[`train${from}`], this.probes[`train${(from + 1) % 4}`], turn - Math.floor(turn));
    }

    if (state.music) this.figurine.rotation.y += dt * 1.8;

    const material = this.burst.material as THREE.ShaderMaterial;
    const at = material.uniforms.uAt.value as THREE.Vector4[];
    for (let i = 0; i < at.length; i++) {
      const b = state.bursts[i];
      if (b) at[i].set(b.at[0], b.at[1], b.at[2], b.time);
      else at[i].set(0, -100, 0, -100);
    }
  }
}

// ───────────────────── sparkles for good news (bookings) ─────────────────────

const BURSTS = 4;
const PER_BURST = 90;

function makeBurst(ctx: Ctx): THREE.Mesh {
  const base = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute("position", base.getAttribute("position"));
  const data = new Float32Array(BURSTS * PER_BURST * 4);
  for (let b = 0; b < BURSTS; b++) {
    for (let i = 0; i < PER_BURST; i++) {
      const k = b * PER_BURST + i;
      const y = 1 - (2 * (i + 0.5)) / PER_BURST;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const speed = 0.35 + 0.65 * ((i * 0.618) % 1);
      data.set([Math.cos(a) * r * speed, Math.abs(y) * speed + 0.25, Math.sin(a) * r * speed, b], k * 4);
    }
  }
  geometry.setAttribute("iData", new THREE.InstancedBufferAttribute(data, 4));
  geometry.instanceCount = BURSTS * PER_BURST;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: ctx.shared.uTime,
      uAt: { value: Array.from({ length: BURSTS }, () => new THREE.Vector4(0, -100, 0, -100)) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 iData;
      uniform float uTime;
      uniform vec4 uAt[${BURSTS}];
      varying vec2 vQ;
      varying vec3 vColor;
      void main() {
        vec4 burst = uAt[int(iData.w + 0.5)];
        float age = uTime - burst.w;
        float life = 1.0 - clamp(age / 2.2, 0.0, 1.0);
        vec3 p = burst.xyz + iData.xyz * (1.0 - exp(-age * 2.4)) * 0.55;
        p.y -= age * age * 0.11;
        float s = length(modelMatrix[0].xyz);
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        float twinkle = 0.5 + 0.5 * sin(age * 23.0 + iData.x * 40.0);
        mv.xy += position.xy * 0.014 * life * (0.5 + twinkle) * s * step(0.0, age) * step(age, 2.2);
        vQ = position.xy;
        vColor = mix(vec3(1.0, 0.75, 0.3), vec3(0.8, 0.9, 1.0), step(0.3, iData.z)) * life;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vQ;
      varying vec3 vColor;
      void main() {
        float star = max(0.0, 1.0 - abs(vQ.x) * 7.0) * (1.0 - abs(vQ.y)) + max(0.0, 1.0 - abs(vQ.y) * 7.0) * (1.0 - abs(vQ.x));
        float dot_ = smoothstep(0.35, 0.0, length(vQ));
        gl_FragColor = vec4(vColor * (star + dot_) * 3.5, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10 + ctx.order * 4 + 3;
  return mesh;
}
