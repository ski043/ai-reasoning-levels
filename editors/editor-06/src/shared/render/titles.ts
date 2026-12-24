// Draws titles: boxes, letters with outline, gradient, shadow and glow, the spoken-word highlight, and animations of
// whole titles, lines, words or letters.
import { propAt, type ActiveItem } from '../timing';
import type { Title } from '../types';
import { titleMotion, type TextLayerMotion, type TextPiece, type TextUnit, type TitleMotion } from './anims';
import { clamp, drawBlurred, drawSoftShape, easeOut, lerp, reduced } from './draw';
import { parseHex, rgba, type Ctx2D, type RenderEnv, type Surface } from './env';
import type { Frame } from './frame';
import { boundsOf, grow, multiply, pixelRect, place, type Matrix, type Rect } from './matrix';
import { rotateHue, type Rgb } from './grading';
import { layoutTitle, setTextStyle, wordTimes, type TitleLayout } from './text-layout';

const SLANT = Math.tan((12 * Math.PI) / 180);

/** A run of letters that is drawn in one go. */
interface Run { text: string; line: number; word: number; letter: number; x: number; w: number; /** Up to the next run. */ advance: number }
interface PlacedRun { run: Run; m: Matrix; opacity: number; /** ems */ blur: number; fill: string | CanvasGradient }

/** Placement of a title from its properties and keyframes, without animations. In project pixels. */
export function titlePlacement(t: Title, local: number, W: number, H: number) {
  const grown = t.keyframes?.size?.length ? propAt(t, 'size', local, t.size) / t.size : 1;
  return { x: propAt(t, 'x', local, 0.5) * W, y: propAt(t, 'y', local, 0.5) * H, rotation: propAt(t, 'rotation', local, 0), scale: Math.max(0, propAt(t, 'scale', local, 1) * grown) };
}

export function drawTitle(f: Frame, ctx: Ctx2D, a: ActiveItem<Title>) {
  const t = a.item, alpha = clamp(propAt(t, 'opacity', a.local, 1)) * a.fade;
  if (alpha <= 0 || !t.text.trim()) return;
  const layout = layoutTitle(t, f.cp.project, ctx);
  const p = titlePlacement(t, a.local, f.W, f.H);
  if (p.scale <= 0) return;
  const m = multiply(f.base, place(p.x, p.y, p.rotation, p.scale, p.scale));
  const motion = titleMotion(t, { local: a.local, len: a.len, step: 1 / f.cp.fps });
  const spoken = highlightAt(t, layout, a.local + 0.5 / f.cp.fps, a.len);
  const blend = t.blend && t.blend !== 'normal' ? t.blend : null;
  const blur = Math.max(0, propAt(t, 'blur', a.local, 0));

  const layered = !!(t.shadow && t.shadow.opacity > 0) || !!(t.glow && t.glow.amount > 0) || blur > 0 || !!blend || (alpha < 1 && !!(t.stroke?.width || t.box));
  if (!layered) {
    ctx.save();
    ctx.globalAlpha = alpha;
    paint(f, ctx, t, layout, m, motion, spoken, 'all');
    ctx.restore();
    return;
  }
  const kept = titleStore(f.env);
  const old = kept.get(t.id);
  const phase = spoken ? `${spoken.word}:${spoken.pop < 1 ? spoken.pop : 1}` : '';
  const moving = !!motion || blur > 0;
  let picture = old;
  if (!old || moving || old.moving || old.title !== t || old.layout !== layout || old.phase !== phase || old.canvas !== `${f.w}x${f.h}` || old.m.some((v, i) => Math.abs(v - m[i]) > 1e-6)) {
    if (old) { f.env.release(old.surface); kept.delete(t.id); }
    const made = compose(f, t, layout, m, motion, spoken, blur);
    if (!made) return;
    picture = { ...made, moving, title: t, layout, m, phase, canvas: `${f.w}x${f.h}`, used: 0 };
    kept.set(t.id, picture);
  }
  picture!.used = f.serial;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  if (blend) ctx.globalCompositeOperation = blend === 'add' ? 'lighter' : blend;
  ctx.drawImage(picture!.surface.image, picture!.x, picture!.y);
  ctx.restore();
}

// ---------------------------------------------------------------- finished titles

