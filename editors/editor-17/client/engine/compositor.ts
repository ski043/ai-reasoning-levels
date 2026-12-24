import { hasActiveColorGrade } from '../../shared/colorPresets.ts';
import { computeFadeGain, getClipTimelineDuration } from '../../shared/time.ts';
import { renderTitleToCanvas, type TitleCanvasContext } from '../../shared/titleRenderer.ts';
import type {
  ChromaKeySpec,
  ClipItem,
  ClipTransform,
  ColorGrade,
  KenBurnsSpec,
  MediaItem,
  OverlayClipItem,
  Project,
  TransitionType,
} from '../../shared/types.ts';
import { mediaCache } from './mediaCache.ts';

export interface CanvasHitBox {
  kind: 'title' | 'overlay';
  id: string;
  x: number; // project px
  y: number;
  width: number;
  height: number;
}

// Reusable scratch canvases so 60fps compositing does zero GC churn
let scratchCanvasA: HTMLCanvasElement | null = null;
let scratchCanvasB: HTMLCanvasElement | null = null;
let chromaCanvas: HTMLCanvasElement | null = null;

function getScratch(slot: 'A' | 'B' | 'chroma', w: number, h: number): HTMLCanvasElement {
  let c = slot === 'A' ? scratchCanvasA : slot === 'B' ? scratchCanvasB : chromaCanvas;
  if (!c) {
    c = document.createElement('canvas');
    if (slot === 'A') scratchCanvasA = c;
    else if (slot === 'B') scratchCanvasB = c;
    else chromaCanvas = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function buildCanvasFilter(color?: ColorGrade | null): string {
  if (!hasActiveColorGrade(color)) return 'none';
  const c = color!;
  const parts: string[] = [];
  const brightness = 1 + (c.brightness ?? 0);
  const contrast = c.contrast ?? 1;
  const saturate = c.saturation ?? 1;
  if (Math.abs(brightness - 1) > 1e-3) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(contrast - 1) > 1e-3) parts.push(`contrast(${contrast.toFixed(3)})`);
  if (Math.abs(saturate - 1) > 1e-3) parts.push(`saturate(${saturate.toFixed(3)})`);
  if ((c.blur ?? 0) > 0.1) parts.push(`blur(${(c.blur ?? 0).toFixed(2)}px)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [0, 255, 0];
}

function rgbToUv(r: number, g: number, b: number): [number, number] {
  const u = -0.168736 * r - 0.331264 * g + 0.5 * b + 128;
  const v = 0.5 * r - 0.418688 * g - 0.081312 * b + 128;
  return [u, v];
}

function applyChromaKey(
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  spec: ChromaKeySpec
): HTMLCanvasElement {
  // Downscale chroma key buffer slightly if huge to keep preview 60fps
  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(1, srcW, srcH));
  const w = Math.max(2, Math.round(srcW * scale));
  const h = Math.max(2, Math.round(srcH * scale));
  const c = getScratch('chroma', w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const [kr, kg, kb] = parseHexRgb(spec.color || '#00ff00');
  const [ku, kv] = rgbToUv(kr, kg, kb);

  const sim = Math.max(0.01, spec.similarity ?? 0.25) * 255;
  const blend = Math.max(0.001, spec.blend ?? 0.1) * 255;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const [u, v] = rgbToUv(r, g, b);
    const dist = Math.hypot(u - ku, v - kv);
    if (dist < sim) {
      data[i + 3] = 0;
    } else if (dist < sim + blend) {
      const a = (dist - sim) / blend;
      data[i + 3] = Math.round(data[i + 3] * a);
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

function drawVisualSource(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  projW: number,
  projH: number,
  opts: {
    transform?: ClipTransform | null;
    color?: ColorGrade | null;
    kenBurns?: KenBurnsSpec | null;
    progress01: number;
    fadeAlpha: number;
    fadeToBlack: boolean;
  }
): { x: number; y: number; width: number; height: number } {
  const tr = opts.transform;
  const fit = tr?.fit ?? 'contain';
  let scaleMul = tr?.scale ?? 1;
  let offX = tr?.x ?? 0;
  let offY = tr?.y ?? 0;
  const rotation = tr?.rotation ?? 0;
  const flipH = Boolean(tr?.flipH);
  const flipV = Boolean(tr?.flipV);
  const baseOpacity = tr?.opacity ?? 1;

  if (opts.kenBurns?.enabled) {
    const p = Math.max(0, Math.min(1, opts.progress01));
    scaleMul *= opts.kenBurns.startScale + (opts.kenBurns.endScale - opts.kenBurns.startScale) * p;
    offX += opts.kenBurns.startX + (opts.kenBurns.endX - opts.kenBurns.startX) * p;
    offY += opts.kenBurns.startY + (opts.kenBurns.endY - opts.kenBurns.startY) * p;
  }

  let drawW: number;
  let drawH: number;
  if (opts.kenBurns?.enabled) {
    const s = Math.max(projW / Math.max(1, srcW), projH / Math.max(1, srcH)) * scaleMul;
    drawW = srcW * s;
    drawH = srcH * s;
  } else if (fit === 'fill') {
    drawW = projW * scaleMul;
    drawH = projH * scaleMul;
  } else if (fit === 'cover') {
    const s = Math.max(projW / Math.max(1, srcW), projH / Math.max(1, srcH)) * scaleMul;
    drawW = srcW * s;
    drawH = srcH * s;
  } else {
    const s = Math.min(projW / Math.max(1, srcW), projH / Math.max(1, srcH)) * scaleMul;
    drawW = srcW * s;
    drawH = srcH * s;
  }

  const cx = projW / 2 + offX * projW;
  const cy = projH / 2 + offY * projH;

  ctx.save();
  ctx.globalAlpha = opts.fadeToBlack ? baseOpacity : baseOpacity * opts.fadeAlpha;
  ctx.filter = buildCanvasFilter(opts.color);

  ctx.translate(cx, cy);
  if (Math.abs(rotation) > 1e-3) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  if (flipH || flipV) {
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  }
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  // Warm / cool color temperature subtle tint matching FFmpeg colorbalance
  const temp = opts.color?.temperature ?? 0;
  if (Math.abs(temp) > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(0.45, Math.abs(temp) * 0.35);
    ctx.fillStyle = temp > 0 ? '#ff9944' : '#3898ff';
    ctx.fillRect(0, 0, projW, projH);
    ctx.restore();
  }

  // Vignette overlay
  const vig = opts.color?.vignette ?? 0;
  if (vig > 0.01 && opts.fadeToBlack) {
    ctx.save();
    const maxR = Math.hypot(projW, projH) * 0.58;
    const grad = ctx.createRadialGradient(
      projW / 2,
      projH / 2,
      maxR * (0.45 - vig * 0.2),
      projW / 2,
      projH / 2,
      maxR
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, vig * 0.85).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, projW, projH);
    ctx.restore();
  }

  // V1 Fade to/from black
  if (opts.fadeToBlack && opts.fadeAlpha < 0.999) {
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${Math.max(0, Math.min(1, 1 - opts.fadeAlpha)).toFixed(4)})`;
    ctx.fillRect(0, 0, projW, projH);
    ctx.restore();
  }

  return {
    x: cx - drawW / 2,
    y: cy - drawH / 2,
    width: drawW,
    height: drawH,
  };
}

function getReadyMediaSource(
  key: string,
  media: MediaItem
): { el: HTMLVideoElement | HTMLImageElement; w: number; h: number } | null {
  if (media.type === 'image') {
    const img = mediaCache.getImage(media.id);
    if (!img) return null;
    return { el: img, w: img.naturalWidth || media.width || 1, h: img.naturalHeight || media.height || 1 };
  }
  if (media.type === 'video') {
    const video = mediaCache.getVideoElement(key, media.id);
    if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      return { el: video, w: video.videoWidth, h: video.videoHeight };
    }
  }
  return null;
}

