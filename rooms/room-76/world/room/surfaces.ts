// What every material name of the model looks like at runtime.
import * as THREE from 'three';
import { ART_RECTS, artAtlas } from './art';
import { glassMaterial, litMaterial, type GlassShared, type LightmapSet, type LitMaterial, type LitOptions, type Shared } from './shading';
import { balconyStone, brick, facadeStone, linen, marble, parquet, rug, snow, velvet, wallpaper, walnut, type Surface } from './textures';

export type Cls =
  | 'uber' | 'wood' | 'marble' | 'wallpaper' | 'parquet' | 'velvet' | 'linen' | 'rug' | 'rug_round' | 'art'
  | 'facade' | 'balcony_stone' | 'snow' | 'brick' | 'logs' | 'embers' | 'shade' | 'emit' | 'mirror' | 'foliage'
  | 'snow_tree' | 'glass' | 'window';

export interface Spec {
  cls: Cls;
  /** sRGB hex */
  color: number;
  metal: number;
  rough: number;
  /** wood: burl; shade/emit: brightness; glass: highlight strength */
  v: number;
}

const s = (cls: Cls, color = 0xffffff, rough = 0.7, metal = 0, v = 0): Spec => ({ cls, color, rough, metal, v });

const SPECS: Record<string, Spec> = {
  gold: s('uber', 0xe5bd6e, 0.24, 1),
  // painted gilding on the ceiling: part diffuse, so it still catches the lamps seen from below
  gilt: s('uber', 0xd9ae5c, 0.46, 0.55),
  gold_trim: s('uber', 0xcfa254, 0.36, 1),
  brass: s('uber', 0xd2a960, 0.27, 1),
  brass_horn: s('uber', 0xdcae62, 0.2, 1),
  silver: s('uber', 0xdadade, 0.18, 1),
  iron: s('uber', 0x26262b, 0.42, 0.7),
  black: s('uber', 0x0d0d0f, 0.3),
  frame_dark: s('uber', 0x1a1410, 0.34),
  ivory: s('uber', 0xd9ccab, 0.5),
  ceiling: s('uber', 0xdcd4bc, 0.92),
  door_lacquer: s('uber', 0xcabf9f, 0.26),
  ribbon: s('uber', 0x8c0c14, 0.3, 0.2),
  rug_edge: s('uber', 0x8c6a34, 0.9),
  rug_fringe: s('uber', 0xc9b890, 0.95),
  leather_ox: s('uber', 0x4f130f, 0.46),
  leather_blue: s('uber', 0x121c42, 0.46),
  leather_green: s('uber', 0x153826, 0.46),
  paper: s('uber', 0xe4d7b4, 0.9),
  paper_edge: s('uber', 0xc9b684, 0.78),
  foil_gold: s('uber', 0xe0b561, 0.3, 1),
  macaron_rose: s('uber', 0xd96f7e, 0.62),
  macaron_pist: s('uber', 0x8fae58, 0.62),
  macaron_cream: s('uber', 0xe6c27e, 0.62),
  wax: s('uber', 0xe8d9ac, 0.42),
  rose: s('uber', 0x96070f, 0.5),
  jade: s('uber', 0x2a7258, 0.14),
  carrot: s('uber', 0xf0701a, 0.6),
  chocolate: s('uber', 0x341809, 0.32),
  soot: s('uber', 0x0e0b09, 0.96),
  button_red: s('uber', 0xc00808, 0.16),
  facade_trim: s('uber', 0xaaa08e, 0.8),
  walnut: s('wood', 0x55301b, 0.3),
  walnut_panel: s('wood', 0x4a2a18, 0.36),
  walnut_burl: s('wood', 0x72391a, 0.2, 0, 1),
  walnut_dark: s('wood', 0x2b1910, 0.3),
  walnut_door: s('wood', 0x532d19, 0.24),
  marble_black: s('marble'),
  wallpaper: s('wallpaper'),
  parquet: s('parquet'),
  velvet_oxblood: s('velvet', 0x741620, 0.82),
  velvet_blue: s('velvet', 0x17275c, 0.82),
  velvet_emerald: s('velvet', 0x0d4f3f, 0.82),
  linen: s('linen', 0xe2dbc9, 0.86),
  duvet: s('linen', 0xe6e0d0, 0.8),
  rug: s('rug'),
  rug_round: s('rug_round'),
  facade: s('facade', 0xb9ae9a, 0.86),
  balcony_stone: s('balcony_stone', 0xa7a39c, 0.55),
  snow: s('snow', 0xe9eef8, 0.55),
  firebrick: s('brick', 0xffffff, 0.92),
  logs: s('logs', 0x2b1b11, 0.9),
  embers: s('embers', 0x2a0f08, 0.9),
  shade: s('shade', 0xefc885, 0.8, 0, 1.55),
  shade_green: s('shade', 0x1f8a52, 0.18, 0, 0.6),
  bulb: s('emit', 0xffcf8f, 0.4, 0, 14),
  bulb_dim: s('emit', 0xffd29a, 0.4, 0, 3),
  sconce_glass: s('emit', 0xffc783, 0.2, 0, 2.6),
  lantern_glow: s('emit', 0xffb866, 0.3, 0, 4.5),
  whale_glow: s('emit', 0x7fbcff, 0.3, 0, 0.75),
  mirror: s('mirror', 0xd4d8dc, 0.035, 1),
  foliage: s('foliage', 0x16402a, 0.9),
  snow_tree: s('snow_tree', 0xe6ecf6, 0.7),
  // glass: metal = opacity, rough = reflectivity, v = highlight
  glass_window: s('window', 0xcfe0ff, 1.0, 0.035, 0),
  glass_cloche: s('glass', 0xd8eaff, 1.15, 0.025, 0.9),
  glass_crystal: s('glass', 0xfff2dd, 1.9, 0.08, 1.4),
  glass_blue: s('glass', 0x2a55c8, 1.5, 0.55, 1.2),
  glass_bottle: s('glass', 0x0d3a1c, 1.7, 0.92, 1.3),
  glass_green: s('glass', 0x17603c, 1.6, 0.68, 1.1),
  ice: s('glass', 0xd4ecff, 1.4, 0.3, 1.0),
  champagne: s('glass', 0xf0b23c, 0.5, 0.62, 0.3),
};

