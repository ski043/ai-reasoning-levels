import * as THREE from "three";

const BASE = "/room/";

type Part = {
  name: string;
  material: string;
  atlas: number;
  vertices: number;
  indices: number;
  wide: boolean;
  lo: number[];
  hi: number[];
  uvLo: number[];
  uvHi: number[];
  at: Record<string, number>;
  place?: number[];
};

type Plan = {
  meshes: Part[];
  anchors: Record<string, [number, number, number]>;
  obstacles: [number, number, number][];
  gears: Record<string, number>;
};

export type LightScale = Record<"lamp" | "bounce" | "sea" | "fire" | "desk" | "bedside" | "candle", number>;

export type Assets = {
  plan: Plan;
  parts: { part: Part; geometry: THREE.BufferGeometry }[];
  light: LightScale;
  texture: (name: string) => THREE.Texture;
};

const COLOUR = ["oak", "mahogany", "paint", "linen", "wool", "leather", "paper", "quilt", "rug", "rock", "masonry", "skin"].map((n) => `tex/${n}_c`);
const DETAIL = ["oak", "mahogany", "metal", "paint", "linen", "wool", "leather", "paper", "quilt", "rug", "rock", "masonry", "skin"].map((n) => `tex/${n}_n`);
const ART = ["tex/sky", "tex/frieze", "tex/books", "tex/printed"];
const DATA = ["tex/metal_c", "light_0a", "light_0b", "light_0c", "light_1a", "light_1b", "light_1c"];
const TILED = new Set([...COLOUR, ...DETAIL, "tex/metal_c", "tex/frieze"]);

/** Fetches everything the room is made of and reports progress from 0 to 1. */
export async function load(sharpness: number, onProgress: (done: number) => void): Promise<Assets> {
  const textures = new Map<string, THREE.Texture>();
  const names = [...COLOUR, ...DETAIL, ...ART, ...DATA];
  let done = 0;
  const step = <T>(value: T) => {
    done += 1;
    onProgress(done / (names.length + 6));
    return value;
  };
  const get = async (path: string) => {
    const response = await fetch(BASE + path);
    if (!response.ok) throw new Error(`The room could not be loaded (${path}: ${response.status}).`);
    return response;
  };
  const picture = async (name: string) => {
    const image = new Image();
    image.src = `${BASE}${name}.jpg`;
    await image.decode();
    const t = new THREE.Texture(image);
    t.colorSpace = DATA.includes(name) || DETAIL.includes(name) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    if (TILED.has(name)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = name.startsWith("light") ? 1 : sharpness;
    t.name = name;
    t.needsUpdate = true;
    textures.set(name, t);
  };
  const [plan, bytes, light] = await Promise.all([
    get("room.json").then((r) => r.json() as Promise<Plan>).then(step),
    get("room.bin").then((r) => r.arrayBuffer()).then((b) => { done += 3; return step(b); }),
    get("light.json").then((r) => r.json() as Promise<LightScale>).then(step),
    ...names.map((n) => picture(n).then(step)),
  ]);
  return {
    plan,
    light,
    parts: plan.meshes.map((part) => ({ part, geometry: unpack(part, bytes) })),
    texture: (name) => {
      const t = textures.get(name);
      if (!t) throw new Error(`Unknown texture ${name}`);
      return t;
    },
  };
}

/** Positions and pattern coordinates travel as 16-bit fractions of their range. */
function unpack(part: Part, bytes: ArrayBuffer): THREE.BufferGeometry {
  const { vertices: n, at } = part;
  const spread = (from: number, size: number, lo: number[], hi: number[]) => {
    const raw = new Uint16Array(bytes, from, n * size);
    const out = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = lo[k] + (raw[i * size + k] / 65535) * (hi[k] - lo[k]);
    return new THREE.BufferAttribute(out, size);
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", spread(at.position, 3, part.lo, part.hi));
  const packed = new Int16Array(bytes, at.normal, n * 3);
  const normal = new Int16Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) normal[i * 4 + k] = packed[i * 3 + k];
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 4, true));
  g.setAttribute("uv", spread(at.uv, 2, part.uvLo, part.uvHi));
  g.setAttribute("light", new THREE.BufferAttribute(new Uint16Array(bytes, at.light, n * 2), 2, true));
  g.setAttribute("tint", new THREE.BufferAttribute(new Uint8Array(bytes, at.tint, n * 4), 4, true));
  if (at.flow !== undefined) {
    const flow = new Int8Array(bytes, at.flow, n * 3);
    const wide = new Int8Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) wide[i * 4 + k] = flow[i * 3 + k];
    g.setAttribute("flow", new THREE.BufferAttribute(wide, 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(part.wide ? new Uint32Array(bytes, at.index, part.indices) : new Uint16Array(bytes, at.index, part.indices), 1));
  g.computeBoundingSphere();
  return g;
}
