// The preview: a clock, the video elements and the shared renderer.
import { renderFrame, type Env, type Picture } from '../../../shared/render.ts';
import { clamp, projectDuration, sourcesAt, speedOf, transitionWindows } from '../../../shared/timeline.ts';
import type { Clip, Overlay } from '../../../shared/types.ts';
import { mediaById, state, subscribe } from '../store.ts';
import * as audio from './audio.ts';
import { image, onAsset } from './assets.ts';
import { gradeImage } from './grade-gl.ts';
import * as video from './video.ts';

export const player = {
  time: 0,
  playing: false,
  /** Playback speed; negative plays backwards. */
  rate: 1,
  loop: false,
  /** Preview resolution as a share of the screen's. */
  quality: 1,
};

const listeners = new Set<() => void>();
export const onTime = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const tell = () => listeners.forEach((f) => f());

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D;
let dirty = true;
export const invalidate = () => (dirty = true);
const afterRender = new Set<() => void>();
export const onRender = (fn: () => void) => (afterRender.add(fn), () => void afterRender.delete(fn));

/** Last picture of each video layer, shown while the element is still seeking. */
const held = new Map<string, HTMLCanvasElement>();
const scratch = new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>();
let pictures = new Map<string, Picture>();

const env: Env = {
  media: mediaById,
  picture: (key) => pictures.get(key) ?? null,
  grade: (key, pic, params) => ({ image: gradeImage(key, pic.image, pic.width, pic.height, params), width: pic.width, height: pic.height }),
  canvas(key, w, h) {
    let s = scratch.get(key);
    if (!s) {
      const c = document.createElement('canvas');
      scratch.set(key, (s = { canvas: c, ctx: c.getContext('2d')! }));
    }
    if (s.canvas.width !== w || s.canvas.height !== h) {
      s.canvas.width = w;
      s.canvas.height = h;
    }
    return s;
  },
};

export function attach(el: HTMLCanvasElement) {
  canvas = el;
  ctx = el.getContext('2d', { alpha: false })!;
  dirty = true;
}

/** Loads the pictures for time t and keeps the video elements in step. */
function prepare(t: number) {
  const p = state.project!;
  const windows = transitionWindows(p);
  const keep = new Set<string>();
  pictures = new Map();
  let waiting = false;
  for (const ref of sourcesAt(p, t, mediaById, windows)) {
    const m = mediaById(ref.mediaId)!;
    keep.add(ref.key);
    if (m.type === 'image') {
      const img = image(`/api/media/${m.id}/proxy`);
      if (img) pictures.set(ref.key, { image: img, width: img.naturalWidth, height: img.naturalHeight });
      else waiting = true;
      continue;
    }
    const s = video.slot(ref.key, m);
    const fps = m.fps ?? 30;
    if (player.playing && player.rate > 0) {
      // In a transition a clip can run past its own end and hold the last frame.
      const atEnd = ref.sourceTime >= (m.duration ?? 0) - 2 / fps;
      if (atEnd) video.seek(s, ref.sourceTime, fps);
      else video.follow(s, ref.sourceTime, speedOf(ref.clip) * player.rate);
    } else video.seek(s, ref.sourceTime, fps);
    const el = s.el;
    let hold = held.get(ref.key);
    if (s.ready && el.readyState >= 2 && el.videoWidth) {
      pictures.set(ref.key, { image: el, width: el.videoWidth, height: el.videoHeight });
      if (!player.playing) {
        if (!hold) held.set(ref.key, (hold = document.createElement('canvas')));
        if (hold.width !== el.videoWidth || hold.height !== el.videoHeight) {
          hold.width = el.videoWidth;
          hold.height = el.videoHeight;
        }
        if (!el.seeking) hold.getContext('2d')!.drawImage(el, 0, 0);
      }
    } else {
      waiting = true;
      if (hold?.width) pictures.set(ref.key, { image: hold, width: hold.width, height: hold.height });
    }
  }
  // Get the next clips ready before they are needed.
  if (player.playing) {
    const ahead: (Clip | Overlay)[] = [...p.clips, ...(p.overlays ?? [])].filter((c) => c.mediaId && c.start > t && c.start < t + 2.5);
    for (const c of ahead) {
      const m = mediaById(c.mediaId!);
      if (!m || m.type !== 'video') continue;
      const key = (p.clips.includes(c as Clip) ? 'c:' : 'o:') + c.id;
      if (keep.has(key)) continue;
      keep.add(key);
      const s = video.slot(key, m);
      video.seek(s, c.in, m.fps ?? 30);
    }
  }
  video.tidy(keep);
  if (held.size > 24) for (const k of held.keys()) if (!keep.has(k)) held.delete(k);
  return { windows, waiting };
}

