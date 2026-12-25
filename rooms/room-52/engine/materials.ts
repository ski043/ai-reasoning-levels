// Builds surface materials. Every room level gets its own set, because each
// has its own place in the world and its own state of the light switch; the
// GPU programs and textures are shared.

import * as THREE from "three";
import type { Assets, Cube, MaterialSpec, Probe } from "./assets";
import { SURFACE_FRAGMENT, SURFACE_VERTEX } from "./shaders";

type Uniform<T> = { value: T };

/** Values every material in every level reads. */
export interface Shared {
  uTime: Uniform<number>;
  uFire: Uniform<number>;
  uAmbient: Uniform<number>;
  uHazeColor: Uniform<THREE.Color>;
  /** 0 … 1: how far the loose things have left the floor. */
  uFloat: Uniform<number>;
}

/** Values that differ from room level to room level. */
export interface LevelUniforms {
  uLevelInv: Uniform<THREE.Matrix4>;
  uLamps: Uniform<number>;
  uHaze: Uniform<number>;
  uDissolve: Uniform<number>;
}

export interface CubeUniforms {
  uCube0: Uniform<THREE.Vector3[]>;
  uCube1: Uniform<THREE.Vector3[]>;
  uCube2: Uniform<THREE.Vector3[]>;
}

export function newShared(): Shared {
  return {
    uTime: { value: 0 },
    uFire: { value: 1 },
    uAmbient: { value: 1 },
    uHazeColor: { value: new THREE.Color(0.012, 0.018, 0.045) },
    uFloat: { value: 0 },
  };
}

export function cubeUniforms(probe: Probe | undefined): CubeUniforms {
  const vectors = (cube: Cube | undefined, fallback: number) =>
    Array.from({ length: 6 }, (_, i) =>
      cube ? new THREE.Vector3(...(cube[i] as [number, number, number])) : new THREE.Vector3(fallback, fallback, fallback),
    );
  return {
    uCube0: { value: vectors(probe?.lamps, 0.25) },
    uCube1: { value: vectors(probe?.fire, 0.08) },
    uCube2: { value: vectors(probe?.ambient, 0.06) },
  };
}

/** Blends two probes into existing uniforms (for things that travel). */
export function mixProbes(into: CubeUniforms, a: Probe, b: Probe, t: number): void {
  const sets = [
    [into.uCube0, a.lamps, b.lamps],
    [into.uCube1, a.fire, b.fire],
    [into.uCube2, a.ambient, b.ambient],
  ] as const;
  for (const [target, from, to] of sets) {
    for (let i = 0; i < 6; i++) {
      target.value[i].set(
        from[i][0] + (to[i][0] - from[i][0]) * t,
        from[i][1] + (to[i][1] - from[i][1]) * t,
        from[i][2] + (to[i][2] - from[i][2]) * t,
      );
    }
  }
}

export interface SurfaceOptions {
  spec: MaterialSpec;
  light: "map" | "vertex" | "probe" | "none";
  atlas?: "int" | "ext";
  tint?: boolean;
  dissolve?: boolean;
  /** Replaces the spec's texture, e.g. with a painted canvas. */
  map?: THREE.Texture;
  alphaCut?: boolean;
  cube?: CubeUniforms;
  /** A little light of its own (times its colour), so it stays legible. */
  self?: { value: number };
  /** Can be lifted into the air, away from the shadows baked where it rests. */
  loose?: boolean;
}

export class MaterialKit {
  private cache = new Map<string, THREE.ShaderMaterial>();
  private assets: Assets;
  private shared: Shared;
  readonly level: LevelUniforms;

  constructor(assets: Assets, shared: Shared, level: LevelUniforms) {
    this.assets = assets;
    this.shared = shared;
    this.level = level;
  }

  /** A material for one of the named materials of the Blender scene. */
  named(name: string, options: Omit<SurfaceOptions, "spec">): THREE.ShaderMaterial {
    const key = `${name}|${options.light}|${options.atlas ?? ""}|${options.tint ? 1 : 0}|${options.dissolve ? 1 : 0}|${options.loose ? 1 : 0}`;
    if (!options.map && !options.cube) {
      const found = this.cache.get(key);
      if (found) return found;
    }
    const material = this.make({ ...options, spec: this.assets.manifest.materials[name] });
    material.name = name;
    if (!options.map && !options.cube) this.cache.set(key, material);
    return material;
  }

