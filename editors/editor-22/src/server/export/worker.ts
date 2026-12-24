// A render worker: video segments, the audio mix and single frames. Runs in a
// worker thread so the web server stays responsive during exports.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { once } from 'node:events';
import { parentPort } from 'node:worker_threads';
import { createCanvas } from '@napi-rs/canvas';
import { Renderer, type RenderMedia } from './renderer.ts';
import { spawnPiped, lastLines } from '../ffmpeg.ts';
import { buildVoices, duckingCurve, mix, SAMPLE_RATE, type MediaAudioInfo } from '../../shared/audio.ts';
import type { ProjectData } from '../../shared/model.ts';

export interface EncoderSettings {
  fps: string;
  crf: number;
  preset: string;
  gop: number;
}

export type Task =
  | { type: 'segment'; id: string; project: ProjectData; media: Record<string, RenderMedia>; from: number; to: number; out: string; encoder: EncoderSettings; lutDir: string }
  | {
      type: 'audio';
      id: string;
      project: ProjectData;
      audio: Record<string, MediaAudioInfo>;
      /** Decoded sound per "mediaId|variant". */
      pcm: Record<string, string>;
      samples: number;
      out: string;
      kbps: number;
    }
  | { type: 'frame'; id: string; project: ProjectData; media: Record<string, RenderMedia>; frame: number; width: number; out: string; lutDir: string };

export type Reply =
  | { type: 'progress'; id: string; frames: number }
  | { type: 'done'; id: string }
  | { type: 'error'; id: string; message: string };

const aborted = new Set<string>();

function send(reply: Reply): void {
  parentPort!.postMessage(reply);
}

function encoderArgs(task: Extract<Task, { type: 'segment' }>, out: string): string[] {
  const { width: W, height: H } = task.project;
  const e = task.encoder;
  const pixels = W % 2 || H % 2 ? 'yuv444p' : 'yuv420p';
  return [
    '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', e.fps, '-i', 'pipe:0',
    '-vf', `scale=out_color_matrix=bt709:out_range=tv,format=${pixels},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv`,
    '-c:v', 'libx264', '-preset', e.preset, '-crf', String(e.crf), '-g', String(e.gop), '-threads', '4',
    '-f', 'mpegts', '-y', out,
  ];
}

async function write(stream: NodeJS.WritableStream, data: Buffer): Promise<void> {
  if (!stream.write(data)) await once(stream as NodeJS.EventEmitter, 'drain');
}

async function segment(task: Extract<Task, { type: 'segment' }>): Promise<void> {
  const renderer = new Renderer(task.project, task.media, task.lutDir);
  const tmp = `${task.out}.${process.pid}.tmp`;
  const child = spawnPiped(encoderArgs(task, tmp), ['pipe', 'ignore', 'pipe']);
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr = lastLines(stderr + d, 8)));
  child.stdin.on('error', () => {});
  let failed: Error | null = null;
  const closed = new Promise<number | null>((resolve) => child.once('close', (code) => resolve(code)));
  closed.then((code) => {
    if (code !== 0) failed = new Error(`video encoder failed: ${stderr}`);
  });
  try {
    let reported = 0;
    for (let f = task.from; f < task.to; f++) {
      if (aborted.has(task.id)) throw new Error('aborted');
      if (failed) throw failed;
      const pixels = await renderer.render(f);
      await Promise.race([write(child.stdin, pixels), closed]);
      const done = f - task.from + 1;
      if (done - reported >= 8) {
        send({ type: 'progress', id: task.id, frames: done });
        reported = done;
      }
    }
    child.stdin.end();
    const code = await closed;
    if (code !== 0) throw new Error(`video encoder failed: ${stderr}`);
    await fsp.rename(tmp, task.out);
  } finally {
    renderer.close();
    child.kill('SIGKILL');
    await fsp.rm(tmp, { force: true });
  }
}

async function audio(task: Extract<Task, { type: 'audio' }>): Promise<void> {
  const info = (id: string) => task.audio[id];
  const voices = buildVoices(task.project, info);
  const duck = duckingCurve(task.project, voices, info);
  const files = new Map<string, { fd: number; frames: number }>();
  const open = (key: string) => {
    let f = files.get(key);
    if (!f) {
      const path = task.pcm[key];
      if (!path) throw new Error(`sound not prepared: ${key}`);
      const fd = fs.openSync(path, 'r');
      f = { fd, frames: Math.floor(fs.fstatSync(fd).size / 4) };
      files.set(key, f);
    }
    return f;
  };
  const read = (mediaId: string, variant: string, start: number, count: number): Int16Array => {
    const f = open(`${mediaId}|${variant}`);
    const out = new Int16Array(count * 2);
    const from = Math.max(0, start);
    const to = Math.min(f.frames, start + count);
    if (to > from) {
      const bytes = new Uint8Array(out.buffer, (from - start) * 4, (to - from) * 4);
      fs.readSync(f.fd, bytes, 0, bytes.length, from * 4);
    }
    return out;
  };
  const tmp = `${task.out}.${process.pid}.tmp.m4a`;
  const child = spawnPiped(
    ['-v', 'error', '-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'aac', '-b:a', `${task.kbps}k`, '-y', tmp],
    ['pipe', 'ignore', 'pipe'],
  );
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr += d));
  child.stdin.on('error', () => {});
  const closed = new Promise<number | null>((resolve) => child.once('close', (code) => resolve(code)));
  try {
    const block = 4800;
    for (let at = 0; at < task.samples; at += block) {
      if (aborted.has(task.id)) throw new Error('aborted');
      const n = Math.min(block, task.samples - at);
      const mixed = mix(voices, duck, at, n, read);
      await Promise.race([write(child.stdin, Buffer.from(mixed.buffer, mixed.byteOffset, mixed.byteLength)), closed]);
      if (at % (block * 100) === 0) send({ type: 'progress', id: task.id, frames: at });
    }
    child.stdin.end();
    const code = await closed;
    if (code !== 0) throw new Error(`audio encoder failed: ${lastLines(stderr)}`);
    await fsp.rename(tmp, task.out);
  } finally {
    child.kill('SIGKILL');
    for (const f of files.values()) fs.closeSync(f.fd);
    await fsp.rm(tmp, { force: true });
  }
}

async function frame(task: Extract<Task, { type: 'frame' }>): Promise<void> {
  const renderer = new Renderer(task.project, task.media, task.lutDir);
  try {
    await renderer.render(task.frame);
    let canvas = renderer.canvas;
    if (task.width && task.width < canvas.width) {
      const small = createCanvas(task.width, Math.round((task.width * canvas.height) / canvas.width));
      const ctx = small.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, small.width, small.height);
      canvas = small;
    }
    await fsp.writeFile(task.out, await canvas.encode('png'));
  } finally {
    renderer.close();
  }
}

parentPort!.on('message', (msg: Task | { type: 'abort'; id: string }) => {
  if (msg.type === 'abort') {
    aborted.add(msg.id);
    return;
  }
  const run = msg.type === 'segment' ? segment(msg) : msg.type === 'audio' ? audio(msg) : frame(msg);
  run.then(
    () => send({ type: 'done', id: msg.id }),
    (err: Error) => send({ type: 'error', id: msg.id, message: err.message }),
  ).finally(() => aborted.delete(msg.id));
});
