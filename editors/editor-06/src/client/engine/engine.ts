// The player: keeps time, asks for the pictures and sound of what comes next, and reacts to changes in the store.
import { compileProject, frameToTime, timeToFrame, type CompiledProject } from '@shared/timing';
import type { Picture } from '@shared/render/index';
import type { MediaItem, Project } from '@shared/types';
import { usedMedia } from '../edit/ops';
import { getProject, useEditor, type EditorState } from '../state/store';
import { ensureFonts, hasFonts } from './fonts';
import { Pictures } from './pictures';
import type { Player, PlayerState } from './player';
import { AutoQuality } from './quality';
import { whenQuiet } from './quiet';
import { Rehearsal } from './rehearsal';
import { Run, type Limits } from './run';
import { Sound, type Levels } from './sound';
import { SoundWatcher } from './sound-project';
import { RATE } from './sound-queue';
import { Stage, type Source } from './stage';
import { followWork, forgetWhole, showWhole, shownProject } from './whole';

/** Speeds at which sound is played. */
const isHearable = (rate: number) => rate >= 0.5 && rate <= 2;

/** Drawn now, on screen one refresh later. */
const SCREEN_DELAY = 16;
/** A picture that is this late stops the clock. */
const STALL = 110;
/** From when on people are told that something is loading. */
const PATIENCE = 160;
/** After this long, a paused frame is shown with whatever there is. */
const LATE = 260;
/** Changes in quicker succession than this are one movement of the mouse. */
const DRAG = 120;
/** Without sound by then, playback begins in silence. */
const NO_SOUND = 900;
/** A font that did not load is asked for again, first soon and then less and less often. */
const FONT_RETRY = { first: 2000, last: 30_000 };

interface Parts { pictures: Pictures; stage: Stage; sound: Sound; /** Resolution while playing, and while something is dragged. */ quality: AutoQuality; dragging: AutoQuality; rehearsal: Rehearsal }
/** Why the picture on screen is not the right one yet. */
interface Due { reason: 'seek' | 'scrub' | 'edit'; since: number; /** Something close to it is already shown. */ standIn: boolean }

export interface EngineStats {
  /** While playing: project frames shown and skipped, and how often it had to wait. */
  shown: number; dropped: number; stalls: number;
  /** Bytes of compressed segments and decoded pictures. */
  segmentBytes: number; pictureBytes: number;
  openFrames: number;
  quality: number;
  mjpeg: boolean;
  /** Playback follows the sound. */
  audible: boolean;
}

export class Engine implements Player {
  #state: PlayerState = { frame: 0, playing: false, rate: 1, loop: false, volume: 1, muted: false, buffering: false, quality: 'auto' };
  #subs = new Set<(s: PlayerState) => void>();
  #parts: Parts | null = null;
  #watcher = new SoundWatcher();
  #cp: CompiledProject | null = null;
  #range: { start: number; end: number } | null = null;
  #run: Run | null = null;
  #due: Due | null = null;
  #fonts: Promise<void> | null = null;
  #fontTimer: ReturnType<typeof setTimeout> | undefined;
  #waiters: (() => void)[] = [];
  #raf = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #restTimer: ReturnType<typeof setTimeout> | undefined;
  #lastEdit = -Infinity;
  #lastDraw = 0;
  /** Screen refreshes while playing. */
  #beats = 0;
  #counts = { shown: 0, dropped: 0, stalls: 0 };

