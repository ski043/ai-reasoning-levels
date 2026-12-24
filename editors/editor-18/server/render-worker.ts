/** A separate process per export, so a crash or a heavy render never stops the server. */
import { exportStore } from './db.ts';
import { renderVideo } from './render.ts';
import { killChildren } from './ffmpeg.ts';

const [id, output] = process.argv.slice(2);
const stop = () => { killChildren(); process.exit(1); };
process.on('disconnect', stop); // the server is gone
process.on('SIGTERM', stop);

try {
  const job = exportStore.get(id);
  if (!job) throw new Error('Export not found.');
  let last = 0;
  await renderVideo(job.snapshot, job.media, output, job.quality, (p) => {
    if (p - last >= 0.004) { last = p; process.send?.({ progress: p }); }
  });
  process.send?.({ done: true }, () => process.exit(0));
} catch (e) {
  console.error(e);
  killChildren();
  process.send?.({ error: (e as Error).message }, () => process.exit(1));
}
