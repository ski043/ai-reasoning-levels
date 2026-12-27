// The surprise: the suite opens like a gift box (unwrap) and everything loose
// lets go of the floor (gravity). Every pose is a pure function of the two
// values and the clock, so any in-between looks right and zero is exactly home.
import * as THREE from 'three';
import type { Bodies } from './bodies';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** Where each loose body's pivot drifts to. Always well away from the middle of
 *  the room and low enough toward the edges to leave the sky open overhead. */
const TARGETS: Record<string, [number, number, number]> = {
  loose_armchair1: [-3.9, 1.85, -2.7],
  loose_armchair2: [-4.0, 2.75, 1.5],
  loose_cushion_chair1: [-2.9, 3.0, -2.5],
  loose_cushion_chair2: [-3.1, 1.6, 0.9],
  loose_table: [-3.25, 1.4, -0.7],
  loose_tray: [-2.85, 2.35, -0.25],
  loose_bucket: [-2.65, 2.05, -1.35],
  loose_bottle: [-2.35, 2.55, -1.75],
  loose_glass0: [-2.45, 1.95, 0.55],
  loose_glass1: [-2.85, 3.0, 0.25],
  loose_pillow0: [3.7, 2.4, -1.8],
  loose_pillow1: [4.0, 3.15, 0.2],
  loose_pillow2: [2.7, 1.4, -2.75],
  loose_pillow3: [4.3, 2.0, 0.9],
  loose_cushion_bed: [3.15, 2.95, -1.0],
  loose_bolster: [3.35, 1.55, 0.55],
  loose_gift: [2.75, 2.2, -1.5],
  loose_lamp_bed1: [4.15, 2.35, -2.85],
  loose_lamp_bed2: [4.45, 3.2, 1.45],
  loose_vase: [3.95, 1.5, 1.25],
  loose_nbook0: [3.5, 3.3, -2.65],
  loose_nbook1: [3.05, 3.15, -2.15],
  loose_nbook2: [3.95, 1.6, -3.05],
  loose_ledger: [-2.2, 1.7, 2.45],
  loose_phone: [-1.55, 2.7, 2.85],
  loose_lamp_desk: [-3.55, 2.4, 2.9],
  loose_guestcard: [-2.55, 2.3, 2.25],
  loose_inkwell: [-1.45, 1.85, 3.15],
  loose_pen: [-2.95, 2.95, 2.35],
  loose_letters: [-1.95, 3.0, 2.3],
  loose_desk_chair: [-3.3, 1.55, 2.0],
  loose_mantelclock: [-3.9, 3.0, -0.45],
  loose_cand0: [-3.0, 2.45, 1.45],
  loose_cand1: [-3.35, 3.35, -1.1],
  loose_cand2: [-2.75, 2.3, -2.0],
  loose_cand3: [-3.15, 3.4, 1.6],
  loose_snowglobe: [-2.95, 2.55, -2.95],
  loose_gramophone: [2.9, 1.95, 2.85],
};

/** How far each balcony door leaf slides sideways into the wall (metres). */
export const DOOR_SLIDE = 1.0;

/** Things that rest on the chimney piece travel with the west wall. */
const ON_WALL_W = new Set(['loose_mantelclock', 'loose_cand0', 'loose_cand1', 'loose_cand2', 'loose_cand3', 'loose_snowglobe']);

interface Loose {
  body: number;
  home: THREE.Vector3;
  target: THREE.Vector3;
  delay: number;
  phase: number;
  tilt: THREE.Vector3;
  onWall: boolean;
}

export interface Fittings {
  /** eased 0..1 */
  doors: number;
  /** -1..1 */
  lever: number;
  recordAngle: number;
  tonearm: number;
  pendulum: number;
  /** 0..1 */
  cloche: number;
  cap: number;
  /** 0..1 how far the indoor bake gives way to the night fill (lamps switched off). */
  night: number;
}

export interface Motion {
  update(unwrap: number, gravity: number, t: number, f: Fittings): void;
}

