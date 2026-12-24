import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { hasActiveColorGrade } from '../shared/colorPresets.ts';
import { getClipEnd, getClipSpeed, getClipTimelineDuration, getProjectDuration } from '../shared/time.ts';
import {
  measureTitleBounds,
  renderTitleToCanvas,
  TITLE_ANIM_DURATION,
  type TitleCanvasContext,
} from '../shared/titleRenderer.ts';
import type {
  AudioClipItem,
  ClipItem,
  ClipTransform,
  ColorGrade,
  MediaItem,
  OverlayClipItem,
  Project,
  TitleItem,
  TransitionType,
} from '../shared/types.ts';
import { registerServerFonts } from './fonts.ts';

export interface ExportSnapshot {
  project: Project;
  mediaMap: Record<string, MediaItem & { inputFilename: string }>;
}

export interface RenderCallbacks {
  onProcess: (proc: ChildProcess) => void;
  onProgress: (progress: number) => void;
  isCancelled: () => boolean;
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number(n.toFixed(6)).toString();
}

function buildAtempoChain(speed: number): string[] {
  const filters: string[] = [];
  let rem = speed;
  while (rem > 2.0) {
    filters.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    filters.push('atempo=0.5');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 1e-4) {
    filters.push(`atempo=${fmt(rem)}`);
  }
  return filters;
}

function buildColorFilters(color?: ColorGrade | null): string[] {
  if (!hasActiveColorGrade(color)) return [];
  const c = color!;
  const filters: string[] = [];
  const b = c.brightness ?? 0;
  const con = c.contrast ?? 1;
  const sat = c.saturation ?? 1;
  if (Math.abs(b) > 1e-4 || Math.abs(con - 1) > 1e-4 || Math.abs(sat - 1) > 1e-4) {
    filters.push(`eq=brightness=${fmt(b)}:contrast=${fmt(con)}:saturation=${fmt(sat)}`);
  }
  const temp = c.temperature ?? 0;
  if (Math.abs(temp) > 1e-4) {
    const rs = Math.max(-0.5, Math.min(0.5, temp * 0.25));
    const bs = Math.max(-0.5, Math.min(0.5, -temp * 0.25));
    filters.push(`colorbalance=rs=${fmt(rs)}:rm=${fmt(rs)}:bs=${fmt(bs)}:bm=${fmt(bs)}`);
  }
  const blur = c.blur ?? 0;
  if (blur > 0.1) {
    filters.push(`gblur=sigma=${fmt(blur)}`);
  }
  const vig = c.vignette ?? 0;
  if (vig > 0.01) {
    // Map 0..1 to subtle..strong vignette angle (PI/6 .. PI/2.2)
    const angle = 0.35 + vig * 0.85;
    filters.push(`vignette=angle=${fmt(angle)}`);
  }
  return filters;
}

function buildGeometryFilter(
  srcW: number,
  srcH: number,
  projW: number,
  projH: number,
  transform?: ClipTransform | null,
  options: { onBlackCanvas: boolean } = { onBlackCanvas: true }
): { filters: string[]; overlayX: number; overlayY: number; outputHasAlpha: boolean } {
  const fit = transform?.fit ?? 'contain';
  const scaleMul = transform?.scale ?? 1;
  const offX = transform?.x ?? 0;
  const offY = transform?.y ?? 0;
  const rotation = transform?.rotation ?? 0;
  const flipH = Boolean(transform?.flipH);
  const flipV = Boolean(transform?.flipV);
  const opacity = transform?.opacity ?? 1;

  const isDefaultContain =
    options.onBlackCanvas &&
    fit === 'contain' &&
    Math.abs(scaleMul - 1) < 1e-4 &&
    Math.abs(offX) < 1e-4 &&
    Math.abs(offY) < 1e-4 &&
    Math.abs(rotation) < 1e-4 &&
    !flipH &&
    !flipV &&
    Math.abs(opacity - 1) < 1e-4;

  if (isDefaultContain) {
    return {
      filters: [
        `scale=${projW}:${projH}:force_original_aspect_ratio=decrease`,
        `pad=${projW}:${projH}:(ow-iw)/2:(oh-ih)/2:color=black`,
        'setsar=1',
      ],
      overlayX: 0,
      overlayY: 0,
      outputHasAlpha: false,
    };
  }

  // Compute fitted pixel size
  let drawW: number;
  let drawH: number;
  if (fit === 'fill') {
    drawW = projW * scaleMul;
    drawH = projH * scaleMul;
  } else if (fit === 'cover') {
    const s = Math.max(projW / Math.max(1, srcW), projH / Math.max(1, srcH)) * scaleMul;
    drawW = srcW * s;
    drawH = srcH * s;
  } else {
    // contain
    const s = Math.min(projW / Math.max(1, srcW), projH / Math.max(1, srcH)) * scaleMul;
    drawW = srcW * s;
    drawH = srcH * s;
  }

  const targetW = Math.max(2, Math.round(drawW / 2) * 2);
  const targetH = Math.max(2, Math.round(drawH / 2) * 2);

  const filters: string[] = [`scale=${targetW}:${targetH}`, 'setsar=1'];
  if (flipH) filters.push('hflip');
  if (flipV) filters.push('vflip');

  const needsAlpha = !options.onBlackCanvas || Math.abs(rotation) > 1e-3 || opacity < 0.999;
  if (needsAlpha) {
    filters.push('format=rgba');
  }

  let finalW = targetW;
  let finalH = targetH;
  if (Math.abs(rotation) > 1e-3) {
    const rad = (rotation * Math.PI) / 180;
    filters.push(`rotate=${fmt(rad)}:ow=rotw(${fmt(rad)}):oh=roth(${fmt(rad)}):c=none`);
    const absCos = Math.abs(Math.cos(rad));
    const absSin = Math.abs(Math.sin(rad));
    finalW = Math.round(targetW * absCos + targetH * absSin);
    finalH = Math.round(targetW * absSin + targetH * absCos);
  }

  if (opacity < 0.999) {
    filters.push(`colorchannelmixer=aa=${fmt(Math.max(0, opacity))}`);
  }

  const overlayX = Math.round((projW - finalW) / 2 + offX * projW);
  const overlayY = Math.round((projH - finalH) / 2 + offY * projH);

  return { filters, overlayX, overlayY, outputHasAlpha: needsAlpha };
}

