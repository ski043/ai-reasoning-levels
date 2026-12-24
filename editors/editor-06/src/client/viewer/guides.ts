// Lines over the picture that help to place things. They are never part of the video.
import type { Project } from '@shared/types';
import { stored } from '../ui';
import { ACTION_SAFE, TITLE_SAFE } from './snap';
import { colors } from './colors';
import type { PictureRect } from './view';

export type AppId = 'shorts' | 'tiktok' | 'reels';
export interface Guides {
  /** Turns all of them off without forgetting which were on. */
  shown: boolean;
  safe: boolean; thirds: boolean; centre: boolean;
  app: AppId | 'none';
  /** "4:5"; empty for none. */
  ratio: string;
}
const DEFAULT: Guides = { shown: true, safe: false, thirds: false, centre: false, app: 'none', ratio: '' };
export const guides = stored<Guides>('viewer.guides', DEFAULT);

export const RATIOS = ['1:1', '4:5', '9:16', '16:9', '2.39:1'] as const;
/** Parts of the picture that the apps cover with buttons, names and captions. */
export const APPS: Record<AppId, { name: string; top: number; right: number; bottom: number; left: number }> = {
  shorts: { name: 'Shorts', top: 288 / 1920, right: 192 / 1080, bottom: 672 / 1920, left: 48 / 1080 },
  tiktok: { name: 'TikTok', top: 130 / 1920, right: 140 / 1080, bottom: 484 / 1920, left: 60 / 1080 },
  reels: { name: 'Reels', top: 0.14, right: 0.06, bottom: 0.35, left: 0.06 },
};
export const isVertical = (p: Pick<Project, 'width' | 'height'>): boolean => p.height > p.width * 1.2;

/** "4:5", "16/9", "2.39" → width by height, null when it makes no sense. */
export function parseRatio(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:[:/x×]\s*(\d+(?:[.,]\d+)?))?\s*$/.exec(text);
  if (!m) return null;
  const n = (s: string | undefined) => (s ? Number(s.replace(',', '.')) : 1), r = n(m[1]) / n(m[2]);
  return r >= 0.1 && r <= 10 ? r : null;
}

export const anyGuide = (g: Guides, p: Pick<Project, 'width' | 'height'>): boolean => g.safe || g.thirds || g.centre || (g.app !== 'none' && isVertical(p)) || parseRatio(g.ratio) !== null;
/** For the button and the G key: with nothing chosen yet, the safe areas are a good start. */
export function toggleGuides(p: Pick<Project, 'width' | 'height'>): void {
  guides.set((g) => (anyGuide(g, p) ? { ...g, shown: !g.shown } : { ...g, shown: true, safe: true }));
}

export function paintGuides(ctx: CanvasRenderingContext2D, r: PictureRect, p: Project, hair: number): void {
  const g = guides.get();
  if (!g.shown) return;
  const c = colors(), crisp = (v: number) => Math.round(v / hair) * hair + hair / 2;
  const lines = (draw: () => void, alpha = 0.75) => {
    // A dark line below the light one keeps it visible on any picture.
    for (const [color, width, a] of [[c.bench, 3 * hair, 0.35], [c.ink, hair, alpha]] as const) {
      ctx.globalAlpha = a;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      draw();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };
  const inset = (l: number, t: number, right: number, b: number) => ({ x: crisp(r.x + l * r.w), y: crisp(r.y + t * r.h), w: crisp(r.x + (1 - right) * r.w) - crisp(r.x + l * r.w), h: crisp(r.y + (1 - b) * r.h) - crisp(r.y + t * r.h) });
  const shadeAround = (b: { x: number; y: number; w: number; h: number }, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = c.bench;
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  const ratio = parseRatio(g.ratio), own = p.width / p.height;
  if (ratio && Math.abs(ratio / own - 1) > 0.005) {
    const x = ratio < own ? (1 - ratio / own) / 2 : 0, y = ratio > own ? (1 - own / ratio) / 2 : 0, b = inset(x, y, x, y);
    shadeAround(b, 0.6);
    lines(() => { if (x) { ctx.moveTo(b.x, r.y); ctx.lineTo(b.x, r.y + r.h); ctx.moveTo(b.x + b.w, r.y); ctx.lineTo(b.x + b.w, r.y + r.h); } else { ctx.moveTo(r.x, b.y); ctx.lineTo(r.x + r.w, b.y); ctx.moveTo(r.x, b.y + b.h); ctx.lineTo(r.x + r.w, b.y + b.h); } });
  }
  if (g.app !== 'none' && isVertical(p)) {
    const a = APPS[g.app], b = inset(a.left, a.top, a.right, a.bottom);
    shadeAround(b, 0.55);
    lines(() => ctx.rect(b.x, b.y, b.w, b.h));
    label(ctx, `Covered in ${a.name}`, b.x, r.y + r.h - (a.bottom * r.h) / 2, r.w - (b.x - r.x) - 6);
  }
  if (g.thirds) {
    lines(() => {
      for (const t of [1 / 3, 2 / 3]) {
        const x = crisp(r.x + t * r.w), y = crisp(r.y + t * r.h);
        ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y);
      }
    }, 0.6);
  }
  if (g.safe) {
    for (const part of [ACTION_SAFE, TITLE_SAFE]) { const i = (1 - part) / 2, b = inset(i, i, i, i); lines(() => ctx.rect(b.x, b.y, b.w, b.h)); }
  }
  if (g.centre) {
    const x = crisp(r.x + r.w / 2), y = crisp(r.y + r.h / 2), n = Math.max(8, Math.min(r.w, r.h) * 0.04);
    lines(() => { ctx.moveTo(x - n, y); ctx.lineTo(x + n, y); ctx.moveTo(x, y - n); ctx.lineTo(x, y + n); }, 0.9);
  }
  ctx.restore();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, room: number): void {
  ctx.font = colors().font;
  if (ctx.measureText(text).width > room) return;
  ctx.fillStyle = colors().ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}
