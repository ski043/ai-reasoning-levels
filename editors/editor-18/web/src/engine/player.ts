/** The preview: playhead, playback and drawing the picture. */
import { clipsAt, renderFrame } from '../../../shared/render.ts';
import { clamp, projectDuration, sourceTime } from '../../../shared/timeline.ts';
import { state, subscribe } from '../store.ts';
import { BrowserEnv } from './env.ts';
import { AudioEngine } from './audio.ts';

type Listener = (time: number) => void;

class Player {
  time = 0;
  playing = false;
  rate = 1;
  loop = false;
  env = new BrowserEnv();
  audio = new AudioEngine();
  canvas: HTMLCanvasElement | null = null;
  private dirty = true;
  private listeners = new Set<Listener>();
  private lastProject: unknown = null;
  private lastMedia: unknown = null;
  private wall = 0;
  private starting = false;
  /** Scrolls the timeline to the playhead. */
  ensureVisible: () => void = () => {};
  onDraw: () => void = () => {};

  constructor() {
    this.env.onFrame = () => { this.dirty = true; };
    subscribe(() => {
      this.dirty = true;
      const p = state.project;
      if (p !== this.lastProject || state.media !== this.lastMedia) {
        const switched = (this.lastProject as any)?.id !== p?.id;
        this.lastProject = p; this.lastMedia = state.media;
        if (switched) { this.pause(); this.time = 0; this.notify(); }
        else if (p && this.playing) void this.audio.update(p);
      }
    });
    requestAnimationFrame(this.tick);
  }

  onTime(l: Listener) { this.listeners.add(l); l(this.time); return () => this.listeners.delete(l); }
  private notify() { for (const l of this.listeners) l(this.time); }
  invalidate() { this.dirty = true; }

  duration() { return state.project ? projectDuration(state.project) : 0; }

  seek(t: number) {
    t = clamp(t, 0, Math.max(this.duration(), 0));
    // land exactly on a frame
    const fps = state.project?.fps ?? 30;
    t = Math.round(t * fps) / fps;
    this.time = t;
    this.dirty = true;
    if (this.playing) void this.startAudio();
    this.notify();
  }

  step(frames: number) { this.pause(); this.seek(this.time + frames / (state.project?.fps ?? 30)); this.ensureVisible(); }

  private async startAudio() {
    this.starting = true;
    this.wall = performance.now();
    if (this.rate > 0 && this.rate <= 4) await this.audio.start(state.project!, this.time, this.rate);
    else this.audio.stop();
    this.starting = false;
    this.wall = performance.now();
  }

  play(rate = 1) {
    if (!state.project || this.duration() <= 0) return;
    if (rate > 0 && this.time >= this.duration() - 0.5 / state.project.fps) this.time = 0;
    this.rate = rate;
    this.playing = true;
    this.notify();
    void this.startAudio();
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.audio.stop();
    const fps = state.project?.fps ?? 30;
    this.time = Math.floor(this.time * fps + 0.01) / fps;
    this.dirty = true;
    this.notify();
  }
  toggle() { this.playing ? this.pause() : this.play(); }

  private tick = () => {
    requestAnimationFrame(this.tick);
    const now = performance.now();
    if (this.playing && !this.starting) {
      const dur = this.duration();
      if (this.audio.playing) this.time = Math.max(this.time - 0.1, this.audio.position());
      else this.time += ((now - this.wall) / 1000) * this.rate;
      this.wall = now;
      if ((this.rate > 0 && this.time >= dur) || (this.rate < 0 && this.time <= 0)) {
        if (this.loop && this.rate > 0) { this.time = 0; void this.startAudio(); }
        else { this.time = clamp(this.time, 0, dur); this.playing = false; this.audio.stop(); }
      }
      this.dirty = true;
      this.notify();
    }
    if (this.dirty) this.draw();
  };

  private draw() {
    const p = state.project, canvas = this.canvas;
    if (!p || !canvas) return;
    this.dirty = false;
    this.env.waiting = false;
    const fps = p.fps;
    const end = projectDuration(p);
    // show the frame the export would show at this time
    let t = Math.floor(this.time * fps + 0.01) / fps + 0.0005;
    if (t >= end && end > 0) t = Math.max(0, Math.ceil(end * fps - 1e-4) - 1) / fps + 0.0005;
    const clips = clipsAt(p, t);
    // Wait with the next picture until all of its frames are there, so nothing flashes black.
    renderFrame(this.env, this.scratch(canvas.width, canvas.height), canvas.width, canvas.height, p, t);
    const missing = this.env.waiting;
    const nothingYet = missing && clips.some((c) => !this.env.frame(c, sourceTime(c, t)));
    if (!nothingYet || now() - this.lastShown > 350) {
      canvas.getContext('2d')!.drawImage(this.back!, 0, 0);
      this.lastShown = now();
    }
    if (missing) this.dirty = true;
    // get ready for what comes next
    for (const c of [...p.clips, ...(p.overlays ?? [])]) {
      if (this.playing && c.start > t && c.start - t < 1.2) this.env.prefetch(c, sourceTime(c, c.start));
    }
    this.env.collect();
    this.onDraw();
  }

  private back: HTMLCanvasElement | null = null;
  private lastShown = 0;
  private scratch(w: number, h: number) {
    this.back ??= document.createElement('canvas');
    if (this.back.width !== w || this.back.height !== h) { this.back.width = w; this.back.height = h; }
    return this.back.getContext('2d')!;
  }
}
const now = () => performance.now();

export const player = new Player();