/** A title with shadow, glow and so on as one picture. It is kept while the title stands still. */
interface Finished { /** Made in the middle of an animation: right for that one frame only. */ moving: boolean; title: Title; layout: TitleLayout; m: Matrix; phase: string; canvas: string; used: number; surface: Surface; x: number; y: number }
const stores = new WeakMap<RenderEnv, Map<string, Finished>>();
function titleStore(env: RenderEnv) {
  let s = stores.get(env);
  if (!s) stores.set(env, (s = new Map()));
  return s;
}
/** Gives back the pictures of titles that were not in this frame. */
export function sweepTitles(f: Frame) {
  const kept = stores.get(f.env);
  if (!kept) return;
  for (const [id, p] of kept) if (p.used !== f.serial) { f.env.release(p.surface); kept.delete(id); }
}

function compose(f: Frame, t: Title, layout: TitleLayout, m: Matrix, motion: TitleMotion | null, spoken: Spoken | null, blur: number): { surface: Surface; x: number; y: number } | null {
  const { env } = f;
  const px = layout.em * Math.hypot(m[0], m[1]);
  const shadow = t.shadow && t.shadow.opacity > 0 ? t.shadow : null, glow = t.glow && t.glow.amount > 0 ? t.glow : null;
  const around = Math.max(shadow ? (Math.max(Math.abs(shadow.x), Math.abs(shadow.y)) + shadow.blur * 1.6) * px : 0, glow ? 1.5 * px : 0) + blur * f.h * 0.16;
  const ink = boundsOf(m, inkBounds(t, layout, motion));
  const area = pixelRect(grow(ink, around), { x: 0, y: 0, w: f.w, h: f.h });
  if (!area) return null;
  const shift = (s: Surface, r: Rect, what: 'box' | 'text' | 'all') => { paint(f, s.ctx, t, layout, multiply([1, 0, 0, 1, -r.x, -r.y], m), motion, spoken, what); };
  // Large enough for shadows of letters outside the picture.
  const textArea = pixelRect(ink, { x: -around, y: -around, w: f.w + 2 * around, h: f.h + 2 * around });
  let out = env.surface(area.w, area.h);
  if (!shadow && !glow) shift(out, area, 'all');
  else if (textArea) {
    const text = env.surface(textArea.w, textArea.h);
    shift(text, textArea, 'text');
    if (t.box || spoken) shift(out, area, 'box');
    const local: Rect = { x: textArea.x - area.x, y: textArea.y - area.y, w: textArea.w, h: textArea.h };
    const soft = (sigma: number, color: string, dx: number, dy: number) =>
      drawSoftShape(env, out.ctx, { ...local, x: local.x + dx, y: local.y + dy }, sigma, color, (c, base) =>
        reduced(env, text, base[0], (p) => c.drawImage(p.image, local.x + dx, local.y + dy, local.w, local.h)));
    if (glow) {
      soft(0.4 * px, rgba(glow.color, 0.85 * glow.amount), 0, 0);
      soft(0.13 * px, rgba(glow.color, 0.9 * glow.amount), 0, 0);
      soft(0.035 * px, rgba(glow.color, glow.amount), 0, 0);
    }
    if (shadow) {
      // The offset turns with the title.
      const u = [m[0] * layout.em, m[1] * layout.em], v = [m[2] * layout.em, m[3] * layout.em];
      soft((shadow.blur * px) / 2, rgba(shadow.color, shadow.opacity), shadow.x * u[0] + shadow.y * v[0], shadow.x * u[1] + shadow.y * v[1]);
    }
    out.ctx.drawImage(text.image, local.x, local.y);
    env.release(text);
  }
  if (blur > 0) {
    const soft = env.surface(area.w, area.h);
    drawBlurred(env, soft.ctx, out, area.w, area.h, blurSigma(blur, f.h), false);
    env.release(out);
    out = soft;
  }
  return { surface: out, x: area.x, y: area.y };
}

/** Blur strength 0..1 (keyframe `blur`, hidden areas) as a Gaussian for a picture of height `h`. */
export const blurSigma = (amount: number, h: number) => clamp(amount) * h * 0.05;

/** Where ink can be, generously: letters may be taller or wider than the font says, and animations move them. */
function inkBounds(t: Title, l: TitleLayout, motion: TitleMotion | null): Rect {
  const room = 0.45 + (t.stroke?.width ?? 0) + (motion ? 2.6 : 0) + (t.highlight && t.highlight.mode !== 'none' ? 0.3 : 0);
  const r = grow(l.text, room * l.em), b = l.box;
  const x = Math.min(r.x, b.x), y = Math.min(r.y, b.y);
  const all = { x, y, w: Math.max(r.x + r.w, b.x + b.w) - x, h: Math.max(r.y + r.h, b.y + b.h) - y };
  // Letters that spread apart leave the block sideways.
  return motion?.layers.some((s) => s.unit === 'letter') ? { x: all.x - l.text.w * 0.25, y: all.y, w: all.w + l.text.w * 0.5, h: all.h } : all;
}

