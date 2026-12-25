// Renders one run of frames to its own H.264 file (inside a worker thread).
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { buildFramePlan } from '../../shared/plan.ts';
import type { FramePlan } from '../../shared/plan.ts';
import { addCustomFont, customFontDef, FONTS } from '../../shared/fonts.ts';
import { setServerText } from '../../shared/raster.ts';
import type { Ctx } from '../../shared/raster.ts';
import { FONT_DIR } from '../config.ts';
import { run } from '../ffmpeg.ts';
import { CpuCompositor } from './cpu/compositor.ts';
import { segmentArgs } from './encode.ts';
import { mediaMap, paths } from './job.ts';
import type { Job } from './job.ts';
import { FrameWriter } from './pipes.ts';
import type { SpawnHooks } from './pipes.ts';
import { Sources } from './sources.ts';

let fontsRegistered = false;
export function registerFonts(): void {
  if (fontsRegistered) return;
  for (const f of FONTS) GlobalFonts.registerFromPath(path.join(FONT_DIR, f.file), f.family);
  setServerText({ createCanvas, embolden: 0.2 });
  fontsRegistered = true;
}

/**
 * The uploaded fonts of one job, from the job's own copies. A key names one file's content,
 * so what a worker has registered once is right for every later job.
 */
export function registerJobFonts(job: Job, dir: string): void {
  for (const f of job.fonts ?? []) {
    const def = customFontDef(f.key, f.name, f.cap);
    if (!GlobalFonts.has(def.family) && !GlobalFonts.register(readFileSync(path.join(dir, f.file)), def.family)) {
      throw new Error(`The font "${f.name}" could not be read.`);
    }
    addCustomFont(def);
  }
}

// kept across segments so that titles are rasterised once per worker
let compositor: CpuCompositor | null = null;

/** identical signatures give identical pictures, so a still passage is composed once */
function signature(plan: FramePlan): string {
  const groups = plan.transition ? [plan.transition.from, plan.transition.to] : [plan.base];
  const noisy = [...groups.flatMap((g) => g.layers), ...plan.layers].some((l) => l.kind === 'media' && (l.grain > 0 || l.glitch > 0));
  return JSON.stringify(plan, (k, v) => (k === 'time' || k === 'sourceTime' || (k === 'frame' && !noisy) ? undefined : v));
}

export interface SegmentTask {
  dir: string;
  job: Job;
  index: number;
  /** encoder threads */
  threads: number;
}

export async function renderSegment(task: SegmentTask, hooks: SpawnHooks, onFrames: (done: number) => void): Promise<void> {
  const { job, dir, index } = task;
  const { width: W, height: H, project } = job;
  const from = index * job.segmentFrames;
  const to = Math.min(job.frames, from + job.segmentFrames);
  registerFonts();
  registerJobFonts(job, dir);
  compositor ??= new CpuCompositor((w, h) => createCanvas(w, h));
  const measure = createCanvas(16, 16).getContext('2d') as unknown as Ctx;
  const media = mediaMap(job);
  const plans: FramePlan[] = [];
  const first = job.first ?? 0;
  for (let n = from; n < to; n++) plans.push(buildFramePlan(project, media, (first + n) / project.fps, W, H, measure));

  const final = paths.segment(dir, index);
  // a unique name: an encoder left behind by a killed server can never touch this file
  const tmp = `${final}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  const sources = new Sources(job, dir, hooks);
  let writer: FrameWriter | null = null;
  try {
    await sources.scan(plans);
    writer = new FrameWriter(segmentArgs({ width: W, height: H, fps: project.fps, quality: job.quality, threads: task.threads, out: tmp }), hooks);
    // three frame buffers, at most two of them on their way to the encoder
    const ring = [new Uint8Array(W * H * 4), new Uint8Array(W * H * 4), new Uint8Array(W * H * 4)];
    const inFlight: Promise<void>[] = [];
    let slot = -1;
    let previous = '';
    for (let i = 0; i < plans.length; i++) {
      if (hooks.signal.aborted) throw new Error('aborted');
      const plan = plans[i];
      const sig = signature(plan);
      if (sig !== previous) {
        previous = sig;
        slot = (slot + 1) % 3;
        const pictures = await sources.prepare(plan, i);
        compositor.render(plan, (layer) => pictures.get(layer) ?? null, ring[slot]);
      }
      const written = writer.write(ring[slot]);
      written.catch(() => {});
      inFlight.push(written);
      if (inFlight.length >= 2) await inFlight.shift();
      if (i % 5 === 4) onFrames(i + 1);
    }
    for (const w of inFlight) await w;
    await writer.finish();

    const probe = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', tmp], { signal: hooks.signal });
    const frames = Number(probe.stdout.toString().trim().split(',')[0]);
    if (frames !== to - from) throw new Error(`The encoder wrote ${frames} frames instead of ${to - from}.`);
    const fd = openSync(tmp, 'r+');
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, final);
    onFrames(to - from);
  } catch (e) {
    writer?.kill();
    rmSync(tmp, { force: true });
    throw e;
  } finally {
    sources.close();
  }
}
