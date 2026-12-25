// Test media whose frames carry their own index (16 black/white columns), and a reader for it.
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';

export async function makeCodedVideo(out: string, o: { frames: number; rate?: string; width?: number; height?: number; extra?: string[] }) {
  const w = o.width ?? 320, h = o.height ?? 240;
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${w}x${h}`, '-r', o.rate ?? '30', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '30', '-bf', '2', ...(o.extra ?? []), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = 0; i < o.frames; i++) {
    const b = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = (i >> Math.floor((x * 16) / w)) & 1 ? 235 : 16;
    if (!ff.stdin!.write(b)) await new Promise((r) => ff.stdin!.once('drain', r));
  }
  ff.stdin!.end();
  await new Promise<void>((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg ' + c)))));
}

/** read the codes out of consecutive rgba frames; a column is "on" when bright */
export function codesFromRgba(raw: Uint8Array, w: number, h: number): number[] {
  const out: number[] = [];
  for (let o = 0; o + w * h * 4 <= raw.length; o += w * h * 4) {
    let v = 0;
    for (let c = 0; c < 16; c++) {
      const x = Math.floor(((c + 0.5) * w) / 16);
      if (raw[o + ((h >> 1) * w + x) * 4] > 128) v |= 1 << c;
    }
    out.push(v);
  }
  return out;
}

export function decodeCodes(file: string, w = 320, h = 240): number[] {
  const raw = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `scale=${w}:${h}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 30 });
  return codesFromRgba(raw, w, h);
}
