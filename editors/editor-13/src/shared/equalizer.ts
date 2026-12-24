// A cut, two shelves, a presence band, a high cut and optional narrow notches
// for mains hum. Both renderers use the same normalized coefficients.
export type Equalizer = {
  lowCut: number
  low: number
  mid: number
  high: number
  highCut: number
  hum: 0 | 50 | 60
  bypass?: boolean
}
export const flatEQ: Equalizer = { lowCut: 0, low: 0, mid: 0, high: 0, highCut: 0, hum: 0 }
export const presets: Record<string, Equalizer> = {
  Flat: flatEQ,
  'Voice clarity': { ...flatEQ, lowCut: 80, low: -1.5, mid: 3, high: 1.5 },
  'Warm narration': { ...flatEQ, lowCut: 65, low: 2, mid: 1.5, high: -2 },
  'Reduce rumble': { ...flatEQ, lowCut: 120, low: -3 },
  'Soften hiss': { ...flatEQ, highCut: 9000, high: -3 },
  Telephone: { ...flatEQ, lowCut: 350, low: -6, mid: 4, high: -4, highCut: 3200 },
  'Bass boost': { ...flatEQ, low: 5, mid: -1 },
  'Music under voice': { ...flatEQ, lowCut: 40, mid: -4, high: -1 },
}
// Parsed projects have distinct objects even for identical preset values.
export function sameEQ(a: Equalizer | undefined, b: Equalizer | undefined) {
  if (a === b) return true
  const left = a && !a.bypass ? a : flatEQ,
    right = b && !b.bypass ? b : flatEQ
  return (
    left.low === right.low &&
    left.mid === right.mid &&
    left.high === right.high &&
    left.hum === right.hum &&
    left.lowCut === right.lowCut &&
    left.highCut === right.highCut
  )
}
export function validEQ(q: Equalizer) {
  const within = (n: number, a: number, b: number) => Number.isFinite(n) && n >= a && n <= b
  return (
    !!q &&
    typeof q === 'object' &&
    !Array.isArray(q) &&
    (q.bypass === undefined || typeof q.bypass === 'boolean') &&
    (q.lowCut === 0 || within(q.lowCut, 20, 1000)) &&
    (q.highCut === 0 || within(q.highCut, 1000, 20000)) &&
    [q.low, q.mid, q.high].every(n => within(n, -12, 12)) &&
    [0, 50, 60].includes(q.hum)
  )
}
type Section = { b: number[]; a: number[] }
export function coefficients(eq: Equalizer | undefined, sampleRate = 48000): Section[] {
  if (!eq || eq.bypass) return []
  const sections: Section[] = []
  function add(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number) {
    sections.push({ b: [b0 / a0, b1 / a0, b2 / a0], a: [1, a1 / a0, a2 / a0] })
  }
  const angle = (hz: number) => Math.PI * 2 * Math.min(hz / sampleRate, 0.49)
  function cut(hz: number, highpass: boolean) {
    if (!hz) return
    const w = angle(hz),
      c = Math.cos(w),
      alpha = Math.sin(w) / Math.SQRT2
    const k = highpass ? (1 + c) / 2 : (1 - c) / 2
    add(k, highpass ? -2 * k : 2 * k, k, 1 + alpha, -2 * c, 1 - alpha)
  }
  function shelf(hz: number, db: number, high: boolean) {
    if (!db) return
    const w = angle(hz),
      c = Math.cos(w),
      a = 10 ** (db / 40)
    const x = a + 1,
      y = a - 1,
      z = Math.sqrt(2 * a) * Math.sin(w)
    if (high)
      add(
        a * (x + y * c + z),
        -2 * a * (y + x * c),
        a * (x + y * c - z),
        x - y * c + z,
        2 * (y - x * c),
        x - y * c - z,
      )
    else
      add(
        a * (x - y * c + z),
        2 * a * (y - x * c),
        a * (x - y * c - z),
        x + y * c + z,
        -2 * (y + x * c),
        x + y * c - z,
      )
  }
  cut(eq.lowCut, true)
  if (eq.hum)
    for (const hz of [eq.hum, eq.hum * 2]) {
      const w = angle(hz),
        b = -2 * Math.cos(w),
        alpha = Math.sin(w) / 36
      add(1, b, 1, 1 + alpha, b, 1 - alpha)
    }
  shelf(180, eq.low, false)
  if (eq.mid) {
    const w = angle(1800),
      a = 10 ** (eq.mid / 40),
      b = -2 * Math.cos(w),
      alpha = Math.sin(w) / 1.6
    add(1 + alpha * a, b, 1 - alpha * a, 1 + alpha / a, b, 1 - alpha / a)
  }
  shelf(6500, eq.high, true)
  cut(eq.highCut, false)
  return sections
}
export function responseDb(sections: Section[], hz: number, sampleRate = 48000) {
  const w = (Math.PI * 2 * hz) / sampleRate
  const c = Math.cos(w),
    s = Math.sin(w),
    c2 = Math.cos(2 * w),
    s2 = Math.sin(2 * w)
  const power = (v: number[]) => (v[0] + v[1] * c + v[2] * c2) ** 2 + (v[1] * s + v[2] * s2) ** 2
  return (
    10 *
    Math.log10(
      Math.max(
        1e-12,
        sections.reduce((g, v) => (g * power(v.b)) / power(v.a), 1),
      ),
    )
  )
}
