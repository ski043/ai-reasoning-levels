// A small procedural modelling kit. Every surface knows its own lightmap chart
// (a flat layout in metres), so the baker never has to unwrap anything.

import * as THREE from "three";

export type V3 = [number, number, number];

export type Surface = {
  material: string;
  position: number[];
  normal: number[];
  /** Texture coordinates in metres (or 0..1 for `fit` materials). */
  uv: number[];
  index: number[];
  /** Lightmap chart: size in metres and per-vertex coordinates inside it. */
  chart: { w: number; h: number; uv: number[]; density: number } | null;
};

export type SceneObject = {
  name: string;
  /** Movable objects are exported on their own, around `pivot`. */
  movable: boolean;
  pivot: V3;
  surfaces: Surface[];
};

export type Placement = {
  at?: V3;
  /** Euler XYZ, radians. */
  rot?: V3;
  scale?: V3 | number;
};

export function matrixOf(p: Placement = {}): THREE.Matrix4 {
  const s = p.scale ?? 1;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...(p.at ?? [0, 0, 0])),
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(...(p.rot ?? [0, 0, 0])),
    ),
    typeof s === "number"
      ? new THREE.Vector3(s, s, s)
      : new THREE.Vector3(...s),
  );
}

/** Deterministic random numbers, so a rebuild gives the same room. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo: number, hi: number) => lo + (hi - lo) * next(),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)],
    int: (n: number) => Math.floor(next() * n),
  };
}
export type Rng = ReturnType<typeof rng>;

export type SurfaceOptions = Placement & {
  /** Lightmap texels relative to the room average. */
  density?: number;
  /** false: lit per vertex (foliage, tiny parts) or not at all. */
  chart?: boolean;
  flip?: boolean;
  uvOffset?: [number, number];
};

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

export class Builder {
  readonly objects: SceneObject[] = [];
  private current: SceneObject;
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  constructor() {
    this.current = {
      name: "static",
      movable: false,
      pivot: [0, 0, 0],
      surfaces: [],
    };
    this.objects.push(this.current);
  }

  /** Everything built inside `fn` is moved by the placement. */
  group(placement: Placement, fn: () => void): void {
    this.stack.push(
      this.stack[this.stack.length - 1].clone().multiply(matrixOf(placement)),
    );
    fn();
    this.stack.pop();
  }

  /** Everything built inside `fn` becomes a separately animated object. */
  object(name: string, pivot: V3, fn: () => void): void {
    const previous = this.current;
    const world = new THREE.Vector3(...pivot).applyMatrix4(
      this.stack[this.stack.length - 1],
    );
    this.current = {
      name,
      movable: true,
      pivot: [world.x, world.y, world.z],
      surfaces: [],
    };
    this.objects.push(this.current);
    fn();
    this.current = previous;
  }

  private matrix(p: Placement): THREE.Matrix4 {
    return this.stack[this.stack.length - 1].clone().multiply(matrixOf(p));
  }

