import type { Anim, Clip, Graphic, MediaInfo, Project, Title } from './model.ts';
import { clamp, durOf, endOf, exactFps, speedOf, toFrame, valueAt } from './model.ts';
import { drawCaption, fontSpec, layoutTitle, type Ctx } from './text.ts';

// Draws one frame of a project on a 2D canvas. The browser preview and the export
// worker both run exactly this code; only where the pictures come from differs.

export interface Surface { canvas: any; ctx: Ctx }
/** `full` pictures already have the size of the output, with the background around the clip. */
export interface Pic { img: any; width: number; height: number; full?: boolean }
export interface Env { surface(key: string, w: number, h: number): Surface }

export interface ClipReq {
  clip: Clip; media: MediaInfo; main: boolean;
  /** time in the source file */
  src: number;
  /** seconds since the clip's start; can be outside the clip during a transition */
  local: number;
  dur: number;
}
export interface Plan {
  n: number; time: number;
  main: ClipReq[]; trans: { type: string; p: number } | null;
  overlays: ClipReq[]; texts: (Title | Graphic)[];
}

export interface Span { clip: Clip; media: MediaInfo; main: boolean; sf: number; ef: number; /** first and last+1 frame including transition handles */ a: number; b: number; tin: number; tout: number; dur: number }
export interface Compiled { fps: number; main: Span[]; overlays: Span[]; texts: { it: Title | Graphic; sf: number; ef: number }[] }

