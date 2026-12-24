// Export jobs. They are stored in the database with a snapshot of the project,
// rendered in segments, and resumed after a restart from the segments that are
// already finished.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CPUS, dirs, mediaFile } from '../config.ts';
import { exportInfo, newId, type Database, type ExportRow, type SourceInfo } from '../db.ts';
import type { Events } from '../events.ts';
import { runFfmpeg } from '../ffmpeg.ts';
import { sourcePath, type Ingest } from '../media/ingest.ts';
import { fpsFraction } from '../media/probe.ts';
import type { RenderMedia } from './renderer.ts';
import { WorkerPool } from './pool.ts';
import type { EncoderSettings } from './worker.ts';
import { buildVoices, SAMPLE_RATE, type MediaAudioInfo } from '../../shared/audio.ts';
import { activeRanges, parsePeaks } from '../../shared/peaks.ts';
import { DEFAULT_QUALITY, EXPORT_QUALITIES } from '../../shared/presets.ts';
import { frameCount } from '../../shared/time.ts';
import { usedMedia } from '../../shared/validate.ts';
import type { ExportInfo, ExportQuality, Project, ProjectData } from '../../shared/model.ts';

interface SnapshotMedia {
  type: 'video' | 'audio' | 'image';
  info: SourceInfo;
  width: number;
  height: number;
  duration: number;
  hasAudio: boolean;
  loudness: number | null;
}

export interface Snapshot {
  project: ProjectData;
  media: Record<string, SnapshotMedia>;
  quality: ExportQuality;
}

const MAX_RUNNING = 3;
/** Starts without any progress (crashes, not shutdowns) after which an export is given up. */
const MAX_ATTEMPTS = 6;

export class ExportManager {
  private db: Database;
  private events: Events;
  private ingest: Ingest;
  private pool: WorkerPool;
  private running = new Map<string, AbortController>();
  private stopping = false;
  private mediaReleased: () => void;

  constructor(db: Database, events: Events, ingest: Ingest, mediaReleased: () => void) {
    this.db = db;
    this.events = events;
    this.ingest = ingest;
    this.mediaReleased = mediaReleased;
    const size = Math.max(2, Math.min(5, Math.floor(CPUS / 2.5)));
    this.pool = new WorkerPool(new URL('./render-worker.js', import.meta.url), size);
  }

  /** Puts interrupted exports back in the queue. */
  resume(): void {
    for (const row of this.db.exportsWithStatus('running')) this.db.updateExport(row.id, { status: 'queued' });
    this.schedule();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    for (const [id, ctrl] of this.running) {
      // Being stopped on purpose is no sign that this export is what goes wrong.
      const row = this.db.export_(id);
      if (row?.attempts) this.db.updateExport(id, { attempts: row.attempts - 1 });
      ctrl.abort();
      this.pool.abort(id);
    }
    await this.pool.close();
  }

  /** Media ids that unfinished exports still need. */
  mediaInUse(): Set<string> {
    const ids = new Set<string>();
    for (const row of this.db.exportsWithStatus('queued', 'running')) {
      try {
        for (const id of Object.keys((JSON.parse(row.snapshot) as Snapshot).media)) ids.add(id);
      } catch {
        // ignore unreadable snapshots
      }
    }
    return ids;
  }

  private snapshotMedia(project: ProjectData): Record<string, SnapshotMedia> {
    const media: Record<string, SnapshotMedia> = {};
    for (const id of usedMedia(project)) {
      const m = this.db.media(id);
      if (!m) continue;
      media[id] = {
        type: m.type,
        info: m.info,
        width: m.width ?? 0,
        height: m.height ?? 0,
        duration: m.info.videoDuration ?? m.duration ?? 0,
        hasAudio: m.hasAudio,
        loudness: m.loudness,
      };
    }
    return media;
  }

