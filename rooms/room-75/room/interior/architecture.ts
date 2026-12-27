/** Floor, walls, timber roof, panelling and doors. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { Batch, box, cyl, rbox, torus, worldUV } from "../geom";
import { CLOCK, DOORS, SUITE } from "../layout";
import { plaque } from "../textures";

const { halfW: W, halfD: D, eave: E, ridge: R, wall: T } = SUITE;

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) {
  const m = new THREE.Mesh(geometry, material);
  m.receiveShadow = true;
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** A flat quad given by its corners in counter-clockwise order, UVs in metres. */
function quad(a: number[], b: number[], c: number[], d: number[], tile: number, swap = false) {
  const g = new THREE.BufferGeometry();
  const v = [a, b, c, a, c, d];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v.flat(), 3));
  g.computeVertexNormals();
  worldUV(g, tile);
  if (swap) {
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
  }
  return g;
}

/** Gable-ended wall outline, optionally with the round clock opening. */
function gable(withWindow: boolean, tile: number) {
  const s = new THREE.Shape();
  s.moveTo(-W, 0);
  s.lineTo(W, 0);
  s.lineTo(W, E);
  s.lineTo(0, R);
  s.lineTo(-W, E);
  s.closePath();
  if (withWindow) {
    const hole = new THREE.Path();
    hole.absarc(CLOCK.x, CLOCK.y, CLOCK.r, 0, Math.PI * 2, true);
    s.holes.push(hole);
  }
  const g = new THREE.ShapeGeometry(s, 72);
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
  return g;
}

export interface DoorState {
  /** 0 closed, 1 fully open. */
  open: number;
  /** Opened by a click, stays open. */
  held: boolean;
  /** Opened because the guest walked up. */
  near: boolean;
  listener: (opening: boolean) => void;
}

