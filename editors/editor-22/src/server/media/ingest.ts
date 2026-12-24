// Turns an uploaded file into what the editor needs: decoded sound, waveform,
// loudness, a seekable preview proxy, thumbnails. Every step writes to a
// temporary file and renames it, so a crash never leaves half a result behind.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { mediaDir, mediaFile } from '../config.ts';
import { mediaItem, type Database, type MediaRow } from '../db.ts';
import type { Events } from '../events.ts';
import { runFfmpeg, runFfprobe, SAFE_INPUT } from '../ffmpeg.ts';
import { avcCodecString, readAvcC } from './mp4.ts';
import { alphaProxyFilters, decoderArgs, sourceFilters } from './filters.ts';
import { fpsFraction } from './probe.ts';
import { compand, parsePeaks, PEAKS_HEADER, PEAKS_RATE, quietestStretch } from '../../shared/peaks.ts';
import { parseVariant } from '../../shared/audio.ts';
import { clamp } from '../../shared/time.ts';
import type { MediaArtifacts } from '../../shared/model.ts';

const PCM_ARGS = ['-f', 's16le', '-ar', '48000', '-ac', '2'];
/** ffmpeg's FFT noise filter hands its sound on this many samples late. */
const AFFTDN_DELAY = 1200;
/** One change of tempo. ffmpeg's atempo puts sound early by a known amount (measured at 48 kHz), so it is put back. */
const tempoStage = (tempo: number): string[] => [
  `atempo=${tempo.toFixed(4)}`,
  `adelay=delays=${Math.round((3 + 6.5 / tempo) * 48)}S:all=1`,
];
const PROXY_LONG_SIDE = 1280;
const CONCURRENCY = 2;

/** The file that pictures and sound are decoded from. */
export const sourcePath = (m: Pick<MediaRow, 'id' | 'info'>): string => mediaFile(m.id, m.info.work ?? m.info.file);
/** Sound that Matroska can take over unchanged; anything else is stored as FLAC. */
const COPYABLE_AUDIO = new Set(['aac', 'mp2', 'mp3', 'ac3', 'eac3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_s24le']);

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

export function fitWithin(width: number, height: number, longSide: number): [number, number] {
  const k = Math.min(1, longSide / Math.max(width, height));
  return [even(width * k), even(height * k)];
}

export class Ingest {
  private db: Database;
  private events: Events;
  private queue: string[] = [];
  private active = new Set<string>();
  private inflight = new Map<string, Promise<void>>();
  private lastPublish = new Map<string, number>();
  private stopped = false;

  constructor(db: Database, events: Events) {
    this.db = db;
    this.events = events;
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
  }

  publish(id: string): void {
    const m = this.db.media(id);
    if (m) this.events.send('media', mediaItem(m));
  }

  enqueue(id: string): void {
    if (!this.queue.includes(id) && !this.active.has(id)) this.queue.push(id);
    this.pump();
  }

  /** Re-queues anything that was still being processed when the server stopped. */
  resume(): void {
    for (const m of this.db.listMedia()) {
      if (m.status === 'processing') this.enqueue(m.id);
    }
  }

  private pump(): void {
    while (!this.stopped && this.active.size < CONCURRENCY && this.queue.length) {
      const id = this.queue.shift()!;
      this.active.add(id);
      void this.process(id).finally(() => {
        this.active.delete(id);
        this.pump();
      });
    }
  }

  private wanted(m: MediaRow): (keyof MediaArtifacts)[] {
    if (m.type === 'image') return ['proxy', 'poster'];
    if (m.type === 'audio') return ['audio', 'peaks'];
    const steps: (keyof MediaArtifacts)[] = m.info.work ? ['work', 'poster'] : ['poster'];
    if (m.hasAudio) steps.push('audio', 'peaks');
    steps.push('proxy', 'thumbs');
    return steps;
  }

