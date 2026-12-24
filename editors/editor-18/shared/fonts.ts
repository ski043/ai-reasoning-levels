/** Fonts bundled with the app. The browser and the exporter load the same files. */
export interface FontDef { family: string; pkg: string; weights: number[]; italic?: boolean }

export const FONTS: FontDef[] = [
  { family: 'Inter', pkg: 'inter', weights: [400, 600, 800, 900], italic: true },
  { family: 'Montserrat', pkg: 'montserrat', weights: [400, 700, 900], italic: true },
  { family: 'Poppins', pkg: 'poppins', weights: [400, 600, 800], italic: true },
  { family: 'Anton', pkg: 'anton', weights: [400] },
  { family: 'Bebas Neue', pkg: 'bebas-neue', weights: [400] },
  { family: 'Bangers', pkg: 'bangers', weights: [400] },
  { family: 'Playfair Display', pkg: 'playfair-display', weights: [400, 700, 900], italic: true },
  { family: 'Lora', pkg: 'lora', weights: [400, 700], italic: true },
  { family: 'Permanent Marker', pkg: 'permanent-marker', weights: [400] },
  { family: 'JetBrains Mono', pkg: 'jetbrains-mono', weights: [400, 700] },
];

export interface FontFile { family: string; file: string; weight: number; style: 'normal' | 'italic'; alias: string }

/**
 * Every file gets its own family name (alias), so that both engines pick the
 * same face.
 */
const faceName = (family: string, subset: string, weight: number, italic: boolean) => `cr ${family} ${subset} ${weight}${italic ? ' italic' : ''}`;

export function fontFiles(): FontFile[] {
  const out: FontFile[] = [];
  for (const f of FONTS) {
    for (const subset of ['latin', 'latin-ext']) {
      for (const weight of f.weights) {
        for (const style of f.italic ? (['normal', 'italic'] as const) : (['normal'] as const)) {
          out.push({
            family: f.family, weight, style,
            file: `${f.pkg}/files/${f.pkg}-${subset}-${weight}-${style}.woff2`,
            // every face gets its own name: not every engine picks weight and style within a family reliably
            alias: faceName(f.family, subset, weight, style === 'italic'),
          });
        }
      }
    }
  }
  // Permanent Marker only ships the basic Latin letters
  return out.filter((f) => !f.file.startsWith('permanent-marker/files/permanent-marker-latin-ext'));
}

export function nearestWeight(family: string, weight: number): number {
  const def = FONTS.find((f) => f.family === family) ?? FONTS[0];
  return def.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), def.weights[0]);
}

export function fontString(family: string | undefined, weight: number, italic: boolean, px: number): string {
  const def = FONTS.find((f) => f.family === family) ?? FONTS[0];
  const w = nearestWeight(def.family, weight);
  const it = italic && !!def.italic;
  const names = [faceName(def.family, 'latin', w, it), faceName(def.family, 'latin-ext', w, it), faceName('Inter', 'latin', nearestWeight('Inter', weight), false)];
  return `${w} ${px}px ${names.map((n) => `"${n}"`).join(', ')}, "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
}
