// The recursion. One room lives inside the snow globe on the table of a room
// that looks exactly like it, which lives inside the snow globe on the table
// of another... Level 0 is the room you stand in, level -1 is the one in your
// globe, level 1 is the giant one outside your window.

import * as THREE from "three";
import type { Assets, MeshEntry } from "./assets";
import { MaterialKit, type LevelUniforms, type Shared } from "./materials";

/** How many times bigger each level is than the one inside it. */
export const N = 28;
/** Each level is turned a quarter against the one outside it. */
export const PHI = -Math.PI / 2;

export const GLASS_CENTRE = new THREE.Vector3(0, 2.2, 0);
export const GLASS_RADIUS = 7;
export const GROUND_RADIUS = Math.sqrt(GLASS_RADIUS ** 2 - GLASS_CENTRE.y ** 2);
export const GLOBE = new THREE.Vector3(0.65, 1.09, -0.1);

const UP = new THREE.Vector3(0, 1, 0);

/** The point every level converges on: F = G + R(φ)(F − C) / N. */
export const FIXED = (() => {
  const f = GLOBE.clone();
  for (let i = 0; i < 12; i++) {
    f.copy(f.clone().sub(GLASS_CENTRE).applyAxisAngle(UP, PHI).divideScalar(N).add(GLOBE));
  }
  return f;
})();

/** Matrix that places the room of level k in the world (level 0 = identity). */
export function levelMatrix(k: number): THREE.Matrix4 {
  const scale = N ** k;
  return new THREE.Matrix4()
    .makeTranslation(FIXED.x, FIXED.y, FIXED.z)
    .multiply(new THREE.Matrix4().makeRotationY(-k * PHI))
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-FIXED.x, -FIXED.y, -FIXED.z));
}

/** Draw the room you are in first, so it hides what is behind it cheaply. */
const DRAW_ORDER: Record<number, number> = { 0: 0, [-1]: 1, 1: 2, 2: 3 };

export class Level {
  readonly k: number;
  readonly root = new THREE.Group();
  readonly uniforms: LevelUniforms;
  readonly kit: MaterialKit;
  /** Animated groups by name: loose things, the cat, the switch lever. */
  readonly pivots = new Map<string, { group: THREE.Group; home: THREE.Vector3 }>();
  /** Walls, roof and logs, which can burn away (level 0 only). */
  private dissolvable: { mesh: THREE.Mesh; solid: THREE.Material; burning: THREE.Material }[] = [];
  private burning = false;
  readonly order: number;

  /** Textures the engine paints, replacing those of a named material. */
  private painted: Record<string, THREE.Texture>;

  constructor(k: number, assets: Assets, shared: Shared, painted: Record<string, THREE.Texture> = {}) {
    this.painted = painted;
    this.k = k;
    this.order = DRAW_ORDER[k] ?? 4;
    this.root.matrixAutoUpdate = false;
    this.root.matrix.copy(levelMatrix(k));
    this.root.matrixWorldNeedsUpdate = true;
    this.uniforms = {
      uLevelInv: { value: levelMatrix(k).invert() },
      uLamps: { value: 1 },
      uHaze: { value: 0 },
      uDissolve: { value: 0 },
    };
    this.kit = new MaterialKit(assets, shared, this.uniforms);
    this.build(assets);
  }

  private build(assets: Assets): void {
    const groups = new Map<string, { entry: MeshEntry; geometry: THREE.BufferGeometry }[]>();
    assets.manifest.meshes.forEach((entry, i) => {
      if (entry.group === "proto:stocking") return;
      const list = groups.get(entry.group) ?? [];
      list.push({ entry, geometry: assets.geometries[i] });
      groups.set(entry.group, list);
    });

    const anchors = assets.manifest.anchors;
    for (const [name, parts] of groups) {
      let parent: THREE.Object3D = this.root;
      const home = new THREE.Vector3();
      const animated = name.startsWith("loose:") || name.startsWith("cat_") || name === "lever";
      if (animated) {
        if (name === "lever") home.set(anchors.switch[0], anchors.switch[1], anchors.switch[2]);
        else if (name.startsWith("cat_")) {
          if (name === "cat_body") home.set(...anchors.cat.base);
          else home.set(...anchors.cat.head);
        } else {
          const box = new THREE.Box3();
          for (const { entry, geometry } of parts) {
            const b = geometry.boundingBox!.clone();
            b.min.multiplyScalar(entry.scale).add(new THREE.Vector3(...entry.centre));
            b.max.multiplyScalar(entry.scale).add(new THREE.Vector3(...entry.centre));
            box.union(b);
          }
          box.getCenter(home);
        }
        const pivot = new THREE.Group();
        pivot.position.copy(home);
        this.root.add(pivot);
        this.pivots.set(name, { group: pivot, home: home.clone() });
        parent = pivot;
      }

      const shell = name === "shell" || name === "shell_roof" || name === "ext_shell";
      for (const { entry, geometry } of parts) {
        const tint = entry.attrs.tint !== undefined;
        const loose = name.startsWith("loose:") || name.startsWith("cat_");
        const options = { light: entry.bake, atlas: entry.atlas, tint, map: this.painted[entry.mat], loose } as const;
        const material = this.kit.named(entry.mat, options);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(...entry.centre).sub(home);
        mesh.scale.setScalar(entry.scale);
        mesh.renderOrder = this.order;
        parent.add(mesh);
        if (shell && this.k === 0) {
          const burning = this.kit.named(entry.mat, { ...options, dissolve: true });
          this.dissolvable.push({ mesh, solid: material, burning });
        }
      }
    }
    // the eyes stay shut until somebody wakes her
    const eyes = this.pivots.get("cat_eyes");
    if (eyes) eyes.group.visible = false;
  }

  /** 0 = whole walls, 1 = no walls at all. */
  setDissolve(amount: number): void {
    this.uniforms.uDissolve.value = amount;
    const burning = amount > 0.0005;
    if (burning !== this.burning) {
      this.burning = burning;
      for (const d of this.dissolvable) d.mesh.material = burning ? d.burning : d.solid;
    }
  }

  /** Every material this level may use, so they can be compiled ahead of time. */
  burningMaterials(): THREE.Material[] {
    return this.dissolvable.map((d) => d.burning);
  }

  add(object: THREE.Object3D): void {
    object.traverse((o) => {
      o.renderOrder = o.renderOrder || this.order;
    });
    this.root.add(object);
  }
}
