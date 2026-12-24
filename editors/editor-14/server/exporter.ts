import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { PATHS } from './config.js';
import {
  getExportById,
  getMediaById,
  insertExport,
  listQueuedExports,
  resetRunningExportsToQueued,
  updateExportStatus,
  type ExportRecord,
} from './db.js';
import { drawTitleOnContext, type MinimalCanvasContext2D } from '../shared/titleRenderer.js';
import { getProjectDuration, type Project } from '../shared/types.js';

const MAX_CONCURRENT_EXPORTS = 2;

const activeProcesses = new Map<string, ChildProcess>();
const cancelledIds = new Set<string>();

function snapshotMediaForExport(
  exportId: string,
  project: Project
): ExportRecord['mediaSnapshot'] {
  const srcDir = path.join(PATHS.exportsDir, `${exportId}_src`);
  fs.mkdirSync(srcDir, { recursive: true });

  const mediaIds = new Set<string>();
  for (const c of project.clips) mediaIds.add(c.mediaId);
  for (const a of project.audio) mediaIds.add(a.mediaId);

  const snapshot: ExportRecord['mediaSnapshot'] = {};
  for (const mediaId of mediaIds) {
    const rec = getMediaById(mediaId);
    if (!rec) {
      throw new Error(`Media "${mediaId}" not found for export.`);
    }
    const ext = path.extname(rec.filePath) || '';
    const destPath = path.join(srcDir, `${mediaId}${ext}`);
    try {
      fs.linkSync(rec.filePath, destPath);
    } catch {
      fs.copyFileSync(rec.filePath, destPath);
    }
    snapshot[mediaId] = {
      filePath: destPath,
      type: rec.type,
      hasAudio: rec.hasAudio,
      duration: rec.duration,
    };
  }
  return snapshot;
}

function cleanupExportTemp(exportId: string): void {
  const srcDir = path.join(PATHS.exportsDir, `${exportId}_src`);
  const titlesDir = path.join(PATHS.exportsDir, `${exportId}_titles`);
  fs.rmSync(srcDir, { recursive: true, force: true });
  fs.rmSync(titlesDir, { recursive: true, force: true });
}

export function enqueueExport(exportId: string, project: Project): ExportRecord {
  const mediaSnapshot = snapshotMediaForExport(exportId, project);
  const outputPath = path.join(PATHS.exportsDir, `${exportId}.mp4`);
  const record: ExportRecord = {
    id: exportId,
    projectId: project.id,
    status: 'queued',
    progress: 0,
    error: null,
    projectSnapshot: project,
    mediaSnapshot,
    outputPath,
  };
  insertExport(record);
  scheduleExports();
  return record;
}

export function initExportWorker(): void {
  resetRunningExportsToQueued();
  scheduleExports();
}