  private async process(id: string): Promise<void> {
    const start = this.db.media(id);
    if (!start) return;
    try {
      for (const step of this.wanted(start)) {
        if (this.stopped) return;
        if (!this.db.media(id)) return; // deleted meanwhile
        await this.step(id, step);
      }
      this.db.updateMedia(id, { status: 'ready', progress: 1, error: null });
      this.publish(id);
    } catch (err) {
      if (this.stopped || !this.db.media(id)) return;
      console.error(`Processing ${start.name} failed:`, (err as Error).message);
      this.db.updateMedia(id, { status: 'error', error: 'This file could not be prepared for editing.' });
      this.publish(id);
    }
  }

  private markReady(id: string, artifact: keyof MediaArtifacts): void {
    const m = this.db.media(id);
    if (!m) return;
    const steps = this.wanted(m);
    const ready = { ...m.ready, [artifact]: true };
    const done = steps.filter((s) => ready[s]).length;
    this.db.updateMedia(id, { ready, progress: Math.max(m.progress, done / steps.length) });
    this.publish(id);
  }

  private reportProgress(id: string, artifact: keyof MediaArtifacts, fraction: number): void {
    const now = Date.now();
    if (now - (this.lastPublish.get(id) ?? 0) < 400) return;
    this.lastPublish.set(id, now);
    const m = this.db.media(id);
    if (!m) return;
    const steps = this.wanted(m);
    const done = steps.filter((s) => m.ready[s] && s !== artifact).length;
    this.db.updateMedia(id, { progress: clamp((done + clamp(fraction, 0, 1)) / steps.length, 0, 0.99) });
    this.publish(id);
  }

