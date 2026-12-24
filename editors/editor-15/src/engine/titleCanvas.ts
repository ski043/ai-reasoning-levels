import type { TitleItem } from '../types';

export interface TitleBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draws a title onto a Canvas 2D context at project resolution (width x height)
 * using the exact same layout math as server/titleRenderer.ts.
 */
export function drawTitleOnCanvas(
  ctx: CanvasRenderingContext2D,
  title: TitleItem,
  width: number,
  height: number,
  alpha = 1
): TitleBounds {
  const fontSize = Math.max(8, title.size * height);
  const weight = title.fontWeight ?? 'bold';
  const italic = title.italic ? 'italic ' : '';
  const family = title.fontFamily || 'sans-serif';
  const align = title.align ?? 'center';

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `${italic}${weight} ${fontSize}px ${family}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;

  const lines = (title.text || '').split('\n');
  const lineHeight = fontSize * 1.22;
  const totalHeight = lines.length * lineHeight;

  const cx = title.x * width;
  const cy = title.y * height;

  let maxLineWidth = 0;
  for (const line of lines) {
    const m = ctx.measureText(line);
    if (m.width > maxLineWidth) maxLineWidth = m.width;
  }

  const padX = fontSize * 0.42;
  const padY = fontSize * 0.24;
  const boxW = Math.max(fontSize * 1.2, maxLineWidth) + padX * 2;
  const boxH = totalHeight + padY * 2;
  let boxX = cx - boxW / 2;
  if (align === 'left') boxX = cx - padX;
  if (align === 'right') boxX = cx - boxW + padX;
  const boxY = cy - boxH / 2;

  if (title.bgColor && maxLineWidth > 0) {
    const radius = Math.min(fontSize * 0.22, boxH / 2);
    ctx.save();
    ctx.fillStyle = title.bgColor;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();
  }

  const startY = cy - totalHeight / 2 + lineHeight / 2;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ly = startY + i * lineHeight;

    ctx.save();
    if (title.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
      ctx.shadowBlur = Math.max(4, fontSize * 0.16);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(2, fontSize * 0.05);
    }

    if (title.strokeColor && (title.strokeWidth ?? 0) > 0) {
      ctx.strokeStyle = title.strokeColor;
      ctx.lineWidth = (title.strokeWidth ?? 2) * (fontSize / 48) * 2;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, cx, ly);
    }

    ctx.fillStyle = title.color || '#ffffff';
    ctx.fillText(line, cx, ly);
    ctx.restore();
  }

  ctx.restore();

  return {
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