function size() {
  const p = state.project!;
  const box = canvas!.parentElement!.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const fit = Math.min(box.width / p.width, box.height / p.height);
  const cssW = Math.max(1, Math.floor(p.width * fit));
  const cssH = Math.max(1, Math.floor(p.height * fit));
  // No more pixels than the video has, and capped so playback stays smooth.
  const k = Math.min(1, (cssW * dpr) / p.width, 1600 / Math.max(p.width, p.height)) * player.quality;
  return { cssW, cssH, w: Math.max(2, Math.round(p.width * k)), h: Math.max(2, Math.round(p.height * k)) };
}

export function render() {
  const p = state.project;
  if (!canvas || !p) return;
  const { cssW, cssH, w, h } = size();
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  const t = frameTime(player.time);
  const { windows } = prepare(t);
  renderFrame(ctx, env, p, t, w, h, { windows, hide: state.editingText ? new Set([state.editingText]) : undefined });
  afterRender.forEach((f) => f());
}

/** The start of the frame shown at time t, so preview and export sample alike. */
export function frameTime(t: number) {
  const p = state.project!;
  const last = Math.max(0, Math.ceil(projectDuration(p) * p.fps - 1e-3) - 1);
  return clamp(Math.floor(t * p.fps + 1e-4), 0, last) / p.fps;
}

let anchor = { wall: 0, time: 0 };
let lastPump = 0;

function tick() {
  requestAnimationFrame(tick);
  const p = state.project;
  if (!p) return;
  if (player.playing) {
    const end = projectDuration(p);
    const sound = player.rate === 1 && audio.context().state === 'running';
    let t = sound ? audio.position() : anchor.time + ((performance.now() - anchor.wall) / 1000) * player.rate;
    if (t >= end - 1e-3 && player.rate > 0) {
      if (player.loop) return void play(0);
      player.time = end;
      pause();
      return;
    }
    if (t <= 0 && player.rate < 0) {
      player.time = 0;
      pause();
      return;
    }
    player.time = Math.max(0, t);
    if (sound && performance.now() - lastPump > 30) {
      lastPump = performance.now();
      audio.pump(p);
    }
    render();
    tell();
  } else if (dirty) {
    dirty = false;
    render();
    tell();
  }
}

let starting = 0;
export async function play(from = player.time) {
  const p = state.project;
  if (!p) return;
  const end = projectDuration(p);
  if (end <= 0) return;
  if (from >= end - 1 / p.fps && player.rate > 0) from = 0;
  const token = ++starting;
  const c = audio.context();
  if (c.state !== 'running') await c.resume().catch(() => {});
  player.time = from;
  if (player.rate === 1) await Promise.race([audio.prefetch(p, from, 2), new Promise((r) => setTimeout(r, 700))]);
  if (token !== starting) return;
  player.playing = true;
  anchor = { wall: performance.now(), time: from };
  if (player.rate === 1) audio.start(state.project!, from);
  else audio.stop();
  tell();
}

export function pause() {
  starting++;
  if (player.playing) {
    player.playing = false;
    player.time = frameTime(player.time);
  }
  player.rate = 1;
  audio.stop();
  video.pauseAll();
  dirty = true;
  tell();
}

export const toggle = () => (player.playing ? pause() : void play());

export function seek(t: number, scrubSound = false) {
  const p = state.project;
  if (!p) return;
  const end = projectDuration(p);
  player.time = clamp(t, 0, end);
  if (player.playing) void play(player.time);
  else {
    dirty = true;
    if (scrubSound) void audio.blip(p, frameTime(player.time));
  }
  tell();
}

export const step = (frames: number) => {
  if (player.playing) pause();
  const p = state.project!;
  seek((Math.round(player.time * p.fps) + frames) / p.fps, true);
};

/** J and L keys: each press doubles the speed in that direction. */
export function shuttle(direction: 1 | -1) {
  const rate = player.playing && Math.sign(player.rate) === direction ? clamp(player.rate * 2, -8, 8) : direction;
  player.rate = rate;
  void play(player.time);
}

let lastProject: unknown = null;
subscribe(() => {
  dirty = true;
  if (player.playing && state.project !== lastProject && player.rate === 1) {
    // The edit changed while playing: restart the sound from here.
    audio.start(state.project!, player.time);
  }
  lastProject = state.project;
});
onAsset(invalidate);
video.onFrame(invalidate);
requestAnimationFrame(tick);
