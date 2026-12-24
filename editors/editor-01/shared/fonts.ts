/** Fonts shipped in assets/fonts. Every weight is registered under its own family
 *  name, so the browser and the server always pick the same file. */
export const FONTS: { id: string; label: string; weights: number[] }[] = [
  { id: 'Inter', label: 'Inter', weights: [400, 700, 900] },
  { id: 'Montserrat', label: 'Montserrat', weights: [400, 700, 900] },
  { id: 'Poppins', label: 'Poppins', weights: [400, 700] },
  { id: 'SpaceGrotesk', label: 'Space Grotesk', weights: [400, 700] },
  { id: 'ArchivoBlack', label: 'Archivo Black', weights: [400] },
  { id: 'Anton', label: 'Anton', weights: [400] },
  { id: 'BebasNeue', label: 'Bebas Neue', weights: [400] },
  { id: 'Oswald', label: 'Oswald', weights: [400, 700] },
  { id: 'TitanOne', label: 'Titan One', weights: [400] },
  { id: 'Bangers', label: 'Bangers', weights: [400] },
  { id: 'PlayfairDisplay', label: 'Playfair Display', weights: [400, 700] },
  { id: 'DMSerifDisplay', label: 'DM Serif Display', weights: [400] },
  { id: 'Pacifico', label: 'Pacifico', weights: [400] },
  { id: 'Caveat', label: 'Caveat', weights: [400, 700] },
  { id: 'JetBrainsMono', label: 'JetBrains Mono', weights: [400, 700] },
];
export const familyName = (id: string, weight: number) => `OC ${id} ${weight}`;
export const EMOJI_FAMILY = 'OC Emoji';
export function resolveFont(id?: string, weight?: number): { id: string; weight: number } {
  const f = FONTS.find((x) => x.id === id) || FONTS[0];
  const w = typeof weight === 'number' ? weight : 700;
  return { id: f.id, weight: f.weights.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a)) };
}
export function fontCss(px: number, id?: string, weight?: number, italic?: boolean) {
  const f = resolveFont(id, weight);
  return `${italic ? 'italic ' : ''}${px}px "${familyName(f.id, f.weight)}", "${EMOJI_FAMILY}", sans-serif`;
}
