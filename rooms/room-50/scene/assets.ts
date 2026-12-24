import * as THREE from "three";

type Vec3 = [number, number, number];
export type MeshEntry = {
  group: string;
  material: string;
  lit: "map" | "vertex" | null;
  outside: boolean;
  origin: Vec3;
  count: number;
  index: [offset: number, length: number, bytes: number];
  reach?: number;
  attributes: Record<string, [offset: number, size: number, type: string]>;
};
type Copies = { count: number; place: number; light: number };
export type Doc = {
  lightScale: number;
  seaLightScale: number;
  meshes: MeshEntry[];
  twigs: Record<string, Copies>;
  twigShapes: Record<"full" | "light", { count: number; position: number; normal: number; kind: number; index: [number, number] }>;
  balls: Copies & { colours: string[] };
  bulbs: [number, number, number, number][];
  instances: Record<"worm" | "lampfish" | "smoke" | "glow", number[][]>;
  anchors: {
    chandelier: Vec3;
    button: Vec3;
    switch_a: { at: Vec3; axis: Vec3; out: Vec3 };
    switch_b: { at: Vec3; axis: Vec3; out: Vec3 };
    board: { cells: Vec3[]; right: Vec3; up: Vec3; out: Vec3; at: Vec3 };
    needle: { at: Vec3; axis: Vec3 };
    hand: { at: Vec3; axis: Vec3 };
    mouth: { at: Vec3; right: Vec3; out: Vec3; w: number; h: number };
    valve: Vec3;
    treetop: Vec3;
    map: Vec3;
    gramophone: Vec3;
    ledger: Vec3;
    letter: Vec3;
    mug: Vec3;
    gifts: string[];
    visor: { at: Vec3; right: Vec3; up: Vec3; out: Vec3; r: number };
    hat: Vec3;
    duck: Vec3;
    cat: Vec3;
  };
  marks: { whaleEye: Vec3; ottoArms: Vec3[]; seahorseNose: Vec3 };
  moon: Vec3;
  tree: Vec3;
};

/** The geometry travels zipped. Some servers unzip such files on their own, so this looks before it does. */
async function unzip(r: Response) {
  const raw = await r.arrayBuffer();
  const [a, b] = new Uint8Array(raw, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return raw;
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** Blender counts z upwards, three.js counts y. */
export const v3 = ([x, y, z]: number[]) => new THREE.Vector3(x, z, -y);

const TYPES = { i2: Int16Array, i1: Int8Array, u1: Uint8Array, u2: Uint16Array, f4: Float32Array } as const;

export function buildGeometry(e: MeshEntry, bin: ArrayBuffer) {
  const g = new THREE.BufferGeometry();
  const read = (name: string) => {
    const a = e.attributes[name];
    if (!a) return null;
    const [offset, size, type] = a;
    return { size, data: new TYPES[type as keyof typeof TYPES](bin, offset, e.count * size) };
  };
  const p = read("position")!;
  const k = e.reach ? e.reach / 32767 : 1;
  const pos = new Float32Array(e.count * 3);
  for (let i = 0, a = 0, b = 0; i < e.count; i++, a += p.size, b += 3) {
    pos[b] = p.data[a] * k;
    pos[b + 1] = p.data[a + 2] * k;
    pos[b + 2] = -p.data[a + 1] * k;
  }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const n = read("normal")!;
  const nor = new Int8Array(e.count * 4);
  for (let i = 0; i < e.count * 4; i += 4) {
    nor[i] = n.data[i];
    nor[i + 1] = n.data[i + 2];
    nor[i + 2] = -n.data[i + 1];
  }
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 4, true));
  const uv = read("uv");
  if (uv) g.setAttribute("uv", new THREE.BufferAttribute(uv.data, 2));
  const uv1 = read("uv1");
  if (uv1) g.setAttribute("uv1", new THREE.BufferAttribute(uv1.data, 2, true));
  const tint = read("tint");
  if (tint) g.setAttribute("tint", new THREE.BufferAttribute(tint.data, 4, true));
  const light = read("light");
  if (light?.size === 8) {
    const both = new THREE.InterleavedBuffer(light.data, 8);
    g.setAttribute("light", new THREE.InterleavedBufferAttribute(both, 4, 0, true));
    g.setAttribute("light2", new THREE.InterleavedBufferAttribute(both, 2, 4, true));
  } else if (light) g.setAttribute("light", new THREE.BufferAttribute(light.data, light.size, true));
  const [offset, length, bytes] = e.index;
  g.setIndex(new THREE.BufferAttribute(bytes === 2 ? new Uint16Array(bin, offset, length) : new Uint32Array(bin, offset, length), 1));
  g.computeBoundingSphere();
  return g;
}

export class Assets {
  doc!: Doc;
  bin!: ArrayBuffer;
  private textures = new Map<string, THREE.Texture>();
  private jobs: Promise<unknown>[] = [];
  private done = 0;
  constructor(private progress: (part: number) => void) {}

  private track<T>(job: Promise<T>) {
    this.jobs.push(job);
    const arrived = () => this.progress(++this.done / Math.max(this.jobs.length, 1));
    job.then(arrived, () => {});            // a failure is news for whoever waits for the job
    return job;
  }

  async load() {
    const doc = this.track(fetch("/room/room.json").then((r) => ok(r).json()));
    const bin = this.track(fetch("/room/room.bin.gz").then((r) => unzip(ok(r))));
    this.doc = await doc;
    this.bin = await bin;
  }

  /** Textures may be used at once; they fill in when they arrive. `settled` waits for them. */
  texture = (name: string, colour = false, path = `/room/tex/${name}.webp`) => {
    const known = this.textures.get(path);
    if (known) return known;
    const t = new THREE.Texture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    this.textures.set(path, t);
    this.track(
      new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";      // inside a sandboxed iframe even our own pictures count as foreign
        img.decoding = "async";
        img.onload = () => {
          t.image = img;
          t.needsUpdate = true;
          img.decode().then(resolve, () => resolve());
        };
        img.onerror = () => reject(new Error(`could not load ${path}`));
        img.src = path;
      }),
    );
    return t;
  };

  lightMap(name: string) {
    const t = this.texture(name, false, `/room/${name}.webp`);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.anisotropy = 1;
    return t;
  }

  async settled() {
    await Promise.all(this.jobs);
    return [...this.textures.values()];
  }
}

function ok(r: Response) {
  if (!r.ok) throw new Error(`${r.url}: ${r.status}`);
  return r;
}
