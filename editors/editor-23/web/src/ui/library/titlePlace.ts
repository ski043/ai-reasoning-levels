// Where a title that sits low in the picture goes: above the captions and inside the frame,
// whatever the format and the caption style.
import { DEFAULT_CAPTION_STYLE, titleBox } from '../../../../shared/plan.ts';
import { layoutText } from '../../../../shared/raster.ts';
import type { ProjectData, Title } from '../../../../shared/types.ts';
import { measureCtx } from '../draw.ts';

/**
 * The band captions take up, as fractions of the picture height: two lines, or more when
 * one of the captions shown then is longer (`time` unknown: any caption of the video).
 */
function captionBand(p: ProjectData, time?: number): { top: number; bottom: number } {
  const style = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle };
  const one = style.mode === 'word';
  const size = style.size * (one ? 1.5 : 1);
  let lines = one ? 1 : 2;
  if (!one) {
    const shown = (p.captions ?? []).filter((c) => time === undefined || (c.end > time && c.start < time + 3));
    for (const c of shown) lines = Math.max(lines, Math.min(4, layoutText(measureCtx(), c.text, style, size * p.height, 0.9 * p.width).lines.length));
  }
  const half = (lines * size * (style.lineHeight ?? 1.2)) / 2 + (style.box?.padding ?? 0) * size;
  return { top: style.y - half, bottom: style.y + half };
}

export function placeLowTitle(title: Partial<Title>, p: ProjectData, time?: number): Partial<Title> {
  const out: Partial<Title> = { ...title, lower: true };
  // upright and square pictures: a block on the left would hang over the edge, so it is centred
  if (p.width / p.height < 1.2) Object.assign(out, { x: 0.5, maxWidth: 0.86 });
  const full: Title = { text: '', x: 0.5, y: 0.68, size: 0.05, color: '#ffffff', ...out, id: 'place', start: 0, end: 1 };
  const box = titleBox(full, p, measureCtx());
  const pad = (full.box?.padding ?? 0) * full.size * p.height;
  const halfW = (box.w / 2 + pad) / p.width + 0.03;
  const halfH = (box.h / 2 + pad) / p.height;
  if (halfW < 0.5) out.x = Math.round(Math.min(1 - halfW, Math.max(halfW, full.x)) * 1000) / 1000;
  const band = captionBand(p, time);
  const gap = 0.012;
  let y = full.y;
  if (y + halfH > band.top - gap && y - halfH < band.bottom + gap) y = band.top - gap - halfH;
  out.y = Math.round(Math.max(halfH + 0.02, y) * 1000) / 1000;
  return out;
}

/**
 * Captions that arrive, or change their look, after a lower third was placed: the ones they
 * would now run through move up. Call inside the edit that changes the captions.
 */
export function liftLowTitles(p: ProjectData): number {
  if (p.tracks?.titles?.locked) return 0;
  let moved = 0;
  for (const t of p.titles) {
    if (!t.lower || t.keyframes?.y || !p.captions?.some((c) => c.start < t.end && c.end > t.start)) continue;
    const { y } = placeLowTitle(t, p, t.start);
    if (y !== undefined && y < t.y - 0.004) {
      t.y = y;
      moved++;
    }
  }
  return moved;
}
