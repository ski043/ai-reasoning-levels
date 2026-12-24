import { spawn } from 'node:child_process';

/** Looks into finished files: numbers in the picture, colours, loudness, timing. */

export function tool(name: 'ffmpeg' | 'ffprobe', args: string[], input?: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(name, ['-v', 'error', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    const parts: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (d: Buffer) => parts.push(d));
    child.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(parts)) : reject(new Error(`${name} ${code}: ${err.slice(0, 800)}`))));
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}

/** The number drawn into the test videos: twelve fields, the lowest bit first. Null if there is none. */
export function readCode(gray: Uint8Array, width: number, height: number, box = { x: 0, y: 0, w: width, h: height }): number | null {
  let code = 0;
  for (let bit = 0; bit < 12; bit++) {
    const cx = Math.round(box.x + (box.w * (bit + 0.5)) / 12);
    const cy = Math.round(box.y + box.h * 0.5);
    let sum = 0;
    let n = 0;
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) { sum += gray[y * width + x]; n++; }
    const v = sum / n;
    if (v > 95 && v < 160) return null;
    if (v >= 160) code |= 1 << bit;
  }
  return code;
}

export interface Pictures {
  width: number;
  height: number;
  frames: Buffer[];
}

export async function grayFrames(input: string | Uint8Array, width: number, height: number, before: string[] = [], filter = ''): Promise<Pictures> {
  const raw = await tool('ffmpeg', [...before, '-i', typeof input === 'string' ? input : 'pipe:0', '-map', '0:v:0', '-vf', `${filter ? `${filter},` : ''}scale=${width}:${height}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], typeof input === 'string' ? undefined : input);
  const size = width * height;
  return { width, height, frames: Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size)) };
}

export async function rgbFrames(input: string | Uint8Array, width: number, height: number, before: string[] = []): Promise<Pictures> {
  // First the colours, then the size: in one step ffmpeg takes wrong colours at sharp edges.
  const raw = await tool('ffmpeg', [...before, '-i', typeof input === 'string' ? input : 'pipe:0', '-map', '0:v:0', '-vf', `scale=in_color_matrix=bt709,format=rgb24,scale=${width}:${height}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], typeof input === 'string' ? undefined : input);
  const size = width * height * 3;
  return { width, height, frames: Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size)) };
}

export const average = (data: Uint8Array): number => data.reduce((a, b) => a + b, 0) / data.length;

/** Mono samples of a file at 48 kHz, -1..1. */
export async function samples(file: string): Promise<Float32Array> {
  const raw = await tool('ffmpeg', ['-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1']);
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

export function level(x: Float32Array, from: number, to: number): number {
  let sum = 0;
  let n = 0;
  for (let i = Math.max(0, Math.round(from * 48000)); i < Math.min(x.length, Math.round(to * 48000)); i++) { sum += x[i] * x[i]; n++; }
  return n ? Math.sqrt(sum / n) : 0;
}

/** Moments at which a sound begins after silence. */
export function onsets(x: Float32Array, threshold = 0.05, quiet = 0.02): number[] {
  const found: number[] = [];
  let silent = Infinity;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) > threshold) {
      if (silent > quiet * 48000) found.push(i / 48000);
      silent = 0;
    } else silent++;
  }
  return found;
}

export interface Facts {
  video: { codec: string; width: number; height: number; rate: string; frames: number; times: number[]; pixels: string } | null;
  audio: { codec: string; rate: number; channels: number } | null;
  duration: number;
}

export async function facts(file: string): Promise<Facts> {
  const [info, packets] = await Promise.all([
    tool('ffprobe', ['-show_streams', '-show_format', '-of', 'json', file]),
    tool('ffprobe', ['-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]).catch(() => Buffer.alloc(0)),
  ]);
  const { streams, format } = JSON.parse(info.toString()) as { streams: Record<string, string | number>[]; format: { duration: string } };
  const v = streams.find((s) => s.codec_type === 'video');
  const a = streams.find((s) => s.codec_type === 'audio');
  const times = packets.toString().split('\n').map((l) => l.split(',')[0]).filter(Boolean).map(Number).sort((x, y) => x - y);
  return {
    video: v ? { codec: String(v.codec_name), width: Number(v.width), height: Number(v.height), rate: String(v.avg_frame_rate), frames: times.length, times, pixels: String(v.pix_fmt) } : null,
    audio: a ? { codec: String(a.codec_name), rate: Number(a.sample_rate), channels: Number(a.channels) } : null,
    duration: Number(format.duration),
  };
}

/** The part of map.mp4 that every picture shows: its middle, and how many times it is enlarged. */
export async function partsIn(input: string | Uint8Array, before: string[] = []): Promise<{ x: number; y: number; by: number }[]> {
  const { width, height, frames } = await rgbFrames(input, 64, 36, before);
  return frames.map((data) => {
    // The colours grow evenly from one side to the other.
    const line = (count: number, colour: 0 | 1): [number, number] => {
      let [sum, slope, squares] = [0, 0, 0];
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const u = ((colour === 0 ? x : y) + 0.5) / count - 0.5;
        const v = data[(y * width + x) * 3 + colour] / 255;
        sum += v; slope += u * v; squares += u * u;
      }
      return [sum / (width * height), slope / squares];
    };
    const [[x, across], [y, down]] = [line(width, 0), line(height, 1)];
    return { x, y, by: 2 / (across + down) };
  });
}
