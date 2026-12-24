import { hexRgb, rgba } from './color.ts'
import { fontFace } from './fonts.ts'
import { backOut, clamp, ease } from './time.ts'
import type { Motion } from './anim.ts'
import type { TextStyle } from './types.ts'

// Text is laid out in a picture that is always 1080 units high, so lines break at the
// same place in a small preview and in a 4K export.
export const UNITS = 1080

export interface LineWord { text: string; x: number; w: number; index: number; from: number }
export interface Line { text: string; x: number; y: number; w: number; words: LineWord[] }
export interface TextLayout {
  lines: Line[]
  px: number
  cap: number
  font: string
  /** The box around the text, relative to its centre. */
  x0: number; y0: number; x1: number; y1: number
  spacing: number
  words: number
  letters: number
}

export type TextSpec = TextStyle & { size: number; color: string }
type Ctx = any

/** Font fallbacks for emoji and for scripts the bundled fonts do not have. */
const FALLBACK = `"Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", "Helvetica Neue", Arial, "Noto Sans", sans-serif`

// Some browsers cannot space letters in a canvas. There it is done letter by letter.
let canSpace: boolean | null = null
const spaces = (ctx: Ctx) => (canSpace ??= 'letterSpacing' in Object.getPrototypeOf(ctx) || typeof ctx.letterSpacing === 'string')
const wide = (ctx: Ctx, s: string): number => ctx.measureText(s).width + (canSpace ? 0 : letters(s).length * (ctx.kerfGap ?? 0))

