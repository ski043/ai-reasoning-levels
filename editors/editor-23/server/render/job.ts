// What an export works from: the snapshot taken at create() time, plus the file layout
// inside DATA_DIR/exports/<id>/.
import path from 'node:path';
import type { ExportOptions, MediaInfo, MediaItem, Project } from '../../shared/types.ts';
import type { MediaMeta } from '../media/conform.ts';
import { rateString } from '../media/conform.ts';

export type Quality = NonNullable<ExportOptions['quality']>;

export interface JobMedia {
  item: MediaItem;
  meta: MediaMeta;
  /** paths relative to the job folder */
  file: string;
  pcm: string | null;
  analysis: string | null;
  /** still images: the prepared preview picture, used if the original cannot be read */
  image: string | null;
}

export interface Job {
  project: Project;
  media: Record<string, JobMedia>;
  width: number;
  height: number;
  quality: Quality;
  /** total video frames */
  frames: number;
  segmentFrames: number;
  /** timeline frame the video starts with (an export of a range), default 0 */
  first?: number;
  /** uploaded fonts in use, copied into the job (paths relative to the job folder) */
  fonts?: { key: string; name: string; cap: number; file: string }[];
}

/** a name that is safe as a file name everywhere and in a response header, without ".mp4" */
export function fileName(raw: string): string {
  // control and direction characters, and what file systems refuse
  // eslint-disable-next-line no-control-regex
  const clean = raw.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/\.mp4$/i, '');
  // by code points, so that no character is cut in half
  return Array.from(clean).slice(0, 120).join('').replace(/^[. ]+|[. ]+$/g, '');
}

export const segmentCount = (job: Job): number => Math.ceil(job.frames / job.segmentFrames);

export const paths = {
  inputs: (dir: string) => path.join(dir, 'inputs'),
  work: (dir: string) => path.join(dir, 'work'),
  segment: (dir: string, index: number) => path.join(dir, 'work', `segment-${String(index).padStart(5, '0')}.mp4`),
  audio: (dir: string) => path.join(dir, 'work', 'mix.f32'),
  output: (dir: string) => path.join(dir, 'output.mp4'),
};

export function mediaMap(job: Job): Record<string, MediaInfo> {
  const map: Record<string, MediaInfo> = {};
  for (const [id, m] of Object.entries(job.media)) {
    const { type, duration, width, height, fps, hasAudio } = m.item;
    map[id] = { id, type, duration, width, height, fps, hasAudio };
  }
  return map;
}

/** container timescale in which every frame time of the rate is exact */
export function timescale(fps: number): number {
  let n = Number(rateString(fps).split('/')[0]) || 30;
  while (n < 10000) n *= 2;
  return n;
}
