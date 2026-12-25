// Placing a clip as a small picture in a corner.
import type { MediaItem, ProjectData, Transform } from '../../../shared/types.ts';

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';

export function pipTransform(corner: Corner, p: ProjectData, media: MediaItem | undefined, scale: number, keep: Transform = {}): Transform {
  const mw = (media?.width ?? p.width) * (1 - (keep.crop?.left ?? 0) - (keep.crop?.right ?? 0));
  const mh = (media?.height ?? p.height) * (1 - (keep.crop?.top ?? 0) - (keep.crop?.bottom ?? 0));
  const fit = Math.min(p.width / mw, p.height / mh);
  const w = (mw * fit * scale) / p.width;
  const h = (mh * fit * scale) / p.height;
  const margin = 0.04 * Math.min(p.width, p.height);
  const mx = margin / p.width, my = margin / p.height;
  const x = corner === 'center' ? 0.5 : corner.endsWith('left') ? mx + w / 2 : 1 - mx - w / 2;
  const y = corner === 'center' ? 0.5 : corner.startsWith('top') ? my + h / 2 : 1 - my - h / 2;
  return { ...keep, fit: 'contain', scale, x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4 };
}
