import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const BASE = "/room/";

export type LightPeaks = Record<string, number[]>;

export interface Assets {
  /** Every object from Blender by name; one object may use several materials. */
  parts: Map<string, { material: string; geometry: THREE.BufferGeometry }[]>;
  tex: Record<string, THREE.Texture>;
  peaks: LightPeaks;
}

/** Undoes the compact storage format, so geometry can be moved and reshaped freely. */
function unpack(mesh: THREE.Mesh): THREE.BufferGeometry {
  const source = mesh.geometry;
  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { count, itemSize } = attribute;
    const values = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = attribute.getComponent(i, k);
    }
    result.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  result.setIndex(source.index);
  mesh.updateWorldMatrix(true, false);
  result.applyMatrix4(mesh.matrixWorld);
  source.dispose();
  return result;
}

const COLOURS = ["parquet", "wallpaper", "marble", "nero", "stone", "stone_block", "walnut", "rug"];
const DETAILS = ["parquet", "wallpaper", "marble", "nero", "stone", "stone_block", "walnut", "linen", "velvet", "snow", "leather"];
const MAPS = ["arch", "furn", "balcony"];

export async function loadAssets(anisotropy: number, onProgress: (share: number) => void): Promise<Assets> {
  const textures = new THREE.TextureLoader();
  const sharp = Math.min(6, anisotropy);
  const tex: Record<string, THREE.Texture> = {};
  let done = 0;
  const jobs: Promise<unknown>[] = [];
  const track = <T,>(job: Promise<T>, weight = 1): Promise<T> => {
    total += weight;
    const counted = job.then((value) => {
      done += weight;
      onProgress(done / total);
      return value;
    });
    jobs.push(counted);
    return counted;
  };
  let total = 0;

  const load = async (key: string, file: string, colour: boolean, tiled: boolean) => {
    const texture = await textures.loadAsync(`${BASE}${file}.webp`);
    texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (tiled) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = tiled ? sharp : 4;
    texture.flipY = tiled;
    texture.needsUpdate = true;
    tex[key] = texture;
  };
  for (const name of COLOURS) track(load(name, `tex/${name}`, true, true));
  for (const name of DETAILS) track(load(`${name}_d`, `tex/${name}_d`, false, true));
  for (const name of MAPS) {
    // glTF counts texture rows from the top, so these are not flipped.
    track(load(`${name}_lamps`, `${name}_lamps`, false, false), 2);
    track(load(`${name}_night`, `${name}_night`, false, false), 2);
  }

  const gltf = track(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${BASE}room.glb`), 8);
  const light = track(fetch(`${BASE}light.json`).then((r) => r.json() as Promise<LightPeaks>));
  await Promise.all(jobs);

  const parts: Assets["parts"] = new Map();
  const { scene } = await gltf;
  for (const node of scene.children) {
    const list: { material: string; geometry: THREE.BufferGeometry }[] = [];
    node.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        list.push({ material: (child.material as THREE.Material).name, geometry: unpack(child) });
      }
    });
    parts.set(node.name, list);
  }
  return { parts, tex, peaks: await light };
}