export function setFont(ctx: Ctx, st: TextSpec, px: number) {
  ctx.font = `${px}px "${fontFace(st.font, st.weight)}", ${FALLBACK}`
  const gap = (st.letterSpacing ?? 0) * px
  if (spaces(ctx)) ctx.letterSpacing = `${gap}px`; else ctx.kerfGap = gap
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
/** What a person sees as single characters: a family emoji is one. */
const letters = (s: string): string[] => (/^[\x20-\x7f]*$/.test(s) ? [...s] : [...segments.segment(s)].map((x) => x.segment))

// Browsers and the server put emoji at different heights. So their real place is measured once,
// and then every emoji is put level with the middle of the capital letters.
const EMOJI = new RegExp('\\p{RGI_Emoji}', 'v')
let emojiMiddle = 0.35
let measured = false
export function measureEmoji(newCanvas: (w: number, h: number) => { ctx: Ctx }) {
  if (measured) return
  measured = true
  const { ctx } = newCanvas(140, 160)
  ctx.font = `100px ${FALLBACK}`; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#ffffff'
  ctx.fillText('😀', 10, 120)
  const d = ctx.getImageData(0, 0, 140, 160).data
  let top = -1, end = -1
  for (let y = 0; y < 160; y++) for (let x = 0; x < 140; x++) if (d[(y * 140 + x) * 4 + 3] > 60) { if (top < 0) top = y; end = y; break }
  if (top >= 0) emojiMiddle = (120 - (top + end + 1) / 2) / 100
}
/** Fills or outlines a text. Emoji have no outline. */
function glyphs(ctx: Ctx, text: string, x: number, y: number, px: number, cap: number, outline: boolean) {
  const one = (t: string, at: number, dy: number) => (outline ? ctx.strokeText(t, at, y + dy) : ctx.fillText(t, at, y + dy))
  const draw = canSpace || !ctx.kerfGap ? one : (t: string, at: number, dy: number) => { for (const c of letters(t)) { one(c, at, dy); at += wide(ctx, c) } }
  if (!EMOJI.test(text)) { draw(text, x, 0); return }
  let part = '', from = '', done = ''
  const plain = () => { if (part.trim()) draw(part, x + (from ? wide(ctx, from) : 0), 0); part = '' }
  for (const c of letters(text)) {
    if (EMOJI.test(c)) { plain(); if (!outline) draw(c, x + (done ? wide(ctx, done) : 0), emojiMiddle * px - cap / 2) } else { if (!part) from = done; part += c }
    done += c
  }
  plain()
}

export function layoutText(ctx: Ctx, st: TextSpec, raw: string, pictureWidth: number): TextLayout {
  const px = st.size * UNITS
  ctx.save()
  setFont(ctx, st, px)
  const cap = ctx.measureText('H').actualBoundingBoxAscent || px * 0.72
  const spacing = (st.letterSpacing ?? 0) * px
  const width = (s: string) => (s ? wide(ctx, s) - spacing : 0)
  const max = Math.max(px * 0.5, (st.width ?? 0.94) * pictureWidth)
  const text = st.upper ? raw.toLocaleUpperCase() : raw
  const rows: string[] = []
  for (const para of text.split('\n')) {
    if (width(para) <= max) { rows.push(para); continue }
    let row = ''
    for (const part of para.split(/(\s+)/)) {
      if (width((row + part).trimEnd()) <= max) { row += part; continue }
      if (row.trim()) { rows.push(row.trimEnd()); row = '' }
      let word = part.trimStart()
      while (word && width(word) > max) {
        const chars = letters(word)
        let n = chars.length - 1
        while (n > 1 && width(chars.slice(0, n).join('')) > max) n--
        rows.push(chars.slice(0, n).join(''))
        word = chars.slice(n).join('')
      }
      row = word
    }
    rows.push(row.trimEnd())
  }
  const lh = (st.lineHeight ?? 1.16) * px
  const total = cap + (rows.length - 1) * lh
  const align = st.align ?? 'center'
  const widths = rows.map(width)
  const block = Math.max(1, ...widths)
  let words = 0, count = 0
  const lines = rows.map((r, i): Line => {
    const w = widths[i]
    const x = align === 'left' ? -block / 2 : align === 'right' ? block / 2 - w : -w / 2
    const list: LineWord[] = []
    const re = /\S+/g
    for (let m = re.exec(r); m; m = re.exec(r)) {
      const before = m.index ? wide(ctx, r.slice(0, m.index)) : 0
      list.push({ text: m[0], x: x + before, w: width(m[0]), index: words++, from: count + letters(r.slice(0, m.index)).length })
    }
    count += letters(r).length
    return { text: r, x, y: -total / 2 + cap + i * lh, w, words: list }
  })
  ctx.restore()
  return { lines, px, cap, font: '', x0: -block / 2, x1: block / 2, y0: -total / 2, y1: total / 2, spacing, words, letters: count }
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  if (r <= 0.01) { ctx.rect(x, y, w, h); return }
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
export { roundRect }

const LEAN = 0.2

export interface WordPaint { active: number; spoken: number; activeColor: string; mode: string }

/**
 * Draws laid out text around (0, 0). `k` is how many real pixels one unit is: shadows are
 * not scaled by the canvas, so they need it.
 */
export function paintText(ctx: Ctx, st: TextSpec, lay: TextLayout, k: number, m: Motion | null, words?: WordPaint) {
  const { px, cap } = lay
  const pad = (st.bgPad ?? 0.35) * px
  if (st.bgColor && (st.bgOpacity ?? 1) > 0) {
    ctx.fillStyle = rgba(st.bgColor, st.bgOpacity ?? 1)
    const grow = m?.unit ? (m.out ? 1 : 1) * clamp(m.p * 3, 0, 1) : 1
    if (grow > 0) {
      const rects = st.bgMode === 'line'
        ? lay.lines.filter((l) => l.text.trim()).map((l) => [l.x - pad, l.y - cap - pad * 0.62, l.w + pad * 2, cap + pad * 1.24])
        : [[lay.x0 - pad, lay.y0 - pad * 0.8, lay.x1 - lay.x0 + pad * 2, lay.y1 - lay.y0 + pad * 1.6]]
      for (const [x, y, w, h] of rects) { roundRect(ctx, x, y, w * grow, h, (st.bgRadius ?? 0.12) * px); ctx.fill() }
    }
  }
  setFont(ctx, st, px)
  ctx.lineJoin = 'round'
  ctx.miterLimit = 2

  let fill: any = st.color
  if (st.color2) {
    fill = ctx.createLinearGradient(0, lay.y0, 0, lay.y1)
    fill.addColorStop(0, st.color); fill.addColorStop(1, st.color2)
  }
  const shadowOn = (st.shadowOpacity ?? 0) > 0
  const clearShadow = () => { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0 }
  const sw = (st.strokeWidth ?? 0) * px

  const run = (text: string, x: number, y: number, color: any, scale = k) => {
    if (!text) return
    ctx.save()
    if (st.italic) { ctx.transform(1, 0, -LEAN, 1, LEAN * y, 0) }
    if (st.glow) {
      ctx.fillStyle = color
      ctx.shadowColor = typeof color === 'string' ? color : st.color
      for (const r of [0.55, 0.25]) { ctx.shadowBlur = r * st.glow * px * scale; glyphs(ctx, text, x, y, px, cap, false) }
    }
    if (shadowOn) {
      ctx.shadowColor = rgba(st.shadowColor ?? '#000000', st.shadowOpacity ?? 0)
      ctx.shadowBlur = (st.shadowBlur ?? 0.12) * px * scale
      ctx.shadowOffsetX = (st.shadowX ?? 0) * px * scale
      ctx.shadowOffsetY = (st.shadowY ?? 0.04) * px * scale
    }
    if (sw > 0) { ctx.strokeStyle = st.strokeColor ?? '#000000'; ctx.lineWidth = sw * 2; glyphs(ctx, text, x, y, px, cap, true); if (!EMOJI.test(text)) clearShadow() }
    ctx.fillStyle = color
    glyphs(ctx, text, x, y, px, cap, false)
    ctx.restore()
  }

  if (words) {
    for (const line of lay.lines) for (const w of line.words) {
      const on = w.index === words.active
      if (words.mode === 'reveal' && w.index > words.spoken) continue
      if (words.mode === 'word' && !on) continue
      if (words.mode === 'box' && on) {
        ctx.fillStyle = words.activeColor
        roundRect(ctx, w.x - 0.16 * px, line.y - cap - 0.17 * px, w.w + 0.32 * px, cap + 0.34 * px, 0.14 * px)
        ctx.fill()
      }
      const [r, g, b] = hexRgb(words.activeColor)
      const onBox = 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#ffffff'
      run(w.text, w.x, line.y, on && words.mode !== 'reveal' ? (words.mode === 'box' ? onBox : words.activeColor) : fill)
    }
    return
  }

  if (!m?.unit) { for (const l of lay.lines) run(l.text, l.x, l.y, fill); return }

  const spread = (i: number, n: number, share: number) => {
    // each unit takes `share` of the time, and they start one after another
    const at = n > 1 ? (i / (n - 1)) * (1 - share) : 0
    return clamp((m.p - at) / share, 0, 1)
  }
  const one = (text: string, x: number, y: number, w: number, p: number) => {
    if (p <= 0) return
    const kind = m.unitKind
    if (kind === 'typewriter') { run(text, x, y, fill); return }
    ctx.save()
    const e = ease(p, 'out')
    ctx.globalAlpha *= clamp(p * 1.8, 0, 1)
    if (kind === 'letterPop' || kind === 'wordPop') {
      const s = Math.max(0.01, backOut(p, 2))
      ctx.translate(x + w / 2, y - cap / 2); ctx.scale(s, s); ctx.translate(-(x + w / 2), -(y - cap / 2))
      run(text, x, y, fill, k * s)
    } else {
      run(text, x, y + (m.out ? -1 : 1) * 0.55 * px * (1 - e), fill)
    }
    ctx.restore()
  }
  if (m.unit === 'word') {
    for (const l of lay.lines) for (const w of l.words) one(w.text, w.x, l.y, w.w, spread(w.index, lay.words, Math.max(0.3, 1.6 / Math.max(1, lay.words))))
    return
  }
  let i = 0
  const type = m.unitKind === 'typewriter'
  const shown = m.p * lay.letters
  for (const l of lay.lines) {
    const chars = letters(l.text)
    let before = ''
    for (const c of chars) {
      const p = type ? (i < shown ? 1 : 0) : spread(i, lay.letters, 0.35)
      if (c.trim() && p > 0) {
        const x = l.x + (before ? wide(ctx, before) : 0)
        one(c, x, l.y, wide(ctx, c), p)
      }
      before += c; i++
    }
  }
}
