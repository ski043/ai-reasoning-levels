// A timed flight path: a smooth spline sampled by arc length, with eased speed and the
// natural bank of each turn. The whale's body follows the samples behind its head.
import * as THREE from 'three';
import { clamp, monotone } from './shared';

export interface Waypoint {
  p: [number, number, number];
  /** Time in seconds; points without a time only shape the ends of the spline. */
  t?: number;
}

const cubic = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

export class Trajectory {
  private readonly samples: Float32Array;
  private readonly banks: Float32Array;
  private readonly step: number;
  private readonly count: number;
  readonly length: number;
  /** Distance travelled at time t. */
  readonly distanceAt: (t: number) => number;

  constructor(waypoints: Waypoint[], bankGain: number, maxBank: number, count = 1600) {
    const curve = new THREE.CatmullRomCurve3(
      waypoints.map((w) => new THREE.Vector3(...w.p)),
      false,
      'centripetal',
    );
    const perSpan = 200;
    curve.arcLengthDivisions = (waypoints.length - 1) * perSpan;
    const lengths = curve.getLengths();
    this.length = lengths[lengths.length - 1];
    this.count = count;
    this.step = this.length / (count - 1);
    this.samples = new Float32Array(count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      curve.getPointAt(i / (count - 1), v);
      v.toArray(this.samples, i * 3);
    }

    const times: number[] = [];
    const dists: number[] = [];
    waypoints.forEach((w, i) => {
      if (w.t === undefined) return;
      times.push(w.t);
      dists.push(lengths[i * perSpan]);
    });
    this.distanceAt = monotone(times, dists);

    // Bank from the rate of change of heading, smoothed over ~16 m.
    const raw = new Float32Array(count);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const d = i * this.step;
      this.tangent(d - 3, a);
      this.tangent(d + 3, b);
      let dh = Math.atan2(b.x, b.z) - Math.atan2(a.x, a.z);
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const horiz = Math.hypot(a.x, a.z);
      raw[i] = (-dh / 6) * clamp(horiz * 1.6 - 0.4, 0, 1);
    }
    this.banks = new Float32Array(count);
    const w = Math.round(8 / this.step);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      let n = 0;
      for (let k = -w; k <= w; k += 2) {
        sum += raw[clamp(i + k, 0, count - 1)];
        n++;
      }
      this.banks[i] = clamp((sum / n) * bankGain, -maxBank, maxBank);
    }
  }

  position(d: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.samples;
    const last = this.count - 1;
    let f = d / this.step;
    if (f < 0 || f > last) {
      // Extend the ends in a straight line.
      const i = f < 0 ? 0 : last - 1;
      const k = f < 0 ? f : f - (last - 1);
      return out.set(
        s[i * 3] + (s[i * 3 + 3] - s[i * 3]) * k,
        s[i * 3 + 1] + (s[i * 3 + 4] - s[i * 3 + 1]) * k,
        s[i * 3 + 2] + (s[i * 3 + 5] - s[i * 3 + 2]) * k,
      );
    }
    const i = Math.min(last - 1, Math.floor(f));
    f -= i;
    // Cubic between samples, so that velocity stays continuous.
    const a = Math.max(0, i - 1) * 3;
    const b = i * 3;
    const c = b + 3;
    const d2 = Math.min(last, i + 2) * 3;
    return out.set(cubic(s[a], s[b], s[c], s[d2], f), cubic(s[a + 1], s[b + 1], s[c + 1], s[d2 + 1], f), cubic(s[a + 2], s[b + 2], s[c + 2], s[d2 + 2], f));
  }

  private readonly tmp = new THREE.Vector3();

  tangent(d: number, out: THREE.Vector3): THREE.Vector3 {
    this.position(d - 1.2, this.tmp);
    this.position(d + 1.2, out);
    return out.sub(this.tmp).normalize();
  }

  bank(d: number): number {
    const f = clamp(d / this.step, 0, this.count - 1);
    const i = Math.min(this.count - 2, Math.floor(f));
    return this.banks[i] + (this.banks[i + 1] - this.banks[i]) * (f - i);
  }
}
