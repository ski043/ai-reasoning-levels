// Shapes and mask outlines as canvas paths. Boxes are centred on 0, 0.
import type { Mask, Shape, ShapeType } from '../types';
import { clamp } from './draw';
import { rgba, type Ctx2D } from './env';
import type { Rect } from './matrix';

export interface ShapeInfo { id: ShapeType; name: string; category: string; /** Good starting values. */ shape: Shape }

const FILL = '#ffd23f', LINE = '#ff4d4d';
export const SHAPES: ShapeInfo[] = [
  { id: 'rect', name: 'Rectangle', category: 'Basic', shape: { type: 'rect', w: 0.5, h: 0.3, fill: FILL, radius: 0 } },
  { id: 'ellipse', name: 'Circle', category: 'Basic', shape: { type: 'ellipse', w: 0.3, h: 0.3, fill: FILL } },
  { id: 'triangle', name: 'Triangle', category: 'Basic', shape: { type: 'triangle', w: 0.32, h: 0.28, fill: FILL } },
  { id: 'ring', name: 'Ring', category: 'Basic', shape: { type: 'ring', w: 0.3, h: 0.3, stroke: LINE, strokeWidth: 0.014 } },
  { id: 'line', name: 'Line', category: 'Point at it', shape: { type: 'line', w: 0.4, h: 0.02, stroke: '#ffffff', strokeWidth: 0.01 } },
  { id: 'arrow', name: 'Arrow', category: 'Point at it', shape: { type: 'arrow', w: 0.36, h: 0.18, fill: LINE } },
  { id: 'curvedArrow', name: 'Curved arrow', category: 'Point at it', shape: { type: 'curvedArrow', w: 0.34, h: 0.22, stroke: LINE, strokeWidth: 0.018 } },
  { id: 'underline', name: 'Underline', category: 'Point at it', shape: { type: 'underline', w: 0.5, h: 0.05, stroke: FILL, strokeWidth: 0.014 } },
  { id: 'bubble', name: 'Speech bubble', category: 'Say it', shape: { type: 'bubble', w: 0.42, h: 0.28, fill: '#ffffff', radius: 0.24 } },
  { id: 'burst', name: 'Burst', category: 'Say it', shape: { type: 'burst', w: 0.34, h: 0.34, fill: LINE } },
  { id: 'check', name: 'Check mark', category: 'Say it', shape: { type: 'check', w: 0.24, h: 0.2, stroke: '#3ddc84', strokeWidth: 0.036 } },
  { id: 'cross', name: 'Cross', category: 'Say it', shape: { type: 'cross', w: 0.2, h: 0.2, stroke: LINE, strokeWidth: 0.036 } },
  { id: 'star', name: 'Star', category: 'Say it', shape: { type: 'star', w: 0.28, h: 0.28, fill: FILL } },
  { id: 'heart', name: 'Heart', category: 'Say it', shape: { type: 'heart', w: 0.28, h: 0.26, fill: '#ff3b5c' } },
  { id: 'progress', name: 'Progress bar', category: 'Moving', shape: { type: 'progress', w: 1.4, h: 0.016, fill: LINE, radius: 0.5 } },
];

export interface MaskInfo { id: Mask['type']; name: string; category: string; mask: Mask }
const mask = (type: Mask['type'], w: number, h: number, extra: Partial<Mask> = {}): Mask => ({ type, x: 0.5, y: 0.5, w, h, rotation: 0, feather: 0, ...extra });
/** The circle is round on a 16:9 picture. */
export const MASKS: MaskInfo[] = [
  { id: 'ellipse', name: 'Circle', category: 'Mask', mask: mask('ellipse', 0.5, 0.889) },
  { id: 'rect', name: 'Rectangle', category: 'Mask', mask: mask('rect', 0.7, 0.7, { radius: 0.1 }) },
  { id: 'linear', name: 'Split', category: 'Mask', mask: mask('linear', 1, 1) },
  { id: 'heart', name: 'Heart', category: 'Mask', mask: mask('heart', 0.6, 0.9) },
  { id: 'star', name: 'Star', category: 'Mask', mask: mask('star', 0.6, 0.95) },
];

