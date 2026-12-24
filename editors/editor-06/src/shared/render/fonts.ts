// Fonts for titles. Every file is one subset of one style and is registered under its own family name; titles then
// name all of them in order. So the browser and the server always take a glyph from the same file.
import type { Ctx2D } from './env';

export interface FontInfo {
  id: string; name: string; category: string;
  /** Weights people can choose. */
  weights: number[];
  /** Has real italics. Other fonts are slanted when drawn. */
  italic: boolean;
}
interface FontSource extends FontInfo {
  /** One file for all weights. */
  variable: boolean;
  subsets: string[];
}

const LATIN = ['latin', 'latin-ext'], VIET = [...LATIN, 'vietnamese'], CYR = [...LATIN, 'cyrillic', 'cyrillic-ext'], ALL = [...CYR, 'vietnamese'];

const range = (from: number, to: number) => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + i * 100);
const font = (id: string, name: string, category: string, weights: number[], subsets: string[], extra: { italic?: boolean; fixed?: boolean } = {}): FontSource =>
  ({ id, name, category, weights, subsets, italic: !!extra.italic, variable: !extra.fixed && weights.length > 1 });

const sources: FontSource[] = [
  font('inter', 'Inter', 'Clean', range(100, 900), [...ALL, 'greek', 'greek-ext'], { italic: true }),
  font('dm-sans', 'DM Sans', 'Clean', range(100, 900), LATIN, { italic: true }),
  font('manrope', 'Manrope', 'Clean', range(200, 800), [...ALL, 'greek']),
  font('rubik', 'Rubik', 'Clean', range(300, 900), [...CYR, 'hebrew', 'arabic'], { italic: true }),
  font('montserrat', 'Montserrat', 'Geometric', range(100, 900), ALL, { italic: true }),
  font('poppins', 'Poppins', 'Geometric', range(400, 900), LATIN, { fixed: true, italic: true }),
  font('outfit', 'Outfit', 'Geometric', range(100, 900), LATIN),
  font('space-grotesk', 'Space Grotesk', 'Geometric', range(300, 700), VIET),
  font('unbounded', 'Unbounded', 'Geometric', range(200, 900), ALL),
  font('oswald', 'Oswald', 'Condensed', range(200, 700), ALL),
  font('bebas-neue', 'Bebas Neue', 'Condensed', [400], LATIN),
  font('anton', 'Anton', 'Condensed', [400], VIET),
  font('barlow-condensed', 'Barlow Condensed', 'Condensed', range(400, 900), VIET, { fixed: true, italic: true }),
  font('archivo-black', 'Archivo Black', 'Heavy', [400], LATIN),
  font('titan-one', 'Titan One', 'Heavy', [400], LATIN),
  font('playfair-display', 'Playfair Display', 'Serif', range(400, 900), [...LATIN, 'cyrillic', 'vietnamese'], { italic: true }),
  font('dm-serif-display', 'DM Serif Display', 'Serif', [400], LATIN, { italic: true }),
  font('fraunces', 'Fraunces', 'Serif', range(100, 900), VIET, { italic: true }),
  font('lora', 'Lora', 'Serif', range(400, 700), ALL, { italic: true }),
  font('roboto-slab', 'Roboto Slab', 'Slab', range(100, 900), [...ALL, 'greek']),
  font('alfa-slab-one', 'Alfa Slab One', 'Slab', [400], VIET),
  font('caveat', 'Caveat', 'Handwriting', range(400, 700), CYR),
  font('dancing-script', 'Dancing Script', 'Handwriting', range(400, 700), VIET),
  font('pacifico', 'Pacifico', 'Handwriting', [400], ALL),
  font('permanent-marker', 'Permanent Marker', 'Marker and comic', [400], ['latin']),
  font('bangers', 'Bangers', 'Marker and comic', [400], VIET),
  font('luckiest-guy', 'Luckiest Guy', 'Marker and comic', [400], LATIN),
  font('nunito', 'Nunito', 'Rounded', range(200, 900), ALL, { italic: true }),
  font('fredoka', 'Fredoka', 'Rounded', range(300, 700), [...LATIN, 'hebrew']),
  font('press-start-2p', 'Press Start 2P', 'Retro', [400], [...CYR, 'greek']),
  font('vt323', 'VT323', 'Retro', [400], VIET),
  font('monoton', 'Monoton', 'Retro', [400], LATIN),
  font('special-elite', 'Special Elite', 'Typewriter and code', [400], LATIN),
  font('jetbrains-mono', 'JetBrains Mono', 'Typewriter and code', range(100, 800), [...ALL, 'greek'], { italic: true }),
];

export const FONTS: FontInfo[] = sources.map(({ id, name, category, weights, italic }) => ({ id, name, category, weights, italic }));
export const DEFAULT_FONT = 'inter';

const byId = new Map(sources.map((f) => [f.id, f]));
const find = (id: string | undefined) => byId.get(id ?? DEFAULT_FONT) ?? byId.get(DEFAULT_FONT)!;

