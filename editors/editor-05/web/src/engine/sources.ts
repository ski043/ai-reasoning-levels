import type { MediaItem, ProxyInfo } from '../../../shared/model/types.ts';
import type { Tex } from '../../../shared/gpu/types.ts';
import type { WebGlGpu } from '../../../shared/gpu/webgl.ts';
import { gridFps, type Shot } from '../../../shared/render/plan.ts';
import { COPY } from '../../../shared/render/shaders/core.ts';
import { UNSTACK } from '../../../shared/render/shaders/video.ts';
import { Cursor, useSoftware } from './cursor.ts';
import { pieceKey, Pieces, type Tier } from './pieces.ts';
import { Singles } from './singles.ts';

/**
 * Keeps the pictures of all files ready on the GPU: videos are decoded a little
 * ahead of the playhead, images are loaded once. Old pictures make room.
 */

interface Slot {
  source: string;
  index: number;
  tex: Tex;
  bytes: number;
  used: number;
  /** Extra time in memory for pictures that would take long to get again. */
  worth: number;
}

interface Still {
  tex: Tex | null;
  loading: boolean;
  retry: number;
  bytes: number;
  used: number;
}

/** A picture in the size of its file. Without a picture and `abort`, it could not be loaded. */
interface Full {
  tex: Tex | null;
  abort: AbortController | null;
  bytes: number;
  used: number;
}

interface Run {
  id: string;
  source: string;
  media: MediaItem;
  proxy: ProxyInfo;
  missing: number[];
}

/** What the viewer is doing while pictures are prepared. */
interface Situation {
  playing?: boolean;
  /** It is about to play from here. */
  starting?: boolean;
  /** For something else than the viewer. This does not get in the way of what the viewer shows. */
  aside?: boolean;
  /** Seconds of the project the playhead was dragged over in the last moments. */
  moved?: number;
  /** Pictures of other cameras that are shown next to the viewer. They come after everything else. */
  beside?: readonly (readonly Shot[])[];
}

/** Seconds between two complete pictures in a preview copy. All others need the ones before them. */
const COMPLETE = 0.5;
/** Pictures that can be decoded in the moments `moved` is measured over. */
const MOST_PASSED = 75;

/** True if the playhead is dragged over a video so quickly that it is not worth making anything for the places it passes. */
export const isPassing = (moved: number): boolean => moved >= COMPLETE;

/** Decoders, and how many there are at most if other cameras are shown as well. */
const MOST_CURSORS = 6;
const EVEN_MORE_CURSORS = 12;
/** Pictures given to one decoder in advance. */
const MOST_WAITING = 10;
const SHEETS = 6;
/** A clip lacks details once it is shown this much larger than its picture. */
const COARSE = 1.15;

const pictureOf = (proxy: ProxyInfo, frame: number): number => Math.min(proxy.frames - 1, Math.floor(frame / proxy.step));

export class Sources {
  /** Tier used while everything runs well, `jpeg` where videos cannot be decoded. */
  best: Tier = 'hi';
  private gpu: WebGlGpu;
  private changed: () => void;
  private budget: number;
  private tier: Tier = 'hi';
  private pieces: Pieces;
  private singles: Singles;
  private cursors: Cursor[] = [];
  private slots = new Map<string, Map<number, Slot>>();
  private stacked = new Map<string, boolean>();
  private spare = new Map<string, Tex[]>();
  private stills = new Map<string, Still>();
  private sheets = new Map<string, Still>();
  private full = new Map<string, Full>();
  private samples = new Map<string, Tex>();
  private shown = new Map<string, Slot>();
  private decoding = new Set<string>();
  private tries = new Map<string, number>();
  private wanted = new Set<string>();
  private keepAll = true;
  private mostCursors = MOST_CURSORS;
  private moved = 0;
  private bytes = 0;
  private clock = 0;
  private failures = 0;

  /** False if a stand-in was used since this was last set to true. */
  exact = true;
  /** True if a picture in full size arrived since this was last set to false. */
  sharper = false;
  /** Number of the source picture that `get` delivered last. A stand-in may show another moment. */
  given = 0;

  constructor(gpu: WebGlGpu, budget: number, changed: () => void) {
    this.gpu = gpu;
    this.budget = budget;
    this.changed = changed;
    this.pieces = new Pieces(changed);
    this.singles = new Singles((source, index, image) => this.arrive(source, index, image, 3600), changed);
  }

