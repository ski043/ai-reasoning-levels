/** Fonts that ship with the editor. All of them are free to use in any video. */

export type FontGroup = 'Clean' | 'Bold' | 'Fun' | 'Tech' | 'Handwritten' | 'Classic';

export interface FontFile {
  file: string;
  italic?: boolean;
  /** Fixed weight, or the range of a variable font. */
  weight: number | readonly [number, number];
}

export interface FontFamily {
  name: string;
  group: FontGroup;
  files: readonly FontFile[];
  /** Weights offered in the editor. */
  weights: readonly number[];
}

const variable = (name: string, group: FontGroup, file: string, lo: number, hi: number, italic?: string): FontFamily => ({
  name,
  group,
  files: [{ file, weight: [lo, hi] }, ...(italic ? [{ file: italic, weight: [lo, hi] as const, italic: true }] : [])],
  weights: [100, 200, 300, 400, 500, 600, 700, 800, 900].filter((w) => w >= lo && w <= hi),
});
const single = (name: string, group: FontGroup, file: string, weight = 400, italic?: string): FontFamily => ({
  name, group, files: [{ file, weight }, ...(italic ? [{ file: italic, weight, italic: true }] : [])], weights: [weight],
});

export const FONTS: readonly FontFamily[] = [
  variable('Inter', 'Clean', 'Inter.ttf', 100, 900),
  variable('Montserrat', 'Clean', 'Montserrat.ttf', 100, 900),
  {
    name: 'Poppins', group: 'Clean', weights: [400, 600, 800],
    files: [{ file: 'Poppins-400.ttf', weight: 400 }, { file: 'Poppins-600.ttf', weight: 600 }, { file: 'Poppins-800.ttf', weight: 800 }],
  },
  variable('Outfit', 'Clean', 'Outfit.ttf', 100, 900),
  variable('Manrope', 'Clean', 'Manrope.ttf', 200, 800),
  variable('DM Sans', 'Clean', 'DMSans.ttf', 100, 900),
  variable('Instrument Sans', 'Clean', 'InstrumentSans.ttf', 400, 700),
  variable('Lexend', 'Clean', 'Lexend.ttf', 100, 900),
  variable('Sora', 'Clean', 'Sora.ttf', 100, 800),
  variable('Noto Sans', 'Clean', 'NotoSans.ttf', 100, 900),
  single('Anton', 'Bold', 'Anton.ttf'),
  single('Bebas Neue', 'Bold', 'BebasNeue.ttf'),
  variable('Oswald', 'Bold', 'Oswald.ttf', 200, 700),
  {
    name: 'Barlow Condensed', group: 'Bold', weights: [500, 700],
    files: [{ file: 'BarlowCondensed-500.ttf', weight: 500 }, { file: 'BarlowCondensed-700.ttf', weight: 700 }],
  },
  single('Archivo Black', 'Bold', 'ArchivoBlack.ttf'),
  variable('Archivo', 'Bold', 'Archivo.ttf', 100, 900),
  variable('League Spartan', 'Bold', 'LeagueSpartan.ttf', 100, 900),
  single('Alfa Slab One', 'Bold', 'AlfaSlabOne.ttf'),
  single('Bungee', 'Bold', 'Bungee.ttf'),
  single('Bangers', 'Fun', 'Bangers.ttf'),
  single('Luckiest Guy', 'Fun', 'LuckiestGuy.ttf'),
  variable('Fredoka', 'Fun', 'Fredoka.ttf', 300, 700),
  single('Lilita One', 'Fun', 'LilitaOne.ttf'),
  single('Titan One', 'Fun', 'TitanOne.ttf'),
  single('Righteous', 'Fun', 'Righteous.ttf'),
  variable('Rubik', 'Fun', 'Rubik.ttf', 300, 900),
  variable('Nunito', 'Fun', 'Nunito.ttf', 200, 900),
  single('Shrikhand', 'Fun', 'Shrikhand.ttf'),
  single('Monoton', 'Fun', 'Monoton.ttf'),
  variable('Space Grotesk', 'Tech', 'SpaceGrotesk.ttf', 300, 700),
  variable('Orbitron', 'Tech', 'Orbitron.ttf', 400, 900),
  single('Audiowide', 'Tech', 'Audiowide.ttf'),
  single('Russo One', 'Tech', 'RussoOne.ttf'),
  single('Black Ops One', 'Tech', 'BlackOpsOne.ttf'),
  single('Press Start 2P', 'Tech', 'PressStart2P.ttf'),
  single('VT323', 'Tech', 'VT323.ttf'),
  variable('JetBrains Mono', 'Tech', 'JetBrainsMono.ttf', 100, 800),
  single('Space Mono', 'Tech', 'SpaceMono.ttf', 700),
  single('Permanent Marker', 'Handwritten', 'PermanentMarker.ttf'),
  variable('Caveat', 'Handwritten', 'Caveat.ttf', 400, 700),
  single('Pacifico', 'Handwritten', 'Pacifico.ttf'),
  single('Lobster', 'Handwritten', 'Lobster.ttf'),
  variable('Dancing Script', 'Handwritten', 'DancingScript.ttf', 400, 700),
  variable('Playfair Display', 'Classic', 'PlayfairDisplay.ttf', 400, 900, 'PlayfairDisplay-Italic.ttf'),
  single('Instrument Serif', 'Classic', 'InstrumentSerif.ttf', 400, 'InstrumentSerif-Italic.ttf'),
  single('DM Serif Display', 'Classic', 'DMSerifDisplay.ttf'),
  variable('Lora', 'Classic', 'Lora.ttf', 400, 700),
  single('Abril Fatface', 'Classic', 'AbrilFatface.ttf'),
  single('Courier Prime', 'Classic', 'CourierPrime.ttf', 700),
  single('Special Elite', 'Classic', 'SpecialElite.ttf'),
];

