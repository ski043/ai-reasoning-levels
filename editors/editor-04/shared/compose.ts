import { isResting, motionAt, type Motion } from './anim.ts'
import { colorCube, keyPoint, hexRgb, rgba, type Cube } from './color.ts'
import { applyFx, blurTo, type Pixels, type PixelSpec, type Scratch } from './fx.ts'
import { heartPath, isStroke, shapePath, starPath } from './shapes.ts'
import { measureEmoji, layoutText, paintText, roundRect, UNITS, type TextLayout, type TextSpec, type WordPaint } from './text.ts'
import { clamp, durationOf, EPS, endOf, keyValue, lerp, sourceTime, transitionWindow } from './time.ts'
import { drawTransition } from './transitions.ts'
import type { Caption, CaptionStyle, Clip, Effect, Mask, Overlay, Project, Shape, Title, Visual } from './types.ts'

// One renderer for the preview (browser canvas) and the export (Skia on the server).

export interface Frame { img: any; w: number; h: number; opaque: boolean }

export interface Env {
  newCanvas(w: number, h: number): { canvas: any; ctx: any }
  /** The picture of an item. `slot` tells apart two uses of one clip at the same time. */
  frame(item: Clip, srcTime: number, slot: string): Frame | null
  pixels: Pixels
  lut(id: string): Cube | null
  /** Put unrotated pictures on whole pixels (export). */
  snap: boolean
}

type Ctx = any

export function makeScratch(newCanvas: Env['newCanvas']): Scratch {
  const all = new Map<string, { canvas: any; ctx: any }>()
  return (name, w, h, keep) => {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h))
    let c = all.get(name)
    if (!c) { c = newCanvas(w, h); all.set(name, c) } else if (c.canvas.width !== w || c.canvas.height !== h) { c.canvas.width = w; c.canvas.height = h } else if (!keep) {
      c.ctx.setTransform(1, 0, 0, 1, 0, 0); c.ctx.globalAlpha = 1; c.ctx.globalCompositeOperation = 'source-over'; c.ctx.clearRect(0, 0, w, h)
    }
    return c
  }
}

/** 0..1 for the fades at both ends of a clip. */
export function fadeAt(c: { fadeIn: number; fadeOut: number }, t: number, dur: number): number {
  let g = 1
  if (c.fadeIn > 0 && t < c.fadeIn) g = Math.min(g, clamp(t / c.fadeIn, 0, 1))
  if (c.fadeOut > 0 && t > dur - c.fadeOut) g = Math.min(g, clamp((dur - t) / c.fadeOut, 0, 1))
  return g
}

export interface Placement { x: number; y: number; scale: number; rotation: number; opacity: number }
export function placementAt(v: { x?: number; y?: number; scale?: number; rotation?: number; opacity?: number; keys?: any }, t: number): Placement {
  const k = v.keys
  return {
    x: keyValue(k?.x, t, v.x ?? 0.5), y: keyValue(k?.y, t, v.y ?? 0.5), scale: keyValue(k?.scale, t, v.scale ?? 1),
    rotation: keyValue(k?.rotation, t, v.rotation ?? 0), opacity: keyValue(k?.opacity, t, v.opacity ?? 1),
  }
}

/** Size of the picture of a clip before its own scale, in a W × H frame. */
export function fittedSize(v: Visual, w: number, h: number, W: number, H: number): [number, number] {
  const c = v.crop
  const cw = w * Math.max(0.01, 1 - (c ? c.l + c.r : 0)), ch = h * Math.max(0.01, 1 - (c ? c.t + c.b : 0))
  if (v.fit === 'stretch') return [W, H]
  const s = v.fit === 'fill' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch)
  return [cw * s, ch * s]
}

export function maskPath(ctx: Ctx, m: Mask, w: number, h: number) {
  const mw = m.w * w, mh = m.h * h
  if (m.shape === 'ellipse') { ctx.beginPath(); ctx.ellipse(0, 0, mw / 2, mh / 2, 0, 0, Math.PI * 2) } else if (m.shape === 'heart') heartPath(ctx, mw, mh)
  else if (m.shape === 'star') starPath(ctx, mw, mh, 5, 0.45)
  else { ctx.beginPath(); ctx.rect(-mw / 2, -mh / 2, mw, mh) }
}

