import { hash } from './anim.ts'
import { blurTo, type Scratch } from './fx.ts'
import { clamp, ease, lerp } from './time.ts'

export interface TransitionDef { id: string; name: string; group: string }
export const TRANSITIONS: TransitionDef[] = [
  { id: 'dissolve', name: 'Dissolve', group: 'Fades' }, { id: 'dipBlack', name: 'Dip to black', group: 'Fades' },
  { id: 'dipWhite', name: 'Dip to white', group: 'Fades' }, { id: 'blur', name: 'Blur', group: 'Fades' },
  { id: 'flash', name: 'Flash', group: 'Fades' }, { id: 'burn', name: 'Film burn', group: 'Fades' },
  { id: 'wipeLeft', name: 'Wipe left', group: 'Wipes' }, { id: 'wipeRight', name: 'Wipe right', group: 'Wipes' },
  { id: 'wipeUp', name: 'Wipe up', group: 'Wipes' }, { id: 'wipeDown', name: 'Wipe down', group: 'Wipes' },
  { id: 'circleOpen', name: 'Circle open', group: 'Wipes' }, { id: 'circleClose', name: 'Circle close', group: 'Wipes' },
  { id: 'clock', name: 'Clock', group: 'Wipes' }, { id: 'diamond', name: 'Diamond', group: 'Wipes' },
  { id: 'blinds', name: 'Blinds', group: 'Wipes' }, { id: 'doors', name: 'Doors', group: 'Wipes' },
  { id: 'pushLeft', name: 'Push left', group: 'Moves' }, { id: 'pushRight', name: 'Push right', group: 'Moves' },
  { id: 'pushUp', name: 'Push up', group: 'Moves' }, { id: 'pushDown', name: 'Push down', group: 'Moves' },
  { id: 'coverLeft', name: 'Cover', group: 'Moves' }, { id: 'uncover', name: 'Uncover', group: 'Moves' },
  { id: 'whipLeft', name: 'Whip left', group: 'Moves' }, { id: 'whipRight', name: 'Whip right', group: 'Moves' },
  { id: 'zoomIn', name: 'Zoom in', group: 'Moves' }, { id: 'zoomOut', name: 'Zoom out', group: 'Moves' },
  { id: 'spin', name: 'Spin', group: 'Moves' }, { id: 'glitch', name: 'Glitch', group: 'Moves' },
]

