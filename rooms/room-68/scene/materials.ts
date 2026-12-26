import * as THREE from "three";
import type { Assets } from "./assets";
import { type SurfaceOptions, surface } from "./surface";

/** How each material from Blender looks up close. */
function recipes(tex: Assets["tex"]): Record<string, SurfaceOptions> {
  const velvet = tex.velvet_d;
  return {
    parquet: { colour: tex.parquet, detail: tex.parquet_d, tile: 2.16, turn: Math.PI / 4, bump: 0.8 },
    wallpaper: { tint: [0.60, 0.42, 0.44], colour: tex.wallpaper, detail: tex.wallpaper_d, tile: 0.72, metal: -1, bump: 0.7 },
    lacquer: { tint: [0.115, 0.016, 0.022], rough: 0.24 },
    plaster: { tint: [0.76, 0.69, 0.59], rough: 0.92 },
    walnut: { colour: tex.walnut, detail: tex.walnut_d, tile: 0.9, bump: 0.5 },
    marble: { colour: tex.marble, detail: tex.marble_d, tile: 1.2 },
    nero: { colour: tex.nero, detail: tex.nero_d, tile: 1.1 },
    velvet: { tint: [0.010, 0.080, 0.092], detail: velvet, tile: 0.42, bump: 0.55, sheen: [0.10, 0.34, 0.36] },
    drape: { doubleSided: true, tint: [0.012, 0.070, 0.080], detail: velvet, tile: 0.5, bump: 0.5, sheen: [0.10, 0.32, 0.34] },
    wine: { tint: [0.17, 0.012, 0.026], detail: velvet, tile: 0.42, bump: 0.5, sheen: [0.55, 0.10, 0.12] },
    linen: { tint: [0.83, 0.79, 0.72], detail: tex.linen_d, tile: 0.16, bump: 0.45, sheen: [0.10, 0.10, 0.10] },
    rug: { colour: tex.rug, tint: [1.15, 1.15, 1.15], round: { x: 0, z: -0.65, r: 2.13 }, rough: 0.95, sheen: [0.10, 0.10, 0.10] },
    leather: { tint: [0.17, 0.058, 0.026], detail: tex.leather_d, tile: 0.3, bump: 0.5 },
    soot: { tint: [0.030, 0.026, 0.024], rough: 0.95 },
    bark: { tint: [0.075, 0.042, 0.026], detail: tex.leather_d, tile: 0.2, bump: 1.4 },
    wax: { tint: [0.86, 0.80, 0.68], rough: 0.45 },
    paper: { doubleSided: true, tint: [0.80, 0.74, 0.62], rough: 0.85 },
    leaf: { doubleSided: true, tint: [0.030, 0.088, 0.032], rough: 0.42 },
    bakelite: { tint: [0.014, 0.013, 0.013], rough: 0.18 },
    stone: { tint: [0.60, 0.57, 0.55], colour: tex.stone, detail: tex.stone_d, tile: 1.8, bump: 0.8 },
    "stone.block": { tint: [0.56, 0.53, 0.51], colour: tex.stone_block, detail: tex.stone_block_d, tile: 1.8, bump: 0.8 },
    snow: { tint: [0.60, 0.66, 0.76], detail: tex.snow_d, tile: 0.9, bump: 0.9, sparkle: 26 },
    // Metal and glass: no light maps, they only reflect.
    brass: { doubleSided: true, tint: [0.90, 0.63, 0.29], metal: 1, rough: 0.23 },
    iron: { tint: [0.20, 0.185, 0.175], metal: 1, rough: 0.42 },
    mirror: { tint: [0.88, 0.88, 0.86], metal: 1, rough: 0.04 },
    "glow.lamp": { doubleSided: true, tint: [0.75, 0.70, 0.62], rough: 0.3, glow: [2.0, 1.08, 0.46] },
    "glow.sconce": { doubleSided: true, tint: [0.75, 0.70, 0.62], rough: 0.3, glow: [1.7, 0.92, 0.40] },
    "glow.chandelier": { tint: [0.72, 0.70, 0.66], rough: 0.12, glow: [3.4, 2.0, 0.95] },
    "glow.banker": { doubleSided: true, tint: [0.05, 0.28, 0.14], rough: 0.12, glow: [0.04, 0.42, 0.17] },
    "glow.lantern": { doubleSided: true, tint: [0.7, 0.6, 0.4], rough: 0.3, glow: [3.0, 1.35, 0.42], glowAlways: 0.8 },
    "glass.dial": { glass: 0.0, rough: 0.03, metal: 0.006 },
    "glass.pane": { glass: 0.02, rough: 0.03, metal: 0.03 },
    "glass.coupe": { glass: 0.05, rough: 0.03, metal: 0.07 },
    // Things that move.
    champagne: { tint: [0.95, 0.58, 0.16], rough: 0.05, glow: [0.34, 0.17, 0.035], glowAlways: 1 },
    bottle: { tint: [0.012, 0.055, 0.022], rough: 0.06 },
    "brass.foil": { tint: [0.95, 0.68, 0.32], metal: 1, rough: 0.34 },
    "wax.cork": { tint: [0.52, 0.34, 0.19], rough: 0.9 },
    felt: { tint: [0.020, 0.019, 0.022], detail: velvet, tile: 0.2, bump: 0.3, rough: 0.7, sheen: [0.10, 0.10, 0.13] },
    ribbon: { tint: [0.22, 0.014, 0.030], rough: 0.4, sheen: [0.5, 0.1, 0.14] },
    "ribbon.ivory": { tint: [0.84, 0.80, 0.72], rough: 0.5 },
    "ribbon.red": { tint: [0.55, 0.012, 0.022], rough: 0.4 },
    pearl: { tint: [0.90, 0.85, 0.79], rough: 0.14, sheen: [0.30, 0.22, 0.26] },
    fur: { tint: [0.016, 0.015, 0.018], detail: velvet, tile: 0.09, bump: 0.8, rough: 0.8, sheen: [0.17, 0.17, 0.24] },
    whisker: { tint: [0.85, 0.85, 0.85], rough: 0.5 },
    "bakelite.record": { tint: [0.012, 0.012, 0.013], rough: 0.24 },
    button: { tint: [0.75, 0.010, 0.014], rough: 0.10, glow: [0.42, 0.006, 0.008], glowAlways: 1 },
    balloon: { rough: 0.15 },
    partyhat: { tint: [0.86, 0.52, 0.18], metal: 1, rough: 0.30 },
  };
}