export function buildShell(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const group = new THREE.Group();
  scene.add(group);

  // Floor: boards run toward the great clock.
  mesh(quad([-W, 0, D], [W, 0, D], [W, 0, -D], [-W, 0, -D], 2.4, true), mats.floor, group).castShadow =
    false;

  // North wall around the clock: brick inside, limestone outside.
  const north = mesh(gable(true, 2), mats.brick, group);
  north.position.z = -D;
  const northOut = mesh(gable(true, 2), mats.stoneDark, group);
  northOut.position.z = -D - T;
  northOut.rotation.y = Math.PI;
  const reveal = new THREE.CylinderGeometry(CLOCK.r, CLOCK.r, T, 96, 1, true);
  const revealMat = mats.stone.clone();
  revealMat.side = THREE.BackSide;
  reveal.rotateX(Math.PI / 2);
  const uv = reveal.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 0.15);
  mesh(reveal, revealMat, group).position.set(CLOCK.x, CLOCK.y, -D - T / 2);

  // South wall.
  const south = mesh(gable(false, 1), mats.wallpaper, group);
  south.position.z = D;
  south.rotation.y = Math.PI;
  const southOut = mesh(gable(false, 2), mats.stoneDark, group);
  southOut.position.z = D + T;

  // West wall.
  mesh(quad([-W, 0, D], [-W, 0, -D], [-W, E, -D], [-W, E, D], 1), mats.wallpaper, group);
  mesh(quad([-W - T, 0, -D - T], [-W - T, 0, D + T], [-W - T, E, D + T], [-W - T, E, -D - T], 2), mats.stoneDark, group);

  // East wall with the balcony doorway.
  const eastPanel = (z0: number, z1: number, y0: number, y1: number) => {
    mesh(quad([W, y0, z0], [W, y0, z1], [W, y1, z1], [W, y1, z0], 1), mats.wallpaper, group);
  };
  eastPanel(-D, DOORS.z0, 0, E);
  eastPanel(DOORS.z1, D, 0, E);
  eastPanel(DOORS.z0, DOORS.z1, DOORS.height, E);
  const outer = (z0: number, z1: number, y0: number, y1: number) => {
    mesh(quad([W + T, y0, z1], [W + T, y0, z0], [W + T, y1, z0], [W + T, y1, z1], 2), mats.stoneDark, group);
  };
  outer(-D - T, DOORS.z0, 0, E);
  outer(DOORS.z1, D + T, 0, E);
  outer(DOORS.z0, DOORS.z1, DOORS.height, E);

  const b = new Batch();
  // Door reveals and threshold.
  for (const z of [DOORS.z0 - 0.04, DOORS.z1 + 0.04]) {
    b.add(mats.walnut, box(T + 0.1, DOORS.height, 0.08), { p: [W + T / 2, DOORS.height / 2, z], uv: 1 });
  }
  b.add(mats.walnut, box(T + 0.1, 0.1, DOORS.z1 - DOORS.z0 + 0.16), {
    p: [W + T / 2, DOORS.height + 0.05, (DOORS.z0 + DOORS.z1) / 2],
    uv: 1,
  });
  b.add(mats.stone, box(T + 0.14, 0.05, DOORS.z1 - DOORS.z0), {
    p: [W + T / 2, -0.015, (DOORS.z0 + DOORS.z1) / 2],
    uv: 1,
  });
  // Architrave on the room side.
  for (const z of [DOORS.z0 - 0.12, DOORS.z1 + 0.12]) {
    b.add(mats.walnut, box(0.06, DOORS.height + 0.14, 0.14), { p: [W - 0.02, (DOORS.height + 0.14) / 2, z], uv: 1 });
  }
  b.add(mats.walnut, box(0.08, 0.18, DOORS.z1 - DOORS.z0 + 0.5), {
    p: [W - 0.02, DOORS.height + 0.18, (DOORS.z0 + DOORS.z1) / 2],
    uv: 1,
  });

  // Panelling along the west, south and east walls.
  const panelRun = (axis: "x" | "z", at: number, from: number, to: number, inward: number) => {
    const length = to - from;
    const mid = (from + to) / 2;
    const place = (along: number, y: number, depth: number): [number, number, number] =>
      axis === "x" ? [at + inward * depth, y, along] : [along, y, at + inward * depth];
    const size = (along: number, h: number, depth: number) =>
      axis === "x" ? box(depth, h, along) : box(along, h, depth);
    b.add(mats.panel, size(length, 1.14, 0.03), { p: place(mid, 0.57, 0.015), uv: 1.4 });
    b.add(mats.walnut, size(length, 0.07, 0.09), { p: place(mid, 1.17, 0.045), uv: 1 });
    b.add(mats.walnut, size(length, 0.14, 0.06), { p: place(mid, 0.07, 0.03), uv: 1 });
    const count = Math.max(1, Math.round(length / 0.85));
    const each = length / count;
    for (let i = 0; i < count; i++) {
      const c = from + each * (i + 0.5);
      for (const y of [0.3, 0.98]) b.add(mats.walnut, size(each - 0.2, 0.035, 0.05), { p: place(c, y, 0.03), uv: 1 });
      for (const s of [-1, 1]) {
        b.add(mats.walnut, size(0.035, 0.715, 0.05), { p: place(c + (s * (each - 0.2)) / 2, 0.64, 0.03), uv: 1 });
      }
    }
    // picture rail and cornice
    b.add(mats.walnut, size(length, 0.05, 0.05), { p: place(mid, 3.38, 0.025), uv: 1 });
    b.add(mats.walnut, size(length, 0.16, 0.14), { p: place(mid, E - 0.08, 0.07), uv: 1 });
    b.add(mats.brassAged, size(length, 0.018, 0.16), { p: place(mid, E - 0.17, 0.08) });
  };
  panelRun("x", -W, -D, D, 1);
  panelRun("x", W, -D, DOORS.z0 - 0.19, -1);
  panelRun("x", W, DOORS.z1 + 0.19, D, -1);
  panelRun("z", D, -W, W, -1);
  b.add(mats.stone, box(W * 2, 0.16, 0.1), { p: [0, 0.08, -D + 0.05], uv: 1 });

  // Ceiling planks.
  mesh(quad([-W, E, D], [-W, E, -D], [0, R, -D], [0, R, D], 2, true), mats.ceiling, group);
  mesh(quad([0, R, D], [0, R, -D], [W, E, -D], [W, E, D], 2, true), mats.ceiling, group);

  // Rafters, ridge, tie beams and king posts.
  const pitch = Math.atan2(R - E, W);
  const slope = Math.hypot(R - E, W);
  for (const z of [-D + 0.08, -2.75, -1.4, 0, 1.4, 2.8, D - 0.08]) {
    for (const side of [-1, 1]) {
      b.add(mats.beam, box(slope, 0.16, 0.14), {
        p: [(side * W) / 2, (E + R) / 2 - 0.08, z],
        r: [0, 0, -side * pitch],
        uv: 1.2,
      });
    }
  }
  b.add(mats.beam, box(0.22, 0.24, D * 2), { p: [0, R - 0.16, 0], uv: 1.2 });
  for (const z of [-1.4, 1.4, D - 0.12]) {
    b.add(mats.beam, box(W * 2, 0.2, 0.18), { p: [0, E + 0.06, z], uv: 1.2 });
    b.add(mats.beam, box(0.16, R - E - 0.3, 0.14), { p: [0, (E + R) / 2, z], uv: 1.2 });
    for (const side of [-1, 1]) {
      b.add(mats.beam, box(1.45, 0.11, 0.11), { p: [side * 0.6, E + 0.6, z], r: [0, 0, side * 0.72], uv: 1.2 });
      for (const x of [-W + 0.12, W - 0.12]) b.add(mats.brassAged, box(0.1, 0.24, 0.21), { p: [x, E + 0.06, z] });
    }
  }
  b.build(group);

  buildEntrance(ctx, group);
  return { doors: buildDoors(ctx, group) };
}

