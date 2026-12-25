// Every surface material in the room. `color` is the linear albedo: the baker
// uses it for bounced light; the browser multiplies it onto the surface (or,
// for textured materials, uses `tint` on top of the painted texture).

export type MaterialDef = {
  color: [number, number, number];
  /** Key of a canvas texture painted in the browser (engine/textures.ts). */
  texture?: string;
  /** The texture is grey detail (mid grey = unchanged) multiplying `color`. */
  detail?: boolean;
  /** Metres covered by one repeat of the texture. */
  tile?: number;
  /** The texture covers the surface exactly once. */
  fit?: boolean;
  tint?: [number, number, number];
  /** Strength of the glossy reflection of the room (0 = matte). */
  gloss?: number;
  /** Blurriness of that reflection, 0..1. */
  rough?: number;
  /** Needles and leaves: lit from both sides. */
  foliage?: boolean;
  /** Self-light in linear radiance, and which light group drives it. */
  emit?: [number, number, number];
  emitGroup?: "always" | "electric" | "fire" | "dark";
};

const m = (def: MaterialDef) => def;

export const MATERIALS = {
  // shell
  floor: m({ color: [0.2, 0.105, 0.048], texture: "planks", tile: 2.4, gloss: 0.1, rough: 0.55 }),
  rug: m({ color: [0.19, 0.045, 0.035], texture: "rug", fit: true }),
  wallpaper: m({ color: [0.036, 0.098, 0.066], texture: "damask", tile: 0.62 }),
  wainscot: m({ color: [0.105, 0.048, 0.022], texture: "walnut", tile: 1.2, gloss: 0.12, rough: 0.5 }),
  trim: m({ color: [0.075, 0.033, 0.016], texture: "walnut", tile: 0.9, tint: [0.7, 0.66, 0.62], gloss: 0.16, rough: 0.4 }),
  ceiling: m({ color: [0.52, 0.45, 0.34], texture: "plaster", detail: true, tile: 2.0 }),
  beam: m({ color: [0.11, 0.058, 0.028], texture: "oak", tile: 1.6 }),
  curtain: m({ color: [0.2, 0.012, 0.022], texture: "velvet", detail: true, tile: 0.5 }),

  // fireplace
  stoneA: m({ color: [0.27, 0.235, 0.2], texture: "stone", detail: true, tile: 0.8 }),
  stoneB: m({ color: [0.17, 0.16, 0.155], texture: "stone", detail: true, tile: 0.7 }),
  stoneC: m({ color: [0.32, 0.245, 0.17], texture: "stone", detail: true, tile: 0.9 }),
  mortar: m({ color: [0.11, 0.095, 0.08], texture: "stone", detail: true, tile: 0.4 }),
  soot: m({ color: [0.022, 0.017, 0.013], texture: "stone", detail: true, tile: 0.5 }),
  bark: m({ color: [0.1, 0.055, 0.03], texture: "bark", detail: true, tile: 0.5 }),
  logEnd: m({ color: [0.4, 0.25, 0.12], texture: "logend", fit: true }),
  iron: m({ color: [0.022, 0.022, 0.025], gloss: 0.35, rough: 0.35 }),

  // metals and glossy things
  brass: m({ color: [0.42, 0.27, 0.085], gloss: 0.9, rough: 0.2 }),
  gold: m({ color: [0.62, 0.4, 0.09], gloss: 1.0, rough: 0.12 }),
  silver: m({ color: [0.45, 0.47, 0.5], gloss: 1.0, rough: 0.12 }),
  baubleRed: m({ color: [0.33, 0.006, 0.012], gloss: 0.6, rough: 0.05 }),
  baubleBlue: m({ color: [0.012, 0.05, 0.25], gloss: 0.6, rough: 0.05 }),
  buttonRed: m({ color: [0.55, 0.008, 0.006], gloss: 0.45, rough: 0.08, emit: [0.1, 0.002, 0.001], emitGroup: "always" }),
  ceramicWhite: m({ color: [0.62, 0.6, 0.55], gloss: 0.25, rough: 0.1 }),
  ceramicRed: m({ color: [0.3, 0.02, 0.018], gloss: 0.25, rough: 0.1 }),
  lacquerBlack: m({ color: [0.012, 0.012, 0.014], gloss: 0.3, rough: 0.08 }),
  dial: m({ color: [0.45, 0.4, 0.3], texture: "dial", fit: true, gloss: 0.2, rough: 0.2 }),

  // textiles
  linen: m({ color: [0.62, 0.59, 0.54], texture: "linen", detail: true, tile: 0.45 }),
  plaid: m({ color: [0.14, 0.05, 0.035], texture: "plaid", tile: 0.55 }),
  knit: m({ color: [0.55, 0.46, 0.32], texture: "knit", detail: true, tile: 0.26 }),
  velvetRed: m({ color: [0.27, 0.016, 0.027], texture: "velvet", detail: true, tile: 0.4 }),
  velvetGreen: m({ color: [0.022, 0.085, 0.052], texture: "velvet", detail: true, tile: 0.4 }),
  feltRed: m({ color: [0.4, 0.018, 0.016], texture: "felt", detail: true, tile: 0.2 }),
  feltGreen: m({ color: [0.025, 0.15, 0.055], texture: "felt", detail: true, tile: 0.2 }),
  fur: m({ color: [0.7, 0.67, 0.62], texture: "felt", detail: true, tile: 0.12 }),
  rope: m({ color: [0.5, 0.33, 0.08], gloss: 0.3, rough: 0.4 }),

  // christmas
  needle: m({ color: [0.022, 0.085, 0.032], foliage: true }),
  needleLight: m({ color: [0.05, 0.14, 0.046], foliage: true }),
  needleBlue: m({ color: [0.028, 0.095, 0.068], foliage: true }),
  treeCore: m({ color: [0.008, 0.03, 0.012], foliage: true }),
  twig: m({ color: [0.06, 0.035, 0.018] }),
  berry: m({ color: [0.45, 0.012, 0.01], gloss: 0.3, rough: 0.1 }),
  wrapRed: m({ color: [0.34, 0.016, 0.016], texture: "wrapStars", tile: 0.3 }),
  wrapGreen: m({ color: [0.018, 0.13, 0.055], texture: "wrapStripes", tile: 0.3 }),
  wrapKraft: m({ color: [0.34, 0.21, 0.1], texture: "wrapKraft", tile: 0.34 }),
  wrapBlue: m({ color: [0.018, 0.05, 0.19], texture: "wrapDots", tile: 0.3 }),
  wrapCream: m({ color: [0.6, 0.52, 0.38], texture: "wrapTrees", tile: 0.34 }),
  ribbonGold: m({ color: [0.6, 0.38, 0.07], gloss: 0.5, rough: 0.3 }),
  ribbonRed: m({ color: [0.38, 0.01, 0.015], gloss: 0.3, rough: 0.3 }),
  ribbonWhite: m({ color: [0.68, 0.65, 0.6], gloss: 0.2, rough: 0.3 }),
  candy: m({ color: [0.55, 0.3, 0.28], texture: "candy", tile: 0.07, gloss: 0.3, rough: 0.12 }),
  star: m({ color: [0.7, 0.48, 0.12], gloss: 0.7, rough: 0.15, emit: [1.6, 1.05, 0.34], emitGroup: "always" }),

  // little things
  wax: m({ color: [0.66, 0.56, 0.38], emit: [0.09, 0.055, 0.022], emitGroup: "always" }),
  waxRed: m({ color: [0.42, 0.02, 0.018], emit: [0.05, 0.004, 0.002], emitGroup: "always" }),
  shade: m({ color: [0.7, 0.45, 0.22], texture: "linen", detail: true, tile: 0.2, emit: [1.1, 0.62, 0.23], emitGroup: "electric" }),
  bulbGlass: m({ color: [0.5, 0.4, 0.25], emit: [5.0, 3.1, 1.3], emitGroup: "electric" }),
  paper: m({ color: [0.66, 0.57, 0.4], texture: "paper", detail: true, tile: 0.3 }),
  pages: m({ color: [0.66, 0.58, 0.42], texture: "bookpage", fit: true }),
  leatherRed: m({ color: [0.15, 0.017, 0.012], texture: "leather", detail: true, tile: 0.25, gloss: 0.14, rough: 0.45 }),
  leatherGreen: m({ color: [0.015, 0.065, 0.04], texture: "leather", detail: true, tile: 0.25, gloss: 0.14, rough: 0.45 }),
  leatherBlue: m({ color: [0.013, 0.03, 0.09], texture: "leather", detail: true, tile: 0.25, gloss: 0.14, rough: 0.45 }),
  cocoa: m({ color: [0.09, 0.036, 0.014], gloss: 0.2, rough: 0.1 }),
  milk: m({ color: [0.72, 0.7, 0.62], gloss: 0.2, rough: 0.1 }),
  cookie: m({ color: [0.42, 0.21, 0.06], texture: "stone", detail: true, tile: 0.09 }),
  chocolate: m({ color: [0.05, 0.022, 0.012] }),
  carrot: m({ color: [0.6, 0.18, 0.01] }),

  // pictures and writing (painted in the browser)
  paintingMountain: m({ color: [0.12, 0.14, 0.2], texture: "paintingMountain", fit: true }),
  paintingRoom: m({ color: [0.2, 0.13, 0.08], texture: "paintingRoom", fit: true }),
  paintingPorter: m({ color: [0.14, 0.09, 0.06], texture: "paintingPorter", fit: true }),
  clockFace: m({ color: [0.62, 0.55, 0.4], texture: "clockface", fit: true, gloss: 0.15, rough: 0.1 }),
  plaque53: m({ color: [0.3, 0.2, 0.07], texture: "plaque53", fit: true, gloss: 0.5, rough: 0.2 }),
  plaqueButton: m({ color: [0.3, 0.2, 0.07], texture: "plaqueButton", fit: true, gloss: 0.4, rough: 0.2 }),
  noteCard: m({ color: [0.66, 0.58, 0.42], texture: "noteCard", fit: true }),
  santaNote: m({ color: [0.66, 0.58, 0.42], texture: "santaNote", fit: true }),
  calendarFace: m({ color: [0.6, 0.53, 0.38], texture: "calendar", fit: true }),
  deskSign: m({ color: [0.3, 0.2, 0.07], texture: "deskSign", fit: true, gloss: 0.4, rough: 0.2 }),
} satisfies Record<string, MaterialDef>;

export type MaterialName = keyof typeof MATERIALS;