export interface FontFile {
  /** Name in assets/fonts and under /fonts/. */
  file: string;
  family: string;
  /** A single weight, or the range a variable file covers. */
  weight: [number, number];
}

const familyOf = (id: string, subset: string, italic: boolean) => `Rushes ${id}${italic ? ' italic' : ''} ${subset}`;

/** Arrows, check marks, stars, maths and shapes for all fonts, made by scripts/symbol-font.mjs. */
export const SYMBOLS: FontFile = { file: 'symbols-all-wght-normal.woff2', family: 'Rushes symbols', weight: [100, 900] };

/** The files needed for one font, or for all fonts. */
export function fontFiles(id?: string): FontFile[] {
  return [...(id == null ? sources : [find(id)]).flatMap((f) =>
    (f.italic ? [false, true] : [false]).flatMap((italic) =>
      f.subsets.flatMap((subset) => {
        const name = (w: string) => `${f.id}-${subset}-${w}-${italic ? 'italic' : 'normal'}.woff2`;
        const family = familyOf(f.id, subset, italic);
        return f.variable
          ? [{ file: name('wght'), family, weight: [f.weights[0], f.weights.at(-1)!] as [number, number] }]
          : f.weights.map((w) => ({ file: name(String(w)), family, weight: [w, w] as [number, number] }));
      }))), SYMBOLS];
}

/**
 * System fonts for writing none of our files has. Named by the language, because Chinese and Japanese share characters
 * and the browser and the server would each make their own choice. Hiragino Sans has more weights than Hiragino Kaku
 * Gothic, but the two pick different ones of them.
 */
const JAPANESE = '"Hiragino Kaku Gothic ProN", "Noto Sans CJK JP", "Yu Gothic", "Meiryo"';
const KOREAN = '"Apple SD Gothic Neo", "Noto Sans CJK KR", "Malgun Gothic"';
const CHINESE = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei"';
const EMOJI = '"Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji"';

function systemFonts(text: string): string {
  const first = /[\u3040-\u30ff\uff66-\uff9d]/.test(text) ? JAPANESE : /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(text) ? KOREAN : CHINESE;
  return [first, ...[CHINESE, JAPANESE, KOREAN].filter((f) => f !== first), EMOJI, 'sans-serif'].join(', ');
}

/** CSS `font-family` value. `text`: what will be written with it. */
export function fontStack(id?: string, italic = false, text = ''): string {
  const f = find(id);
  return [...f.subsets.map((s) => `"${familyOf(f.id, s, italic && f.italic)}"`), `"${SYMBOLS.family}"`, systemFonts(text)].join(', ');
}

/** The nearest weight the font has. */
const resolveWeight = (id: string | undefined, weight = 700) =>
  find(id).weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best));

export const hasItalic = (id?: string) => find(id).italic;

/** Complete canvas `font` value for writing `text`. */
export const canvasFont = (id: string | undefined, weight: number | undefined, italic: boolean, px: number, text = '') =>
  `${resolveWeight(id, weight)} ${px}px ${fontStack(id, italic, text)}`;

const capHeights = new Map<string, number>();
/** Height of a capital H in ems. */
export function capHeight(ctx: Ctx2D, id: string | undefined, weight: number | undefined, italic: boolean): number {
  const css = canvasFont(id, weight, italic, 1000);
  let h = capHeights.get(css);
  if (h == null) {
    ctx.save();
    ctx.font = css;
    ctx.textBaseline = 'alphabetic';
    h = ctx.measureText('H').actualBoundingBoxAscent / 1000;
    ctx.restore();
    capHeights.set(css, h);
  }
  return h;
}

let epoch = 0;
/** Changes whenever a font arrives, because everything measured before may be wrong then. */
export const fontEpoch = () => epoch;
export function fontsChanged() {
  epoch++;
  capHeights.clear();
}

// ---------------------------------------------------------------- browser

const loading = new Map<string, Promise<void>>();

function loadFile(f: FontFile, base: string): Promise<void> {
  let p = loading.get(f.file);
  if (!p) {
    const face = new FontFace(f.family, `url("${base}${f.file}") format("woff2")`, { weight: f.weight[0] === f.weight[1] ? String(f.weight[0]) : f.weight.join(' ') });
    p = face.load().then((ready) => { document.fonts.add(ready); fontsChanged(); });
    // A failed file may be tried again later.
    p.catch(() => loading.delete(f.file));
    loading.set(f.file, p);
  }
  return p;
}

/**
 * Loads fonts and resolves when they can be drawn: the given ones, or all. Rejects when a file cannot be loaded.
 * Before that, titles in a font are drawn with a system font, so draw again afterwards.
 */
export async function loadFonts(ids?: string[], base = '/fonts/'): Promise<void> {
  const files = ids ? [...new Set(ids.map((id) => find(id).id))].flatMap((id) => fontFiles(id)) : fontFiles();
  await Promise.all(files.map((f) => loadFile(f, base)));
}