  /** Runs one processing step once; callers that ask again share the result. */
  step(id: string, artifact: keyof MediaArtifacts): Promise<void> {
    const key = `${id}:${artifact}`;
    let p = this.inflight.get(key);
    if (!p) {
      p = this.runStep(id, artifact).finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return p;
  }

  private async runStep(id: string, artifact: keyof MediaArtifacts): Promise<void> {
    const m = this.db.media(id, true);
    if (!m) throw new Error('media not found');
    if (m.ready[artifact]) return;
    if (m.info.work && (artifact === 'poster' || artifact === 'audio' || artifact === 'proxy')) await this.step(id, 'work');
    switch (artifact) {
      case 'work':
        await this.makeWorkCopy(m);
        break;
      case 'poster':
        await this.makePoster(m);
        break;
      case 'audio':
        await this.makePcm(m);
        break;
      case 'peaks':
        await this.step(id, 'audio');
        await this.makePeaks(m);
        break;
      case 'proxy':
        if (m.type === 'image') await this.makeImagePreview(m);
        else await this.makeProxy(m);
        break;
      case 'thumbs':
        await this.step(id, 'proxy');
        await this.makeThumbs(m);
        break;
    }
    this.markReady(id, artifact);
  }

  private tmp(m: MediaRow, name: string): string {
    return mediaFile(m.id, `.${process.pid}-${name}`);
  }

  private async finish(m: MediaRow, tmp: string, name: string): Promise<void> {
    await fsp.rename(tmp, mediaFile(m.id, name));
  }

  private async makeWorkCopy(m: MediaRow): Promise<void> {
    const original = mediaFile(m.id, m.info.file);
    const out = this.tmp(m, 'work.mkv');
    const wrap = (picture: string[]) =>
      runFfmpeg([
        '-v', 'error', ...SAFE_INPUT, '-fflags', '+genpts', '-i', original, '-map', '0:v:0', '-map', '0:a:0?', ...picture,
        '-c:a', COPYABLE_AUDIO.has(m.info.acodec ?? '') ? 'copy' : 'flac', '-f', 'matroska', '-y', out,
      ]);
    try {
      await wrap(['-c:v', 'copy']);
    } catch (err) {
      if (this.stopped) throw err;
      // A stream that cannot be copied (raw H.264 has no timestamps) is encoded again, nearly losslessly.
      await wrap(['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14']);
    }
    await this.finish(m, out, 'work.mkv');
  }

  private async makePoster(m: MediaRow): Promise<void> {
    const out = this.tmp(m, 'poster.jpg');
    if (m.type === 'image') {
      await runFfmpeg([
        '-v', 'error', '-i', mediaFile(m.id, 'full.png'), '-vf', 'scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuvj420p',
        '-frames:v', '1', '-q:v', '4', '-update', '1', '-y', out,
      ]);
    } else {
      const at = Math.min(1, (m.duration ?? 0) * 0.1);
      const [w, h] = fitWithin(m.width!, m.height!, 480);
      const chain = `${sourceFilters(m.info, w, h, { rgb: false })},format=yuvj420p`;
      const args = (seek: number) => [
        '-v', 'error', ...SAFE_INPUT, ...decoderArgs(m.info), '-ss', seek.toFixed(3), '-i', sourcePath(m), '-map', '0:v:0', '-vf', chain, '-frames:v', '1', '-q:v', '4', '-update', '1', '-y', out,
      ];
      await runFfmpeg(args(at)).catch(() => {});
      if (!fs.existsSync(out)) await runFfmpeg(args(0));
    }
    await this.finish(m, out, 'poster.jpg');
  }

  private async makePcm(m: MediaRow): Promise<void> {
    const out = this.tmp(m, 'audio.pcm');
    // Sample 0 is time 0 of the file, even when the sound starts later.
    await runFfmpeg(
      // A mono recording plays on both sides at its own level (ffmpeg's upmix would lower it by 3 dB).
      [
        '-v', 'error', ...SAFE_INPUT, '-i', sourcePath(m), '-map', '0:a:0', '-vn',
        '-af', `aresample=48000:async=1:first_pts=0${m.info.channels === 1 ? ',pan=stereo|c0=c0|c1=c0' : ''}`, ...PCM_ARGS, '-y', out,
      ],
      { onProgress: (s) => this.reportProgress(m.id, 'audio', s / Math.max(1, m.duration ?? 1)) },
    );
    await this.finish(m, out, 'audio.pcm');
  }

  private async makePeaks(m: MediaRow): Promise<void> {
    const samplesPerBucket = 48000 / PEAKS_RATE;
    const chunks: Buffer[] = [];
    let max = 0;
    let min = 0;
    let sum = 0;
    let n = 0;
    let out = Buffer.alloc(3 * 4096);
    let used = 0;
    const flush = () => {
      if (!n) return;
      if (used + 3 > out.length) {
        chunks.push(out.subarray(0, used));
        out = Buffer.alloc(3 * 4096);
        used = 0;
      }
      out[used++] = compand(max);
      out[used++] = compand(min);
      out[used++] = compand(Math.sqrt(sum / n));
      max = min = sum = n = 0;
    };
    let rest = Buffer.alloc(0);
    for await (const chunk of fs.createReadStream(mediaFile(m.id, 'audio.pcm'), { highWaterMark: 1 << 20 })) {
      const data = rest.length ? Buffer.concat([rest, chunk as Buffer]) : (chunk as Buffer);
      const whole = data.length - (data.length % 4);
      for (let i = 0; i < whole; i += 4) {
        const v = (data.readInt16LE(i) + data.readInt16LE(i + 2)) / 65536;
        if (v > max) max = v;
        if (v < min) min = v;
        sum += v * v;
        if (++n === samplesPerBucket) flush();
      }
      rest = Buffer.from(data.subarray(whole));
    }
    flush();
    chunks.push(out.subarray(0, used));
    const header = Buffer.alloc(PEAKS_HEADER);
    header.write('CWPK', 0, 'latin1');
    header.writeUInt32LE(PEAKS_RATE, 4);
    const tmp = this.tmp(m, 'peaks.bin');
    await fsp.writeFile(tmp, Buffer.concat([header, ...chunks]));
    await this.finish(m, tmp, 'peaks.bin');
    await this.measureLoudness(m);
  }

  private async measureLoudness(m: MediaRow): Promise<void> {
    const { stderr } = await runFfmpeg([
      '-v', 'info', ...PCM_ARGS, '-i', mediaFile(m.id, 'audio.pcm'), '-af', 'ebur128=framelog=quiet', '-f', 'null', '-',
    ]).catch(() => ({ stderr: '' }));
    const matches = [...stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)];
    const value = matches.length ? Number(matches[matches.length - 1][1]) : NaN;
    if (Number.isFinite(value) && value > -69) this.db.updateMedia(m.id, { loudness: value });
  }