  private push(surface: Surface, p: Placement): void {
    const m = this.matrix(p);
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const { position, normal } = surface;
    for (let i = 0; i < position.length; i += 3) {
      tmpA.fromArray(position, i).applyMatrix4(m).toArray(position, i);
      tmpB.fromArray(normal, i).applyMatrix3(nm).normalize().toArray(normal, i);
    }
    // A mirroring transform turns triangles inside out; turn them back.
    if (m.determinant() < 0) {
      const ix = surface.index;
      for (let i = 0; i < ix.length; i += 3) {
        [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
      }
    }
    this.current.surfaces.push(surface);
  }

  /**
   * A parametric surface sampled at `us` x `vs`. The front face looks along
   * dP/du x dP/dv. `width` and `height` are its size in metres.
   */
  grid(
    material: string,
    us: number[],
    vs: number[],
    point: (u: number, v: number) => V3,
    width: number,
    height: number,
    o: SurfaceOptions & { normal?: (u: number, v: number) => V3 } = {},
  ): void {
    const position: number[] = [];
    const normal: number[] = [];
    const uv: number[] = [];
    const chartUv: number[] = [];
    const index: number[] = [];
    const u0 = us[0];
    const u1 = us[us.length - 1];
    const v0 = vs[0];
    const v1 = vs[vs.length - 1];
    const eu = (u1 - u0) * 1e-4;
    const ev = (v1 - v0) * 1e-4;
    const [ox, oy] = o.uvOffset ?? [0, 0];
    const sign = o.flip ? -1 : 1;
    for (const v of vs) {
      for (const u of us) {
        position.push(...point(u, v));
        let n: THREE.Vector3;
        if (o.normal) {
          n = new THREE.Vector3(...o.normal(u, v));
        } else {
          // Step slightly inside at poles and edges where a tangent vanishes.
          const uu = Math.min(u1 - eu, Math.max(u0 + eu, u));
          const vv = Math.min(v1 - ev, Math.max(v0 + ev, v));
          const du = new THREE.Vector3(...point(uu + eu, vv)).sub(
            new THREE.Vector3(...point(uu - eu, vv)),
          );
          const dv = new THREE.Vector3(...point(uu, vv + ev)).sub(
            new THREE.Vector3(...point(uu, vv - ev)),
          );
          n = du.cross(dv).multiplyScalar(sign);
        }
        n.normalize();
        normal.push(n.x, n.y, n.z);
        const cu = ((u - u0) / (u1 - u0)) * width;
        const cv = ((v - v0) / (v1 - v0)) * height;
        chartUv.push(cu, cv);
        uv.push(cu + ox, cv + oy);
      }
    }
    const nu = us.length;
    for (let j = 0; j + 1 < vs.length; j++) {
      for (let i = 0; i + 1 < nu; i++) {
        const a = j * nu + i;
        const b = a + 1;
        const c = a + nu + 1;
        const d = a + nu;
        if (o.flip) index.push(a, c, b, a, d, c);
        else index.push(a, b, c, a, c, d);
      }
    }
    this.push(
      {
        material,
        position,
        normal,
        uv,
        index,
        chart:
          o.chart === false
            ? null
            : { w: width, h: height, uv: chartUv, density: o.density ?? 1 },
      },
      o,
    );
  }

  /** A flat rectangle of `width` x `height` facing +z, centred on the origin. */
  quad(material: string, width: number, height: number, o: SurfaceOptions = {}): void {
    this.grid(
      material,
      [-width / 2, width / 2],
      [-height / 2, height / 2],
      (u, v) => [u, v, 0],
      width,
      height,
      { ...o, normal: () => [0, 0, 1] },
    );
  }

  /**
   * A box with rounded edges. `faces` picks which of "xXyYzZ" (lower case is
   * the negative side) to build.
   */
  box(
    material: string,
    size: V3,
    o: SurfaceOptions & { radius?: number; faces?: string; segments?: number } = {},
  ): void {
    const half: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
    const r = Math.min(o.radius ?? 0.008, ...half);
    const inner: V3 = [half[0] - r, half[1] - r, half[2] - r];
    const faces = o.faces ?? "xXyYzZ";
    const samples = (h: number): number[] => {
      if (r <= 0.0005) return [-h, h];
      const s = [-h, -h + r * 0.45, -h + r];
      const mid = o.segments ?? 1;
      for (let i = 1; i < mid; i++) {
        s.push(-h + r + ((2 * h - 2 * r) * i) / mid);
      }
      s.push(h - r, h - r * 0.45, h);
      return s.filter((x, i) => i === 0 || x - s[i - 1] > 1e-6);
    };
    // axis, sign, u axis, u sign, v axis, v sign
    const table: [string, number, number, number, number, number, number][] = [
      ["X", 0, 1, 2, -1, 1, 1],
      ["x", 0, -1, 2, 1, 1, 1],
      ["Y", 1, 1, 0, 1, 2, -1],
      ["y", 1, -1, 0, 1, 2, 1],
      ["Z", 2, 1, 0, 1, 1, 1],
      ["z", 2, -1, 0, -1, 1, 1],
    ];
    for (const [key, axis, sign, ua, us, va, vs] of table) {
      if (!faces.includes(key)) continue;
      const raw = (u: number, v: number): V3 => {
        const q: V3 = [0, 0, 0];
        q[axis] = sign * half[axis];
        q[ua] = us * u;
        q[va] = vs * v;
        return q;
      };
      const rounded = (u: number, v: number): [V3, V3] => {
        const q = raw(u, v);
        const c: V3 = [0, 0, 0];
        const d: V3 = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          c[k] = Math.max(-inner[k], Math.min(inner[k], q[k]));
          d[k] = q[k] - c[k];
        }
        const len = Math.hypot(...d);
        if (len < 1e-9) {
          d[axis] = sign;
          return [q, d];
        }
        for (let k = 0; k < 3; k++) d[k] /= len;
        return [[c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r], d];
      };
      this.grid(
        material,
        samples(half[ua]),
        samples(half[va]),
        (u, v) => rounded(u, v)[0],
        size[ua],
        size[va],
        { ...o, normal: (u, v) => rounded(u, v)[1] },
      );
    }
  }