  // ---- asking for pictures ---------------------------------------------------

  /** Prepares pictures. `near` is sorted by when they are shown, `far` only gets loaded. */
  prepare(near: readonly (readonly Shot[])[], far: readonly Shot[], tier: Tier, { playing = false, starting = false, aside = false, moved = 0, beside = [] }: Situation = {}): void {
    this.clock++;
    this.tier = this.best === 'jpeg' ? 'jpeg' : tier;
    this.keepAll = !playing;
    const passing = isPassing(moved);
    const alone = !aside && !playing && !starting && !passing;
    if (!alone && !aside) this.singles.stop();
    if (!aside) {
      this.moved = moved;
      this.wanted.clear();
    }
    const runs = new Map<string, Run>();
    const keys = new Set<string>();
    const plan = (shot: Shot, other: boolean): void => {
      const { media, item } = shot.clip;
      if (media.type === 'image') { this.still(media); return; }
      const proxy = media.details?.proxy;
      if (!proxy) return;
      const source = `${media.id}/${this.tier}`;
      let index = pictureOf(proxy, shot.frame);
      // When there are too many pictures to decode them all, the complete ones are shown.
      if ((moved / COMPLETE) * proxy.gop > MOST_PASSED) index -= index % proxy.gop;
      const id = `${source}:${index}`;
      // The camera that is shown is decoded already.
      if (other && this.wanted.has(id)) return;
      let run = runs.get(item.id);
      if (!run) runs.set(item.id, (run = { id: item.id, source, media, proxy, missing: [] }));
      this.wanted.add(id);
      const slot = this.slots.get(source)?.get(index);
      if (slot) slot.used = this.clock;
      else if ((this.tries.get(id) ?? 0) < 5) {
        keys.add(pieceKey(media.id, this.tier, Math.floor(index / proxy.segmentFrames)));
        if (!run.missing.includes(index)) run.missing.push(index);
      }
    };
    for (const shots of near) for (const shot of shots) plan(shot, false);
    const main = runs.size;
    for (const shots of beside) for (const shot of shots) plan(shot, true);
    this.mostCursors = Math.min(EVEN_MORE_CURSORS, Math.max(MOST_CURSORS, runs.size + 2));
    for (const { clip: { media }, frame } of far) {
      const proxy = media.details?.proxy;
      if (media.type === 'image') this.still(media);
      else if (proxy) keys.add(pieceKey(media.id, this.tier, Math.floor(pictureOf(proxy, frame) / proxy.segmentFrames)));
    }
    if (alone && this.jumped(near[0] ?? [])) this.pieces.hold(keys);
    else this.pieces.want([...keys], { aside, ready: passing, extra: runs.size - main });

    const taken = new Set<Cursor>(aside ? this.cursors.filter((c) => c.used === this.clock - 1) : []);
    for (const run of runs.values()) {
      this.stacked.set(run.source, run.proxy.stackedAlpha);
      if (this.tier === 'jpeg') this.decodeStills(run);
      else if (run.missing.length > 0) this.feed(run, taken);
      else {
        // It will go on in a moment, so its decoder stays where it is.
        const own = this.cursors.find((c) => c.run === run.id && c.source === run.source);
        if (own) { taken.add(own); own.used = this.clock; }
      }
    }
  }

  /**
   * After a jump to a place that was never shown, the exact picture is fetched on its own. The
   * pieces follow when it is there, or when it takes too long.
   */
  private jumped(shots: readonly Shot[]): boolean {
    let wait = false;
    for (const { clip: { media }, frame } of shots) {
      const proxy = media.details?.proxy;
      if (!proxy || media.type === 'image') continue;
      const index = pictureOf(proxy, frame);
      const source = `${media.id}/${this.tier}`;
      if (this.slots.get(source)?.has(index) || this.unit(media, proxy, index)) continue;
      this.stacked.set(source, proxy.stackedAlpha);
      if (this.singles.ask(media, this.tier, index, Math.floor(index / proxy.segmentFrames))) wait = true;
    }
    return wait;
  }

