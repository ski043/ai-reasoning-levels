import type { Caption, CaptionWord } from '../../../shared/types.ts'
import { uid } from './ops.ts'

export interface SpokenWord { t: number; d: number; w: string }

/** Groups spoken words into captions that are easy to read. */
export function toCaptions(words: SpokenWord[], o: { words: number; chars: number; gap: number }): Caption[] {
  const out: Caption[] = []
  let cur: SpokenWord[] = []
  const flush = () => {
    if (!cur.length) return
    const start = cur[0].t, end = Math.max(cur[cur.length - 1].t + cur[cur.length - 1].d, start + 0.25)
    out.push({ id: uid(), start, end, text: cur.map((w) => w.w).join(' '), words: cur.map((w): CaptionWord => ({ t: w.t - start, d: w.d, w: w.w })) })
    cur = []
  }
  for (const w of words) {
    const last = cur[cur.length - 1]
    if (last && (cur.length >= o.words || cur.reduce((n, x) => n + x.w.length + 1, 0) + w.w.length > o.chars || w.t - (last.t + last.d) > o.gap || (/[.!?…]$/.test(last.w) && cur.length > 1))) flush()
    cur.push(w)
  }
  flush()
  // Small gaps between captions only flicker. Let the first one stay until the next one comes.
  for (let i = 0; i < out.length; i++) { const next = out[i + 1]; if (next) { if (next.start - out[i].end < 0.6) out[i].end = next.start; if (out[i].end > next.start) out[i].end = next.start } else out[i].end += 0.4 }
  return out.filter((c) => c.end - c.start > 0.04)
}

const time = (s: string) => { const p = s.trim().replace(',', '.').split(':').map(Number); return p.reduce((a, x) => a * 60 + x, 0) }
/** Reads SRT and WebVTT. */
export function parseSubtitles(text: string): Caption[] {
  const out: Caption[] = []
  for (const block of text.replace(/\r/g, '').replace(/^\ufeff/, '').split(/\n{2,}/)) {
    const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->'))
    if (i < 0) continue
    const [a, b] = lines[i].split('-->'), start = time(a), end = time(b.trim().split(/\s+/)[0])
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && body) out.push({ id: uid(), start, end, text: body })
  }
  out.sort((x, y) => x.start - y.start)
  for (let i = 0; i + 1 < out.length; i++) if (out[i].end > out[i + 1].start) out[i].end = out[i + 1].start
  return out.filter((c) => c.end - c.start > 0.02)
}
const stamp = (t: number, sep: string) => { const ms = Math.max(0, Math.round(t * 1000)), p = (n: number, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}` }
export const toSrt = (l: Caption[]) => l.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n')
export const toVtt = (l: Caption[]) => `WEBVTT\n\n${l.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`
/** Chapter list as YouTube reads it. */
export const chapterText = (l: { time: number; label: string }[]) => { const long = l.some((c) => c.time >= 3600); return l.map((c) => { const s = Math.floor(c.time), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = (n: number) => String(n).padStart(2, '0'); return `${long ? `${h}:${p(m)}` : m}:${p(s % 60)} ${c.label || 'Chapter'}` }).join('\n') }
/** Shares the words out again after the text of a caption was edited. */
export function retext(c: Caption, text: string): Caption {
  const parts = text.split(/\s+/).filter(Boolean)
  if (c.words && c.words.length === parts.length) return { ...c, text, words: c.words.map((w, i) => ({ ...w, w: parts[i] })) }
  const { words, ...r } = c
  void words
  return { ...r, text }
}
