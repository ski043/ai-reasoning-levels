import { computeFadeGain } from './time.ts';
import type { TitleItem } from './types.ts';

/**
 * Minimal Canvas2D context interface compatible with both browser CanvasRenderingContext2D
 * and @napi-rs/canvas SKRSContext2D so preview and server export share identical title layout.
 */
export interface TitleCanvasContext {
  font: string;
  fillStyle: string | unknown;
  strokeStyle: string | unknown;
  lineWidth: number;
  lineJoin: string;
  textAlign: string;
  textBaseline: string;
  globalAlpha: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
}

export interface TitleBounds {
  /** Box outer bounds in project pixels (including background pill, stroke, shadow margin) */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Core text bounds */
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  fontSize: number;
  lineHeight: number;
  lines: string[];
}

export const TITLE_ANIM_DURATION = 0.35;

export function buildTitleFontString(title: TitleItem, fontSize: number): string {
  const style = title.fontStyle === 'italic' ? 'italic' : 'normal';
  const weight = title.fontWeight ?? '700';
  const family = title.fontFamily ?? 'Inter';
  return `${style} ${weight} ${fontSize}px "${family}", sans-serif`;
}

function drawRoundedRect(
  ctx: TitleCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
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

export function getVisibleTitleText(title: TitleItem, localTime: number): string {
  if (title.animation !== 'typewriter') return title.text;
  const duration = Math.max(0.01, title.end - title.start);
  const typeDur = Math.min(duration * 0.75, Math.max(0.4, title.text.length * 0.045));
  const progress = Math.max(0, Math.min(1, localTime / typeDur));
  const chars = Math.max(1, Math.ceil(progress * title.text.length));
  return title.text.slice(0, chars);
}

export function measureTitleBounds(
  ctx: TitleCanvasContext,
  title: TitleItem,
  projectWidth: number,
  projectHeight: number
): TitleBounds {
  const fontSize = Math.max(4, title.size * projectHeight);
  const lineHeight = fontSize * 1.22;
  const lines = (title.text || ' ').split('\n');

  ctx.save();
  ctx.font = buildTitleFontString(title, fontSize);
  let maxLineWidth = 0;
  for (const line of lines) {
    const measured = ctx.measureText(line.length > 0 ? line : ' ').width;
    if (measured > maxLineWidth) maxLineWidth = measured;
  }
  ctx.restore();

  const textWidth = Math.max(fontSize * 0.4, maxLineWidth);
  const textHeight = lines.length * lineHeight;

  const hasBg = (title.backgroundOpacity ?? 0) > 0.001 && Boolean(title.backgroundColor);
  const padX = hasBg ? (title.backgroundPadding ?? 0.35) * fontSize * 1.35 : fontSize * 0.12;
  const padY = hasBg ? (title.backgroundPadding ?? 0.35) * fontSize * 0.85 : fontSize * 0.1;

  const centerX = title.x * projectWidth;
  const centerY = title.y * projectHeight;

  const boxWidth = textWidth + padX * 2;
  const boxHeight = textHeight + padY * 2;
  const boxX = centerX - boxWidth / 2;
  const boxY = centerY - boxHeight / 2;

  const strokePx = (title.strokeWidth ?? 0) * fontSize;
  const shadowBlurPx = (title.shadowBlur ?? 0) * fontSize;
  const shadowOffX = Math.abs((title.shadowOffsetX ?? 0) * fontSize);
  const shadowOffY = Math.abs((title.shadowOffsetY ?? 0) * fontSize);
  const margin = Math.ceil(strokePx + shadowBlurPx * 2 + Math.max(shadowOffX, shadowOffY) + 12);

  return {
    x: boxX - margin,
    y: boxY - margin,
    width: boxWidth + margin * 2,
    height: boxHeight + margin * 2,
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    fontSize,
    lineHeight,
    lines,
  };
}

export interface TitleAnimationTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
  alpha: number;
}

export function computeTitleAnimation(
  title: TitleItem,
  localTime: number,
  projectWidth: number,
  projectHeight: number
): TitleAnimationTransform {
  const duration = Math.max(0.001, title.end - title.start);
  const baseOpacity = title.opacity ?? 1;
  const fadeIn = title.fadeIn ?? 0;
  const fadeOut = title.fadeOut ?? 0;
  const fadeAlpha = computeFadeGain(localTime, duration, fadeIn, fadeOut);

  const anim = title.animation ?? 'none';
  const animDur = Math.min(TITLE_ANIM_DURATION, duration * 0.5);
  const p = animDur > 0 ? Math.max(0, Math.min(1, localTime / animDur)) : 1;
  const easeOutCubic = 1 - Math.pow(1 - p, 3);

  let offsetX = 0;
  let offsetY = 0;
  let scale = 1;
  let animAlpha = 1;

  switch (anim) {
    case 'none':
      break;
    case 'fade':
      if (fadeIn === 0) {
        animAlpha = easeOutCubic;
      }
      break;
    case 'slideUp':
      offsetY = (1 - easeOutCubic) * projectHeight * 0.055;
      animAlpha = easeOutCubic;
      break;
    case 'slideDown':
      offsetY = -(1 - easeOutCubic) * projectHeight * 0.055;
      animAlpha = easeOutCubic;
      break;
    case 'slideLeft':
      offsetX = (1 - easeOutCubic) * projectWidth * 0.055;
      animAlpha = easeOutCubic;
      break;
    case 'slideRight':
      offsetX = -(1 - easeOutCubic) * projectWidth * 0.055;
      animAlpha = easeOutCubic;
      break;
    case 'pop': {
      // Snappy spring overshoot curve (0.6 -> 1.07 -> 1.0)
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const backOut = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
      scale = 0.55 + 0.45 * backOut;
      animAlpha = Math.min(1, p * 2.5);
      break;
    }
    case 'typewriter':
      break;
  }

  return {
    offsetX,
    offsetY,
    scale,
    alpha: Math.max(0, Math.min(1, baseOpacity * fadeAlpha * animAlpha)),
  };
}