  /** The compressed picture, if it was loaded already. */
  private unit(media: MediaItem, proxy: ProxyInfo, index: number): Uint8Array<ArrayBuffer> | undefined {
    const number = Math.floor(index / proxy.segmentFrames);
    return this.pieces.get(media, this.tier, number)?.units[index - number * proxy.segmentFrames];
  }

  private feed(run: Run, taken: Set<Cursor>): void {
    const { source, missing, proxy: { gop, segmentFrames, stackedAlpha } } = run;
    const cursor = this.cursorFor(run, taken);
    if (!cursor) return;
    taken.add(cursor);
    cursor.used = this.clock;
    cursor.run = run.id;
    if (cursor.source !== source) cursor.open(source, stackedAlpha);
    try {
      for (const index of missing) {
        if (cursor.isPending(index)) continue;
        if (cursor.waiting >= MOST_WAITING) break;
        const number = Math.floor(index / segmentFrames);
        const piece = this.pieces.get(run.media, this.tier, number);
        if (!piece) break;
        const start = number * segmentFrames;
        if (!piece.units[index - start]) {
          // The server has not made it yet, or it can never come.
          if (!piece.done) break;
          this.tries.set(`${source}:${index}`, 5);
          continue;
        }
        const key = index - (index % gop);
        for (let i = cursor.piece === piece && cursor.next > key && cursor.next <= index ? cursor.next : key; i <= index; i++) cursor.feed(i, i % gop === 0, piece.units[i - start]);
        cursor.piece = piece;
      }
      if (cursor.waiting > 0 && performance.now() - cursor.lastSign > (this.keepAll ? 100 : 300)) cursor.flush();
    } catch (error) {
      cursor.close();
      this.trouble((error as Error).message);
    }
  }

  private missed(source: string, indexes: readonly number[]): void {
    for (const index of indexes) this.tries.set(`${source}:${index}`, (this.tries.get(`${source}:${index}`) ?? 0) + 1);
    this.changed();
  }

  private cursorFor(run: Run, taken: ReadonlySet<Cursor>): Cursor | null {
    const first = run.missing[0];
    const key = first - (first % run.proxy.gop);
    const free = this.cursors.filter((c) => !taken.has(c));
    const found = free.find((c) => c.source === run.source && c.next > key && c.next <= first)
      ?? free.find((c) => c.run === run.id && c.source === run.source)
      ?? free.find((c) => c.source === run.source);
    if (found) return found;
    if (this.cursors.length < this.mostCursors) {
      const cursor = new Cursor({
        picture: (c, index, image) => this.arrive(c.source, index, image),
        missed: (c, indexes) => this.missed(c.source, indexes),
        broken: (message) => this.trouble(message),
      });
      this.cursors.push(cursor);
      return cursor;
    }
    return free.sort((a, b) => a.used - b.used)[0] ?? null;
  }

  private trouble(message: string): void {
    this.failures++;
    console.warn('Video decoder:', message);
    // First without the graphics chip, then with single pictures.
    if (this.failures >= 2 && !useSoftware() && this.failures >= 5) this.best = 'jpeg';
    this.changed();
  }

  private decodeStills(run: Run): void {
    const { source } = run;
    for (const index of run.missing) {
      const id = `${source}:${index}`;
      if (this.decoding.has(id)) continue;
      if (this.decoding.size >= 6) break;
      const unit = this.unit(run.media, run.proxy, index);
      if (!unit) break;
      this.decoding.add(id);
      createImageBitmap(new Blob([unit], { type: 'image/jpeg' }))
        .then((image) => this.arrive(source, index, image), () => this.missed(source, [index]))
        .finally(() => { this.decoding.delete(id); this.changed(); });
    }
  }

  // ---- pictures that arrive -----------------------------------------------------

