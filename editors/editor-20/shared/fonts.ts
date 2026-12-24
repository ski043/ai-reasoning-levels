/** Fonts for titles and captions. Browser and server load the very same files. */
export interface FontDef {
  id: string;
  label: string;
  dir: string; // package below node_modules/@expo-google-fonts
  prefix: string;
  weights: number[];
  italic: boolean;
}

export const WEIGHT_NAMES: Record<number, string> = {
  400: '400Regular', 600: '600SemiBold', 700: '700Bold', 800: '800ExtraBold', 900: '900Black',
};

export const FONTS: FontDef[] = [
  { id: 'inter', label: 'Inter', dir: 'inter', prefix: 'Inter', weights: [400, 600, 700, 900], italic: true },
  { id: 'montserrat', label: 'Montserrat', dir: 'montserrat', prefix: 'Montserrat', weights: [400, 700, 800, 900], italic: true },
  { id: 'poppins', label: 'Poppins', dir: 'poppins', prefix: 'Poppins', weights: [400, 600, 700, 900], italic: true },
  { id: 'oswald', label: 'Oswald', dir: 'oswald', prefix: 'Oswald', weights: [400, 700], italic: false },
  { id: 'anton', label: 'Anton', dir: 'anton', prefix: 'Anton', weights: [400], italic: false },
  { id: 'bebas', label: 'Bebas Neue', dir: 'bebas-neue', prefix: 'BebasNeue', weights: [400], italic: false },
  { id: 'playfair', label: 'Playfair Display', dir: 'playfair-display', prefix: 'PlayfairDisplay', weights: [400, 700, 900], italic: true },
  { id: 'lora', label: 'Lora', dir: 'lora', prefix: 'Lora', weights: [400, 700], italic: true },
  { id: 'bangers', label: 'Bangers', dir: 'bangers', prefix: 'Bangers', weights: [400], italic: false },
  { id: 'marker', label: 'Permanent Marker', dir: 'permanent-marker', prefix: 'PermanentMarker', weights: [400], italic: false },
  { id: 'caveat', label: 'Caveat', dir: 'caveat', prefix: 'Caveat', weights: [400, 700], italic: false },
  { id: 'mono', label: 'JetBrains Mono', dir: 'jetbrains-mono', prefix: 'JetBrainsMono', weights: [400, 700], italic: true },
];

export const fontDef = (id: string | undefined) => FONTS.find((f) => f.id === id) ?? FONTS[0]!;
/**
 * Every weight and style is a family of its own: the server's canvas keeps only one
 * face per family name, so matching by weight would differ from the browser.
 */
export const fontFamily = (id: string | undefined, weight = 400, italic = false) => {
  const def = fontDef(id);
  return `KF-${def.id}-${nearestWeight(def, weight)}${italic && def.italic ? 'i' : ''}`;
};

export function nearestWeight(def: FontDef, weight: number): number {
  return def.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), def.weights[0]!);
}

export interface FontFile { family: string; weight: number; italic: boolean; file: string; url: string }

export function fontFiles(): FontFile[] {
  const out: FontFile[] = [];
  for (const def of FONTS) {
    for (const weight of def.weights) {
      for (const italic of def.italic ? [false, true] : [false]) {
        const variant = WEIGHT_NAMES[weight]! + (italic ? '_Italic' : '');
        const name = `${def.prefix}_${variant}.ttf`;
        out.push({ family: `KF-${def.id}-${weight}${italic ? 'i' : ''}`, weight, italic, file: `${def.dir}/${variant}/${name}`, url: `/fonts/${def.id}/${name}` });
      }
    }
  }
  return out;
}
