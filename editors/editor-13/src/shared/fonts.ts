export const fonts = [
  { id: 'inter', name: 'Inter', normal: 400, bold: 700, cap: 0.728 },
  { id: 'dm-sans', name: 'DM Sans', normal: 400, bold: 700, cap: 0.7 },
  { id: 'space-grotesk', name: 'Space Grotesk', normal: 400, bold: 700, cap: 0.7 },
  { id: 'playfair-display', name: 'Playfair Display', normal: 400, bold: 700, cap: 0.708 },
  { id: 'caveat', name: 'Caveat', normal: 400, bold: 700, cap: 0.697 },
  { id: 'ibm-plex-mono', name: 'IBM Plex Mono', normal: 400, bold: 700, cap: 0.698 },
  { id: 'bebas-neue', name: 'Bebas Neue', normal: 400, bold: 400, cap: 0.7 },
  { id: 'anton', name: 'Anton', normal: 400, bold: 400, cap: 0.86 },
  { id: 'archivo-black', name: 'Archivo Black', normal: 400, bold: 400, cap: 0.7 },
  { id: 'inter-black', name: 'Inter Black', normal: 900, bold: 900, cap: 0.728 },
]
export const fontFor = (id?: string) => fonts.find(f => f.id === id) ?? fonts[0]
export const family = (id?: string, bold = false) => {
  const f = fontFor(id)
  return 'Cutroom' + f.id.replaceAll('-', '') + (bold ? f.bold : f.normal)
}
const primaryFiles = fonts.flatMap(f =>
  [...new Set([f.normal, f.bold])].map(weight => ({
    subset: 'latin',
    id: f.id === 'inter-black' ? 'inter' : f.id,
    weight,
    alias: family(f.id, weight === f.bold),
  })),
)

// Explicit aliases avoid platform-specific CSS fallback choices. The browser
// and Skia use the same locally served faces for international subtitles.
const supplementary = [
  'latin-ext',
  'vietnamese',
  'cyrillic',
  'cyrillic-ext',
  'greek',
  'greek-ext',
  'arabic',
  'hebrew',
  'devanagari',
  'thai',
]
const extras = [400, 700].map(weight =>
  supplementary.map(subset => ({
    subset,
    weight,
    id: ['arabic', 'hebrew', 'devanagari', 'thai'].includes(subset) ? 'noto-sans-' + subset : 'inter',
    alias: 'CutroomSubset' + subset.replaceAll('-', '') + weight,
  })),
)
export const fontFiles = [...primaryFiles, ...extras.flat()]
const fallback = extras.map(list => list.map(f => '"' + f.alias + '"').join(','))
export function titleFamily(id: string | undefined, bold: boolean | undefined, text: string) {
  const font = '"' + family(id, bold) + '"'
  return /[^\x00-\xff]/u.test(text) ? font + ',' + fallback[bold ? 1 : 0] : font
}