// ---------------------------------------------------------------- spoken word

interface Spoken { /** -1 before the first one. */ word: number; /** 0..1 shortly after the word begins */ pop: number }
function highlightAt(t: Title, layout: TitleLayout, time: number, len: number): Spoken | null {
  if (!t.highlight || t.highlight.mode === 'none' || !layout.words.length) return null;
  const times = wordTimes(layout, len, t.wordTimes);
  if (time < times[0][0]) return { word: -1, pop: 0 };
  let word = 0;
  while (word < times.length - 1 && times[word][1] <= time) word++;
  return { word, pop: clamp((time - times[word][0]) / 0.14) };
}

// ---------------------------------------------------------------- painting

const UNITS: TextUnit[] = ['block', 'line', 'word', 'letter'];

function runsOf(l: TitleLayout, unit: TextUnit): Run[] {
  if (unit === 'block' || unit === 'line') return l.lines.map((line, i) => ({ text: line.text, line: i, word: -1, letter: -1, x: line.x, w: line.w, advance: line.w }));
  const words = l.words.map((w, i): Run => {
    const next = l.words[i + 1];
    return { text: w.text, line: w.line, word: i, letter: -1, x: w.x, w: w.w, advance: next && next.line === w.line && next.x > w.x ? next.x - w.x : w.w };
  });
  if (unit === 'word') return words;
  let count = 0;
  return l.lines.flatMap((line, i) => (line.joined
    ? words.filter((w) => w.line === i).map((w) => ({ ...w, letter: count++ }))
    : line.glyphs.filter((g) => g.word >= 0).map((g): Run => ({ text: g.text, line: i, word: g.word, letter: count++, x: g.x, w: g.w - l.spacing, advance: g.w }))));
}

function placeRuns(ctx: Ctx2D, t: Title, l: TitleLayout, motion: TitleMotion | null, spoken: Spoken | null): PlacedRun[] {
  const { em } = l, layers: TextLayerMotion[] = [...(motion?.layers ?? [])];
  const mode = spoken ? t.highlight!.mode : 'none';
  const finest = UNITS[Math.max(0, mode !== 'none' ? 2 : 0, ...layers.map((s) => UNITS.indexOf(s.unit)))];
  const runs = runsOf(l, finest);
  const letters = runs.length;
  const pieceOf = (r: Run, unit: TextUnit): TextPiece => {
    const half = l.text.w / 2 / em, line = l.lines[r.line];
    const at = (i: number, n: number, x: number, w: number): TextPiece => ({ i, n, x: (x + w / 2) / em, y: line.y / em, half });
    if (unit === 'block') return { i: 0, n: 1, x: 0, y: 0, half };
    if (unit === 'line') return at(r.line, l.lines.length, line.x, line.w);
    const w = l.words[r.word];
    if (unit === 'word') return at(r.word, l.words.length, w.x, w.w);
    return at(r.letter, letters, r.x, r.w);
  };
  const base = baseFill(ctx, t, l), marked = t.highlight?.color ?? t.color;
  return runs.map((run) => {
    let m: Matrix = [1, 0, 0, 1, 0, 0], opacity = 1, blur = 0, hue = 0, fill = base;
    const turn = (p: TextPiece, dx: number, dy: number, rotation: number, sx: number, sy: number) => {
      m = multiply(m, multiply(place((p.x + dx) * em, (p.y + dy) * em, rotation, sx, sy), [1, 0, 0, 1, -p.x * em, -p.y * em]));
    };
    for (const layer of layers) {
      const p = pieceOf(run, layer.unit), s = layer.at(p);
      turn(p, s.dx, s.dy, s.rotation, s.scale * s.stretchX, s.scale * s.stretchY);
      opacity *= s.opacity; blur += s.blur; hue += s.hue;
    }
    if (hue) fill = turnedHue(t.color, hue);
    if (spoken && mode !== 'box') {
      const now = run.word === spoken.word;
      if (now) fill = marked;
      if (now && mode === 'pop') {
        // Long words grow less, so that they never touch their neighbours.
        const grown = 1 + Math.min(0.12, (0.15 * em) / l.words[run.word].w) * easeOut(spoken.pop);
        turn(pieceOf(run, 'word'), 0, 0, 0, grown, grown);
      }
      if (mode === 'reveal' && run.word >= spoken.word) {
        opacity *= now ? easeOut(spoken.pop) : 0;
        if (now) turn(pieceOf(run, 'word'), 0, 0.16 * (1 - easeOut(spoken.pop)), 0, 1, 1);
      }
    }
    return { run, m, opacity, blur, fill };
  });
}

