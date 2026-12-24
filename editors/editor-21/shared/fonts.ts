// Bundled fonts (all SIL Open Font License, from @fontsource). Both renderers read the same files.

export interface FontFamily {
  id: string;
  name: string;
  weights: number[];
  italic: boolean;
  kind: 'sans' | 'serif' | 'display' | 'hand' | 'mono';
}

export const FONTS: FontFamily[] = [
  { id: 'inter', name: 'Inter', weights: [400, 700, 900], italic: true, kind: 'sans' },
  { id: 'montserrat', name: 'Montserrat', weights: [400, 700, 900], italic: true, kind: 'sans' },
  { id: 'poppins', name: 'Poppins', weights: [400, 700, 900], italic: true, kind: 'sans' },
  { id: 'space-grotesk', name: 'Space Grotesk', weights: [400, 700], italic: false, kind: 'sans' },
  { id: 'oswald', name: 'Oswald', weights: [400, 700], italic: false, kind: 'display' },
  { id: 'bebas-neue', name: 'Bebas Neue', weights: [400], italic: false, kind: 'display' },
  { id: 'anton', name: 'Anton', weights: [400], italic: false, kind: 'display' },
  { id: 'archivo-black', name: 'Archivo Black', weights: [400], italic: false, kind: 'display' },
  { id: 'bangers', name: 'Bangers', weights: [400], italic: false, kind: 'display' },
  { id: 'playfair-display', name: 'Playfair Display', weights: [400, 700, 900], italic: true, kind: 'serif' },
  { id: 'lora', name: 'Lora', weights: [400, 700], italic: true, kind: 'serif' },
  { id: 'jetbrains-mono', name: 'JetBrains Mono', weights: [400, 700], italic: true, kind: 'mono' },
  { id: 'permanent-marker', name: 'Permanent Marker', weights: [400], italic: false, kind: 'hand' },
  { id: 'pacifico', name: 'Pacifico', weights: [400], italic: false, kind: 'hand' },
  { id: 'caveat', name: 'Caveat', weights: [400, 700], italic: false, kind: 'hand' },
];

export const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'greek', 'vietnamese'];
export const DEFAULT_FONT = 'inter';
export const DEFAULT_WEIGHT = 700;

export function fontFile(id: string, subset: string, weight: number, italic: boolean): string {
  return `${id}-${subset}-${weight}-${italic ? 'italic' : 'normal'}.woff`;
}

export function findFont(id: string | undefined): FontFamily {
  return FONTS.find((f) => f.id === id) ?? FONTS[0]!;
}

/** The closest face the family really has. */
export function resolveFace(id: string | undefined, weight: number | undefined, italic: boolean | undefined) {
  const family = findFont(id);
  const want = weight ?? DEFAULT_WEIGHT;
  const best = family.weights.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  return {
    id: family.id,
    weight: best,
    italic: !!italic && family.italic,
    slant: !!italic && !family.italic,
    embolden: want >= 700 && best < 600,
  };
}
