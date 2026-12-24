import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import {
  getClipDuration,
  getClipSpeed,
  getProjectDuration,
  hasNonDefaultFilters,
  sortClipsByStart,
} from '../shared/timelineMath.js';
import {
  type Canvas2DLike,
  drawTitleToCanvas,
  measureTitleBounds,
} from '../shared/titleRenderer.js';
import type {
  Clip,
  ClipFilters,
  MediaItem,
  OverlayClip,
  Project,
  TitleItem,
  TransitionType,
} from '../shared/types.js';
import { FONTS_DIR } from './config.js';

let fontsRegistered = false;

export function registerServerFonts(): void {
  if (fontsRegistered) return;
  fontsRegistered = true;
  const fontFiles: Array<[string, string]> = [
    ['Inter.ttf', 'Inter'],
    ['SpaceGrotesk.ttf', 'Space Grotesk'],
    ['Oswald.ttf', 'Oswald'],
    ['PlayfairDisplay.ttf', 'Playfair Display'],
    ['JetBrainsMono.ttf', 'JetBrains Mono'],
  ];
  for (const [file, family] of fontFiles) {
    const fullPath = path.join(FONTS_DIR, file);
    if (fs.existsSync(fullPath)) {
      try {
        GlobalFonts.registerFromPath(fullPath, family);
      } catch (err) {
        console.warn(`Warning: failed to register font ${file}:`, err);
      }
    }
  }
}

export interface SnapshotMediaEntry {
  meta: MediaItem;
  path: string;
}

export interface RenderOptions {
  project: Project;
  mediaManifest: Record<string, SnapshotMediaEntry>;
  workDir: string;
  outputPath: string;
  onProgress: (progress: number) => void;
  onSpawn: (child: ChildProcess) => void;
  isCancelled: () => boolean;
}

function sanitizeColorHex(color: string | undefined, fallback = '0x000000'): string {
  if (!color) return fallback;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(color.trim());
  return m ? `0x${m[1].toLowerCase()}` : fallback;
}

function buildAtempoChain(speed: number): string[] {
  const filters: string[] = [];
  let s = speed;
  while (s > 2.0) {
    filters.push('atempo=2.0');
    s /= 2.0;
  }
  while (s < 0.5) {
    filters.push('atempo=0.5');
    s /= 0.5;
  }
  if (Math.abs(s - 1) > 1e-4) {
    filters.push(`atempo=${s.toFixed(6)}`);
  }
  return filters;
}

function buildVideoFilters(f: ClipFilters | undefined): string[] {
  if (!f || !hasNonDefaultFilters(f)) return [];
  const chain: string[] = [];
  const b = f.brightness ?? 0;
  const c = f.contrast ?? 0;
  const s = f.saturation ?? 0;
  if (Math.abs(b) > 1e-4 || Math.abs(c) > 1e-4 || Math.abs(s) > 1e-4) {
    const eqB = Math.max(-1, Math.min(1, b * 0.5));
    const eqC = Math.max(0.2, Math.min(2.5, 1 + c));
    const eqS = Math.max(0, Math.min(3, 1 + s));
    chain.push(`eq=brightness=${eqB.toFixed(4)}:contrast=${eqC.toFixed(4)}:saturation=${eqS.toFixed(4)}`);
  }
  const temp = f.temperature ?? 0;
  if (Math.abs(temp) > 1e-4) {
    const rs = Math.max(-0.5, Math.min(0.5, temp * 0.22));
    const bs = Math.max(-0.5, Math.min(0.5, -temp * 0.22));
    const rm = Math.max(-0.5, Math.min(0.5, temp * 0.14));
    const bm = Math.max(-0.5, Math.min(0.5, -temp * 0.14));
    chain.push(
      `colorbalance=rs=${rs.toFixed(4)}:bs=${bs.toFixed(4)}:rm=${rm.toFixed(4)}:bm=${bm.toFixed(4)}`
    );
  }
  const blur = f.blur ?? 0;
  if (blur > 0.05) {
    chain.push(`gblur=sigma=${Math.min(30, blur).toFixed(2)}`);
  }
  const vig = f.vignette ?? 0;
  if (vig > 0.01) {
    const angle = (Math.PI / 5) * (0.5 + vig * 1.4);
    chain.push(`vignette=angle=${angle.toFixed(4)}`);
  }
  return chain;
}