  constructor() {
    useEditor.subscribe((s, before) => this.#onStore(s, before));
  }

  // -------------------------------------------------------------- Player

  get state(): PlayerState { return this.#state; }
  subscribe(fn: (s: PlayerState) => void): () => void { this.#subs.add(fn); return () => { this.#subs.delete(fn); }; }

  seek(frame: number, opts: { scrub?: boolean } = {}): void {
    const to = Math.min(this.#frames, Math.max(0, Math.round(frame) || 0));
    if (opts.scrub && this.#run) this.#stopRun();
    this.#put({ frame: to });
    if (this.#run) { this.#begin(to, this.#run.rate); return; }
    this.#touch(opts.scrub ? 'scrub' : 'seek');
    if (opts.scrub) this.#engine?.sound.scrub(this.#sample(to));
    this.#restSoon(opts.scrub ? DRAG : 60);
  }
  step(frames: number): void {
    this.pause();
    this.seek(this.#state.frame + frames);
  }

  play(rate = 1): void {
    const speed = Math.min(8, Math.max(-8, rate)), { start, end } = this.#limits();
    if (!speed || end <= start) { this.pause(); return; }
    let from = this.#state.frame;
    if (speed > 0 && (from < start || from >= end - 1)) from = start;
    if (speed < 0) {
      if (from > end - 1) from = end - 1;
      else if (from <= start) { if (!this.#state.loop) { this.pause(); return; } from = end - 1; }
    }
    this.#put({ frame: from, playing: true, rate: speed, buffering: false });
    this.#begin(from, speed);
  }
  pause(): void {
    if (this.#state.playing) this.#stopRun();
  }
  toggle(): void { if (this.#state.playing) this.pause(); else this.play(); }

  setRange(range: { start: number; end: number } | null): void {
    this.#range = range && range.end > range.start ? { start: Math.max(0, Math.round(range.start)), end: Math.round(range.end) } : null;
    this.#limitsChanged();
  }
  set(patch: Partial<Pick<PlayerState, 'loop' | 'volume' | 'muted' | 'quality'>>): void {
    const next = { ...patch };
    if (next.volume != null) next.volume = Math.min(1, Math.max(0, next.volume));
    this.#put(next);
    this.#parts?.sound.setVolume(this.#state.muted ? 0 : this.#state.volume);
    if (patch.loop != null) this.#limitsChanged();
    if (patch.quality) this.#touch('edit');
  }

  attach(canvas: HTMLCanvasElement): () => void { return this.#engine?.stage.attach(canvas) ?? (() => {}); }
  showWhole(ids: readonly string[], still?: boolean): void { if (!this.#run && showWhole(ids, still)) this.#touch('edit'); }
  levels(): Levels { return this.#parts?.sound.levels() ?? { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0 }; }
  settled(): Promise<void> {
    if (!this.#due || !this.#cp || !this.#engine) return Promise.resolve();
    return new Promise((done) => this.#waiters.push(done));
  }

  // -------------------------------------------------------------- pictures outside of playback

  /** Draws a frame of any project into a canvas of any size, at once if everything is there. */
  async drawStill(canvas: HTMLCanvasElement | OffscreenCanvas, project: Project, frame: number, own: Record<string, Picture>, isCurrent: () => boolean): Promise<void> {
    const parts = this.#engine, cp = compileProject(project);
    if (!parts) return;
    const n = Math.min(Math.max(0, cp.frames - 1), Math.max(0, Math.round(frame))), { pictures, stage } = parts;
    const needs = pictures.needsAt(cp, n).filter((x) => !own[x.mediaId]), fonts = ensureFonts(project.titles);
    if (fonts || !pictures.areReady(needs)) await Promise.all([fonts, pictures.whenReady(needs)]);
    if (!isCurrent()) return;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D, source = this.#source(cp);
    stage.render(ctx, cp, n, {
      media: (id) => (own[id] ? { id, type: 'image', duration: null, width: own[id].width, height: own[id].height, hasAudio: false, fps: null } : source.media(id)),
      picture: (r) => own[r.mediaId] ?? source.picture(r),
    }, { width: canvas.width, height: canvas.height });
  }
  /** The frame under the playhead in the size of the project. */
  async grab(): Promise<HTMLCanvasElement> {
    const cp = this.#cp;
    if (!cp || !this.#engine) throw new Error('No project is open');
    const canvas = document.createElement('canvas');
    canvas.width = cp.project.width; canvas.height = cp.project.height;
    await this.drawStill(canvas, cp.project, this.#shownFrame(cp), {}, () => true);
    return canvas;
  }

  stats(): EngineStats {
    const p = this.#parts;
    return {
      ...this.#counts, segmentBytes: p?.pictures.segments.bytes ?? 0, pictureBytes: p?.pictures.frames.bytes ?? 0, openFrames: p?.pictures.decoders.openFrames ?? 0,
      quality: p?.quality.level ?? 1, mjpeg: !!p?.pictures.decoders.usesMjpeg, audible: !!this.#run?.audible,
    };
  }

  // -------------------------------------------------------------- state

  #put(patch: Partial<PlayerState>): void {
    const keys = Object.keys(patch) as (keyof PlayerState)[];
    if (keys.every((k) => patch[k] === this.#state[k])) return;
    if ((patch.frame ?? this.#state.frame) !== this.#state.frame || patch.playing) forgetWhole();
    this.#state = { ...this.#state, ...patch };
    for (const fn of [...this.#subs]) fn(this.#state);
  }

  /** Everything that needs a page. null in tests that run without one. */
  get #engine(): Parts | null {
    if (this.#parts || typeof document === 'undefined' || typeof requestAnimationFrame === 'undefined') return this.#parts;
    const pictures = new Pictures(() => this.#wake());
    const stage = new Stage(() => this.#touch('edit'), () => { pictures.reset(); this.#touch('edit'); });
    const sound = new Sound(() => this.#onSound());
    this.#parts = { pictures, stage, sound, quality: new AutoQuality(), dragging: new AutoQuality(), rehearsal: new Rehearsal(stage) };
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => sound.warmUp(), { once: true, capture: true });
    const project = getProject();
    if (project && !this.#cp) this.#onProject(project, null); else this.#tellSound();
    return this.#parts;
  }

  /** Frames of the open project. Asks the store, which may be ahead of its messages. */
  get #frames(): number { const p = getProject(); return p ? compileProject(p).frames : 0; }
  /** The playhead can stand behind the last frame, which is then the one on screen. */
  #shownFrame(cp: CompiledProject): number { return Math.min(this.#state.frame, Math.max(0, cp.frames - 1)); }
  #sample(frame: number): number { return this.#cp ? Math.round((frame / this.#cp.fps) * RATE) : 0; }
  #limits(): Limits {
    const frames = this.#frames, r = this.#range, { loop } = this.#state;
    return r && r.start < frames ? { start: r.start, end: Math.min(frames, r.end), loop } : { start: 0, end: frames, loop };
  }
  #source(cp: CompiledProject, coarse = false): Source {
    const { pictures } = this.#parts!;
    return { media: pictures.lookupFor(cp.project), picture: (r) => pictures.pictureFor(r, cp.project, coarse) };
  }

  // -------------------------------------------------------------- the store

  #onStore(s: EditorState, before: EditorState): void {
    const news = followWork(s, before, !this.#run);
    if (s.project !== before.project) this.#onProject(s.project, before.project); else if (news) this.#touch('edit');
    if (s.media !== before.media) this.#onMedia(s.media, before.media);
    if (s.connected && !before.connected && s.project && !hasFonts(s.project.titles)) this.#loadFonts(s.project);
  }

  #onProject(p: Project | null, before: Project | null): void {
    this.#cp = p && compileProject(p);
    if (!p || !before || !isSameWork(p, before)) {
      this.#range = null;
      if (this.#run) this.#stopRun();
      this.#put({ frame: 0 });
      this.#parts?.quality.reset();
      this.#parts?.dragging.reset();
    } else if (p.fps !== before.fps) {
      const frame = Math.min(this.#frames, timeToFrame(frameToTime(this.#state.frame, before.fps), p.fps));
      this.#range = null;
      this.#put({ frame });
      if (this.#run) this.#begin(frame, this.#run.rate);
    } else {
      this.#put({ frame: Math.min(this.#frames, this.#state.frame) });
      this.#limitsChanged();
    }
    if (p && p.titles !== before?.titles) this.#loadFonts(p);
    this.#tellSound();
    this.#touch('edit');
  }

  #onMedia(now: Record<string, MediaItem>, before: Record<string, MediaItem>): void {
    const p = getProject();
    if (!p || !this.#parts) return;
    const changed = [...usedMedia(p)].filter((id) => now[id] !== before[id] && traits(now[id]) !== traits(before[id]));
    if (changed.length) {
      this.#parts.pictures.refresh(changed.flatMap((id) => now[id] ?? []));
      this.#touch('edit');
    }
    this.#tellSound();
  }

  #tellSound(): void {
    const p = getProject();
    if (!p || !this.#parts) return;
    const news = this.#watcher.changed(p, useEditor.getState().media);
    if (!news) return;
    this.#parts.sound.setProject(news);
    this.#restSoon();
  }

  #loadFonts(p: Project, retry = FONT_RETRY.first): void {
    if (!this.#engine) return;
    clearTimeout(this.#fontTimer);
    const loading = ensureFonts(p.titles);
    this.#fonts = loading;
    void loading?.then(() => {
      if (this.#fonts !== loading) return;
      this.#fonts = null;
      this.#touch('edit');
      if (hasFonts(p.titles)) return;
      this.#fontTimer = setTimeout(() => { const now = getProject(); if (now) this.#loadFonts(now, Math.min(FONT_RETRY.last, retry * 2)); }, retry);
    });
  }

  // -------------------------------------------------------------- playing

  #begin(from: number, rate: number): void {
    const parts = this.#engine, cp = this.#cp;
    if (!parts || !cp) return;
    const limits = this.#limits(), now = performance.now(), coarse = this.#run?.rate === rate && this.#run.coarse;
    const run = new Run(from, rate, cp.fps, limits, isHearable(rate), now);
    run.coarse ||= coarse;
    this.#run = run;
    clearTimeout(this.#restTimer);
    if (run.audible) parts.sound.start({ from: this.#sample(from), rate, ...this.#inSamples(limits) }); else parts.sound.stop();
    this.#focusRun(run, run.frameAt(from));
    this.#wake();
  }

  /** Stops playing; the playhead stays where it is, or goes to `frame`. */
  #stopRun(frame = this.#state.frame): void {
    this.#run = null;
    this.#parts?.sound.stop();
    this.#put({ playing: false, buffering: false, rate: 1, frame });
    this.#touch('seek');
    this.#restSoon();
  }

  #inSamples(l: Limits) { return { start: this.#sample(l.start), end: this.#sample(l.end), loop: l.loop }; }
  #limitsChanged(): void {
    const run = this.#run, limits = this.#limits();
    if (!run || !this.#parts || (limits.start === run.limits.start && limits.end === run.limits.end && limits.loop === run.limits.loop)) return;
    run.setLimits(limits, this.#seconds(run, performance.now()));
    if (run.audible) this.#parts.sound.setBounds(this.#inSamples(limits));
  }
  #seconds(run: Run, now: number): number { return run.audible ? this.#parts!.sound.elapsed(now) : run.clock(now); }

  #advance(run: Run, cp: CompiledProject, parts: Parts, now: number): void {
    const position = run.positionAt(this.#seconds(run, now + SCREEN_DELAY));
    if (run.isOver(position)) { this.#stopRun(run.rate > 0 ? run.limits.end - 1 : run.limits.start); return; }
    const n = run.frameAt(position);
    this.#focusRun(run, n);
    const at = this.#newestReady(run, cp, parts.pictures, n);
    if (at != null && (at !== run.shown || this.#due)) this.#drawRunning(run, cp, parts, at);
    if (run.phase === 'hold') {
      if (this.#canGo(run, cp, parts, n, now)) this.#go(run, parts, now);
      else if (now - run.since > PATIENCE) this.#put({ buffering: true });
    } else if (at === n) run.lateSince = 0;
    else {
      run.lateSince ||= now;
      if (now - run.lateSince > STALL) this.#stall(run, parts, now);
    }
    this.#put({ frame: n });
    if (++this.#beats % 6 === 0) parts.rehearsal.next(cp, run.following(n, 10, this.#pace(run)), parts.pictures.lookupFor(cp.project));
  }
  /** Frames in a third of a second, in the steps in which they are shown. */
  #pace(run: Run): number { return Math.max(1, Math.round((run.fps * Math.abs(run.rate)) / 3 / run.stride)) * run.stride; }

  /** The due frame, or while it is late one of the frames just before it. */
  #newestReady(run: Run, cp: CompiledProject, pictures: Pictures, n: number): number | null {
    const by = run.stride * Math.sign(run.rate);
    for (let i = 0, at = n; i < 4 && at >= run.limits.start && at < run.limits.end; i++, at -= by) {
      if (pictures.areReady(pictures.needsAt(cp, at, run.coarse))) return at;
      if (at === run.shown) return null;
    }
    return null;
  }

  #drawRunning(run: Run, cp: CompiledProject, parts: Parts, n: number): void {
    const begin = performance.now();
    parts.stage.draw(cp, n, this.#source(cp, run.coarse), this.#quality(parts.quality.level));
    const cost = performance.now() - begin, skipped = run.shown < 0 ? 0 : Math.max(0, ((n - run.shown) * Math.sign(run.rate)) / run.stride - 1);
    if (run.phase === 'run') {
      this.#counts.shown++;
      this.#counts.dropped += skipped;
      parts.quality.note(cost, 1000 / Math.min(60, (run.fps * Math.abs(run.rate)) / run.stride), run.lateSince ? 0 : skipped);
    }
    run.shown = n;
    this.#due = null;
    this.#settle();
  }

  #canGo(run: Run, cp: CompiledProject, { pictures, sound }: Parts, n: number, now: number): boolean {
    if (!run.following(n, run.begun ? 10 : 3).every((x) => pictures.areReady(pictures.needsAt(cp, x, run.coarse)))) return false;
    if (!run.audible || sound.ready) return true;
    if (run.begun || sound.usable || now - run.since < NO_SOUND) return false;
    run.leaveSound(0);
    return true;
  }
  #go(run: Run, { sound }: Parts, now: number): void {
    run.phase = 'run';
    run.begun = true;
    run.since = now;
    run.lateSince = 0;
    if (run.audible) sound.go(); else run.startClock(now);
    this.#put({ buffering: false });
  }
  #stall(run: Run, { sound }: Parts, now: number): void {
    if (run.audible) sound.hold(); else run.stopClock(now);
    run.phase = 'hold';
    run.since = now;
    this.#counts.stalls++;
    if (Math.abs(run.rate) > 2) run.coarse = true;
  }

  #onSound(): void {
    const run = this.#run, parts = this.#parts;
    if (run && parts) {
      const { sound } = parts, now = performance.now();
      if (run.audible && run.begun && !sound.usable) {
        run.leaveSound(sound.elapsed(now));
        if (run.phase === 'run') run.startClock(now);
      } else if (run.audible && run.phase === 'run' && sound.starved) this.#stall(run, parts, now);
      else if (!run.audible && sound.usable && isHearable(run.rate)) this.#begin(this.#state.frame, run.rate);
    }
    this.#wake();
  }

  // -------------------------------------------------------------- standing still

  /** The picture on screen is out of date. */
  #touch(reason: Due['reason']): void {
    const now = performance.now(), parts = this.#engine;
    if (!parts) return;
    // While something is awaited, waiting goes on: dragging must not put off the moment when people see that it loads.
    this.#due = { reason, since: this.#due && reason !== 'seek' ? this.#due.since : now, standIn: false };
    if (reason === 'edit') {
      if (now - this.#lastEdit > DRAG) this.#lastDraw = 0;
      this.#lastEdit = now;
    }
    const cp = this.#cp;
    if (cp && !this.#run) this.#focusStill(cp, reason === 'scrub');
    this.#wake();
  }

  #still(cp: CompiledProject, { pictures, stage, sound, dragging }: Parts, now: number): void {
    const due = this.#due;
    if (!due) return;
    const n = this.#shownFrame(cp), needs = pictures.needsAt(cp, n);
    if (pictures.areReady(needs)) {
      const draft = due.reason === 'edit' && now - this.#lastEdit < DRAG && this.#lastDraw > 0, begin = performance.now();
      stage.draw(cp, n, this.#source(cp), { part: draft ? dragging.level : 1, limit: 1, draft });
      if (draft) dragging.note(performance.now() - begin, 16, now - this.#lastDraw > 28 ? 1 : 0);
      this.#lastDraw = now;
      this.#put({ buffering: false });
      // It is drawn once more when the mouse rests, as sharp and exact as it gets.
      if (draft) { this.#wakeIn(DRAG + 20); return; }
      // Titles are drawn again once their fonts are there.
      if (this.#fonts) return;
      this.#due = null;
      sound.prepare();
      this.#settle();
      return;
    }
    const late = now - due.since > LATE;
    if (!due.standIn && (late || due.reason !== 'seek') && pictures.hasStandIns(needs, late)) {
      stage.draw(cp, n, this.#source(cp), { part: 1, limit: 1 });
      due.standIn = true;
    }
    if (late) this.#put({ buffering: true }); else this.#wakeIn(LATE - (now - due.since) + 5);
  }

  #quality(level: number): { part: number; limit: number } {
    const { quality } = this.#state;
    return { part: quality === 'auto' ? level : 1, limit: quality === 'half' ? 0.5 : quality === 'quarter' ? 0.25 : 1 };
  }

  #settle(): void { for (const done of this.#waiters.splice(0)) done(); }

  /** Once the playhead rests, its surroundings and the sound from there on are loaded, so that stepping and playing begin at once. */
  #restSoon(ms = 60): void {
    clearTimeout(this.#restTimer);
    this.#restTimer = setTimeout(() => {
      if (this.#run || !this.#cp) return;
      this.#focusStill(this.#cp, false);
      this.#parts?.sound.cue(this.#sample(this.#state.frame));
      this.#rehearse(this.#cp);
    }, ms);
  }
  /** Looks at the next ten seconds, one new scene in every quiet moment. */
  #rehearse(cp: CompiledProject): void {
    whenQuiet(() => {
      if (this.#run || this.#cp !== cp || !this.#parts) return;
      const { rehearsal, pictures } = this.#parts, from = this.#state.frame, step = Math.max(1, Math.round(cp.fps / 3));
      if (rehearsal.next(cp, Array.from({ length: 30 }, (_, i) => from + i * step), pictures.lookupFor(cp.project))) this.#rehearse(cp);
    });
  }

  // -------------------------------------------------------------- what comes next

  /** Pictures for the next 1.6 s, data for the next 8 s. */
  #focusRun(run: Run, n: number): void {
    const cp = this.#cp, second = run.fps * Math.abs(run.rate);
    if (!cp || !this.#parts) return;
    const frames = run.following(n, Math.ceil((1.6 * second) / run.stride)), jump = Math.max(run.stride, Math.round(second / 2 / run.stride) * run.stride);
    this.#parts.pictures.focus({ cp, frames, later: run.following(n, 16, jump), coarse: run.coarse });
  }
  /** The frames around the playhead for stepping, and what is needed to begin playing. */
  #focusStill(cp: CompiledProject, scrubbing: boolean): void {
    const n = this.#shownFrame(cp), exists = (x: number) => x >= 0 && x < Math.max(1, cp.frames), around = [n], later: number[] = [];
    if (!scrubbing) {
      for (let i = 1; i <= 8; i++) around.push(n + i, n - i);
      for (let i = 9; i <= 16; i++) around.push(n + i);
      for (let i = 1; i <= 8; i++) later.push(n + Math.round((i * cp.fps) / 2));
    }
    this.#parts?.pictures.focus({ cp, frames: around.filter(exists), later: later.filter(exists), coarse: false });
  }

  // -------------------------------------------------------------- the beat

  #wake(): void { if (!this.#raf && this.#parts) this.#raf = requestAnimationFrame((now) => this.#tick(now)); }
  #wakeIn(ms: number): void { clearTimeout(this.#timer); this.#timer = setTimeout(() => this.#wake(), ms); }

  #tick(now: number): void {
    this.#raf = 0;
    const cp = this.#cp, parts = this.#parts;
    if (!parts) return;
    if (!cp) { this.#due = null; this.#settle(); return; }
    if (this.#run) this.#advance(this.#run, cp, parts, now);
    if (this.#run) { this.#wake(); return; }
    this.#still(compileProject(shownProject(cp.project)), parts, now);
  }
}

/** The same project after a change, or its work going on under another id. */
const isSameWork = (a: Project, b: Project): boolean => a.id === b.id || (a.clips === b.clips && a.audio === b.audio && a.titles === b.titles);

/** What the picture of a file depends on. */
const traits = (m: MediaItem | undefined): string => (m ? [m.type, m.duration, m.previewFps, m.width, m.height, m.alpha, m.derived.video].join() : '');
