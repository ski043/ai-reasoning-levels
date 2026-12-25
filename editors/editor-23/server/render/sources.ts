// The decoded pictures of one segment. All plans of the segment are known up front, so
// every source is decoded once, sequentially, at exactly the size it is shown in.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fitSize } from '../../shared/plan.ts';
import type { FramePlan, MediaLayer } from '../../shared/plan.ts';
import { buildLut, gradeKey, lutToCube } from '../../shared/color.ts';
import type { GradeParams } from '../../shared/color.ts';
import type { Clip } from '../../shared/types.ts';
import { imageRgbaArgs, needsAlphaCopy, rgbaDecodeArgs } from '../media/conform.ts';
import type { MediaMeta } from '../media/conform.ts';
import { run } from '../ffmpeg.ts';
import { FrameReader } from './pipes.ts';
import type { SpawnHooks } from './pipes.ts';
import { nextPictureId, premultiply } from './cpu/picture.ts';
import type { Picture, Region } from './cpu/picture.ts';
import { paths } from './job.ts';
import type { Job, JobMedia } from './job.ts';

interface Spec {
  media: JobMedia;
  /** size the whole source picture is scaled to */
  width: number;
  height: number;
  /** part of that which is actually handed over */
  crop: { x: number; y: number; w: number; h: number } | null;
  lut: string | null;
}

interface Stream {
  spec: Spec;
  /** source frames needed by this segment, ascending */
  wanted: number[];
  lastPlan: number;
  reader: FrameReader | null;
  /** the source is transparent where the preview shows what is behind it */
  alpha: boolean;
  /** set when the decoder drops unwanted frames itself (fast playback) */
  picks: number[] | null;
  /** grid frame (or position in picks) of the next frame the reader returns */
  cursor: number;
  index: number;
  picture: Picture | null;
}

const mediaLayers = (plan: FramePlan): MediaLayer[] => {
  const out: MediaLayer[] = [];
  const groups = plan.transition ? [plan.transition.from, plan.transition.to] : [plan.base];
  for (const g of groups) for (const l of g.layers) if (l.kind === 'media') out.push(l);
  for (const l of plan.layers) if (l.kind === 'media') out.push(l);
  return out;
};

/** the watermark is not a clip: a still picture, decoded at exactly the size it is shown in */
function stillSpec(job: Job, layer: MediaLayer): Spec {
  const k = Math.min(1, 8192 / Math.max(layer.w, layer.h));
  return { media: job.media[layer.mediaId], width: Math.max(2, Math.round(layer.w * k)), height: Math.max(2, Math.round(layer.h * k)), crop: null, lut: null };
}

