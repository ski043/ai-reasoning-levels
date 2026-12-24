// Plays the samples the server prepared from a file, for formats the browser cannot open by itself. Works as a clock
// for files without sound too.
import type { MediaItem } from '@shared/types';
import { ApiError, urls } from '../../state/api';

const RATE = 48000, FRAME = 4;
const PIECE = 4, AHEAD = 5;

interface Options { onEnd?(): void; volume?: number }

export class PreparedSound {
  readonly duration: number;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  /** Media time at which the present run started, and when that was on the context's clock. */
  private from = 0;
  private since = 0;
  private running = false;
  private turn = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly media: Pick<MediaItem, 'id' | 'duration' | 'hasAudio'>, private readonly options: Options = {}) { this.duration = media.duration ?? 0; }

  get playing(): boolean { return this.running; }
  get time(): number { return this.running && this.ctx ? Math.min(this.duration, Math.max(this.from, this.from + this.ctx.currentTime - this.since)) : this.from; }

  async play(): Promise<void> {
    if (this.running) return;
    if (this.from >= this.duration - 0.02) this.from = 0;
    this.ctx ??= new AudioContext({ sampleRate: RATE });
    if (!this.out) { this.out = this.ctx.createGain(); this.out.gain.value = this.options.volume ?? 1; this.out.connect(this.ctx.destination); }
    await this.ctx.resume();
    const mine = ++this.turn, first = this.media.hasAudio ? await this.piece(this.from) : null;
    if (mine !== this.turn) return;
    this.running = true;
    this.since = this.ctx.currentTime + 0.03;
    let loaded = this.from;
    const add = (buffer: AudioBuffer | null) => { if (buffer) { this.schedule(buffer, loaded); loaded += PIECE; } else loaded = Infinity; };
    add(first);
    let busy = false;
    const pump = async () => {
      if (this.time >= this.duration - 0.01) { this.pause(); this.options.onEnd?.(); return; }
      if (busy || loaded >= this.duration || loaded > this.time + AHEAD) return;
      busy = true;
      const next = await this.piece(loaded).catch(() => null);
      busy = false;
      if (mine === this.turn) add(next);
    };
    this.timer = setInterval(() => void pump(), 100);
  }

  pause(): void {
    this.from = this.time;
    this.running = false;
    this.turn++;
    clearInterval(this.timer);
    for (const s of this.sources) { s.onended = null; s.stop(); }
    this.sources.clear();
  }
  seek(time: number): void {
    const again = this.running;
    if (again) this.pause();
    this.from = Math.min(this.duration, Math.max(0, time));
    if (again) void this.play();
  }
  close(): void {
    this.pause();
    void this.ctx?.close();
    this.ctx = this.out = null;
  }

  private async piece(at: number): Promise<AudioBuffer | null> {
    const first = Math.round(at * RATE) * FRAME;
    const res = await fetch(urls.audio(this.media.id), { headers: { Range: `bytes=${first}-${first + PIECE * RATE * FRAME - 1}` } });
    if (res.status === 416) return null;
    if (!res.ok) throw new ApiError(res.status, res.status === 409 ? 'It is still being prepared. Try again in a moment.' : 'The server has no sound for this file.');
    const bytes = await res.arrayBuffer(), n = Math.floor(bytes.byteLength / FRAME), samples = new Int16Array(bytes, 0, 2 * n);
    if (!n || !this.ctx) return null;
    const buffer = this.ctx.createBuffer(2, n, RATE), left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    for (let i = 0; i < n; i++) { left[i] = samples[2 * i] / 32768; right[i] = samples[2 * i + 1] / 32768; }
    return buffer;
  }
  private schedule(buffer: AudioBuffer, at: number): void {
    if (!this.ctx || !this.out) return;
    const source = this.ctx.createBufferSource(), when = this.since + at - this.from, late = Math.max(0, this.ctx.currentTime - when);
    if (late >= buffer.duration) return;
    source.buffer = buffer;
    source.connect(this.out);
    source.onended = () => this.sources.delete(source);
    source.start(when + late, late);
    this.sources.add(source);
  }
}
