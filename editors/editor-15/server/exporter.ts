import { type ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EXPORTS_DIR, SNAPSHOTS_DIR } from './config.js';
import {
  getExportById,
  getMediaById,
  getProjectById,
  insertExport,
  listIncompleteExports,
  updateExportState,
} from './db.js';
import { safeRmDir, safeUnlink } from './media.js';
import { renderTitleToPng } from './titleRenderer.js';
import type { ExportRow, ExportSnapshot, MediaItem, Project } from './types.js';
import { getProjectDuration } from './validation.js';

const MAX_CONCURRENT_EXPORTS = 2;

const activeProcesses = new Map<string, ChildProcess>();
const cancelledIds = new Set<string>();
const queue: string[] = [];
let runningCount = 0;

function linkOrCopyFile(src: string, dest: string): void {
  try {
    fs.linkSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
  }
}

export function createExportJob(projectId: string): ExportRow | null {
  const project = getProjectById(projectId);
  if (!project) return null;

  const exportId = crypto.randomUUID();
  const snapDir = path.join(SNAPSHOTS_DIR, exportId);
  fs.mkdirSync(snapDir, { recursive: true });

  // Collect all referenced media IDs and snapshot their files so later edits/deletions cannot affect this export
  const mediaIds = new Set<string>();
  for (const c of project.clips) mediaIds.add(c.mediaId);
  for (const a of project.audio) mediaIds.add(a.mediaId);
  if (Array.isArray(project.overlayClips)) {
    for (const o of project.overlayClips) mediaIds.add(o.mediaId);
  }

  const mediaMap: Record<string, { item: MediaItem; filePath: string }> = {};
  for (const mid of mediaIds) {
    const row = getMediaById(mid);
    if (!row) continue;
    const ext = path.extname(row.filePath) || '';
    const snapFile = path.join(snapDir, `${mid}${ext}`);
    if (fs.existsSync(row.filePath)) {
      linkOrCopyFile(row.filePath, snapFile);
    }
    mediaMap[mid] = {
      item: {
        id: row.id,
        name: row.name,
        type: row.type,
        duration: row.duration,
        width: row.width,
        height: row.height,
        hasAudio: row.hasAudio,
      },
      filePath: snapFile,
    };
  }

  const snapshot: ExportSnapshot = {
    project: structuredClone(project),
    media: mediaMap,
  };

  const exportRow = insertExport(exportId, projectId, JSON.stringify(snapshot));
  enqueueExport(exportId);
  return exportRow;
}

export function resumePendingExports(): void {
  const incomplete = listIncompleteExports();
  for (const exp of incomplete) {
    if (exp.status === 'running') {
      updateExportState(exp.id, { status: 'queued' });
    }
    enqueueExport(exp.id);
  }
}

