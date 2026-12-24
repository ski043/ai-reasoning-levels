import { spawn, type ChildProcess } from 'node:child_process';
import type { AudioFx } from '../shared/types.ts';

export interface VideoMeta {
  matrix: string; hdr: '' | 'hlg' | 'pq'; interlaced: boolean; fps: number; alpha: boolean;
  /** upright size in square pixels */ w: number; h: number; codec: string;
}

const live = new Set<ChildProcess>();
export const track = (p: ChildProcess) => { live.add(p); p.once('exit', () => live.delete(p)); return p; };
export const killAll = () => { for (const p of live) p.kill('SIGKILL'); };

export class FfError extends Error {}
export interface RunOpts { onOut?: (b: Buffer) => void; signal?: AbortSignal; timeout?: number }
export function run(cmd: string, args: string[], o: RunOpts = {}): Promise<{ out: string; err: string }> {
  return new Promise((ok, bad) => {
    const p = track(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }));
    const out: Buffer[] = []; let err = '';
    const kill = () => p.kill('SIGKILL');
    const timer = o.timeout ? setTimeout(kill, o.timeout) : undefined;
    if (o.signal?.aborted) kill();
    o.signal?.addEventListener('abort', kill);
    p.stdout!.on('data', (b: Buffer) => { if (o.onOut) o.onOut(b); else out.push(b); });
    p.stderr!.on('data', (b: Buffer) => { err = (err + b.toString()).slice(-6000); });
    p.on('error', bad);
    p.on('close', (code) => {
      clearTimeout(timer); o.signal?.removeEventListener('abort', kill);
      if (code === 0) ok({ out: Buffer.concat(out).toString(), err });
      else bad(new FfError(err.trim().split('\n').slice(-3).join(' ') || `${cmd} stopped with code ${code}`));
    });
  });
}
export const ffmpeg = (args: string[], o?: RunOpts) => run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], o);

/** Only local files may ever be opened, also when a file refers to others. */
export const SAFE = ['-protocol_whitelist', 'file,pipe'];
export const input = (path: string) => [...SAFE, '-i', 'file:' + path];
const esc = (p: string) => p.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:').replace(/([,;[\]])/g, '\\$1');

/** Filters that turn any source into upright, square-pixel BT.709 pictures of a given size. */
export function look(m: VideoMeta, w: number, h: number, o: { hdrFile: string; lutFile?: string; rgb: boolean }): string {
  const f: string[] = [];
  if (m.interlaced) f.push('bwdif=mode=send_frame');
  const s = `scale=${w}:${h}:flags=bicubic+accurate_rnd+full_chroma_int:in_color_matrix=${m.matrix}`;
  if (m.hdr) f.push(`${s}:out_range=pc`, 'format=gbrp10le', `lut3d=file=${esc(o.hdrFile)}:interp=tetrahedral`);
  else if (o.rgb) f.push(`${s}:out_range=pc`, 'format=gbrp');
  else f.push(`${s}:out_color_matrix=bt709:out_range=tv`, 'format=yuv420p');
  if (m.hdr && !o.rgb) f.push('scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p');
  if (o.lutFile) f.push(`lut3d=file=${esc(o.lutFile)}:interp=trilinear`);
  if (o.rgb) f.push('format=rgba');
  f.push('setsar=1');
  return f.join(',');
}
export const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

const atempo = (s: number) => { const f: string[] = []; while (s < 0.5) { f.push('atempo=0.5'); s /= 0.5; } while (s > 4) { f.push('atempo=4'); s /= 4; } f.push(`atempo=${s}`); return f.join(','); };
/** The sound chain behind an audio key such as "s1.5_n0.40_v" (see audioKey). */
export function audioChain(key: string): string | null {
  const f = ['aresample=48000:async=1000:first_pts=0', 'aformat=sample_fmts=fltp:channel_layouts=stereo'];
  if (key !== 'base') for (const k of key.split('_')) {
    const v = parseFloat(k.slice(1));
    if (/^s\d+(\.\d+)?r?$/.test(k) && v >= 0.05 && v <= 32) f.push(k.endsWith('r') ? `asetrate=${Math.round(48000 * v)},aresample=48000` : atempo(v));
    else if (/^n[01]\.\d\d$/.test(k)) f.push(`afftdn=nr=${(6 + v * 34).toFixed(1)}:nf=-38:tn=1`);
    else if (k === 'v') f.push('highpass=f=85', 'equalizer=f=260:t=q:w=1:g=-2.5', 'acompressor=threshold=0.09:ratio=3:attack=6:release=140:makeup=1.9', 'equalizer=f=3400:t=q:w=1:g=3', 'alimiter=limit=0.95:level=0');
    else if (k === 'l') f.push('dynaudnorm=f=250:g=15:p=0.85:m=12');
    else if (/^b-?\d+\.\d$/.test(k)) f.push(`bass=g=${v}:f=110`);
    else if (/^t-?\d+\.\d$/.test(k)) f.push(`treble=g=${v}:f=5000`);
    else if (k[0] === 'e') {
      const e = ({
        deep: 'asetrate=38400,aresample=48000,atempo=1.25', high: 'asetrate=66000,aresample=48000,atempo=0.727273',
        robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
        phone: 'highpass=f=380,lowpass=f=3100,acompressor=threshold=0.08:ratio=6:makeup=2.5', echo: 'aecho=0.85:0.8:280|560:0.4|0.2',
        hall: 'aecho=0.8:0.75:37|61|97|149|211:0.4|0.34|0.28|0.2|0.14', muffled: 'lowpass=f=520', radio: 'highpass=f=500,lowpass=f=2600,acrusher=bits=8:mode=log:mix=0.35',
      } as Record<string, string>)[k.slice(1)];
      if (!e) return null; f.push(e);
    } else return null;
  }
  f.push('aresample=48000');
  return f.join(',');
}
export type { AudioFx };