  create(project: Project, quality?: ExportQuality): ExportInfo {
    const { id: _id, version: _version, ...data } = project;
    const q = quality ?? data.exportSettings?.quality ?? DEFAULT_QUALITY;
    const snapshot: Snapshot = {
      project: { ...data, exportSettings: { ...data.exportSettings, quality: q } },
      media: this.snapshotMedia(data),
      quality: EXPORT_QUALITIES[q] ? q : DEFAULT_QUALITY,
    };
    const row: ExportRow = {
      id: newId('e'),
      projectId: project.id,
      status: 'queued',
      progress: 0,
      error: null,
      snapshot: JSON.stringify(snapshot),
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      size: null,
      attempts: 0,
    };
    this.db.insertExport(row);
    const info = exportInfo(row);
    this.publish(row.id);
    setImmediate(() => this.schedule());
    return info;
  }

  publish(id: string): void {
    const row = this.db.export_(id);
    if (row) this.events.send('export', exportInfo(row));
  }

  private dir(id: string): string {
    return path.join(dirs.exports, id);
  }

  file(id: string): string {
    return path.join(this.dir(id), 'video.mp4');
  }

  cancel(id: string): ExportInfo | 'missing' | 'ended' {
    const row = this.db.export_(id);
    if (!row) return 'missing';
    if (row.status === 'done' || row.status === 'failed' || row.status === 'cancelled') return 'ended';
    this.db.updateExport(id, { status: 'cancelled', finishedAt: new Date().toISOString() });
    const ctrl = this.running.get(id);
    if (ctrl) {
      ctrl.abort();
      this.pool.abort(id);
    } else {
      void fsp.rm(this.dir(id), { recursive: true, force: true }).then(() => this.mediaReleased());
    }
    this.publish(id);
    return exportInfo(this.db.export_(id)!);
  }

  private schedule(): void {
    if (this.stopping) return;
    for (const row of this.db.exportsWithStatus('queued')) {
      if (this.running.size >= MAX_RUNNING) return;
      if (this.running.has(row.id)) continue;
      const ctrl = new AbortController();
      this.running.set(row.id, ctrl);
      void this.run(row.id, ctrl).finally(() => {
        this.running.delete(row.id);
        this.publish(row.id);
        if (!this.stopping) {
          this.mediaReleased();
          this.schedule();
        }
      });
    }
  }

  private async run(id: string, ctrl: AbortController): Promise<void> {
    const row = this.db.export_(id);
    if (!row || row.status !== 'queued') return;
    this.db.updateExport(id, { status: 'running', startedAt: row.startedAt ?? new Date().toISOString(), attempts: row.attempts + 1 });
    this.publish(id);
    try {
      if (row.attempts >= MAX_ATTEMPTS) throw new Error('The export was interrupted too many times.');
      await this.render(id, JSON.parse(row.snapshot) as Snapshot, ctrl.signal);
    } catch (err) {
      if (this.stopping) return; // stays "running" and resumes on the next start
      const current = this.db.export_(id);
      if (current?.status === 'cancelled') {
        await fsp.rm(this.dir(id), { recursive: true, force: true });
        return;
      }
      console.error(`Export ${id} failed:`, (err as Error).message);
      const message = /ENOSPC/.test((err as Error).message)
        ? 'The disk is full.'
        : `The video could not be rendered: ${(err as Error).message.split('\n')[0].slice(0, 200)}`;
      this.db.updateExport(id, { status: 'failed', error: message, finishedAt: new Date().toISOString() });
      await fsp.rm(this.dir(id), { recursive: true, force: true });
    }
  }

