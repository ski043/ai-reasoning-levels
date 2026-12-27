/**
 * What the red button does: the whale's visit, from the first distant call to
 * the moment she swims up to the moon. Each further call brings more company.
 */
import * as THREE from "three";
import type { Audio } from "./audio";
import type { Fireworks } from "./fireworks";
import { clamp, smooth } from "./noise";
import { createWhale, EYE_OFFSET, type Whale, type WhaleShared } from "./whale";

const APPEAR = 3.2;
const ARRIVE = 18;
const LEAVE = 36;
export const VISIT_END = 53;

const GOLD = new THREE.Color(1.0, 0.72, 0.3);
const CYAN = new THREE.Color(0.3, 0.88, 1.0);
const PEARL = new THREE.Color(0.9, 0.95, 1.0);

export function createVisits(scene: THREE.Scene, shared: WhaleShared, fireworks: Fireworks, audio: Audio) {
  let mother: Whale | null = null;
  let calf: Whale | null = null;
  const pod: Whale[] = [];

  // build her ahead of time so that the first call does not stutter
  const ensure = () => {
    if (mother) return;
    mother = createWhale(shared);
    calf = createWhale(shared, mother.geometry);
    calf.group.scale.setScalar(0.23);
    for (let i = 0; i < 3; i++) {
      const w = createWhale(shared, mother.geometry);
      w.group.scale.setScalar(0.5 - i * 0.09);
      pod.push(w);
    }
    for (const w of [mother, calf, ...pod]) {
      w.group.visible = false;
      scene.add(w.group);
    }
  };

  let t = -1;
  let count = 0;
  let approach: THREE.CatmullRomCurve3;
  let depart: THREE.CatmullRomCurve3;
  const hover = new THREE.Vector3();
  const done = new Set<string>();
  let spoutLeft = 0;
  let dust = 0;

  const forward = new THREE.Vector3(-1, 0, 0);
  const tmp = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const q = new THREE.Quaternion();

  const orient = (object: THREE.Object3D, direction: THREE.Vector3, roll: number, rate: number) => {
    const x = direction.clone().normalize();
    const z = new THREE.Vector3().crossVectors(x, new THREE.Vector3(0, 1, 0)).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    basis.makeBasis(x, y, z);
    q.setFromRotationMatrix(basis);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll));
    object.quaternion.slerp(q, rate);
  };

  const once = (key: string, at: number, run: () => void) => {
    if (t >= at && !done.has(key)) {
      done.add(key);
      run();
    }
  };

  const spout = () => {
    spoutLeft = 1.5;
    audio.spout();
  };

  const spark = (position: THREE.Vector3, velocity: THREE.Vector3, colour: THREE.Color, life: number, size: number,
    gravity: number, drag: number, twinkle = 0) =>
    fireworks.emit({ position, velocity, colour, life, size, gravity, drag, twinkle });

  return {
    get active() {
      return t >= 0;
    },
    get time() {
      return t;
    },
    get count() {
      return count;
    },
    /** Where the whale is, for turning the guest's head towards her. */
    focus(out: THREE.Vector3) {
      if (!mother || !mother.group.visible) return null;
      if (t < ARRIVE - 4) return out.copy(mother.group.position);
      return mother.pointAt(0.2, Math.PI + 0.12, out);
    },
    hoverEye(out: THREE.Vector3) {
      return out.set(hover.x - EYE_OFFSET.x, hover.y + EYE_OFFSET.y, hover.z - EYE_OFFSET.z);
    },
    prepare: ensure,
    /** Start a visit, or, if she is already here, ask her to sing. */
    call(playerX: number): "called" | "answered" {
      ensure();
      if (t >= 0) {
        audio.song(1, Math.floor(Math.random() * 3));
        mother!.uniforms.uSing.value = 1;
        if (t > APPEAR + 6 && spoutLeft <= 0) spout();
        return "answered";
      }
      count++;
      t = 0;
      done.clear();
      // line her eye up with wherever the guest is standing
      const eyeX = clamp(playerX * 0.7, -1.8, 1.8);
      hover.set(eyeX + EYE_OFFSET.x, 2.05 - EYE_OFFSET.y, -10.2 + EYE_OFFSET.z);
      approach = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(62, -34, -125),
          new THREE.Vector3(48, -9, -76),
          new THREE.Vector3(38, 4, -40),
          new THREE.Vector3(hover.x + 15, hover.y + 0.6, hover.z - 2.4),
          hover.clone(),
        ],
        false,
        "centripetal",
      );
      depart = new THREE.CatmullRomCurve3(
        [
          hover.clone(),
          new THREE.Vector3(hover.x - 11, hover.y + 0.4, hover.z - 1.2),
          new THREE.Vector3(-14, 7, -22),
          new THREE.Vector3(-30, 18, -45),
          new THREE.Vector3(-34, 40, -90),
          new THREE.Vector3(-22, 70, -140),
        ],
        false,
        "centripetal",
      );
      mother!.group.position.copy(approach.getPoint(0));
      orient(mother!.group, approach.getTangent(0), 0, 1);
      return "called";
    },
    /** Returns how strongly her presence fills the scene, 0..1. */
    update(dt: number, time: number, viewer: THREE.Vector3): number {
      if (t < 0 || !mother || !calf) return 0;
      t += dt;
      const whale = mother;

      once("answer", 1.7, () => audio.song(0.55, count % 3));
      once("song1", ARRIVE - 1.5, () => audio.song(1, (count + 1) % 3));
      once("spout", ARRIVE + 5.5, spout);
      once("song2", ARRIVE + 9, () => audio.song(0.9, (count + 2) % 3));
      once("farewell", LEAVE + 2, () => audio.song(0.8, count % 3));

      let speed = 1.35;
      const sing = whale.uniforms.uSing;
      const wantSing = (t > ARRIVE - 1.5 && t < ARRIVE + 4) || (t > ARRIVE + 9 && t < ARRIVE + 14) ? 0.75 : 0;
      sing.value += (wantSing - sing.value) * Math.min(1, dt * 1.5);

      if (t >= APPEAR) {
        whale.group.visible = true;
        let show = 1;
        if (t < ARRIVE) {
          const k = (t - APPEAR) / (ARRIVE - APPEAR);
          const eased = 1 - (1 - k) ** 2.1;
          approach.getPointAt(clamp(eased), whale.group.position);
          forward.copy(approach.getTangentAt(clamp(eased, 0, 0.999)));
          forward.lerp(tmp.set(-1, 0, 0), smooth(0.8, 1, k));
          show = smooth(0, 0.34, k);
          speed = 1.7 - k * 0.8;
          orient(whale.group, forward, Math.sin(k * Math.PI) * -0.18, Math.min(1, dt * 3));
        } else if (t < LEAVE) {
          const h = t - ARRIVE;
          const settle = smooth(0, 3, h);
          whale.group.position.set(
            hover.x - h * 0.055 * settle,
            hover.y + Math.sin(h * 0.55) * 0.22,
            hover.z + Math.sin(h * 0.31) * 0.2,
          );
          forward.set(-1, Math.sin(h * 0.4) * 0.02, 0);
          speed = 0.75;
          // she rolls a little towards the window to get a better look
          orient(whale.group, forward, -0.07 * Math.sin(clamp(h / 6) * Math.PI * 0.5), Math.min(1, dt * 1.5));
        } else {
          const k = clamp((t - LEAVE) / (VISIT_END - LEAVE));
          const start = hover.clone();
          start.x -= (LEAVE - ARRIVE) * 0.055;
          depart.points[0].copy(start);
          depart.getPointAt(k ** 1.7, whale.group.position);
          forward.copy(depart.getTangentAt(clamp(k ** 1.7, 0.001, 0.999)));
          show = 1 - smooth(0.66, 1, k);
          speed = 0.9 + k * 1.1;
          orient(whale.group, forward, Math.sin(k * Math.PI) * 0.25, Math.min(1, dt * 2));
        }
        whale.uniforms.uShow.value = show;
        whale.group.updateMatrixWorld(true);
        whale.update(dt, time, viewer, speed);

        // stardust off her flukes and back
        dust += dt * 90 * show;
        while (dust >= 1) {
          dust -= 1;
          const tail = Math.random() < 0.65;
          if (tail) whale.local(-16.3, 0.2, (Math.random() - 0.5) * 10, tmp);
          else whale.pointAt(0.2 + Math.random() * 0.65, Math.PI / 2 + (Math.random() - 0.5) * 1.6, tmp);
          spark(tmp, new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.35) * 0.6, (Math.random() - 0.5) * 0.7),
            Math.random() < 0.55 ? CYAN : GOLD, 1.8 + Math.random() * 1.8, 0.05 + Math.random() * 0.09, 0.16, 0.6,
            Math.random() < 0.3 ? 1 : 0);
        }

        if (spoutLeft > 0) {
          spoutLeft -= dt;
          whale.pointAt(0.135, Math.PI / 2, tmp);
          const amount = Math.floor(dt * 460 + Math.random());
          for (let i = 0; i < amount; i++) {
            spark(
              tmp,
              new THREE.Vector3((Math.random() - 0.5) * 4.4, 6.5 + Math.random() * 5.5, (Math.random() - 0.32) * 4.4),
              [GOLD, GOLD, PEARL, CYAN][Math.floor(Math.random() * 4)],
              2.6 + Math.random() * 2,
              0.06 + Math.random() * 0.09,
              4.2,
              0.55,
              Math.random() < 0.35 ? 1 : 0,
            );
          }
        }
      }

      /* ---- the calf, from the second call on ---- */
      if (count >= 2 && t > 9) {
        calf.group.visible = true;
        const h = t - 9;
        const a = -0.6 + h * 0.42;
        const loop = new THREE.Vector3(Math.cos(a) * 6.5 - 1, 2.1 + Math.sin(a * 2) * 0.9, -8.6 + Math.sin(a) * 1.3);
        const entry = smooth(0, 6, h);
        const from = new THREE.Vector3(34, -6, -34);
        const away = smooth(LEAVE - 1, VISIT_END - 3, t);
        const next = from.clone().lerp(loop, entry).lerp(tmp.copy(mother.group.position).add(new THREE.Vector3(3, -3, 3)), away);
        const heading = next.clone().sub(calf.group.position);
        if (heading.lengthSq() > 1e-6) orient(calf.group, heading, Math.sin(h * 0.8) > 0.8 ? (Math.sin(h * 0.8) - 0.8) * 30 : 0, Math.min(1, dt * 4));
        calf.group.position.copy(next);
        calf.uniforms.uShow.value = entry * (1 - smooth(VISIT_END - 7, VISIT_END - 1, t));
        calf.group.updateMatrixWorld(true);
        calf.update(dt, time, viewer, 3.4);
        if (Math.random() < dt * 22) {
          calf.local(-16.3, 0, (Math.random() - 0.5) * 9, tmp);
          spark(tmp, new THREE.Vector3(), PEARL, 1.3, 0.06, 0.2, 1, 1);
        }
        once("calfsong", 14, () => audio.song(0.45, 2));
      }

      /* ---- and then the whole family ---- */
      if (count >= 3) {
        pod.forEach((w, i) => {
          const k = clamp((t - 6 - i * 3) / (VISIT_END - 8 - i * 3));
          w.group.visible = k > 0 && k < 1;
          if (!w.group.visible) return;
          w.group.position.set(-150 + k * 300 - i * 24, 24 + i * 9 + Math.sin(k * 5 + i) * 4, -135 - i * 18);
          orient(w.group, new THREE.Vector3(1, Math.cos(k * 5 + i) * 0.12, 0), 0, 1);
          w.uniforms.uShow.value = smooth(0, 0.12, k) * (1 - smooth(0.88, 1, k));
          w.group.updateMatrixWorld(true);
          w.update(dt, time, null, 1.1 + i * 0.2);
        });
      }

      if (t >= VISIT_END) {
        t = -1;
        for (const w of [mother, calf, ...pod]) w.group.visible = false;
        return 0;
      }
      return smooth(1.2, ARRIVE - 3, t) * (1 - smooth(LEAVE + 4, VISIT_END, t));
    },
  };
}
