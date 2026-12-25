// Loads the baked room and turns it into three.js meshes.

import * as THREE from "three";
import { MATERIALS, type MaterialDef } from "../scene/materials.ts";
import { lightLevels } from "./lighting.ts";
import { paintTexture } from "./textures.ts";

type MeshInfo = {
  material: string;
  lighting: "map" | "vertex";
  vcount: number;
  icount: number;
  wide: boolean;
  position: number;
  normal: number;
  uv: number;
  lmuv: number;
  light: number[];
  index: number;
};

type Header = {
  atlas: number;
  format: string;
  scales: [number, number, number];
  stamp: string;
  objects: { name: string; movable: boolean; pivot: [number, number, number]; meshes: MeshInfo[] }[];
  anchors: {
    bulbs: { p: [number, number, number]; c: number }[];
    flames: { p: [number, number, number]; size: number; electric: boolean }[];
  };
};

export type RoomPart = {
  name: string;
  movable: boolean;
  pivot: THREE.Vector3;
  meshes: { geometry: THREE.BufferGeometry; material: THREE.Material; name: string }[];
};

export type RoomModel = {
  parts: RoomPart[];
  anchors: Header["anchors"];
  calendar: THREE.CanvasTexture;
  /**
   * The same surface for one copy of the room whose things can fly: its resting
   * shadows fade with `lifted` (0..1).
   */
  liftable(material: THREE.Material, lifted: THREE.IUniform<number>): THREE.Material;
  /** Uniforms shared by every surface, so one assignment lights them all. */
  envMap: { value: THREE.CubeTexture | null };
  dispose(): void;
};

const METALS = new Set(["brass", "gold", "silver", "baubleRed", "baubleBlue", "iron", "rope", "ribbonGold", "star", "plaque53", "plaqueButton", "deskSign"]);

