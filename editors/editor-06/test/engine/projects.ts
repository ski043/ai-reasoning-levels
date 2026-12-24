// Projects made of the barcode fixtures, and what must be on screen at each of their frames.
import { mediaFrames } from '@shared/segments';
import { compileProject, sceneAt, sourceFrameIndex, type CompiledProject } from '@shared/timing';
import type { MediaItem, Project, ProjectInput } from '@shared/types';
import { dir } from '../fixtures.mjs';
import type { api } from '../helpers/api';
import { project } from '../helpers/api';
import { sourceCodes } from '../helpers/frames';

type Api = ReturnType<typeof api>;
export interface Coded { item: MediaItem; /** Number visible in each preview frame. */ codes: number[] }

export async function uploadCoded(a: Api, name: string): Promise<Coded> {
  const item = await a.upload(dir + name);
  return { item, codes: await sourceCodes(dir + name, item.previewFps!, mediaFrames(item.duration!, item.previewFps!)) };
}

/** The number on the main track at project frame `n`, or null where there is none. */
export function codeAt(cp: CompiledProject, media: Map<string, Coded>, n: number): number | null {
  const { main } = sceneAt(cp, n, (id) => media.get(id)?.item);
  if (main.type !== 'clip' || main.clip.sourceTime == null) return null;
  const { item, codes } = media.get(main.clip.item.mediaId)!;
  return codes[Math.min(codes.length - 1, sourceFrameIndex(main.clip.sourceTime, item.previewFps!))];
}

/** All files one after the other, each also backwards, fast and slow. */
export function medley(files: Coded[], fps: number): ProjectInput {
  const clips: object[] = [];
  let start = 0;
  const put = (f: Coded, from: number, to: number, more: { speed?: number; reverse?: boolean } = {}) => {
    clips.push({ mediaId: f.item.id, start, in: from, out: to, ...more });
    start += (to - from) / (more.speed ?? 1);
  };
  for (const f of files) {
    const d = f.item.duration!;
    put(f, 0, Math.min(1.5, d));
    put(f, d - 1.2, d);
    put(f, 0.6, 1.8, { reverse: true });
    put(f, 0.4, 2.4, { speed: 2 });
    put(f, 1.1, 1.6, { speed: 0.5 });
  }
  return project({ fps, clips });
}

/** Repeatable numbers 0..1. */
export function dice(seed: number): () => number {
  let s = seed;
  return () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
}
export const compiled = (p: Project) => compileProject(p);