type Point = [number, number];

function polygon(ctx: Ctx2D, points: Point[]) {
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** Star with `n` tips that touches all sides of the box. */
function star(n: number, inner: number, w: number, h: number): Point[] {
  const raw = Array.from({ length: 2 * n }, (_, i): Point => {
    const r = i % 2 ? inner : 1, a = (i * Math.PI) / n - Math.PI / 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return raw.map(([x, y]) => [((x - x0) / (x1 - x0) - 0.5) * w, ((y - y0) / (y1 - y0) - 0.5) * h]);
}

function heart(ctx: Ctx2D, w: number, h: number) {
  // Drawn in a 100 x 90 box.
  const X = (x: number) => (x / 100 - 0.5) * w, Y = (y: number) => (y / 90 - 0.5) * h;
  ctx.moveTo(X(50), Y(90));
  ctx.bezierCurveTo(X(20), Y(66), X(0), Y(48), X(0), Y(26));
  ctx.bezierCurveTo(X(0), Y(10), X(12), Y(0), X(26), Y(0));
  ctx.bezierCurveTo(X(36), Y(0), X(45), Y(5), X(50), Y(14));
  ctx.bezierCurveTo(X(55), Y(5), X(64), Y(0), X(74), Y(0));
  ctx.bezierCurveTo(X(88), Y(0), X(100), Y(10), X(100), Y(26));
  ctx.bezierCurveTo(X(100), Y(48), X(80), Y(66), X(50), Y(90));
  ctx.closePath();
}

function bubble(ctx: Ctx2D, w: number, h: number, radius: number) {
  // The tail takes the lower fifth.
  const body = h * 0.8, x = -w / 2, y = -h / 2, r = Math.min(radius * Math.min(w, h), body / 2, w / 2);
  const t0 = x + Math.max(r, w * 0.18), t1 = Math.min(t0 + Math.min(w * 0.2, h * 0.34), x + w - r);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + body - r); ctx.arcTo(x + w, y + body, x + w - r, y + body, r);
  ctx.lineTo(t1, y + body);
  ctx.quadraticCurveTo(t0 + (t1 - t0) * 0.35, y + body + h * 0.05, t0 - w * 0.04, y + h);
  ctx.quadraticCurveTo(t0 + (t1 - t0) * 0.1, y + body + h * 0.07, t0, y + body);
  ctx.lineTo(x + r, y + body); ctx.arcTo(x, y + body, x, y + body - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** Adds a closed outline. `radius` is a part of the shorter side. */
export function outline(ctx: Ctx2D, type: ShapeType | Mask['type'], w: number, h: number, radius = 0) {
  switch (type) {
    case 'ellipse': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI); ctx.closePath(); break;
    case 'triangle': polygon(ctx, [[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]); break;
    case 'star': polygon(ctx, star(5, 0.45, w, h)); break;
    case 'burst': polygon(ctx, star(14, 0.8, w, h)); break;
    case 'heart': heart(ctx, w, h); break;
    case 'bubble': bubble(ctx, w, h, radius); break;
    case 'arrow': {
      const head = Math.min(h * 0.85, w * 0.55), shaft = h * 0.2, x = w / 2 - head;
      polygon(ctx, [[-w / 2, -shaft], [x, -shaft], [x, -h / 2], [w / 2, 0], [x, h / 2], [x, shaft], [-w / 2, shaft]]);
      break;
    }
    default: {
      const r = clamp(radius, 0, 0.5) * Math.min(w, h);
      if (r > 0) ctx.roundRect(-w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h);
    }
  }
}

/** The outline of a 1 x 1 shape made of straight lines and Bezier curves, as a polygon. */
function flatOutline(type: ShapeType | Mask['type']): Point[] {
  const points: Point[] = [], add = (x: number, y: number) => { points.push([x, y]); };
  const bezierCurveTo = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    const [x0, y0] = points.at(-1)!;
    for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t, k = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3]; add(x0 * k[0] + x1 * k[1] + x2 * k[2] + x3 * k[3], y0 * k[0] + y1 * k[1] + y2 * k[2] + y3 * k[3]); }
  };
  outline({ moveTo: add, lineTo: add, bezierCurveTo, closePath() {} } as unknown as Ctx2D, type, 1, 1);
  return points;
}

const covers = new Map<string, number>();
/** Size of the smallest square heart or star that hides a w x h frame. Its middle lies `drop` of its size below the frame's. */
export function sizeToCover(type: 'heart' | 'star', w: number, h: number, drop: number): number {
  const key = `${type} ${w} ${h} ${drop}`;
  let size = covers.get(key);
  if (size == null) {
    size = 0;
    const shape = flatOutline(type).map(([x, y]): Point => [x, y + drop]), n = 48;
    for (let i = 0; i <= n; i++) {
      const along = i / n - 0.5;
      for (const [qx, qy] of [[along * w, -h / 2], [along * w, h / 2], [-w / 2, along * h], [w / 2, along * h]]) shape.forEach(([ax, ay], k) => {
        // Where the line from the middle to this point of the frame's edge crosses one side of the shape.
        const [bx, by] = shape[(k + 1) % shape.length], ex = bx - ax, ey = by - ay, across = qx * ey - qy * ex;
        if (Math.abs(across) < 1e-9) return;
        const at = (ax * ey - ay * ex) / across, part = (ax * qy - ay * qx) / across;
        if (at > 0 && part >= 0 && part <= 1) size = Math.max(size!, 1 / at);
      });
    }
    covers.set(key, size);
  }
  return size;
}

/** Open lines, as points to connect. null for shapes with a closed outline. */
function lineParts(type: ShapeType, w: number, h: number): Point[][] | null {
  const curve = (n: number, at: (t: number) => Point) => Array.from({ length: n + 1 }, (_, i) => at(i / n));
  switch (type) {
    case 'line': return [[[-w / 2, 0], [w / 2, 0]]];
    case 'check': return [[[-w / 2, h * 0.06], [-w * 0.14, h / 2], [w / 2, -h / 2]]];
    case 'cross': return [[[-w / 2, -h / 2], [w / 2, h / 2]], [[w / 2, -h / 2], [-w / 2, h / 2]]];
    case 'ring': return [curve(96, (t) => [Math.cos(t * 2 * Math.PI - Math.PI / 2) * (w / 2), Math.sin(t * 2 * Math.PI - Math.PI / 2) * (h / 2)])];
    case 'curvedArrow': return [curve(48, (t) => {
      // From lower left over the top to lower right, a little flatter at the start.
      const u = 1 - t, p: Point[] = [[-w / 2, h * 0.42], [-w * 0.3, -h * 0.72], [w * 0.34, -h * 0.72], [w / 2, h * 0.42]];
      const k = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
      return [p.reduce((s, q, i) => s + q[0] * k[i], 0), p.reduce((s, q, i) => s + q[1] * k[i], 0)];
    })];
    default: return null;
  }
}

/** The first part of the lines, by length. Later lines start when earlier ones are finished. */
function cutLines(parts: Point[][], amount: number): Point[][] {
  if (amount >= 1) return parts;
  const lengthOf = (p: Point[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  let left = parts.reduce((s, p) => s + lengthOf(p), 0) * clamp(amount);
  const out: Point[][] = [];
  for (const p of parts) {
    if (left <= 0) break;
    const line: Point[] = [p[0]];
    for (let i = 1; i < p.length && left > 0; i++) {
      const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), k = Math.min(1, left / (d || 1));
      line.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k]);
      left -= d;
    }
    out.push(line);
  }
  return out;
}