  private async audioInputs(snapshot: Snapshot, signal: AbortSignal): Promise<{ audio: Record<string, MediaAudioInfo>; pcm: Record<string, string> }> {
    const { project, media } = snapshot;
    const audio: Record<string, MediaAudioInfo> = {};
    for (const [id, m] of Object.entries(media)) audio[id] = { hasAudio: m.hasAudio, duration: m.duration, loudness: m.loudness };
    // Loudness and activity are measured once per file; make sure they are there.
    const needsLevels = [...project.clips, ...(project.overlays ?? []), ...project.audio].some((c) => c.normalize);
    const ducking = project.audio.some((a) => a.duck);
    for (const [id, m] of Object.entries(media)) {
      if (!m.hasAudio || (!needsLevels && !ducking)) continue;
      await this.ingest.step(id, 'peaks');
      const row = this.db.media(id, true);
      audio[id].loudness = row?.loudness ?? null;
      if (ducking) audio[id].activity = activeRanges(parsePeaks(await fsp.readFile(mediaFile(id, 'peaks.bin'))));
    }
    const pcm: Record<string, string> = {};
    for (const v of buildVoices(project, (id) => audio[id])) {
      const key = `${v.mediaId}|${v.variant}`;
      if (pcm[key]) continue;
      if (signal.aborted) throw new Error('aborted');
      pcm[key] = await this.ingest.pcm(v.mediaId, v.variant);
    }
    return { audio, pcm };
  }

  private renderMedia(snapshot: Snapshot): Record<string, RenderMedia> {
    const out: Record<string, RenderMedia> = {};
    for (const [id, m] of Object.entries(snapshot.media)) {
      if (m.type === 'audio') continue;
      const file = m.type === 'image' ? mediaFile(id, 'full.png') : sourcePath({ id, info: m.info });
      if (!fs.existsSync(file)) throw new Error('a media file of this project is missing');
      out[id] = { type: m.type, file, info: m.info, width: m.width, height: m.height, duration: m.duration };
    }
    return out;
  }

