// Loads everything blender/export.py wrote: geometry, baked light, textures,
// light probes and the named places (anchors) the engine decorates.

import * as THREE from "three";

export const BASE = "/room";

export interface MeshEntry {
  group: string;
  mat: string;
  bake: "map" | "vertex" | "none";
  atlas: "int" | "ext";
  count: number;
  indices: number;
  centre: [number, number, number];
  scale: number;
  attrs: Record<string, number>;
  index: number;
  wide: boolean;
}

export interface MaterialSpec {
  tex?: string;
  normal?: string;
  color: string;
  rough: number;
  metal?: number;
  sheen?: number;
  sparkle?: number;
  double?: boolean;
  glow?: [string, number];
  switch?: "lamps" | "fire";
}

export type V3 = [number, number, number];

export interface Box {
  c: V3;
  s: V3;
}

export interface Anchors {
  hotspots: Record<string, Box>;
  colliders: [number, number, number, number][];
  window: { x0: number; x1: number; sill: number; spring: number; rise: number; z: number };
  oculus: { x: number; y: number; r: number; z: number };
  fairy: [number, number, number, "shell" | "fixed" | "tree"][];
  switch: V3;
  holdCandles: V3[];
  board: { c: V3; w: number; h: number };
  bedsideLamp: V3;
  musicbox: V3;
  painting: { c: V3; w: number; h: number };
  sconces: V3[];
  candles: [number, number, number, number, "lamps" | "always", string][];
  chandelier: V3;
  fire: { c: V3; w: number; h: number };
  clock: { c: V3; r: number };
  stockings: V3[];
  cat: { head: V3; body: V3; base: V3 };
  steam: V3;
  plaque: { c: V3; r: number };
  globe: { c: V3; r: number; base: number };
  button: V3;
  sign: V3;
  letter: V3;
  ornaments: [number, number, number, number, string][];
  star: V3;
  track: { c: V3; r: number };
  waiting: V3[];
  room: { hw: number; hd: number; eave: number; ridge: number };
  smoke: V3;
  doorLantern: V3;
  lampPost: V3;
  deerNose: V3;
  footprints: [number, number, number, number][];
  shell_globe: { c: V3; r: number; ground: number };
}

export interface Manifest {
  meshes: MeshEntry[];
  materials: Record<string, MaterialSpec>;
  anchors: Anchors;
  mapScale: Record<string, number>;
  vertexScale: Record<string, number>;
}

/** Light arriving from +x, -x, +y, -y, +z, -z. */
export type Cube = number[][];
export type Probe = { lamps: Cube; fire: Cube; ambient: Cube };

export interface Assets {
  manifest: Manifest;
  probes: Record<string, Probe>;
  geometries: THREE.BufferGeometry[];
  textures: Map<string, THREE.Texture>;
  lightmaps: Record<"int" | "ext", THREE.Texture[]>;
}

const GROUPS = ["lamps", "fire", "ambient"] as const;

export async function loadAssets(
  maxAnisotropy: number,
  onProgress: (fraction: number) => void,
): Promise<Assets> {
  let done = 0;
  let total = 1;
  const tick = () => onProgress(Math.min(1, ++done / total));

  const manifest = (await fetchJson(`${BASE}/room.json`)) as Manifest;
  const textureNames = new Set<string>();
  for (const spec of Object.values(manifest.materials)) {
    if (spec.tex) textureNames.add(spec.tex);
    if (spec.normal) textureNames.add(spec.normal);
  }
  textureNames.add("frost");
  total = textureNames.size + 6 + 2;

  const loader = new THREE.TextureLoader();
  const textures = new Map<string, THREE.Texture>();
  const textureJobs = [...textureNames].map(async (name) => {
    const texture = await loader.loadAsync(`${BASE}/tex/${name}.webp`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = Math.min(8, maxAnisotropy);
    texture.colorSpace = name.endsWith("_n") ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    textures.set(name, texture);
    tick();
  });

  const lightmaps = { int: [] as THREE.Texture[], ext: [] as THREE.Texture[] };
  const lightJobs = (["int", "ext"] as const).flatMap((atlas) =>
    GROUPS.map(async (group, i) => {
      const texture = await loader.loadAsync(`${BASE}/lm_${atlas}_${group}.webp`);
      // Rows were written bottom-up, exactly as the UVs expect them.
      texture.flipY = false;
      texture.colorSpace = THREE.NoColorSpace;
      texture.anisotropy = Math.min(4, maxAnisotropy);
      lightmaps[atlas][i] = texture;
      tick();
    }),
  );

  const binary = fetch(`${BASE}/room.bin`).then((r) => {
    if (!r.ok) throw new Error("The room's furniture did not arrive (room.bin).");
    return r.arrayBuffer();
  });
  const probes = fetchJson(`${BASE}/probes.json`) as Promise<Record<string, Probe>>;

  const [buffer, probeData] = await Promise.all([binary, probes, ...textureJobs, ...lightJobs]);
  tick();
  const geometries = manifest.meshes.map((entry) => buildGeometry(buffer as ArrayBuffer, entry));
  tick();
  return {
    manifest,
    probes: probeData as Record<string, Probe>,
    geometries,
    textures,
    lightmaps,
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The room could not be loaded (${url}: ${response.status}).`);
  return response.json();
}

function buildGeometry(buffer: ArrayBuffer, entry: MeshEntry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const n = entry.count;
  const at = entry.attrs;
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Int16Array(buffer, at.position, n * 3), 3, true),
  );
  const normals = new THREE.InterleavedBuffer(new Int8Array(buffer, at.normal, n * 4), 4);
  geometry.setAttribute("normal", new THREE.InterleavedBufferAttribute(normals, 3, 0, true));
  geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(buffer, at.uv, n * 2), 2));
  if (at.uv2 !== undefined) {
    geometry.setAttribute("lmUv", new THREE.BufferAttribute(new Uint16Array(buffer, at.uv2, n * 2), 2, true));
  }
  for (const name of ["tint", "light0", "light1", "light2"]) {
    if (at[name] === undefined) continue;
    const data = new THREE.InterleavedBuffer(new Uint8Array(buffer, at[name], n * 4), 4);
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, 3, 0, true));
  }
  const index = entry.wide
    ? new Uint32Array(buffer, entry.index, entry.indices)
    : new Uint16Array(buffer, entry.index, entry.indices);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