export class Materials {
  private readonly recipes: Record<string, SurfaceOptions>;
  private readonly made = new Map<string, THREE.ShaderMaterial>();

  constructor(
    private readonly assets: Assets,
    private readonly mirror: { value: THREE.Texture | null },
  ) {
    this.recipes = recipes(assets.tex);
  }

  recipe(name: string): SurfaceOptions {
    const found = this.recipes[name] ?? this.recipes[name.split(/[.-]/)[0]];
    if (!found) throw new Error(`No recipe for the material "${name}".`);
    return found;
  }

  /** A material for something that moves, or that only reflects. */
  get(name: string, extra?: SurfaceOptions): THREE.ShaderMaterial {
    if (extra) return surface({ ...this.recipe(name), ...extra });
    let material = this.made.get(name);
    if (!material) this.made.set(name, (material = surface(this.recipe(name))));
    return material;
  }

  /** Something written or painted, seen once across a flat piece. */
  picture(colour: THREE.Texture, extra: SurfaceOptions = {}): THREE.ShaderMaterial {
    return surface({ colour, picture: true, doubleSided: true, rough: 0.7, ...extra });
  }

  /** A material for something that stands still and has light maps. */
  baked(name: string, group: string): THREE.ShaderMaterial {
    const key = `${group}/${name}`;
    let material = this.made.get(key);
    if (!material) {
      const { tex, peaks } = this.assets;
      material = surface({
        ...this.recipe(name),
        lamps: tex[`${group}_lamps`],
        night: tex[`${group}_night`],
        peakLamps: peaks[`${group}_lamps`],
        peakNight: peaks[`${group}_night`],
        mirror: name === "parquet" ? this.mirror : undefined,
      });
      this.made.set(key, material);
    }
    return material;
  }
}

/** Puts a named object from Blender together with its materials. */
export function build(
  assets: Assets,
  name: string,
  material: (name: string) => THREE.Material,
): THREE.Group {
  const parts = assets.parts.get(name);
  if (!parts) throw new Error(`"${name}" is missing from the room file.`);
  const group = new THREE.Group();
  group.name = name;
  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, material(part.material));
    mesh.userData.material = part.material;
    if (mesh.material.transparent) mesh.renderOrder = 5;
    group.add(mesh);
  }
  return group;
}

export function geometryOf(assets: Assets, name: string, material?: string): THREE.BufferGeometry {
  const parts = assets.parts.get(name) ?? [];
  const part = material ? parts.find((p) => p.material === material) : parts[0];
  if (!part) throw new Error(`"${name}" is missing from the room file.`);
  return part.geometry;
}