export const DEFAULT_FONT = 'Inter';
export const DEFAULT_WEIGHT = 700;

const byName = new Map(FONTS.map((f) => [f.name, f]));
export const fontFamily = (name: string | undefined): FontFamily => byName.get(name ?? DEFAULT_FONT) ?? byName.get(DEFAULT_FONT)!;

export function closestWeight(family: FontFamily, wanted: number | undefined): number {
  const w = wanted ?? DEFAULT_WEIGHT;
  return family.weights.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), family.weights[0]);
}

/** Fonts for scripts the chosen font does not cover. */
export const FALLBACKS = {
  base: { name: 'Noto Sans', file: 'NotoSans.ttf' },
  arabic: { name: 'Noto Sans Arabic', file: 'NotoSansArabic.ttf' },
  hebrew: { name: 'Noto Sans Hebrew', file: 'NotoSansHebrew.ttf' },
  devanagari: { name: 'Noto Sans Devanagari', file: 'NotoSansDevanagari.ttf' },
  thai: { name: 'Noto Sans Thai', file: 'NotoSansThai.ttf' },
  korean: { name: 'Noto Sans KR', file: 'NotoSansKR.ttf' },
  japanese: { name: 'Noto Sans JP', file: 'NotoSansJP.ttf' },
  chinese: { name: 'Noto Sans SC', file: 'NotoSansSC.ttf' },
  emoji: { name: 'Noto Color Emoji', file: 'NotoColorEmoji.ttf' },
} as const;

export type Fallback = keyof typeof FALLBACKS;

const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{20E3}/u;

/** Which extra fonts a text needs, in the order they should be tried. */
export function fallbacksFor(text: string): Fallback[] {
  const need: Fallback[] = [];
  // Basic Latin and Western European text is covered by every font here.
  if (/[^\u0000-\u00ff\u2010-\u2026\u20ac\u2122]/.test(text)) need.push('base');
  if (/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefe]/.test(text)) need.push('arabic');
  if (/[\u0590-\u05ff\ufb1d-\ufb4f]/.test(text)) need.push('hebrew');
  if (/[\u0900-\u097f\ua8e0-\ua8ff]/.test(text)) need.push('devanagari');
  if (/[\u0e00-\u0e7f]/.test(text)) need.push('thai');
  const kana = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/.test(text);
  const hangul = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(text);
  const han = /[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]/u.test(text);
  const symbols = /[\u2190-\u2bff\u3000-\u303f\uff00-\uff65]/.test(text);
  if (EMOJI.test(text.replace(/[\u00a9\u00ae\u2122]/g, ''))) need.push('emoji');
  if (hangul) need.push('korean');
  if (kana || (symbols && !han)) need.push('japanese');
  if (han && !kana) need.push(hangul ? 'korean' : 'chinese');
  return [...new Set(need)];
}

export const isRtl = (text: string): boolean => {
  const strong = /[\p{L}]/u.exec(text);
  return !!strong && /[\u0590-\u08ff\ufb1d-\ufefc]/.test(strong[0]);
};

export function fontFilesFor(name: string | undefined, text: string): string[] {
  return [...fontFamily(name).files.map((f) => f.file), ...fallbacksFor(text).map((id) => FALLBACKS[id].file)];
}
