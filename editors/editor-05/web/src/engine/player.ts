import { RATE } from '../../../shared/audio/dsp.ts';
import type { MediaItem, Project } from '../../../shared/model/types.ts';
import type { LayerBox, RenderOptions } from '../../../shared/render/compositor.ts';
import { exactFps, roundTime } from '../../../shared/timeline/time.ts';
import { projectDuration } from '../../../shared/timeline/compile.ts';
import { Signal, Store } from '../lib/store.ts';
import { clamp } from '../lib/util.ts';
import { clockTime, pictureTime, wallNow, type Clock, type FromPicture, type Quality, type Scene, type Tiles, type ToPicture, type ToSound } from './protocol.ts';
import { Speaker } from './speaker.ts';

/** Plays the project: tells both workers what to do, and knows what time it is. */

export interface Transport {
  playing: boolean;
  rate: number;
  /** Playing was asked for, but pictures or sound are still on their way. */
  waiting: boolean;
  ready: boolean;
  volume: number;
  muted: boolean;
  quality: Quality;
  problem: string;
  renderer: string;
  decoder: string;
  /** 0 is full quality. Higher when the computer cannot keep up. */
  level: number;
}

export interface Shown { frame: number; boxes: LayerBox[]; exact: boolean }

const stored = (): Partial<Transport> => {
  try {
    const { volume, muted, quality } = JSON.parse(localStorage.getItem('kerf:sound') ?? '{}') as Partial<Transport>;
    return { ...(typeof volume === 'number' ? { volume: clamp(volume, 0, 1) } : {}), ...(typeof muted === 'boolean' ? { muted } : {}), ...(quality ? { quality } : {}) };
  } catch { return {}; }
};

export class Player {
  readonly state = new Store<Transport>({
    playing: false, rate: 1, waiting: false, ready: false, volume: 1, muted: false, quality: 'auto', problem: '', renderer: '', decoder: '', level: 0, ...stored(),
  });
  /** Where the playhead is, in seconds. Changes with every picture while playing. */
  readonly playhead = new Signal(0);
  /** Where the viewer looks, if that is not the playhead. */
  readonly glance = new Signal<number | null>(null);
  readonly shown = new Signal<Shown>({ frame: 0, boxes: [], exact: false });
  readonly canvasSlot = document.createElement('div');
  /** Holds the pictures of all cameras, see `setTiles`. */
  readonly tilesSlot = document.createElement('div');

  private picture: Worker | null = null;
  private speaker: Speaker;
  private sound: Worker;
  private project: Project | null = null;
  private media: MediaItem[] = [];
  private options: RenderOptions = {};
  private motions = new Map<string, Extract<ToPicture, { type: 'motion' }>>();
  private view = { width: 640, height: 360 };
  private tiles: Tiles | null = null;
  private clock: Clock = { playing: false, rate: 1, at: 0, wall: 0 };
  private turn = 0;
  private run = 0;
  private runStart = 0;
  private primed: { at: number; done: () => void } | null = null;
  private range: { from: number; to: number } | null = null;
  private loop = false;
  private length = 0;
  private fps = 30;
  private frameRequest = 0;
  private remixTimer = 0;
  private syncTimer = 0;
  private nearTimer = 0;
  private lastSync = 0;
  private lastTrouble = 0;
  private serial = 0;
  private scenes = new Map<number, (image: ImageBitmap | null) => void>();
  private stills = new Map<number, (blob: Blob | null) => void>();
  private restarts = 0;

  constructor() {
    this.sound = new Worker(new URL('./sound.worker.ts', import.meta.url), { type: 'module' });
    this.speaker = new Speaker(this.sound);
    this.speaker.setVolume(this.gain);
    this.speaker.trouble = () => this.soundAgain();
    this.canvasSlot.className = 'screen';
    this.tilesSlot.className = 'wall';
    this.openPicture();
    this.state.subscribe(() => {
      const { volume, muted, quality } = this.state.get();
      try { localStorage.setItem('kerf:sound', JSON.stringify({ volume, muted, quality })); } catch { /* private window */ }
    });
  }

  // ---- the two workers -----------------------------------------------------------------