function baseFill(ctx: Ctx2D, t: Title, l: TitleLayout): string | CanvasGradient {
  if (!t.gradient) return t.color;
  const a = (t.gradient.angle * Math.PI) / 180, { w, h } = l.text;
  // 0 degrees runs from left to right, 90 from top to bottom; the ends touch the corners.
  const dx = Math.cos(a), dy = Math.sin(a), reach = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
  const g = ctx.createLinearGradient(-dx * reach, -dy * reach, dx * reach, dy * reach);
  g.addColorStop(0, t.gradient.from);
  g.addColorStop(1, t.gradient.to);
  return g;
}

/** Colours of the rainbow, as bright as the title's colour allows. */
function turnedHue(color: string, degrees: number): string {
  let c = parseHex(color).map((v) => v / 255) as Rgb;
  // White and grey have no hue to turn, so they start from a warm red.
  if (Math.max(...c) - Math.min(...c) < 0.15) c = [1, 0.36, 0.42];
  const [r, g, b] = rotateHue(c, degrees).map((v) => Math.round(clamp(v) * 255));
  return `rgb(${r},${g},${b})`;
}

function paint(f: Frame, ctx: Ctx2D, t: Title, l: TitleLayout, m: Matrix, motion: TitleMotion | null, spoken: Spoken | null, what: 'box' | 'text' | 'all') {
  const alpha = ctx.globalAlpha;
  ctx.save();
  ctx.setTransform(...m);
  if (motion && (motion.from > 0 || motion.to < 1)) {
    const b = grow(l.box, 0.35 * l.em);
    ctx.beginPath();
    ctx.rect(b.x + b.w * motion.from, b.y - l.em, b.w * (motion.to - motion.from), b.h + 2 * l.em);
    ctx.clip();
  }
  const runs = what === 'box' && !motion?.layers.some((s) => s.unit === 'block') && t.highlight?.mode !== 'box' ? [] : placeRuns(ctx, t, l, motion, spoken);
  if (what !== 'text') {
    if (t.box && t.box.opacity > 0) paintBox(ctx, t, l, m, motion, alpha);
    if (spoken && t.highlight!.mode === 'box') paintMark(ctx, t, l, m, runs, spoken, alpha);
  }
  if (what !== 'box') {
    setTextStyle(ctx, l.font, l.spacing);
    const strokes = t.stroke && t.stroke.width > 0 ? [true, false] : [false];
    // All outlines first, so that no outline covers its neighbour's letter.
    for (const outline of strokes) l.lines.forEach((line, i) => {
      ctx.save();
      if (motion?.cut) {
        ctx.setTransform(...m);
        ctx.beginPath();
        ctx.rect(l.text.x - l.em, line.y - l.cap / 2 - 0.36 * l.em, l.text.w + 2 * l.em, l.cap + 0.66 * l.em);
        ctx.clip();
      }
      ctx.direction = line.rtl ? 'rtl' : 'ltr';
      for (const r of runs) if (r.run.line === i) paintRun(f, ctx, t, l, m, r, outline, alpha);
      ctx.restore();
    });
    if (motion?.cursor != null) paintCursor(ctx, t, l, m, motion.cursor, alpha);
  }
  ctx.restore();
}

