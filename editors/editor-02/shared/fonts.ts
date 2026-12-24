// Fonts are bundled, so titles look the same in the preview and the export.
export interface FontDef { name: string; pkg: string; weights: number[]; subsets: string[]; cap: number; group: string }
const L = ['latin', 'latin-ext'];
export const FONTS: FontDef[] = [
  { name: 'Inter', pkg: 'inter', weights: [400, 600, 700, 900], subsets: [...L, 'cyrillic', 'greek', 'vietnamese'], cap: 0.727, group: 'Clean' },
  { name: 'Montserrat', pkg: 'montserrat', weights: [400, 600, 700, 900], subsets: [...L, 'cyrillic', 'vietnamese'], cap: 0.7, group: 'Clean' },
  { name: 'Poppins', pkg: 'poppins', weights: [400, 600, 700, 900], subsets: L, cap: 0.698, group: 'Clean' },
  { name: 'Space Grotesk', pkg: 'space-grotesk', weights: [400, 600, 700], subsets: [...L, 'vietnamese'], cap: 0.7, group: 'Clean' },
  { name: 'Anton', pkg: 'anton', weights: [400], subsets: [...L, 'vietnamese'], cap: 0.86, group: 'Loud' },
  { name: 'Bebas Neue', pkg: 'bebas-neue', weights: [400], subsets: L, cap: 0.7, group: 'Loud' },
  { name: 'Archivo Black', pkg: 'archivo-black', weights: [400], subsets: L, cap: 0.686, group: 'Loud' },
  { name: 'Oswald', pkg: 'oswald', weights: [400, 600, 700], subsets: [...L, 'cyrillic', 'vietnamese'], cap: 0.81, group: 'Loud' },
  { name: 'Bangers', pkg: 'bangers', weights: [400], subsets: [...L, 'vietnamese'], cap: 0.72, group: 'Loud' },
  { name: 'Playfair Display', pkg: 'playfair-display', weights: [400, 700, 900], subsets: [...L, 'cyrillic', 'vietnamese'], cap: 0.708, group: 'Editorial' },
  { name: 'DM Serif Display', pkg: 'dm-serif-display', weights: [400], subsets: L, cap: 0.67, group: 'Editorial' },
  { name: 'Lora', pkg: 'lora', weights: [400, 700], subsets: [...L, 'cyrillic', 'vietnamese'], cap: 0.7, group: 'Editorial' },
  { name: 'Pacifico', pkg: 'pacifico', weights: [400], subsets: [...L, 'cyrillic', 'vietnamese'], cap: 0.85, group: 'Hand' },
  { name: 'Caveat', pkg: 'caveat', weights: [400, 700], subsets: [...L, 'cyrillic'], cap: 0.63, group: 'Hand' },
  { name: 'Permanent Marker', pkg: 'permanent-marker', weights: [400], subsets: ['latin'], cap: 0.75, group: 'Hand' },
  { name: 'JetBrains Mono', pkg: 'jetbrains-mono', weights: [400, 700], subsets: [...L, 'cyrillic', 'greek', 'vietnamese'], cap: 0.73, group: 'Mono' },
  { name: 'Press Start 2P', pkg: 'press-start-2p', weights: [400], subsets: [...L, 'cyrillic', 'greek'], cap: 1, group: 'Mono' },
];
const byName = new Map(FONTS.map((f) => [f.name, f]));
export const fontOf = (n?: string) => byName.get(n ?? 'Inter') ?? FONTS[0];
// Every weight is a family of its own: not all canvases pick the right file from a family with several weights.
export const faceName = (f: FontDef, subset: string, weight: number) => `OC ${f.name} ${subset} ${weight}`;
export const nearestWeight = (f: FontDef, w: number) => f.weights.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
export const faces = () => FONTS.flatMap((f) => f.subsets.flatMap((s) => f.weights.map((w) => ({
  family: faceName(f, s, w), weight: w, file: `${f.pkg}-${s}-${w}-normal.woff2`, pkg: f.pkg,
}))));
export function cssFont(name: string | undefined, weight: number, px: number): string {
  const f = fontOf(name), inter = FONTS[0], own = nearestWeight(f, weight), other = nearestWeight(inter, weight);
  const fam = [...f.subsets.map((s) => faceName(f, s, own)), ...(f === inter ? [] : inter.subsets.map((s) => faceName(inter, s, other)))];
  return `${own} ${px}px ${fam.map((x) => `"${x}"`).join(', ')}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
}