const chromaSpec = (c: NonNullable<Visual['chroma']>): PixelSpec['key'] => {
  const [u, v] = keyPoint(c.color), [r, g, b] = hexRgb(c.color)
  return { u, v, similarity: 0.02 + c.similarity * 0.4, smoothness: 0.01 + c.smoothness * 0.25, spill: c.spill, channel: g >= r && g >= b ? 1 : b >= r ? 2 : 0 }
}

export class Composer {
  tmp: Scratch
  env: Env
  private layouts = new WeakMap<object, { width: number; lay: TextLayout }>()
  private rasters = new Map<string, { of: object; canvas: any; x: number; y: number }>()
  private measure: Ctx
  constructor(env: Env) {
    this.env = env
    this.tmp = makeScratch(env.newCanvas)
    this.measure = env.newCanvas(8, 8).ctx
    measureEmoji(env.newCanvas)
  }
  /** Forget text sizes, for example after a font has loaded. */
  reset() { this.layouts = new WeakMap(); this.rasters.clear() }

  layoutOf(item: object, st: TextSpec, text: string, width: number): TextLayout {
    const hit = this.layouts.get(item)
    if (hit && hit.width === width) return hit.lay
    const lay = layoutText(this.measure, st, text, width)
    this.layouts.set(item, { width, lay })
    return lay
  }

  render(ctx: Ctx, W: number, H: number, p: Project, t: number, only?: { skipTitle?: string }) {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.filter = 'none'
    const bg = p.background ?? '#000000'
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    const tr = p.tracks ?? {}
    if (!tr.main?.hidden) this.mainTrack(ctx, W, H, p, t, bg)

    // Everything above the main track, lowest lane first.
    type Entry = { lane: number; order: number; draw: () => void }
    const list: Entry[] = []
    const on = (x: { start: number; off?: boolean }, end: number, lane: number) => !x.off && t >= x.start - EPS && t < end - EPS && !tr[`v${lane}`]?.hidden
    let order = 0
    for (const o of p.overlays ?? []) if (on(o, endOf(o), o.track)) list.push({ lane: o.track, order: order++, draw: () => this.overlay(ctx, W, H, p, o, t) })
    for (const e of p.effects ?? []) if (on(e, e.end, e.track)) list.push({ lane: e.track, order: order++, draw: () => this.effect(ctx, W, H, p, e, t) })
    for (const s of p.shapes ?? []) if (on(s, s.end, s.track)) list.push({ lane: s.track, order: order++, draw: () => this.shape(ctx, W, H, s, t) })
    for (const s of p.titles) if (on(s, s.end, s.track ?? 10_000) && s.id !== only?.skipTitle) list.push({ lane: s.track ?? 10_000, order: order++, draw: () => this.title(ctx, W, H, s, t) })
    list.sort((a, b) => a.lane - b.lane || a.order - b.order)
    for (const e of list) { ctx.save(); e.draw(); ctx.restore() }

    if (p.captions && !p.captions.hidden && !tr.captions?.hidden) {
      const c = p.captions.items.find((x) => t >= x.start - EPS && t < x.end - EPS)
      if (c) this.caption(ctx, W, H, c, p.captions.style, t)
    }
  }

