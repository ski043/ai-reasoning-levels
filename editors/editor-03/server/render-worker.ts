import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fpsRational, totalFrames } from '../shared/model.ts';
import { Mixer, SR, type PcmSource } from '../shared/mixer.ts';
import { FrameMaker, type MediaRef, type RenderJob } from './frames.ts';
import { loadFonts, makeSurface, putPixels } from './canvas.ts';
import { cwd, killAll, track } from './ff.ts';

// One process per piece of an export: a crash in here can never take the server down.

export type Task = RenderJob & ({ kind: 'video'; from: number; to: number; crf: number; preset: string; out: string } | { kind: 'audio'; from: number; to: number; out: string } | { kind: 'still'; frame: number; out: string });

/** PCM files, read in blocks. */
export class FilePcm implements PcmSource {
  private media: Record<string, MediaRef>; private open = new Map<string, { fd: number; size: number }>(); private buf = Buffer.alloc(0);
  constructor(media: Record<string, MediaRef>) { this.media = media; }
  read(id: string, clean: boolean, from: number, n: number, L: Float32Array, R: Float32Array): boolean {
    const key = id + (clean ? ':c' : ''); let f = this.open.get(key);
    if (!f) { const fd = fs.openSync(path.join(this.media[id].dir, clean ? 'clean.pcm' : 'sound.pcm'), 'r'); f = { fd, size: Math.floor(fs.fstatSync(fd).size / 4) }; this.open.set(key, f); }
    const a = Math.max(0, from), b = Math.min(f.size, from + n); if (b <= a) return true;
    const bytes = (b - a) * 4; if (this.buf.length < bytes) this.buf = Buffer.alloc(bytes);
    let got = 0; while (got < bytes) { const k = fs.readSync(f.fd, this.buf, got, bytes - got, a * 4 + got); if (!k) break; got += k; }
    for (let i = 0, o = a - from; i < got >> 2; i++, o++) { L[o] = this.buf.readInt16LE(i * 4) / 32768; R[o] = this.buf.readInt16LE(i * 4 + 2) / 32768; }
    return true;
  }
}

function encoder(args: string[]) {
  const p = track(spawn('ffmpeg', ['-nostdin', '-v', 'error', ...args], { stdio: ['pipe', 'ignore', 'pipe'] })); let err = '';
  p.stderr!.on('data', (d) => { err = (err + d).slice(-4000); }); p.stdin!.on('error', () => {});
  const closed = once(p, 'close').then(([code]) => { if (code !== 0) throw new Error(err.trim() || `the encoder stopped with code ${code}`); }); closed.catch(() => {});
  return { write: (b: Uint8Array) => Promise.race([new Promise<void>((res, rej) => p.stdin!.write(b, (e) => (e ? rej(new Error(err.trim() || e.message)) : res()))), closed.then(() => { throw new Error('the encoder stopped early'); })]), end: async () => { p.stdin!.end(); await closed; } };
}

async function work(t: Task) {
  cwd.dir = t.luts;
  const [num, den] = fpsRational(t.project.fps); let last = 0;
  const report = (p: number) => { const now = Date.now(); if (now - last > 200) { last = now; process.send!({ progress: p }); } };
  if (t.kind === 'audio') {
    const at = (f: number) => Math.round((f * SR * den) / num), mixer = new Mixer(new FilePcm(t.media)); mixer.load(t.project, (id) => t.media[id]?.info);
    const enc = encoder(['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', 'pipe:0', '-c:a', 'aac', '-b:a', '256k', '-y', t.out]), end = at(t.to), a = at(t.from);
    for (let s = a; s < end;) {
      const n = Math.min(SR, end - s), [L, R] = mixer.render(s, n), o = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { o[i * 2] = L[i]; o[i * 2 + 1] = R[i]; }
      await enc.write(new Uint8Array(o.buffer)); s += n; report((s - a) / (end - a));
    }
    await enc.end();
  } else if (t.kind === 'still') {
    loadFonts(); const n = Math.max(0, Math.min(t.frame, totalFrames(t.project) - 1)), fm = new FrameMaker(t, n + 1), s = makeSurface(t.outW, t.outH);
    putPixels(s, await fm.frame(n), t.outW, t.outH); fm.close(); fs.writeFileSync(t.out, await s.canvas.encode('png'));
  } else {
    loadFonts(); const fm = new FrameMaker(t, t.to); let k = Math.max(1, Math.ceil(10000 / num));
    const enc = encoder(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${t.outW}x${t.outH}`, '-framerate', `${num}/${den}`, '-i', 'pipe:0', '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv',
      '-c:v', 'libx264', '-preset', t.preset, '-crf', String(t.crf), '-profile:v', 'high', '-threads', '6', '-g', String(Math.max(1, Math.round((num / den) * 2))), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-video_track_timescale', String(num * k), '-y', t.out]);
    for (let n = t.from; n < t.to; n++) { await enc.write(await fm.frame(n)); report((n + 1 - t.from) / (t.to - t.from)); }
    await enc.end(); fm.close();
  }
}

const quit = (code: number) => { killAll(); process.exit(code); };
if (process.send) {
  process.on('disconnect', () => quit(1)); process.on('SIGTERM', () => quit(1)); process.on('SIGINT', () => {});
  process.on('message', (t: Task) => { work(t).then(() => { process.send!({ done: true }, () => quit(0)); }, (e) => { process.send!({ error: String(e?.message ?? e) }, () => quit(1)); }); });
}
