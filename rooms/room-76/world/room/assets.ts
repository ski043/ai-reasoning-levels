// Loads the baked suite and welds it into a handful of draw calls: one mesh
// per surface class and lightmap atlas, with the body of every vertex recorded.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ART_H, ART_RECTS, ART_W } from './art';
import type { Bodies, RootInfo } from './bodies';
import type { LightmapSet } from './shading';
import { specOf, type Cls } from './surfaces';

export interface Marker {
  name: string;
  pos: number[];
  parent: string;
  quat: number[] | null;
  extras: { len?: number; axis?: number; points?: number[][]; rings?: number[][]; radius?: number; size?: number };
}

export interface SuiteInfo {
  roots: Record<string, RootInfo>;
  markers: Marker[];
  maps: Record<'lamps' | 'fire' | 'sky' | 'ao', { file: string; scale: number }>[];
  gamma: number;
}

export async function loadInfo(): Promise<SuiteInfo> {
  const r = await fetch('/models/suite.json');
  if (!r.ok) throw new Error(`room: suite.json ${r.status}`);
  return r.json();
}

export async function loadModel(progress: (f: number) => void): Promise<THREE.Group> {
  const gltf = await new GLTFLoader().loadAsync('/models/suite.glb', (e) => {
    if (e.total) progress(Math.min(1, e.loaded / e.total));
  });
  progress(1);
  return gltf.scene;
}

export async function loadLightmaps(info: SuiteInfo, maxAniso: number, progress: (f: number) => void): Promise<LightmapSet[]> {
  const loader = new THREE.TextureLoader();
  let done = 0;
  const total = info.maps.length * 4;
  const load = async (file: string) => {
    const t = await loader.loadAsync(`/lightmaps/${file}`);
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = Math.min(4, maxAniso);
    t.channel = 1;
    progress(++done / total);
    return t;
  };
  return Promise.all(
    info.maps.map(async (m) => {
      const [lamps, fire, sky, ao] = await Promise.all([load(m.lamps.file), load(m.fire.file), load(m.sky.file), load(m.ao.file)]);
      return { lamps, fire, sky, ao, scale: new THREE.Vector3(m.lamps.scale, m.fire.scale, m.sky.scale) };
    }),
  );
}

export interface Merged {
  cls: Cls;
  /** lightmap atlas; -1 not baked (indoors), -2 not baked (outdoors) */
  atlas: number;
  geometry: THREE.BufferGeometry;
}

interface Piece {
  mesh: THREE.Mesh;
  body: number;
  bodyName: string;
  material: string;
}

export function mergeModel(scene: THREE.Group, bodies: Bodies): Merged[] {
  scene.updateMatrixWorld(true);
  const buckets = new Map<string, { cls: Cls; atlas: number; pieces: Piece[] }>();
  for (const node of scene.children) {
    const bodyName = node.name.split('__')[0];
    const body = bodies.id(bodyName);
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const full = (mesh.material as THREE.Material).name;
      const [material, suffix] = full.split('__');
      const cls = specOf(material).cls;
      let atlas = suffix?.startsWith('a') ? Number(suffix.slice(1)) : -1;
      if (cls === 'glass' || cls === 'window') atlas = -1;
      else if (atlas < 0 && (bodyName === 'balcony' || bodyName === 'int_telescope')) atlas = -2;
      const key = `${cls}|${atlas}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { cls, atlas, pieces: [] }));
      b.pieces.push({ mesh, body, bodyName, material });
    });
  }

  const out: Merged[] = [];
  const v = new THREE.Vector3();
  const colour = new THREE.Color();
  const normalMatrix = new THREE.Matrix3();
  for (const { cls, atlas, pieces } of buckets.values()) {
    let nv = 0, ni = 0;
    for (const p of pieces) {
      nv += p.mesh.geometry.attributes.position.count;
      ni += p.mesh.geometry.index!.count;
    }
    const position = new Float32Array(nv * 3);
    const normal = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const uv1 = new Float32Array(nv * 2);
    const aBody = new Float32Array(nv);
    const aColor = new Float32Array(nv * 3);
    const aPbr = new Float32Array(nv * 3);
    const index = new Uint32Array(ni);
    let base = 0, at = 0;
    for (const { mesh, body, bodyName, material } of pieces) {
      const g = mesh.geometry;
      const pos = g.attributes.position, nor = g.attributes.normal;
      const t0 = g.attributes.uv, t1 = g.attributes.uv1;
      const count = pos.count;
      const spec = specOf(material);
      colour.setHex(spec.color, THREE.SRGBColorSpace);
      normalMatrix.getNormalMatrix(mesh.matrixWorld);
      // glowing logs only in the fireplace, not on the balcony tree trunks
      const variant = spec.cls === 'logs' ? (bodyName === 'wall_w' ? 1 : 0) : spec.v;
      let rect = null as (typeof ART_RECTS)[string] | null;
      let u0 = 0, v0 = 0, du = 1, dv = 1;
      if (cls === 'art' && t0) {
        rect = ART_RECTS[material];
        if (rect.mode === 'bbox') {
          let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
          for (let i = 0; i < count; i++) {
            ax = Math.min(ax, t0.getX(i));
            bx = Math.max(bx, t0.getX(i));
            ay = Math.min(ay, t0.getY(i));
            by = Math.max(by, t0.getY(i));
          }
          u0 = ax;
          v0 = ay;
          du = bx - ax || 1;
          dv = by - ay || 1;
        }
      }
      for (let i = 0; i < count; i++) {
        const k = base + i;
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        v.toArray(position, k * 3);
        v.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
        v.toArray(normal, k * 3);
        if (t0) {
          let x = t0.getX(i), y = t0.getY(i);
          if (rect) {
            x = (rect.x + ((x - u0) / du) * rect.w) / ART_W;
            y = (rect.y + ((y - v0) / dv) * rect.h) / ART_H;
          }
          uv[k * 2] = x;
          uv[k * 2 + 1] = y;
        }
        if (t1) {
          uv1[k * 2] = t1.getX(i);
          uv1[k * 2 + 1] = t1.getY(i);
        }
        aBody[k] = body;
        colour.toArray(aColor, k * 3);
        aPbr[k * 3] = spec.metal;
        aPbr[k * 3 + 1] = spec.rough;
        aPbr[k * 3 + 2] = variant;
      }
      const src = g.index!;
      for (let i = 0; i < src.count; i++) index[at++] = src.getX(i) + base;
      base += count;
      g.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    geometry.setAttribute('aBody', new THREE.BufferAttribute(aBody, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
    geometry.setAttribute('aPbr', new THREE.BufferAttribute(aPbr, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    out.push({ cls, atlas, geometry });
  }
  return out;
}