  private mainTrack(ctx: Ctx, W: number, H: number, p: Project, t: number, bg: string) {
    const clips = p.clips
    const one = (target: Ctx, c: Clip, slot: string) => {
      if (c.off) return
      const dur = durationOf(c), local = t - c.start
      target.save()
      this.picture(target, W, H, c, local, dur, this.env.frame(c, sourceTime(c, local), slot), p.fps, 1)
      target.restore()
      const g = fadeAt(c, clamp(local, 0, dur), dur)
      if (g < 1) { target.fillStyle = rgba('#000000', 1 - g); target.fillRect(0, 0, W, H) }
    }
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i]
      const w = c.off ? null : transitionWindow(clips, i)
      if (w && t >= w.from - EPS && t < w.to - EPS) {
        const a = this.tmp('main:a', W, H), b = this.tmp('main:b', W, H)
        a.ctx.fillStyle = bg; a.ctx.fillRect(0, 0, W, H)
        b.ctx.fillStyle = bg; b.ctx.fillRect(0, 0, W, H)
        if (w.prev) one(a.ctx, w.prev, 'out')
        one(b.ctx, c, 'in')
        drawTransition(ctx, w.type, a.canvas, b.canvas, clamp((t - w.from) / (w.to - w.from), 0, 1), W, H, this.tmp)
        return
      }
    }
    for (const c of clips) if (t >= c.start - EPS && t < endOf(c) - EPS) { one(ctx, c, 'main'); return }
  }

  private overlay(ctx: Ctx, W: number, H: number, p: Project, o: Overlay, t: number) {
    const dur = durationOf(o), local = t - o.start
    this.picture(ctx, W, H, o, local, dur, this.env.frame(o, sourceTime(o, local), 'over'), p.fps, fadeAt(o, local, dur))
  }

  /** Draws a video frame or an image with everything the inspector can do to it. */
  private picture(ctx: Ctx, W: number, H: number, v: Clip, t: number, dur: number, f: Frame | null, fps: number, fade: number) {
    if (!f) return
    const u = H / UNITS
    const pl = placementAt(v, t)
    const m = motionAt(v, clamp(t, 0, dur), dur, W / H)
    const alpha = clamp(pl.opacity * m.alpha * fade, 0, 1)
    if (alpha <= 0) return
    const crop = v.crop
    const sx = f.w * (crop?.l ?? 0), sy = f.h * (crop?.t ?? 0)
    const sw = f.w * Math.max(0.01, 1 - (crop ? crop.l + crop.r : 0)), sh = f.h * Math.max(0.01, 1 - (crop ? crop.t + crop.b : 0))
    const [bw, bh] = fittedSize(v, f.w, f.h, W, H)
    const scale = pl.scale * m.scale
    if (scale <= 0) return
    let dw = bw * scale, dh = bh * scale
    let cx = pl.x * W + m.dx * H, cy = pl.y * H + m.dy * H
    const rot = ((pl.rotation + m.rot) * Math.PI) / 180

    const cube = colorCube(v.grade, v.look, this.env.lut)
    const fx = (v.fx ?? []).filter((x) => x.amount > 0)
    const mblur = m.blur * H

    if (v.backdrop === 'color') { ctx.globalAlpha = alpha; ctx.fillStyle = v.backdropColor ?? '#1c1c1c'; ctx.fillRect(0, 0, W, H) } else if (v.backdrop === 'blur' && f.opaque) {
      const k = Math.max(W / f.w, H / f.h) * 1.08, small = this.tmp('back', Math.max(8, W / 4), Math.max(8, H / 4))
      const q = small.canvas.width / W
      small.ctx.imageSmoothingQuality = 'medium'
      small.ctx.drawImage(f.img, small.canvas.width / 2 - f.w * k * q / 2, small.canvas.height / 2 - f.h * k * q / 2, f.w * k * q, f.h * k * q)
      let back = small.canvas
      if (cube) back = this.env.pixels(back, small.canvas.width, small.canvas.height, { cube })
      ctx.globalAlpha = alpha
      const b2 = this.tmp('back2', small.canvas.width, small.canvas.height)
      blurTo(b2.ctx, back, small.canvas.width, small.canvas.height, 34 * u * q, true, this.tmp, 'backblur')
      ctx.imageSmoothingQuality = 'medium'
      ctx.drawImage(b2.canvas, 0, 0, W, H)
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, 0, W, H)
    }

    let img = f.img, ix = sx, iy = sy, iw = sw, ih = sh
    const work = cube || v.chroma || fx.length || v.mask || mblur > 0.3
    if (work) {
      // A copy as large as it will be seen, but never larger than the file.
      const k = Math.min(1, dw / sw, dh / sh, (W * 1.5) / sw)
      const ww = Math.max(2, Math.round(sw * k)), wh = Math.max(2, Math.round(sh * k))
      let c = this.tmp('work', ww, wh)
      c.ctx.imageSmoothingEnabled = true
      c.ctx.imageSmoothingQuality = 'medium'
      c.ctx.drawImage(f.img, sx, sy, sw, sh, 0, 0, ww, wh)
      if (cube || v.chroma) {
        const out = this.env.pixels(c.canvas, ww, wh, { cube, key: v.chroma ? chromaSpec(v.chroma) : null })
        c.ctx.clearRect(0, 0, ww, wh); c.ctx.drawImage(out, 0, 0)
      }
      const opaque = f.opaque && !v.chroma
      const wu = u * (wh / dh)                     // one unit inside the copy
      for (const x of fx) applyFx(x.type, x.amount, c, ww, wh, wu, t, fps, opaque, this.tmp, this.env.pixels)
      if (mblur > 0.3) {
        const s = this.tmp('mblur', ww, wh); s.ctx.drawImage(c.canvas, 0, 0)
        c.ctx.clearRect(0, 0, ww, wh); blurTo(c.ctx, s.canvas, ww, wh, mblur * (wh / dh), opaque, this.tmp)
      }
      if (v.mask) this.mask(c, v.mask, ww, wh)
      img = c.canvas; ix = 0; iy = 0; iw = ww; ih = wh
    }

    if (this.env.snap && rot === 0 && !v.animIn && !v.animOut && !v.animLoop && !v.keys) {
      const l = Math.round(cx - dw / 2), tp = Math.round(cy - dh / 2)
      dw = Math.max(1, Math.round(cx + dw / 2) - l); dh = Math.max(1, Math.round(cy + dh / 2) - tp)
      cx = l + dw / 2; cy = tp + dh / 2
    }

    ctx.globalAlpha = alpha
    if (v.blend && v.blend !== 'normal') ctx.globalCompositeOperation = v.blend
    ctx.imageSmoothingEnabled = true
    // Close to its own size the plain filter is exact, and much faster.
    const ratio = dw / iw
    ctx.imageSmoothingQuality = ratio < 0.6 ? 'medium' : ratio > 1.8 ? 'high' : 'low'
    ctx.translate(cx, cy)
    if (rot) ctx.rotate(rot)
    if (m.wipe < 1) { ctx.beginPath(); ctx.rect(-dw / 2, -dh / 2, dw * m.wipe, dh); ctx.clip() }
    const r = (v.radius ?? 0) * Math.min(dw, dh) / 2
    const bwid = (v.borderWidth ?? 0) * H
    if (v.shadow) {
      ctx.save()
      ctx.shadowColor = `rgba(0,0,0,${0.75 * v.shadow})`; ctx.shadowBlur = 0.05 * H; ctx.shadowOffsetY = 0.012 * H
      if (f.opaque && !v.mask && !v.chroma) { ctx.fillStyle = '#000'; roundRect(ctx, -dw / 2 + 1, -dh / 2 + 1, dw - 2, dh - 2, r); ctx.fill() } else ctx.drawImage(img, ix, iy, iw, ih, -dw / 2, -dh / 2, dw, dh)
      ctx.restore()
    }
    ctx.save()
    if (r > 0) { roundRect(ctx, -dw / 2, -dh / 2, dw, dh, r); ctx.clip() }
    if (v.flipX || v.flipY) ctx.scale(v.flipX ? -1 : 1, v.flipY ? -1 : 1)
    ctx.drawImage(img, ix, iy, iw, ih, -dw / 2, -dh / 2, dw, dh)
    ctx.restore()
    if (bwid > 0) {
      ctx.lineWidth = bwid; ctx.lineJoin = 'round'; ctx.strokeStyle = v.borderColor ?? '#ffffff'
      if (v.mask && v.mask.shape !== 'linear' && !v.mask.invert) {
        ctx.translate((v.mask.x - 0.5) * dw, (v.mask.y - 0.5) * dh); ctx.rotate(((v.mask.rotation ?? 0) * Math.PI) / 180); maskPath(ctx, v.mask, dw, dh)
      } else roundRect(ctx, -dw / 2 + bwid / 2, -dh / 2 + bwid / 2, dw - bwid, dh - bwid, Math.max(0, r - bwid / 2))
      ctx.stroke()
    }
  }

  private mask(c: { canvas: any; ctx: any }, m: Mask, w: number, h: number) {
    const k = this.tmp('mask', w, h)
    const feather = m.feather * 0.25 * Math.min(w, h)
    const s = k.ctx
    s.save()
    if (m.shape === 'linear') {
      // Keeps everything on one side of a line.
      const a = ((m.rotation ?? 0) * Math.PI) / 180, nx = -Math.sin(a), ny = Math.cos(a), f = Math.max(0.5, feather * 2)
      const g = s.createLinearGradient(m.x * w - nx * f, m.y * h - ny * f, m.x * w + nx * f, m.y * h + ny * f)
      g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); s.fillStyle = g; s.fillRect(0, 0, w, h)
    } else {
      s.translate(m.x * w, m.y * h); s.rotate(((m.rotation ?? 0) * Math.PI) / 180); s.fillStyle = '#000'; maskPath(s, m, w, h); s.fill()
    }
    s.restore()
    let img = k.canvas
    if (feather > 0.5 && m.shape !== 'linear') { const b = this.tmp('maskSoft', w, h); blurTo(b.ctx, k.canvas, w, h, feather, false, this.tmp, 'maskblur'); img = b.canvas }
    c.ctx.save(); c.ctx.globalCompositeOperation = m.invert ? 'destination-out' : 'destination-in'; c.ctx.drawImage(img, 0, 0); c.ctx.restore()
  }

  private effect(ctx: Ctx, W: number, H: number, p: Project, e: Effect, t: number) {
    const local = t - e.start, dur = e.end - e.start
    const a = clamp((e.opacity ?? 1) * fadeAt({ fadeIn: e.fadeIn ?? 0, fadeOut: e.fadeOut ?? 0 }, local, dur), 0, 1)
    if (a <= 0) return
    const c = this.tmp('adjust', W, H)
    c.ctx.drawImage(ctx.canvas, 0, 0, W, H)
    const cube = colorCube(e.grade, e.look, this.env.lut)
    if (cube) { const out = this.env.pixels(c.canvas, W, H, { cube }); c.ctx.clearRect(0, 0, W, H); c.ctx.drawImage(out, 0, 0) }
    for (const x of e.fx ?? []) applyFx(x.type, x.amount, c, W, H, H / UNITS, local, p.fps, true, this.tmp, this.env.pixels)
    ctx.globalAlpha = a
    ctx.drawImage(c.canvas, 0, 0)
  }

  private place(ctx: Ctx, W: number, H: number, pl: Placement, m: Motion) {
    ctx.translate(pl.x * W + m.dx * H, pl.y * H + m.dy * H)
    const rot = pl.rotation + m.rot
    if (rot) ctx.rotate((rot * Math.PI) / 180)
  }

  private shape(ctx: Ctx, W: number, H: number, s: Shape, t: number) {
    const local = t - s.start, dur = s.end - s.start, u = H / UNITS
    const pl = placementAt(s, local), m = motionAt(s, local, dur, W / H)
    const alpha = clamp(pl.opacity * m.alpha, 0, 1), k = pl.scale * m.scale
    if (alpha <= 0 || k <= 0) return
    const w = s.w * W / u, h = s.h * H / u, lw = (s.strokeWidth ?? (isStroke(s.kind) ? 0.012 : 0)) * UNITS
    const paint = (g: Ctx) => {
      g.save()
      this.place(g, W, H, pl, m)
      g.scale(k * u, k * u)
      if (m.wipe < 1) { g.beginPath(); g.rect(-w / 2 - lw, -h / 2 - lw * 2, (w + lw * 2) * m.wipe, h + lw * 4); g.clip() }
      if (s.shadow) { g.shadowColor = `rgba(0,0,0,${0.7 * s.shadow})`; g.shadowBlur = 0.03 * H * k; g.shadowOffsetY = 0.008 * H * k }
      g.lineCap = 'round'; g.lineJoin = 'round'
      const flat = isStroke(s.kind)
      if (s.kind === 'progress') {
        const pr = clamp(local / dur, 0, 1), r = (s.radius ?? 0) * h / 2
        g.fillStyle = rgba(s.stroke ?? '#ffffff', 0.25); roundRect(g, -w / 2, -h / 2, w, h, r); g.fill()
        g.shadowColor = 'rgba(0,0,0,0)'
        if (pr > 0) { g.fillStyle = rgba(s.fill ?? '#ffffff', s.fillOpacity ?? 1); roundRect(g, -w / 2, -h / 2, w * pr, h, r); g.fill() }
      } else {
        shapePath(g, s.kind, w, h, s.radius ?? 0, lw)
        if (!flat && (s.fillOpacity ?? 1) > 0) { g.fillStyle = rgba(s.fill ?? '#ffffff', s.fillOpacity ?? 1); g.fill(); if (lw > 0) g.shadowColor = 'rgba(0,0,0,0)' }
        if (lw > 0) { g.lineWidth = lw; g.strokeStyle = s.stroke ?? s.fill ?? '#ffffff'; g.stroke() }
      }
      g.restore()
    }
    this.layer(ctx, W, H, alpha, m.blur * H, s.blend, paint)
  }

  /** Draws straight to the picture when it can, or through a layer for blur, blending and see-through items. */
  private layer(ctx: Ctx, W: number, H: number, alpha: number, blur: number, blend: string | undefined, paint: (g: Ctx) => void) {
    if (alpha >= 1 && blur < 0.3 && (!blend || blend === 'normal')) { paint(ctx); return }
    const g = this.tmp('group', W, H)
    paint(g.ctx)
    ctx.globalAlpha = alpha
    if (blend && blend !== 'normal') ctx.globalCompositeOperation = blend
    if (blur >= 0.3) blurTo(ctx, g.canvas, W, H, blur, false, this.tmp, 'groupblur'); else ctx.drawImage(g.canvas, 0, 0)
  }

  titleText(s: Title, local: number, dur: number): string {
    if (!s.counter) return s.text
    const c = s.counter, q = clamp(local / Math.max(0.01, dur * 0.7), 0, 1), v = lerp(c.from, c.to, 1 - (1 - q) ** 3)
    const n = v.toFixed(clamp(c.decimals, 0, 6)).replace(/\B(?=(\d{3})+(?!\d))/g, (_, __, at: number, all: string) => (all.includes('.') && at > all.indexOf('.') ? '' : ','))
    return s.text.includes('{n}') ? s.text.replaceAll('{n}', n) : n
  }

  titleLayout(s: Title, W: number, H: number, local = 0): TextLayout {
    const width = (W / H) * UNITS
    if (s.counter) return layoutText(this.measure, s, this.titleText(s, local, s.end - s.start), width)
    return this.layoutOf(s, s, s.text, width)
  }

  private title(ctx: Ctx, W: number, H: number, s: Title, t: number) {
    const local = t - s.start, dur = s.end - s.start, u = H / UNITS
    const pl = placementAt(s, local), m = motionAt(s, local, dur, W / H)
    const alpha = clamp(pl.opacity * m.alpha, 0, 1), k = pl.scale * m.scale
    if (alpha <= 0 || k <= 0) return
    const lay = this.titleLayout(s, W, H, local)
    if (isResting(m) && pl.scale === 1 && pl.rotation === 0 && !s.keys && !s.counter) {
      this.raster(ctx, W, H, s, `t:${s.id}`, lay, s, pl.x * W, pl.y * H, u, alpha, undefined)
      return
    }
    const pad = ((s.bgPad ?? 0.35) + (s.strokeWidth ?? 0) + 0.4) * lay.px
    const paint = (g: Ctx) => {
      g.save()
      this.place(g, W, H, pl, m)
      g.scale(k * u, k * u)
      if (m.wipe < 1) { const x0 = lay.x0 - pad, w = lay.x1 - lay.x0 + pad * 2; g.beginPath(); g.rect(x0, lay.y0 - pad, w * m.wipe, lay.y1 - lay.y0 + pad * 2); g.clip() }
      paintText(g, s, lay, k * u, m.unit ? m : null)
      g.restore()
    }
    this.layer(ctx, W, H, alpha, m.blur * H, undefined, paint)
  }

  /** Text that does not move is drawn once and kept. */
  private raster(ctx: Ctx, W: number, H: number, of: object, key: string, lay: TextLayout, st: TextSpec, x: number, y: number, u: number, alpha: number, words: WordPaint | undefined) {
    const k = `${key}:${W}x${H}`
    let r = this.rasters.get(k)
    if (!r || r.of !== of) {
      const pad = ((st.bgColor ? st.bgPad ?? 0.35 : 0) + (st.strokeWidth ?? 0) + (st.shadowOpacity ? (st.shadowBlur ?? 0.12) * 1.6 + Math.abs(st.shadowX ?? 0) + Math.abs(st.shadowY ?? 0.04) : 0) + (st.glow ? 1 : 0) + 0.6) * lay.px * u
      const left = Math.floor(x + lay.x0 * u - pad), top = Math.floor(y + lay.y0 * u - pad)
      const w = Math.min(Math.ceil((lay.x1 - lay.x0) * u + pad * 2) + 2, W * 3), h = Math.min(Math.ceil((lay.y1 - lay.y0) * u + pad * 2) + 2, H * 3)
      const c = this.env.newCanvas(Math.max(1, w), Math.max(1, h))
      c.ctx.translate(x - left, y - top)
      c.ctx.scale(u, u)
      paintText(c.ctx, st, lay, u, null, words)
      r = { of, canvas: c.canvas, x: left, y: top }
      this.rasters.delete(k)
      this.rasters.set(k, r)
      if (this.rasters.size > 40) this.rasters.delete(this.rasters.keys().next().value as string)
    }
    ctx.globalAlpha = alpha
    ctx.drawImage(r.canvas, r.x, r.y)
  }

  private capCache = new WeakMap<Caption, { style: CaptionStyle; spec: TextSpec }>()
  private caption(ctx: Ctx, W: number, H: number, c: Caption, style: CaptionStyle, t: number) {
    let e = this.capCache.get(c)
    if (!e || e.style !== style) { e = { style, spec: { width: 0.8, ...style, size: style.size ?? 0.06, color: style.color ?? '#ffffff' } }; this.capCache.set(c, e) }
    const lay = this.layoutOf(e.spec, e.spec, c.text, (W / H) * UNITS)
    const mode = style.mode ?? 'plain'
    let words: WordPaint | undefined
    if (mode === 'word') {
      // One word at a time, each in the middle.
      const list = c.text.split(/\s+/).filter(Boolean), [active] = activeWord(c, list.length, t - c.start)
      if (active < 0) return
      const st = { ...e.spec, color: style.active ?? e.spec.color }
      this.raster(ctx, W, H, e.spec, `w:${active}`, layoutText(this.measure, st, list[active], (W / H) * UNITS), st, (style.x ?? 0.5) * W, (style.y ?? 0.86) * H, H / UNITS, 1, undefined)
      return
    }
    if (mode !== 'plain') { const [active, spoken] = activeWord(c, lay.words, t - c.start); words = { active, spoken, activeColor: style.active ?? '#ffd84a', mode } }
    this.raster(ctx, W, H, e.spec, `c:${words ? `${words.active}/${words.spoken}` : ''}`, lay, e.spec, (style.x ?? 0.5) * W, (style.y ?? 0.86) * H, H / UNITS, 1, words)
  }
  captionLayout(c: Caption, style: CaptionStyle, W: number, H: number) {
    return this.layoutOf({ c }, { width: 0.8, ...style, size: style.size ?? 0.06, color: style.color ?? '#ffffff' }, c.text, (W / H) * UNITS)
  }
}