export const TRANSITIONS: { id: string; name: string }[] = [
  { id: 'dissolve', name: 'Dissolve' }, { id: 'black', name: 'Dip to black' }, { id: 'white', name: 'Dip to white' }, { id: 'blur', name: 'Blur' },
  { id: 'push-left', name: 'Push left' }, { id: 'push-right', name: 'Push right' }, { id: 'push-up', name: 'Push up' }, { id: 'push-down', name: 'Push down' },
  { id: 'slide-left', name: 'Slide over' }, { id: 'wipe-left', name: 'Wipe left' }, { id: 'wipe-right', name: 'Wipe right' }, { id: 'wipe-down', name: 'Wipe down' },
  { id: 'iris', name: 'Iris' }, { id: 'clock', name: 'Clock' }, { id: 'zoom', name: 'Zoom through' }, { id: 'whip', name: 'Whip pan' },
  { id: 'spin', name: 'Spin' }, { id: 'blinds', name: 'Blinds' }, { id: 'split', name: 'Split' }, { id: 'flash', name: 'Flash' },
];
export const CLIP_ANIMS = [['none', 'None'], ['fade', 'Fade'], ['slide-left', 'Slide left'], ['slide-right', 'Slide right'], ['slide-up', 'Slide up'], ['slide-down', 'Slide down'], ['zoom', 'Zoom'], ['pop', 'Pop'], ['spin', 'Spin'], ['blur', 'Blur']] as const;
export const TEXT_ANIMS = [...CLIP_ANIMS, ['type', 'Typewriter'], ['words', 'Word by word'], ['letters', 'Letter wave']] as const;
export const BLENDS = [['source-over', 'Normal'], ['screen', 'Screen'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['lighter', 'Add'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Dodge'], ['color-burn', 'Burn'], ['difference', 'Difference'], ['luminosity', 'Luminosity']] as const;

/** Frames before and after the cut for the transition into clip b. */
export function transitionFrames(a: { len: number }, b: Clip, bLen: number, fps: number): [number, number] {
  const d = Math.max(0, Math.round((b.transition?.duration ?? 0) * fps));
  if (!b.transition || d < 2) return [0, 0];
  return [Math.min(Math.floor(d / 2), Math.floor(a.len / 2)), Math.min(Math.ceil(d / 2), Math.floor(bLen / 2))];
}

export function compile(p: Project, media: (id: string) => MediaInfo | undefined): Compiled {
  const fps = exactFps(p.fps);
  const span = (clip: Clip, main: boolean): Span | null => {
    const m = media(clip.mediaId);
    if (!m) return null;
    const sf = toFrame(clip.start, fps), ef = Math.max(sf + 1, toFrame(endOf(clip), fps));
    return { clip, media: m, main, sf, ef, a: sf, b: ef, tin: 0, tout: 0, dur: durOf(clip) };
  };
  const main = p.tracks?.v0?.hidden ? [] : p.clips.map((c) => span(c, true)).filter((s): s is Span => !!s).sort((a, b) => a.sf - b.sf);
  for (let i = 1; i < main.length; i++) {
    const a = main[i - 1], b = main[i];
    if (Math.abs(b.sf - a.ef) > 0) continue;
    const [h1, h2] = transitionFrames({ len: a.ef - a.sf }, b.clip, b.ef - b.sf, fps);
    if (h1 + h2 < 2) continue;
    b.a = b.sf - h1; b.tin = h1 + h2; a.b = a.ef + h2; a.tout = h1 + h2;
  }
  const overlays = (p.overlays ?? []).filter((c) => !p.tracks?.[`v${c.track ?? 1}`]?.hidden && !c.hidden)
    .map((c) => span(c, false)).filter((s): s is Span => !!s)
    .sort((a, b) => (a.clip.track ?? 1) - (b.clip.track ?? 1) || a.sf - b.sf);
  const texts = [...(p.graphics ?? []), ...p.titles]
    .filter((t) => !t.hidden && !p.tracks?.[`t${t.track ?? 0}`]?.hidden)
    .map((it, i) => { const sf = toFrame(it.start, fps); return { it, sf, ef: Math.max(sf + 1, toFrame(it.end, fps)), i }; })
    .sort((a, b) => (a.it.track ?? 0) - (b.it.track ?? 0) || a.i - b.i);
  return { fps, main, overlays, texts };
}

export function sourceTime(s: { clip: Clip; sf: number }, n: number, fps: number): number {
  const c = s.clip, sp = speedOf(c), local = (n - s.sf) / fps;
  return c.reverse ? c.out - (local + 1 / fps) * sp : c.in + local * sp;
}
function req(s: Span, n: number, fps: number): ClipReq {
  const max = s.media.duration ?? Infinity;
  return { clip: s.clip, media: s.media, main: s.main, src: clamp(sourceTime(s, n, fps), 0, max), local: (n - s.sf) / fps, dur: s.dur };
}

export function planFrame(c: Compiled, n: number): Plan {
  const plan: Plan = { n, time: n / c.fps, main: [], trans: null, overlays: [], texts: [] };
  const act = c.main.filter((s) => n >= s.a && n < s.b);
  if (act.length > 1) {
    const b = act[act.length - 1], a = act[act.length - 2];
    plan.main = [req(a, n, c.fps), req(b, n, c.fps)];
    plan.trans = { type: b.clip.transition!.type, p: (n - b.a + 0.5) / b.tin };
  } else if (act.length === 1) plan.main = [req(act[0], n, c.fps)];
  for (const s of c.overlays) if (n >= s.sf && n < s.ef) plan.overlays.push(req(s, n, c.fps));
  for (const t of c.texts) if (n >= t.sf && n < t.ef) plan.texts.push(t.it);
  return plan;
}

/** Is frame n inside this timed item? */
export const toFrameEnd = (c: { start: number; end: number }, n: number, fps: number) => toFrame(c.start, fps) <= n && n < toFrame(c.end, fps);

export const fadeGain = (c: { fadeIn: number; fadeOut: number }, local: number, dur: number) =>
  (c.fadeIn > 0 ? clamp(local / c.fadeIn, 0, 1) : 1) * (c.fadeOut > 0 ? clamp((dur - local) / c.fadeOut, 0, 1) : 1);

const outCubic = (p: number) => 1 - (1 - p) ** 3;
const outBack = (p: number) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
interface AState { a: number; dx: number; dy: number; s: number; r: number; blur: number }
/** dx/dy are parts of the picture's width/height. */
function animState(inn: Anim | undefined, out: Anim | undefined, local: number, dur: number): AState {
  const st: AState = { a: 1, dx: 0, dy: 0, s: 1, r: 0, blur: 0 };
  const apply = (type: string, q: number, dir: number) => {
    const e = outCubic(q), k = 1 - e;
    switch (type) {
      case 'fade': st.a *= q; break;
      case 'slide-left': st.dx += 0.35 * k * dir; st.a *= clamp(q * 2.2, 0, 1); break;
      case 'slide-right': st.dx -= 0.35 * k * dir; st.a *= clamp(q * 2.2, 0, 1); break;
      case 'slide-up': st.dy += 0.25 * k * dir; st.a *= clamp(q * 2.2, 0, 1); break;
      case 'slide-down': st.dy -= 0.25 * k * dir; st.a *= clamp(q * 2.2, 0, 1); break;
      case 'zoom': st.s *= dir > 0 ? 1 + 0.45 * k : 1 + 0.45 * k; st.a *= q; break;
      case 'pop': st.s *= Math.max(0.001, outBack(q)); st.a *= clamp(q * 4, 0, 1); break;
      case 'spin': st.r += -160 * k * dir; st.s *= 0.3 + 0.7 * e; st.a *= clamp(q * 2, 0, 1); break;
      case 'blur': st.blur += 0.03 * k; st.a *= q; break;
    }
  };
  if (inn && inn.duration > 0 && local < inn.duration) apply(inn.type, clamp(local / inn.duration, 0, 1), 1);
  if (out && out.duration > 0 && dur - local < out.duration) apply(out.type, clamp((dur - local) / out.duration, 0, 1), -1);
  return st;
}

export interface Box { cx: number; cy: number; w: number; h: number; rot: number }
/** Where a clip is on the picture, in project pixels. Shared with the on-screen handles. */
export function clipBox(c: Clip, m: MediaInfo, W: number, H: number, local: number): Box & { crop: { l: number; t: number; r: number; b: number } } {
  const crop = { ...(c.crop ?? { l: 0, t: 0, r: 0, b: 0 }) };
  let vw = (m.width ?? W) * (1 - crop.l - crop.r), vh = (m.height ?? H) * (1 - crop.t - crop.b);
  if (c.fit === 'fill') { // cut the source to the shape of the picture
    if (vw / vh > W / H) { const k = 1 - (vh * W) / H / vw, d = ((1 - crop.l - crop.r) * k) / 2; crop.l += d; crop.r += d; vw = (vh * W) / H; }
    else { const k = 1 - (vw * H) / W / vh, d = ((1 - crop.t - crop.b) * k) / 2; crop.t += d; crop.b += d; vh = (vw * H) / W; }
  }
  const k = Math.min(W / vw, H / vh), s = Math.max(0.001, valueAt(c, 'scale', local, c.scale ?? 1));
  return { cx: W / 2 + valueAt(c, 'x', local, c.x ?? 0) * W, cy: H / 2 + valueAt(c, 'y', local, c.y ?? 0) * H, w: vw * k * s, h: vh * k * s, rot: valueAt(c, 'rotation', local, c.rotation ?? 0), crop };
}

/** True when a clip is just its picture, centred on black: the export can then skip the canvas. */
export function isPlain(c: Clip): boolean {
  return !c.kf && !c.x && !c.y && (c.scale ?? 1) === 1 && !c.rotation && (c.opacity ?? 1) === 1 && (c.fit ?? 'fit') !== 'blur' && !c.flipX && !c.flipY && !c.crop
    && (c.mask ?? 'none') === 'none' && !c.border?.width && !c.shadow && (c.blend ?? 'source-over') === 'source-over'
    && !(c.fx && Object.values(c.fx).some(Boolean)) && !c.animIn && !c.animOut && !c.key && !c.hidden;
}

const NOISE = 256;
function noiseTile(env: Env): any {
  const s = env.surface('noise', NOISE, NOISE);
  if (!(s as any).ready) {
    const d = s.ctx.createImageData(NOISE, NOISE);
    let x = 0x2545f491;
    for (let i = 0; i < d.data.length; i += 4) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; const v = 128 + (((x >>> 8) & 255) - 128) * 0.9; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    s.ctx.putImageData(d, 0, 0); (s as any).ready = true;
  }
  return s.canvas;
}

export class SceneRenderer {
  p: Project; env: Env; rs: number; pw: number; ph: number;
  /** pw × ph is the size of the output canvas; it must have the project's aspect ratio. */
  constructor(p: Project, env: Env, pw: number, ph: number) { this.p = p; this.env = env; this.pw = pw; this.ph = ph; this.rs = ph / p.height; }

  private layer(key: string): Surface {
    const s = this.env.surface(key, this.pw, this.ph);
    s.ctx.setTransform(1, 0, 0, 1, 0, 0); s.ctx.globalAlpha = 1; s.ctx.globalCompositeOperation = 'source-over'; s.ctx.filter = 'none';
    s.ctx.clearRect(0, 0, this.pw, this.ph);
    s.ctx.setTransform(this.rs, 0, 0, this.rs, 0, 0);
    return s;
  }

  draw(out: Surface, plan: Plan, image: (r: ClipReq) => Pic | null) {
    const { p, rs, pw, ph } = this, ctx = out.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
    ctx.fillStyle = p.background ?? '#000000'; ctx.fillRect(0, 0, pw, ph);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    if (plan.trans) {
      const side = (key: string, r: ClipReq) => {
        const s = this.layer(key); s.ctx.fillStyle = p.background ?? '#000000'; s.ctx.fillRect(0, 0, p.width, p.height);
        if (!r.clip.hidden) this.drawClip(s, r, image(r), plan.n);
        return s.canvas;
      };
      this.transition(ctx, plan.trans.type, plan.trans.p, side('ta', plan.main[0]), side('tb', plan.main[1]));
    } else for (const r of plan.main) if (!r.clip.hidden) this.drawClip(out, r, image(r), plan.n);
    for (const r of plan.overlays) this.drawClip(out, r, image(r), plan.n);
    for (const t of plan.texts) { if ('kind' in t) this.drawGraphic(out, t, plan.time); else this.drawTitle(ctx, t, plan.time); }
    const cap = p.captions;
    if (cap && !cap.hidden && !p.tracks?.cap?.hidden) {
      const fps = exactFps(p.fps);
      for (const c of cap.items) if (toFrameEnd(c, plan.n, fps)) drawCaption(ctx, c, cap.style, plan.time, p.width, p.height);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawClip(out: Surface, r: ClipReq, pic: Pic | null, n: number) {
    if (!pic) return;
    const img = pic.img;
    const { rs, p, env } = this, ctx = out.ctx, c = r.clip, W = p.width, H = p.height;
    const local = clamp(r.local, 0, r.dur), an = animState(c.animIn, c.animOut, local, r.dur);
    const alpha = clamp(valueAt(c, 'opacity', local, c.opacity ?? 1) * fadeGain(c, local, r.dur) * an.a, 0, 1);
    if (alpha <= 0) return;
    if (pic.full) { ctx.save(); ctx.globalAlpha = alpha; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(img, 0, 0); ctx.restore(); return; }
    const bx = clipBox(c, r.media, W, H, local);
    const iw = pic.width, ih = pic.height;
    const sx = bx.crop.l * iw, sy = bx.crop.t * ih, sw = iw * (1 - bx.crop.l - bx.crop.r), sh = ih * (1 - bx.crop.t - bx.crop.b);

    if (c.fit === 'blur' && r.main) {
      const bw = Math.max(16, Math.round((64 * W) / Math.max(W, H))), bh = Math.max(16, Math.round((64 * H) / Math.max(W, H)));
      const s = env.surface('bg', bw, bh), k = Math.max(bw / iw, bh / ih) * 1.1;
      s.ctx.setTransform(1, 0, 0, 1, 0, 0); s.ctx.imageSmoothingQuality = 'high'; s.ctx.filter = 'blur(2.5px)';
      s.ctx.drawImage(img, bw / 2 - (iw * k) / 2, bh / 2 - (ih * k) / 2, iw * k, ih * k); s.ctx.filter = 'none';
      s.ctx.fillStyle = 'rgba(0,0,0,.28)'; s.ctx.fillRect(0, 0, bw, bh);
      ctx.save(); ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(s.canvas, 1.5, 1.5, bw - 3, bh - 3, 0, 0, W, H); ctx.restore();
    }

    const scale = an.s, rot = bx.rot + an.r;
    let w = bx.w * scale, h = bx.h * scale, x = bx.cx + an.dx * W - w / 2, y = bx.cy + an.dy * H - h / 2;
    if (!rot && !c.kf && !c.animIn && !c.animOut) { // whole pixels, so that unscaled video stays perfectly sharp
      const x2 = Math.round((x + w) * rs), y2 = Math.round((y + h) * rs); x = Math.round(x * rs) / rs; y = Math.round(y * rs) / rs; w = x2 / rs - x; h = y2 / rs - y;
    }
    ctx.save();
    ctx.globalCompositeOperation = (c.blend ?? 'source-over') as GlobalCompositeOperation;
    ctx.globalAlpha = alpha;
    if (rot || c.flipX || c.flipY) {
      ctx.translate(x + w / 2, y + h / 2); ctx.rotate((rot * Math.PI) / 180); ctx.translate(-(x + w / 2), -(y + h / 2));
    }
    const mask = c.mask ?? 'none', path = () => {
      ctx.beginPath();
      if (mask === 'circle') { const d = Math.min(w, h); ctx.ellipse(x + w / 2, y + h / 2, d / 2, d / 2, 0, 0, Math.PI * 2); }
      else ctx.roundRect(x, y, w, h, mask === 'rounded' ? Math.min(w, h) * (c.radius ?? 0.08) : 0);
    };
    if (c.shadow) {
      ctx.save(); ctx.shadowColor = `rgba(0,0,0,${0.75 * clamp(c.shadow, 0, 1)})`; ctx.shadowBlur = H * 0.05 * rs; ctx.shadowOffsetY = H * 0.012 * rs;
      if (r.media.hasAlpha || c.key) ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h); else { ctx.fillStyle = '#000'; path(); ctx.fill(); }
      ctx.restore();
    }
    ctx.save();
    if (mask !== 'none') { path(); ctx.clip(); }
    if (c.flipX || c.flipY) { ctx.translate(x + w / 2, y + h / 2); ctx.scale(c.flipX ? -1 : 1, c.flipY ? -1 : 1); ctx.translate(-(x + w / 2), -(y + h / 2)); }
    const fx = c.fx, blur = ((fx?.blur ?? 0) / 100) * 0.05 * H + an.blur * H;
    if (blur > 0 || (fx && Object.values(fx).some(Boolean))) {
      const lw = Math.max(1, Math.min(Math.round(w * rs), this.pw * 2)), lh = Math.max(1, Math.min(Math.round(h * rs), this.ph * 2));
      ctx.drawImage(this.effects(img, sx, sy, sw, sh, lw, lh, fx ?? {}, blur * (lh / h), n, !!(r.media.hasAlpha || c.key)), 0, 0, lw, lh, x, y, w, h);
    } else ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    ctx.restore();
    if (c.border?.width) { path(); ctx.lineWidth = c.border.width * H; ctx.strokeStyle = c.border.color; ctx.stroke(); }
    ctx.restore();
  }

  private effects(img: any, sx: number, sy: number, sw: number, sh: number, w: number, h: number, fx: NonNullable<Clip['fx']>, blur: number, n: number, hasAlpha: boolean) {
    const env = this.env, L = env.surface('fx', w, h), c = L.ctx;
    const reset = (x: Ctx) => { x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; };
    reset(c); c.clearRect(0, 0, w, h); c.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    if (fx.pixelate) {
      const cells = Math.max(6, Math.round(180 * (1 - fx.pixelate / 100) ** 1.6 + 6)), pw = cells, ph = Math.max(1, Math.round((cells * h) / w));
      const s = env.surface('px', pw, ph); reset(s.ctx); s.ctx.clearRect(0, 0, pw, ph); s.ctx.drawImage(L.canvas, 0, 0, w, h, 0, 0, pw, ph);
      c.clearRect(0, 0, w, h); c.imageSmoothingEnabled = false; c.drawImage(s.canvas, 0, 0, pw, ph, 0, 0, w, h); c.imageSmoothingEnabled = true;
    }
    if (fx.rgb) {
      const o = Math.max(1, (fx.rgb / 100) * 0.02 * w), src = env.surface('rgb0', w, h), ch = env.surface('rgb1', w, h);
      reset(src.ctx); src.ctx.clearRect(0, 0, w, h); src.ctx.drawImage(L.canvas, 0, 0); reset(c); c.fillStyle = '#000'; if (!hasAlpha) c.fillRect(0, 0, w, h); else c.clearRect(0, 0, w, h);
      for (const [col, dx] of [['#f00', -o], ['#0f0', 0], ['#00f', o]] as const) {
        const x = ch.ctx; reset(x); x.clearRect(0, 0, w, h); x.drawImage(src.canvas, dx, 0); x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, w, h);
        if (hasAlpha) { x.globalCompositeOperation = 'destination-in'; x.drawImage(src.canvas, dx, 0); }
        c.globalCompositeOperation = 'lighter'; c.drawImage(ch.canvas, 0, 0);
      }
      c.globalCompositeOperation = 'source-over';
    }
    if (blur > 0.3) { const b = this.blurred(L.canvas, w, h, blur); c.clearRect(0, 0, w, h); b(c); }
    if (fx.glow) { const b = this.blurred(L.canvas, w, h, h * 0.022); c.globalCompositeOperation = 'screen'; c.globalAlpha = (fx.glow / 100) * 0.85; b(c); reset(c); }
    if (fx.vignette) {
      const k = fx.vignette / 100, g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.42, 'rgba(0,0,0,0)'); g.addColorStop(0.75, `rgba(0,0,0,${0.42 * k})`); g.addColorStop(1, `rgba(0,0,0,${0.95 * k})`);
      c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over';
    }
    if (fx.grain) {
      const tile = noiseTile(env), cell = NOISE * Math.max(0.5, (this.p.height / 1080) * 1.4 * this.rs);
      const hash = (k: number) => { let x = (n * 374761393 + k * 668265263) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
      let keep: Surface | null = null;
      if (hasAlpha) { keep = env.surface('gk', w, h); reset(keep.ctx); keep.ctx.clearRect(0, 0, w, h); keep.ctx.drawImage(L.canvas, 0, 0); }
      c.globalCompositeOperation = 'overlay'; c.globalAlpha = (fx.grain / 100) * 0.6;
      for (let y = -hash(1) * cell; y < h; y += cell) for (let x = -hash(2) * cell; x < w; x += cell) c.drawImage(tile, x, y, cell, cell);
      reset(c); if (keep) { c.globalCompositeOperation = 'destination-in'; c.drawImage(keep.canvas, 0, 0); reset(c); }
    }
    return L.canvas;
  }

  /** Blur with the edge pixels extended outwards, so that the picture does not get dark or see-through borders. */
  private blurred(src: any, w: number, h: number, sigma: number): (to: Ctx) => void {
    const q = sigma < 5 ? 1 : sigma < 14 ? 0.5 : 0.25, m = Math.ceil(sigma * q * 3) + 2, qw = Math.max(1, Math.round(w * q)), qh = Math.max(1, Math.round(h * q));
    const a = this.env.surface('bl0', qw + 2 * m, qh + 2 * m), b = this.env.surface('bl1', qw + 2 * m, qh + 2 * m);
    for (const s of [a, b]) { s.ctx.setTransform(1, 0, 0, 1, 0, 0); s.ctx.globalAlpha = 1; s.ctx.globalCompositeOperation = 'source-over'; s.ctx.filter = 'none'; s.ctx.imageSmoothingEnabled = true; s.ctx.imageSmoothingQuality = 'high'; s.ctx.clearRect(0, 0, qw + 2 * m, qh + 2 * m); }
    const e = Math.min(2, w, h), x = a.ctx, cols = [[0, e, 0, m], [0, w, m, qw], [w - e, e, m + qw, m]], rows = [[0, e, 0, m], [0, h, m, qh], [h - e, e, m + qh, m]];
    for (const [cx, cw, dx, dw] of cols) for (const [ry, rh, dy, dh] of rows) x.drawImage(src, cx, ry, cw, rh, dx, dy, dw, dh);
    b.ctx.filter = `blur(${sigma * q}px)`; b.ctx.drawImage(a.canvas, 0, 0); b.ctx.filter = 'none';
    return (to) => to.drawImage(b.canvas, m, m, qw, qh, 0, 0, w, h);
  }

  private transition(ctx: Ctx, type: string, p: number, A: any, B: any) {
    const { pw: W, ph: H } = this, e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const full = (i: any, x = 0, y = 0) => ctx.drawImage(i, x, y);
    const clip = (f: () => void, i: any) => { ctx.save(); ctx.beginPath(); f(); ctx.clip(); full(i); ctx.restore(); };
    const dip = (color: string) => { full(p < 0.5 ? A : B); ctx.globalAlpha = 1 - Math.abs(p * 2 - 1); ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); };
    const zoomed = (i: any, k: number, r = 0) => { ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(r); ctx.scale(k, k); ctx.drawImage(i, -W / 2, -H / 2); ctx.restore(); };
    switch (type) {
      case 'black': dip('#000'); break;
      case 'white': dip('#fff'); break;
      case 'flash': full(p < 0.35 ? A : B); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = p < 0.35 ? (p / 0.35) ** 2 : (1 - (p - 0.35) / 0.65) ** 2; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); break;
      case 'push-left': full(A, -e * W); full(B, W - e * W); break;
      case 'push-right': full(A, e * W); full(B, e * W - W); break;
      case 'push-up': full(A, 0, -e * H); full(B, 0, H - e * H); break;
      case 'push-down': full(A, 0, e * H); full(B, 0, e * H - H); break;
      case 'slide-left': full(A, -e * W * 0.25); ctx.globalAlpha = 0.5 * e; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; full(B, W - e * W); break;
      case 'wipe-left': full(A); clip(() => ctx.rect(W - e * W, 0, e * W, H), B); break;
      case 'wipe-right': full(A); clip(() => ctx.rect(0, 0, e * W, H), B); break;
      case 'wipe-down': full(A); clip(() => ctx.rect(0, 0, W, e * H), B); break;
      case 'iris': full(A); clip(() => ctx.arc(W / 2, H / 2, (e * Math.hypot(W, H)) / 2, 0, Math.PI * 2), B); break;
      case 'clock': full(A); clip(() => { ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.closePath(); }, B); break;
      case 'blinds': full(A); clip(() => { for (let i = 0; i < 9; i++) ctx.rect(0, (i * H) / 9, W, (e * H) / 9 + 0.5); }, B); break;
      case 'split': full(B); clip(() => ctx.rect(0, 0, W, H / 2 - (e * H) / 2), A); clip(() => ctx.rect(0, H / 2 + (e * H) / 2, W, H / 2), A); break;
      case 'zoom': if (p < 0.5) zoomed(A, 1 + 4 * (p * 2) ** 3); else zoomed(B, 1 + 0.8 * (1 - outCubic(p * 2 - 1))); ctx.globalAlpha = clamp((p - 0.3) / 0.3, 0, 1); if (p < 0.6) zoomed(B, 1 + 0.8 * (1 - outCubic(clamp(p * 2 - 1, 0, 1)))); break;
      case 'spin': if (p < 0.5) zoomed(A, 1 + 1.6 * (p * 2) ** 2, 1.4 * (p * 2) ** 3); else zoomed(B, 1 + 1.6 * (2 - p * 2) ** 2, -1.4 * (2 - p * 2) ** 3); break;
      case 'whip': {
        const k = Math.sin(p * Math.PI), off = e * W, copies = 1 + Math.round(8 * k), span = 0.12 * W * k;
        for (let i = 0; i < copies; i++) { ctx.globalAlpha = 1 / (i + 1); const d = copies > 1 ? (i / (copies - 1) - 0.5) * span : 0; full(A, -off + d); full(B, W - off + d); }
        break;
      }
      case 'blur': {
        const k = Math.sin(p * Math.PI), s = Math.max(0.4, k * H * 0.03);
        ctx.globalAlpha = 1; this.blurred(A, W, H, s)(ctx); ctx.globalAlpha = clamp((p - 0.25) * 2, 0, 1); this.blurred(B, W, H, s)(ctx); break;
      }
      default: full(A); ctx.globalAlpha = p; full(B);
    }
    ctx.restore();
  }

  titleBox(ctx: Ctx, t: Title, local: number): Box & { layout: ReturnType<typeof layoutTitle> } {
    const { width: W, height: H } = this.p; ctx.save(); const l = layoutTitle(ctx, t, W, H); ctx.restore();
    const s = valueAt(t, 'scale', local, t.scale ?? 1);
    return { cx: valueAt(t, 'x', local, t.x) * W + (t.anchor === 'left' ? 0.5 : t.anchor === 'right' ? -0.5 : 0) * l.w * s, cy: valueAt(t, 'y', local, t.y) * H, w: l.w * s, h: l.h * s, rot: valueAt(t, 'rotation', local, t.rotation ?? 0), layout: l };
  }

  drawTitle(ctx: Ctx, t: Title, time: number) {
    const { width: W, height: H } = this.p, rs = this.rs, local = time - t.start, dur = t.end - t.start;
    const an = animState(t.animIn, t.animOut, local, dur), alpha = clamp(valueAt(t, 'opacity', local, t.opacity ?? 1) * an.a, 0, 1);
    if (alpha <= 0 || !t.text) return;
    const b = this.titleBox(ctx, t, local), l = b.layout, s = valueAt(t, 'scale', local, t.scale ?? 1) * an.s, px = l.px;
    ctx.save();
    ctx.translate(b.cx + an.dx * W, b.cy + an.dy * H); if (b.rot || an.r) ctx.rotate(((b.rot + an.r) * Math.PI) / 180); if (s !== 1) ctx.scale(s, s);
    ctx.globalAlpha = alpha;
    if (an.blur) ctx.filter = `blur(${an.blur * H * rs}px)`;
    ctx.font = fontSpec(t.font, t.weight, t.italic, px); ctx.letterSpacing = `${(t.spacing ?? 0) * px}px`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    if (t.bg && t.bg.opacity > 0) {
      const pad = t.bg.pad * px; ctx.save(); ctx.globalAlpha = alpha * t.bg.opacity; ctx.fillStyle = t.bg.color; ctx.beginPath();
      if (t.bg.full) ctx.rect(-W * 2, -l.h / 2 - pad, W * 4, l.h + 2 * pad); else ctx.roundRect(-l.w / 2 - pad * 1.3, -l.h / 2 - pad, l.w + pad * 2.6, l.h + pad * 2, t.bg.radius * (l.h / 2 + pad));
      ctx.fill(); ctx.restore();
    }
    let fill: any = t.color;
    if (t.color2) { fill = ctx.createLinearGradient(0, -l.h / 2, 0, l.h / 2); fill.addColorStop(0, t.color); fill.addColorStop(1, t.color2); }

    // Split into pieces when the letters or words move on their own.
    const inn = t.animIn, out = t.animOut, piece = [inn, out].find((a) => a && (a.type === 'type' || a.type === 'words' || a.type === 'letters') && a.duration > 0 && (a === inn ? local < a.duration : dur - local < a.duration));
    interface Piece { text: string; x: number; y: number; a: number; dy: number }
    const pieces: Piece[] = [];
    if (piece) {
      const q = piece === inn ? local / piece.duration : (dur - local) / piece.duration, all: Piece[] = [];
      for (const ln of l.lines) {
        const toks = piece.type === 'words' ? (ln.text.match(/\s*\S+/g) ?? []) : [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(ln.text)].map((g) => g.segment);
        let pre = ''; for (const k of toks) { all.push({ text: k, x: ln.x + ctx.measureText(pre).width, y: ln.y, a: 1, dy: 0 }); pre += k; }
      }
      const N = all.length || 1;
      all.forEach((pc, i) => {
        if (piece.type === 'type') { if (i < Math.floor(q * N + 1e-6)) pieces.push(pc); return; }
        const k = clamp((q * (N + 2) - i) / 3, 0, 1); if (k <= 0) return; pc.a = k; pc.dy = (1 - outCubic(k)) * px * 0.5; pieces.push(pc);
      });
    } else for (const ln of l.lines) pieces.push({ text: ln.text, x: ln.x, y: ln.y, a: 1, dy: 0 });

    const sh = t.shadow && t.shadow.opacity > 0 ? t.shadow : null;
    const setShadow = (on: boolean) => {
      if (on && sh) { ctx.shadowColor = rgba(sh.color, sh.opacity); ctx.shadowBlur = sh.blur * px * rs * s; ctx.shadowOffsetX = ctx.shadowOffsetY = sh.dist * px * rs * s; }
      else { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = ctx.shadowOffsetY = 0; }
    };
    if (t.stroke && t.stroke.width > 0) {
      setShadow(true); ctx.lineWidth = t.stroke.width * px * 2; ctx.strokeStyle = t.stroke.color;
      for (const k of pieces) { ctx.globalAlpha = alpha * k.a; ctx.strokeText(k.text, k.x, k.y + k.dy); }
      setShadow(false);
    } else setShadow(true);
    ctx.fillStyle = fill;
    for (const k of pieces) { ctx.globalAlpha = alpha * k.a; ctx.fillText(k.text, k.x, k.y + k.dy); }
    setShadow(false); ctx.filter = 'none'; ctx.letterSpacing = '0px';
    ctx.restore();
  }

  graphicBox(g: Graphic, local: number): Box {
    const { width: W, height: H } = this.p, s = valueAt(g, 'scale', local, g.scale ?? 1);
    return { cx: valueAt(g, 'x', local, g.x) * W, cy: valueAt(g, 'y', local, g.y) * H, w: g.w * W * s, h: g.h * H * s, rot: valueAt(g, 'rotation', local, g.rotation ?? 0) };
  }

  drawGraphic(out: Surface, g: Graphic, time: number) {
    const ctx = out.ctx, { width: W, height: H } = this.p, rs = this.rs, local = time - g.start, dur = g.end - g.start;
    const an = animState(g.animIn, g.animOut, local, dur), alpha = clamp(valueAt(g, 'opacity', local, g.opacity ?? 1) * an.a, 0, 1);
    if (alpha <= 0) return;
    const b = this.graphicBox(g, local), w = b.w * an.s, h = b.h * an.s, cx = b.cx + an.dx * W, cy = b.cy + an.dy * H;
    ctx.save(); ctx.globalAlpha = alpha;
    if (g.kind === 'blur' || g.kind === 'mosaic') { // hide a part of the picture
      const x = Math.round((cx - w / 2) * rs), y = Math.round((cy - h / 2) * rs), pw = Math.max(1, Math.round(w * rs)), ph = Math.max(1, Math.round(h * rs));
      const x0 = clamp(x, 0, this.pw - 1), y0 = clamp(y, 0, this.ph - 1), x1 = clamp(x + pw, x0 + 1, this.pw), y1 = clamp(y + ph, y0 + 1, this.ph), k = g.amount ?? 0.5;
      const src = this.env.surface('reg', x1 - x0, y1 - y0); src.ctx.setTransform(1, 0, 0, 1, 0, 0); src.ctx.clearRect(0, 0, x1 - x0, y1 - y0); src.ctx.drawImage(out.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
      ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, (g.radius ?? 0) * Math.min(w, h) * 0.5); ctx.clip(); ctx.setTransform(1, 0, 0, 1, x0, y0);
      if (g.kind === 'blur') this.blurred(src.canvas, x1 - x0, y1 - y0, H * rs * (0.008 + 0.05 * k))(ctx);
      else {
        const cell = H * rs * (0.012 + 0.07 * k), cw = Math.max(1, Math.round((x1 - x0) / cell)), ch = Math.max(1, Math.round((y1 - y0) / cell)), s = this.env.surface('mos', cw, ch);
        s.ctx.setTransform(1, 0, 0, 1, 0, 0); s.ctx.imageSmoothingQuality = 'high'; s.ctx.clearRect(0, 0, cw, ch); s.ctx.drawImage(src.canvas, 0, 0, x1 - x0, y1 - y0, 0, 0, cw, ch);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(s.canvas, 0, 0, cw, ch, 0, 0, x1 - x0, y1 - y0); ctx.imageSmoothingEnabled = true;
      }
      ctx.restore(); return;
    }
    if (g.kind === 'spotlight') {
      ctx.globalAlpha = alpha * (0.35 + 0.6 * (g.amount ?? 0.5)); ctx.fillStyle = g.color; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.ellipse(cx, cy, w / 2, h / 2, ((b.rot + an.r) * Math.PI) / 180, 0, Math.PI * 2); ctx.fill('evenodd');
      ctx.restore(); return;
    }
    ctx.translate(cx, cy); ctx.rotate(((b.rot + an.r) * Math.PI) / 180);
    if (an.blur) ctx.filter = `blur(${an.blur * H * rs}px)`;
    if (g.shadow) { ctx.shadowColor = `rgba(0,0,0,${0.7 * g.shadow})`; ctx.shadowBlur = H * 0.03 * rs; ctx.shadowOffsetY = H * 0.008 * rs; }
    if (g.kind === 'emoji') {
      const px = h * 0.86; ctx.font = `${px}px ${'"Apple Color Emoji", "Noto Color Emoji", sans-serif'}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = g.color;
      const m = ctx.measureText(g.text || '⭐️'); ctx.fillText(g.text || '⭐️', 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      ctx.restore(); return;
    }
    const sw = (g.stroke ?? 0.008) * H, filled = g.filled ?? true, r = Math.min(w, h) / 2;
    ctx.lineWidth = sw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = g.color; ctx.fillStyle = g.color; ctx.beginPath();
    let strokeOnly = !filled;
    switch (g.kind) {
      case 'rect': ctx.roundRect(-w / 2, -h / 2, w, h, (g.radius ?? 0) * r); break;
      case 'ellipse': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
      case 'star': for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? 0.44 : 1; ctx.lineTo((Math.cos(a) * k * w) / 2, (Math.sin(a) * k * h) / 2); } ctx.closePath(); break;
      case 'heart': ctx.moveTo(0, h * 0.46); ctx.bezierCurveTo(-w * 0.75, -h * 0.02, -w * 0.42, -h * 0.62, 0, -h * 0.24); ctx.bezierCurveTo(w * 0.42, -h * 0.62, w * 0.75, -h * 0.02, 0, h * 0.46); ctx.closePath(); break;
      case 'bubble': { const bh = h * 0.8; ctx.roundRect(-w / 2, -h / 2, w, bh, r * 0.45); ctx.moveTo(-w * 0.25, -h / 2 + bh - 1); ctx.lineTo(-w * 0.3, h / 2); ctx.lineTo(-w * 0.05, -h / 2 + bh - 1); break; }
      case 'progress': { const p = clamp(local / Math.max(1e-6, dur), 0, 1); ctx.save(); ctx.globalAlpha *= 0.28; ctx.roundRect(-w / 2, -h / 2, w, h, (g.radius ?? 1) * r); ctx.fill(); ctx.restore(); ctx.beginPath(); ctx.save(); ctx.roundRect(-w / 2, -h / 2, w, h, (g.radius ?? 1) * r); ctx.clip(); ctx.fillRect(-w / 2, -h / 2, w * p, h); ctx.restore(); ctx.restore(); return; }
      case 'line': ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.lineWidth = Math.max(1, h); strokeOnly = true; break;
      case 'arrow': { const t = h * 0.32, hd = Math.min(w * 0.6, h * 0.95); ctx.moveTo(-w / 2, -t / 2); ctx.lineTo(w / 2 - hd, -t / 2); ctx.lineTo(w / 2 - hd, -h / 2); ctx.lineTo(w / 2, 0); ctx.lineTo(w / 2 - hd, h / 2); ctx.lineTo(w / 2 - hd, t / 2); ctx.lineTo(-w / 2, t / 2); ctx.closePath(); break; }
      case 'check': ctx.moveTo(-w * 0.4, h * 0.02); ctx.lineTo(-w * 0.1, h * 0.32); ctx.lineTo(w * 0.4, -h * 0.32); ctx.lineWidth = r * 0.36; strokeOnly = true; break;
      case 'cross': ctx.moveTo(-w * 0.34, -h * 0.34); ctx.lineTo(w * 0.34, h * 0.34); ctx.moveTo(w * 0.34, -h * 0.34); ctx.lineTo(-w * 0.34, h * 0.34); ctx.lineWidth = r * 0.36; strokeOnly = true; break;
    }
    if (strokeOnly) ctx.stroke(); else ctx.fill();
    ctx.restore();
  }
}

export function rgba(hex: string, a: number): string {
  let h = hex.replace('#', ''); if (h.length < 6) h = [...h].map((x) => x + x).join('');
  const v = (i: number) => parseInt(h.slice(i, i + 2), 16) || 0;
  return `rgba(${v(0)},${v(2)},${v(4)},${a})`;
}
