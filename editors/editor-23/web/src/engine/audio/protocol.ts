// Messages between the AudioEngine (main thread) and its mixing worker.
import { filesOf } from '../../../../shared/audio/items.ts';
import type { MediaInfo, MediaItem, ProjectData, TimedSound } from '../../../../shared/types.ts';

/** what the worker needs to know about a media item */
export interface SoundMedia extends MediaInfo {
  status?: 'processing' | 'ready' | 'failed';
}

/** the media the mixer may look at: the items' own files and those their sound comes from */
export function soundMedia(p: ProjectData | null, media: Record<string, MediaItem>): Record<string, SoundMedia> {
  const out: Record<string, SoundMedia> = {};
  const items: TimedSound[] = p ? [...(p.clips ?? []), ...(p.overlays ?? []), ...(p.audio ?? [])] : [];
  for (const item of items) {
    for (const key of filesOf(item)) {
      const m = media[key];
      if (!m) continue;
      const { id, type, duration, width, height, fps, hasAudio, status } = m;
      out[id] = { id, type, duration, width, height, fps, hasAudio, status };
    }
  }
  return out;
}

export type ToWorker =
  | { type: 'project'; project: ProjectData | null; media: Record<string, SoundMedia> }
  | {
      type: 'render';
      /** 'play' continues a stream of chunks, 'scrub' is a single blip */
      purpose: 'play' | 'scrub';
      stream: number;
      /** timeline position of output sample 0, seconds */
      origin: number;
      /** playback speed: output sample n is timeline sample origin*48000 + n*rate */
      rate: number;
      offset: number;
      count: number;
    }
  | { type: 'prefetch'; from: number; seconds: number }
  | { type: 'clock'; running: boolean };

export type FromWorker =
  | { type: 'chunk'; purpose: 'play' | 'scrub'; stream: number; offset: number; l: Float32Array; r: Float32Array }
  /** sound that was missing (still processing, network) has arrived */
  | { type: 'changed' }
  | { type: 'tick' }
  | { type: 'error'; message: string };