export function cancelExportJob(exportId: string): { status: 200; export: ExportRow } | { status: 404 | 409; error: string } {
  const existing = getExportById(exportId);
  if (!existing) {
    return { status: 404, error: 'Export not found' };
  }
  if (existing.status === 'done' || existing.status === 'failed' || existing.status === 'cancelled') {
    return { status: 409, error: `Export has already ended with status '${existing.status}'` };
  }

  cancelledIds.add(exportId);
  const idx = queue.indexOf(exportId);
  if (idx !== -1) queue.splice(idx, 1);

  const proc = activeProcesses.get(exportId);
  if (proc) {
    proc.kill('SIGTERM');
    setTimeout(() => {
      if (!proc.killed) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 2000);
  }

  const updated = updateExportState(exportId, { status: 'cancelled', error: null })!;
  cleanupExportArtifacts(exportId, true);
  return { status: 200, export: updated };
}

export function stopAllExportsForShutdown(): void {
  // Kill child ffmpeg processes cleanly without marking them failed/cancelled,
  // so they resume automatically on next server start!
  queue.length = 0;
  for (const [, proc] of activeProcesses) {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  activeProcesses.clear();
}

function enqueueExport(exportId: string): void {
  if (!queue.includes(exportId)) {
    queue.push(exportId);
  }
  drainQueue();
}

function drainQueue(): void {
  while (runningCount < MAX_CONCURRENT_EXPORTS && queue.length > 0) {
    const nextId = queue.shift()!;
    if (cancelledIds.has(nextId)) {
      cancelledIds.delete(nextId);
      continue;
    }
    const row = getExportById(nextId);
    if (!row || (row.status !== 'queued' && row.status !== 'running')) continue;

    runningCount++;
    runExportJob(row)
      .catch((err) => {
        console.error(`Export ${nextId} crashed:`, err);
      })
      .finally(() => {
        runningCount--;
        drainQueue();
      });
  }
}

function buildAtempoChain(speed: number): string[] {
  const filters: string[] = [];
  let remaining = speed;
  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  if (Math.abs(remaining - 1.0) > 1e-4) {
    filters.push(`atempo=${remaining.toFixed(6)}`);
  }
  return filters;
}

function fmt(n: number): string {
  return Math.max(0, n).toFixed(6);
}

async function runExportJob(row: ExportRow): Promise<void> {
  const exportId = row.id;
  if (cancelledIds.has(exportId)) {
    cancelledIds.delete(exportId);
    return;
  }

  updateExportState(exportId, { status: 'running', error: null });

  let snapshot: ExportSnapshot;
  try {
    snapshot = JSON.parse(row.snapshotJson) as ExportSnapshot;
  } catch {
    updateExportState(exportId, { status: 'failed', error: 'Corrupted export snapshot' });
    return;
  }

  const project: Project = snapshot.project;
  const W = project.width;
  const H = project.height;
  const FPS = project.fps;
  const rawDuration = getProjectDuration(project);
  const totalDuration = rawDuration > 0 ? rawDuration : 1 / FPS;
  const pixFmt = W % 2 === 0 && H % 2 === 0 ? 'yuv420p' : 'yuv444p';

  const workDir = path.join(SNAPSHOTS_DIR, exportId, 'work');
  fs.mkdirSync(workDir, { recursive: true });

  const finalOutPath = path.join(EXPORTS_DIR, `${exportId}.mp4`);
  const tmpOutPath = path.join(EXPORTS_DIR, `${exportId}.tmp.mp4`);
  safeUnlink(tmpOutPath);

  const inputArgs: string[] = [];
  const filterParts: string[] = [];
  let inputIdx = 0;

  const resolveMediaPath = (mediaId: string): { item: MediaItem; filePath: string } | null => {
    const entry = snapshot.media[mediaId];
    if (!entry) return null;
    if (fs.existsSync(entry.filePath)) return entry;
    const dbRow = getMediaById(mediaId);
    if (dbRow && fs.existsSync(dbRow.filePath)) {
      return { item: entry.item, filePath: dbRow.filePath };
    }
    return null;
  };

  // Base black video canvas
  filterParts.push(`color=c=black:s=${W}x${H}:r=${FPS}:d=${fmt(totalDuration)},format=rgba[vbase]`);
  let currentVideoLabel = 'vbase';

  const audioLabels: string[] = [];
  filterParts.push(`anullsrc=r=48000:cl=stereo,atrim=0:${fmt(totalDuration)},asetpts=PTS-STARTPTS[asilence]`);
  audioLabels.push('[asilence]');

  // 1. Main video/image clips
  const sortedClips = [...project.clips].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sortedClips.length; i++) {
    const clip = sortedClips[i];
    const mediaInfo = resolveMediaPath(clip.mediaId);
    if (!mediaInfo) {
      updateExportState(exportId, { status: 'failed', error: `Missing media file for clip '${clip.id}'` });
      cleanupExportArtifacts(exportId, false);
      return;
    }

    const speed = clip.speed ?? 1;
    const srcDur = clip.out - clip.in;
    const clipDur = srcDur / speed;
    const clipEnd = clip.start + clipDur;

    const myIdx = inputIdx++;
    if (mediaInfo.item.type === 'image') {
      inputArgs.push('-loop', '1', '-t', fmt(clipDur + 0.2), '-framerate', String(FPS), '-i', mediaInfo.filePath);
    } else {
      inputArgs.push('-ss', fmt(clip.in), '-i', mediaInfo.filePath);
    }

    const vChain: string[] = [];
    if (mediaInfo.item.type === 'image') {
      vChain.push(`trim=duration=${fmt(clipDur)}`, 'setpts=PTS-STARTPTS', `fps=${FPS}`);
    } else {
      vChain.push(`trim=duration=${fmt(srcDur)}`, `setpts=(PTS-STARTPTS)/${speed.toFixed(6)}`, `fps=${FPS}`);
    }

    // Fit mode (default: contain = centered, uncropped, on black)
    if (clip.fit === 'cover') {
      vChain.push(`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`, 'setsar=1');
    } else {
      vChain.push(
        `scale=${W}:${H}:force_original_aspect_ratio=decrease`,
        `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`,
        'setsar=1'
      );
    }

    // Color & look adjustments
    const brightness = clip.brightness ?? 0;
    const contrast = clip.contrast ?? 1;
    const saturation = clip.saturation ?? 1;
    if (Math.abs(brightness) > 1e-3 || Math.abs(contrast - 1) > 1e-3 || Math.abs(saturation - 1) > 1e-3) {
      vChain.push(`eq=brightness=${brightness.toFixed(4)}:contrast=${contrast.toFixed(4)}:saturation=${saturation.toFixed(4)}`);
    }
    const blur = clip.blur ?? 0;
    if (blur > 0.01) {
      vChain.push(`boxblur=${Math.min(20, blur).toFixed(2)}:1`);
    }

    // Video fades (to/from black)
    const fadeIn = Math.min(clip.fadeIn ?? 0, clipDur);
    const fadeOut = Math.min(clip.fadeOut ?? 0, clipDur);
    if (fadeIn > 0.001) {
      vChain.push(`fade=t=in:st=0:d=${fmt(fadeIn)}`);
    }
    if (fadeOut > 0.001) {
      vChain.push(`fade=t=out:st=${fmt(Math.max(0, clipDur - fadeOut))}:d=${fmt(fadeOut)}`);
    }

    vChain.push('format=rgba');

    // Optional transitionIn
    const tr = clip.transitionIn;
    let overlayX = '0';
    if (tr && tr.duration > 0.001) {
      const trDur = Math.min(tr.duration, clipDur);
      if (tr.type === 'dissolve' || tr.type === 'fade') {
        vChain.push(`fade=t=in:st=0:d=${fmt(trDur)}:alpha=1`);
      } else if (tr.type === 'slideleft') {
        overlayX = `'if(lt(t-${fmt(clip.start)},${fmt(trDur)}),W*(1-(t-${fmt(clip.start)})/${fmt(trDur)}),0)'`;
      } else if (tr.type === 'slideright') {
        overlayX = `'if(lt(t-${fmt(clip.start)},${fmt(trDur)}),-W*(1-(t-${fmt(clip.start)})/${fmt(trDur)}),0)'`;
      } else {
        vChain.push(`fade=t=in:st=0:d=${fmt(trDur)}:alpha=1`);
      }
    }

    vChain.push(`setpts=PTS-STARTPTS+${fmt(clip.start)}/TB`);

    const clipLabel = `vc${i}`;
    filterParts.push(`[${myIdx}:v]${vChain.join(',')}[${clipLabel}]`);

    const nextVideoLabel = `vm${i}`;
    filterParts.push(
      `[${currentVideoLabel}][${clipLabel}]overlay=x=${overlayX}:y=0:enable='between(t,${fmt(clip.start)},${fmt(clipEnd)})':eof_action=pass[${nextVideoLabel}]`
    );
    currentVideoLabel = nextVideoLabel;

    // Embedded audio from video clip
    if (mediaInfo.item.type === 'video' && mediaInfo.item.hasAudio && !clip.muted && clip.volume > 0) {
      const aChain: string[] = [`atrim=duration=${fmt(srcDur)}`, 'asetpts=PTS-STARTPTS'];
      aChain.push(...buildAtempoChain(speed));
      aChain.push(`volume=${clip.volume.toFixed(6)}`);
      if (fadeIn > 0.001) aChain.push(`afade=t=in:st=0:d=${fmt(fadeIn)}`);
      if (fadeOut > 0.001) aChain.push(`afade=t=out:st=${fmt(Math.max(0, clipDur - fadeOut))}:d=${fmt(fadeOut)}`);
      aChain.push('aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo');
      const delayMs = Math.round(clip.start * 1000);
      if (delayMs > 0) aChain.push(`adelay=${delayMs}:all=1`);
      const aLabel = `aclip${i}`;
      filterParts.push(`[${myIdx}:a]${aChain.join(',')}[${aLabel}]`);
      audioLabels.push(`[${aLabel}]`);
    }
  }

  // 2. Optional Overlay / PiP / B-roll clips
  const overlayClips = Array.isArray(project.overlayClips) ? project.overlayClips : [];
  for (let i = 0; i < overlayClips.length; i++) {
    const ov = overlayClips[i];
    const mediaInfo = resolveMediaPath(ov.mediaId);
    if (!mediaInfo) continue;

    const srcDur = ov.out - ov.in;
    const ovEnd = ov.start + srcDur;
    const myIdx = inputIdx++;

    if (mediaInfo.item.type === 'image') {
      inputArgs.push('-loop', '1', '-t', fmt(srcDur + 0.2), '-framerate', String(FPS), '-i', mediaInfo.filePath);
    } else {
      inputArgs.push('-ss', fmt(ov.in), '-i', mediaInfo.filePath);
    }

    const boxW = Math.max(16, Math.round(W * Math.max(0.05, Math.min(2, ov.scale ?? 0.35))));
    const boxH = Math.max(16, Math.round(H * Math.max(0.05, Math.min(2, ov.scale ?? 0.35))));
    const vChain: string[] = [
      `trim=duration=${fmt(srcDur)}`,
      'setpts=PTS-STARTPTS',
      `fps=${FPS}`,
      `scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease`,
      'setsar=1',
      'format=rgba',
    ];
    const opacity = Math.max(0, Math.min(1, ov.opacity ?? 1));
    if (opacity < 0.999) {
      vChain.push(`colorchannelmixer=aa=${opacity.toFixed(4)}`);
    }
    const fadeIn = Math.min(ov.fadeIn ?? 0, srcDur);
    const fadeOut = Math.min(ov.fadeOut ?? 0, srcDur);
    if (fadeIn > 0.001) vChain.push(`fade=t=in:st=0:d=${fmt(fadeIn)}:alpha=1`);
    if (fadeOut > 0.001) vChain.push(`fade=t=out:st=${fmt(Math.max(0, srcDur - fadeOut))}:d=${fmt(fadeOut)}:alpha=1`);
    vChain.push(`setpts=PTS-STARTPTS+${fmt(ov.start)}/TB`);

    const ovLabel = `ov${i}`;
    filterParts.push(`[${myIdx}:v]${vChain.join(',')}[${ovLabel}]`);
    const nextVideoLabel = `vov${i}`;
    const posX = Math.round((ov.x ?? 0.5) * W);
    const posY = Math.round((ov.y ?? 0.5) * H);
    filterParts.push(
      `[${currentVideoLabel}][${ovLabel}]overlay=x=${posX}-overlay_w/2:y=${posY}-overlay_h/2:enable='between(t,${fmt(ov.start)},${fmt(ovEnd)})':eof_action=pass[${nextVideoLabel}]`
    );
    currentVideoLabel = nextVideoLabel;

    if (mediaInfo.item.type === 'video' && mediaInfo.item.hasAudio && !ov.muted && ov.volume > 0) {
      const aChain: string[] = [
        `atrim=duration=${fmt(srcDur)}`,
        'asetpts=PTS-STARTPTS',
        `volume=${ov.volume.toFixed(6)}`,
      ];
      if (fadeIn > 0.001) aChain.push(`afade=t=in:st=0:d=${fmt(fadeIn)}`);
      if (fadeOut > 0.001) aChain.push(`afade=t=out:st=${fmt(Math.max(0, srcDur - fadeOut))}:d=${fmt(fadeOut)}`);
      aChain.push('aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo');
      const delayMs = Math.round(ov.start * 1000);
      if (delayMs > 0) aChain.push(`adelay=${delayMs}:all=1`);
      const aLabel = `aov${i}`;
      filterParts.push(`[${myIdx}:a]${aChain.join(',')}[${aLabel}]`);
      audioLabels.push(`[${aLabel}]`);
    }
  }

  // 3. Titles rendered via @napi-rs/canvas to crisp RGBA PNGs
  for (let i = 0; i < project.titles.length; i++) {
    const title = project.titles[i];
    if (!title.text || title.end <= title.start) continue;

    const titleDur = title.end - title.start;
    const pngPath = path.join(workDir, `title-${i}.png`);
    renderTitleToPng(title, W, H, pngPath);

    const myIdx = inputIdx++;
    inputArgs.push('-loop', '1', '-t', fmt(titleDur + 0.1), '-framerate', String(FPS), '-i', pngPath);

    const tChain: string[] = [`trim=duration=${fmt(titleDur)}`, 'setpts=PTS-STARTPTS', 'format=rgba'];
    const fadeIn = Math.min(title.fadeIn ?? 0, titleDur);
    const fadeOut = Math.min(title.fadeOut ?? 0, titleDur);
    if (fadeIn > 0.001) tChain.push(`fade=t=in:st=0:d=${fmt(fadeIn)}:alpha=1`);
    if (fadeOut > 0.001) tChain.push(`fade=t=out:st=${fmt(Math.max(0, titleDur - fadeOut))}:d=${fmt(fadeOut)}:alpha=1`);
    tChain.push(`setpts=PTS-STARTPTS+${fmt(title.start)}/TB`);

    const tLabel = `vt${i}`;
    filterParts.push(`[${myIdx}:v]${tChain.join(',')}[${tLabel}]`);
    const nextVideoLabel = `vtm${i}`;
    filterParts.push(
      `[${currentVideoLabel}][${tLabel}]overlay=0:0:enable='between(t,${fmt(title.start)},${fmt(title.end)})':eof_action=pass[${nextVideoLabel}]`
    );
    currentVideoLabel = nextVideoLabel;
  }

  // 4. Separate audio tracks (may overlap)
  for (let i = 0; i < project.audio.length; i++) {
    const a = project.audio[i];
    if (a.muted || a.volume <= 0) continue;
    const mediaInfo = resolveMediaPath(a.mediaId);
    if (!mediaInfo || !mediaInfo.item.hasAudio) continue;

    const speed = a.speed ?? 1;
    const srcDur = a.out - a.in;
    const clipDur = srcDur / speed;
    const myIdx = inputIdx++;
    inputArgs.push('-ss', fmt(a.in), '-i', mediaInfo.filePath);

    const aChain: string[] = [`atrim=duration=${fmt(srcDur)}`, 'asetpts=PTS-STARTPTS'];
    aChain.push(...buildAtempoChain(speed));
    aChain.push(`volume=${a.volume.toFixed(6)}`);
    const fadeIn = Math.min(a.fadeIn ?? 0, clipDur);
    const fadeOut = Math.min(a.fadeOut ?? 0, clipDur);
    if (fadeIn > 0.001) aChain.push(`afade=t=in:st=0:d=${fmt(fadeIn)}`);
    if (fadeOut > 0.001) aChain.push(`afade=t=out:st=${fmt(Math.max(0, clipDur - fadeOut))}:d=${fmt(fadeOut)}`);
    aChain.push('aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo');
    const delayMs = Math.round(a.start * 1000);
    if (delayMs > 0) aChain.push(`adelay=${delayMs}:all=1`);

    const aLabel = `aaud${i}`;
    filterParts.push(`[${myIdx}:a]${aChain.join(',')}[${aLabel}]`);
    audioLabels.push(`[${aLabel}]`);
  }

  // Finalize video & audio graphs
  filterParts.push(`[${currentVideoLabel}]format=${pixFmt}[vout]`);
  if (audioLabels.length === 1) {
    filterParts.push(`${audioLabels[0]}atrim=0:${fmt(totalDuration)}[aout]`);
  } else {
    filterParts.push(
      `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=0:normalize=0,atrim=0:${fmt(totalDuration)}[aout]`
    );
  }

  const filterScriptPath = path.join(workDir, 'filter_complex.txt');
  fs.writeFileSync(filterScriptPath, filterParts.join(';\n'), 'utf8');

  const ffmpegArgs = [
    '-v',
    'error',
    '-y',
    ...inputArgs,
    '-filter_complex_script',
    filterScriptPath,
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-r',
    String(FPS),
    '-pix_fmt',
    pixFmt,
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
    '-t',
    fmt(totalDuration),
    '-progress',
    'pipe:1',
    '-nostats',
    tmpOutPath,
  ];

  await new Promise<void>((resolve) => {
    const proc = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeProcesses.set(exportId, proc);

    let stderrBuf = '';
    let progressBuf = '';
    let lastProgressUpdate = 0;

    proc.stdout.on('data', (chunk: Buffer) => {
      progressBuf += chunk.toString('utf8');
      const lines = progressBuf.split('\n');
      progressBuf = lines.pop() ?? '';

      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number.parseInt(line.slice('out_time_us='.length).trim(), 10);
          if (Number.isFinite(us) && us >= 0) {
            const pct = Math.min(0.99, Math.max(0, us / (totalDuration * 1_000_000)));
            const now = Date.now();
            if (now - lastProgressUpdate > 200) {
              lastProgressUpdate = now;
              if (!cancelledIds.has(exportId)) {
                updateExportState(exportId, { progress: Math.round(pct * 1000) / 1000 });
              }
            }
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 8192) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    proc.on('error', (err) => {
      activeProcesses.delete(exportId);
      if (!cancelledIds.has(exportId)) {
        updateExportState(exportId, { status: 'failed', error: `Failed to start ffmpeg: ${err.message}` });
      }
      cleanupExportArtifacts(exportId, true);
      resolve();
    });

    proc.on('close', (code, signal) => {
      activeProcesses.delete(exportId);

      if (cancelledIds.has(exportId)) {
        cancelledIds.delete(exportId);
        cleanupExportArtifacts(exportId, true);
        resolve();
        return;
      }

      // If killed by server shutdown (SIGTERM without cancel), leave status as running so it resumes on restart
      if (signal === 'SIGTERM' && !cancelledIds.has(exportId)) {
        safeUnlink(tmpOutPath);
        resolve();
        return;
      }

      if (code === 0 && fs.existsSync(tmpOutPath)) {
        try {
          fs.renameSync(tmpOutPath, finalOutPath);
          updateExportState(exportId, {
            status: 'done',
            progress: 1,
            error: null,
            outputPath: finalOutPath,
          });
          cleanupExportArtifacts(exportId, false);
        } catch (err) {
          updateExportState(exportId, {
            status: 'failed',
            error: err instanceof Error ? err.message : 'Failed to finalize export file',
          });
          cleanupExportArtifacts(exportId, true);
        }
      } else {
        const msg = stderrBuf.trim() || `FFmpeg exited with code ${code}`;
        updateExportState(exportId, { status: 'failed', error: msg.slice(0, 500) });
        cleanupExportArtifacts(exportId, true);
      }
      resolve();
    });
  });
}

function cleanupExportArtifacts(exportId: string, deleteTmpMp4: boolean): void {
  safeRmDir(path.join(SNAPSHOTS_DIR, exportId));
  if (deleteTmpMp4) {
    safeUnlink(path.join(EXPORTS_DIR, `${exportId}.tmp.mp4`));
  }
}