export function cancelExport(exportId: string): ExportRecord | null {
  const rec = getExportById(exportId);
  if (!rec) return null;
  if (rec.status === 'done' || rec.status === 'failed' || rec.status === 'cancelled') {
    return null;
  }
  cancelledIds.add(exportId);
  const proc = activeProcesses.get(exportId);
  if (proc) {
    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  const updated = updateExportStatus(exportId, 'cancelled', rec.progress, null);
  cleanupExportTemp(exportId);
  return updated;
}

function scheduleExports(): void {
  if (activeProcesses.size >= MAX_CONCURRENT_EXPORTS) return;
  const queued = listQueuedExports();
  for (const job of queued) {
    if (activeProcesses.size >= MAX_CONCURRENT_EXPORTS) break;
    if (activeProcesses.has(job.id)) continue;
    runExportJob(job).catch((err) => {
      console.error(`Export ${job.id} unexpected error:`, err);
    });
  }
}

async function runExportJob(job: ExportRecord): Promise<void> {
  if (cancelledIds.has(job.id)) {
    cancelledIds.delete(job.id);
    return;
  }

  updateExportStatus(job.id, 'running', Math.max(job.progress, 0.01), null);

  const project = job.projectSnapshot;
  const { width, height, fps } = project;
  const totalDuration = Math.max(1 / fps, getProjectDuration(project));

  const titlesDir = path.join(PATHS.exportsDir, `${job.id}_titles`);
  fs.mkdirSync(titlesDir, { recursive: true });

  const inputArgs: string[] = [];
  const filterParts: string[] = [];
  let inputIdx = 0;

  // 1. Build video track segments (sorted clips + black gaps)
  const sortedClips = [...project.clips].sort((a, b) => a.start - b.start);
  const videoSegLabels: string[] = [];
  let cursor = 0;
  let segCounter = 0;

  const pushBlackGap = (dur: number) => {
    if (dur <= 0.0005) return;
    const label = `vseg${segCounter++}`;
    filterParts.push(
      `color=c=black:s=${width}x${height}:r=${fps}:d=${dur.toFixed(6)},format=yuv420p,setsar=1[${label}]`
    );
    videoSegLabels.push(`[${label}]`);
  };

  // Track audio inputs from clips & audio track
  interface AudioSourceSpec {
    inputIndex: number;
    start: number;
    inTime: number;
    outTime: number;
    volume: number;
    fadeIn: number;
    fadeOut: number;
  }
  const audioSources: AudioSourceSpec[] = [];

  for (const clip of sortedClips) {
    const media = job.mediaSnapshot[clip.mediaId];
    if (!media || !fs.existsSync(media.filePath)) {
      updateExportStatus(job.id, 'failed', job.progress, `Missing source media "${clip.mediaId}".`);
      cleanupExportTemp(job.id);
      scheduleExports();
      return;
    }

    if (clip.start > cursor + 0.0005) {
      pushBlackGap(clip.start - cursor);
    }

    const clipDur = clip.out - clip.in;
    const idx = inputIdx++;
    if (media.type === 'image') {
      inputArgs.push('-loop', '1', '-t', clipDur.toFixed(6), '-i', media.filePath);
    } else {
      inputArgs.push('-i', media.filePath);
    }

    const label = `vseg${segCounter++}`;
    const vFilters: string[] = [];
    if (media.type === 'video') {
      vFilters.push(`trim=start=${clip.in.toFixed(6)}:end=${clip.out.toFixed(6)}`);
      vFilters.push('setpts=PTS-STARTPTS');
    } else {
      vFilters.push(`trim=duration=${clipDur.toFixed(6)}`);
      vFilters.push('setpts=PTS-STARTPTS');
    }
    vFilters.push(`fps=${fps}`);
    vFilters.push(
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`,
      'setsar=1'
    );

    const brightness = typeof clip.brightness === 'number' ? clip.brightness : 0;
    const contrast = typeof clip.contrast === 'number' ? clip.contrast : 1;
    const saturation = typeof clip.saturation === 'number' ? clip.saturation : 1;
    if (brightness !== 0 || contrast !== 1 || saturation !== 1) {
      vFilters.push(
        `eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`
      );
    }

    if (clip.fadeIn > 0) {
      const fi = Math.min(clip.fadeIn, clipDur);
      vFilters.push(`fade=t=in:st=0:d=${fi.toFixed(6)}`);
    }
    if (clip.fadeOut > 0) {
      const fo = Math.min(clip.fadeOut, clipDur);
      const st = Math.max(0, clipDur - fo);
      vFilters.push(`fade=t=out:st=${st.toFixed(6)}:d=${fo.toFixed(6)}`);
    }
    vFilters.push('format=yuv420p');

    filterParts.push(`[${idx}:v]${vFilters.join(',')}[${label}]`);
    videoSegLabels.push(`[${label}]`);

    if (media.type === 'video' && media.hasAudio && clip.volume > 0) {
      audioSources.push({
        inputIndex: idx,
        start: clip.start,
        inTime: clip.in,
        outTime: clip.out,
        volume: clip.volume,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
      });
    }

    cursor = clip.start + clipDur;
  }

  if (cursor < totalDuration - 0.0005 || videoSegLabels.length === 0) {
    pushBlackGap(Math.max(1 / fps, totalDuration - cursor));
  }

  let currentVideoLabel = 'vbase';
  if (videoSegLabels.length === 1) {
    filterParts.push(`${videoSegLabels[0]}copy[${currentVideoLabel}]`);
  } else {
    filterParts.push(`${videoSegLabels.join('')}concat=n=${videoSegLabels.length}:v=1:a=0[${currentVideoLabel}]`);
  }

  // 2. Render and overlay titles
  for (let i = 0; i < project.titles.length; i++) {
    const title = project.titles[i];
    if (!title.text) continue;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d') as unknown as MinimalCanvasContext2D;
    drawTitleOnContext(ctx, title, width, height, 1);
    const pngPath = path.join(titlesDir, `title_${i}.png`);
    fs.writeFileSync(pngPath, canvas.toBuffer('image/png'));

    const tIdx = inputIdx++;
    const titleDur = title.end - title.start;
    const tFadeIn = Math.max(0, title.fadeIn ?? 0);
    const tFadeOut = Math.max(0, title.fadeOut ?? 0);

    const nextVideoLabel = `vtitle${i}`;
    if (tFadeIn > 0 || tFadeOut > 0) {
      inputArgs.push('-loop', '1', '-t', totalDuration.toFixed(6), '-i', pngPath);
      const tFilters = ['format=rgba'];
      if (tFadeIn > 0) {
        tFilters.push(`fade=t=in:st=${title.start.toFixed(6)}:d=${Math.min(tFadeIn, titleDur).toFixed(6)}:alpha=1`);
      }
      if (tFadeOut > 0) {
        const fo = Math.min(tFadeOut, titleDur);
        const st = Math.max(title.start, title.end - fo);
        tFilters.push(`fade=t=out:st=${st.toFixed(6)}:d=${fo.toFixed(6)}:alpha=1`);
      }
      const tLabel = `timg${i}`;
      filterParts.push(`[${tIdx}:v]${tFilters.join(',')}[${tLabel}]`);
      filterParts.push(
        `[${currentVideoLabel}][${tLabel}]overlay=0:0:enable='between(t,${title.start.toFixed(6)},${title.end.toFixed(6)})':shortest=1[${nextVideoLabel}]`
      );
    } else {
      inputArgs.push('-i', pngPath);
      filterParts.push(
        `[${currentVideoLabel}][${tIdx}:v]overlay=0:0:enable='between(t,${title.start.toFixed(6)},${title.end.toFixed(6)})'[${nextVideoLabel}]`
      );
    }
    currentVideoLabel = nextVideoLabel;
  }

  // 3. Add audio track items
  for (const aItem of project.audio) {
    const media = job.mediaSnapshot[aItem.mediaId];
    if (!media || !fs.existsSync(media.filePath)) {
      updateExportStatus(job.id, 'failed', job.progress, `Missing audio media "${aItem.mediaId}".`);
      cleanupExportTemp(job.id);
      scheduleExports();
      return;
    }
    if (aItem.volume <= 0) continue;
    const idx = inputIdx++;
    inputArgs.push('-i', media.filePath);
    audioSources.push({
      inputIndex: idx,
      start: aItem.start,
      inTime: aItem.in,
      outTime: aItem.out,
      volume: aItem.volume,
      fadeIn: aItem.fadeIn,
      fadeOut: aItem.fadeOut,
    });
  }

  // 4. Build audio mix
  filterParts.push(`anullsrc=r=48000:cl=stereo,atrim=0:${totalDuration.toFixed(6)}[abase]`);
  const mixInputs: string[] = ['[abase]'];

  for (let i = 0; i < audioSources.length; i++) {
    const src = audioSources[i];
    const dur = src.outTime - src.inTime;
    const aLabel = `asrc${i}`;
    const aFilters = [
      `atrim=start=${src.inTime.toFixed(6)}:end=${src.outTime.toFixed(6)}`,
      'asetpts=PTS-STARTPTS',
      'aresample=48000',
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      `volume=${src.volume.toFixed(4)}`,
    ];
    if (src.fadeIn > 0) {
      aFilters.push(`afade=t=in:st=0:d=${Math.min(src.fadeIn, dur).toFixed(6)}`);
    }
    if (src.fadeOut > 0) {
      const fo = Math.min(src.fadeOut, dur);
      const st = Math.max(0, dur - fo);
      aFilters.push(`afade=t=out:st=${st.toFixed(6)}:d=${fo.toFixed(6)}`);
    }
    const delayMs = Math.max(0, Math.round(src.start * 1000));
    if (delayMs > 0) {
      aFilters.push(`adelay=${delayMs}|${delayMs}`);
    }
    filterParts.push(`[${src.inputIndex}:a]${aFilters.join(',')}[${aLabel}]`);
    mixInputs.push(`[${aLabel}]`);
  }

  let finalAudioLabel = 'aout';
  if (mixInputs.length === 1) {
    filterParts.push(`[abase]acopy[${finalAudioLabel}]`);
  } else {
    filterParts.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0[${finalAudioLabel}]`
    );
  }

  const tmpOutPath = path.join(PATHS.exportsDir, `${job.id}.tmp.mp4`);
  const ffmpegArgs = [
    '-y',
    ...inputArgs,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    `[${currentVideoLabel}]`,
    '-map',
    `[${finalAudioLabel}]`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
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
    totalDuration.toFixed(6),
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    tmpOutPath,
  ];

  await new Promise<void>((resolve) => {
    const proc = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeProcesses.set(job.id, proc);

    let stderrBuf = '';
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
      if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-8000);
    });

    let stdoutBuf = '';
    proc.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString();
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=')) {
          const us = Number(trimmed.slice('out_time_us='.length));
          if (Number.isFinite(us) && us >= 0) {
            const sec = us / 1_000_000;
            const prog = Math.min(0.99, Math.max(0.01, sec / totalDuration));
            if (!cancelledIds.has(job.id)) {
              updateExportStatus(job.id, 'running', prog);
            }
          }
        }
      }
    });

    proc.on('close', (code) => {
      activeProcesses.delete(job.id);
      if (cancelledIds.has(job.id)) {
        cancelledIds.delete(job.id);
        fs.rmSync(tmpOutPath, { force: true });
        cleanupExportTemp(job.id);
        resolve();
        scheduleExports();
        return;
      }

      if (code === 0 && fs.existsSync(tmpOutPath)) {
        fs.renameSync(tmpOutPath, job.outputPath);
        updateExportStatus(job.id, 'done', 1, null);
      } else {
        fs.rmSync(tmpOutPath, { force: true });
        const errMsg = stderrBuf.trim().split('\n').slice(-3).join(' ') || `ffmpeg exited with code ${code}`;
        updateExportStatus(job.id, 'failed', undefined, errMsg);
      }
      cleanupExportTemp(job.id);
      resolve();
      scheduleExports();
    });

    proc.on('error', (err) => {
      activeProcesses.delete(job.id);
      fs.rmSync(tmpOutPath, { force: true });
      if (!cancelledIds.has(job.id)) {
        updateExportStatus(job.id, 'failed', undefined, err.message);
      }
      cancelledIds.delete(job.id);
      cleanupExportTemp(job.id);
      resolve();
      scheduleExports();
    });
  });
}

export function stopAllExports(): void {
  for (const [, proc] of activeProcesses) {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  activeProcesses.clear();
}
