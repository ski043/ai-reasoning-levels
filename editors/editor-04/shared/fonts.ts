export interface FontFamily { name: string; group: 'Sans' | 'Display' | 'Serif' | 'Script' | 'Mono' | 'Fun'; files: { weight: number; file: string }[] }

const f = (name: string, group: FontFamily['group'], file: string, weights: Record<string, number>): FontFamily => ({
  name, group, files: Object.entries(weights).map(([style, weight]) => ({ weight, file: `${file}-${style}.ttf` })),
})

/** Every font a title can use. The preview and the export load the same files. */
export const FONTS: FontFamily[] = [
  f('Inter', 'Sans', 'Inter', { Regular: 400, Bold: 700, Black: 900 }),
  f('Montserrat', 'Sans', 'Montserrat', { Regular: 400, Bold: 700, Black: 900 }),
  f('Poppins', 'Sans', 'Poppins', { Regular: 400, Bold: 700, Black: 900 }),
  f('Space Grotesk', 'Sans', 'SpaceGrotesk', { Regular: 400, Bold: 700 }),
  f('Oswald', 'Display', 'Oswald', { Regular: 400, Bold: 700 }),
  f('Archivo Black', 'Display', 'ArchivoBlack', { Regular: 400 }),
  f('Anton', 'Display', 'Anton', { Regular: 400 }),
  f('Bebas Neue', 'Display', 'BebasNeue', { Regular: 400 }),
  f('Righteous', 'Display', 'Righteous', { Regular: 400 }),
  f('Playfair Display', 'Serif', 'PlayfairDisplay', { Regular: 400, Bold: 700, Black: 900 }),
  f('DM Serif Display', 'Serif', 'DMSerifDisplay', { Regular: 400 }),
  f('Caveat', 'Script', 'Caveat', { Regular: 400, Bold: 700 }),
  f('Pacifico', 'Script', 'Pacifico', { Regular: 400 }),
  f('Permanent Marker', 'Script', 'PermanentMarker', { Regular: 400 }),
  f('JetBrains Mono', 'Mono', 'JetBrainsMono', { Regular: 400, Bold: 700 }),
  f('Special Elite', 'Mono', 'SpecialElite', { Regular: 400 }),
  f('Bangers', 'Fun', 'Bangers', { Regular: 400 }),
  f('Luckiest Guy', 'Fun', 'LuckiestGuy', { Regular: 400 }),
  f('Press Start 2P', 'Fun', 'PressStart2P', { Regular: 400 }),
]
export const DEFAULT_FONT = 'Inter'

/** Each weight is its own family, so no renderer has to guess or fake a weight. */
export function fontFace(name: string | undefined, weight: number | undefined): string {
  const fam = FONTS.find((x) => x.name === name) ?? FONTS[0]
  const w = weight ?? 700
  let best = fam.files[0]
  for (const x of fam.files) if (Math.abs(x.weight - w) < Math.abs(best.weight - w)) best = x
  return `K ${fam.name} ${best.weight}`
}
export const allFaces = () => FONTS.flatMap((x) => x.files.map((y) => ({ family: `K ${x.name} ${y.weight}`, file: y.file })))
