// Fetches the model that turns speech into text on this computer. Without it
// everything works, only captions from speech and the script are missing. It
// gives up after a few minutes. The next run goes on where this one stopped.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const folder = path.resolve(import.meta.dirname, '../assets/speech');
const FILES = [
  { name: 'whisper-small.bin', size: 190085487, sha: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin' },
  { name: 'silero-vad.bin', size: 885098, sha: '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987', url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v6.2.0.bin' },
];
const SILENT_FOR = 30_000;
const LONGEST = 5 * 60_000;
const end = Date.now() + LONGEST;

const sizeOf = async (file) => (existsSync(file) ? (await stat(file)).size : 0);
async function shaOf(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** Goes on where an interrupted download ended. */
async function load({ url, size }, part) {
  const have = await sizeOf(part);
  if (have === size) return;
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(new Error('The connection is too slow.')), Math.max(0, end - Date.now()));
  let timer = setTimeout(() => stop.abort(new Error('The server went silent.')), SILENT_FOR);
  try {
    const res = await fetch(url, { signal: stop.signal, headers: have ? { Range: `bytes=${have}-` } : {} });
    if (!res.ok) throw new Error(`The server answered with ${res.status}.`);
    const body = Readable.fromWeb(res.body);
    body.on('data', () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(new Error('The server went silent.')), SILENT_FOR);
    });
    await pipeline(body, createWriteStream(part, { flags: res.status === 206 ? 'a' : 'w' }), { signal: stop.signal });
  } catch (error) {
    throw stop.signal.aborted ? stop.signal.reason : error;
  } finally {
    clearTimeout(timer);
    clearTimeout(late);
  }
}

await mkdir(folder, { recursive: true });
for (const file of FILES) {
  const target = path.join(folder, file.name);
  if (await sizeOf(target) === file.size) continue;
  const part = `${target}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      await load(file, part);
      if (await shaOf(part) !== file.sha) {
        await rm(part, { force: true });
        throw new Error('The file arrived damaged.');
      }
      await rename(part, target);
      break;
    } catch (error) {
      if (attempt >= 4 || Date.now() > end) {
        console.error(`The speech model could not be fetched: ${error.cause?.message ?? error.message}`);
        process.exit(1);
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
}