function renderClipToContext(
  ctx: CanvasRenderingContext2D,
  clip: ClipItem,
  media: MediaItem,
  key: string,
  localTime: number,
  projW: number,
  projH: number
): void {
  const src = getReadyMediaSource(key, media);
  if (!src) return;
  const dur = Math.max(0.001, getClipTimelineDuration(clip));
  const fadeAlpha = computeFadeGain(localTime, dur, clip.fadeIn, clip.fadeOut);
  drawVisualSource(ctx, src.el, src.w, src.h, projW, projH, {
    transform: clip.transform,
    color: clip.color,
    kenBurns: clip.kenBurns,
    progress01: localTime / dur,
    fadeAlpha,
    fadeToBlack: true,
  });
}

function compositeTransition(
  ctx: CanvasRenderingContext2D,
  fromCanvas: HTMLCanvasElement,
  toCanvas: HTMLCanvasElement,
  type: TransitionType,
  p: number,
  W: number,
  H: number
): void {
  const progress = Math.max(0, Math.min(1, p));
  switch (type) {
    case 'crossfade':
      ctx.drawImage(fromCanvas, 0, 0);
      ctx.save();
      ctx.globalAlpha = progress;
      ctx.drawImage(toCanvas, 0, 0);
      ctx.restore();
      break;
    case 'fadeblack':
      if (progress < 0.5) {
        ctx.drawImage(fromCanvas, 0, 0);
        ctx.fillStyle = `rgba(0,0,0,${(progress * 2).toFixed(4)})`;
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.drawImage(toCanvas, 0, 0);
        ctx.fillStyle = `rgba(0,0,0,${((1 - progress) * 2).toFixed(4)})`;
        ctx.fillRect(0, 0, W, H);
      }
      break;
    case 'wipeleft':
      ctx.drawImage(fromCanvas, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(W * (1 - progress), 0, W * progress, H);
      ctx.clip();
      ctx.drawImage(toCanvas, 0, 0);
      ctx.restore();
      break;
    case 'wiperight':
      ctx.drawImage(fromCanvas, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W * progress, H);
      ctx.clip();
      ctx.drawImage(toCanvas, 0, 0);
      ctx.restore();
      break;
    case 'wipeup':
      ctx.drawImage(fromCanvas, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, H * (1 - progress), W, H * progress);
      ctx.clip();
      ctx.drawImage(toCanvas, 0, 0);
      ctx.restore();
      break;
    case 'wipedown':
      ctx.drawImage(fromCanvas, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H * progress);
      ctx.clip();
      ctx.drawImage(toCanvas, 0, 0);
      ctx.restore();
      break;
    case 'slideleft':
      ctx.drawImage(fromCanvas, -W * progress, 0);
      ctx.drawImage(toCanvas, W * (1 - progress), 0);
      break;
    case 'slideright':
      ctx.drawImage(fromCanvas, W * progress, 0);
      ctx.drawImage(toCanvas, -W * (1 - progress), 0);
      break;
  }
}

export function renderProjectFrame(
  ctx: CanvasRenderingContext2D,
  project: Project,
  mediaById: Map<string, MediaItem>,
  time: number
): CanvasHitBox[] {
  const W = project.width;
  const H = project.height;
  const hitBoxes: CanvasHitBox[] = [];

  // Always clear to pure black (gaps are black and silent)
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  const isTrackHidden = (key: string) => Boolean(project.trackStates?.[key]?.hidden);

  // 1. Main Video Track (V1) + Transitions
  if (!isTrackHidden('v1')) {
    const sorted = [...project.clips].sort((a, b) => a.start - b.start);
    let activeIdx = -1;
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      const dur = getClipTimelineDuration(c);
      if (time >= c.start - 1e-4 && time < c.start + dur) {
        activeIdx = i;
        break;
      }
    }

    if (activeIdx >= 0) {
      const curr = sorted[activeIdx];
      const currMedia = mediaById.get(curr.mediaId);
      const localT = Math.max(0, time - curr.start);
      const prev = activeIdx > 0 ? sorted[activeIdx - 1] : null;
      const prevDur = prev ? getClipTimelineDuration(prev) : 0;
      const prevEnd = prev ? prev.start + prevDur : -1;
      const isAdjacentToPrev = prev !== null && Math.abs(curr.start - prevEnd) < 0.05;

      const trans = curr.transitionIn;
      const effTransDur =
        trans && isAdjacentToPrev
          ? Math.min(trans.duration, prevDur * 0.9, getClipTimelineDuration(curr) * 0.9)
          : 0;

      if (trans && prev && effTransDur > 0.01 && localT < effTransDur && currMedia) {
        const prevMedia = mediaById.get(prev.mediaId);
        if (prevMedia) {
          const bufA = getScratch('A', W, H);
          const bufB = getScratch('B', W, H);
          const ctxA = bufA.getContext('2d')!;
          const ctxB = bufB.getContext('2d')!;
          ctxA.fillStyle = '#000000';
          ctxA.fillRect(0, 0, W, H);
          ctxB.fillStyle = '#000000';
          ctxB.fillRect(0, 0, W, H);

          renderClipToContext(ctxA, prev, prevMedia, `v1:${prev.id}`, prevDur, W, H);
          renderClipToContext(ctxB, curr, currMedia, `v1:${curr.id}`, localT, W, H);
          compositeTransition(ctx, bufA, bufB, trans.type, localT / effTransDur, W, H);
        } else {
          renderClipToContext(ctx, curr, currMedia, `v1:${curr.id}`, localT, W, H);
        }
      } else if (currMedia) {
        renderClipToContext(ctx, curr, currMedia, `v1:${curr.id}`, localT, W, H);
      }
    }
  }

  // 2. V2+ Overlays (PIP / B-roll / Chroma Key)
  const overlays: OverlayClipItem[] = Array.isArray(project.overlays)
    ? [...project.overlays].sort((a, b) => (a.track ?? 0) - (b.track ?? 0) || a.start - b.start)
    : [];

  for (const ov of overlays) {
    const trackKey = `v${(ov.track ?? 0) + 2}`;
    if (isTrackHidden(trackKey)) continue;
    const dur = getClipTimelineDuration(ov);
    if (time < ov.start - 1e-4 || time >= ov.start + dur) continue;
    const media = mediaById.get(ov.mediaId);
    if (!media) continue;
    const src = getReadyMediaSource(`ov:${ov.id}`, media);
    if (!src) continue;

    const localT = Math.max(0, time - ov.start);
    const fadeAlpha = computeFadeGain(localT, dur, ov.fadeIn, ov.fadeOut);
    const drawTarget = ov.chromaKey?.enabled
      ? applyChromaKey(src.el, src.w, src.h, ov.chromaKey)
      : src.el;

    const rect = drawVisualSource(ctx, drawTarget, src.w, src.h, W, H, {
      transform: ov.transform,
      color: ov.color,
      kenBurns: ov.kenBurns,
      progress01: localT / Math.max(0.001, dur),
      fadeAlpha,
      fadeToBlack: false,
    });

    hitBoxes.push({
      kind: 'overlay',
      id: ov.id,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
  }

  // 3. Titles (shared renderer matching @napi-rs/canvas export 1:1!)
  for (const title of project.titles) {
    const trackKey = `t${(title.track ?? 0) + 1}`;
    if (isTrackHidden(trackKey)) continue;
    if (time < title.start - 1e-4 || time >= title.end) continue;
    const localT = Math.max(0, time - title.start);
    const bounds = renderTitleToCanvas(
      ctx as unknown as TitleCanvasContext,
      title,
      W,
      H,
      localT,
      { staticForExport: false }
    );
    hitBoxes.push({
      kind: 'title',
      id: title.id,
      x: bounds.boxX,
      y: bounds.boxY,
      width: bounds.boxWidth,
      height: bounds.boxHeight,
    });
  }

  return hitBoxes;
}