const ART = new Set(Object.keys(ART_RECTS));

export function specOf(name: string): Spec {
  const found = SPECS[name];
  if (found) return found;
  if (ART.has(name)) return s('art', 0xffffff, ART_RECTS[name].rough, ART_RECTS[name].metal);
  console.warn(`room: no surface for material "${name}"`);
  return s('uber', 0xff00ff);
}

export interface SurfaceKit {
  material(cls: Cls, lm: LightmapSet | null, outdoor: boolean): LitMaterial | THREE.ShaderMaterial;
  textures: THREE.Texture[];
}

/** Paints every texture (a few hundred milliseconds each, so it yields in between). */
export async function createSurfaceKit(shared: Shared, glassEnv: GlassShared, maxLod: number, progress: (f: number) => void): Promise<SurfaceKit> {
  const textures: THREE.Texture[] = [];
  const keep = <T extends Surface | THREE.Texture>(x: T): T => {
    if (x instanceof THREE.Texture) textures.push(x);
    else for (const t of Object.values(x as Surface)) if (t) textures.push(t);
    return x;
  };
  const jobs: (() => void)[] = [];
  const made: Record<string, Surface> = {};
  let wood!: THREE.Texture;
  let art!: THREE.Texture;
  jobs.push(() => (made.parquet = keep(parquet())));
  jobs.push(() => (wood = keep(walnut())));
  jobs.push(() => (made.marble = keep(marble())));
  jobs.push(() => (made.wallpaper = keep(wallpaper())));
  jobs.push(() => {
    made.velvet = keep(velvet());
    made.linen = keep(linen());
  });
  jobs.push(() => (made.rug = keep(rug(false))));
  jobs.push(() => (made.rug_round = keep(rug(true))));
  jobs.push(() => (art = keep(artAtlas())));
  jobs.push(() => {
    made.facade = keep(facadeStone());
    made.balcony_stone = keep(balconyStone());
  });
  jobs.push(() => {
    made.snow = keep(snow());
    made.brick = keep(brick());
  });
  for (let i = 0; i < jobs.length; i++) {
    jobs[i]();
    progress((i + 1) / jobs.length);
    await new Promise((r) => setTimeout(r, 0));
  }

  const cache = new Map<string, LitMaterial | THREE.ShaderMaterial>();
  const options = (cls: Cls): Omit<LitOptions, 'name' | 'lm'> => {
    switch (cls) {
      case 'uber': return { vcolor: true, vpbr: true, side: THREE.DoubleSide };
      case 'wood': return { map: wood, vcolor: true, vpbr: true, wood: true };
      case 'marble': return { ...made.marble, vcolor: true };
      case 'wallpaper': return { ...made.wallpaper, normalScale: 0.6, vcolor: true };
      case 'parquet': return { ...made.parquet, normalScale: 0.55, vcolor: true };
      case 'velvet': return { ...made.velvet, normalScale: 0.55, vcolor: true, vpbr: true, sheen: 1.5, side: THREE.DoubleSide };
      case 'linen': return { ...made.linen, normalScale: 0.5, vcolor: true, vpbr: true, sheen: 0.12, side: THREE.DoubleSide };
      case 'rug': return { ...made.rug, normalScale: 0.7, roughness: 0.96, sheen: 0.25 };
      case 'rug_round': return { ...made.rug_round, normalScale: 0.7, roughness: 0.96, sheen: 0.25 };
      case 'art': return { map: art, vcolor: true, vpbr: true };
      case 'facade': return { ...made.facade, vcolor: true, vpbr: true, outdoor: true };
      case 'balcony_stone': return { ...made.balcony_stone, vcolor: true, vpbr: true, outdoor: true };
      case 'snow': return { ...made.snow, normalScale: 0.7, vcolor: true, vpbr: true, sparkle: true, outdoor: true };
      case 'brick': return { ...made.brick, vcolor: true, vpbr: true };
      case 'logs': return { vcolor: true, vpbr: true, emit: 'logs' };
      case 'embers': return { vcolor: true, vpbr: true, emit: 'embers' };
      case 'shade': return { vcolor: true, vpbr: true, emit: 'shade', side: THREE.DoubleSide };
      case 'emit': return { vcolor: true, vpbr: true, emit: 'glow' };
      case 'mirror': return { vcolor: true, vpbr: true, envIntensity: 1.15 };
      case 'foliage': return { vcolor: true, vpbr: true, side: THREE.DoubleSide, foliage: true, outdoor: true };
      // double sided: the snow on the fir boughs is modelled facing down and would be culled from above
      case 'snow_tree': return { vcolor: true, vpbr: true, side: THREE.DoubleSide, sparkle: true, outdoor: true };
      default: return { vcolor: true, vpbr: true };
    }
  };

  return {
    textures,
    material(cls, lm, outdoor) {
      const key = `${cls}|${lm ? lm.lamps.uuid : 'probe'}|${outdoor}`;
      let m = cache.get(key);
      if (m) return m;
      if (cls === 'glass' || cls === 'window') m = glassMaterial(shared, glassEnv, cls === 'window', maxLod);
      else {
        const o = options(cls);
        m = litMaterial(shared, { name: key, lm, ...o, outdoor: outdoor || o.outdoor });
      }
      cache.set(key, m);
      return m;
    },
  };
}