  private arrive(source: string, index: number, image: VideoFrame | ImageBitmap, worth = 0): void {
    const id = `${source}:${index}`;
    this.tries.delete(id);
    const known = this.slots.get(source);
    if (known?.has(index) || (!this.keepAll && !this.wanted.has(id) && !this.isBefore(source, index))) {
      image.close();
      return;
    }
    const width = 'displayWidth' in image ? image.displayWidth : image.width;
    const height = 'displayHeight' in image ? image.displayHeight : image.height;
    let tex: Tex;
    if (this.stacked.get(source)) {
      const raw = this.take(width, height);
      this.gpu.uploadFrame(raw, image);
      tex = this.take(width, height / 2);
      this.gpu.draw({ shader: UNSTACK, textures: [raw], uniforms: { texel: 0.5 / height }, target: tex, blend: 'copy' });
      this.giveBack(raw);
    } else {
      tex = this.take(width, height);
      this.gpu.uploadFrame(tex, image);
    }
    image.close();
    const slot: Slot = { source, index, tex, bytes: tex.width * tex.height * 4, used: this.clock, worth };
    if (known) known.set(index, slot);
    else this.slots.set(source, new Map([[index, slot]]));
    this.bytes += slot.bytes;
    this.trim();
    this.changed();
  }

  /** When playing backwards, pictures before the wanted ones are needed next. */
  private isBefore(source: string, index: number): boolean {
    let least = Infinity;
    let first = -1;
    for (const id of this.wanted) {
      if (!id.startsWith(`${source}:`)) continue;
      const i = Number(id.slice(source.length + 1));
      if (first < 0) first = i;
      least = Math.min(least, i);
    }
    return least < first && index < first && index > first - 40;
  }

  private take(width: number, height: number): Tex {
    return this.spare.get(`${width}x${height}`)?.pop() ?? this.gpu.createTexture(width, height);
  }

  private giveBack(tex: Tex): void {
    const key = `${tex.width}x${tex.height}`;
    const list = this.spare.get(key) ?? [];
    if (list.length < 6) { list.push(tex); this.spare.set(key, list); } else this.gpu.destroyTexture(tex);
  }

  private trim(): void {
    if (this.bytes <= this.budget) return;
    const all = [...this.slots.values()].flatMap((m) => [...m.values()]).sort((a, b) => a.used + a.worth - b.used - b.worth);
    const visible = new Set(this.shown.values());
    for (const slot of all) {
      if (this.bytes <= this.budget * 0.9) break;
      if (visible.has(slot) || this.wanted.has(`${slot.source}:${slot.index}`)) continue;
      this.slots.get(slot.source)!.delete(slot.index);
      this.bytes -= slot.bytes;
      this.giveBack(slot.tex);
    }
    if (this.spare.size > 6) {
      for (const [key, list] of [...this.spare].slice(0, this.spare.size - 6)) {
        for (const tex of list) this.gpu.destroyTexture(tex);
        this.spare.delete(key);
      }
    }
  }

  // ---- images and stand-ins --------------------------------------------------------