  private openPicture(): void {
    this.picture?.terminate();
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    this.canvasSlot.replaceChildren(canvas);
    const small = document.createElement('canvas');
    this.tilesSlot.replaceChildren(small);
    if (!canvas.transferControlToOffscreen) {
      this.state.set({ problem: 'This browser is too old for the preview. Please use a current Chrome, Edge, Firefox or Safari.' });
      return;
    }
    const screen = canvas.transferControlToOffscreen();
    const tiles = small.transferControlToOffscreen();
    const worker = new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' });
    this.picture = worker;
    worker.onmessage = (event: MessageEvent<FromPicture>) => this.receive(event.data);
    worker.onerror = (event) => this.state.set({ problem: event.message || 'The preview stopped working.' });
    worker.postMessage({ type: 'start', canvas: screen, tiles } satisfies ToPicture, [screen, tiles]);
    this.draw({ type: 'media', media: this.media });
    if (this.project) this.draw({ type: 'project', project: this.project });
    this.draw({ type: 'view', ...this.view, quality: this.state.get().quality });
    this.draw({ type: 'options', options: this.options });
    this.draw({ type: 'tiles', tiles: this.tiles });
    for (const message of this.motions.values()) this.draw(message);
    this.draw({ type: 'clock', clock: this.clock });
  }

  private draw(message: ToPicture): void {
    this.picture?.postMessage(message);
  }

  private hear(message: ToSound): void {
    this.sound.postMessage(message);
  }

  private receive(message: FromPicture): void {
    switch (message.type) {
      case 'ready': this.state.set({ ready: true, problem: '', renderer: message.renderer, decoder: message.decoder }); break;
      case 'shown': this.shown.emit(message); break;
      case 'primed':
        if (this.primed && Math.abs(this.primed.at - message.at) < 1e-6) this.primed.done();
        break;
      case 'stalled':
        // The pictures are not there yet. Sound and clock wait for them.
        if (message.stalled && this.clock.playing) void this.start(clockTime(this.clock), this.clock.rate, 'safe');
        break;
      case 'scene':
        this.scenes.get(message.id)?.(message.image);
        this.scenes.delete(message.id);
        break;
      case 'still':
        this.stills.get(message.id)?.(message.blob);
        this.stills.delete(message.id);
        break;
      case 'stats': this.state.set({ level: message.level }); break;
      case 'lost':
        // The graphics driver was restarted. A new worker takes over.
        if (this.restarts++ < 5) setTimeout(() => this.openPicture(), 300);
        break;
      case 'failed': this.state.set({ problem: message.message }); break;
    }
  }

  // ---- what is played ----------------------------------------------------------------------

  setMedia(media: MediaItem[]): void {
    this.media = media;
    this.draw({ type: 'media', media });
    this.hear({ type: 'media', media });
  }

  setProject(project: Project): void {
    const before = this.project;
    if (before === project) return;
    this.project = project;
    this.fps = exactFps(project.fps);
    this.length = projectDuration(project);
    this.draw({ type: 'project', project });
    this.hear({ type: 'project', project });
    const audible = !before || before.clips !== project.clips || before.audio !== project.audio || before.overlays !== project.overlays || before.tracks !== project.tracks || before.master !== project.master;
    if (this.clock.playing) {
      if (audible) this.remixSoon();
    } else {
      if (this.playhead.value > this.length) this.seek(this.length);
      this.nearSoon();
    }
  }

  setView(width: number, height: number): void {
    if (this.view.width === width && this.view.height === height) return;
    this.view = { width, height };
    this.draw({ type: 'view', width, height, quality: this.state.get().quality });
  }

  /** Shows all cameras of the scene at the playhead in `tilesSlot`, or stops that. */
  setTiles(tiles: Tiles | null): void {
    if (JSON.stringify(tiles) === JSON.stringify(this.tiles)) return;
    this.tiles = tiles;
    this.draw({ type: 'tiles', tiles });
  }

  setQuality(quality: Quality): void {
    this.state.set({ quality });
    this.draw({ type: 'view', ...this.view, quality });
  }

  setOptions(options: RenderOptions): void {
    if (JSON.stringify(options) === JSON.stringify(this.options)) return;
    this.options = options;
    this.draw({ type: 'options', options });
  }

  setMotion(id: string, piece: number, data: Float32Array): void {
    const message = { type: 'motion' as const, id, piece, data };
    this.motions.set(`${id}/${piece}`, message);
    this.draw(message);
  }

  setLoop(loop: boolean, range: { from: number; to: number } | null): void {
    this.loop = loop;
    this.range = range;
  }

  private get gain(): number {
    const { volume, muted } = this.state.get();
    // Loudness is felt in steps, not in a straight line.
    return muted ? 0 : volume ** 2;
  }

