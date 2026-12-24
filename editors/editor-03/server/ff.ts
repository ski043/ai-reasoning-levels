import { spawn, type ChildProcess } from 'node:child_process';

/** All tools run in the folder with the colour tables, so filters can name them without a path that needs escaping. */
export const cwd = { dir: undefined as string | undefined };

export const children = new Set<ChildProcess>();
export function killAll() { for (const c of children) try { c.kill('SIGKILL'); } catch {} }
export const track = <T extends ChildProcess>(c: T): T => { children.add(c); c.once('close', () => children.delete(c)); c.once('error', () => children.delete(c)); return c; };

export interface RunOpts { signal?: AbortSignal; onLine?: (l: string) => void; stdout?: (b: Buffer) => void; timeout?: number; low?: boolean }
/** Runs a tool and collects its output. Rejects with the last lines of stderr. */
export function run(cmd: string, args: string[], o: RunOpts = {}): Promise<{ out: string; err: string }> {
  return new Promise((res, rej) => {
    const [c, a] = o.low ? ['nice', ['-n', '10', cmd, ...args]] : [cmd, args];
    const p = track(spawn(c, a as string[], { stdio: ['ignore', 'pipe', 'pipe'], cwd: cwd.dir }));
    const out: Buffer[] = []; let err = '', buf = '', timedOut = false;
    const kill = () => p.kill('SIGKILL');
    if (o.signal?.aborted) kill();
    o.signal?.addEventListener('abort', kill, { once: true });
    const timer = o.timeout ? setTimeout(() => { timedOut = true; kill(); }, o.timeout) : undefined;
    p.stdout!.on('data', (d: Buffer) => {
      if (o.stdout) o.stdout(d);
      else if (o.onLine) { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { o.onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } }
      else out.push(d);
    });
    p.stderr!.on('data', (d) => { err = (err + d).slice(-20000); });
    p.on('error', rej);
    p.on('close', (code) => {
      clearTimeout(timer); o.signal?.removeEventListener('abort', kill);
      if (buf && o.onLine) o.onLine(buf);
      if (code === 0) res({ out: Buffer.concat(out).toString(), err });
      else rej(new Error(timedOut ? `${cmd} took too long` : err.trim().split('\n').slice(-3).join(' ') || `${cmd} stopped with code ${code}`));
    });
  });
}

/** At most n tasks at a time; smaller priority numbers go first. */
export class Queue {
  private n: number; private active = 0; private q: { pr: number; f: () => void }[] = [];
  constructor(n: number) { this.n = n; }
  add<T>(f: () => Promise<T>, pr = 0): Promise<T> {
    return new Promise((res, rej) => {
      const go = () => { this.active++; f().then(res, rej).finally(() => { this.active--; this.next(); }); };
      this.q.push({ pr, f: go }); this.q.sort((a, b) => a.pr - b.pr); this.next();
    });
  }
  private next() { while (this.active < this.n && this.q.length) this.q.shift()!.f(); }
}

// Playlists and other formats that can point to further files are left out on purpose.
export const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,mpegvideo,m4v,flv,asf,ogg,mp3,wav,w64,flac,aac,aiff,caf,amr,amrnb,amrwb,ac3,eac3,dts,gif,apng,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,jpegls_pipe,j2k_pipe,jpegxl_pipe,jpegxl_anim,exr_pipe,dpx_pipe,psd_pipe,ppm_pipe,pgm_pipe,pbm_pipe,pam_pipe,qoi_pipe,tga_pipe,sgi_pipe,mxf,gxf,dv,h264,hevc,ivf,obu,rm,wtv,tta,wv,ape,mpc,mpc8,au,voc,nut,avif';
export const SAFE = ['-format_whitelist', FORMATS, '-protocol_whitelist', 'file,pipe'];