/** A stroke like one made with a felt pen: a slight arc, thin at both ends. */
function penStroke(ctx: Ctx2D, w: number, h: number, thick: number, amount: number) {
  const n = 40, upper: Point[] = [], lower: Point[] = [];
  for (let i = 0; i <= n * amount; i++) {
    const t = i / n, x = (t - 0.5) * w;
    const y = h * (0.28 - 0.62 * Math.sin(t * Math.PI * 0.94) + 0.2 * t), half = (thick / 2) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.94)));
    upper.push([x, y - half]); lower.push([x, y + half]);
  }
  if (upper.length > 1) polygon(ctx, [...upper, ...lower.reverse()]);
}

export interface ShapePaint { /** Project pixels per part of the picture height. */ unit: number; /** 0..1 over the item's length, for the progress bar. */ part: number; /** 0..1, how much of a line is drawn. */ draw: number }

/** Thickness of lines in project pixels. */
const thicknessOf = (s: Shape, w: number, h: number, unit: number) => (s.strokeWidth && s.strokeWidth > 0 ? s.strokeWidth * unit : 0) || (s.type === 'line' ? h : Math.min(w, h) * 0.16);

/** Draws a shape of w x h pixels around 0, 0. */
export function drawShape(ctx: Ctx2D, s: Shape, w: number, h: number, p: ShapePaint) {
  const color = s.stroke ?? s.fill ?? '#ffffff', thick = thicknessOf(s, w, h, p.unit);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const lines = lineParts(s.type, w, h);
  if (s.type === 'underline') {
    ctx.fillStyle = color;
    ctx.beginPath();
    penStroke(ctx, w, h, thick, p.draw);
    ctx.fill();
    return;
  }
  if (lines) {
    if (p.draw <= 0) return;
    const shown = cutLines(lines, p.draw);
    ctx.strokeStyle = color;
    ctx.lineWidth = thick;
    ctx.beginPath();
    for (const part of shown) {
      const closed = s.type === 'ring' && p.draw >= 1;
      part.slice(0, closed ? -1 : undefined).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (closed) ctx.closePath();
    }
    if (s.type === 'curvedArrow') arrowHead(ctx, shown[0], Math.min(thick * 3.4, h * 0.6));
    ctx.stroke();
    return;
  }
  if (s.type === 'progress') { drawProgress(ctx, s, w, h, p.part); return; }
  ctx.save();
  if (p.draw < 1) { ctx.beginPath(); ctx.rect(-w, -h, w / 2 + w * p.draw, 2 * h); ctx.clip(); }
  ctx.beginPath();
  outline(ctx, s.type, w, h, s.radius);
  const stroked = !!s.stroke && !!s.strokeWidth && s.strokeWidth > 0;
  if (s.fill || !stroked) { ctx.fillStyle = s.fill ?? '#ffffff'; ctx.fill(); }
  if (stroked) { ctx.strokeStyle = s.stroke!; ctx.lineWidth = s.strokeWidth! * p.unit; ctx.stroke(); }
  ctx.restore();
}

