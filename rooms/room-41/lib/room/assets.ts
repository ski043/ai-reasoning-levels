import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from "three";

interface MeshEntry {
  name: string;
  material: string;
  vertices: number;
  indices: number;
  position: number;
  normal: number;
  uv?: number;
  light?: number;
  color: number;
  index: number;
  wide: boolean;
  matrix?: number[];
}

export interface Lamp {
  kind: "glow" | "ember";
  name: string;
  at: [number, number, number];
  size: number;
}

export interface Part {
  name: string;
  material: string;
  geometry: BufferGeometry;
  matrix: Matrix4 | null;
}

export interface Pack {
  parts: Part[];
  lamps: Lamp[];
}

const BASE = "/room/";

/** Reports how much of the download has arrived. */
export class Progress {
  private total = 0;
  private loaded = 0;
  constructor(private readonly report: (fraction: number) => void) {}
  expect(weight: number) {
    this.total += weight;
  }
  add(weight: number) {
    this.loaded += weight;
    this.report(Math.min(1, this.loaded / Math.max(1, this.total)));
  }
}

/** Connections drop now and then; ask a few times before giving up. */
async function patiently<T>(work: (again: boolean) => Promise<T>): Promise<T> {
  for (const pause of [500, 1500, 4000]) {
    try {
      return await work(pause > 500);
    } catch {
      await new Promise((done) => setTimeout(done, pause));
    }
  }
  return work(true);
}

const get = <T>(url: string, read: (response: Response) => Promise<T>): Promise<T> =>
  patiently(async (again) => {
    // The second time, do not trust a copy that may be broken.
    const response = await fetch(url, { cache: again ? "reload" : "default" });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return read(response);
  });

export async function loadPack(name: string, weight: number, progress: Progress): Promise<Pack> {
  progress.expect(weight);
  const [manifest, buffer] = await Promise.all([
    get(`${BASE}${name}.json`, (r) => r.json() as Promise<{ bytes: number; meshes: MeshEntry[]; lamps?: Lamp[] }>),
    get(`${BASE}${name}.bin.gz`, async (r) => new Response((await r.blob()).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),
  ]);
  if (buffer.byteLength !== manifest.bytes) throw new Error(`${name}: incomplete download`);
  const parts = manifest.meshes.map((m): Part => {
    const g = new BufferGeometry();
    const n = m.vertices;
    g.setAttribute("position", new BufferAttribute(new Float32Array(buffer, m.position, n * 3), 3));
    g.setAttribute("normal", new BufferAttribute(new Int8Array(buffer, m.normal, n * 4), 4, true));
    if (m.uv !== undefined) g.setAttribute("uv", new BufferAttribute(new Float32Array(buffer, m.uv, n * 2), 2));
    if (m.light !== undefined) g.setAttribute("light", new BufferAttribute(new Uint16Array(buffer, m.light, n * 2), 2, true));
    g.setAttribute("tint", new BufferAttribute(new Uint8Array(buffer, m.color, n * 4), 4, true));
    g.setIndex(new BufferAttribute(m.wide ? new Uint32Array(buffer, m.index, m.indices) : new Uint16Array(buffer, m.index, m.indices), 1));
    g.computeBoundingSphere();
    return { name: m.name, material: m.material, geometry: g, matrix: m.matrix ? new Matrix4().fromArray(m.matrix) : null };
  });
  progress.add(weight);
  return { parts, lamps: manifest.lamps ?? [] };
}

export async function loadTexture(
  name: string,
  { srgb = false, repeat = false, mipmaps = true, anisotropy = 1 }: { srgb?: boolean; repeat?: boolean; mipmaps?: boolean; anisotropy?: number },
  progress: Progress,
): Promise<Texture> {
  progress.expect(1);
  // Light maps and normal maps are data: no colour management, no premultiplication.
  const bitmap = await get(`${BASE}${name}.webp`, async (r) => createImageBitmap(await r.blob(), { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" }));
  const t = new Texture(bitmap);
  t.flipY = false;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.generateMipmaps = mipmaps;
  t.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  progress.add(1);
  return t;
}
