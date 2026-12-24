import { memo, useEffect, useRef, useState } from 'react'
import { fadeAt } from '../../../shared/compose.ts'
import { durationOf, keyValue, sourceTime, speedOf } from '../../../shared/time.ts'
import type { Clip, MediaItem } from '../../../shared/types.ts'
import { peaksNow, peaksOf } from '../state/actions.ts'

// Small pictures and sound waves inside the clips of the timeline.

const images = new Map<string, { img: HTMLImageElement; ok: boolean; wait: Set<() => void> }>()
function picture(url: string, wake: () => void): HTMLImageElement | null {
  let e = images.get(url)
  if (!e) {
    const img = new Image()
    e = { img, ok: false, wait: new Set() }
    const x = e
    img.onload = () => { x.ok = true; for (const f of x.wait) f(); x.wait.clear() }
    img.onerror = () => { images.delete(url) }
    img.decoding = 'async'; img.src = url
    images.set(url, e)
    if (images.size > 3000) images.delete(images.keys().next().value as string)
  }
  if (!e.ok) e.wait.add(wake)
  return e.ok ? e.img : null
}
export const posterOf = (id: string) => `/api/media/${id}/poster`

/** Draws the part [x0, x1] (pixels from the start of the item) of its pictures and its sound. */
export const Strip = memo(function Strip({ item, m, pps, h, x0, x1, pic, wave, color }: { item: Clip; m: MediaItem; pps: number; h: number; x0: number; x1: number; pic: boolean; wave: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null), [n, wake] = useState(0), queued = useRef(0)
  const w = Math.max(1, Math.round(x1 - x0))
  useEffect(() => { if (wave && m.hasAudio && !peaksNow(m.id)) peaksOf(m.id).then(() => wake((v) => v + 1)) }, [m.id, m.hasAudio, m.prep?.audio, wave])
  useEffect(() => () => cancelAnimationFrame(queued.current), [])
  useEffect(() => {
    const c = ref.current as HTMLCanvasElement, d = Math.min(2, devicePixelRatio || 1)
    c.width = Math.round(w * d); c.height = Math.round(h * d)
    const g = c.getContext('2d') as CanvasRenderingContext2D
    g.scale(d, d)
    const again = () => { cancelAnimationFrame(queued.current); queued.current = requestAnimationFrame(() => wake((v) => v + 1)) }
    const dur = durationOf(item), curved = !!item.speedCurve?.length, k = speedOf(item) * (item.reverse ? -1 : 1)
    const src = (t: number) => (curved ? sourceTime(item, t) : (item.reverse ? item.out : item.in) + t * k)
    const ph = wave ? h - wave : h
    if (pic) {
      const ar = (m.width ?? 16) / (m.height ?? 9), tw = Math.max(18, Math.round(ph * ar))
      for (let i = Math.floor(x0 / tw); i * tw < x1; i++) {
        const t = Math.min(dur, Math.max(0, ((i + 0.5) * tw) / pps))
        const url = m.type === 'video' ? `/api/media/${m.id}/thumb/${Math.max(0, Math.min(Math.floor((m.duration ?? 0) / (m.thumbStep ?? 1)), Math.round(src(t) / (m.thumbStep ?? 1))))}` : posterOf(m.id)
        const img = picture(url, again) ?? (m.type === 'video' ? picture(posterOf(m.id), again) : null)
        if (img) g.drawImage(img, i * tw - x0, 0, tw, ph)
      }
    }
    if (wave && m.hasAudio) {
      const p = peaksNow(m.id)
      if (p?.length) {
        const mid = !pic, base = mid ? h / 2 : h, room = mid ? h / 2 - 2 : wave - 2
        const gain = 10 ** ((item.gain ?? 0) / 20)
        g.fillStyle = color
        const rows: number[] = []
        for (let x = 0; x < w; x++) {
          const t0 = (x0 + x) / pps, t1 = (x0 + x + 1) / pps
          let a = src(t0) * 100, b = src(t1) * 100
          if (a > b) [a, b] = [b, a]
          const i0 = Math.max(0, Math.floor(a)), i1 = Math.min(p.length / 2 - 1, Math.max(i0, Math.ceil(b) - 1))
          let pk = 0, r = 0
          const step = Math.max(1, Math.floor((i1 - i0) / 24))
          for (let i = i0; i <= i1; i += step) { if (p[i * 2] > pk) pk = p[i * 2]; if (p[i * 2 + 1] > r) r = p[i * 2 + 1] }
          const v = item.muted ? 0.25 : Math.max(0, keyValue(item.keys?.volume, t0, item.volume)) * gain * fadeAt(item, t0, dur), s = Math.sqrt(v)
          rows.push(Math.min(1, (r / 255) * s) * room, (pk / 255) ** 2 * v)
          const y = Math.min(1, (pk / 255) * s) * room
          g.globalAlpha = item.muted ? 0.25 : 0.5
          g.fillRect(x, base - y, 1, mid ? y * 2 : y)
        }
        for (let x = 0; x < w; x++) {
          const y = rows[x * 2]
          g.globalAlpha = item.muted ? 0.3 : 1
          g.fillRect(x, base - y, 1, mid ? Math.max(1, y * 2) : Math.max(1, y))
          if (rows[x * 2 + 1] > 1.02) { g.fillStyle = '#ff4d3d'; g.fillRect(x, mid ? 0 : base - room, 1, 2); g.fillStyle = color }
        }
      }
    }
    g.globalAlpha = 1
  }, [item, m, pps, h, x0, x1, w, pic, wave, color, n])
  return <canvas ref={ref} className="strip" style={{ left: x0, width: w, height: h }} />
})