/** [word being spoken or -1, last word that has started]. */
export function activeWord(c: Caption, count: number, local: number): [number, number] {
  const timed = c.words && c.words.length === count ? c.words : null
  if (timed) {
    let last = -1
    for (let i = 0; i < timed.length; i++) if (local >= timed[i].t - EPS) last = i
    return [last, last]
  }
  const parts = c.text.split(/\s+/).filter(Boolean)
  const total = parts.reduce((n, x) => n + x.length + 1, 0), dur = c.end - c.start
  let at = 0
  for (let i = 0; i < parts.length; i++) { at += ((parts[i].length + 1) / total) * dur; if (local < at) return [i, i] }
  return [count - 1, count - 1]
}

export interface Need { item: Clip; src: number; slot: string; local: number }

/** The pictures that render() will ask for at time t. */
export function neededFrames(p: Project, t: number): Need[] {
  const out: Need[] = []
  const tr = p.tracks ?? {}
  const add = (c: Clip, slot: string) => { if (!c.off) out.push({ item: c, src: sourceTime(c, t - c.start), slot, local: t - c.start }) }
  if (!tr.main?.hidden) {
    const clips = p.clips
    let done = false
    for (let i = 0; i < clips.length && !done; i++) {
      const w = clips[i].off || !clips[i].transition ? null : transitionWindow(clips, i)
      if (w && t >= w.from - EPS && t < w.to - EPS) { if (w.prev) add(w.prev, 'out'); add(clips[i], 'in'); done = true }
    }
    if (!done) { const c = clips.find((x) => t >= x.start - EPS && t < endOf(x) - EPS); if (c) add(c, 'main') }
  }
  for (const o of p.overlays ?? []) if (!o.off && !tr[`v${o.track}`]?.hidden && t >= o.start - EPS && t < endOf(o) - EPS) add(o, 'over')
  return out
}

/** The largest size at which an item is shown, as [width, height] of its whole uncropped picture. */
export function shownSize(v: Visual, w: number, h: number, W: number, H: number): [number, number] {
  let k = v.scale ?? 1
  for (const f of v.keys?.scale ?? []) k = Math.max(k, f.v)
  if (v.animIn || v.animOut || v.animLoop) k *= 1.12
  const [fw, fh] = fittedSize(v, w, h, W, H), c = v.crop
  return [(fw * k) / Math.max(0.01, 1 - (c ? c.l + c.r : 0)), (fh * k) / Math.max(0.01, 1 - (c ? c.t + c.b : 0))]
}