/** Draws the picture between `a` and `b`, both w × h and opaque, at p = 0..1. */
export function drawTransition(ctx: any, type: string, a: any, b: any, p: number, w: number, h: number, tmp: Scratch) {
  const u = h / 1080
  const full = (img: any, alpha = 1) => { ctx.globalAlpha = alpha; ctx.drawImage(img, 0, 0, w, h); ctx.globalAlpha = 1 }
  const fill = (color: string, alpha: number) => { if (alpha > 0) { ctx.globalAlpha = Math.min(1, alpha); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1 } }
  const e = ease(p, 'inOut')
  const clipB = (path: () => void) => { full(a); ctx.save(); ctx.beginPath(); path(); ctx.clip(); full(b); ctx.restore() }
  const softWipe = (x0: number, y0: number, x1: number, y1: number) => {
    // The edge travels from (x0, y0) to (x1, y1) and has a soft border.
    const s = 0.08, q = lerp(-s, 1, p)
    full(a)
    const m = tmp('trans', w, h)
    m.ctx.drawImage(b, 0, 0, w, h)
    const g = m.ctx.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(clamp(q, 0, 1), '#000'); g.addColorStop(clamp(q + s, 0, 1), q + s >= 1 && q >= 1 ? '#000' : `rgba(0,0,0,${q < 0 ? 0 : 0})`)
    m.ctx.save(); m.ctx.globalCompositeOperation = 'destination-in'; m.ctx.fillStyle = g; m.ctx.fillRect(0, 0, w, h); m.ctx.restore()
    ctx.drawImage(m.canvas, 0, 0)
  }
  const push = (dx: number, dy: number, q: number) => {
    ctx.drawImage(a, dx * q * w, dy * q * h, w, h)
    ctx.drawImage(b, dx * (q - 1) * w, dy * (q - 1) * h, w, h)
  }
  const about = (img: any, scale: number, rot: number, alpha: number) => {
    ctx.save(); ctx.globalAlpha = clamp(alpha, 0, 1); ctx.translate(w / 2, h / 2); ctx.rotate(rot); ctx.scale(scale, scale); ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore()
  }
  switch (type) {
    case 'dipBlack': case 'dipWhite': full(p < 0.5 ? a : b); fill(type === 'dipBlack' ? '#000' : '#fff', 1 - Math.abs(p * 2 - 1)); return
    case 'flash': full(p < 0.35 ? a : b); fill('#fff', p < 0.35 ? (p / 0.35) ** 2 : (1 - (p - 0.35) / 0.65) ** 2); return
    case 'blur': {
      const s = Math.sin(p * Math.PI) * 42 * u
      blurTo(ctx, a, w, h, s, true, tmp, 'trA'); ctx.globalAlpha = p; blurTo(ctx, b, w, h, s, true, tmp, 'trB'); ctx.globalAlpha = 1; return
    }
    case 'burn': {
      full(a); full(b, clamp((p - 0.3) / 0.4, 0, 1))
      ctx.save(); ctx.globalCompositeOperation = 'lighter'
      const k = Math.sin(p * Math.PI)
      for (let i = 0; i < 3; i++) {
        const x = w * lerp(-0.2, 1.2, p) + (i - 1) * w * 0.24, y = h * (0.3 + 0.25 * i), r = h * (0.75 + 0.22 * i)
        const g = ctx.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, `rgba(255,${205 - i * 40},${110 - i * 30},${k})`); g.addColorStop(0.45, `rgba(255,96,16,${k * 0.6})`); g.addColorStop(1, 'rgba(120,10,0,0)')
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
      }
      ctx.restore(); return
    }
    case 'wipeLeft': softWipe(w, 0, 0, 0); return
    case 'wipeRight': softWipe(0, 0, w, 0); return
    case 'wipeUp': softWipe(0, h, 0, 0); return
    case 'wipeDown': softWipe(0, 0, 0, h); return
    case 'circleOpen': clipB(() => ctx.arc(w / 2, h / 2, Math.hypot(w, h) / 2 * e + 0.01, 0, Math.PI * 2)); return
    case 'circleClose': {
      full(b); ctx.save(); ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.hypot(w, h) / 2 * (1 - e) + 0.01, 0, Math.PI * 2); ctx.clip(); full(a); ctx.restore(); return
    }
    case 'clock': clipB(() => { ctx.moveTo(w / 2, h / 2); ctx.arc(w / 2, h / 2, Math.hypot(w, h), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.0001, p)); ctx.closePath() }); return
    case 'diamond': clipB(() => { const r = (w + h) / 2 * e; ctx.moveTo(w / 2, h / 2 - r); ctx.lineTo(w / 2 + r, h / 2); ctx.lineTo(w / 2, h / 2 + r); ctx.lineTo(w / 2 - r, h / 2); ctx.closePath() }); return
    case 'blinds': clipB(() => { const n = 9, bw = w / n; for (let i = 0; i < n; i++) ctx.rect(i * bw, 0, bw * clamp(e * 1.6 - (i / n) * 0.6, 0, 1), h) }); return
    case 'doors': clipB(() => ctx.rect(w / 2 * (1 - e), 0, w * e, h)); return
    case 'pushLeft': push(-1, 0, e); return
    case 'pushRight': push(1, 0, e); return
    case 'pushUp': push(0, -1, e); return
    case 'pushDown': push(0, 1, e); return
    case 'coverLeft': ctx.drawImage(a, 0, 0, w, h); fill('#000', e * 0.4); ctx.drawImage(b, w * (1 - e), 0, w, h); return
    case 'uncover': ctx.drawImage(b, 0, 0, w, h); fill('#000', (1 - e) * 0.4); ctx.drawImage(a, -w * e, 0, w, h); return
    case 'whipLeft': case 'whipRight': {
      const d = type === 'whipLeft' ? -1 : 1, smear = Math.sin(e * Math.PI) * 0.09, n = 7
      for (let i = 0; i < n; i++) { ctx.globalAlpha = 1 / (i + 1); push(d, 0, e + (i / (n - 1) - 0.5) * smear) }
      // the ends of the smear leave the picture, so close them with the clip itself
      ctx.globalAlpha = 1; if (p <= 0.001) full(a); if (p >= 0.999) full(b); return
    }
    case 'zoomIn': full(b); about(b, lerp(0.72, 1, ease(p, 'out')), 0, 1); about(a, lerp(1, 2.4, ease(p, 'in')), 0, 1 - clamp((p - 0.25) / 0.5, 0, 1)); return
    case 'zoomOut': full(a); about(b, lerp(2.2, 1, ease(p, 'out')), 0, clamp((p - 0.15) / 0.5, 0, 1)); return
    case 'spin': {
      fill('#000', 1)
      if (p < 0.5) about(a, lerp(1, 1.7, ease(p * 2, 'in')), ease(p * 2, 'in') * 1.4, 1); else about(b, lerp(1.7, 1, ease(p * 2 - 1, 'out')), (ease(p * 2 - 1, 'out') - 1) * 1.4, 1)
      fill('#000', (1 - Math.abs(p * 2 - 1)) * 0.35); return
    }
    case 'glitch': {
      const f = Math.floor(p * 14), k = Math.sin(p * Math.PI)
      const img = hash(f * 3.3) * 0.5 + 0.5 < p ? b : a, other = img === a ? b : a
      full(p <= 0 ? a : p >= 1 ? b : img)
      for (let i = 0; i < 10; i++) {
        const y = Math.floor((hash(f * 7 + i) * 0.5 + 0.5) * h), hh = Math.min(h - y, Math.ceil(Math.abs(hash(f * 5 + i)) * 0.14 * h * k))
        if (hh > 0) ctx.drawImage(i % 3 ? img : other, 0, y, w, hh, hash(f + i * 9) * 0.22 * w * k, y, w, hh)
      }
      fill(hash(f) > 0 ? '#19f0ff' : '#ff2a6d', k * 0.1); return
    }
    default: full(a); full(b, p)
  }
}
