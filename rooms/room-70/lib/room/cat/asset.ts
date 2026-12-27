import * as THREE from "three";
import { ask, insist } from "../insist";

/** One typed array inside cat.bin. */
interface Slice {
  at: number;
  type: "uint8" | "int8" | "uint16" | "int16" | "float32";
  count: number;
}

interface PartHeader {
  min: [number, number, number];
  size: [number, number, number];
  longestFur: number;
  uvSize: number;
  /** The first indices belong to triangles with short fur. */
  shortFur: number;
  position: Slice;
  normal: Slice;
  comb: Slice;
  colour: Slice;
  light: Slice;
  bones: Slice;
  uv: Slice;
  combUv: Slice;
  index: Slice;
}

export type PartName = "head" | "headFur" | "body" | "bodyFur" | "paw" | "pawFur";

type Triple = [number, number, number];

/** What tools/cat/build.py writes in front of the arrays. */
export interface CatHeader {
  /** Fine meshes for the skin, light ones for the layers of fur. */
  parts: Record<PartName, PartHeader>;
  whiskers: Slice;
  earTufts: Slice;
  bones: string[];
  pawBones: string[];
  lights: { fire: Triple; tree: Triple; night: Triple; globe: Triple };
  head: { centre: Triple; neck: Triple };
  /** `axes` are three column vectors: outer corner, up, line of sight, for the eye at +x. */
  eye: { centre: Triple; axes: number[]; radius: number; cornerZ: number; lidRest: [number, number]; lidShut: number; upperSkew: number };
  ear: { base: Triple; axes: number[] };
  tail: Triple[];
  paw: { toes: Triple[]; wristY: number; elbowY: number; shoulderY: number };
}

export interface CatPart {
  geometry: THREE.BufferGeometry;
  header: PartHeader;
}

export interface CatAsset {
  header: CatHeader;
  parts: Record<PartName, CatPart>;
  /** 10 floats each: root, direction, length, bend, width, kind. Head space. */
  whiskers: Float32Array;
  /** 11 floats each: root, direction, tip direction, length, bone. Head space. */
  earTufts: Float32Array;
}

const ARRAYS = { uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, int16: Int16Array, float32: Float32Array };

async function download(url: string, onProgress?: (f: number) => void): Promise<ArrayBuffer> {
  const response = await ask(url);
  if (!response.body) throw new Error(`${url}: empty`);
  const total = Number(response.headers.get("content-length")) || 1_500_000;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onProgress?.(Math.min(size / total, 1));
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all.buffer;
}

export async function loadCatAsset(url: string, onProgress?: (f: number) => void): Promise<CatAsset> {
  const buffer = await insist(() => download(url, onProgress));
  const headerLength = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as CatHeader;
  const start = 4 + headerLength;
  const slice = (s: Slice) => new ARRAYS[s.type](buffer, start + s.at, s.count);

  const part = (h: PartHeader): CatPart => {
    const g = new THREE.BufferGeometry();
    // xyz packed to 0..1, w is the fur length. (Not called position: three.js declares that as a vec3.)
    g.setAttribute("aPlace", new THREE.BufferAttribute(slice(h.position), 4, true));
    g.setAttribute("aNormal", new THREE.BufferAttribute(slice(h.normal), 4, true)); // w: lid weight
    g.setAttribute("aComb", new THREE.BufferAttribute(slice(h.comb), 4, true)); // w: breathing
    g.setAttribute("aColour", new THREE.BufferAttribute(slice(h.colour), 4, true)); // sRGB, w: wetness
    g.setAttribute("aLight", new THREE.BufferAttribute(slice(h.light), 4, true)); // fire, tree, night, globe
    g.setAttribute("aBones", new THREE.BufferAttribute(slice(h.bones), 4, true)); // bone, bone, weight, openness
    g.setAttribute("aUv", new THREE.BufferAttribute(slice(h.uv), 2, true));
    g.setAttribute("aCombUv", new THREE.BufferAttribute(slice(h.combUv), 4, true)); // combing direction in the uv plane
    g.setIndex(new THREE.BufferAttribute(slice(h.index), 1));
    return { geometry: g, header: h };
  };
  return {
    header,
    parts: Object.fromEntries(Object.entries(header.parts).map(([name, h]) => [name, part(h)])) as Record<PartName, CatPart>,
    whiskers: slice(header.whiskers) as Float32Array,
    earTufts: slice(header.earTufts) as Float32Array,
  };
}