/** The door the guest came in by, with its brass twelve. */
function buildEntrance(ctx: BuildContext, group: THREE.Group) {
  const { mats } = ctx;
  const x = 2.25;
  const z = D - 0.06;
  const b = new Batch();
  b.add(mats.walnut, box(1.14, 2.45, 0.07), { p: [x, 1.225, z], uv: 1 });
  for (const s of [-1, 1]) b.add(mats.walnutDark, box(0.12, 2.6, 0.14), { p: [x + s * 0.64, 1.3, z], uv: 1 });
  b.add(mats.walnutDark, box(1.52, 0.14, 0.16), { p: [x, 2.57, z], uv: 1 });
  for (const [y, h] of [
    [0.55, 0.7],
    [1.62, 1.1],
  ]) {
    b.add(mats.panel, rbox(0.78, h, 0.04, 0.015), { p: [x, y, z - 0.04], uv: 1.3 });
    for (const s of [-1, 1]) {
      b.add(mats.brassAged, box(0.012, h - 0.08, 0.012), { p: [x + s * 0.34, y, z - 0.064] });
      b.add(mats.brassAged, box(0.68, 0.012, 0.012), { p: [x, y + s * (h / 2 - 0.05), z - 0.064] });
    }
  }
  b.add(mats.brass, cyl(0.035, 0.035, 0.07), { p: [x - 0.42, 1.08, z - 0.07], r: [Math.PI / 2, 0, 0] });
  b.add(mats.brass, new THREE.SphereGeometry(0.045, 20, 14), { p: [x - 0.42, 1.08, z - 0.12] });
  b.add(mats.brass, torus(0.075, 0.008), { p: [x, 2.02, z - 0.07] });
  b.build(group);

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.23),
    new THREE.MeshStandardMaterial({ map: plaque(["XII", "THE LAST MINUTE"]), metalness: 0.7, roughness: 0.35 }),
  );
  sign.position.set(x, 1.68, z - 0.07);
  sign.rotation.y = Math.PI;
  group.add(sign);
}

/**
 * The two glazed leaves onto the balcony. They swing outward when the guest
 * walks up, or at a click.
 */
