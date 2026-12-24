import type { CanvasKit } from 'canvaskit-wasm';
import type { Shape, ShapeKind } from '../model/types.ts';
import { parseColor, UNITS } from './engine.ts';

/** Vector shapes. The outlines are SVG paths, so the editor can show them as icons too. */

export interface ShapeInfo {
  kind: ShapeKind;
  label: string;
  w: number;
  h: number;
  fill: string | null;
  stroke: { color: string; width: number } | null;
  radius?: number;
  points?: number;
}

const ACCENT = '#ffb224';

export const SHAPES: readonly ShapeInfo[] = [
  { kind: 'rect', label: 'Rectangle', w: 0.5, h: 0.3, fill: ACCENT, stroke: null, radius: 0.02 },
  { kind: 'ellipse', label: 'Circle', w: 0.35, h: 0.35, fill: ACCENT, stroke: null },
  { kind: 'frame', label: 'Frame', w: 0.6, h: 0.36, fill: null, stroke: { color: '#ff4d3d', width: 0.012 }, radius: 0.02 },
  { kind: 'circleHand', label: 'Drawn circle', w: 0.42, h: 0.28, fill: null, stroke: { color: '#ff4d3d', width: 0.014 } },
  { kind: 'arrow', label: 'Arrow', w: 0.42, h: 0.2, fill: '#ff4d3d', stroke: null },
  { kind: 'curvedArrow', label: 'Curved arrow', w: 0.36, h: 0.3, fill: null, stroke: { color: '#ff4d3d', width: 0.022 } },
  { kind: 'line', label: 'Line', w: 0.5, h: 0.02, fill: null, stroke: { color: '#ffffff', width: 0.01 } },
  { kind: 'underline', label: 'Swoosh', w: 0.5, h: 0.06, fill: null, stroke: { color: ACCENT, width: 0.014 } },
  { kind: 'bubble', label: 'Speech bubble', w: 0.5, h: 0.34, fill: '#ffffff', stroke: null, radius: 0.05 },
  { kind: 'burst', label: 'Burst', w: 0.42, h: 0.42, fill: ACCENT, stroke: null, points: 14 },
  { kind: 'star', label: 'Star', w: 0.34, h: 0.34, fill: ACCENT, stroke: null, points: 5 },
  { kind: 'heart', label: 'Heart', w: 0.34, h: 0.32, fill: '#ff4d6d', stroke: null },
  { kind: 'triangle', label: 'Triangle', w: 0.32, h: 0.28, fill: ACCENT, stroke: null },
  { kind: 'polygon', label: 'Hexagon', w: 0.34, h: 0.34, fill: ACCENT, stroke: null, points: 6 },
  { kind: 'check', label: 'Check mark', w: 0.26, h: 0.2, fill: null, stroke: { color: '#3ecf6e', width: 0.04 } },
  { kind: 'cross', label: 'Cross', w: 0.22, h: 0.22, fill: null, stroke: { color: '#ff4d3d', width: 0.04 } },
  { kind: 'progress', label: 'Progress bar', w: 1.6, h: 0.014, fill: ACCENT, stroke: null, radius: 0.007 },
];

const f = (n: number) => n.toFixed(2);

function ring(count: number, at: (i: number) => [number, number]): string {
  let d = '';
  for (let i = 0; i < count; i++) {
    const [x, y] = at(i);
    d += `${i ? 'L' : 'M'}${f(x)} ${f(y)}`;
  }
  return `${d}Z`;
}