  private load(store: Map<string, Still>, key: string, url: string, most: number): Still {
    let one = store.get(key);
    if (!one) store.set(key, (one = { tex: null, loading: false, retry: 0, bytes: 0, used: this.clock }));
    one.used = this.clock;
    if (one.tex || one.loading || performance.now() < one.retry) return one;
    const entry = one;
    entry.loading = true;
    void (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const image = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
        entry.tex = this.gpu.createTexture(image.width, image.height);
        this.gpu.uploadFrame(entry.tex, image);
        entry.bytes = image.width * image.height * 4;
        image.close();
        let total = [...store.values()].reduce((sum, s) => sum + s.bytes, 0);
        for (const [k, s] of [...store].sort((a, b) => a[1].used - b[1].used)) {
          if (total <= most || s === entry || s.used === this.clock) break;
          if (s.tex) this.gpu.destroyTexture(s.tex);
          total -= s.bytes;
          store.delete(k);
        }
      } catch {
        entry.retry = performance.now() + 3000;
        setTimeout(this.changed, 3050);
      } finally {
        entry.loading = false;
        this.changed();
      }
    })();
    return entry;
  }

  private still(media: MediaItem): Tex | null {
    if (media.id.startsWith('@')) return this.samples.get(media.id) ?? null;
    return this.load(this.stills, media.id, `/api/media/${media.id}/view`, this.budget * 0.6).tex;
  }

  /** A small picture from the filmstrip, until the real one is there. */
  private standIn(media: MediaItem, frame: number): Tex | null {
    const info = media.details?.strip;
    if (!info) return null;
    const n = Math.min(info.count - 1, Math.max(0, Math.floor(frame / gridFps(media) / info.interval)));
    this.given = Math.round(n * info.interval * gridFps(media));
    const per = info.columns * info.rows;
    const sheet = this.load(this.sheets, `${media.id}/${Math.floor(n / per)}`, `/api/media/${media.id}/strip/${Math.floor(n / per)}`, SHEETS * 10 << 20).tex;
    if (!sheet) return null;
    const key = `@strip/${media.id}/${n}`;
    const known = this.samples.get(key);
    if (known) return known;
    const tex = this.gpu.createTexture(info.width, info.height);
    const x = ((n % per) % info.columns) * info.width;
    const y = Math.floor((n % per) / info.columns) * info.height;
    const [x0, x1, y0, y1] = [(x + 0.5) / sheet.width, (x + info.width - 0.5) / sheet.width, (y + 0.5) / sheet.height, (y + info.height - 0.5) / sheet.height];
    this.gpu.draw({
      shader: COPY, textures: [sheet], uniforms: { amount: 1 }, target: tex, blend: 'copy',
      quad: { corners: [[0, 0], [1, 0], [0, 1], [1, 1]], uv: [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] },
    });
    const old = [...this.samples.keys()].filter((k) => k.startsWith('@strip/'));
    if (old.length > 60) for (const k of old.slice(0, 20)) { this.gpu.destroyTexture(this.samples.get(k)!); this.samples.delete(k); }
    this.samples.set(key, tex);
    return tex;
  }

  // ---- full size ---------------------------------------------------------------------

  private fullKey({ clip: { media }, frame }: Shot): string {
    return media.type === 'image' ? media.id : `${media.id}:${pictureOf(media.details!.proxy!, frame)}`;
  }

  /**
   * The viewer works with smaller copies of the files. Whether a clip that is shown in this size
   * has fewer details than its file.
   */
  isCoarse(shot: Shot, width: number, height: number): boolean {
    const { item, media } = shot.clip;
    const proxy = media.details?.proxy;
    if (media.id.startsWith('@') || (media.type !== 'image' && (!proxy || proxy.stackedAlpha))) return false;
    const tex = proxy ? this.slots.get(`${media.id}/${this.tier}`)?.get(pictureOf(proxy, shot.frame))?.tex : this.stills.get(media.id)?.tex;
    if (!tex || (!proxy && (media.width ?? 0) <= tex.width)) return false;
    const { l, t, r, b } = item.crop ?? { l: 0, t: 0, r: 0, b: 0 };
    return Math.max(width / (tex.width * (1 - l - r)), height / (tex.height * (1 - t - b))) > COARSE;
  }

  /** Fetches the pictures of these shots in full size, and gives up all others. Returns true when there is nothing to wait for. */
  sharpen(shots: readonly Shot[]): boolean {
    const wanted = new Map(shots.map((shot) => [this.fullKey(shot), shot]));
    for (const [key, one] of this.full) {
      if (!one.abort || wanted.has(key)) continue;
      one.abort.abort();
      this.full.delete(key);
    }
    let ready = true;
    for (const [key, shot] of wanted) {
      const known = this.full.get(key);
      if (known) known.used = this.clock;
      else void this.fetchFull(key, shot);
      if (this.full.get(key)!.abort) ready = false;
    }
    return ready;
  }

  private async fetchFull(key: string, { clip: { media }, frame }: Shot): Promise<void> {
    const abort = new AbortController();
    const one: Full = { tex: null, abort, bytes: 0, used: this.clock };
    this.full.set(key, one);
    try {
      const res = await fetch(`/api/media/${media.id}/${media.type === 'image' ? 'image' : `frame/full/${pictureOf(media.details!.proxy!, frame)}`}`, { signal: abort.signal });
      if (!res.ok) throw new Error(String(res.status));
      const image = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
      if (abort.signal.aborted) { image.close(); return; }
      one.tex = this.gpu.createTexture(image.width, image.height);
      this.gpu.uploadFrame(one.tex, image);
      one.bytes = image.width * image.height * 4;
      image.close();
      this.sharper = true;
      let total = [...this.full.values()].reduce((sum, o) => sum + o.bytes, 0);
      for (const [k, o] of [...this.full].sort((a, b) => a[1].used - b[1].used)) {
        if (total <= this.budget * 0.4 || o.used >= one.used) break;
        if (o.tex) this.gpu.destroyTexture(o.tex);
        total -= o.bytes;
        this.full.delete(k);
      }
    } catch { /* the smaller one stays */ }
    one.abort = null;
    this.changed();
  }

  setSample(id: string, image: ImageBitmap): void {
    const tex = this.gpu.createTexture(image.width, image.height);
    this.gpu.uploadFrame(tex, image);
    this.samples.set(id, tex);
  }

  /** Uses the last picture of a clip as the sample `@now`. The texture is only borrowed. */
  borrowNow(shot: Shot | null): { width: number; height: number } | null {
    const tex = shot ? this.get(shot) : null;
    if (tex) this.samples.set('@now', tex);
    else this.samples.delete('@now');
    return tex;
  }

  // ---- what the renderer asks for --------------------------------------------------------

  isReady(shots: readonly Shot[]): boolean {
    return shots.every((shot) => {
      const { media } = shot.clip;
      if (media.type === 'image') return !!this.still(media);
      const proxy = media.details?.proxy;
      if (!proxy) return true;
      const source = `${media.id}/${this.tier}`;
      const index = pictureOf(proxy, shot.frame);
      return this.slots.get(source)?.has(index) || (this.tries.get(`${source}:${index}`) ?? 0) >= 5;
    });
  }

  /** Whether nothing has to come from the server any more to show these. */
  isLoaded(shots: readonly Shot[]): boolean {
    return shots.every((shot) => {
      const { media } = shot.clip;
      const proxy = media.details?.proxy;
      return !proxy || this.isReady([shot]) || !!this.unit(media, proxy, pictureOf(proxy, shot.frame));
    });
  }

  /** The picture of a shot, or the best stand-in there is. */
  get = (shot: Shot): Tex | null => {
    const { media, item } = shot.clip;
    if (media.type === 'image') {
      this.given = 0;
      const tex = this.full.get(media.id)?.tex ?? this.still(media);
      if (!tex) this.exact = false;
      return tex;
    }
    const proxy = media.details?.proxy;
    if (!proxy) return null;
    const source = `${media.id}/${this.tier}`;
    const index = pictureOf(proxy, shot.frame);
    this.given = index * proxy.step;
    const full = this.keepAll && this.full.get(`${media.id}:${index}`)?.tex;
    if (full) return full;
    const slot = this.slots.get(source)?.get(index);
    if (slot) {
      slot.used = this.clock;
      this.shown.set(item.id, slot);
      if (this.shown.size > 24) this.shown.delete(this.shown.keys().next().value!);
      return slot.tex;
    }
    this.exact = false;
    for (const tier of ['hi', 'lo'] as const) {
      const other = this.slots.get(`${media.id}/${tier}`)?.get(index);
      if (other) return other.tex;
    }
    // While the playhead is dragged, a sharp picture from a moment ago is better than a small one.
    const near = this.nearest(source, index, Math.round(proxy.gop * Math.max(1, (2 * this.moved) / COMPLETE)));
    if (near) {
      this.given = near.index * proxy.step;
      return near.tex;
    }
    const small = this.standIn(media, shot.frame);
    if (small) return small;
    const last = this.shown.get(item.id);
    if (!last || this.slots.get(last.source)?.get(last.index) !== last) return null;
    this.given = last.index * proxy.step;
    return last.tex;
  };

  private nearest(source: string, index: number, reach: number): Slot | null {
    const slots = this.slots.get(source);
    if (!slots) return null;
    for (let d = 1; d <= reach; d++) {
      const slot = slots.get(index - d) ?? slots.get(index + d);
      if (slot) return slot;
    }
    return null;
  }

  /** Something is still on its way, so it is worth looking again soon. */
  get busy(): boolean {
    return this.pieces.busy || this.singles.busy || this.decoding.size > 0 || this.cursors.some((c) => c.waiting > 0) || [...this.stills.values()].some((s) => s.loading);
  }

  /** Pictures of files that are gone make room. */
  forget(others: ReadonlySet<string>): void {
    for (const [source, slots] of this.slots) {
      if (others.has(source.split('/')[0])) continue;
      for (const slot of slots.values()) { this.bytes -= slot.bytes; this.giveBack(slot.tex); }
      this.slots.delete(source);
    }
    for (const [key, { tex }] of this.full) {
      if (!tex || others.has(key.split(':')[0])) continue;
      this.gpu.destroyTexture(tex);
      this.full.delete(key);
    }
  }
}