function arrowHead(ctx: Ctx2D, line: Point[], size: number) {
  const tip = line.at(-1)!, back = line[Math.max(0, line.length - 5)], a = Math.atan2(tip[1] - back[1], tip[0] - back[0]);
  for (const side of [2.55, -2.55]) { ctx.moveTo(tip[0], tip[1]); ctx.lineTo(tip[0] + Math.cos(a + side) * size, tip[1] + Math.sin(a + side) * size); }
}

function drawProgress(ctx: Ctx2D, s: Shape, w: number, h: number, part: number) {
  const r = clamp(s.radius ?? 0.5, 0, 0.5) * Math.min(w, h), fill = s.fill ?? '#ffffff';
  const path = () => { ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); };
  path();
  ctx.fillStyle = s.stroke ?? rgba(fill, 0.28);
  ctx.fill();
  // Cut to the bar's outline, so the filled part has a round end and never leaves the track.
  ctx.save();
  path();
  ctx.clip();
  ctx.beginPath();
  ctx.roundRect(-w / 2 - 2 * r, -h / 2, 2 * r + w * clamp(part), h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

/** Box of the shape and how far lines reach over it, in project pixels. */
export function shapeBounds(s: Shape, w: number, h: number, unit: number): Rect {
  const over = lineParts(s.type, 1, 1) || s.type === 'underline' ? thicknessOf(s, w, h, unit) * (s.type === 'curvedArrow' ? 2.6 : 0.6) : s.stroke && s.strokeWidth ? (s.strokeWidth * unit) / 2 : 0;
  return { x: -w / 2 - over, y: -h / 2 - over, w: w + 2 * over, h: h + 2 * over };
}
