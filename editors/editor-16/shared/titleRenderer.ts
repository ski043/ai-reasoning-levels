import type { TitleItem } from './types.js';

export interface Canvas2DLike {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  roundRect?(x: number, y: number, w: number, h: number, r: number | number[]): void;
  rect(x: number, y: number, w: number, h: number): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): {
    width: number;
    actualBoundingBoxAscent?: number;
    actualBoundingBoxDescent?: number;
  };
  font: string;
  fillStyle: string | unknown;
  strokeStyle: string | unknown;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  globalAlpha: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

export interface TitleBounds {
  x: number; // left px
  y: number; // top px
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  fontSize: number;
  lines: string[];
  lineHeight: number;
  blockWidth: number;
  blockHeight: number;
  padX: number;
  padY: number;
}

function drawRoundedRectPath(
  ctx: Canvas2DLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function buildFontString(title: TitleItem, fontSize: number): string {
  const style = title.italic ? 'italic ' : '';
  const weight = title.fontWeight ?? 700;
  const family = title.fontFamily || 'Inter';
  return `${style}${weight} ${fontSize}px "${family}", sans-serif`;
}

export function measureTitleBounds(
  ctx: Canvas2DLike,
  title: TitleItem,
  canvasWidth: number,
  canvasHeight: number,
  overrideText?: string
): TitleBounds {
  const fontSize = Math.max(8, title.size * canvasHeight);
  const lines = (overrideText ?? title.text ?? '').split('\n');
  const lineHeight = fontSize * 1.2;

  ctx.save();
  ctx.font = buildFontString(title, fontSize);
  let maxLineWidth = 0;
  for (const line of lines) {
    const w = ctx.measureText(line || ' ').width;
    if (w > maxLineWidth) maxLineWidth = w;
  }
  ctx.restore();

  const blockWidth = Math.max(fontSize * 0.5, maxLineWidth);
  const blockHeight = lines.length === 1 ? fontSize : (lines.length - 1) * lineHeight + fontSize;

  const hasBg = Boolean(title.bgColor && title.bgColor !== 'transparent');
  const padFactor = title.bgPadding ?? (hasBg ? 0.36 : 0.12);
  const padX = fontSize * padFactor * 1.35;
  const padY = fontSize * padFactor * 0.8;

  const centerX = title.x * canvasWidth;
  const centerY = title.y * canvasHeight;
  const totalWidth = blockWidth + padX * 2;
  const totalHeight = blockHeight + padY * 2;

  return {
    x: centerX - totalWidth / 2,
    y: centerY - totalHeight / 2,
    width: totalWidth,
    height: totalHeight,
    centerX,
    centerY,
    fontSize,
    lines,
    lineHeight,
    blockWidth,
    blockHeight,
    padX,
    padY,
  };
}

export function computeTitleAnimationState(
  title: TitleItem,
  timelineTime: number,
  canvasHeight: number
): { alpha: number; translateY: number; scale: number; visibleChars?: number } {
  const anim = title.animation ?? 'none';
  if (anim === 'none') {
    return { alpha: 1, translateY: 0, scale: 1 };
  }

  const totalDur = Math.max(0.001, title.end - title.start);
  const animDur = Math.min(title.animationDuration ?? 0.35, totalDur * 0.45);
  const elapsed = timelineTime - title.start;
  const remaining = title.end - timelineTime;

  const inProgress = animDur > 0 ? Math.max(0, Math.min(1, elapsed / animDur)) : 1;
  const outProgress = animDur > 0 ? Math.max(0, Math.min(1, remaining / animDur)) : 1;

  // Smooth ease-out cubic
  const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

  switch (anim) {
    case 'fade':
      return {
        alpha: Math.min(easeOut(inProgress), easeOut(outProgress)),
        translateY: 0,
        scale: 1,
      };
    case 'slideUp': {
      const inE = easeOut(inProgress);
      const outE = easeOut(outProgress);
      const offset = canvasHeight * 0.04;
      const translateY = (1 - inE) * offset - (1 - outE) * offset * 0.5;
      return {
        alpha: Math.min(inE, outE),
        translateY,
        scale: 1,
      };
    }
    case 'pop': {
      const outE = easeOut(outProgress);
      const p = inProgress;
      const inScale = p < 1 ? 0.72 + 0.28 * easeOut(p) + Math.sin(p * Math.PI) * 0.08 : 1;
      const outScale = 0.92 + 0.08 * outE;
      return {
        alpha: Math.min(Math.min(1, p * 2.5), outE),
        translateY: 0,
        scale: inScale * outScale,
      };
    }
    case 'typewriter': {
      const len = title.text.length;
      const typeDur = Math.min(Math.max(animDur * 2, 0.5), totalDur * 0.7);
      const tProg = typeDur > 0 ? Math.max(0, Math.min(1, elapsed / typeDur)) : 1;
      return {
        alpha: easeOut(outProgress),
        translateY: 0,
        scale: 1,
        visibleChars: Math.max(1, Math.round(len * tProg)),
      };
    }
    default: {
      const _exhaustive: never = anim;
      return _exhaustive;
    }
  }
}

/**
 * Shared title drawing function used identically on browser preview canvas and server Skia canvas.
 */
export function drawTitleToCanvas(
  ctx: Canvas2DLike,
  title: TitleItem,
  canvasWidth: number,
  canvasHeight: number,
  timelineTime?: number,
  originOffset?: { x: number; y: number }
): TitleBounds {
  const animState =
    timelineTime !== undefined
      ? computeTitleAnimationState(title, timelineTime, canvasHeight)
      : { alpha: 1, translateY: 0, scale: 1 };

  const displayText =
    animState.visibleChars !== undefined
      ? title.text.slice(0, animState.visibleChars)
      : title.text;

  const bounds = measureTitleBounds(ctx, title, canvasWidth, canvasHeight);
  const displayLines = displayText.split('\n');
  const align = title.align ?? 'center';
  const baseAlpha = (title.opacity ?? 1) * animState.alpha;

  if (baseAlpha <= 0.001) return bounds;

  const ox = originOffset?.x ?? 0;
  const oy = originOffset?.y ?? 0;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, baseAlpha));
  ctx.translate(bounds.centerX - ox, bounds.centerY - oy + animState.translateY);
  if (Math.abs(animState.scale - 1) > 1e-4) {
    ctx.scale(animState.scale, animState.scale);
  }

  // Optional background pill
  if (title.bgColor && title.bgColor !== 'transparent') {
    const r = (title.bgRadius ?? 0.24) * bounds.fontSize;
    ctx.fillStyle = title.bgColor;
    drawRoundedRectPath(
      ctx,
      -bounds.width / 2,
      -bounds.height / 2,
      bounds.width,
      bounds.height,
      r
    );
    ctx.fill();
  }

  // Text rendering
  ctx.font = buildFontString(title, bounds.fontSize);
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.lineJoin = 'round';

  const hasShadow = title.shadow ?? false;
  if (hasShadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = Math.max(4, bounds.fontSize * 0.16);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(2, bounds.fontSize * 0.06);
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  const xText =
    align === 'left'
      ? -bounds.blockWidth / 2
      : align === 'right'
        ? bounds.blockWidth / 2
        : 0;

  const startY = -((bounds.lines.length - 1) * bounds.lineHeight) / 2;

  const hasStroke = Boolean(title.strokeColor && (title.strokeWidth ?? 0.08) > 0);
  if (hasStroke && title.strokeColor) {
    ctx.strokeStyle = title.strokeColor;
    ctx.lineWidth = Math.max(1, bounds.fontSize * (title.strokeWidth ?? 0.08) * 2);
  }
  ctx.fillStyle = title.color || '#ffffff';

  for (let i = 0; i < displayLines.length; i++) {
    const line = displayLines[i];
    const ly = startY + i * bounds.lineHeight;
    if (hasStroke && title.strokeColor) {
      ctx.strokeText(line, xText, ly);
    }
    ctx.fillText(line, xText, ly);
  }

  ctx.restore();
  return bounds;
}