  /**
   * Revolves a profile of [radius, y] points (listed bottom to top for an
   * outward surface) around the y axis.
   */
  lathe(
    material: string,
    profile: [number, number][],
    segments: number,
    o: SurfaceOptions & { sharp?: boolean; arc?: [number, number]; squash?: number } = {},
  ): void {
    // Hard edges: build each profile segment as its own band.
    if (o.sharp) {
      for (let i = 0; i + 1 < profile.length; i++) {
        this.lathe(material, [profile[i], profile[i + 1]], segments, {
          ...o,
          sharp: false,
        });
      }
      return;
    }
    const lengths = [0];
    let maxR = 0;
    for (let i = 0; i < profile.length; i++) {
      maxR = Math.max(maxR, profile[i][0]);
      if (i > 0) {
        lengths.push(
          lengths[i - 1] +
            Math.hypot(
              profile[i][0] - profile[i - 1][0],
              profile[i][1] - profile[i - 1][1],
            ),
        );
      }
    }
    const total = lengths[lengths.length - 1];
    if (total <= 0) return;
    const at = (s: number): [number, number] => {
      let i = 1;
      while (i + 1 < profile.length && lengths[i] < s) i++;
      const span = lengths[i] - lengths[i - 1] || 1;
      const t = Math.max(0, Math.min(1, (s - lengths[i - 1]) / span));
      return [
        profile[i - 1][0] + (profile[i][0] - profile[i - 1][0]) * t,
        profile[i - 1][1] + (profile[i][1] - profile[i - 1][1]) * t,
      ];
    };
    const [a0, a1] = o.arc ?? [0, Math.PI * 2];
    const us = Array.from(
      { length: segments + 1 },
      (_, i) => a0 + ((a1 - a0) * i) / segments,
    );
    const squash = o.squash ?? 1;
    this.grid(
      material,
      us,
      lengths,
      (a, s) => {
        const [r, y] = at(s);
        return [r * Math.cos(a), y, -r * Math.sin(a) * squash];
      },
      (a1 - a0) * maxR,
      total,
      o,
    );
  }

  /** A capped cylinder along y, centred on the origin. */
  cylinder(
    material: string,
    rBottom: number,
    rTop: number,
    height: number,
    segments: number,
    o: SurfaceOptions & { capTop?: boolean; capBottom?: boolean; capMaterial?: string } = {},
  ): void {
    const h = height / 2;
    this.lathe(material, [[rBottom, -h], [rTop, h]], segments, o);
    const cap = o.capMaterial ?? material;
    if (o.capTop !== false && rTop > 0) this.disc(cap, rTop, segments, h, 1, o);
    if (o.capBottom !== false && rBottom > 0) this.disc(cap, rBottom, segments, -h, -1, o);
  }