function roundRect(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (r < 0.01) return `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
  return `M${f(x + r)} ${f(y)}h${f(w - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}v${f(h - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}h${f(2 * r - w)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}v${f(2 * r - h)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}Z`;
}

/** Outline around the origin for a box of w × h. Open paths are only stroked. */
export function shapePath(kind: ShapeKind, w: number, h: number, options: { radius?: number; points?: number } = {}): { d: string; open: boolean } {
  const x = -w / 2;
  const y = -h / 2;
  const closed = (d: string) => ({ d, open: false });
  const open = (d: string) => ({ d, open: true });
  switch (kind) {
    case 'ellipse':
      return closed(`M${f(x)} 0a${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(w)} 0a${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(-w)} 0Z`);
    case 'triangle':
      return closed(`M0 ${f(y)}L${f(-x)} ${f(-y)}L${f(x)} ${f(-y)}Z`);
    case 'star':
    case 'burst': {
      const n = Math.max(3, Math.min(60, Math.round(options.points ?? (kind === 'star' ? 5 : 14))));
      const inner = kind === 'star' ? (n === 5 ? 0.4 : 0.52) : 0.78;
      return closed(ring(n * 2, (i) => {
        const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 ? inner : 1;
        return [(Math.cos(a) * r * w) / 2, (Math.sin(a) * r * h) / 2];
      }));
    }
    case 'polygon': {
      const n = Math.max(3, Math.min(24, Math.round(options.points ?? 6)));
      return closed(ring(n, (i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        return [(Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2];
      }));
    }
    case 'heart': {
      const s = (px: number, py: number) => `${f(px * w)} ${f(py * h)}`;
      return closed(`M${s(0, 0.5)}C${s(-0.18, 0.33)} ${s(-0.5, 0.12)} ${s(-0.5, -0.18)}C${s(-0.5, -0.38)} ${s(-0.36, -0.5)} ${s(-0.24, -0.5)}C${s(-0.13, -0.5)} ${s(-0.04, -0.43)} ${s(0, -0.32)}C${s(0.04, -0.43)} ${s(0.13, -0.5)} ${s(0.24, -0.5)}C${s(0.36, -0.5)} ${s(0.5, -0.38)} ${s(0.5, -0.18)}C${s(0.5, 0.12)} ${s(0.18, 0.33)} ${s(0, 0.5)}Z`);
    }
    case 'line':
      return open(`M${f(x)} 0L${f(-x)} 0`);
    case 'underline':
      return open(`M${f(x)} ${f(h * 0.2)}C${f(x + w * 0.3)} ${f(-h * 0.45)} ${f(x + w * 0.65)} ${f(-h * 0.4)} ${f(-x)} ${f(-h * 0.1)}C${f(x + w * 0.7)} ${f(-h * 0.05)} ${f(x + w * 0.42)} ${f(h * 0.1)} ${f(x + w * 0.24)} ${f(h * 0.5)}`);
    case 'circleHand':
      return open(`M${f(w * 0.2)} ${f(-h * 0.46)}C${f(-w * 0.2)} ${f(-h * 0.56)} ${f(-w * 0.52)} ${f(-h * 0.28)} ${f(-w * 0.5)} ${f(h * 0.04)}C${f(-w * 0.48)} ${f(h * 0.36)} ${f(-w * 0.16)} ${f(h * 0.52)} ${f(w * 0.12)} ${f(h * 0.48)}C${f(w * 0.42)} ${f(h * 0.44)} ${f(w * 0.53)} ${f(h * 0.16)} ${f(w * 0.48)} ${f(-h * 0.1)}C${f(w * 0.43)} ${f(-h * 0.38)} ${f(w * 0.12)} ${f(-h * 0.52)} ${f(-w * 0.18)} ${f(-h * 0.4)}`);
    case 'arrow': {
      const head = Math.min(w * 0.6, h * 0.95);
      const t = h * 0.2;
      return closed(`M${f(x)} ${f(-t)}L${f(-x - head)} ${f(-t)}L${f(-x - head)} ${f(y)}L${f(-x)} 0L${f(-x - head)} ${f(-y)}L${f(-x - head)} ${f(t)}L${f(x)} ${f(t)}Z`);
    }
    case 'curvedArrow':
      return open(`M${f(x)} ${f(-y * 0.9)}C${f(x)} ${f(y * 0.7)} ${f(w * 0.1)} ${f(y)} ${f(-x)} ${f(y * 0.35)}M${f(-x - w * 0.24)} ${f(y * 0.98)}L${f(-x)} ${f(y * 0.35)}L${f(-x - w * 0.3)} ${f(h * 0.13)}`);
    case 'bubble': {
      const body = h * 0.8;
      const r = Math.max(0, Math.min((options.radius ?? 0.05) * UNITS, w / 2, body / 2));
      const b = y + body;
      const tail = Math.min(w * 0.16, w - 2 * r);
      const tx = x + Math.max(r, w * 0.2);
      return closed(`M${f(x + r)} ${f(y)}L${f(-x - r)} ${f(y)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}L${f(-x)} ${f(b - r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}L${f(tx + tail)} ${f(b)}L${f(tx - tail * 0.2)} ${f(-y)}L${f(tx)} ${f(b)}L${f(x + r)} ${f(b)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}L${f(x)} ${f(y + r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}Z`);
    }
    case 'check':
      return open(`M${f(x)} ${f(h * 0.02)}L${f(-w * 0.14)} ${f(-y)}L${f(-x)} ${f(y)}`);
    case 'cross':
      return open(`M${f(x)} ${f(y)}L${f(-x)} ${f(-y)}M${f(-x)} ${f(y)}L${f(x)} ${f(-y)}`);
    default:
      return closed(roundRect(x, y, w, h, (options.radius ?? 0) * UNITS));
  }
}

export interface ShapeImage {
  pixels: Uint8Array;
  width: number;
  height: number;
  /** Size in units, including room for outline and shadow. */
  w: number;
  h: number;
}

export function drawShape(ck: CanvasKit, shape: Shape, scale: number, width = shape.w): ShapeImage | null {
  const w = Math.max(1, width * UNITS);
  const h = Math.max(1, shape.h * UNITS);
  const { d, open } = shapePath(shape.kind, w, h, shape);
  const path = ck.Path.MakeFromSVGString(d);
  if (!path) return null;
  const stroke = shape.stroke && shape.stroke.width > 0 ? shape.stroke : null;
  const strokeWidth = stroke ? stroke.width * UNITS : 0;
  const shadow = shape.shadow && shape.shadow.opacity > 0 ? shape.shadow : null;
  const blur = shadow ? shadow.size * UNITS : 0;
  const pad = strokeWidth * 1.1 + blur * 2 + 3;
  const boxW = w + pad * 2;
  const boxH = h + pad * 2;
  const k = Math.min(scale, 4096 / boxW, 4096 / boxH);
  const pw = Math.max(2, Math.ceil(boxW * k));
  const ph = Math.max(2, Math.ceil(boxH * k));
  const surface = ck.MakeSurface(pw, ph);
  if (!surface) { path.delete(); return null; }
  const canvas = surface.getCanvas();
  canvas.clear(ck.TRANSPARENT);
  canvas.translate(pw / 2, ph / 2);
  canvas.scale(k, k);
  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  if (shadow) {
    const layer = new ck.Paint();
    const filter = ck.ImageFilter.MakeDropShadow(0, blur * 0.35, blur * 0.5, blur * 0.5, ck.Color4f(0, 0, 0, shadow.opacity), null);
    layer.setImageFilter(filter);
    canvas.saveLayer(layer);
    filter.delete();
    layer.delete();
  }
  if (shape.fill && !open) {
    paint.setStyle(ck.PaintStyle.Fill);
    paint.setColor(ck.Color4f(...parseColor(shape.fill, shape.fillOpacity ?? 1)));
    canvas.drawPath(path, paint);
  }
  if (stroke) {
    paint.setStyle(ck.PaintStyle.Stroke);
    paint.setStrokeWidth(strokeWidth);
    paint.setStrokeCap(ck.StrokeCap.Round);
    paint.setStrokeJoin(ck.StrokeJoin.Round);
    paint.setColor(ck.Color4f(...parseColor(stroke.color)));
    canvas.drawPath(path, paint);
  }
  if (shadow) canvas.restore();
  const snapshot = surface.makeImageSnapshot();
  const pixels = snapshot.readPixels(0, 0, {
    width: pw, height: ph, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.SRGB,
  }) as Uint8Array | null;
  snapshot.delete();
  surface.delete();
  paint.delete();
  path.delete();
  return pixels ? { pixels, width: pw, height: ph, w: pw / k, h: ph / k } : null;
}
