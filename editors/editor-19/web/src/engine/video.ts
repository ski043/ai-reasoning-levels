// One <video> element per layer on screen (and the next ones coming up).
import type { MediaItem } from '../api.ts';

export interface Slot {
  el: HTMLVideoElement;
  mediaId: string;
  url: string;
  used: number;
  wanted: number | null;
  /** True once a frame can be drawn. */
  ready: boolean;
}

const slots = new Map<string, Slot>();
let redraw = () => {};
export const onFrame = (fn: () => void) => (redraw = fn);

const urlFor = (m: MediaItem) => (m.status === 'ready' ? `/api/media/${m.id}/proxy` : `/api/media/${m.id}/file`);

export function slot(key: string, media: MediaItem): Slot {
  let s = slots.get(key);
  const url = urlFor(media);
  if (s && s.url !== url) {
    release(key);
    s = undefined;
  }
  if (!s) {
    const el = document.createElement('video');
    el.muted = true;
    el.preload = 'auto';
    el.playsInline = true;
    el.src = url;
    s = { el, mediaId: media.id, url, used: performance.now(), wanted: null, ready: false };
    const own = s;
    el.addEventListener('loadeddata', () => {
      own.ready = true;
      redraw();
    });
    el.addEventListener('seeked', () => {
      own.ready = true;
      if (own.wanted !== null && Math.abs(el.currentTime - own.wanted) > 0.001) el.currentTime = own.wanted;
      else own.wanted = null;
      redraw();
    });
    slots.set(key, s);
  }
  s.used = performance.now();
  return s;
}

/** Shows exactly the frame at source time `time` while paused. */
export function seek(s: Slot, time: number, fps: number) {
  if (!s.el.paused) s.el.pause();
  // Aim at the middle of the frame so rounding cannot pick its neighbour.
  const target = (Math.floor(time * fps + 1e-4) + 0.5) / fps;
  if (Math.abs(s.el.currentTime - target) < 0.4 / fps && !s.el.seeking) return;
  if (s.el.seeking) s.wanted = target;
  else {
    s.wanted = null;
    s.el.currentTime = target;
  }
}

/** Keeps a playing element in step with the timeline clock. */
export function follow(s: Slot, time: number, rate: number) {
  const el = s.el;
  const r = Math.min(16, Math.max(0.0625, rate));
  if (el.paused) {
    if (Math.abs(el.currentTime - time) > 0.08) el.currentTime = time;
    el.playbackRate = r;
    void el.play().catch(() => {});
    return;
  }
  const drift = el.currentTime - time;
  if (Math.abs(drift) > 0.3 * Math.max(1, r)) {
    if (!el.seeking) el.currentTime = time + 0.02 * r;
    el.playbackRate = r;
  } else {
    const fix = Math.abs(drift) < 0.02 ? 1 : 1 - Math.max(-0.12, Math.min(0.12, drift * 1.2));
    const want = Math.min(16, Math.max(0.0625, r * fix));
    if (Math.abs(el.playbackRate - want) > 0.01) el.playbackRate = want;
  }
}

export function release(key: string) {
  const s = slots.get(key);
  if (!s) return;
  s.el.pause();
  s.el.removeAttribute('src');
  s.el.load();
  slots.delete(key);
}

/** Pauses elements not in `keep` and drops the oldest ones beyond the limit. */
export function tidy(keep: Set<string>) {
  for (const [key, s] of slots) if (!keep.has(key) && !s.el.paused) s.el.pause();
  if (slots.size <= 10) return;
  const spare = [...slots].filter(([k]) => !keep.has(k)).sort((a, b) => a[1].used - b[1].used);
  for (const [key] of spare.slice(0, slots.size - 10)) release(key);
}

export const pauseAll = () => slots.forEach((s) => s.el.pause());
