// The part of a project that can be heard. Only this goes to the mixer worker, and only when it changed.
import type { AudioItem, Clip, MediaItem, Overlay, Project, SoundProps } from '@shared/types';

interface SoundMedia { id: string; type: MediaItem['type']; duration: number | null; width: null; height: null; hasAudio: boolean; fps: number | null; /** Its sound can be loaded. */ ready: boolean }
export interface SoundProject { project: Project; media: SoundMedia[] }

type Item = Clip | Overlay | AudioItem;
const KEYS = ['id', 'mediaId', 'start', 'in', 'out', 'speed', 'speedCurve', 'reverse', 'keepPitch', 'volume', 'fadeIn', 'fadeOut', 'muted', 'pan', 'audioFx', 'disabled', 'track', 'kind', 'transition'] as const satisfies (keyof SoundProps | keyof Clip | keyof Overlay)[];

function audible(item: Item): object {
  const all = item as unknown as Record<string, unknown>, out: Record<string, unknown> = {};
  for (const k of KEYS) if (all[k] !== undefined) out[k] = all[k];
  const { volume, pan } = item.keyframes ?? {};
  if (volume || pan) out.keyframes = { volume, pan };
  return out;
}

/** Looks at projects one after the other and tells what the mixer has to know. */
export class SoundWatcher {
  #texts = new WeakMap<object, string>();
  #seen: unknown[] = [];
  #last = '';

  /** null: nothing that can be heard is different from the last time. */
  changed(p: Project, mediaTable: Record<string, MediaItem>): SoundProject | null {
    const parts = [p.clips, p.overlays, p.audio, p.tracks, p.master, p.fps, mediaTable];
    if (parts.every((x, i) => x === this.#seen[i])) return null;
    this.#seen = parts;
    const media = (id: string): MediaItem | undefined => mediaTable[id];
    const lists = [p.clips, (p.overlays ?? []).filter((o) => o.kind === 'media'), p.audio];
    const used = new Set(lists.flatMap((l) => l.map((x) => x.mediaId!)));
    const files = [...used].flatMap((id) => { const m = media(id); return m ? [soundMedia(m)] : []; });
    const rest = { width: p.width, height: p.height, fps: p.fps, tracks: p.tracks, master: p.master };
    const text = [JSON.stringify([rest, files]), ...lists.map((l) => l.map((x) => this.#text(x)).join())].join('|');
    if (text === this.#last) return null;
    this.#last = text;
    const [clips, overlays, audio] = lists.map((l) => l.map((x) => audible(x as Item)));
    return { project: { id: p.id, version: 0, name: '', titles: [], ...rest, clips, overlays, audio } as Project, media: files };
  }

  #text(item: object): string {
    let t = this.#texts.get(item);
    if (t == null) this.#texts.set(item, (t = JSON.stringify(audible(item as Item))));
    return t;
  }
}

const soundMedia = (m: MediaItem): SoundMedia =>
  ({ id: m.id, type: m.type, duration: m.duration, width: null, height: null, hasAudio: m.hasAudio, fps: m.fps, ready: m.derived.audio === 'ready' });
