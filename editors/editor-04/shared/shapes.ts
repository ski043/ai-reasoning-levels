import { roundRect } from './text.ts'

export interface ShapeDef { id: string; name: string; w: number; h: number; stroke?: boolean }

/** `w` and `h` are parts of the picture's height, so a new circle is round. */
export const SHAPES: ShapeDef[] = [
  { id: 'rect', name: 'Rectangle', w: 0.5, h: 0.3 }, { id: 'ellipse', name: 'Circle', w: 0.35, h: 0.35 },
  { id: 'triangle', name: 'Triangle', w: 0.36, h: 0.32 }, { id: 'star', name: 'Star', w: 0.36, h: 0.36 },
  { id: 'heart', name: 'Heart', w: 0.34, h: 0.32 }, { id: 'burst', name: 'Burst', w: 0.4, h: 0.4 },
  { id: 'bubble', name: 'Speech bubble', w: 0.5, h: 0.32 }, { id: 'arrow', name: 'Arrow', w: 0.42, h: 0.2 },
  { id: 'line', name: 'Line', w: 0.5, h: 0.02, stroke: true }, { id: 'ring', name: 'Ring', w: 0.35, h: 0.35, stroke: true },
  { id: 'frame', name: 'Frame', w: 0.5, h: 0.3, stroke: true }, { id: 'curve', name: 'Curved arrow', w: 0.36, h: 0.26, stroke: true },
  { id: 'check', name: 'Check', w: 0.24, h: 0.2, stroke: true }, { id: 'cross', name: 'Cross', w: 0.2, h: 0.2, stroke: true },
  { id: 'scribble', name: 'Underline', w: 0.5, h: 0.06, stroke: true }, { id: 'progress', name: 'Progress bar', w: 1.7778, h: 0.018 },
]
export const isStroke = (kind: string) => SHAPES.find((s) => s.id === kind)?.stroke ?? false

export function starPath(ctx: any, w: number, h: number, points: number, inner: number) {
  ctx.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2, r = i % 2 ? inner : 1
    const x = Math.cos(a) * r * w / 2, y = Math.sin(a) * r * h / 2
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
  }
  ctx.closePath()
}
export function heartPath(ctx: any, w: number, h: number) {
  const X = (v: number) => v * w / 2, Y = (v: number) => v * h / 2
  ctx.beginPath()
  ctx.moveTo(X(0), Y(1))
  ctx.bezierCurveTo(X(-0.35), Y(0.62), X(-1), Y(0.3), X(-1), Y(-0.36))
  ctx.bezierCurveTo(X(-1), Y(-1.02), X(-0.24), Y(-1.2), X(0), Y(-0.55))
  ctx.bezierCurveTo(X(0.24), Y(-1.2), X(1), Y(-1.02), X(1), Y(-0.36))
  ctx.bezierCurveTo(X(1), Y(0.3), X(0.35), Y(0.62), X(0), Y(1))
  ctx.closePath()
}

/** The outline of a shape around (0, 0). `lw` is the line width. */
export function shapePath(ctx: any, kind: string, w: number, h: number, radius: number, lw: number) {
  const x = -w / 2, y = -h / 2
  switch (kind) {
    case 'ellipse': case 'ring': ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.closePath(); return
    case 'triangle': ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(-x, -y); ctx.lineTo(x, -y); ctx.closePath(); return
    case 'star': starPath(ctx, w, h, 5, 0.45); return
    case 'burst': starPath(ctx, w, h, 14, 0.78); return
    case 'heart': heartPath(ctx, w, h); return
    case 'arrow': {
      const head = Math.min(w * 0.5, h * 0.95), body = h * 0.21
      ctx.beginPath(); ctx.moveTo(x, -body); ctx.lineTo(-x - head, -body); ctx.lineTo(-x - head, y); ctx.lineTo(-x, 0)
      ctx.lineTo(-x - head, -y); ctx.lineTo(-x - head, body); ctx.lineTo(x, body); ctx.closePath(); return
    }
    case 'bubble': {
      const bh = h * 0.8, r = Math.min(bh, w) * 0.5 * Math.max(0.3, radius), b = y + bh
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(-x, y, -x, b, r); ctx.arcTo(-x, b, x, b, r)
      ctx.lineTo(x + w * 0.38, b); ctx.lineTo(x + w * 0.2, -y); ctx.lineTo(x + w * 0.22, b)
      ctx.arcTo(x, b, x, y, r); ctx.arcTo(x, y, -x, y, r); ctx.closePath(); return
    }
    case 'line': ctx.beginPath(); ctx.moveTo(x + lw / 2, 0); ctx.lineTo(-x - lw / 2, 0); return
    case 'check': ctx.beginPath(); ctx.moveTo(x, h * 0.08); ctx.lineTo(x + w * 0.36, -y); ctx.lineTo(-x, y); return
    case 'cross': ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(-x, -y); ctx.moveTo(-x, y); ctx.lineTo(x, -y); return
    case 'scribble':
      ctx.beginPath(); ctx.moveTo(x, h * 0.1); ctx.bezierCurveTo(x + w * 0.3, y, x + w * 0.7, y * 0.6, -x, y * 0.2)
      ctx.bezierCurveTo(x + w * 0.7, h * 0.1, x + w * 0.4, h * 0.2, x + w * 0.25, h * 0.5); ctx.bezierCurveTo(x + w * 0.5, h * 0.2, x + w * 0.65, h * 0.3, x + w * 0.8, h * 0.35); return
    case 'curve': {
      ctx.beginPath(); ctx.moveTo(x, -y); ctx.bezierCurveTo(x, y * 0.4, -x * 0.1, y * 1.05, -x - lw * 0.4, y * 0.35)
      const s = Math.min(w, h) * 0.32
      ctx.moveTo(-x - s * 1.05, y * 0.35 - s * 0.72); ctx.lineTo(-x, y * 0.35); ctx.lineTo(-x - s * 0.95, y * 0.35 + s * 0.8); return
    }
    default: roundRect(ctx, x, y, w, h, Math.min(w, h) * 0.5 * radius)
  }
}
