import { type Clip, clamp, endOf, rate, round } from './model'

export const languages = {
  auto: 'Detect automatically',
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
  da: 'Danish',
  fi: 'Finnish',
  sv: 'Swedish',
  no: 'Norwegian',
  pl: 'Polish',
  cs: 'Czech',
  ru: 'Russian',
  uk: 'Ukrainian',
  tr: 'Turkish',
  el: 'Greek',
  ar: 'Arabic',
  hi: 'Hindi',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  vi: 'Vietnamese',
  id: 'Indonesian',
  th: 'Thai',
} as const
export type Cue = { text: string; start: number; end: number }
export const maxSpeechWindow = 180

// The recognizer works at the original pitch and speed. Map each segment back
// into project seconds only after recognition, so it survives retiming.
export function placeCue(clip: Clip, offset: number, cue: Cue) {
  const time = (s: number) =>
    round(clamp(clip.start + (s + offset) / rate(clip), clip.start, endOf(clip)), 8)
  return { ...cue, start: time(cue.start), end: time(cue.end) }
}
export function wrapCaption(text: string, aspect: number) {
  const words = text.split(/\s+/)
  const limit = aspect < 0.75 ? 18 : aspect < 1.25 ? 26 : 38
  if (text.length <= limit) return text
  if (words.length === 1) return text
  // Balance both lines so a short final word doesn't sit alone.
  let best = 1,
    distance = Infinity
  for (let i = 1; i < words.length; i++) {
    const d = Math.abs(words.slice(0, i).join(' ').length - text.length / 2)
    if (d < distance) {
      distance = d
      best = i
    }
  }
  return words.slice(0, best).join(' ') + '\n' + words.slice(best).join(' ')
}

// Prefer the user's text caret. With no caret, use the word boundary nearest
// the playhead and fall back to a grapheme boundary for unspaced languages.
export function divideCue(cue: Cue, fps: number, playhead: number, caret?: number) {
  const length = cue.end - cue.start
  if (length < 2 / fps - 1e-7) return
  const interior = playhead - cue.start >= 1 / fps - 1e-7 && cue.end - playhead >= 1 / fps - 1e-7
  const aim = interior ? (playhead - cue.start) / length : 0.5
  const text = cue.text
  const valid = (at: number) => at > 0 && at < text.length
  let at = caret ?? 0
  if (!valid(at)) {
    let split = Array.from(text.matchAll(/\s+/gu), v => v.index!).filter(valid)
    if (!split.length)
      split = Array.from(
        new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text),
        v => v.index,
      ).filter(valid)
    const target = aim * text.length
    at = split.reduce(
      (prior, n) => (Math.abs(n - target) < Math.abs(prior - target) ? n : prior),
      -Infinity,
    )
  }
  if (!valid(at)) return
  const left = text.slice(0, at).trimEnd(),
    right = text.slice(at).trimStart()
  if (!left.trim() || !right.trim()) return
  const preferred = interior ? playhead : cue.start + (at / text.length) * length
  const time = clamp(Math.round(preferred * fps) / fps, cue.start + 1 / fps, cue.end - 1 / fps)
  return { left, right, time }
}
