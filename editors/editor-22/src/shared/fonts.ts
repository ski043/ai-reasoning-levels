// Title fonts. Every face gets its own family name ("cw-inter-700") in both
// browser and server, so neither side ever fakes a weight or picks another face.

export interface FontFamilyDef {
  id: string;
  name: string;
  weights: number[];
  italics?: number[];
  kind: 'sans' | 'display' | 'serif' | 'script' | 'mono';
  /** Folder inside @expo-google-fonts and file prefix, used by the build. */
  pkg: string;
  prefix: string;
}

export const FONTS: FontFamilyDef[] = [
  { id: 'inter', name: 'Inter', weights: [400, 600, 700, 900], italics: [400, 700], kind: 'sans', pkg: 'inter', prefix: 'Inter' },
  { id: 'montserrat', name: 'Montserrat', weights: [400, 700, 900], italics: [700], kind: 'sans', pkg: 'montserrat', prefix: 'Montserrat' },
  { id: 'poppins', name: 'Poppins', weights: [400, 600, 800], kind: 'sans', pkg: 'poppins', prefix: 'Poppins' },
  { id: 'space-grotesk', name: 'Space Grotesk', weights: [400, 700], kind: 'sans', pkg: 'space-grotesk', prefix: 'SpaceGrotesk' },
  { id: 'anton', name: 'Anton', weights: [400], kind: 'display', pkg: 'anton', prefix: 'Anton' },
  { id: 'bebas-neue', name: 'Bebas Neue', weights: [400], kind: 'display', pkg: 'bebas-neue', prefix: 'BebasNeue' },
  { id: 'archivo-black', name: 'Archivo Black', weights: [400], kind: 'display', pkg: 'archivo-black', prefix: 'ArchivoBlack' },
  { id: 'oswald', name: 'Oswald', weights: [400, 700], kind: 'display', pkg: 'oswald', prefix: 'Oswald' },
  { id: 'bangers', name: 'Bangers', weights: [400], kind: 'display', pkg: 'bangers', prefix: 'Bangers' },
  { id: 'playfair', name: 'Playfair Display', weights: [400, 700, 900], italics: [400], kind: 'serif', pkg: 'playfair-display', prefix: 'PlayfairDisplay' },
  { id: 'dm-serif', name: 'DM Serif Display', weights: [400], kind: 'serif', pkg: 'dm-serif-display', prefix: 'DMSerifDisplay' },
  { id: 'caveat', name: 'Caveat', weights: [400, 700], kind: 'script', pkg: 'caveat', prefix: 'Caveat' },
  { id: 'pacifico', name: 'Pacifico', weights: [400], kind: 'script', pkg: 'pacifico', prefix: 'Pacifico' },
  { id: 'marker', name: 'Permanent Marker', weights: [400], kind: 'script', pkg: 'permanent-marker', prefix: 'PermanentMarker' },
  { id: 'jetbrains', name: 'JetBrains Mono', weights: [400, 700], kind: 'mono', pkg: 'jetbrains-mono', prefix: 'JetBrainsMono' },
];

export const DEFAULT_FONT = 'inter';
export const DEFAULT_WEIGHT = 700;

const WEIGHT_NAMES: Record<number, string> = {
  400: 'Regular',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

export function fontById(id: string | undefined): FontFamilyDef {
  return FONTS.find((f) => f.id === id) ?? FONTS[0];
}

function nearest(list: number[], target: number): number {
  return list.reduce((best, w) => (Math.abs(w - target) < Math.abs(best - target) ? w : best), list[0]);
}

export interface Face {
  /** Unique CSS family name. */
  name: string;
  /** File name inside the fonts folder. */
  file: string;
  /** Path of the source file inside @expo-google-fonts. */
  source: string;
}

function face(f: FontFamilyDef, weight: number, italic: boolean): Face {
  const variant = `${weight}${WEIGHT_NAMES[weight]}${italic ? '_Italic' : ''}`;
  const suffix = `${f.id}-${weight}${italic ? 'i' : ''}`;
  return { name: `cw-${suffix}`, file: `${suffix}.ttf`, source: `${f.pkg}/${variant}/${f.prefix}_${variant}.ttf` };
}

export function resolveFace(fontId: string | undefined, weight: number | undefined, italic?: boolean): Face {
  const f = fontById(fontId);
  const useItalic = !!italic && !!f.italics?.length;
  const w = nearest(useItalic ? f.italics! : f.weights, weight ?? DEFAULT_WEIGHT);
  return face(f, w, useItalic);
}

export function allFaces(): Face[] {
  const out: Face[] = [];
  for (const f of FONTS) {
    for (const w of f.weights) out.push(face(f, w, false));
    for (const w of f.italics ?? []) out.push(face(f, w, true));
  }
  return out;
}

/** Appended to every font string so missing glyphs (emoji, CJK...) still render. */
export const FONT_FALLBACK = '"cw-inter-700", "Apple Color Emoji", "Hiragino Sans", "Noto Sans", sans-serif';