  private async makeImagePreview(m: MediaRow): Promise<void> {
    const name = m.info.alpha ? 'preview.png' : 'preview.jpg';
    const out = this.tmp(m, name);
    const scale = 'scale=2048:2048:force_original_aspect_ratio=decrease:flags=lanczos';
    const format = m.info.alpha ? ['-pix_fmt', 'rgba'] : ['-q:v', '2', '-pix_fmt', 'yuvj444p'];
    const vf = m.width! > 2048 || m.height! > 2048 ? ['-vf', scale] : [];
    await runFfmpeg(['-v', 'error', '-i', mediaFile(m.id, 'full.png'), ...vf, ...format, '-frames:v', '1', '-update', '1', '-y', out]);
    await this.finish(m, out, name);
  }

  private async makeProxy(m: MediaRow): Promise<void> {
    const fps = m.info.fps ?? 30;
    const [w, h] = fitWithin(m.width!, m.height!, PROXY_LONG_SIDE);
    const gop = Math.max(1, Math.round(fps / 2));
    const out = this.tmp(m, 'proxy.mp4');
    const picture = m.info.alpha
      ? ['-filter_complex', alphaProxyFilters(m.info, w, h, fps), '-map', '[v]']
      : ['-map', '0:v:0', '-vf', sourceFilters(m.info, w, h, { fps, rgb: false })];
    const encode = (hwaccel: boolean) =>
      runFfmpeg(
        [
          '-v', 'error', ...SAFE_INPUT, ...(hwaccel ? ['-hwaccel', 'videotoolbox'] : []), ...decoderArgs(m.info), '-i', sourcePath(m),
          ...picture, '-an', '-sn', '-dn',
          '-r', fpsFraction(fps),
          '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '21', '-bf', '0',
          '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-profile:v', 'high',
          // The transfer is tagged sRGB so the browser shows the stored values unchanged.
          '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'tv',
          '-movflags', '+faststart', '-f', 'mp4', '-y', out,
        ],
        { onProgress: (s) => this.reportProgress(m.id, 'proxy', s / Math.max(0.1, m.info.videoDuration ?? m.duration ?? 1)) },
      );
    const useHw = process.platform === 'darwin' && !m.info.alpha;
    try {
      await encode(useHw);
    } catch (err) {
      if (!useHw || this.stopped) throw err;
      await encode(false);
    }
    await this.writeIndex(m, out, fps);
    await this.finish(m, out, 'proxy.mp4');
  }

  /** Byte position of every frame, so the browser can fetch and decode any one. */
  private async writeIndex(m: MediaRow, file: string, fps: number): Promise<void> {
    const csv = await runFfprobe(['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=size,pos,flags', '-of', 'csv=p=0', file]);
    const offsets: number[] = [];
    const sizes: number[] = [];
    const keys: number[] = [];
    for (const line of csv.split('\n')) {
      const [size, pos, flags] = line.split(',');
      if (!size || !pos) continue;
      if (flags?.startsWith('K')) keys.push(offsets.length);
      offsets.push(Number(pos));
      sizes.push(Number(size));
    }
    if (!offsets.length) throw new Error('proxy has no frames');
    const avcC = readAvcC(file);
    const [width, height] = fitWithin(m.width!, m.height!, PROXY_LONG_SIDE);
    // With `alpha`, each coded frame is twice `height`: picture above, mask below.
    const index = { fps, width, height, alpha: !!m.info.alpha, codec: avcCodecString(avcC), description: avcC.toString('base64'), offsets, sizes, keys };
    const tmp = this.tmp(m, 'proxy.idx.json');
    await fsp.writeFile(tmp, JSON.stringify(index));
    await this.finish(m, tmp, 'proxy.idx.json');
  }

