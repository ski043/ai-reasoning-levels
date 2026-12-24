/**
 * Renders one piece of an export in its own process, so that the server stays
 * responsive and a crash cannot take it down.
 */
import { once } from 'node:events';
import sharp from 'sharp';
import { SceneRenderer } from './env.ts';
import { mixToFile } from './mix.ts';
import { killChildren, spawnTracked } from '../ffmpeg.ts';
import { BT709_FRAMES, BT709_TAGS } from '../video.ts';
import { fpsRational } from '../../shared/timeline.ts';
import type { RenderJob } from './jobs.ts';

const send = (message: unknown) => { process.send?.(message); };

async function renderSegment(job: Extract<RenderJob, { type: 'segment' }>): Promise<void> {
  const renderer = new SceneRenderer(job.project, job.media);
  const { W, H } = renderer;
  const [num, den] = fpsRational(job.project.fps);
  const timescale = num >= 1000 ? num : num * 1000;
  const odd = W % 2 || H % 2;
  const crf = job.quality === 'high' ? '16' : job.quality === 'small' ? '26' : '20';
  const encoder = spawnTracked('ffmpeg', [
    '-hide_banner', '-nostdin', '-v', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', `${num}/${den}`, '-i', 'pipe:0',
    '-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=${odd ? 'yuv444p' : 'yuv420p'},${BT709_FRAMES}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-bf', '2', '-g', String(Math.round(job.project.fps * 2)),
    '-threads', String(job.threads), ...BT709_TAGS, '-video_track_timescale', String(timescale), '-f', 'mp4', job.out,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  let error = '';
  encoder.stderr!.on('data', (d) => { error = (error + d).slice(-4000); });
  const closed = once(encoder, 'close');
  let broken = false;
  encoder.stdin!.on('error', () => { broken = true; });
  try {
    for (let n = job.from; n < job.to; n++) {
      const frame = await renderer.render(n);
      if (broken) break;
      if (!encoder.stdin!.write(frame)) await Promise.race([once(encoder.stdin!, 'drain'), closed]);
      if ((n - job.from) % 5 === 4) send({ frames: n - job.from + 1 });
    }
    encoder.stdin!.end();
    const [code] = await closed;
    if (code !== 0 || broken) throw new Error(`Encoding failed: ${error.trim().split('\n').slice(-3).join(' | ')}`);
  } finally {
    renderer.close();
  }
}

async function renderStill(job: Extract<RenderJob, { type: 'still' }>): Promise<void> {
  const renderer = new SceneRenderer(job.project, job.media);
  try {
    const data = await renderer.render(job.frame);
    await sharp(data, { raw: { width: renderer.W, height: renderer.H, channels: 4 } }).png().toFile(job.out);
  } finally {
    renderer.close();
  }
}

async function run(job: RenderJob): Promise<void> {
  if (job.type === 'segment') return renderSegment(job);
  if (job.type === 'still') return renderStill(job);
  const byId = new Map(job.media.map((r) => [r.id, r]));
  let last = 0;
  mixToFile(job.project, (id) => {
    const r = byId.get(id);
    return r && { id, type: r.type, width: r.info.width, height: r.info.height, duration: r.info.duration, hasAudio: r.info.hasAudio };
  }, job.out, job.samples, (p) => {
    if (p - last > 0.05) { last = p; send({ part: p }); }
  });
}

const stop = () => { killChildren('SIGKILL'); process.exit(1); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('disconnect', stop); // the server is gone

process.once('message', (job: RenderJob) => {
  run(job).then(
    () => process.send!({ done: true }, undefined, undefined, () => process.exit(0)),
    (err: Error) => {
      killChildren('SIGKILL');
      process.send!({ error: err.message }, undefined, undefined, () => process.exit(1));
    },
  );
});