const vertexShader = /* glsl */ `
  #ifdef LIGHTMAP
    attribute vec2 lmuv;
    varying vec2 vLm;
  #else
    attribute vec3 lightA;
    attribute vec3 lightB;
    attribute vec3 lightC;
    varying vec3 vA;
    varying vec3 vB;
    varying vec3 vC;
  #endif
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vView;
  void main() {
    #ifdef LIGHTMAP
      vLm = lmuv;
    #else
      vA = lightA;
      vB = lightB;
      vC = lightC;
    #endif
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vView = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  #ifdef LIGHTMAP
    uniform sampler2D lmA;
    uniform sampler2D lmB;
    uniform sampler2D lmC;
    // what loose things shade while they rest, and how far they have left it
    uniform sampler2D lmShade;
    uniform float uLifted;
    varying vec2 vLm;
  #else
    varying vec3 vA;
    varying vec3 vB;
    varying vec3 vC;
  #endif
  uniform vec3 uScale;
  uniform vec3 uLevels;
  uniform vec3 uColor;
  uniform vec3 uEmit;
  uniform float uEmitMode;
  #ifdef USE_TEXTURE
    uniform sampler2D map;
  #endif
  #ifdef GLOSS
    uniform samplerCube envMap;
    uniform float uGloss;
    uniform float uRough;
  #endif
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vView;

  void main() {
    vec3 albedo = uColor;
    #ifdef USE_TEXTURE
      vec4 texel = texture2D(map, vUv);
      #ifdef DETAIL
        albedo = uColor * texel.r * 1.9922;
      #else
        albedo = texel.rgb * uColor;
      #endif
    #endif

    #ifdef LIGHTMAP
      vec3 a = texture2D(lmA, vLm).rgb;
      vec3 b = texture2D(lmB, vLm).rgb;
      vec3 c = texture2D(lmC, vLm).rgb;
      vec3 shade = mix(texture2D(lmShade, vLm).rgb, vec3(1.0), uLifted);
    #else
      // antialiasing extrapolates these on slivers, and they are squared below
      vec3 a = clamp(vA, 0.0, 1.0);
      vec3 b = clamp(vB, 0.0, 1.0);
      vec3 c = clamp(vC, 0.0, 1.0);
      vec3 shade = vec3(1.0);
    #endif
    // stored as square roots for precision in the dark
    vec3 light = a * a * (uScale.x * uLevels.x * shade.x) + b * b * (uScale.y * uLevels.y * shade.y) + c * c * (uScale.z * uLevels.z * shade.z);
    #ifdef SOFT
      // white linen right beside a lamp: roll off instead of burning out
      float peak = max(light.r, max(light.g, light.b));
      if (peak > 1.2) light *= (1.2 + 0.8 * (1.0 - exp(-(peak - 1.2) / 0.8))) / peak;
    #endif

    #ifdef FOLIAGE
      // a touch of frosty sheen on the needles
      light *= 1.15;
    #endif
    vec3 color = albedo * light;

    float drive = 1.0;
    if (uEmitMode > 0.5) drive = uLevels.y;
    if (uEmitMode > 1.5) drive = uLevels.z;
    color += uEmit * drive;

    #ifdef GLOSS
      vec3 n = normalize(vNormalW);
      if (!gl_FrontFacing) n = -n;
      vec3 v = normalize(vView);
      vec3 env = textureCube(envMap, reflect(-v, n), uRough * 7.0).rgb;
      float facing = clamp(dot(n, v), 0.0, 1.0);
      #ifdef METAL
        // tinted mirror, brighter at grazing angles
        vec3 f0 = clamp(albedo * 1.5, 0.0, 1.0);
        vec3 f = f0 + (1.0 - f0) * pow(1.0 - facing, 5.0);
        color = color * 0.45 + env * f * uGloss * 1.6;
      #else
        float f = 0.035 + 0.965 * pow(1.0 - facing, 5.0);
        color += env * f * uGloss * 1.4;
      #endif
    #endif

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`could not load ${url}`);
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function fetchLightmap(url: string): Promise<THREE.Texture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`could not load ${url}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export async function loadRoom(
  anisotropy: number,
  progress: (fraction: number) => void,
): Promise<RoomModel> {
  progress(0.05);
  const buffer = await fetchBytes("/bake/room.bin.gz");
  progress(0.4);
  const headerLength = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as Header;
  const base = 4 + headerLength;

  const lightmaps = await Promise.all(
    ["ambient", "electric", "fire"].map((n) => fetchLightmap(`/bake/light-${n}.${header.format}?v=${header.stamp}`)),
  );
  const shadeMap = await fetchLightmap(`/bake/light-shade.png?v=${header.stamp}`);
  const resting = { value: 0 };
  progress(0.7);

  const scale = { value: new THREE.Vector3(...header.scales) };
  const envMap: { value: THREE.CubeTexture | null } = { value: null };
  const textures = new Map<string, THREE.CanvasTexture>();
  const textureFor = (def: MaterialDef) => {
    const key = def.texture!;
    let t = textures.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(paintTexture(key));
      t.colorSpace = def.detail ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = def.fit ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      // pictures are painted top-down, like their surfaces' v runs bottom-up
      t.flipY = true;
      t.anisotropy = anisotropy;
      textures.set(key, t);
    }
    return t;
  };

  const materials = new Map<string, THREE.ShaderMaterial>();
  const materialFor = (name: string, lighting: "map" | "vertex") => {
    const key = `${name}|${lighting}`;
    let m = materials.get(key);
    if (m) return m;
    const def = (MATERIALS as Record<string, MaterialDef>)[name];
    const defines: Record<string, string> = {};
    if (lighting === "map") defines.LIGHTMAP = "";
    if (def.texture) defines.USE_TEXTURE = "";
    if (def.detail) defines.DETAIL = "";
    if (def.foliage) defines.FOLIAGE = "";
    if (def.gloss) defines.GLOSS = "";
    if (METALS.has(name)) defines.METAL = "";
    if (name === "linen") defines.SOFT = "";
    const tint = def.texture && !def.detail ? (def.tint ?? [1, 1, 1]) : def.color;
    m = new THREE.ShaderMaterial({
      name: key,
      defines,
      vertexShader,
      fragmentShader,
      side: def.foliage || name === "star" || name === "shade" || name === "twig" ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: {
        uScale: scale,
        uLevels: lightLevels,
        uColor: { value: new THREE.Vector3(...tint) },
        uEmit: { value: new THREE.Vector3(...(def.emit ?? [0, 0, 0])) },
        uEmitMode: { value: def.emitGroup === "electric" ? 1 : def.emitGroup === "fire" ? 2 : 0 },
        ...(lighting === "map"
          ? { lmA: { value: lightmaps[0] }, lmB: { value: lightmaps[1] }, lmC: { value: lightmaps[2] }, lmShade: { value: shadeMap }, uLifted: resting }
          : {}),
        ...(def.texture ? { map: { value: textureFor(def) } } : {}),
        ...(def.gloss ? { envMap, uGloss: { value: def.gloss }, uRough: { value: def.rough ?? 0.3 } } : {}),
      },
    });
    materials.set(key, m);
    return m;
  };

  const geometries: THREE.BufferGeometry[] = [];
  const parts: RoomPart[] = header.objects.map((object) => ({
    name: object.name,
    movable: object.movable,
    pivot: new THREE.Vector3(...object.pivot),
    meshes: object.meshes.map((info) => {
      const g = new THREE.BufferGeometry();
      const view = <T>(Type: new (b: ArrayBuffer, o: number, l: number) => T, at: number, length: number) =>
        new Type(buffer, base + at, length);
      g.setAttribute("position", new THREE.BufferAttribute(view(Float32Array, info.position, info.vcount * 3), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(view(Int8Array, info.normal, info.vcount * 3), 3, true));
      g.setAttribute("uv", new THREE.BufferAttribute(view(Float32Array, info.uv, info.vcount * 2), 2));
      if (info.lighting === "map") {
        g.setAttribute("lmuv", new THREE.BufferAttribute(view(Uint16Array, info.lmuv, info.vcount * 2), 2, true));
      } else {
        ["lightA", "lightB", "lightC"].forEach((n, i) => {
          g.setAttribute(n, new THREE.BufferAttribute(view(Uint8Array, info.light[i], info.vcount * 3), 3, true));
        });
      }
      g.setIndex(
        new THREE.BufferAttribute(
          info.wide ? view(Uint32Array, info.index, info.icount) : view(Uint16Array, info.index, info.icount),
          1,
        ),
      );
      g.computeBoundingSphere();
      geometries.push(g);
      return { geometry: g, material: materialFor(info.material, info.lighting), name: info.material };
    }),
  }));
  progress(0.9);

  // textureFor keys by painter, so this is the one the calendar wall uses
  const calendar = textureFor(MATERIALS.calendarFace);

  const copies = new Map<THREE.Material, THREE.ShaderMaterial>();
  return {
    parts,
    anchors: header.anchors,
    calendar,
    envMap,
    liftable(material, lifted) {
      const source = material as THREE.ShaderMaterial;
      if (!source.uniforms.uLifted) return source;
      let copy = copies.get(source);
      if (!copy) {
        copy = new THREE.ShaderMaterial({
          name: source.name,
          defines: source.defines,
          vertexShader,
          fragmentShader,
          side: source.side,
          // the same uniform objects, so light and reflections stay in step
          uniforms: { ...source.uniforms, uLifted: lifted },
        });
        copies.set(source, copy);
      }
      return copy;
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      copies.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      lightmaps.forEach((t) => t.dispose());
      shadeMap.dispose();
    },
  };
}