function mapXfadeTransition(type: TransitionType): string {
  switch (type) {
    case 'crossfade':
      return 'fade';
    case 'fadeblack':
      return 'fadeblack';
    case 'wipeleft':
      return 'wipeleft';
    case 'wiperight':
      return 'wiperight';
    case 'wipeup':
      return 'wipeup';
    case 'wipedown':
      return 'wipedown';
    case 'slideleft':
      return 'slideleft';
    case 'slideright':
      return 'slideright';
  }
}

function normalizeHexForFFmpeg(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `0x${clean}`;
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `0x${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  return '0x00ff00';
}

interface PreparedTitleAsset {
  title: TitleItem;
  mode: 'static' | 'animated-sequence';
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  staticPngPath?: string;
  animDir?: string;
  animFrameCount?: number;
  animDuration?: number;
}

function prepareTitleAssets(
  titles: TitleItem[],
  projW: number,
  projH: number,
  fps: number,
  workDir: string
): PreparedTitleAsset[] {
  registerServerFonts();
  const titlesDir = path.join(workDir, 'titles');
  fs.mkdirSync(titlesDir, { recursive: true });

  const measureCanvas = createCanvas(16, 16);
  const measureCtx = measureCanvas.getContext('2d') as unknown as TitleCanvasContext;
  const results: PreparedTitleAsset[] = [];

  for (let idx = 0; idx < titles.length; idx++) {
    const title = titles[idx];
    const hasBg = (title.backgroundOpacity ?? 0) > 0.001 && Boolean(title.backgroundColor);
    if (!title.text.trim() && !hasBg) continue;

    const bounds = measureTitleBounds(measureCtx, title, projW, projH);
    const anim = title.animation ?? 'none';

    // Extra padding for pop scale overshoot (up to ~1.12x)
    const extraMargin = anim === 'pop' ? Math.ceil(Math.max(bounds.width, bounds.height) * 0.16) : 4;
    const rawX = Math.floor(bounds.x - extraMargin);
    const rawY = Math.floor(bounds.y - extraMargin);
    const rawRight = Math.ceil(bounds.x + bounds.width + extraMargin);
    const rawBottom = Math.ceil(bounds.y + bounds.height + extraMargin);

    // Clamp to reasonable extended canvas so off-screen titles don't allocate huge buffers
    const cropX = Math.max(-projW, Math.min(projW, rawX));
    const cropY = Math.max(-projH, Math.min(projH, rawY));
    const cropRight = Math.max(cropX + 2, Math.min(projW * 2, rawRight));
    const cropBottom = Math.max(cropY + 2, Math.min(projH * 2, rawBottom));
    const cropW = Math.max(2, Math.min(projW * 2, cropRight - cropX));
    const cropH = Math.max(2, Math.min(projH * 2, cropBottom - cropY));

    const staticPngPath = path.join(titlesDir, `title_${idx}_static.png`);
    const staticCanvas = createCanvas(cropW, cropH);
    const staticCtx = staticCanvas.getContext('2d') as unknown as TitleCanvasContext;
    renderTitleToCanvas(staticCtx, title, projW, projH, title.end - title.start, {
      staticForExport: true,
      translateOffsetX: -cropX,
      translateOffsetY: -cropY,
    });
    fs.writeFileSync(staticPngPath, staticCanvas.toBuffer('image/png'));

    const dur = Math.max(0.01, title.end - title.start);
    if (anim === 'pop' || anim === 'typewriter') {
      const animDur =
        anim === 'pop'
          ? Math.min(TITLE_ANIM_DURATION, dur * 0.5)
          : Math.min(dur * 0.75, Math.max(0.4, title.text.length * 0.045));
      const animFrameCount = Math.max(1, Math.ceil(animDur * fps));
      const animDir = path.join(titlesDir, `title_${idx}_anim`);
      fs.mkdirSync(animDir, { recursive: true });

      const frameCanvas = createCanvas(cropW, cropH);
      const frameCtx = frameCanvas.getContext('2d');
      for (let f = 0; f < animFrameCount; f++) {
        frameCtx.clearRect(0, 0, cropW, cropH);
        const localT = (f + 0.5) / fps;
        renderTitleToCanvas(
          frameCtx as unknown as TitleCanvasContext,
          title,
          projW,
          projH,
          localT,
          {
            staticForExport: false,
            translateOffsetX: -cropX,
            translateOffsetY: -cropY,
          }
        );
        const frameFile = path.join(animDir, `f_${String(f + 1).padStart(5, '0')}.png`);
        fs.writeFileSync(frameFile, frameCanvas.toBuffer('image/png'));
      }

      results.push({
        title,
        mode: 'animated-sequence',
        cropX,
        cropY,
        cropW,
        cropH,
        staticPngPath,
        animDir,
        animFrameCount,
        animDuration: animFrameCount / fps,
      });
    } else {
      results.push({
        title,
        mode: 'static',
        cropX,
        cropY,
        cropW,
        cropH,
        staticPngPath,
      });
    }
  }

  return results;
}

function isTrackMuted(project: Project, key: string): boolean {
  return Boolean(project.trackStates?.[key]?.muted);
}

function isTrackHidden(project: Project, key: string): boolean {
  return Boolean(project.trackStates?.[key]?.hidden);
}

export async function renderProjectExport(
  snapshot: ExportSnapshot,
  inputsDir: string,
  workDir: string,
  outputPartPath: string,
  callbacks: RenderCallbacks
): Promise<void> {
  const { project, mediaMap } = snapshot;
  const W = project.width;
  const H = project.height;
  const fps = project.fps;
  const totalDuration = getProjectDuration(project);
  if (totalDuration <= 0) {
    throw new Error('Project has zero duration');
  }

  const totalFrames = Math.max(1, Math.round(totalDuration * fps));
  const exactTotalDur = totalFrames / fps;
  const pixFmt = W % 2 === 0 && H % 2 === 0 ? 'yuv420p' : 'yuv444p';

  const ffmpegInputs: string[] = [];
  const filterLines: string[] = [];
  const audioLabels: string[] = [];

  let nextInputIdx = 0;
  let nextLabelId = 0;
  const mkLabel = (prefix: string) => `${prefix}${nextLabelId++}`;

  const addMediaInput = (
    mediaId: string,
    inTime: number,
    srcDur: number,
    isImage: boolean,
    timelineDur: number
  ): { inputIdx: number; fineOffset: number } => {
    const info = mediaMap[mediaId];
    if (!info) {
      throw new Error(`Missing media snapshot for "${mediaId}"`);
    }
    const filePath = path.join(inputsDir, info.inputFilename);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing media input file for "${mediaId}"`);
    }

    const inputIdx = nextInputIdx++;
    if (isImage) {
      ffmpegInputs.push(
        '-loop',
        '1',
        '-framerate',
        fmt(fps),
        '-t',
        fmt(timelineDur + 0.5),
        '-i',
        filePath
      );
      return { inputIdx, fineOffset: 0 };
    }

    // Fast accurate pre-seek: jump to 1.5s before `in`, then fine-trim inside filtergraph!
    const preSeek = inTime > 1.5 ? inTime - 1.5 : 0;
    const fineOffset = inTime - preSeek;
    const readDur = fineOffset + srcDur + 1.0;

    if (preSeek > 0) {
      ffmpegInputs.push('-ss', fmt(preSeek));
    }
    ffmpegInputs.push('-t', fmt(readDur), '-i', filePath);
    return { inputIdx, fineOffset };
  };

  // =========================================================================
  // 1. MAIN VIDEO TRACK (V1) — Frame-anchored segments + gaps + xfade
  // =========================================================================
  const v1Hidden = isTrackHidden(project, 'v1');
  const v1Muted = isTrackMuted(project, 'v1');
  const sortedClips = v1Hidden
    ? []
    : [...project.clips].sort((a, b) => a.start - b.start);

  interface V1ChainItem {
    label: string;
    startFrame: number;
    endFrame: number;
    frameCount: number;
    clip?: ClipItem;
  }

  const v1Segments: V1ChainItem[] = [];
  let cursorFrame = 0;

  const pushBlackGap = (gapFrames: number, startFrame: number) => {
    if (gapFrames <= 0) return;
    const lbl = mkLabel('vgap');
    filterLines.push(
      `color=c=black:s=${W}x${H}:r=${fmt(fps)},trim=end_frame=${gapFrames},setpts=PTS-STARTPTS,settb=1/90000,format=yuv420p[${lbl}]`
    );
    v1Segments.push({
      label: lbl,
      startFrame,
      endFrame: startFrame + gapFrames,
      frameCount: gapFrames,
    });
  };

  for (let i = 0; i < sortedClips.length; i++) {
    const clip = sortedClips[i];
    const media = mediaMap[clip.mediaId];
    if (!media) continue;

    const speed = getClipSpeed(clip);
    const clipEnd = getClipEnd(clip);
    const startFrame = Math.max(cursorFrame, Math.round(clip.start * fps));
    const endFrame = Math.max(startFrame + 1, Math.round(clipEnd * fps));
    const clipFrames = endFrame - startFrame;
    const exactClipDur = clipFrames / fps;

    // Check if the NEXT clip is adjacent and requests a transitionIn
    const nextClip = sortedClips[i + 1];
    let trailingTransitionFrames = 0;
    if (nextClip?.transitionIn && nextClip.transitionIn.duration > 0) {
      const nextStartFrame = Math.round(nextClip.start * fps);
      if (Math.abs(nextStartFrame - endFrame) <= 1) {
        const nextDurFrames = Math.max(1, Math.round(getClipTimelineDuration(nextClip) * fps));
        const maxTransFrames = Math.max(
          1,
          Math.min(Math.round(nextClip.transitionIn.duration * fps), Math.floor(clipFrames * 0.9), Math.floor(nextDurFrames * 0.9))
        );
        trailingTransitionFrames = maxTransFrames;
      }
    }

    if (startFrame > cursorFrame) {
      pushBlackGap(startFrame - cursorFrame, cursorFrame);
    }

    const srcDur = clip.out - clip.in;
    const isImage = media.type === 'image';
    const emitFrames = clipFrames + trailingTransitionFrames;
    const emitDur = emitFrames / fps;

    const { inputIdx, fineOffset } = addMediaInput(clip.mediaId, clip.in, srcDur, isImage, emitDur);

    const srcW = media.width ?? W;
    const srcH = media.height ?? H;
    const geom = buildGeometryFilter(srcW, srcH, W, H, clip.transform, { onBlackCanvas: true });
    const colorFilters = buildColorFilters(clip.color);

    const vChain: string[] = [];
    if (!isImage) {
      vChain.push('setpts=PTS-STARTPTS');
      vChain.push(`trim=start=${fmt(fineOffset)}:duration=${fmt(srcDur + 0.05)}`);
      vChain.push(`setpts=(PTS-STARTPTS)/${fmt(speed)}`);
    } else {
      vChain.push('setpts=PTS-STARTPTS');
    }

    // Ken Burns smooth zoom/pan if enabled
    if (clip.kenBurns?.enabled) {
      const kb = clip.kenBurns;
      const kbFrames = Math.max(2, emitFrames);
      const scaleStart = Math.max(1, kb.startScale || 1);
      const scaleEnd = Math.max(1, kb.endScale || 1.15);
      // Pre-scale to 2x canvas for crisp sub-pixel zoompan motion
      vChain.push(`fps=${fmt(fps)}`);
      vChain.push(`scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2}`);
      const zExpr = `${fmt(scaleStart)}+(${fmt(scaleEnd - scaleStart)})*on/${kbFrames - 1}`;
      const xExpr = `(iw-iw/zoom)/2+(${fmt(kb.startX)}+(${fmt(kb.endX - kb.startX)})*on/${kbFrames - 1})*iw/zoom`;
      const yExpr = `(ih-ih/zoom)/2+(${fmt(kb.startY)}+(${fmt(kb.endY - kb.startY)})*on/${kbFrames - 1})*ih/zoom`;
      vChain.push(`zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=1:s=${W}x${H}:fps=${fmt(fps)}`);
      vChain.push('setsar=1');
    } else {
      vChain.push(`fps=${fmt(fps)}`);
      vChain.push(...geom.filters);
    }

    vChain.push(...colorFilters);

    // If clip transform was custom (not default black-padded contain), composite onto black canvas
    let clipReadyLabel: string;
    if (!clip.kenBurns?.enabled && geom.outputHasAlpha) {
      const fgLbl = mkLabel('vfg');
      const bgLbl = mkLabel('vbg');
      const compLbl = mkLabel('vcomp');
      filterLines.push(`[${inputIdx}:v]${vChain.join(',')}[${fgLbl}]`);
      filterLines.push(
        `color=c=black:s=${W}x${H}:r=${fmt(fps)}:d=${fmt(emitDur + 0.5)}[${bgLbl}]`
      );
      filterLines.push(
        `[${bgLbl}][${fgLbl}]overlay=x=${geom.overlayX}:y=${geom.overlayY}:shortest=0:eof_action=pass[${compLbl}]`
      );
      clipReadyLabel = compLbl;
    } else if (!clip.kenBurns?.enabled && (geom.overlayX !== 0 || geom.overlayY !== 0)) {
      const fgLbl = mkLabel('vfg');
      const bgLbl = mkLabel('vbg');
      const compLbl = mkLabel('vcomp');
      filterLines.push(`[${inputIdx}:v]${vChain.join(',')}[${fgLbl}]`);
      filterLines.push(
        `color=c=black:s=${W}x${H}:r=${fmt(fps)}:d=${fmt(emitDur + 0.5)}[${bgLbl}]`
      );
      filterLines.push(
        `[${bgLbl}][${fgLbl}]overlay=x=${geom.overlayX}:y=${geom.overlayY}:shortest=0:eof_action=pass[${compLbl}]`
      );
      clipReadyLabel = compLbl;
    } else {
      const rawLbl = mkLabel('vraw');
      filterLines.push(`[${inputIdx}:v]${vChain.join(',')}[${rawLbl}]`);
      clipReadyLabel = rawLbl;
    }

    // Apply fades + exact frame count padding/trimming
    const postChain: string[] = [];
    const effFadeIn = Math.min(Math.max(0, clip.fadeIn), exactClipDur);
    const effFadeOut = Math.min(Math.max(0, clip.fadeOut), exactClipDur);
    if (effFadeIn > 1e-4) {
      postChain.push(`fade=t=in:st=0:d=${fmt(effFadeIn)}`);
    }
    if (effFadeOut > 1e-4) {
      postChain.push(`fade=t=out:st=${fmt(Math.max(0, exactClipDur - effFadeOut))}:d=${fmt(effFadeOut)}`);
    }

    const padSec = trailingTransitionFrames / fps + 0.25;
    postChain.push(`tpad=stop_mode=clone:stop_duration=${fmt(padSec)}`);
    postChain.push(`trim=end_frame=${emitFrames}`);
    postChain.push('setpts=PTS-STARTPTS');
    postChain.push('settb=1/90000');
    postChain.push('format=yuv420p');

    const segLbl = mkLabel('vseg');
    filterLines.push(`[${clipReadyLabel}]${postChain.join(',')}[${segLbl}]`);

    v1Segments.push({
      label: segLbl,
      startFrame,
      endFrame,
      frameCount: clipFrames,
      clip,
    });

    // Embedded audio from V1 video clip
    if (media.type === 'video' && media.hasAudio && !clip.muted && !v1Muted && clip.volume > 0) {
      const aLbl = mkLabel('vaud');
      const aChain: string[] = [
        'asetpts=PTS-STARTPTS',
        `atrim=start=${fmt(fineOffset)}:duration=${fmt(srcDur)}`,
        'asetpts=PTS-STARTPTS',
        ...buildAtempoChain(speed),
        'aresample=48000',
        'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo',
        `atrim=0:${fmt(exactClipDur)}`,
        'asetpts=PTS-STARTPTS',
      ];
      if (Math.abs(clip.volume - 1) > 1e-4) {
        aChain.push(`volume=${fmt(clip.volume)}`);
      }
      if (effFadeIn > 1e-4) {
        aChain.push(`afade=t=in:st=0:d=${fmt(effFadeIn)}`);
      }
      if (effFadeOut > 1e-4) {
        aChain.push(`afade=t=out:st=${fmt(Math.max(0, exactClipDur - effFadeOut))}:d=${fmt(effFadeOut)}`);
      }
      const delayMs = Math.round(clip.start * 1000);
      if (delayMs > 0) {
        aChain.push(`adelay=delays=${delayMs}:all=1`);
      }
      aChain.push(`apad=whole_dur=${fmt(exactTotalDur)}`, `atrim=0:${fmt(exactTotalDur)}`);
      filterLines.push(`[${inputIdx}:a]${aChain.join(',')}[${aLbl}]`);
      audioLabels.push(aLbl);
    }

    cursorFrame = endFrame;
  }

  if (cursorFrame < totalFrames) {
    pushBlackGap(totalFrames - cursorFrame, cursorFrame);
  }

  // Merge adjacent segments that have xfade transitions, then concat everything cleanly
  const mergedV1Labels: string[] = [];
  let idx = 0;
  while (idx < v1Segments.length) {
    let curr = v1Segments[idx];
    let currLabel = curr.label;
    let currAccumFrames = curr.frameCount;

    while (
      idx + 1 < v1Segments.length &&
      curr.clip &&
      v1Segments[idx + 1].clip?.transitionIn &&
      Math.abs(v1Segments[idx + 1].startFrame - curr.endFrame) <= 1
    ) {
      const next = v1Segments[idx + 1];
      const tr = next.clip!.transitionIn!;
      const transFrames = Math.max(
        1,
        Math.min(
          Math.round(tr.duration * fps),
          Math.floor(curr.frameCount * 0.9),
          Math.floor(next.frameCount * 0.9)
        )
      );
      const offsetSec = currAccumFrames / fps;
      const transDurSec = transFrames / fps;
      const xfLbl = mkLabel('vxf');
      filterLines.push(
        `[${currLabel}][${next.label}]xfade=transition=${mapXfadeTransition(tr.type)}:duration=${fmt(transDurSec)}:offset=${fmt(offsetSec)},settb=1/90000,format=yuv420p[${xfLbl}]`
      );
      currLabel = xfLbl;
      currAccumFrames += next.frameCount;
      curr = next;
      idx++;
    }

    mergedV1Labels.push(currLabel);
    idx++;
  }

  let currentVideoLabel: string;
  if (mergedV1Labels.length === 0) {
    const blackLbl = mkLabel('vblack');
    filterLines.push(
      `color=c=black:s=${W}x${H}:r=${fmt(fps)},trim=end_frame=${totalFrames},setpts=PTS-STARTPTS,settb=1/90000,format=yuv420p[${blackLbl}]`
    );
    currentVideoLabel = blackLbl;
  } else if (mergedV1Labels.length === 1) {
    currentVideoLabel = mergedV1Labels[0];
  } else {
    const concatLbl = mkLabel('vmain');
    const inRefs = mergedV1Labels.map((l) => `[${l}]`).join('');
    filterLines.push(
      `${inRefs}concat=n=${mergedV1Labels.length}:v=1:a=0,setpts=PTS-STARTPTS,settb=1/90000,format=yuv420p[${concatLbl}]`
    );
    currentVideoLabel = concatLbl;
  }

  // =========================================================================
  // 2. OVERLAY TRACKS (V2+ PIP / B-Roll / Green Screen)
  // =========================================================================
  const overlays: OverlayClipItem[] = Array.isArray(project.overlays)
    ? [...project.overlays].sort((a, b) => (a.track ?? 0) - (b.track ?? 0) || a.start - b.start)
    : [];

  for (const ov of overlays) {
    const trackKey = `v${(ov.track ?? 0) + 2}`;
    if (isTrackHidden(project, trackKey)) continue;
    const media = mediaMap[ov.mediaId];
    if (!media) continue;

    const speed = getClipSpeed(ov);
    const srcDur = ov.out - ov.in;
    const clipDur = getClipTimelineDuration(ov);
    if (clipDur <= 0) continue;

    const isImage = media.type === 'image';
    const { inputIdx, fineOffset } = addMediaInput(ov.mediaId, ov.in, srcDur, isImage, clipDur);
    const srcW = media.width ?? W;
    const srcH = media.height ?? H;
    const geom = buildGeometryFilter(srcW, srcH, W, H, ov.transform, { onBlackCanvas: false });
    const colorFilters = buildColorFilters(ov.color);

    const ovChain: string[] = [];
    if (!isImage) {
      ovChain.push('setpts=PTS-STARTPTS');
      ovChain.push(`trim=start=${fmt(fineOffset)}:duration=${fmt(srcDur + 0.05)}`);
      ovChain.push(`setpts=(PTS-STARTPTS)/${fmt(speed)}`);
    } else {
      ovChain.push('setpts=PTS-STARTPTS');
    }
    ovChain.push(`fps=${fmt(fps)}`);
    ovChain.push(...geom.filters);
    ovChain.push(...colorFilters);

    if (ov.chromaKey?.enabled) {
      const ckColor = normalizeHexForFFmpeg(ov.chromaKey.color || '#00ff00');
      const sim = Math.max(0.01, Math.min(0.8, ov.chromaKey.similarity ?? 0.25));
      const blend = Math.max(0, Math.min(0.5, ov.chromaKey.blend ?? 0.1));
      ovChain.push(`chromakey=color=${ckColor}:similarity=${fmt(sim)}:blend=${fmt(blend)}`);
    }

    ovChain.push('format=rgba');
    const effFadeIn = Math.min(Math.max(0, ov.fadeIn), clipDur);
    const effFadeOut = Math.min(Math.max(0, ov.fadeOut), clipDur);
    if (effFadeIn > 1e-4) {
      ovChain.push(`fade=t=in:st=0:d=${fmt(effFadeIn)}:alpha=1`);
    }
    if (effFadeOut > 1e-4) {
      ovChain.push(`fade=t=out:st=${fmt(Math.max(0, clipDur - effFadeOut))}:d=${fmt(effFadeOut)}:alpha=1`);
    }
    ovChain.push(`trim=0:${fmt(clipDur)}`);
    ovChain.push(`setpts=PTS-STARTPTS+${fmt(ov.start)}/TB`);
    ovChain.push('settb=1/90000');

    const ovLbl = mkLabel('vov');
    const compLbl = mkLabel('vovcomp');
    filterLines.push(`[${inputIdx}:v]${ovChain.join(',')}[${ovLbl}]`);
    filterLines.push(
      `[${currentVideoLabel}][${ovLbl}]overlay=x=${geom.overlayX}:y=${geom.overlayY}:eof_action=pass:enable='between(t,${fmt(ov.start)},${fmt(ov.start + clipDur)})',settb=1/90000[${compLbl}]`
    );
    currentVideoLabel = compLbl;

    // Overlay embedded audio
    if (media.type === 'video' && media.hasAudio && !ov.muted && !isTrackMuted(project, trackKey) && ov.volume > 0) {
      const aLbl = mkLabel('ovaud');
      const aChain: string[] = [
        'asetpts=PTS-STARTPTS',
        `atrim=start=${fmt(fineOffset)}:duration=${fmt(srcDur)}`,
        'asetpts=PTS-STARTPTS',
        ...buildAtempoChain(speed),
        'aresample=48000',
        'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo',
        `atrim=0:${fmt(clipDur)}`,
        'asetpts=PTS-STARTPTS',
      ];
      if (Math.abs(ov.volume - 1) > 1e-4) aChain.push(`volume=${fmt(ov.volume)}`);
      if (effFadeIn > 1e-4) aChain.push(`afade=t=in:st=0:d=${fmt(effFadeIn)}`);
      if (effFadeOut > 1e-4) aChain.push(`afade=t=out:st=${fmt(Math.max(0, clipDur - effFadeOut))}:d=${fmt(effFadeOut)}`);
      const delayMs = Math.round(ov.start * 1000);
      if (delayMs > 0) aChain.push(`adelay=delays=${delayMs}:all=1`);
      aChain.push(`apad=whole_dur=${fmt(exactTotalDur)}`, `atrim=0:${fmt(exactTotalDur)}`);
      filterLines.push(`[${inputIdx}:a]${aChain.join(',')}[${aLbl}]`);
      audioLabels.push(aLbl);
    }
  }

  // =========================================================================
  // 3. TITLES (Pixel-accurate PNG overlays from shared @napi-rs/canvas renderer)
  // =========================================================================
  const visibleTitles = project.titles.filter((t) => !isTrackHidden(project, `t${(t.track ?? 0) + 1}`));
  const titleAssets = prepareTitleAssets(visibleTitles, W, H, fps, workDir);

  for (const asset of titleAssets) {
    const t = asset.title;
    const dur = Math.max(0.01, t.end - t.start);
    const anim = t.animation ?? 'none';
    const effFadeIn = Math.min(Math.max(0, t.fadeIn ?? 0), dur);
    const effFadeOut = Math.min(Math.max(0, t.fadeOut ?? 0), dur);
    const animDur = Math.min(TITLE_ANIM_DURATION, dur * 0.5);

    if (asset.mode === 'animated-sequence' && asset.animDir && asset.staticPngPath && asset.animFrameCount) {
      const seqIdx = nextInputIdx++;
      ffmpegInputs.push(
        '-framerate',
        fmt(fps),
        '-i',
        path.join(asset.animDir, 'f_%05d.png')
      );
      const animDurActual = asset.animDuration ?? asset.animFrameCount / fps;
      const holdDur = Math.max(0, dur - animDurActual);

      let titleStreamLbl: string;
      if (holdDur > 0.005) {
        const holdIdx = nextInputIdx++;
        ffmpegInputs.push(
          '-loop',
          '1',
          '-framerate',
          fmt(fps),
          '-t',
          fmt(holdDur + 0.1),
          '-i',
          asset.staticPngPath
        );
        const seqLbl = mkLabel('tseq');
        const holdLbl = mkLabel('thold');
        const joinedLbl = mkLabel('tjoin');
        filterLines.push(`[${seqIdx}:v]format=rgba,setpts=PTS-STARTPTS,settb=1/90000[${seqLbl}]`);
        filterLines.push(
          `[${holdIdx}:v]format=rgba,trim=0:${fmt(holdDur)},setpts=PTS-STARTPTS,settb=1/90000[${holdLbl}]`
        );
        filterLines.push(
          `[${seqLbl}][${holdLbl}]concat=n=2:v=1:a=0,format=rgba,setpts=PTS-STARTPTS[${joinedLbl}]`
        );
        titleStreamLbl = joinedLbl;
      } else {
        const seqLbl = mkLabel('tseq');
        filterLines.push(`[${seqIdx}:v]format=rgba,trim=0:${fmt(dur)},setpts=PTS-STARTPTS[${seqLbl}]`);
        titleStreamLbl = seqLbl;
      }

      const finalTitleLbl = mkLabel('tfin');
      const tPost: string[] = ['format=rgba'];
      if (effFadeOut > 1e-4) {
        tPost.push(`fade=t=out:st=${fmt(Math.max(0, dur - effFadeOut))}:d=${fmt(effFadeOut)}:alpha=1`);
      }
      tPost.push(`setpts=PTS-STARTPTS+${fmt(t.start)}/TB`, 'settb=1/90000');
      filterLines.push(`[${titleStreamLbl}]${tPost.join(',')}[${finalTitleLbl}]`);

      const outLbl = mkLabel('vtit');
      filterLines.push(
        `[${currentVideoLabel}][${finalTitleLbl}]overlay=x=${asset.cropX}:y=${asset.cropY}:eof_action=pass:enable='between(t,${fmt(t.start)},${fmt(t.end)})',settb=1/90000[${outLbl}]`
      );
      currentVideoLabel = outLbl;
    } else if (asset.staticPngPath) {
      const pngIdx = nextInputIdx++;
      ffmpegInputs.push(
        '-loop',
        '1',
        '-framerate',
        fmt(fps),
        '-t',
        fmt(dur + 0.1),
        '-i',
        asset.staticPngPath
      );

      const tChain: string[] = ['format=rgba', `trim=0:${fmt(dur)}`, 'setpts=PTS-STARTPTS'];
      const effectiveIn =
        effFadeIn > 1e-4
          ? effFadeIn
          : anim === 'fade' || anim === 'slideUp' || anim === 'slideDown' || anim === 'slideLeft' || anim === 'slideRight'
            ? animDur
            : 0;
      if (effectiveIn > 1e-4) {
        tChain.push(`fade=t=in:st=0:d=${fmt(effectiveIn)}:alpha=1`);
      }
      if (effFadeOut > 1e-4) {
        tChain.push(`fade=t=out:st=${fmt(Math.max(0, dur - effFadeOut))}:d=${fmt(effFadeOut)}:alpha=1`);
      }
      tChain.push(`setpts=PTS-STARTPTS+${fmt(t.start)}/TB`, 'settb=1/90000');

      const tLbl = mkLabel('tt');
      filterLines.push(`[${pngIdx}:v]${tChain.join(',')}[${tLbl}]`);

      // Compute x/y overlay expression matching computeTitleAnimation cubic ease-out
      let xExpr = String(asset.cropX);
      let yExpr = String(asset.cropY);
      const slideDistY = fmt(H * 0.055);
      const slideDistX = fmt(W * 0.055);
      const pExpr = `min(1,max(0,(t-${fmt(t.start)})/${fmt(Math.max(0.01, animDur))}))`;

      if (anim === 'slideUp') {
        yExpr = `'${asset.cropY}+pow(1-${pExpr},3)*${slideDistY}'`;
      } else if (anim === 'slideDown') {
        yExpr = `'${asset.cropY}-pow(1-${pExpr},3)*${slideDistY}'`;
      } else if (anim === 'slideLeft') {
        xExpr = `'${asset.cropX}+pow(1-${pExpr},3)*${slideDistX}'`;
      } else if (anim === 'slideRight') {
        xExpr = `'${asset.cropX}-pow(1-${pExpr},3)*${slideDistX}'`;
      }

      const outLbl = mkLabel('vtit');
      filterLines.push(
        `[${currentVideoLabel}][${tLbl}]overlay=x=${xExpr}:y=${yExpr}:eof_action=pass:enable='between(t,${fmt(t.start)},${fmt(t.end)})',settb=1/90000[${outLbl}]`
      );
      currentVideoLabel = outLbl;
    }
  }

  // Final video formatting & exact frame count
  const finalVideoLabel = 'vout';
  filterLines.push(
    `[${currentVideoLabel}]fps=${fmt(fps)},trim=end_frame=${totalFrames},setpts=PTS-STARTPTS,format=${pixFmt}[${finalVideoLabel}]`
  );

  // =========================================================================
  // 4. DEDICATED AUDIO TRACKS (Music, Voiceover, SFX — overlapping allowed!)
  // =========================================================================
  const audioItems: AudioClipItem[] = project.audio;
  for (const a of audioItems) {
    const trackKey = `a${(a.track ?? 0) + 1}`;
    if (a.muted || isTrackMuted(project, trackKey) || a.volume <= 0) continue;
    const media = mediaMap[a.mediaId];
    if (!media || !media.hasAudio) continue;

    const speed = getClipSpeed(a);
    const srcDur = a.out - a.in;
    const clipDur = getClipTimelineDuration(a);
    if (clipDur <= 0) continue;

    const { inputIdx, fineOffset } = addMediaInput(a.mediaId, a.in, srcDur, false, clipDur);
    const aChain: string[] = [
      'asetpts=PTS-STARTPTS',
      `atrim=start=${fmt(fineOffset)}:duration=${fmt(srcDur)}`,
      'asetpts=PTS-STARTPTS',
      ...buildAtempoChain(speed),
      'aresample=48000',
      'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo',
      `atrim=0:${fmt(clipDur)}`,
      'asetpts=PTS-STARTPTS',
    ];

    // 3-band EQ
    if (a.eq) {
      if (a.eq.low && Math.abs(a.eq.low) > 0.1) {
        aChain.push(`equalizer=f=120:width_type=o:width=1.5:g=${fmt(a.eq.low)}`);
      }
      if (a.eq.mid && Math.abs(a.eq.mid) > 0.1) {
        aChain.push(`equalizer=f=1000:width_type=o:width=1.5:g=${fmt(a.eq.mid)}`);
      }
      if (a.eq.high && Math.abs(a.eq.high) > 0.1) {
        aChain.push(`equalizer=f=6000:width_type=o:width=1.5:g=${fmt(a.eq.high)}`);
      }
    }

    if (Math.abs(a.volume - 1) > 1e-4) {
      aChain.push(`volume=${fmt(a.volume)}`);
    }

    const effFadeIn = Math.min(Math.max(0, a.fadeIn), clipDur);
    const effFadeOut = Math.min(Math.max(0, a.fadeOut), clipDur);
    if (effFadeIn > 1e-4) {
      aChain.push(`afade=t=in:st=0:d=${fmt(effFadeIn)}`);
    }
    if (effFadeOut > 1e-4) {
      aChain.push(`afade=t=out:st=${fmt(Math.max(0, clipDur - effFadeOut))}:d=${fmt(effFadeOut)}`);
    }

    if (a.pan && Math.abs(a.pan) > 0.01) {
      const p = Math.max(-1, Math.min(1, a.pan));
      const leftGain = p > 0 ? 1 - p : 1;
      const rightGain = p < 0 ? 1 + p : 1;
      aChain.push(`pan=stereo|c0=${fmt(leftGain)}*c0|c1=${fmt(rightGain)}*c1`);
    }

    const delayMs = Math.round(a.start * 1000);
    if (delayMs > 0) {
      aChain.push(`adelay=delays=${delayMs}:all=1`);
    }
    aChain.push(`apad=whole_dur=${fmt(exactTotalDur)}`, `atrim=0:${fmt(exactTotalDur)}`);

    const aLbl = mkLabel('aud');
    filterLines.push(`[${inputIdx}:a]${aChain.join(',')}[${aLbl}]`);
    audioLabels.push(aLbl);
  }

  // Silent stereo 48kHz base bed covering exact total duration
  filterLines.push(
    `anullsrc=r=48000:cl=stereo,atrim=0:${fmt(exactTotalDur)},asetpts=PTS-STARTPTS[abase]`
  );

  const finalAudioLabel = 'aout';
  if (audioLabels.length === 0) {
    filterLines.push(`[abase]anull[${finalAudioLabel}]`);
  } else {
    const allAudioRefs = ['[abase]', ...audioLabels.map((l) => `[${l}]`)].join('');
    filterLines.push(
      `${allAudioRefs}amix=inputs=${audioLabels.length + 1}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.98:attack=5:release=50:level=disabled,atrim=0:${fmt(exactTotalDur)}[${finalAudioLabel}]`
    );
  }

  // Write filtergraph to file so huge multi-clip timelines never exceed OS ARG_MAX
  const filterScriptPath = path.join(workDir, 'filtergraph.txt');
  fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf8');

  const ffmpegArgs = [
    '-hide_banner',
    '-y',
    ...ffmpegInputs,
    '-filter_complex_script',
    filterScriptPath,
    '-map',
    `[${finalVideoLabel}]`,
    '-map',
    `[${finalAudioLabel}]`,
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '19',
    '-pix_fmt',
    pixFmt,
    '-r',
    fmt(fps),
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    'mp4',
    outputPartPath,
  ];

  await new Promise<void>((resolve, reject) => {
    if (callbacks.isCancelled()) {
      reject(new Error('Export cancelled'));
      return;
    }

    const proc = spawn('ffmpeg', ffmpegArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    callbacks.onProcess(proc);

    let stderrBuf = '';
    let stdoutBuf = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=')) {
          const us = Number.parseInt(trimmed.slice('out_time_us='.length), 10);
          if (Number.isFinite(us) && us >= 0) {
            const p = Math.min(0.99, Math.max(0, us / (exactTotalDur * 1_000_000)));
            callbacks.onProgress(p);
          }
        } else if (trimmed.startsWith('out_time_ms=')) {
          const us = Number.parseInt(trimmed.slice('out_time_ms='.length), 10);
          if (Number.isFinite(us) && us >= 0) {
            const p = Math.min(0.99, Math.max(0, us / (exactTotalDur * 1_000_000)));
            callbacks.onProgress(p);
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 32000) stderrBuf = stderrBuf.slice(-16000);
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to launch ffmpeg: ${err.message}`));
    });

    proc.on('close', (code, signal) => {
      if (callbacks.isCancelled()) {
        reject(new Error('Export cancelled'));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        const tail = stderrBuf
          .split('\n')
          .filter((l) => l.trim().length > 0)
          .slice(-8)
          .join(' | ');
        reject(new Error(`FFmpeg exited with code ${code ?? signal}: ${tail}`));
      }
    });
  });
}
