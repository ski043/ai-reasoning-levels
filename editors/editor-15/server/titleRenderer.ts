import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import type { TitleItem } from './types.js';

/**
 * Renders a title to a transparent RGBA PNG at the exact project resolution.
 * Uses the exact same layout math as src/engine/titleCanvas.ts so preview and export match.
 */
export function renderTitleToPng(title: TitleItem, width: number, height: number, outPath: string): void {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, width, height);

  const fontSize = Math.max(8, title.size * height);
  const weight = title.fontWeight ?? 'bold';
  const italic = title.italic ? 'italic ' : '';
  const family = title.fontFamily || 'sans-serif';
  const align = title.align ?? 'center';

  ctx.font = `${italic}${weight} ${fontSize}px ${family}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;

  const lines = (title.text || '').split('\n');
  const lineHeight = fontSize * 1.22;
  const totalHeight = lines.length * lineHeight;

  const cx = title.x * width;
  const cy = title.y * height;

  // Measure widest line for background pill
  let maxLineWidth = 0;
  for (const line of lines) {
    const m = ctx.measureText(line);
    if (m.width > maxLineWidth) maxLineWidth = m.width;
  }

  // Optional background pill
  if (title.bgColor && maxLineWidth > 0) {
    const padX = fontSize * 0.42;
    const padY = fontSize * 0.24;
    const boxW = maxLineWidth + padX * 2;
    const boxH = totalHeight + padY * 2;
    let boxX = cx - boxW / 2;
    if (align === 'left') boxX = cx - padX;
    if (align === 'right') boxX = cx - boxW + padX;
    const boxY = cy - boxH / 2;
    const radius = Math.min(fontSize * 0.22, boxH / 2);

    ctx.save();
    ctx.fillStyle = title.bgColor;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();
  }

  // Draw text lines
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

  const buffer = canvas.toBuffer('image/png');
  fs.writeFileSync(outPath, buffer);
}

function drawRoundedRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>,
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