/** how large a source must be decoded for this layer, and what else ffmpeg can do for it */
function decodeSpec(job: Job, dir: string, clip: Clip, layer: MediaLayer): Spec {
  const media = job.media[layer.mediaId];
  const { width: W, height: H } = job;
  const mw = media.item.width ?? W;
  const mh = media.item.height ?? H;
  const tr = clip.transform;
  const kf = clip.keyframes;
  const backdrop = layer.role === 'backdrop';
  const anims = [clip.animIn, clip.animOut].filter((a) => !!a);
  const scales = kf?.scale?.length ? kf.scale.map((k) => k.v) : [tr?.scale ?? 1];
  const zooming = anims.some((a) => a.type === 'zoomIn' || a.type === 'zoomOut' || a.type === 'pop' || a.type === 'spin');
  const sizeVaries = !backdrop && (zooming || Math.max(...scales) - Math.min(...scales) > 1e-6);
  const src = layer.src;

  let w = layer.w / src.w;
  let h = layer.h / src.h;
  if (sizeVaries) {
    const fit = fitSize(clip, mw, mh, W, H);
    const growth = anims.some((a) => a.type === 'zoomIn' || a.type === 'zoomOut') ? 1.6 : zooming ? 1.1 : 1;
    const biggest = Math.max(0.01, ...scales) * growth;
    // never enlarge in the decoder what is resampled anyway
    w = Math.min((fit.w * biggest) / src.w, mw);
    h = Math.min((fit.h * biggest) / src.h, mh);
  }
  let k = Math.min(1, 8192 / Math.max(w, h));
  // a deep punch-in would make the decoder blow the whole picture up to many times its size
  if ((clip.punch?.zoom ?? 1) > 1) k = Math.min(k, (mw * 1.5) / w, (mh * 1.5) / h);

  // a blurred picture needs no more pixels than the blur leaves visible
  const sigma = backdrop ? layer.blur : (clip.effects?.blur ?? 0) * H * 0.04;
  if (sigma > 0) {
    const inSource = (sigma * src.w * w * k) / layer.w;
    if (inSource > 6) k *= 6 / inSource;
  }
  const width = Math.max(2, Math.round(w * k));
  const height = Math.max(2, Math.round(h * k));

  let crop: Spec['crop'] = null;
  const still = !backdrop && !sizeVaries && !anims.length && !kf?.x?.length && !kf?.y?.length && !kf?.rotation?.length &&
    (tr?.rotation ?? 0) % 360 === 0 && !(layer.blur > 0) && !layer.pixelate && !layer.glitch && !layer.mirror &&
    !layer.flipH && !layer.flipV && !layer.chromatic;
  if (still) {
    const left = layer.cx - layer.w / 2;
    const top = layer.cy - layer.h / 2;
    const span = (lo: number, hi: number, size: number, full: number, from: number, len: number) => {
      const a = Math.max(0, Math.min(size - 2, Math.floor(from * full + (lo * len * full) / size - 4)));
      const b = Math.max(a + 2, Math.min(full, Math.ceil(from * full + (hi * len * full) / size + 4)));
      return [a, b - a] as const;
    };
    const [x, cw] = span(Math.max(0, -left), Math.min(layer.w, W - left), layer.w, width, src.x, src.w);
    const [y, ch] = span(Math.max(0, -top), Math.min(layer.h, H - top), layer.h, height, src.y, src.h);
    if (x >= 0 && y >= 0 && x + cw <= width && y + ch <= height && cw * ch < 0.75 * width * height) crop = { x, y, w: cw, h: ch };
  }

  // the grade comes after blur, colour shift, sharpening and keying (see shared/plan.ts), so
  // the decoder may only apply it when the compositor does none of those
  // (and a .cube in the decoder would drop the transparency of the formats that have it)
  const late = !!layer.chroma || layer.sharpen > 0 || layer.chromatic > 0 || layer.blur > 0 ||
    layer.mediaType === 'video' && (/^(gif|apng|vp8|vp9)$/.test(media.meta.video?.codec ?? '') || !!media.meta.video && needsAlphaCopy(media.meta.video));
  const lut = layer.grade && !late ? lutFile(dir, layer.grade) : null;
  return { media, width, height, crop, lut };
}

/** grades that can run inside the decoder are handed to ffmpeg as .cube files */
function lutFile(dir: string, grade: GradeParams): string {
  const folder = path.join(paths.work(dir), 'luts');
  const file = path.join(folder, `${createHash('sha1').update(gradeKey(grade)).digest('hex').slice(0, 16)}.cube`);
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true });
    const tmp = `${file}.${Math.random().toString(36).slice(2)}`;
    writeFileSync(tmp, lutToCube(buildLut(grade)));
    renameSync(tmp, file);
  }
  return file;
}

function withFilters(args: string[], change: (chain: string) => string): string[] {
  const i = args.indexOf('-vf') + 1;
  return args.map((a, n) => (n === i ? change(a) : a));
}

const cropFilter = (c: NonNullable<Spec['crop']>) => `crop=${c.w}:${c.h}:${c.x}:${c.y}:exact=1`;

/** ffmpeg's expression parser refuses a flat sum of more than 100 terms, so it is nested */
function sum(terms: string[]): string {
  if (terms.length === 1) return terms[0];
  const half = terms.length >> 1;
  return `(${sum(terms.slice(0, half))}+${sum(terms.slice(half))})`;
}

/** animated pictures: every frame builds on the ones before it, so decoding starts at the top */
const ANIMATED = /^(gif|apng)$/;

/**
 * Whether a video is transparent: the animated pictures and WebM with alpha, which the
 * browser shows as they are, and the formats it cannot play (ProRes 4444, QuickTime
 * Animation, ...), for which the preview has a transparent copy.
 */
