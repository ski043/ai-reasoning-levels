import type { TitleItem } from './types.js';

export interface MinimalCanvasContext2D {
  save(): void;
  restore(): void;
  font: string;
  fillStyle: string;
  textAlign: string;
  textBaseline: string;
  globalAlpha: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
  beginPath(): void;
  roundRect?(x: number, y: number, w: number, h: number, radii?: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
}

export function computeTitleOpacity(title: TitleItem, time: number): number {
  if (time < title.start || time > title.end) return 0;
  const dur = title.end - title.start;
  if (dur <= 0) return 0;
  const fadeIn = Math.max(0, title.fadeIn ?? 0);
  const fadeOut = Math.max(0, title.fadeOut ?? 0);
  let alpha = 1;
  if (fadeIn > 0 && time - title.start < fadeIn) {
    alpha = Math.min(alpha, (time - title.start) / fadeIn);
  }
  if (fadeOut > 0 && title.end - time < fadeOut) {
    alpha = Math.min(alpha, (title.end - time) / fadeOut);
  }
  return Math.max(0, Math.min(1, alpha));
}

export function getTitleBoundingBox(
  ctx: MinimalCanvasContext2D,
  title: TitleItem,
  canvasWidth: number,
  canvasHeight: number
): { x: number; y: number; width: number; height: number } {
  const fontSize = Math.max(8, title.size * canvasHeight);
  const weight = title.fontWeight ?? 700;
  ctx.save();
  ctx.font = `${weight} ${fontSize}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif`;
  const lines = (title.text || ' ').split('\n');
  const lineHeight = fontSize * 1.2;
  let maxWidth = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxWidth) maxWidth = w;
  }
  ctx.restore();
  const totalHeight = lines.length * lineHeight;
  const padX = fontSize * 0.35;
  const padY = fontSize * 0.2;
  const cx = title.x * canvasWidth;
  const cy = title.y * canvasHeight;
  return {
    x: cx - maxWidth / 2 - padX,
    y: cy - totalHeight / 2 - padY,
    width: maxWidth + padX * 2,
    height: totalHeight + padY * 2,
  };
}

export function drawTitleOnContext(
  ctx: MinimalCanvasContext2D,
  title: TitleItem,
  canvasWidth: number,
  canvasHeight: number,
  opacity = 1
): void {
  if (opacity <= 0 || !title.text) return;

  const fontSize = Math.max(8, title.size * canvasHeight);
  const weight = title.fontWeight ?? 700;
  const lines = title.text.split('\n');
  const lineHeight = fontSize * 1.2;
  const cx = title.x * canvasWidth;
  const cy = title.y * canvasHeight;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.font = `${weight} ${fontSize}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Optional background pill/box
  const bgOpacity = title.bgOpacity ?? 0;
  if (bgOpacity > 0) {
    let maxWidth = 0;
    for (const line of lines) {
      const w = ctx.measureText(line).width;
      if (w > maxWidth) maxWidth = w;
    }
    const totalHeight = lines.length * lineHeight;
    const padX = fontSize * 0.4;
    const padY = fontSize * 0.22;
    const rx = cx - maxWidth / 2 - padX;
    const ry = cy - totalHeight / 2 - padY;
    const rw = maxWidth + padX * 2;
    const rh = totalHeight + padY * 2;
    const radius = Math.min(fontSize * 0.22, rh / 2);

    ctx.save();
    ctx.globalAlpha = opacity * bgOpacity;
    ctx.fillStyle = title.bgColor || '#000000';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(rx, ry, rw, rh, radius);
    } else {
      ctx.rect(rx, ry, rw, rh);
    }
    ctx.fill();
    ctx.restore();
  }

  // Drop shadow for legibility
  const useShadow = title.shadow !== false;
  if (useShadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = Math.max(2, fontSize * 0.14);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, fontSize * 0.04);
  }

  ctx.fillStyle = title.color || '#ffffff';
  const startY = cy - ((lines.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, startY + i * lineHeight);
  }

  ctx.restore();
}
