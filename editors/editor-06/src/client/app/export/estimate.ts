// How large a file will get and how long an export still takes.
import { itemEnd } from '@shared/timing';
import type { ExportFormat, ExportJob, ExportOptions, MediaItem, Project } from '@shared/types';

export type Quality = NonNullable<ExportOptions['quality']>;

/** Bits per pixel and frame at 1080p for ordinary footage. Larger pictures need less for each pixel. */
const BITS: Record<Quality, number> = { draft: 0.075, standard: 0.11, high: 0.17 };
const SOUND: Record<Quality, number> = { draft: 160_000, standard: 320_000, high: 320_000 };
const HD = 1920 * 1080;

export interface Shape { width: number; height: number; fps: number; duration: number }

/** Bits per second of the picture by rule of thumb. Twice the frame rate costs about half as much again, because the pictures are more alike. */
function pictureRate(width: number, height: number, fps: number, quality: Quality): number {
  const pixels = width * height;
  return BITS[quality] * pixels * (HD / pixels) ** 0.2 * 30 * (fps / 30) ** 0.6;
}

/** Newer formats say the same with fewer bits. */
const THRIFT: Record<string, number> = { hevc: 1.6, vp9: 1.6, av1: 2 };
const STILL = 0.12;
/** How much a file asks for, compared with the rule. The camera already had to decide how many bits these pictures need. */
function demand(m: MediaItem | undefined): number {
  if (m?.type !== 'video' || !m.duration || !m.width || !m.height || !m.fps) return STILL;
  const rate = ((m.size * 8) / m.duration - (m.hasAudio ? 160_000 : 0)) * (THRIFT[m.codec ?? ''] ?? 1), x = rate / pictureRate(m.width, m.height, m.fps, 'standard');
  // Saving again costs bits as well, up to twice as many. Cameras that spend a lot spend more than an export needs. Measured with real exports.
  return Math.max(0.05, Math.min(3.2, (2 * x) / (1 + x / 3)));
}
/** The same for the clips of a project or a part of it. */
export function demandOf(p: Project, media: (id: string) => MediaItem | undefined, start = 0, end = Infinity): number {
  let time = 0, sum = 0;
  for (const c of p.clips) {
    const length = Math.min(end, itemEnd(c)) - Math.max(start, c.start);
    if (length > 0) { time += length; sum += length * demand(c.mediaId ? media(c.mediaId) : undefined); }
  }
  return time ? sum / time : STILL;
}

const byRule = (s: Shape, quality: Quality, need: number): number => ((pictureRate(s.width, s.height, s.fps, quality) * need + SOUND[quality]) * s.duration) / 8;

/** Bytes per second. Quiet moments take less in all but the best quality, so these are for a mix of speech and music. */
const MP3: Record<Quality, number> = { draft: 14_000, standard: 20_000, high: 40_000 }, WAV = 192_000;
/** Bytes of a GIF for each point of each picture. The server takes every second, third, .. frame, for at most 15 a second. */
const GIF = 0.28, gifRate = (fps: number) => fps / Math.ceil(fps / 15 - 1e-6);

/** Bytes. `need` comes from demandOf(). What this project's finished exports really took corrects the rule. */
export function estimateSize(s: Shape, quality: Quality, need = 1, past: readonly ExportJob[] = [], format: ExportFormat = 'mp4'): number {
  if (format === 'mp3') return MP3[quality] * s.duration;
  if (format === 'wav') return WAV * s.duration;
  if (format === 'gif') return GIF * s.width * s.height * gifRate(s.fps) * s.duration;
  const known = past.filter((j) => (j.options.format ?? 'mp4') === 'mp4' && j.status === 'done' && j.size && j.duration >= 2).slice(0, 5);
  if (!known.length) return byRule(s, quality, need);
  const ratios = known.map((j) => j.size! / byRule(j, j.options.quality ?? 'standard', need)).sort((a, b) => a - b);
  return byRule(s, quality, need) * ratios[ratios.length >> 1];
}

export interface SizeChoice { value: string; label: string; height: number | undefined; width: number; lines: number; detail?: string }

const LINES = [2160, 1440, 1080, 720];
const even = (v: number) => Math.round(v / 2) * 2;

/** The project's own size and the usual ones. "1080p" names the shorter side, so it also fits tall videos. */
export function sizeChoices(p: Pick<Project, 'width' | 'height'>): SizeChoice[] {
  const short = Math.min(p.width, p.height), own: SizeChoice = { value: 'project', label: 'Like the project', height: undefined, width: p.width, lines: p.height };
  const others = LINES.filter((n) => n !== short).map((n): SizeChoice => {
    const height = even((p.height * n) / short), width = even((p.width * n) / short);
    return { value: String(n), label: n === 2160 ? '4K, 2160p' : `${n}p`, height, width, lines: height, ...(n > short ? { detail: 'Enlarged' } : {}) };
  });
  return [own, ...others.filter((c) => Math.max(c.width, c.lines) <= 7680)];
}

/** A GIF gets large quickly, so it is small on purpose. */
export function gifChoices(p: Pick<Project, 'width' | 'height'>): SizeChoice[] {
  const short = Math.min(p.width, p.height);
  return [360, 480, 720].map((n) => ({ value: String(n), label: `${n}p`, height: even((p.height * n) / short), width: even((p.width * n) / short), lines: even((p.height * n) / short) }));
}

// ---------------------------------------------------------------- time left

interface Watch { at: number; progress: number }
/** Where each export was when it was first seen running. */
const seen = new Map<string, Watch>();

/** Call with every news of a job. */
export function noteProgress(job: Pick<ExportJob, 'id' | 'status' | 'progress'>, now = Date.now()): void {
  if (job.status !== 'running') { seen.delete(job.id); return; }
  const before = seen.get(job.id);
  if (!before || job.progress < before.progress) seen.set(job.id, { at: now, progress: job.progress });
}
/** Seconds left, or null until at least one percent has been watched. */
export function secondsLeft(job: Pick<ExportJob, 'id' | 'progress'>, now = Date.now()): number | null {
  const from = seen.get(job.id), done = from ? job.progress - from.progress : 0;
  return from && done >= 0.01 && now - from.at >= 1000 ? ((1 - job.progress) * (now - from.at)) / 1000 / done : null;
}