  make(options: SurfaceOptions): THREE.ShaderMaterial {
    const { spec, light } = options;
    const atlas = options.atlas ?? "int";
    const { manifest, textures, lightmaps } = this.assets;
    const defines: Record<string, string> = {};
    const uniforms: Record<string, { value: unknown }> = {
      uTime: this.shared.uTime,
      uFire: this.shared.uFire,
      uAmbient: this.shared.uAmbient,
      uHazeColor: this.shared.uHazeColor,
      uLevelInv: this.level.uLevelInv,
      uLamps: this.level.uLamps,
      uHaze: this.level.uHaze,
      uColor: { value: new THREE.Color(spec.color) },
      uRough: { value: spec.rough },
      uMetal: { value: spec.metal ?? 0 },
      uSheen: { value: spec.sheen ?? 0 },
    };

    const map = options.map ?? (spec.tex ? textures.get(spec.tex) : undefined);
    if (map) {
      defines.HAS_MAP = "";
      uniforms.uMap = { value: map };
    }
    if (spec.normal && !options.map) {
      defines.HAS_NORMAL = "";
      uniforms.uNormalMap = { value: textures.get(spec.normal) };
    }
    if (options.tint) defines.HAS_TINT = "";
    if (options.alphaCut) defines.ALPHA_CUT = "";
    if (spec.double) defines.DOUBLE = "";
    if (spec.rough > 0.82 && !spec.metal) defines.MATTE = "";
    if (spec.sparkle) defines.SPARKLE = "";

    if (light === "map") {
      defines.LIGHT_MAP = "";
      uniforms.uLm0 = { value: lightmaps[atlas][0] };
      uniforms.uLm1 = { value: lightmaps[atlas][1] };
      uniforms.uLm2 = { value: lightmaps[atlas][2] };
      const s = manifest.mapScale;
      uniforms.uLmScale = { value: new THREE.Vector3(s[`${atlas}0`], s[`${atlas}1`], s[`${atlas}2`]) };
    } else if (light === "vertex") {
      defines.LIGHT_VERTEX = "";
      const s = manifest.vertexScale;
      uniforms.uVScale = { value: new THREE.Vector3(s[`${atlas}0`], s[`${atlas}1`], s[`${atlas}2`]) };
    } else if (light === "probe") {
      defines.LIGHT_PROBE = "";
      const cube = options.cube ?? cubeUniforms(undefined);
      Object.assign(uniforms, cube);
    }

    if (spec.glow) {
      defines.GLOW = "";
      if (spec.switch === "lamps") defines.GLOW_LAMPS = "";
      if (spec.switch === "fire") defines.GLOW_FIRE = "";
      uniforms.uGlow = { value: new THREE.Color(spec.glow[0]).multiplyScalar(spec.glow[1]) };
    }
    if (options.loose) {
      // the light in the middle of the room, as an underside would catch it
      const probe = this.assets.probes.button;
      const fill = (cube: Cube | undefined) => {
        const sum = new THREE.Vector3();
        for (const face of cube ?? []) sum.add(new THREE.Vector3(...(face as [number, number, number])));
        return sum.multiplyScalar(0.7 / 6);
      };
      defines.LOOSE = "";
      uniforms.uFloat = this.shared.uFloat;
      uniforms.uFillLamps = { value: fill(probe?.lamps) };
      uniforms.uFillFire = { value: fill(probe?.fire) };
      uniforms.uFillAmbient = { value: fill(probe?.ambient) };
    }
    if (options.self) {
      defines.SELF_LIT = "";
      uniforms.uSelf = options.self;
    }
    if (options.dissolve) {
      defines.DISSOLVE = "";
      uniforms.uDissolve = this.level.uDissolve;
    }

    return new THREE.ShaderMaterial({
      uniforms: uniforms as Record<string, THREE.IUniform>,
      defines,
      vertexShader: SURFACE_VERTEX,
      fragmentShader: SURFACE_FRAGMENT,
      side: spec.double ? THREE.DoubleSide : THREE.FrontSide,
    });
  }
}
