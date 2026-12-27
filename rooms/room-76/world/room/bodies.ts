// Rigid bodies of the suite: walls, doors, lids and every loose object. Each
// body owns a matrix that moves it away from its modelled rest pose. The
// matrices live in a float texture that the merged meshes read per vertex, and
// are mirrored onto groups that carry effects and click targets.
import * as THREE from 'three';
import { BODY_TEXELS } from './shading';

export interface RootInfo {
  pivot: number[];
  parent: string | null;
  extras: { min?: number[]; max?: number[]; quat?: number[]; swing?: number };
}

const ONE = new THREE.Vector3(1, 1, 1);
const m1 = new THREE.Matrix4();
const v1 = new THREE.Vector3();

export class Bodies {
  readonly names: string[] = [];
  readonly info: RootInfo[] = [];
  readonly pivot: THREE.Vector3[] = [];
  readonly local: THREE.Matrix4[] = [];
  readonly world: THREE.Matrix4[] = [];
  readonly texture: THREE.DataTexture;
  private parent: number[] = [];
  private index = new Map<string, number>();
  private followers: { i: number; o: THREE.Group; shared: boolean }[] = [];
  private data: Float32Array;

  constructor(roots: Record<string, RootInfo>) {
    const root: RootInfo = { pivot: [0, 0, 0], parent: null, extras: {} };
    this.add('static', root);
    this.add('balcony', root);
    // parents before children
    const pending = Object.entries(roots).filter(([n]) => !this.index.has(n));
    while (pending.length) {
      const k = pending.findIndex(([, r]) => !r.parent || this.index.has(r.parent));
      const [name, r] = pending.splice(Math.max(0, k), 1)[0];
      this.add(name, r);
    }
    this.data = new Float32Array(BODY_TEXELS * 4 * this.names.length);
    this.texture = new THREE.DataTexture(this.data, BODY_TEXELS, this.names.length, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.commit();
  }

  private add(name: string, r: RootInfo) {
    this.index.set(name, this.names.length);
    this.names.push(name);
    this.info.push(r);
    this.pivot.push(new THREE.Vector3().fromArray(r.pivot));
    this.local.push(new THREE.Matrix4());
    this.world.push(new THREE.Matrix4());
    this.parent.push(r.parent ? this.index.get(r.parent) ?? 0 : -1);
  }

  id(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`room: unknown body ${name}`);
    return i;
  }

  has(name: string): boolean {
    return this.index.has(name);
  }

  /** A group that moves with the body; add children in rest coordinates. */
  follow(name: string): THREE.Group {
    const i = this.id(name);
    const found = this.followers.find((f) => f.i === i && f.shared);
    if (found) return found.o;
    const o = new THREE.Group();
    o.name = `body:${name}`;
    o.matrixAutoUpdate = false;
    this.followers.push({ i, o, shared: true });
    return o;
  }

  /** Like follow(), but a fresh group of its own that the caller parents. */
  track(name: string): THREE.Group {
    const o = new THREE.Group();
    o.matrixAutoUpdate = false;
    this.followers.push({ i: this.id(name), o, shared: false });
    return o;
  }

  get groups(): THREE.Group[] {
    return this.followers.map((f) => f.o);
  }

  /** Rotate about the pivot, then translate (relative to the parent's motion). */
  pose(i: number, rotation: THREE.Quaternion, tx = 0, ty = 0, tz = 0) {
    const p = this.pivot[i];
    this.local[i].compose(v1.set(p.x + tx, p.y + ty, p.z + tz), rotation, ONE);
    this.local[i].multiply(m1.makeTranslation(-p.x, -p.y, -p.z));
  }

  /** Put the pivot at an absolute position with a given orientation. */
  place(i: number, position: THREE.Vector3, rotation: THREE.Quaternion) {
    const p = this.pivot[i];
    this.local[i].compose(position, rotation, ONE);
    this.local[i].multiply(m1.makeTranslation(-p.x, -p.y, -p.z));
  }

  /** How much of its baked light a body trades for moonlight. */
  setAmbient(i: number, v: number) {
    this.data[i * BODY_TEXELS * 4 + 16] = v;
  }

  commit() {
    for (let i = 0; i < this.names.length; i++) {
      const p = this.parent[i];
      if (p >= 0) this.world[i].multiplyMatrices(this.world[p], this.local[i]);
      else this.world[i].copy(this.local[i]);
      const e = this.world[i].elements, o = i * BODY_TEXELS * 4;
      for (let k = 0; k < 16; k++) this.data[o + k] = e[k];
    }
    for (const f of this.followers) {
      f.o.matrix.copy(this.world[f.i]);
      f.o.matrixWorldNeedsUpdate = true;
    }
    this.texture.needsUpdate = true;
  }
}
