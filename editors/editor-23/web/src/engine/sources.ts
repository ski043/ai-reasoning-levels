// The pictures behind the media layers of a plan. Each timeline item gets its own cursor
// (a WebCodecs reader on the proxy, or a video element on the original), so both sides of
// a transition, stacked overlays and the same file used twice never disturb each other.
import { api } from '../api.ts';
import type { MediaLayer } from '../../../shared/plan.ts';
import { ElementReader } from './elementReader.ts';
import type { Library, Picture } from './library.ts';
import type { Need } from './needs.ts';
import type { ProxyFile } from './proxyFile.ts';
import { VideoReader } from './videoReader.ts';
import type { Window } from './videoReader.ts';

export type Mode = 'still' | 'forward' | 'reverse';

const MAX_READERS = 8;
const MAX_ELEMENTS = 4;
const IDLE_MS = 2500;
/** an unused cursor gives its decoded frames back after this */
const TRIM_MS = 500;

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** `crowded`: many layers at once, so each cursor keeps fewer frames */
function windowFor(file: ProxyFile, n: Need, fps: number, mode: Mode, rate: number, soon: boolean, crowded: boolean): Window {
  const f = Math.min(file.frames - 1, n.frame);
  // source frames consumed per second
  const flow = fps * n.speed * rate;
  if (mode === 'reverse') {
    const ahead = soon ? 6 : clampInt(flow * 0.35, 10, 30);
    // whole groups of pictures, so each is decoded only once on the way back
    const lo = file.keyBefore(Math.max(0, f - ahead));
    return { want: f, lo, hi: f, keepLo: lo, keepHi: f + 1 };
  }
  if (mode === 'forward') {
    const ahead = soon ? 6 : clampInt(flow * 0.3, 8, crowded ? 10 : 30);
    return { want: f, lo: f, hi: f + ahead, keepLo: f - 2, keepHi: f + ahead + 4 };
  }
  // paused: stepping back stays instant, a few frames ahead let playback start at once
  return { want: f, lo: f, hi: f + 5, keepLo: f - (crowded ? 6 : 24), keepHi: f + 10 };
}

export class SourcePool {
  private library: Library;
  private changed: () => void;
  private readers: VideoReader[] = [];
  private elements: ElementReader[] = [];
  private forward = true;
  private unsubscribe: () => void;

  constructor(library: Library, changed: () => void) {
    this.library = library;
    this.changed = changed;
    this.unsubscribe = library.subscribe(changed);
  }

  /** `now` is what the current picture shows, `soon` what will be needed next */
  update(now: Need[], soon: Need[], mode: Mode, rate: number) {
    this.forward = mode !== 'reverse';
    const time = performance.now();
    const current = new Set(now.map((n) => n.key));
    const claimed = new Set<VideoReader | ElementReader>();
    const upcoming = soon.map((n) => (current.has(n.key) ? { ...n, key: `${n.key}~next` } : n));
    const keys = new Set([...current, ...upcoming.map((n) => n.key)]);
    const crowded = now.length > 3;

    const place = (n: Need, isSoon: boolean) => {
      if (n.mediaType === 'image') {
        this.library.still(n.mediaId);
        return;
      }
      const item = this.library.media[n.mediaId];
      if (!item) return;
      const kind = this.library.transparency(n.mediaId);
      if (kind === undefined) return;
      if (kind === 'animation') {
        this.library.animation(n.mediaId);
        return;
      }
      const fps = item.fps || 30;
      // the preview copy has no alpha channel, so transparent video plays in an element:
      // WebM from the original, other formats from the server's transparent copy
      const file = kind === 'webm' || kind === 'alpha' ? null : this.library.proxy(n.mediaId);
      if (file) {
        if (file.state !== 'ready') return;
        const reader = this.pickReader(file, n, claimed, keys, current, isSoon);
        if (!reader) return;
        claimed.add(reader);
        reader.key = n.key;
        reader.used = time;
        reader.aim(windowFor(file, n, fps, mode, rate, isSoon, crowded));
      } else {
        const url = api.mediaUrl(n.mediaId, kind === 'alpha' && (item.proxy || item.status === 'ready') ? 'alpha' : 'file');
        let el = this.elements.find((e) => e.key === n.key && e.mediaId === n.mediaId);
        // the transparent copy has arrived meanwhile
        if (el && el.url !== url) {
          el.close();
          this.elements.splice(this.elements.indexOf(el), 1);
          el = undefined;
        }
        if (!el) {
          if (isSoon && this.elements.length >= MAX_ELEMENTS) return;
          el = new ElementReader(n.mediaId, this.changed, url);
          el.key = n.key;
          this.elements.push(el);
        }
        claimed.add(el);
        el.used = time;
        const at = item.fps ? (n.frame + 0.5) / item.fps : n.time;
        const play = !isSoon && mode === 'forward';
        el.aim(play ? n.time : at, fps, play ? n.speed * rate : 0);
      }
    };
    for (const n of now) place(n, false);
    for (const n of upcoming.slice(0, 3)) place(n, true);

    // close cursors nothing has asked for lately
    for (const e of this.elements) if (!claimed.has(e)) e.rest();
    this.prune(this.readers, claimed, MAX_READERS, time);
    this.prune(this.elements, claimed, MAX_ELEMENTS, time);
  }

  private prune<T extends VideoReader | ElementReader>(list: T[], claimed: Set<VideoReader | ElementReader>, max: number, time: number) {
    const idle = list.filter((r) => !claimed.has(r)).sort((a, b) => a.used - b.used);
    let excess = list.length - max;
    for (const r of idle) {
      if (excess <= 0 && time - r.used < IDLE_MS) {
        if (time - r.used > TRIM_MS && r instanceof VideoReader) r.trim();
        continue;
      }
      r.close();
      list.splice(list.indexOf(r), 1);
      excess--;
    }
  }