export async function transparent(file: string, meta: MediaMeta, signal: AbortSignal): Promise<boolean> {
  const video = meta.video!;
  if (ANIMATED.test(video.codec) || needsAlphaCopy(video)) return video.hasAlpha;
  if (video.codec !== 'vp8' && video.codec !== 'vp9') return false;
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', String(video.index), '-show_entries', 'stream_tags=alpha_mode', '-of', 'csv=p=0', file], { signal });
  return r.stdout.toString().trim().startsWith('1');
}

/** ffmpeg's own VP8 and VP9 decoders drop the alpha channel of WebM: this asks for libvpx */
export function withAlphaDecoder(args: string[], meta: MediaMeta): string[] {
  const codec = meta.video!.codec;
  if (codec !== 'vp8' && codec !== 'vp9') return args;
  const at = args.indexOf('-i');
  return [...args.slice(0, at), '-c:v', codec === 'vp8' ? 'libvpx' : 'libvpx-vp9', ...args.slice(at)];
}

/** containers in which ffmpeg cannot land a seek where it was asked to */
const BYTE_SEEKING = /\.(ts|mts|m2ts|mpg|mpeg|vob)$/i;

/** presentation times of the key frames, read once per job */
async function keyTimes(file: string, stream: number, cacheDir: string, signal: AbortSignal): Promise<number[]> {
  const cache = path.join(cacheDir, `keys-${createHash('sha1').update(file).digest('hex').slice(0, 16)}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8')) as number[];
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', String(stream), '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', file], { signal, maxStdout: 256 * 1024 * 1024 });
  const times = r.stdout.toString().split('\n')
    .map((line) => line.split(','))
    .filter(([time, flags]) => flags?.startsWith('K') && Number.isFinite(Number.parseFloat(time)))
    .map(([time]) => Number.parseFloat(time))
    .sort((a, b) => a - b);
  mkdirSync(cacheDir, { recursive: true });
  const tmp = `${cache}.${process.pid}-${Math.random().toString(36).slice(2)}`;
  writeFileSync(tmp, JSON.stringify(times));
  renameSync(tmp, cache);
  return times;
}

/**
 * The decode that starts at grid frame `startFrame`. The fps filter fills a grid position
 * with the last picture before it, so the decoder must have seen that picture. A plain input
 * seek does not promise that: an exact one throws the picture away where the video has a gap
 * (screen recordings); MP4 is searched by decoding time, which after a gap leads to a key
 * frame on the far side of it; and in transport and program streams a seek lands seconds after
 * its target. So the seek goes to a key frame that is known to come before the wanted time.
 */
export async function decodeArgs(
  file: string,
  meta: MediaMeta,
  o: { startFrame: number; width: number; height: number; lut?: string; frames?: number },
  cacheDir: string,
  signal: AbortSignal,
): Promise<string[]> {
  const args = rgbaDecodeArgs(file, meta, o);
  const at = args.indexOf('-ss');
  if (at < 0) return args;
  if (ANIMATED.test(meta.video!.codec)) {
    args.splice(at, 2);
    return args;
  }
  const wanted = meta.startTime + o.startFrame / meta.video!.fps;
  const keys = (await keyTimes(file, meta.video!.index, cacheDir, signal)).filter((t) => t <= wanted - 0.1);
  // where the seek is inexact, one key frame further back: decoding starts after the landing
  const seek = BYTE_SEEKING.test(file)
    ? keys.length < 2 ? 0 : keys[keys.length - 2] - meta.startTime - 0.5
    : keys.length < 1 ? 0 : keys[keys.length - 1] - meta.startTime + 0.001;
  if (seek > 0.001) {
    args[at + 1] = seek.toFixed(6);
    if (!args.includes('-noaccurate_seek')) args.splice(at, 0, '-noaccurate_seek');
  } else {
    args.splice(at, 2);
  }
  return args;
}

/**
 * The last frame of the files found to end before a frame that was asked for, so that a long
 * stretch past the end is not searched for it again in every segment. Paths are a job's own.
 */
const ends = new Map<string, number>();

export class Sources {
  private job: Job;
  private dir: string;
  private hooks: SpawnHooks;
  private streams = new Map<string, Stream>();
  private images = new Map<string, Promise<Picture>>();
  private closed = false;

  constructor(job: Job, dir: string, hooks: SpawnHooks) {
    this.job = job;
    this.dir = dir;
    this.hooks = hooks;
  }

  /** learn which frames of which sources the segment's plans will ask for */
  async scan(plans: FramePlan[]): Promise<void> {
    const clips = new Map<string, Clip>([...this.job.project.clips, ...(this.job.project.overlays ?? [])].map((c) => [c.id, c]));
    plans.forEach((plan, n) => {
      for (const layer of mediaLayers(plan)) {
        const key = `${layer.itemId}|${layer.role}`;
        let s = this.streams.get(key);
        if (!s) {
          const clip = clips.get(layer.itemId);
          const spec = clip ? decodeSpec(this.job, this.dir, clip, layer) : stillSpec(this.job, layer);
          s = { spec, wanted: [], lastPlan: n, alpha: false, reader: null, picks: null, cursor: 0, index: -1, picture: null };
          this.streams.set(key, s);
        }
        s.lastPlan = n;
        if (s.wanted[s.wanted.length - 1] !== layer.frameIndex) s.wanted.push(layer.frameIndex);
      }
    });
    for (const s of this.streams.values()) {
      const { media } = s.spec;
      const video = media.meta.video;
      // (a file added before there were transparent copies stays opaque, as its preview is)
      if (video && media.item.type === 'video' && (!needsAlphaCopy(video) || media.item.hasAlpha)) {
        s.alpha = await transparent(path.join(this.dir, media.file), media.meta, this.hooks.signal);
      }
    }
  }

  /** the pictures of plan number `n`, decoded */
  async prepare(plan: FramePlan, n: number): Promise<Map<MediaLayer, Picture>> {
    const result = new Map<MediaLayer, Picture>();
    await Promise.all(
      mediaLayers(plan).map(async (layer) => {
        const s = this.streams.get(`${layer.itemId}|${layer.role}`)!;
        result.set(layer, layer.mediaType === 'image' ? await this.image(s.spec) : await this.frame(s, layer.frameIndex, n));
      }),
    );
    return result;
  }

  close(): void {
    this.closed = true;
    for (const s of this.streams.values()) s.reader?.close();
    this.streams.clear();
  }

  private describe(spec: Spec): string {
    return `"${spec.media.item.name}"`;
  }

  private region(spec: Spec): { width: number; height: number; region: Region } {
    const c = spec.crop;
    if (!c) return { width: spec.width, height: spec.height, region: { x: 0, y: 0, w: 1, h: 1 } };
    return { width: c.w, height: c.h, region: { x: c.x / spec.width, y: c.y / spec.height, w: c.w / spec.width, h: c.h / spec.height } };
  }

  private image(spec: Spec): Promise<Picture> {
    const key = JSON.stringify([spec.media.file, spec.width, spec.height, spec.crop, spec.lut]);
    let picture = this.images.get(key);
    if (!picture) {
      picture = this.decodeImage(spec);
      this.images.set(key, picture);
    }
    return picture;
  }

  private async decodeImage(spec: Spec): Promise<Picture> {
    const shape = this.region(spec);
    const bytes = shape.width * shape.height * 4;
    let failure = '';
    // the prepared preview copy stands in for formats ffmpeg cannot read as a whole
    const original = path.join(this.dir, spec.media.file);
    const prepared = spec.media.image ? path.join(this.dir, spec.media.image) : null;
    const files = prepared && /\.(heic|heif|avif|svg)$/i.test(original) ? [prepared, original] : [original, prepared];
    for (const file of files) {
      if (!file) continue;
      let args = imageRgbaArgs(file, spec.width, spec.height, spec.lut ?? undefined);
      if (spec.crop) args = withFilters(args, (chain) => `${chain},${cropFilter(spec.crop!)}`);
      const r = await run('ffmpeg', args, { signal: this.hooks.signal, maxStdout: bytes + 1024 });
      if (r.code === 0 && r.stdout.length >= bytes) {
        const data = new Uint8Array(r.stdout.subarray(0, bytes));
        const opaque = !spec.media.meta.video?.hasAlpha;
        if (!opaque) premultiply(data);
        return { data, width: shape.width, height: shape.height, region: shape.region, opaque, graded: !!spec.lut, id: nextPictureId() };
      }
      failure = r.stderr.trim().split('\n').slice(-2).join(' ');
    }
    throw new Error(`Could not read the picture ${this.describe(spec)}. ${failure}`.trim());
  }

  private async open(s: Stream, from: number, picks: number[] | null): Promise<FrameReader> {
    const spec = s.spec;
    let args = await decodeArgs(
      path.join(this.dir, spec.media.file),
      spec.media.meta,
      { startFrame: from, width: spec.width, height: spec.height, lut: spec.lut ?? undefined },
      paths.work(this.dir),
      this.hooks.signal,
    );
    if (this.closed) throw new Error('aborted');
    // several decoders run side by side; each does not need every core
    args.splice(args.indexOf('-i'), 0, '-threads', '2');
    if (s.alpha) args = withAlphaDecoder(args, spec.media.meta);
    if (picks) {
      const select = sum(picks.map((i) => `eq(n\\,${i - from})`));
      args = withFilters(args, (chain) => chain.replace(/(fps=fps=[^,]*,)/, `$1select='${select}',`));
    }
    if (spec.crop) args = withFilters(args, (chain) => `${chain},${cropFilter(spec.crop!)}`);
    const shape = this.region(spec);
    s.reader = new FrameReader(args, shape.width * shape.height * 4, this.hooks);
    s.picks = picks;
    s.cursor = picks ? 0 : from;
    return s.reader;
  }

  /** read forward until source frame `index`; returns false when the stream ends first */
  private async advance(s: Stream, index: number): Promise<boolean> {
    const shape = this.region(s.spec);
    let latest: Uint8Array | null = null;
    let at = -1;
    let ended = false;
    while (at < index) {
      const data = await s.reader!.next();
      if (!data) {
        ended = true;
        break;
      }
      if (latest) s.reader!.recycle(latest);
      latest = data;
      at = s.picks ? s.picks[s.cursor] : s.cursor;
      s.cursor++;
    }
    if (latest) {
      if (s.picture) s.reader!.recycle(s.picture.data);
      if (s.alpha) premultiply(latest);
      s.picture = {
        data: latest, width: shape.width, height: shape.height, region: shape.region,
        opaque: !s.alpha, graded: !!s.spec.lut, id: nextPictureId(),
      };
    }
    return !ended;
  }

  private async frame(s: Stream, asked: number, n: number): Promise<Picture> {
    const file = path.join(this.dir, s.spec.media.file);
    const index = Math.min(asked, ends.get(file) ?? asked);
    if (s.index === index && s.picture) return s.picture;
    if (!s.reader || index < s.index) {
      s.reader?.close();
      s.picture = null;
      // decoding only the wanted frames pays off from about 2.5 skipped frames per used one
      const span = s.wanted[s.wanted.length - 1] - index;
      const sparse = s.wanted.length > 1 && span / (s.wanted.length - 1) > 2.5 && s.wanted.length <= 600;
      await this.open(s, index, sparse ? s.wanted.filter((i) => i >= index) : null);
    }
    try {
      const reached = await this.advance(s, index);
      // the picture ends before this point (the file claims more than it has, or its sound runs
      // on, by any length): show the last frame there is, as the preview does. A decoder that
      // passes on only the wanted frames has thrown that one away, so it is read again.
      if (!s.picture || (!reached && s.picks)) {
        const picked = s.picture;
        s.picture = null;
        for (let back = 30; !s.picture; back *= 10) {
          const from = Math.max(0, index - back);
          s.reader!.close();
          await this.open(s, from, null);
          const complete = await this.advance(s, index);
          // the reader now stands behind the last frame of the file
          if (!complete && s.picture) ends.set(file, s.cursor - 1);
          if (from === 0) break;
        }
        s.picture ??= picked;
      }
    } catch (e) {
      if (this.hooks.signal.aborted) throw new Error('aborted');
      throw new Error(`Could not decode ${this.describe(s.spec)}: ${(e as Error).message}`);
    }
    if (!s.picture) throw new Error(`Could not decode ${this.describe(s.spec)}: it has no picture at that point.`);
    s.index = index;
    if (n >= s.lastPlan) s.reader!.close();
    return s.picture;
  }
}
