// Fetches the speech recognition into assets/speech, as far as it is not there yet.
//   node scripts/get-speech-model.mjs          Whisper base, 80 MB
//   node scripts/get-speech-model.mjs small    Whisper small, 250 MB: fewer mistakes, but slower. Used instead of base.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const models = JSON.parse(await readFile(join(root, 'src/server/speech/models.json'), 'utf8'));
const HOST = process.env.SPEECH_MODEL_HOST || 'https://huggingface.co';
const target = process.env.SPEECH_MODELS || join(root, 'assets/speech');
const TRIES = 4;
/** Without any data for so long the connection counts as lost. */
const STALLED = 30_000;
/** For everything together. */
const LIMIT = 30 * 60_000;
const over = AbortSignal.timeout(LIMIT);

const sizeOf = async (path) => (await stat(path).catch(() => null))?.size ?? 0;
const MB = (bytes) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0);

async function isRight(path, { size, sha256 }) {
  if ((await sizeOf(path)) !== size) return false;
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex') === sha256;
}

/** Adds what is missing to `part`. */
async function load(url, part, size, onData) {
  let have = await sizeOf(part);
  const stalled = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stalled.abort(new Error('no data for 30 seconds')), STALLED); };
  alive();
  try {
    const answer = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: AbortSignal.any([over, stalled.signal]) });
    if (!answer.ok) throw new Error(`the server answered ${answer.status}`);
    if (answer.status !== 206) have = 0;
    const file = await open(part, have ? 'a' : 'w');
    try {
      for await (const chunk of answer.body) {
        alive();
        have += chunk.length;
        if (have > size) throw new Error('the file is larger than it should be');
        await file.appendFile(chunk);
        onData(have);
      }
      await file.sync();
    } finally { await file.close(); }
  } finally { clearTimeout(timer); }
}

async function get(model, file) {
  const path = join(target, model.folder, file.path), part = `${path}.part`;
  if (await isRight(path, file)) return;
  await mkdir(dirname(path), { recursive: true });
  await rm(part, { force: true });
  const label = `${model.name}, ${file.path.split('/').at(-1)}`;
  let told = -1;
  const progress = (have) => {
    if (file.size < 100_000) return;
    // One line that counts in a terminal, a few lines in a log.
    const step = process.stdout.isTTY ? 1 : 25, percent = Math.floor((have / file.size) * 100);
    if (Math.floor(percent / step) === told) return;
    told = Math.floor(percent / step);
    process.stdout.write(`${process.stdout.isTTY ? '\r' : ''}${label}: ${MB(have)} of ${MB(file.size)} MB${process.stdout.isTTY && have < file.size ? '' : '\n'}`);
  };
  for (let tries = 1; ; tries++) {
    try {
      await load(`${HOST}/${model.repository}/resolve/${model.revision}/${file.path}`, part, file.size, progress);
      if (!(await isRight(part, file))) { await rm(part, { force: true }); throw new Error('the file arrived damaged'); }
      await rename(part, path);
      return;
    } catch (e) {
      if (tries === TRIES || over.aborted) { await rm(part, { force: true }); throw new Error(`${label}: ${e.cause?.code ?? e.message}`); }
      await sleep(1000 * 2 ** tries);
    }
  }
}

const choice = process.argv[2] ?? 'base';
if (choice !== 'base' && choice !== 'small') {
  console.error('Usage: node scripts/get-speech-model.mjs [base|small]');
  process.exit(2);
}
try {
  for (const model of [models.voice, models[choice]]) for (const file of model.files) await get(model, file);
  console.log(`Speech recognition is ready (${models[choice].name}).`);
} catch (e) {
  console.error(`Speech recognition is missing (${e.message}). Everything else works. Get it later with: node scripts/get-speech-model.mjs${choice === 'base' ? '' : ` ${choice}`}`);
  process.exitCode = 1;
}