  private async render(id: string, snapshot: Snapshot, signal: AbortSignal): Promise<void> {
    const { project } = snapshot;
    const quality = EXPORT_QUALITIES[snapshot.quality];
    const total = frameCount(project);
    if (total <= 0) throw new Error('The timeline is empty.');
    const fps = fpsFraction(project.fps);
    const gop = Math.max(1, Math.round(project.fps * 2));
    const segmentFrames = Math.max(gop, Math.round(project.fps * 4));
    const dir = this.dir(id);
    await fsp.mkdir(dir, { recursive: true });

    // Segments from an interrupted run are only reused if the plan is the same.
    const plan = JSON.stringify({ total, segmentFrames, version: 1 });
    const planFile = path.join(dir, 'plan.json');
    if (fs.existsSync(planFile) && fs.readFileSync(planFile, 'utf8') !== plan) {
      await fsp.rm(dir, { recursive: true, force: true });
      await fsp.mkdir(dir, { recursive: true });
    }
    await fsp.writeFile(planFile, plan);

    let reported = this.db.export_(id)!.progress;
    let lastWrite = 0;
    const frames = new Map<number, number>();
    let audioDone = 0;
    let muxDone = 0;
    const update = (force = false) => {
      let done = 0;
      for (const n of frames.values()) done += n;
      const value = Math.min(0.995, (done / total) * 0.93 + audioDone * 0.04 + muxDone * 0.025);
      if (value <= reported && !force) return;
      reported = Math.max(reported, value);
      const now = Date.now();
      if (!force && now - lastWrite < 300) return;
      lastWrite = now;
      if (this.db.export_(id)?.status !== 'running') return;
      this.db.updateExport(id, { progress: reported });
      this.publish(id);
    };

    for (const [mediaId, m] of Object.entries(snapshot.media)) if (m.info.work) await this.ingest.step(mediaId, 'work');
    const media = this.renderMedia(snapshot);
    const { audio, pcm } = await this.audioInputs(snapshot, signal);
    if (signal.aborted) throw new Error('aborted');

    const encoder: EncoderSettings = { fps, crf: quality.crf, preset: quality.preset, gop };
    const segments: { file: string; from: number; to: number }[] = [];
    for (let from = 0, i = 0; from < total; from += segmentFrames, i++) {
      segments.push({ file: path.join(dir, `seg-${String(i).padStart(5, '0')}.ts`), from, to: Math.min(total, from + segmentFrames) });
    }
    const renderSegment = async (s: (typeof segments)[number], index: number) => {
      if (fs.existsSync(s.file)) {
        frames.set(index, s.to - s.from);
        update();
        return;
      }
      const task = {
        type: 'segment' as const,
        id: `${id}-s${index}`,
        project,
        media,
        from: s.from,
        to: s.to,
        out: s.file,
        encoder,
        lutDir: dirs.luts,
      };
      const onProgress = (n: number) => {
        frames.set(index, n);
        update();
      };
      try {
        await this.pool.run(id, task, onProgress);
      } catch (err) {
        if (signal.aborted || (err as Error).message === 'aborted') throw err;
        // One retry: a crash of a worker or a decoder should not lose the export.
        frames.set(index, 0);
        await this.pool.run(id, { ...task, id: `${task.id}-retry` }, onProgress);
      }
      frames.set(index, s.to - s.from);
      update();
      progressed();
    };
    // Each finished part is real progress: a restart after it starts counting anew.
    const progressed = () => this.db.updateExport(id, { attempts: 0 });

    const audioFile = path.join(dir, 'audio.m4a');
    const samples = Math.round((total / project.fps) * SAMPLE_RATE);
    const renderAudio = async () => {
      if (!fs.existsSync(audioFile)) {
        await this.pool.run(
          id,
          { type: 'audio', id: `${id}-audio`, project, audio, pcm, samples, out: audioFile, kbps: quality.audioKbps },
          (n) => {
            audioDone = n / samples;
            update();
          },
        );
      }
      audioDone = 1;
      update();
    };

    const jobs = [...segments.map(renderSegment), renderAudio()];
    try {
      await Promise.all(jobs);
    } catch (err) {
      this.pool.abort(id);
      await Promise.allSettled(jobs);
      throw err;
    }
    if (signal.aborted) throw new Error('aborted');

    const list = segments
      .map((s) => `file '${path.basename(s.file)}'\nduration ${((s.to - s.from) / project.fps).toFixed(9)}`)
      .join('\n');
    const listFile = path.join(dir, 'segments.txt');
    await fsp.writeFile(listFile, list);
    const out = this.file(id);
    const tmp = `${out}.${process.pid}.tmp.mp4`;
    await runFfmpeg(
      [
        '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-i', audioFile, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy',
        // Command line arguments cannot hold a zero byte, so control characters are left out.
        // eslint-disable-next-line no-control-regex
        '-movflags', '+faststart', '-metadata', `title=${project.name.replace(/[\u0000-\u001f\u007f]/g, ' ')}`, '-y', tmp,
      ],
      { signal },
    );
    muxDone = 1;
    update();
    const fd = await fsp.open(tmp, 'r');
    await fd.sync();
    await fd.close();
    await fsp.rename(tmp, out);
    const size = (await fsp.stat(out)).size;
    if (this.db.export_(id)?.status !== 'running') return;
    this.db.updateExport(id, { status: 'done', progress: 1, size, error: null, finishedAt: new Date().toISOString() });
    await Promise.all(
      [...segments.map((s) => s.file), audioFile, listFile, planFile].map((f) => fsp.rm(f, { force: true })),
    );
  }

  /** Renders one frame of a project to a PNG and returns its path. */
  async renderFrame(project: Project, frame: number, width: number): Promise<string> {
    const snapshot: Snapshot = { project, media: this.snapshotMedia(project), quality: DEFAULT_QUALITY };
    const out = path.join(dirs.tmp, `${newId('frame')}.png`);
    const job = `frame-${out}`;
    await this.pool.run(job, { type: 'frame', id: job, project, media: this.renderMedia(snapshot), frame, width, out, lutDir: dirs.luts }, undefined, true);
    return out;
  }
}