/**
 * Renders a title onto any Canvas 2D context (browser Preview OR server @napi-rs/canvas).
 * If `staticForExport` is true, renders at full opacity with no offset/scale so FFmpeg
 * can apply fade/slide expressions directly on a single PNG.
 */
export function renderTitleToCanvas(
  ctx: TitleCanvasContext,
  title: TitleItem,
  projectWidth: number,
  projectHeight: number,
  localTime: number,
  options: { staticForExport?: boolean; translateOffsetX?: number; translateOffsetY?: number } = {}
): TitleBounds {
  const bounds = measureTitleBounds(ctx, title, projectWidth, projectHeight);
  const anim = options.staticForExport
    ? { offsetX: 0, offsetY: 0, scale: 1, alpha: title.opacity ?? 1 }
    : computeTitleAnimation(title, localTime, projectWidth, projectHeight);

  if (anim.alpha <= 0.001) {
    return bounds;
  }

  const visibleText = options.staticForExport
    ? title.text
    : getVisibleTitleText(title, localTime);
  const visibleLines = visibleText.split('\n');

  const centerX = title.x * projectWidth;
  const centerY = title.y * projectHeight;
  const { fontSize, lineHeight, boxX, boxY, boxWidth, boxHeight } = bounds;

  ctx.save();
  if (options.translateOffsetX || options.translateOffsetY) {
    ctx.translate(options.translateOffsetX ?? 0, options.translateOffsetY ?? 0);
  }

  ctx.globalAlpha = anim.alpha;
  ctx.translate(centerX + anim.offsetX, centerY + anim.offsetY);
  if (anim.scale !== 1) {
    ctx.scale(anim.scale, anim.scale);
  }
  ctx.translate(-centerX, -centerY);

  // 1. Optional background rounded pill
  const bgOpacity = title.backgroundOpacity ?? 0;
  if (bgOpacity > 0.001 && title.backgroundColor) {
    ctx.save();
    ctx.globalAlpha = anim.alpha * bgOpacity;
    ctx.fillStyle = title.backgroundColor;
    const radius = (title.backgroundRadius ?? 0.22) * fontSize;
    if (title.shadowColor && (title.shadowBlur ?? 0) > 0) {
      ctx.shadowColor = title.shadowColor;
      ctx.shadowBlur = (title.shadowBlur ?? 0) * fontSize;
      ctx.shadowOffsetX = (title.shadowOffsetX ?? 0) * fontSize;
      ctx.shadowOffsetY = (title.shadowOffsetY ?? 0) * fontSize;
    }
    drawRoundedRect(ctx, boxX, boxY, boxWidth, boxHeight, radius);
    ctx.fill();
    ctx.restore();
  }

  // 2. Text setup
  ctx.font = buildTitleFontString(title, fontSize);
  const align = title.align ?? 'center';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  const padX =
    bgOpacity > 0.001 && title.backgroundColor
      ? (title.backgroundPadding ?? 0.35) * fontSize * 1.35
      : fontSize * 0.12;

  let textX = centerX;
  if (align === 'left') {
    textX = boxX + padX;
  } else if (align === 'right') {
    textX = boxX + boxWidth - padX;
  }

  const totalTextHeight = bounds.lines.length * lineHeight;
  const firstLineY = centerY - totalTextHeight / 2 + lineHeight / 2;

  // Apply shadow only on text when there is no opaque pill (or subtly always if configured)
  const hasShadow = Boolean(title.shadowColor) && ((title.shadowBlur ?? 0) > 0 || (title.shadowOffsetY ?? 0) !== 0);
  if (hasShadow && bgOpacity < 0.5) {
    ctx.shadowColor = title.shadowColor!;
    ctx.shadowBlur = (title.shadowBlur ?? 0) * fontSize;
    ctx.shadowOffsetX = (title.shadowOffsetX ?? 0) * fontSize;
    ctx.shadowOffsetY = (title.shadowOffsetY ?? 0) * fontSize;
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  // 3. Stroke (behind fill for clean outlines)
  const strokeWidthPx = (title.strokeWidth ?? 0) * fontSize;
  if (strokeWidthPx > 0.25 && title.strokeColor) {
    ctx.strokeStyle = title.strokeColor;
    ctx.lineWidth = strokeWidthPx * 2;
    for (let i = 0; i < visibleLines.length; i++) {
      const y = firstLineY + i * lineHeight;
      ctx.strokeText(visibleLines[i], textX, y);
    }
  }

  // 4. Fill text
  ctx.fillStyle = title.color || '#ffffff';
  if (strokeWidthPx > 0.25) {
    // Avoid doubling shadow over stroke
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
  for (let i = 0; i < visibleLines.length; i++) {
    const y = firstLineY + i * lineHeight;
    ctx.fillText(visibleLines[i], textX, y);
  }

  ctx.restore();
  return bounds;
}
