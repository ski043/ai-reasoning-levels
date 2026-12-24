import type { TextStyle } from '../model/types.ts';
import { DEFAULT_FONT } from './fonts.ts';

/**
 * About how much room a text takes, for decisions that do not need to be exact.
 * Where its letters really lie is up to the TextEngine.
 */

/** Average width of a letter in parts of the text size: in normal writing, and in capitals. */
const WIDTHS: Record<string, readonly [number, number]> = {
  Inter: [0.53, 0.63], Montserrat: [0.58, 0.68], Poppins: [0.56, 0.62], Outfit: [0.49, 0.61], Manrope: [0.52, 0.59], 'DM Sans': [0.54, 0.61], 'Instrument Sans': [0.51, 0.62],
  Lexend: [0.56, 0.67], Sora: [0.56, 0.66], 'Noto Sans': [0.55, 0.62], Anton: [0.44, 0.44], 'Bebas Neue': [0.36, 0.36], Oswald: [0.44, 0.49], 'Barlow Condensed': [0.39, 0.43],
  'Archivo Black': [0.6, 0.7], Archivo: [0.51, 0.63], 'League Spartan': [0.48, 0.57], 'Alfa Slab One': [0.59, 0.72], Bungee: [0.63, 0.63], Bangers: [0.39, 0.39], 'Luckiest Guy': [0.54, 0.54],
  Fredoka: [0.49, 0.58], 'Lilita One': [0.46, 0.56], 'Titan One': [0.59, 0.62], Righteous: [0.5, 0.59], Rubik: [0.53, 0.59], Nunito: [0.51, 0.64], Shrikhand: [0.57, 0.66], Monoton: [0.66, 0.69],
  'Space Grotesk': [0.53, 0.57], Orbitron: [0.61, 0.73], Audiowide: [0.61, 0.71], 'Russo One': [0.56, 0.64], 'Black Ops One': [0.58, 0.63], 'Press Start 2P': [1, 1], VT323: [0.4, 0.4],
  'JetBrains Mono': [0.6, 0.6], 'Space Mono': [0.61, 0.61], 'Permanent Marker': [0.54, 0.63], Caveat: [0.37, 0.48], Pacifico: [0.45, 0.74], Lobster: [0.42, 0.56], 'Dancing Script': [0.4, 0.58],
  'Playfair Display': [0.5, 0.62], 'Instrument Serif': [0.37, 0.44], 'DM Serif Display': [0.48, 0.56], Lora: [0.52, 0.64], 'Abril Fatface': [0.49, 0.6], 'Courier Prime': [0.6, 0.6], 'Special Elite': [0.54, 0.55],
};

/** Letters as wide as they are high: Chinese, Japanese, Korean and emoji. */
const SQUARE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]|\p{Extended_Pictographic}/u;

export interface Rough {
  w: number;
  h: number;
  /** The widest word. A line cannot become narrower than that without breaking it. */
  word: number;
}

/** Size of a text in the unit in which `size` and `wrap` are given. */
export function roughText(text: string, style: TextStyle, size: number, wrap?: number): Rough {
  const [small, large] = WIDTHS[style.font ?? DEFAULT_FONT] ?? WIDTHS[DEFAULT_FONT];
  const widthOf = (part: string): number => {
    let sum = 0;
    let letters = 0;
    for (const c of part) {
      letters++;
      sum += SQUARE.test(c) ? 1.05 : style.upper || (c !== c.toLowerCase()) ? large : small;
    }
    return (sum + Math.max(0, letters - 1) * (style.tracking ?? 0)) * size;
  };
  let [w, lines, word] = [0, 0, 0];
  const space = (small + (style.tracking ?? 0) * 2) * size;
  for (const line of text.trimEnd().split(/\r\n?|\n/)) {
    lines++;
    let at = 0;
    for (const part of line.split(/\s+/).filter(Boolean)) {
      const width = widthOf(part);
      word = Math.max(word, width);
      if (at > 0 && wrap !== undefined && at + space + width > wrap) { lines++; at = 0; }
      at += (at > 0 ? space : 0) + width;
      w = Math.max(w, at);
    }
  }
  return { w, h: lines * size * (style.leading ?? 1.2), word };
}
