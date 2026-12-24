// The playhead: position, play and pause, shuttling and looping. While playing,
// time comes from the audio clock so that picture follows sound.
import { audioEngine } from './audio.ts';
import { get } from '../store.ts';
import { frameCount } from '../../shared/time.ts';

type Listener = () => void;

class Transport {
  private time = 0;
  playing = false;
  rate = 1;
  loop = false;
  /** Range marked with I and O, used for looping. */
  markIn: number | null = null;
  markOut: number | null = null;
  /** Time previewed while hovering over the timeline (skimming). */
  skim: number | null = null;
  private listeners = new Set<Listener>();
  private starting = 0;

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private emit(): void {
    for (const l of this.listeners) l();
  }

  get fps(): number {
    return get().data?.fps ?? 30;
  }

  duration(): number {
    const d = get().data;
    return d ? frameCount(d) / d.fps : 0;
  }

  now(): number {
    if (!this.playing) return this.time;
    return Math.max(0, audioEngine.position());
  }

  /** The frame the preview shows. */
  frame(): number {
    const d = get().data;
    if (!d) return 0;
    const count = frameCount(d);
    const t = this.skim ?? this.now();
    const f = Math.floor(t * d.fps + 1e-4);
    // At the very end, keep showing the last picture.
    return count > 0 && f >= count && f <= count + 1 ? count - 1 : Math.max(0, f);
  }

  setSkim(t: number | null): void {
    if (this.playing) t = null;
    if (t === this.skim) return;
    this.skim = t;
    this.emit();
  }

  seek(t: number, opts: { scrub?: boolean } = {}): void {
    const fps = this.fps;
    t = Math.max(0, Math.round(t * fps) / fps);
    this.skim = null;
    if (this.playing) {
      this.time = t;
      audioEngine.start(t, this.rate);
    } else {
      if (Math.abs(t - this.time) < 1e-6) {
        this.emit();
        return;
      }
      this.time = t;
      if (opts.scrub) audioEngine.scrub(t);
    }
    this.emit();
  }

  step(frames: number): void {
    this.pause();
    this.seek(this.now() + frames / this.fps, { scrub: true });
  }

  async play(rate = 1): Promise<void> {
    const end = this.duration();
    if (end <= 0) return;
    let from = this.now();
    if (rate > 0 && from >= end - 0.5 / this.fps) from = this.loop && this.markIn != null ? this.markIn : 0;
    if (rate < 0 && from <= 0) from = end;
    const ticket = ++this.starting;
    audioEngine.ensureContext();
    await audioEngine.prepare(from);
    if (ticket !== this.starting) return;
    this.time = from;
    this.rate = rate;
    this.skim = null;
    this.playing = true;
    audioEngine.start(from, rate);
    this.emit();
  }

  pause(): void {
    this.starting++;
    if (!this.playing) return;
    const end = this.duration();
    const t = Math.min(end, Math.max(0, audioEngine.position()));
    this.playing = false;
    this.rate = 1;
    audioEngine.stop();
    this.time = Math.round(t * this.fps) / this.fps;
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else void this.play(1);
  }

  /** J and L: each press doubles the speed in that direction. */
  shuttle(direction: 1 | -1): void {
    let rate = direction;
    if (this.playing && Math.sign(this.rate) === direction) rate = (Math.sign(this.rate) * Math.min(8, Math.abs(this.rate) * 2)) as 1 | -1;
    if (this.playing) {
      const t = this.now();
      this.time = t;
      this.rate = rate;
      audioEngine.start(t, rate);
      this.emit();
    } else void this.play(rate);
  }

  /** Called on every animation frame while playing. */
  tick(): void {
    if (!this.playing) return;
    const end = this.duration();
    const t = audioEngine.position();
    const loopStart = this.markIn ?? 0;
    const loopEnd = this.markOut != null && this.markOut > loopStart ? this.markOut : end;
    if (this.loop && this.rate > 0 && t >= loopEnd) {
      this.time = loopStart;
      audioEngine.start(loopStart, this.rate);
      this.emit();
      return;
    }
    if ((this.rate > 0 && t >= end) || (this.rate < 0 && t <= 0)) {
      this.playing = false;
      this.rate = 1;
      audioEngine.stop();
      this.time = t <= 0 ? 0 : end;
      this.emit();
    }
  }

  /** Where the playhead lands after the project changed length. */
  clampToProject(): void {
    const end = this.duration();
    if (!this.playing && this.time > end) this.seek(end);
  }
}

export const transport = new Transport();