  setVolume(volume: number, muted = false): void {
    this.state.set({ volume: clamp(volume, 0, 1), muted });
    this.speaker.setVolume(this.gain);
  }

  levels = () => this.speaker.levels();
  get audioContext(): AudioContext | null { return this.speaker.context; }
  wake = (): Promise<boolean> => this.speaker.wake();

  get duration(): number {
    return this.length;
  }

  get time(): number {
    return this.clock.playing ? clamp(clockTime(this.clock), 0, this.length) : this.playhead.value;
  }

  private grid(time: number): number {
    return roundTime(Math.floor(clamp(time, 0, this.length) * this.fps + 1e-3) / this.fps);
  }

  // ---- playing --------------------------------------------------------------------------------

  toggle(): void {
    if (this.state.get().playing) this.pause();
    else void this.play();
  }

  async play(rate = 1): Promise<void> {
    if (this.length <= 0) return;
    this.glance.emit(null);
    let from = this.time;
    const end = this.loop && this.range ? this.range.to : this.length;
    if (rate > 0 && from >= end - 1.5 / this.fps) from = this.loop && this.range ? this.range.from : 0;
    if (rate < 0 && from <= 0.5 / this.fps) return;
    await this.start(from, rate);
  }

  private async start(time: number, rate: number, start: 'soon' | 'safe' = 'soon'): Promise<void> {
    const turn = ++this.turn;
    const at = this.grid(time);
    this.speaker.stop();
    clearInterval(this.syncTimer);
    this.playhead.emit(at);
    this.state.set({ playing: true, rate });
    const notice = window.setTimeout(() => { if (this.turn === turn) this.state.set({ waiting: true }); }, 250);
    const pictures = new Promise<void>((done) => { this.primed = { at, done }; });
    this.setClock({ playing: false, rate, at, wall: wallNow(), start });
    const limit = new Promise<void>((resolve) => setTimeout(resolve, start === 'safe' ? 12000 : 4000));
    let run = 0;
    let sound = Promise.resolve();
    if (rate > 0 && (await this.speaker.wake()) && this.turn === turn) {
      const prepared = this.speaker.prepare(at * RATE, rate);
      run = prepared.id;
      sound = prepared.first;
    }
    await Promise.race([Promise.all([pictures, sound]), limit]);
    clearTimeout(notice);
    if (this.turn !== turn) return;
    this.primed = null;
    this.state.set({ waiting: false });
    this.run = run;
    this.runStart = at;
    const wall = run ? this.speaker.begin(run, 0.05) : wallNow() + 30;
    this.setClock({ playing: true, rate, at, wall });
    if (run) this.syncTimer = window.setInterval(() => this.sync(), 400);
    this.follow();
  }

  /** Goes on with a new connection to the sound device. If that fails as well, the picture plays on without sound. */
  private soundAgain(): void {
    const now = wallNow();
    const again = now - this.lastTrouble < 5000;
    this.lastTrouble = now;
    if (this.state.get().playing && !again) void this.start(this.time, this.state.get().rate);
  }

  /** The sound card runs a little faster or slower than the computer's clock. */
  private sync(): void {
    const { clock } = this;
    if (!clock.playing || !this.speaker.running) return;
    const t0 = this.speaker.timeOf(this.run, 0);
    if (t0 === null) return;
    const wall = this.speaker.wallOf(t0);
    // `at` is reached when the run has played for (at - runStart) / rate seconds.
    const wanted = wall + ((clock.at - this.runStart) / clock.rate) * 1000;
    const off = wanted - clock.wall;
    const twice = Math.abs(off) > 10 && Math.abs(this.lastSync) > 10 && Math.sign(off) === Math.sign(this.lastSync);
    this.lastSync = off;
    if (twice || Math.abs(off) > 150) {
      this.lastSync = 0;
      this.setClock({ ...clock, wall: Math.abs(off) > 150 ? wanted : clock.wall + off * 0.6 });
    }
  }

  private setClock(clock: Clock): void {
    this.clock = clock;
    this.draw({ type: 'clock', clock });
  }

  private follow(): void {
    cancelAnimationFrame(this.frameRequest);
    const step = () => {
      const { clock } = this;
      if (!clock.playing) return;
      const time = clockTime(clock);
      const looping = this.loop && clock.rate > 0;
      const end = looping && this.range ? this.range.to : this.length;
      if (clock.rate > 0 ? time >= end : time <= 0) {
        if (looping) { void this.start(this.range?.from ?? 0, clock.rate); return; }
        this.pause();
        this.seek(clock.rate > 0 ? this.length : 0);
        return;
      }
      this.playhead.emit(clamp(time, 0, this.length));
      this.frameRequest = requestAnimationFrame(step);
    };
    this.frameRequest = requestAnimationFrame(step);
  }