  /** nothing has been asked for in a while: release what the last pictures did not use */
  sweep() {
    const latest = Math.max(0, ...this.readers.map((r) => r.used), ...this.elements.map((e) => e.used));
    const claimed = new Set<VideoReader | ElementReader>([...this.readers, ...this.elements].filter((r) => r.used === latest));
    const later = latest + IDLE_MS + 1;
    this.prune(this.readers, claimed, MAX_READERS, later);
    this.prune(this.elements, claimed, MAX_ELEMENTS, later);
  }

  private pickReader(file: ProxyFile, n: Need, claimed: Set<unknown>, keys: Set<string>, current: Set<string>, soon: boolean): VideoReader | null {
    const free = this.readers.filter((r) => r.file === file && !claimed.has(r));
    const bound = free.find((r) => r.key === n.key);
    const frame = Math.min(file.frames - 1, n.frame);
    if (bound?.covers(frame)) return bound;
    // another cursor that already has the picture, e.g. the one prepared for a loop
    const holder = free.find((r) => r.has(frame) && (!current.has(r.key) || r.key === n.key));
    if (holder) {
      if (bound && bound !== holder) bound.key = holder.key;
      return holder;
    }
    if (bound) return bound;
    const idle = free.filter((r) => !keys.has(r.key)).sort((a, b) => b.used - a.used)[0];
    if (idle) return idle;
    if (soon && this.readers.length >= MAX_READERS) return null;
    const reader = new VideoReader(file, this.changed);
    this.readers.push(reader);
    return reader;
  }

  private reader(key: string, mediaId: string): VideoReader | undefined {
    return this.readers.find((r) => r.key === key && r.file.mediaId === mediaId && r.file.state === 'ready');
  }

  /** the exact picture is there (or never will be), so drawing now is final */
  ready(n: Need): boolean {
    if (!this.library.media[n.mediaId]) return true;
    if (n.mediaType === 'image') {
      const s = this.library.still(n.mediaId);
      return !!s.picture || s.failed;
    }
    const kind = this.library.transparency(n.mediaId);
    if (kind === undefined) return false;
    if (kind === 'animation') {
      const a = this.library.animation(n.mediaId);
      if (!a.failed) return a.done;
      const s = this.library.still(n.mediaId, true);
      return !!s.picture || s.failed;
    }
    const file = kind === 'webm' || kind === 'alpha' ? null : this.library.proxy(n.mediaId);
    if (file) {
      const r = this.reader(n.key, n.mediaId);
      return !!r && r.has(Math.min(file.frames - 1, n.frame));
    }
    const el = this.elements.find((e) => e.key === n.key && e.mediaId === n.mediaId);
    if (!el) return false;
    if (el.failed) {
      const s = this.library.still(n.mediaId, true);
      return !!s.picture || s.failed;
    }
    return el.ready();
  }

  /** is this exact frame decoded by any cursor, without asking for anything? */
  cached(n: Need): boolean {
    if (n.mediaType === 'image') return this.ready(n);
    return this.readers.some((r) => r.file.mediaId === n.mediaId && r.has(Math.min(r.file.frames - 1, n.frame)));
  }

  /** there is a picture close enough to stand in while playing */
  available(n: Need, slack: number): boolean {
    if (this.ready(n)) return true;
    const r = this.reader(n.key, n.mediaId);
    if (r) {
      // only a picture playback has already passed: never one from ahead of the clock
      const near = r.nearest(n.frame, this.forward);
      return !!near && (this.forward ? n.frame - near.index : near.index - n.frame) >= 0 && Math.abs(near.index - n.frame) <= slack;
    }
    return !!this.elements.find((e) => e.key === n.key && e.mediaId === n.mediaId)?.picture();
  }

  get(layer: MediaLayer): Picture | null {
    if (layer.mediaType === 'image') {
      const still = this.library.still(layer.mediaId).picture;
      return still && this.library.smaller(still, layer.w / layer.src.w);
    }
    const kind = this.library.transparency(layer.mediaId);
    if (kind === 'animation') {
      const a = this.library.animation(layer.mediaId);
      if (a.failed) return this.library.still(layer.mediaId, true).picture;
      const f = a.at(layer.frameIndex, this.library.media[layer.mediaId]?.fps || 30);
      return f && { source: f.picture, width: f.picture.width, height: f.picture.height, stamp: `a:${layer.mediaId}:${f.index}`, alpha: true };
    }
    const r = this.reader(layer.itemId, layer.mediaId);
    if (r) {
      const index = Math.min(r.file.frames - 1, layer.frameIndex);
      let frame = r.get(index);
      let shown = index;
      if (!frame) {
        const near = r.nearest(index, this.forward);
        if (near) {
          frame = near.frame;
          shown = near.index;
        }
      }
      if (frame) return { source: frame, width: frame.displayWidth, height: frame.displayHeight, stamp: `v:${layer.mediaId}:${shown}` };
    }
    const el = this.elements.find((e) => e.key === layer.itemId && e.mediaId === layer.mediaId);
    if (!el) return null;
    if (el.failed) return this.library.still(layer.mediaId, true).picture;
    const picture = el.picture();
    return picture && { ...picture, alpha: kind === 'webm' || kind === 'alpha' };
  }

  stats() {
    return {
      readers: this.readers.length,
      elements: this.elements.length,
      frames: this.readers.reduce((n, r) => n + r.frameCount, 0),
    };
  }

  destroy() {
    this.unsubscribe();
    for (const r of this.readers) r.close();
    for (const e of this.elements) e.close();
    this.readers = [];
    this.elements = [];
  }
}