function buildDoors(ctx: BuildContext, group: THREE.Group): DoorState {
  const { mats } = ctx;
  const leafW = (DOORS.z1 - DOORS.z0) / 2;
  const height = DOORS.height - 0.03;
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xbfd8ff,
    roughness: 0.05,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 1.6,
  });

  const makeLeaf = (hingeZ: number, dir: 1 | -1) => {
    const pivot = new THREE.Group();
    pivot.position.set(W + 0.17, 0, hingeZ);
    const b = new Batch();
    const at = (along: number) => dir * along;
    for (const along of [0.05, leafW - 0.05]) {
      b.add(mats.walnut, box(0.06, height, 0.1), { p: [0, height / 2, at(along)], uv: 1 });
    }
    for (const [y, h] of [
      [0.19, 0.34],
      [height - 0.06, 0.12],
    ]) {
      b.add(mats.walnut, box(0.06, h, leafW - 0.1), { p: [0, y, at(leafW / 2)], uv: 1 });
    }
    b.add(mats.walnutDark, box(0.035, height - 0.45, 0.025), { p: [0, (height + 0.36) / 2 - 0.09, at(leafW / 2)], uv: 1 });
    for (const y of [0.98, 1.62, 2.28]) {
      b.add(mats.walnutDark, box(0.035, 0.025, leafW - 0.1), { p: [0, y, at(leafW / 2)], uv: 1 });
    }
    b.add(mats.brass, cyl(0.014, 0.014, 0.22, 12), { p: [-0.06, 1.1, at(leafW - 0.09)] });
    b.add(mats.brass, cyl(0.014, 0.014, 0.22, 12), { p: [0.06, 1.1, at(leafW - 0.09)] });
    b.build(pivot);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(leafW - 0.1, height - 0.46), glass);
    pane.rotation.y = Math.PI / 2;
    pane.position.set(0, 0.36 + (height - 0.46) / 2, at(leafW / 2));
    pivot.add(pane);
    pivot.traverse((o) => (o.matrixAutoUpdate = true));
    group.add(pivot);
    return pivot;
  };

  const north = makeLeaf(DOORS.z0, 1);
  const south = makeLeaf(DOORS.z1, -1);

  const state: DoorState = { open: 0, held: false, near: false, listener: () => {} };
  let wasOpen = false;
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.3, height, leafW * 2), new THREE.MeshBasicMaterial());
  hit.position.set(W + 0.15, height / 2, (DOORS.z0 + DOORS.z1) / 2);
  hit.visible = false;
  group.add(hit);

  ctx.interactables.push({
    id: "balcony-doors",
    label: () => (state.held || state.near ? "Close the balcony doors" : "Open the balcony doors"),
    hit,
    act: () => {
      state.held = !(state.held || state.near);
      state.near = false;
    },
  });

  // Closed leaves block the way; the guest's approach opens them. A route is planned
  // as things will be on arrival: nothing in the doorway, both leaves standing open.
  ctx.obstacles.push({ x0: W + 0.1, x1: W + 0.25, z0: DOORS.z0, z1: DOORS.z1, active: () => state.open < 0.55, planned: false });
  for (const z of [DOORS.z0, DOORS.z1]) {
    ctx.obstacles.push({ x0: W + 0.3, x1: W + 1.06, z0: z - 0.05, z1: z + 0.05, active: () => state.open > 0.55, planned: true });
  }

  let previousDistance = Infinity;
  ctx.updaters.push(({ dt, camera }) => {
    const distance = Math.hypot(camera.position.x - (W + 0.15), camera.position.z - (DOORS.z0 + DOORS.z1) / 2);
    if (distance < 1.35 && previousDistance >= 1.35) state.near = true;
    if (distance > 4.2) state.near = false;
    previousDistance = distance;
    const target = state.held || state.near ? 1 : 0;
    if (target === 1 !== wasOpen) {
      wasOpen = target === 1;
      state.listener(wasOpen);
    }
    state.open += Math.sign(target - state.open) * Math.min(Math.abs(target - state.open), dt * 0.95);
    const eased = state.open * state.open * (3 - 2 * state.open);
    north.rotation.y = eased * 1.72;
    south.rotation.y = -eased * 1.72;
  });

  return state;
}