function mapTransitionToXfade(type: TransitionType): string | null {
  switch (type) {
    case 'dissolve':
      return 'fade';
    case 'fadeBlack':
      return 'fadeblack';
    case 'wipeLeft':
      return 'wipeleft';
    case 'wipeRight':
      return 'wiperight';
    case 'slideLeft':
      return 'slideleft';
    case 'slideRight':
      return 'slideright';
    case 'zoomIn':
      return 'zoomin';
    case 'none':
      return null;
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

interface RenderedTitleAsset {
  pngPath: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

function renderTitlePng(
  title: TitleItem,
  projectW: number,
  projectH: number,
  outPath: string,
  overrideText?: string
): RenderedTitleAsset {
  registerServerFonts();
  const measureCanvas = createCanvas(16, 16);
  const measureCtx = measureCanvas.getContext('2d') as unknown as Canvas2DLike;
  const fullBounds = measureTitleBounds(measureCtx, title, projectW, projectH);

  // Extra margin for stroke + drop shadow
  const margin = Math.ceil(Math.max(16, fullBounds.fontSize * 0.45));
  const rawLeft = Math.floor(fullBounds.x - margin);
  const rawTop = Math.floor(fullBounds.y - margin);
  const rawW = Math.max(2, Math.ceil(fullBounds.width + margin * 2));
  const rawH = Math.max(2, Math.ceil(fullBounds.height + margin * 2));

  // Clamp canvas size reasonably so huge offscreen text doesn't OOM
  const canvasW = Math.min(projectW * 2, rawW);
  const canvasH = Math.min(projectH * 2, rawH);

  const canvas = createCanvas(canvasW, canvasH);
  const ctx = canvas.getContext('2d') as unknown as Canvas2DLike;

  const drawItem: TitleItem = overrideText !== undefined ? { ...title, text: overrideText } : title;
  // Render without time-based alpha/translate since ffmpeg handles fade/motion cleanly
  drawTitleToCanvas(
    ctx,
    { ...drawItem, animation: 'none' },
    projectW,
    projectH,
    undefined,
    { x: rawLeft, y: rawTop }
  );

  const pngBuf = canvas.toBuffer('image/png');
  fs.writeFileSync(outPath, pngBuf);

  return {
    pngPath: outPath,
    left: rawLeft,
    top: rawTop,
    width: canvasW,
    height: canvasH,
  };
}

export async function renderProjectToMp4(options: RenderOptions): Promise<void> {
  const { project, mediaManifest, workDir, outputPath, onProgress, onSpawn, isCancelled } = options;
  fs.mkdirSync(workDir, { recursive: true });
  registerServerFonts();

  const W = project.width;
  const H = project.height;
  const fps = project.fps;
  const bgHex = sanitizeColorHex(project.backgroundColor, '0x000000');

  const totalDuration = getProjectDuration(project);
  if (totalDuration <= 0) {
    throw new Error('Project timeline is empty (duration is 0 seconds)');
  }
  const totalFrames = Math.max(1, Math.round(totalDuration * fps));
  const exactTotalDuration = totalFrames / fps;

  const inputArgs: string[] = [];
  const filterLines: string[] = [];
  let nextInputIdx = 0;

  const addInput = (args: string[]): number => {
    const idx = nextInputIdx++;
    inputArgs.push(...args);
    return idx;
  };

  // =========================================================================
  // 1. MAIN VIDEO TRACK (clips + gaps + optional transitions)
  // =========================================================================
  interface VideoSegment {
    label: string;
    frames: number;
    duration: number;
    isClip: boolean;
    transitionIn?: { xfadeName: string; duration: number };
  }

  const sortedClips = sortClipsByStart(project.clips);
  const segments: VideoSegment[] = [];
  let cursorFrame = 0;
  let segCounter = 0;

  const pushBlackGap = (frames: number) => {
    if (frames <= 0) return;
    const label = `vseg_${segCounter++}`;
    const dur = frames / fps;
    filterLines.push(
      `color=c=${bgHex}:s=${W}x${H}:r=${fps}:d=${(dur + 0.1).toFixed(6)},trim=start_frame=0:end_frame=${frames},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[${label}]`
    );
    segments.push({ label, frames, duration: dur, isClip: false });
  };

  for (const clip of sortedClips) {
    const entry = mediaManifest[clip.mediaId];
    if (!entry) {
      throw new Error(`Missing snapshotted media "${clip.mediaId}"`);
    }

    const startFrame = Math.max(cursorFrame, Math.round(clip.start * fps));
    const clipDur = getClipDuration(clip);
    const desiredEndFrame = Math.round((clip.start + clipDur) * fps);
    const endFrame = Math.min(totalFrames, Math.max(startFrame + 1, desiredEndFrame));
    const clipFrames = endFrame - startFrame;
    if (clipFrames <= 0) continue;

    if (startFrame > cursorFrame) {
      pushBlackGap(startFrame - cursorFrame);
    }

    const segDur = clipFrames / fps;
    const speed = getClipSpeed(clip);
    const srcDur = clip.out - clip.in;

    let inpIdx: number;
    if (entry.meta.type === 'image') {
      inpIdx = addInput([
        '-loop',
        '1',
        '-framerate',
        String(fps),
        '-t',
        (segDur + 0.25).toFixed(6),
        '-i',
        entry.path,
      ]);
    } else {
      inpIdx = addInput([
        '-ss',
        clip.in.toFixed(6),
        '-t',
        (srcDur + 0.5).toFixed(6),
        '-i',
        entry.path,
      ]);
    }

    const chain: string[] = [];
    if (Math.abs(speed - 1) > 1e-4) {
      chain.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(6)}`);
    } else {
      chain.push('setpts=PTS-STARTPTS');
    }
    chain.push(`fps=${fps}`);
    chain.push(`trim=start_frame=0:end_frame=${clipFrames}`);
    chain.push('setpts=PTS-STARTPTS');

    // Fit mode
    const fit = clip.fit ?? 'contain';
    const hasCustomTransform =
      Math.abs((clip.scale ?? 1) - 1) > 1e-3 ||
      Math.abs(clip.offsetX ?? 0) > 1e-3 ||
      Math.abs(clip.offsetY ?? 0) > 1e-3 ||
      Math.abs(clip.rotation ?? 0) > 1e-2;

    if (fit === 'cover') {
      chain.push(`scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos`);
      chain.push(`crop=${W}:${H}`);
    } else if (fit === 'fill') {
      chain.push(`scale=${W}:${H}:flags=lanczos`);
    } else {
      chain.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos`);
      chain.push(`pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${bgHex}`);
    }
    chain.push('setsar=1');

    if (clip.flipH) chain.push('hflip');
    if (clip.flipV) chain.push('vflip');

    // Apply color & visual filters
    chain.push(...buildVideoFilters(clip.filters));

    // Apply custom scale / pan / rotation if non-default
    const rawLabel = `vraw_${segCounter}`;
    let curLabel: string;

    if (hasCustomTransform) {
      const sc = Math.max(0.1, Math.min(5, clip.scale ?? 1));
      const scaledW = Math.max(2, Math.round(W * sc));
      const scaledH = Math.max(2, Math.round(H * sc));
      const rad = ((clip.rotation ?? 0) * Math.PI) / 180;
      const offX = Math.round((clip.offsetX ?? 0) * W);
      const offY = Math.round((clip.offsetY ?? 0) * H);

      chain.push('format=rgba');
      chain.push(`scale=${scaledW}:${scaledH}:flags=lanczos`);
      if (Math.abs(rad) > 1e-4) {
        chain.push(`rotate=${rad.toFixed(6)}:ow=rotw(${rad.toFixed(6)}):oh=roth(${rad.toFixed(6)}):fillcolor=0x00000000`);
      }
      filterLines.push(`[${inpIdx}:v]${chain.join(',')}[${rawLabel}]`);

      const bgLabel = `vbg_${segCounter}`;
      const xformedLabel = `vxf_${segCounter}`;
      filterLines.push(
        `color=c=${bgHex}:s=${W}x${H}:r=${fps}:d=${(segDur + 0.1).toFixed(6)},trim=start_frame=0:end_frame=${clipFrames},setpts=PTS-STARTPTS,format=rgba[${bgLabel}]`
      );
      filterLines.push(
        `[${bgLabel}][${rawLabel}]overlay=x=(W-w)/2+${offX}:y=(H-h)/2+${offY}:shortest=1[${xformedLabel}]`
      );
      curLabel = xformedLabel;
    } else {
      filterLines.push(`[${inpIdx}:v]${chain.join(',')}[${rawLabel}]`);
      curLabel = rawLabel;
    }

    // Opacity & fades
    const postChain: string[] = [];
    const opacity = clip.opacity ?? 1;
    if (opacity < 0.999) {
      const bgOpLabel = `vopbg_${segCounter}`;
      const opFgLabel = `vopfg_${segCounter}`;
      const opOutLabel = `vop_${segCounter}`;
      filterLines.push(`[${curLabel}]format=rgba,colorchannelmixer=aa=${Math.max(0, Math.min(1, opacity)).toFixed(4)}[${opFgLabel}]`);
      filterLines.push(
        `color=c=${bgHex}:s=${W}x${H}:r=${fps}:d=${(segDur + 0.1).toFixed(6)},trim=start_frame=0:end_frame=${clipFrames},setpts=PTS-STARTPTS[${bgOpLabel}]`
      );
      filterLines.push(`[${bgOpLabel}][${opFgLabel}]overlay=0:0:shortest=1[${opOutLabel}]`);
      curLabel = opOutLabel;
    }

    const fadeIn = Math.max(0, Math.min(clip.fadeIn ?? 0, segDur));
    const fadeOut = Math.max(0, Math.min(clip.fadeOut ?? 0, segDur));
    if (fadeIn > 0.001) {
      postChain.push(`fade=t=in:st=0:d=${fadeIn.toFixed(6)}:color=black`);
    }
    if (fadeOut > 0.001) {
      const st = Math.max(0, segDur - fadeOut);
      postChain.push(`fade=t=out:st=${st.toFixed(6)}:d=${fadeOut.toFixed(6)}:color=black`);
    }
    postChain.push('format=yuv420p');

    const segLabel = `vseg_${segCounter++}`;
    filterLines.push(`[${curLabel}]${postChain.join(',')}[${segLabel}]`);

    let transitionIn: { xfadeName: string; duration: number } | undefined;
    if (clip.transitionIn && clip.transitionIn.type !== 'none' && clip.transitionIn.duration > 0.02) {
      const xfadeName = mapTransitionToXfade(clip.transitionIn.type);
      const prevSeg = segments[segments.length - 1];
      if (xfadeName && prevSeg && prevSeg.isClip) {
        const td = Math.min(clip.transitionIn.duration, segDur * 0.8, prevSeg.duration * 0.9);
        if (td > 0.02) {
          transitionIn = { xfadeName, duration: td };
        }
      }
    }

    segments.push({
      label: segLabel,
      frames: clipFrames,
      duration: segDur,
      isClip: true,
      transitionIn,
    });
    cursorFrame = endFrame;
  }

  if (cursorFrame < totalFrames) {
    pushBlackGap(totalFrames - cursorFrame);
  }
  if (segments.length === 0) {
    pushBlackGap(totalFrames);
  }

  // Assemble main track from segments (handling transitions without shifting timestamps!)
  let currentVideoLabel: string;
  if (segments.length === 1) {
    currentVideoLabel = segments[0].label;
  } else {
    const hasAnyTransition = segments.some((s) => Boolean(s.transitionIn));
    if (!hasAnyTransition) {
      const inputs = segments.map((s) => `[${s.label}]`).join('');
      filterLines.push(`${inputs}concat=n=${segments.length}:v=1:a=0[v_main_raw]`);
      currentVideoLabel = 'v_main_raw';
    } else {
      // Chain segments left-to-right; for clips with transitionIn, clone-pad previous tail by `d` and xfade at exact cut!
      let accLabel = segments[0].label;
      let accDur = segments[0].duration;
      for (let i = 1; i < segments.length; i++) {
        const seg = segments[i];
        const nextLabel = `vchain_${i}`;
        if (seg.transitionIn) {
          const td = seg.transitionIn.duration;
          const padLabel = `vpad_${i}`;
          filterLines.push(
            `[${accLabel}]tpad=stop_mode=clone:stop_duration=${td.toFixed(6)},settb=AVTB[${padLabel}]`
          );
          const normSegLabel = `vtb_${i}`;
          filterLines.push(`[${seg.label}]settb=AVTB[${normSegLabel}]`);
          filterLines.push(
            `[${padLabel}][${normSegLabel}]xfade=transition=${seg.transitionIn.xfadeName}:duration=${td.toFixed(6)}:offset=${accDur.toFixed(6)}[${nextLabel}]`
          );
        } else {
          filterLines.push(`[${accLabel}][${seg.label}]concat=n=2:v=1:a=0[${nextLabel}]`);
        }
        accLabel = nextLabel;
        accDur += seg.duration;
      }
      currentVideoLabel = accLabel;
    }
  }

  // Ensure exact frame rate and total duration on main video stream
  filterLines.push(
    `[${currentVideoLabel}]fps=${fps},trim=start_frame=0:end_frame=${totalFrames},setpts=PTS-STARTPTS,format=yuv420p[v_main]`
  );
  currentVideoLabel = 'v_main';

  // =========================================================================
  // 2. OVERLAY / B-ROLL TRACK (project.overlays)
  // =========================================================================
  const overlays: OverlayClip[] = project.overlays ?? [];
  for (let i = 0; i < overlays.length; i++) {
    const ov = overlays[i];
    const entry = mediaManifest[ov.mediaId];
    if (!entry) continue;

    const dur = getClipDuration(ov);
    if (dur <= 0) continue;
    const speed = getClipSpeed(ov);
    const srcDur = ov.out - ov.in;
    const ovEnd = ov.start + dur;

    let inpIdx: number;
    if (entry.meta.type === 'image') {
      inpIdx = addInput(['-loop', '1', '-framerate', String(fps), '-t', (dur + 0.25).toFixed(6), '-i', entry.path]);
    } else {
      inpIdx = addInput(['-ss', ov.in.toFixed(6), '-t', (srcDur + 0.4).toFixed(6), '-i', entry.path]);
    }

    const boxW = Math.max(2, Math.round(ov.width * W));
    const boxH = Math.max(2, Math.round(ov.height * H));
    const left = Math.round(ov.x * W - boxW / 2);
    const top = Math.round(ov.y * H - boxH / 2);

    const ovChain: string[] = [];
    if (Math.abs(speed - 1) > 1e-4) {
      ovChain.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(6)}`);
    } else {
      ovChain.push('setpts=PTS-STARTPTS');
    }
    ovChain.push(`fps=${fps}`);
    ovChain.push(`trim=0:${dur.toFixed(6)}`);
    ovChain.push('setpts=PTS-STARTPTS');
    ovChain.push(`scale=${boxW}:${boxH}:force_original_aspect_ratio=increase:flags=lanczos`);
    ovChain.push(`crop=${boxW}:${boxH}`);
    ovChain.push('setsar=1');
    ovChain.push(...buildVideoFilters(ov.filters));
    ovChain.push('format=rgba');

    const op = ov.opacity ?? 1;
    if (op < 0.999) {
      ovChain.push(`colorchannelmixer=aa=${Math.max(0, Math.min(1, op)).toFixed(4)}`);
    }
    const fIn = Math.max(0, Math.min(ov.fadeIn ?? 0, dur));
    const fOut = Math.max(0, Math.min(ov.fadeOut ?? 0, dur));
    if (fIn > 0.001) {
      ovChain.push(`fade=t=in:st=0:d=${fIn.toFixed(6)}:alpha=1`);
    }
    if (fOut > 0.001) {
      ovChain.push(`fade=t=out:st=${Math.max(0, dur - fOut).toFixed(6)}:d=${fOut.toFixed(6)}:alpha=1`);
    }
    ovChain.push(`setpts=PTS-STARTPTS+${ov.start.toFixed(6)}/TB`);

    const ovLabel = `vov_${i}`;
    const compLabel = `vcomp_ov_${i}`;
    filterLines.push(`[${inpIdx}:v]${ovChain.join(',')}[${ovLabel}]`);
    filterLines.push(
      `[${currentVideoLabel}][${ovLabel}]overlay=x=${left}:y=${top}:enable='between(t,${ov.start.toFixed(6)},${ovEnd.toFixed(6)})':eof_action=pass:shortest=0[${compLabel}]`
    );
    currentVideoLabel = compLabel;
  }

  // =========================================================================
  // 3. TITLES & CAPTIONS (Skia RGBA PNGs — pixel-matched with preview!)
  // =========================================================================
  for (let i = 0; i < project.titles.length; i++) {
    const title = project.titles[i];
    const dur = title.end - title.start;
    if (dur <= 0 || title.text.length === 0) continue;

    const anim = title.animation ?? 'none';
    const animDur = Math.min(title.animationDuration ?? 0.35, dur * 0.45);

    if (anim === 'typewriter' && title.text.length > 1) {
      // Render discrete typing steps for crisp typewriter reveal
      const typeDur = Math.min(Math.max(animDur * 2, 0.5), dur * 0.7);
      const maxSteps = Math.min(title.text.length, 24);
      for (let step = 1; step <= maxSteps; step++) {
        const chars = Math.max(1, Math.round((step / maxSteps) * title.text.length));
        const stepStart = title.start + ((step - 1) / maxSteps) * typeDur;
        const stepEnd = step === maxSteps ? title.end : title.start + (step / maxSteps) * typeDur;
        if (stepEnd <= stepStart) continue;

        const pngPath = path.join(workDir, `title_${i}_tw_${step}.png`);
        const asset = renderTitlePng(title, W, H, pngPath, title.text.slice(0, chars));
        const inpIdx = addInput(['-loop', '1', '-framerate', String(fps), '-t', (stepEnd - stepStart + 0.1).toFixed(6), '-i', asset.pngPath]);

        const tLabel = `vtw_${i}_${step}`;
        const outLabel = `vcomp_tw_${i}_${step}`;
        const chain: string[] = ['format=rgba'];
        if (step === maxSteps && animDur > 0.01) {
          const lastDur = stepEnd - stepStart;
          const outFade = Math.min(animDur, lastDur);
          chain.push(`fade=t=out:st=${Math.max(0, lastDur - outFade).toFixed(6)}:d=${outFade.toFixed(6)}:alpha=1`);
        }
        chain.push(`setpts=PTS-STARTPTS+${stepStart.toFixed(6)}/TB`);
        filterLines.push(`[${inpIdx}:v]${chain.join(',')}[${tLabel}]`);
        filterLines.push(
          `[${currentVideoLabel}][${tLabel}]overlay=x=${asset.left}:y=${asset.top}:enable='between(t,${stepStart.toFixed(6)},${stepEnd.toFixed(6)})':eof_action=pass:shortest=0[${outLabel}]`
        );
        currentVideoLabel = outLabel;
      }
      continue;
    }

    const pngPath = path.join(workDir, `title_${i}.png`);
    const asset = renderTitlePng(title, W, H, pngPath);
    const inpIdx = addInput([
      '-loop',
      '1',
      '-framerate',
      String(fps),
      '-t',
      (dur + 0.2).toFixed(6),
      '-i',
      asset.pngPath,
    ]);

    const tLabel = `vtitle_${i}`;
    const outLabel = `vcomp_t_${i}`;
    const chain: string[] = ['format=rgba'];

    if ((anim === 'fade' || anim === 'slideUp' || anim === 'pop') && animDur > 0.01) {
      chain.push(`fade=t=in:st=0:d=${animDur.toFixed(6)}:alpha=1`);
      chain.push(`fade=t=out:st=${Math.max(0, dur - animDur).toFixed(6)}:d=${animDur.toFixed(6)}:alpha=1`);
    }
    chain.push(`setpts=PTS-STARTPTS+${title.start.toFixed(6)}/TB`);
    filterLines.push(`[${inpIdx}:v]${chain.join(',')}[${tLabel}]`);

    let yExpr = String(asset.top);
    if (anim === 'slideUp' && animDur > 0.01) {
      const offset = Math.round(H * 0.04);
      yExpr = `'${asset.top}+if(lt(t-${title.start.toFixed(6)},${animDur.toFixed(6)}),pow(1-(t-${title.start.toFixed(6)})/${animDur.toFixed(6)},3)*${offset},0)'`;
    }

    filterLines.push(
      `[${currentVideoLabel}][${tLabel}]overlay=x=${asset.left}:y=${yExpr}:enable='between(t,${title.start.toFixed(6)},${title.end.toFixed(6)})':eof_action=pass:shortest=0[${outLabel}]`
    );
    currentVideoLabel = outLabel;
  }

  const pixFmt = W % 2 === 0 && H % 2 === 0 ? 'yuv420p' : 'yuv444p';
  filterLines.push(`[${currentVideoLabel}]format=${pixFmt}[v_out]`);

  // =========================================================================
  // 4. AUDIO MIXING (main clips audio + overlays audio + audio tracks)
  // =========================================================================
  filterLines.push(
    `anullsrc=r=48000:cl=stereo,atrim=0:${exactTotalDuration.toFixed(6)},asetpts=PTS-STARTPTS[a_base]`
  );

  interface AudioJob {
    path: string;
    start: number;
    inTime: number;
    outTime: number;
    volume: number;
    fadeIn: number;
    fadeOut: number;
    speed: number;
    pan: number;
  }

  const audioJobs: AudioJob[] = [];

  for (const clip of sortedClips) {
    const entry = mediaManifest[clip.mediaId];
    if (!entry || !entry.meta.hasAudio || clip.muted || clip.volume <= 0) continue;
    audioJobs.push({
      path: entry.path,
      start: clip.start,
      inTime: clip.in,
      outTime: clip.out,
      volume: clip.volume,
      fadeIn: clip.fadeIn ?? 0,
      fadeOut: clip.fadeOut ?? 0,
      speed: getClipSpeed(clip),
      pan: 0,
    });
  }

  for (const ov of overlays) {
    const entry = mediaManifest[ov.mediaId];
    const vol = ov.volume ?? 1;
    if (!entry || !entry.meta.hasAudio || ov.muted || vol <= 0) continue;
    audioJobs.push({
      path: entry.path,
      start: ov.start,
      inTime: ov.in,
      outTime: ov.out,
      volume: vol,
      fadeIn: ov.fadeIn ?? 0,
      fadeOut: ov.fadeOut ?? 0,
      speed: getClipSpeed(ov),
      pan: 0,
    });
  }

  for (const a of project.audio) {
    const entry = mediaManifest[a.mediaId];
    if (!entry || !entry.meta.hasAudio || a.muted || a.volume <= 0) continue;
    audioJobs.push({
      path: entry.path,
      start: a.start,
      inTime: a.in,
      outTime: a.out,
      volume: a.volume,
      fadeIn: a.fadeIn ?? 0,
      fadeOut: a.fadeOut ?? 0,
      speed: getClipSpeed(a),
      pan: a.pan ?? 0,
    });
  }

  const audioMixLabels: string[] = ['[a_base]'];
  for (let i = 0; i < audioJobs.length; i++) {
    const job = audioJobs[i];
    const srcDur = job.outTime - job.inTime;
    const outDur = srcDur / job.speed;
    if (outDur <= 0.001) continue;

    const inpIdx = addInput([
      '-ss',
      job.inTime.toFixed(6),
      '-t',
      (srcDur + 0.25).toFixed(6),
      '-i',
      job.path,
    ]);

    const aChain: string[] = [
      `atrim=0:${srcDur.toFixed(6)}`,
      'asetpts=PTS-STARTPTS',
      ...buildAtempoChain(job.speed),
      'aformat=sample_rates=48000:channel_layouts=stereo',
      `atrim=0:${outDur.toFixed(6)}`,
      'asetpts=PTS-STARTPTS',
      `volume=${job.volume.toFixed(6)}`,
    ];

    const fIn = Math.max(0, Math.min(job.fadeIn, outDur));
    const fOut = Math.max(0, Math.min(job.fadeOut, outDur));
    if (fIn > 0.001) {
      aChain.push(`afade=t=in:st=0:d=${fIn.toFixed(6)}`);
    }
    if (fOut > 0.001) {
      aChain.push(`afade=t=out:st=${Math.max(0, outDur - fOut).toFixed(6)}:d=${fOut.toFixed(6)}`);
    }
    if (Math.abs(job.pan) > 0.01) {
      const p = Math.max(-1, Math.min(1, job.pan));
      const leftG = Math.min(1, 1 - p).toFixed(4);
      const rightG = Math.min(1, 1 + p).toFixed(4);
      aChain.push(`pan=stereo|c0=${leftG}*c0|c1=${rightG}*c1`);
    }
    const delayMs = Math.round(job.start * 1000);
    if (delayMs > 0) {
      aChain.push(`adelay=${delayMs}:all=1`);
    }

    const aLabel = `asrc_${i}`;
    filterLines.push(`[${inpIdx}:a]${aChain.join(',')}[${aLabel}]`);
    audioMixLabels.push(`[${aLabel}]`);
  }

  if (audioMixLabels.length === 1) {
    filterLines.push('[a_base]acopy[a_out]');
  } else {
    filterLines.push(
      `${audioMixLabels.join('')}amix=inputs=${audioMixLabels.length}:duration=first:dropout_transition=0:normalize=0,atrim=0:${exactTotalDuration.toFixed(6)},asetpts=PTS-STARTPTS[a_out]`
    );
  }

  // Write filtergraph to file so huge timelines never hit ARG_MAX
  const filterScriptPath = path.join(workDir, 'filtergraph.txt');
  fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf8');

  const tmpOutputPath = `${outputPath}.tmp.mp4`;
  const ffmpegArgs = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-progress',
    'pipe:1',
    '-nostats',
    ...inputArgs,
    '-filter_complex_script',
    filterScriptPath,
    '-map',
    '[v_out]',
    '-map',
    '[a_out]',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '19',
    '-pix_fmt',
    pixFmt,
    '-r',
    String(fps),
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-t',
    exactTotalDuration.toFixed(6),
    '-movflags',
    '+faststart',
    tmpOutputPath,
  ];

  if (isCancelled()) {
    throw new Error('Export was cancelled');
  }

  let bestProgress = 0.01;
  onProgress(bestProgress);

  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    onSpawn(child);

    let stdoutBuf = '';
    const errChunks: Buffer[] = [];

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=')) {
          const us = Number.parseInt(trimmed.slice('out_time_us='.length), 10);
          if (Number.isFinite(us) && us >= 0) {
            const p = Math.min(0.99, Math.max(bestProgress, us / (exactTotalDuration * 1_000_000)));
            if (p > bestProgress + 0.005) {
              bestProgress = p;
              onProgress(bestProgress);
            }
          }
        } else if (trimmed.startsWith('out_time_ms=')) {
          const ms = Number.parseInt(trimmed.slice('out_time_ms='.length), 10);
          if (Number.isFinite(ms) && ms >= 0) {
            // Note: ffmpeg's out_time_ms is actually microseconds in many builds
            const p = Math.min(0.99, Math.max(bestProgress, ms / (exactTotalDuration * 1_000_000)));
            if (p > bestProgress + 0.005) {
              bestProgress = p;
              onProgress(bestProgress);
            }
          }
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      errChunks.push(chunk);
    });

    child.on('error', (err) => {
      reject(err);
    });

    child.on('close', (code, signal) => {
      if (isCancelled()) {
        reject(new Error('Export was cancelled'));
        return;
      }
      if (code === 0 && fs.existsSync(tmpOutputPath)) {
        resolve();
        return;
      }
      const stderrText = Buffer.concat(errChunks).toString('utf8').trim();
      reject(
        new Error(
          stderrText || `FFmpeg exited with code ${code ?? 'null'} (signal ${signal ?? 'none'})`
        )
      );
    });
  });

  if (isCancelled()) {
    try {
      if (fs.existsSync(tmpOutputPath)) fs.unlinkSync(tmpOutputPath);
    } catch {
      // ignore
    }
    throw new Error('Export was cancelled');
  }

  fs.renameSync(tmpOutputPath, outputPath);
}