function paintRun(f: Frame, ctx: Ctx2D, t: Title, l: TitleLayout, m: Matrix, r: PlacedRun, outline: boolean, alpha: number) {
  if (r.opacity <= 0.002) return;
  const { run } = r, line = l.lines[run.line], full = multiply(m, r.m), sigma = r.blur * l.em * Math.hypot(full[0], full[1]);
  const letters = (c: Ctx2D, at: Matrix) => {
    c.setTransform(...(l.slant ? multiply(at, [1, 0, -SLANT, 1, SLANT * line.baseline, 0]) : at));
    if (outline) {
      c.strokeStyle = t.stroke!.color;
      c.lineWidth = 2 * t.stroke!.width * l.em;
      c.lineJoin = 'round';
      c.strokeText(run.text, run.x, line.baseline);
    } else {
      c.fillStyle = r.fill;
      c.fillText(run.text, run.x, line.baseline);
    }
    if (t.underline) {
      c.setTransform(...at);
      const thick = 0.075 * l.em, y = line.baseline + 0.13 * l.em;
      if (outline) c.strokeRect(run.x, y, run.advance, thick);
      else c.fillRect(run.x, y, run.advance, thick);
    }
  };
  if (sigma < 0.3) {
    ctx.globalAlpha = alpha * r.opacity;
    letters(ctx, full);
    return;
  }
  const area = pixelRect(grow(boundsOf(full, grow({ x: run.x, y: line.y - l.cap / 2, w: run.w, h: l.cap }, 0.4 * l.em)), 3 * sigma), { x: -2 * f.w, y: -2 * f.h, w: 5 * f.w, h: 5 * f.h });
  if (!area) return;
  const s = f.env.surface(area.w, area.h);
  setTextStyle(s.ctx, l.font, l.spacing);
  s.ctx.direction = line.rtl ? 'rtl' : 'ltr';
  letters(s.ctx, multiply([1, 0, 0, 1, -area.x, -area.y], full));
  ctx.setTransform(1, 0, 0, 1, area.x, area.y);
  ctx.globalAlpha = alpha * r.opacity;
  drawBlurred(f.env, ctx, s, area.w, area.h, sigma, false);
  f.env.release(s);
}

function paintBox(ctx: Ctx2D, t: Title, l: TitleLayout, m: Matrix, motion: TitleMotion | null, alpha: number) {
  const b = t.box!, { em } = l;
  // The box follows movements of the whole title; for lines, words and letters it only fades.
  let at = m, seen = motion && motion.to === 1 && motion.from === 0 ? motion.around : 1;
  for (const layer of motion?.layers ?? []) {
    if (layer.unit !== 'block') continue;
    const s = layer.at({ i: 0, n: 1, x: 0, y: 0, half: 0 });
    at = multiply(at, place(s.dx * em, s.dy * em, s.rotation, s.scale * s.stretchX, s.scale * s.stretchY));
    seen = Math.min(seen, s.opacity);
  }
  ctx.save();
  ctx.setTransform(...at);
  ctx.globalAlpha = alpha * seen;
  ctx.fillStyle = rgba(b.color, b.opacity);
  ctx.beginPath();
  const boxes = b.mode === 'line'
    ? l.lines.filter((line) => line.w > 0).map((line) => ({ x: line.x - b.padX * em, y: line.y - l.cap / 2 - b.padY * em, w: line.w + 2 * b.padX * em, h: l.cap + 2 * b.padY * em }))
    : [l.box];
  // One path, so that boxes that touch do not get darker where they overlap.
  for (const r of boxes) ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(b.radius * em, r.h / 2, r.w / 2));
  ctx.fill();
  ctx.restore();
}

/** The box behind the word being spoken. */
function paintMark(ctx: Ctx2D, t: Title, l: TitleLayout, m: Matrix, runs: PlacedRun[], spoken: Spoken, alpha: number) {
  const moved = runs.find((r) => r.run.word === spoken.word);
  if (!moved || moved.opacity <= 0) return;
  const word = l.words[spoken.word], line = l.lines[word.line], { em } = l;
  const grown = lerp(0.86, 1, easeOut(spoken.pop)), px = 0.17 * em, py = 0.2 * em;
  const w = word.w + 2 * px, h = l.cap + 2 * py;
  ctx.save();
  ctx.setTransform(...multiply(multiply(m, moved.m), place(word.x + word.w / 2, line.y, 0, grown, grown)));
  ctx.globalAlpha = alpha * moved.opacity * easeOut(spoken.pop);
  ctx.fillStyle = t.highlight!.color;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 0.16 * em);
  ctx.fill();
  ctx.restore();
}

function paintCursor(ctx: Ctx2D, t: Title, l: TitleLayout, m: Matrix, typed: number, alpha: number) {
  const letters = l.lines.flatMap((line, i) => line.glyphs.filter((g) => g.word >= 0).map((g) => ({ g, i })));
  const at = letters[Math.min(letters.length, Math.ceil(typed * letters.length)) - 1];
  if (!at) return;
  const line = l.lines[at.i], x = line.rtl ? at.g.x - 0.1 * l.em : at.g.x + at.g.w + 0.05 * l.em;
  ctx.setTransform(...m);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = t.gradient?.to ?? t.color;
  ctx.fillRect(x, line.y - l.cap / 2 - 0.12 * l.em, 0.07 * l.em, l.cap + 0.24 * l.em);
}