  /** A flat disc at height y facing up (dir 1) or down (dir -1). */
  disc(
    material: string,
    radius: number,
    segments: number,
    y: number,
    dir: 1 | -1,
    o: SurfaceOptions = {},
  ): void {
    const position: number[] = [0, y, 0];
    const normal: number[] = [0, dir, 0];
    const chartUv: number[] = [radius, radius];
    const index: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const z = -Math.sin(a) * radius;
      position.push(x, y, z);
      normal.push(0, dir, 0);
      chartUv.push(x + radius, radius - z);
    }
    for (let i = 1; i <= segments; i++) {
      if (dir === 1) index.push(0, i, i + 1);
      else index.push(0, i + 1, i);
    }
    this.push(
      {
        material,
        position,
        normal,
        uv: chartUv.slice(),
        index,
        chart:
          o.chart === false
            ? null
            : { w: radius * 2, h: radius * 2, uv: chartUv, density: o.density ?? 1 },
      },
      o,
    );
  }

  sphere(
    material: string,
    radius: number,
    segments: number,
    rings: number,
    o: SurfaceOptions = {},
  ): void {
    const profile: [number, number][] = [];
    for (let i = 0; i <= rings; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / rings;
      profile.push([Math.max(1e-5, Math.cos(a) * radius), Math.sin(a) * radius]);
    }
    this.lathe(material, profile, segments, o);
  }

  /** A tube along a smooth curve through `points`. */
  tube(
    material: string,
    points: V3[],
    radius: number | ((t: number) => number),
    steps: number,
    radial: number,
    o: SurfaceOptions & { caps?: boolean; closed?: boolean } = {},
  ): void {
    const curve = new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      o.closed ?? false,
      "centripetal",
    );
    const frames = curve.computeFrenetFrames(steps, o.closed ?? false);
    const r = typeof radius === "number" ? () => radius : radius;
    const length = curve.getLength();
    const us = Array.from({ length: radial + 1 }, (_, i) => (i / radial) * Math.PI * 2);
    const vs = Array.from({ length: steps + 1 }, (_, i) => i);
    const centre = vs.map((i) => curve.getPointAt(i / steps));
    this.grid(
      material,
      us,
      vs,
      (a, v) => {
        const i = Math.max(0, Math.min(steps, Math.round(v)));
        const c = centre[i];
        const n = frames.normals[i];
        const b = frames.binormals[i];
        const rr = r(i / steps);
        return [
          c.x + rr * (Math.cos(a) * n.x + Math.sin(a) * b.x),
          c.y + rr * (Math.cos(a) * n.y + Math.sin(a) * b.y),
          c.z + rr * (Math.cos(a) * n.z + Math.sin(a) * b.z),
        ];
      },
      Math.PI * 2 * r(0.5),
      length,
      {
        ...o,
        normal: (a, v) => {
          const i = Math.max(0, Math.min(steps, Math.round(v)));
          const n = frames.normals[i];
          const b = frames.binormals[i];
          return [
            Math.cos(a) * n.x + Math.sin(a) * b.x,
            Math.cos(a) * n.y + Math.sin(a) * b.y,
            Math.cos(a) * n.z + Math.sin(a) * b.z,
          ];
        },
      },
    );
    if (o.caps) {
      const placement = matrixOf(o);
      for (const [t, i] of [[0, 0], [1, steps]] as const) {
        const rr = r(t);
        if (rr > 1e-4) {
          const c = centre[i].clone().applyMatrix4(placement);
          this.sphere(material, rr, radial, 4, {
            density: o.density,
            chart: o.chart,
            at: [c.x, c.y, c.z],
          });
        }
      }
    }
  }

  /** Loose triangles, lit per vertex (needles, leaves, star points). */
  triangles(
    material: string,
    position: number[],
    normal: number[],
    o: Placement = {},
  ): void {
    const count = position.length / 3;
    this.push(
      {
        material,
        position,
        normal,
        uv: new Array(count * 2).fill(0),
        index: Array.from({ length: count }, (_, i) => i),
        chart: null,
      },
      o,
    );
  }
}

/** Evenly spaced samples from a to b. */
export function range(a: number, b: number, steps: number): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => a + ((b - a) * i) / steps);
}
