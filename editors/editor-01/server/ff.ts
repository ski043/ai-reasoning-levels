import { spawn, type ChildProcess } from 'node:child_process';

const children = new Set<ChildProcess>();
export function track(c: ChildProcess) { children.add(c); c.once('close', () => children.delete(c)); c.once('error', () => children.delete(c)); return c; }
export function killAll() { for (const c of children) c.kill('SIGKILL'); }

export interface RunResult { code: number; out: Buffer; err: string }
/** Run a program, keep its output, never throw for a bad exit code. */
export function run(cmd: string, args: string[], opt: { cwd?: string; timeout?: number; maxOut?: number; signal?: AbortSignal } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const c = track(spawn(cmd, args, { cwd: opt.cwd, stdio: ['ignore', 'pipe', 'pipe'] }));
    const out: Buffer[] = []; let size = 0, err = '';
    c.stdout!.on('data', (d) => { size += d.length; if (size <= (opt.maxOut ?? 64e6)) out.push(d); });
    c.stderr!.on('data', (d) => { err = (err + d).slice(-4000); });
    const kill = () => c.kill('SIGKILL');
    const tm = opt.timeout ? setTimeout(kill, opt.timeout) : null;
    opt.signal?.addEventListener('abort', kill, { once: true });
    const end = (code: number) => { if (tm) clearTimeout(tm); opt.signal?.removeEventListener('abort', kill); resolve({ code, out: Buffer.concat(out), err }); };
    c.once('error', (e) => { err += e.message; end(-1); });
    c.once('close', (code) => end(code ?? -1));
  });
}
export const ffmpeg = (args: string[], opt?: Parameters<typeof run>[2]) => run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], opt);

// Only real media containers. Playlists, scripts and text formats could read other files.
export const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mp3,wav,w64,flac,ogg,aac,ac3,eac3,mpegts,mpeg,mpegvideo,m4v,h264,hevc,asf,flv,live_flv,gif,aiff,caf,amr,mxf,dv,ivf,wv,ape,tta,au,mpc,dts,rm,vob,'
  + 'apng,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,jpegxl_pipe,jpegls_pipe,j2k_pipe,gif_pipe,psd_pipe,qoi_pipe,tga_pipe,ppm_pipe,pgm_pipe,pbm_pipe,pam_pipe,hdr_pipe,exr_pipe,dds_pipe,webp_anim,webp';
export const inputArgs = (path: string) => ['-protocol_whitelist', 'file,pipe', '-format_whitelist', FORMATS, '-i', path];

export interface MediaMeta {
  fps?: number; vIndex?: number; aIndex?: number; vDuration?: number; hdr?: boolean; wide?: boolean; matrix?: string | null; interlaced?: boolean;
  size?: number; mime?: string; codec?: string; thumbs?: { interval: number; count: number; cols: number; tw: number; th: number };
  loudness?: number; samples?: number; done?: Record<string, boolean>; failed?: Record<string, string>; sound?: string; still?: boolean;
}
/** Turns any source picture into plain BT.709 at w×h. Proxies and exports both use it. */
export function normalizeFilters(m: MediaMeta, w: number, h: number, rgb: boolean): string[] {
  // The light copy takes the same way through RGB as the export, so HDR colours match.
  if (!rgb && (m.hdr || m.wide)) return [...normalizeFilters(m, w, h, true).slice(0, 1), 'format=gbrp', 'scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p', 'setsar=1'];
  const f = [`scale=${w}:${h}:flags=${rgb ? 'bicubic+accurate_rnd+full_chroma_int' : 'bicubic'}`];
  if (m.hdr || m.wide) f[0] += ':out_primaries=bt709:out_transfer=bt709';
  if (!rgb) f[0] += ':out_color_matrix=bt709:out_range=tv';
  if (m.matrix) f[0] += `:in_color_matrix=${m.matrix}`;
  f.push(rgb ? 'format=rgba' : 'format=yuv420p', 'setsar=1');
  return f;
}
