// Small timelines for tests of the edit operations: 30 fps, items on the tracks that they name.
import { expect } from 'vitest';
import type { AudioItem, Clip, MediaItem, Overlay, Project, Title } from '@shared/types';
import { problemsOf } from '../src/client/edit/check';
import * as ops from '../src/client/edit/ops';
import type { Ctx } from '../src/client/edit/ops';

const base = { size: 1, createdAt: '', loudness: null, peak: null, codec: 'h264', hdr: false, alpha: false, derived: { audio: 'ready', video: 'ready', progress: 1 } } as const;
export const media: Record<string, MediaItem> = Object.fromEntries(([
  { ...base, id: 'A', name: 'a.mp4', type: 'video', duration: 20, width: 1920, height: 1080, hasAudio: true, fps: 30, previewFps: 30 },
  { ...base, id: 'B', name: 'b.mp4', type: 'video', duration: 20, width: 1080, height: 1920, hasAudio: true, fps: 29.97, previewFps: 29.97 },
  { ...base, id: 'M', name: 'music.mp3', type: 'audio', duration: 60, width: null, height: null, hasAudio: true, fps: null, previewFps: null },
  { ...base, id: 'P', name: 'p.jpg', type: 'image', duration: null, width: 800, height: 600, hasAudio: false, fps: null, previewFps: null },
  { ...base, id: 'S', name: 's.mp4', type: 'video', duration: 2, width: 1920, height: 1080, hasAudio: false, fps: 30, previewFps: 30 },
] as MediaItem[]).map((m) => [m.id, m]));
export const on: Ctx = { media: (id) => media[id], magnet: true }, off: Ctx = { ...on, magnet: false };

export const clip = (id: string, start: number, len: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId: 'A', start, in: 2, out: 2 + len, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
export const over = (id: string, start: number, len: number, track = 1, o: Partial<Overlay> = {}): Overlay => ({ ...clip(id, start, len), kind: 'media', track, ...o });
export const sound = (id: string, start: number, len: number, track = 1, o: Partial<AudioItem> = {}): AudioItem => ({ id, mediaId: 'M', start, in: 0, out: len, volume: 1, fadeIn: 0, fadeOut: 0, track, ...o });
export const title = (id: string, start: number, len: number, track = 1, o: Partial<Title> = {}): Title => ({ id, text: id, start, end: start + len, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track, ...o });
export const project = (o: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'n', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...o });
/** c1 0-5, c2 5-8, c3 8-10 */
export const three = (o: Partial<Project> = {}) => project({ clips: [clip('c1', 0, 5), clip('c2', 5, 3), clip('c3', 8, 2)], ...o });

export const near = (v: number) => Math.round(v * 1000) / 1000;
/** "c1 0-5 | c2 5-8" */
export const show = (p: Project, track = 'main') => ops.itemsOn(p, track).map((x) => `${x.id} ${near(x.start)}-${near(x.end)}`).join(' | ');
export const get = <T = Clip>(p: Project, id: string) => ops.findItem(p, id)!.item as T;
export const valid = (p: Project) => { expect(problemsOf(p, (id) => media[id])).toEqual([]); return p; };
