// All pictures the compositor asks for: knows what a project frame needs, gets it ready ahead of time and hands it over.
import type { Picture } from '@shared/render/index';
import { previewSize } from '@shared/segments';
import { frameRequests, sceneAt, type CompiledProject, type FrameRequest, type MediaLookup } from '@shared/timing';
import type { MediaItem } from '@shared/types';
import { getMedia } from '../state/store';
import { Decoders, frameKey, type FrameWant } from './decoders';
import { FrameStore } from './frame-store';
import { placeholder } from './placeholder';
import { SegmentStore, type SegmentRef } from './segment-store';
import { imageStore, posterStore } from './still-store';
import { previewFrame, videoInfo } from './video-info';

export interface Need { mediaId: string; type: 'video' | 'image'; frame: number }

export interface Focus {
  cp: CompiledProject;
  /** Project frames whose pictures should be ready, most urgent first. */
  frames: number[];
  /** Later frames, for which only the compressed data is fetched. */
  later: number[];
  /** Key frames are enough. */
  coarse: boolean;
}

/** Decoded pictures prepared ahead, in bytes. Less than FrameStore keeps, so there is room for what was just shown. */
const AHEAD = 175 * 1024 * 1024;

export class Pictures {
  readonly frames = new FrameStore();
  readonly segments = new SegmentStore(() => this.#poke());
  readonly decoders = new Decoders({
    segments: this.segments,
    isWanted: (key) => this.#wanted.has(key),
    store: (w, image) => { this.frames.add(w.mediaId, w.frame, image); this.#wanted.delete(frameKey(w)); },
    changed: () => this.#poke(),
  });
  readonly images = imageStore(() => this.#poke());
  readonly posters = posterStore(() => this.#poke());

  #focus: Focus | null = null;
  #wants: FrameWant[] = [];
  /** Frames that are wanted and not there yet. */
  #wanted = new Set<string>();
  #later: SegmentRef[] = [];
  #imageWants: string[] = [];
  /** Pictures somebody waits for outside of playback. */
  #errands = new Set<{ needs: Need[]; done: () => void }>();
  /** Needs that were worked out, by project and frame. */
  #known = new WeakMap<CompiledProject, Map<string, Need[]>>();
  #poked = false;

  constructor(private readonly arrived: () => void) {}

  /** Media as the compositor sees it. A file that is gone counts as a picture, so that a placeholder is drawn for it. */
  lookupFor(project: { width: number; height: number }): MediaLookup {
    return (id) => getMedia(id) ?? { id, type: 'image', duration: null, width: project.width, height: project.height, hasAudio: false, fps: null };
  }

  /** The pictures of project frame `n`. */
  needsAt(cp: CompiledProject, n: number, coarse = false): Need[] {
    let known = this.#known.get(cp);
    if (!known || known.size > 4000) this.#known.set(cp, (known = new Map()));
    const key = `${n}${coarse ? ' coarse' : ''}`;
    let needs = known.get(key);
    if (!needs) {
      const media = this.lookupFor(cp.project);
      needs = frameRequests(sceneAt(cp, n, media), media).flatMap((r) => this.#needOf(r, coarse) ?? []);
      known.set(key, needs);
    }
    return needs;
  }

  #needOf(r: FrameRequest, coarse: boolean): Need | null {
    const media = getMedia(r.mediaId);
    if (!media) return null;
    const v = videoInfo(media);
    return v ? { mediaId: v.id, type: 'video', frame: previewFrame(v, r.sourceTime, coarse) } : { mediaId: r.mediaId, type: 'image', frame: 0 };
  }

  /** There, or never to come. */
  isReady(n: Need): boolean {
    return n.type === 'image' ? this.images.has(n.mediaId) || this.images.isLost(n.mediaId) : this.frames.has(n.mediaId, n.frame) || this.#isLost(n);
  }
  areReady(needs: Need[]): boolean { return needs.every((n) => this.isReady(n)); }

  #isLost(n: FrameWant): boolean {
    if (this.decoders.isLost(n)) return true;
    const media = getMedia(n.mediaId), v = media && videoInfo(media);
    return !v || this.segments.isLost(this.decoders.segmentFor(v, n.frame));
  }

  /** Something can be shown for every picture that is missing. `late`: also the poster of the file. */
  hasStandIns(needs: Need[], late: boolean): boolean {
    const missing = needs.filter((n) => !this.isReady(n) && !(n.type === 'video' && this.#nearby(n)));
    if (late && missing.length) this.posters.want(missing.map((n) => n.mediaId));
    return missing.every((n) => late && (this.posters.has(n.mediaId) || this.posters.isLost(n.mediaId)));
  }
  #nearby(n: FrameWant): Picture | undefined {
    const media = getMedia(n.mediaId), v = media && videoInfo(media);
    return v ? this.frames.nearest(n.mediaId, n.frame, 2 * v.previewFps) : undefined;
  }

  /** For the compositor. Only a frame that is not ready gives something else than the exact picture. */
  pictureFor(r: FrameRequest, project: { width: number; height: number }, coarse: boolean): Picture | null {
    const media = getMedia(r.mediaId), need = this.#needOf(r, coarse);
    if (!media || !need) return placeholder('This file is missing', 'Import it again, or delete the clip', project);
    const exact = need.type === 'image' ? this.images.get(need.mediaId) : this.frames.get(need.mediaId, need.frame);
    if (exact) return exact;
    if (this.isReady(need)) return broken(media, project);
    return (need.type === 'video' ? this.#nearby(need) : undefined) ?? this.posters.get(need.mediaId) ?? null;
  }

  // -------------------------------------------------------------- getting ready

  /** Says what will be needed. Replaces what was said before. */
  focus(f: Focus): void {
    this.#focus = f;
    this.#plan();
    this.pump();
  }

  /** Files changed: what they consist of, or whether they can be read. */
  refresh(changed: MediaItem[]): void {
    this.#known = new WeakMap();
    for (const { id } of changed) { this.segments.forgive(id); this.decoders.forgive(id); this.images.forgive(id); this.posters.forgive(id); }
  }

  /** The graphics driver was restarted and took all bitmaps with it. */
  reset(): void { this.frames.clear(); this.images.clear(); this.posters.clear(); if (this.#focus) this.focus(this.#focus); }

  /** Gets pictures ready without disturbing playback. */
  whenReady(needs: Need[]): Promise<void> {
    if (this.areReady(needs)) return Promise.resolve();
    return new Promise((done) => {
      this.#errands.add({ needs, done });
      this.#plan();
      this.pump();
    });
  }

  #plan(): void {
    const f = this.#focus, wants = new Map<string, FrameWant>(), later: SegmentRef[] = [], images = new Set<string>();
    let bytes = 0;
    const add = (n: Need, limited: boolean) => {
      if (n.type === 'image') { images.add(n.mediaId); return; }
      const key = frameKey(n);
      if (wants.has(key)) return;
      // Undo brings clips back a moment before their deleted files.
      const media = getMedia(n.mediaId), v = media && videoInfo(media);
      if (!v) return;
      if (limited && bytes >= AHEAD) { later.push(this.decoders.segmentFor(v, n.frame)); return; }
      const size = previewSize(media.width!, media.height!, this.decoders.usesMjpeg ? 'mjpeg' : 'h264');
      bytes += size.width * size.height * 4;
      wants.set(key, n);
    };
    if (f) {
      for (const n of f.frames) for (const need of this.needsAt(f.cp, n, f.coarse)) add(need, true);
    }
    for (const e of this.#errands) for (const need of e.needs) add(need, false);
    if (f) {
      for (const n of f.later) for (const need of this.needsAt(f.cp, n, f.coarse)) {
        const m = getMedia(need.mediaId), video = m && videoInfo(m);
        if (need.type === 'image') images.add(need.mediaId);
        else if (video) later.push(this.decoders.segmentFor(video, need.frame));
      }
    }
    this.#wants = [...wants.values()];
    this.#later = later;
    this.#imageWants = [...images];
    // Used last to first, so the most urgent ones are the last to be thrown away.
    for (const w of this.#wants.toReversed()) this.frames.get(w.mediaId, w.frame);
  }

  /** Loads and decodes whatever is missing. */
  pump(): void {
    const missing = this.#wants.filter((w) => !this.frames.has(w.mediaId, w.frame) && getMedia(w.mediaId));
    this.#wanted = new Set(missing.map(frameKey));
    const refs = missing.map((w) => this.decoders.segmentFor(videoInfo(getMedia(w.mediaId)!)!, w.frame));
    this.segments.want([...refs, ...this.#later]);
    this.images.want(this.#imageWants);
    this.decoders.pump(missing);
  }

  /** News often comes in groups. */
  #poke(): void {
    if (this.#poked) return;
    this.#poked = true;
    queueMicrotask(() => {
      this.#poked = false;
      for (const e of this.#errands) if (this.areReady(e.needs)) { this.#errands.delete(e); e.done(); }
      this.pump();
      this.arrived();
    });
  }
}

function broken(media: MediaItem, project: { width: number; height: number }): Picture {
  const size = media.width && media.height ? { width: media.width, height: media.height } : project;
  return placeholder(media.name, 'This part of the file cannot be read', size);
}