export function createMotion(bodies: Bodies): Motion {
  const id = (n: string) => bodies.id(n);
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const axis = new THREE.Vector3();

  let seed = 2027;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const loose: Loose[] = [];
  let books = 0;
  for (const name of bodies.names) {
    if (!name.startsWith('loose_')) continue;
    const body = id(name);
    let target: THREE.Vector3;
    if (TARGETS[name]) target = new THREE.Vector3(...TARGETS[name]);
    else {
      // books leave their shelves in a loose spiral by the south east corner
      const k = books++;
      target = new THREE.Vector3(3.1 + rnd() * 1.1, 1.45 + ((k * 0.618) % 1) * 2.0, 1.35 + rnd() * 1.9);
    }
    const big = /armchair|table|desk_chair|gramophone/.test(name);
    const lampish = /lamp|bottle|bucket|glass|cand|vase|tray/.test(name);
    const amp = big ? 0.28 : lampish ? 0.38 : 0.85;
    loose.push({
      body,
      home: bodies.pivot[body].clone(),
      target,
      delay: rnd(),
      phase: rnd() * 6.283,
      tilt: new THREE.Vector3((rnd() - 0.5) * 2 * amp, (rnd() - 0.5) * 3 * amp, (rnd() - 0.5) * 2 * amp),
      onWall: ON_WALL_W.has(name),
    });
  }

  const wallW = id('wall_w');
  const ids = {
    wall_nw: id('wall_nw'), wall_ne: id('wall_ne'), wall_s: id('wall_s'), wall_e: id('wall_e'), ceiling: id('ceiling'),
    door_l: id('door_l'), door_r: id('door_r'), lever: id('switch_lever'), record: id('record'), tonearm: id('tonearm'),
    pendulum: id('pendulum'), cap: id('button_cap'), cloche: id('cloche'),
  };
  const staticIds = ['static', 'balcony', 'int_clock', 'pendulum', 'int_button', 'button_cap', 'cloche', 'int_telescope'].map(id);
  const shellIds = [ids.wall_nw, ids.wall_ne, ids.door_l, ids.door_r, ids.wall_s, ids.lever, ids.wall_e, wallW, ids.ceiling];
  // the balcony has the moon already
  const outdoors = new Set(['balcony', 'int_telescope'].map(id));
  const clockQuat = new THREE.Quaternion().fromArray(bodies.info[ids.pendulum].extras.quat ?? [0, 0, 0, 1]);

  const rot = (x: number, y: number, z: number) => q.setFromEuler(euler.set(x, y, z, 'YXZ'));

  function shell(u: number, t: number) {
    const k = smooth(0.1, 1, u);
    const out = 1 - (1 - k) * (1 - k);
    const bob = (p: number) => Math.sin(t * 0.45 + p) * 0.14 * k;
    const lift = smooth(0, 0.8, u);
    const back = smooth(0.25, 1, u);
    // The lid leaves the sky completely: the whale passes right where it was.
    bodies.pose(ids.ceiling, rot(0.45 * back, 0.05 * back, 0.02 * Math.sin(t * 0.3) * k), 0, 6 * lift + 24 * lift * back + bob(0), 46 * back * back);
    bodies.pose(ids.wall_s, rot(0.34 * k, 0, 0.015 * Math.sin(t * 0.37 + 1) * k), 0, 0.5 * k + bob(1.3), 6.4 * k);
    bodies.pose(wallW, rot(0, -0.06 * k, 0.3 * k), -6.6 * k, 0.6 * k + bob(2.6), 0);
    bodies.pose(ids.wall_e, rot(0, 0.06 * k, -0.3 * k), 6.6 * k, 0.6 * k + bob(3.9), 0);
    bodies.pose(ids.wall_nw, rot(-0.2 * k, 0.36 * k, 0.05 * k), -6.6 * out, 1.5 * k + bob(5.1), -2.9 * k * k);
    bodies.pose(ids.wall_ne, rot(-0.2 * k, -0.36 * k, -0.05 * k), 6.6 * out, 1.5 * k + bob(0.7), -2.9 * k * k);
  }

  return {
    update(u, g, t, f) {
      shell(u, t);

      // Pocket doors: each leaf is thinner than the wall and glides into it, so
      // nothing ever sweeps through the room, the balcony or the guest.
      bodies.pose(ids.door_l, rot(0, 0, 0), -DOOR_SLIDE * f.doors);
      bodies.pose(ids.door_r, rot(0, 0, 0), DOOR_SLIDE * f.doors);
      bodies.pose(ids.lever, rot(-0.5 * f.lever, 0, 0));
      bodies.pose(ids.record, rot(0, -f.recordAngle, 0));
      bodies.pose(ids.tonearm, rot(0, -0.42 * f.tonearm, 0), 0, 0.012 * Math.sin(Math.PI * f.tonearm), 0);
      axis.set(0, 0, 1).applyQuaternion(clockQuat);
      bodies.pose(ids.pendulum, q.setFromAxisAngle(axis, f.pendulum));
      bodies.pose(ids.cap, rot(0, 0, 0), 0, -0.022 * f.cap, 0);
      // the dome rises, then tips back like a lid held by an invisible waiter
      const lift = f.cloche;
      bodies.pose(ids.cloche, rot(-0.55 * smooth(0.35, 1, lift), 0, 0.12 * smooth(0.5, 1, lift)), 0, 0.42 * smooth(0, 0.7, lift) + Math.sin(t * 1.3) * 0.012 * lift, -0.16 * smooth(0.3, 1, lift));

      // the shell is posed first: things on the chimney piece start from it
      const wall = bodies.local[wallW];
      for (const l of loose) {
        const k = smooth(0, 1, (g - l.delay * 0.3) / 0.7);
        pos.copy(l.home);
        if (l.onWall) {
          pos.applyMatrix4(wall);
          q2.setFromRotationMatrix(wall);
        } else q2.identity();
        if (k > 0) {
          pos.lerp(l.target, k);
          pos.y += Math.sin(Math.PI * k) * 0.35 + Math.sin(t * (0.55 + l.delay * 0.4) + l.phase) * 0.11 * k;
          pos.x += Math.sin(t * 0.31 + l.phase * 2) * 0.06 * k;
          pos.z += Math.cos(t * 0.27 + l.phase * 3) * 0.06 * k;
          rot(
            l.tilt.x * (1 + 0.45 * Math.sin(t * 0.23 + l.phase)),
            l.tilt.y + 0.45 * Math.sin(t * 0.17 + l.phase * 1.7),
            l.tilt.z * (1 + 0.45 * Math.cos(t * 0.29 + l.phase)),
          );
          q2.slerp(q, k);
        }
        bodies.place(l.body, pos, q2);
      }

      const stale = smooth(0, 0.4, u);
      const drift = smooth(0, 0.5, g);
      for (const i of staticIds) bodies.setAmbient(i, Math.max(stale, drift * 0.6, outdoors.has(i) ? 0 : f.night));
      for (const i of shellIds) bodies.setAmbient(i, Math.max(stale * 0.82, f.night));
      for (const l of loose) bodies.setAmbient(l.body, Math.max(Math.max(stale, drift) * 0.95, f.night));
      bodies.setAmbient(ids.record, Math.max(Math.max(stale, drift) * 0.95, f.night));
      bodies.setAmbient(ids.tonearm, Math.max(Math.max(stale, drift) * 0.95, f.night));
      bodies.commit();
    },
  };
}
