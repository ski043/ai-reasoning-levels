// Bundled open-source fonts, and the fonts people upload. Each file is registered under its
// own family name, so the browser and the server pick exactly the same face.

export interface FontDef {
  key: string;
  family: string;
  file: string;
  label: string;
  weight: number;
  /** height of a capital letter as a share of the text size (from the font's 'H') */
  cap: number;
  /** uploaded by the user (served by /api/fonts instead of /fonts) */
  custom?: boolean;
}

const def = (name: string, weight: number, label: string, cap: number): FontDef => ({
  key: `${name}-${weight}`,
  family: `RS ${name}-${weight}`,
  file: `${name}-${weight}.ttf`,
  label,
  weight,
  cap,
});

export const FONTS: FontDef[] = [
  def('Inter', 800, 'Inter Heavy', 0.7275390625),
  def('Inter', 600, 'Inter Semibold', 0.7275390625),
  def('Inter', 400, 'Inter', 0.7275390625),
  def('Montserrat', 800, 'Montserrat Heavy', 0.7),
  def('Montserrat', 500, 'Montserrat', 0.7),
  def('Poppins', 700, 'Poppins Bold', 0.702),
  def('Poppins', 500, 'Poppins', 0.695),
  def('ArchivoBlack', 400, 'Archivo Black', 0.688),
  def('Anton', 400, 'Anton', 0.859375),
  def('BebasNeue', 400, 'Bebas Neue', 0.7),
  def('Oswald', 600, 'Oswald', 0.81),
  def('Bangers', 400, 'Bangers', 0.74),
  def('PlayfairDisplay', 800, 'Playfair Bold', 0.708),
  def('PlayfairDisplay', 600, 'Playfair', 0.708),
  def('Lora', 500, 'Lora', 0.7),
  def('Caveat', 700, 'Caveat', 0.723),
  def('Pacifico', 400, 'Pacifico', 0.877),
  def('RobotoMono', 500, 'Roboto Mono', 0.7109375),
];

export const DEFAULT_FONT = 'Inter-800';

// ---------------------------------------------------------------- uploaded fonts

/** the key of an uploaded font: a print of the file's content, so it always means one face */
export const CUSTOM_FONT_KEY = /^custom-[0-9a-f]{16}$/;

const custom = new Map<string, FontDef>();

export function customFontDef(key: string, label: string, cap: number): FontDef {
  // weight 400 whatever the file holds: asking for less than a face has never fattens it
  return { key, family: `RS ${key}`, file: '', label, weight: 400, cap, custom: true };
}

/** make an uploaded font known to text drawing (its file is registered separately) */
export function addCustomFont(font: FontDef): void {
  custom.set(font.key, font);
}

export function removeCustomFont(key: string): void {
  custom.delete(key);
}

export function customFonts(): FontDef[] {
  return [...custom.values()];
}

/** true when the key names a bundled font or a registered upload */
export function knownFont(key: string): boolean {
  return custom.has(key) || FONTS.some((f) => f.key === key);
}

export function fontDef(key: string | undefined): FontDef {
  return FONTS.find((f) => f.key === key) ?? custom.get(key ?? '') ?? FONTS[0];
}

/**
 * Faces for what the bundled fonts lack. Left to the system's own fallback the browser and
 * the server take different faces (and weights) for Chinese, Japanese, Arabic, Hebrew,
 * Hindi, Thai and symbols, so each is named.
 */
const SYMBOLS = '"Apple Color Emoji", "Zapf Dingbats", "Apple Symbols", "Helvetica Neue"';
const SCRIPTS = '"Apple SD Gothic Neo", "Geeza Pro", "Arial Hebrew", "Kohinoor Devanagari", "Thonburi", "Tamil Sangam MN", "Kefa", "Menlo"';
const ELSEWHERE = '"Segoe UI Emoji", "Noto Color Emoji", "Noto Sans CJK SC", "Noto Sans Arabic", "Noto Sans Hebrew", "Noto Sans Devanagari", "Noto Sans Thai"';

/** value for ctx.font; `text` decides between Japanese and Chinese letter forms */
export function fontString(key: string | undefined, px: number, text = ''): string {
  const f = fontDef(key);
  const cjk = /[\u3040-\u30ff]/.test(text) ? '"Hiragino Sans", "Hiragino Sans GB"' : '"Hiragino Sans GB", "Hiragino Sans"';
  return `${f.weight} ${px}px "${f.family}", ${SYMBOLS}, ${cjk}, ${SCRIPTS}, ${ELSEWHERE}, sans-serif`;
}