  pause(): void {
    if (!this.state.get().playing) return;
    // Stops at the picture that is seen, not one before it.
    const at = this.grid(pictureTime(this.clock));
    this.turn++;
    this.speaker.stop();
    clearInterval(this.syncTimer);
    cancelAnimationFrame(this.frameRequest);
    this.state.set({ playing: false, waiting: false, rate: 1 });
    this.setClock({ playing: false, rate: 1, at, wall: wallNow() });
    this.playhead.emit(at);
    this.nearSoon();
  }

  /** Moves the playhead. While playing it goes on from there. */
  seek(time: number, peek = false): void {
    const at = this.grid(time);
    this.glance.emit(null);
    if (this.state.get().playing) {
      void this.start(at, this.state.get().rate);
      return;
    }
    if (at === this.playhead.value && this.clock.at === at) return;
    this.playhead.emit(at);
    this.setClock({ playing: false, rate: 1, at, wall: wallNow() });
    if (peek) this.speaker.peek(at * RATE);
    this.nearSoon();
  }

  step(frames: number): void {
    if (this.state.get().playing) this.pause();
    this.seek((Math.round(this.playhead.value * this.fps) + frames) / this.fps + 1e-4, true);
  }

  /** Shows another moment without moving the playhead. */
  look(time: number | null, peek = false): void {
    if (this.state.get().playing) return;
    const at = time === null ? null : this.grid(time);
    if (at === this.glance.value) return;
    this.glance.emit(at);
    this.setClock({ playing: false, rate: 1, at: at ?? this.playhead.value, wall: wallNow() });
    if (at !== null && peek) this.speaker.peek(at * RATE);
  }

  /** J, K and L: each press makes it faster. */
  shuttle(direction: 1 | -1): void {
    const { playing, rate } = this.state.get();
    const steps = [1, 2, 4, 8];
    if (!playing || Math.sign(rate) !== direction) { void this.play(direction); return; }
    const next = steps[Math.min(steps.length - 1, steps.indexOf(Math.abs(rate)) + 1)] * direction;
    if (next !== rate) void this.start(this.time, next);
  }

  private nearSoon(): void {
    clearTimeout(this.nearTimer);
    this.nearTimer = window.setTimeout(() => { if (!this.clock.playing) this.speaker.near(this.playhead.value * RATE); }, 120);
  }

  /** The project changed while it plays: the new mix takes over a moment later. */
  private remixSoon(): void {
    if (this.remixTimer) return;
    this.remixTimer = window.setTimeout(() => { this.remixTimer = 0; void this.remix(0.16); }, 60);
  }

  private async remix(lead: number): Promise<void> {
    const { clock, turn, run, runStart } = this;
    if (!clock.playing || clock.rate <= 0 || !run) return;
    const t0 = this.speaker.timeOf(run, 0);
    if (t0 === null) return;
    const at = this.speaker.now + lead;
    const from = runStart + (at - t0) * clock.rate;
    if (from >= this.length) return;
    const next = this.speaker.prepare(from * RATE, clock.rate);
    await next.first;
    if (this.turn !== turn || this.run !== run) { this.speaker.cancel(next.id); return; }
    if (this.speaker.swap(next.id, run, at)) {
      this.run = next.id;
      this.runStart = from;
    } else {
      this.speaker.cancel(next.id);
      if (lead < 2) void this.remix(lead * 2.2);
    }
  }

  // ---- pictures for other parts of the editor ----------------------------------------------------

  /** Draws a small scene for a panel. Returns a function that gives up waiting. */
  scene(scene: Scene, done: (image: ImageBitmap | null) => void): () => void {
    const id = ++this.serial;
    this.scenes.set(id, done);
    this.draw({ type: 'scene', id, scene });
    return () => {
      if (this.scenes.delete(id)) this.draw({ type: 'drop', id });
    };
  }

  still(time: number, height: number, mime: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<Blob | null> {
    const id = ++this.serial;
    return new Promise((resolve) => {
      this.stills.set(id, resolve);
      this.draw({ type: 'still', id, time, height, mime });
      setTimeout(() => { if (this.stills.delete(id)) resolve(null); }, 15000);
    });
  }

  loadFont(font: string | undefined, text: string): void {
    this.draw({ type: 'font', font, text });
  }
}