  /** A sprite of small frames: tile i shows the moment i * interval. */
  private async makeThumbs(m: MediaRow): Promise<void> {
    const duration = Math.max(0.05, m.info.videoDuration ?? m.duration ?? 1);
    const count = clamp(Math.ceil(duration), 8, 180);
    const height = 90;
    const width = even((height * m.width!) / m.height!);
    const columns = 10;
    const rows = Math.ceil(count / columns);
    const out = this.tmp(m, 'thumbs.jpg');
    await runFfmpeg([
      '-v', 'error', '-i', mediaFile(m.id, 'proxy.mp4'),
      '-vf', `${m.info.alpha ? 'crop=iw:ih/2:0:0,' : ''}fps=${(count / duration).toFixed(6)}:start_time=0:round=up,scale=${width}:${height},tile=${columns}x${rows},format=yuvj420p`,
      '-frames:v', '1', '-q:v', '5', '-update', '1', '-y', out,
    ]);
    const meta = { count, interval: duration / count, width, height, columns };
    await fsp.writeFile(mediaFile(m.id, 'thumbs.json'), JSON.stringify(meta));
    await this.finish(m, out, 'thumbs.jpg');
  }

  /**
   * Path of the decoded sound, optionally processed (tempo, noise reduction,
   * voice enhance). Creates it if needed.
   */
  async pcm(id: string, variant: string): Promise<string> {
    const m = this.db.media(id, true);
    if (!m) throw new Error('media not found');
    if (!m.hasAudio) throw new Error('media has no sound');
    await this.step(id, 'audio');
    const base = mediaFile(id, 'audio.pcm');
    if (!variant) return base;
    const v = parseVariant(variant);
    const out = mediaFile(id, path.join('variants', `${variant}.pcm`));
    if (fs.existsSync(out)) return out;
    const key = `${id}:pcm:${variant}`;
    let job = this.inflight.get(key);
    if (!job) {
      job = (async () => {
        await fsp.mkdir(path.join(mediaDir(id), 'variants'), { recursive: true });
        const tmp = `${out}.${process.pid}.tmp`;
        let input = [...PCM_ARGS, '-i', base];
        let source = '[0:a]';
        const filters: string[] = [];
        if (v.denoise || v.voice) {
          // Listen to the quietest moment first, then take what was heard there
          // out of the whole file. A "quiet" moment that is loud is not noise.
          await this.step(id, 'peaks');
          const found = quietestStretch(parsePeaks(await fsp.readFile(mediaFile(id, 'peaks.bin'))));
          const noise = found && found.level < -26 ? found : null;
          const learn = noise ? Math.round(noise.seconds * 48000) : 0;
          if (noise) {
            input = ['-ss', noise.start.toFixed(2), '-t', (noise.seconds + 0.1).toFixed(2), ...input, ...input];
            source = `[0:a]atrim=end_sample=${learn}[noise];[noise][1:a]concat=n=2:v=0:a=1,`;
          }
          filters.push(`apad=pad_len=${AFFTDN_DELAY}`);
          if (v.voice) filters.push('highpass=f=80');
          if (noise) filters.push(`asendcmd=c='0.0 afftdn sn start'`, `asendcmd=c='${noise.seconds} afftdn sn stop'`);
          filters.push(
            `afftdn=nr=${v.denoise ? (noise ? 18 : 10) : noise ? 10 : 6}:nf=${clamp(noise?.level ?? -40, -80, -20).toFixed(1)}`,
            `atrim=start_sample=${learn + AFFTDN_DELAY}`, 'asetpts=N/SR/TB',
          );
        }
        if (v.voice) {
          filters.push(
            'equalizer=f=250:t=q:w=1:g=-2', 'equalizer=f=3200:t=q:w=1.1:g=3.5',
            'acompressor=threshold=0.09:ratio=3:attack=8:release=160:makeup=2',
          );
        }
        let tempo = v.tempo ?? 1;
        while (tempo < 0.5) {
          filters.push(...tempoStage(0.5));
          tempo /= 0.5;
        }
        if (Math.abs(tempo - 1) > 1e-3) filters.push(...tempoStage(tempo));
        const graph = `${source}${filters.join(',') || 'anull'}[out]`;
        await runFfmpeg(['-v', 'error', ...input, '-filter_complex', graph, '-map', '[out]', ...PCM_ARGS, '-y', tmp]);
        await fsp.rename(tmp, out);
      })().finally(() => this.inflight.delete(key));
      this.inflight.set(key, job);
    }
    await job;
    return out;
  }
}
