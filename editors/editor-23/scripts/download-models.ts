// Makes sure the speech model for captions is in MODEL_DIR and really loads.
// Run by setup.sh; needs the internet only when something is missing or broken.
// Exit code 0: captions will work offline. Anything else: they will not.
import { existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { MODEL_DIR } from '../server/config.ts';
import { MODEL_ID, REQUIRED_FILES, loadSpeechModel, missingModelFiles } from '../server/captions/model.ts';

const threads = 4;
const folder = path.join(MODEL_DIR, MODEL_ID);

/** load from disk only and read a second of silence with it */
async function check(): Promise<void> {
  const missing = missingModelFiles(MODEL_DIR);
  if (missing.length) throw new Error(`missing or incomplete: ${missing.join(', ')}`);
  const model = await loadSpeechModel(MODEL_DIR, { threads });
  try {
    await model.transcribe(new Float32Array(16000), 'en');
  } finally {
    await model.dispose();
  }
}

/** print a line for every file, every 20 % */
function reporter(): (p: { status?: string; file?: string; progress?: number }) => void {
  const shown = new Map<string, number>();
  return ({ status, file, progress }) => {
    if (status !== 'progress' || !file || progress === undefined) return;
    const step = Math.floor(progress / 20) * 20;
    if ((shown.get(file) ?? -1) >= step) return;
    shown.set(file, step);
    console.log(`  ${file}: ${step}%`);
  };
}

async function download(): Promise<void> {
  // Files already on disk are not fetched again, so broken ones must step aside.
  // They come back if the download fails: it may not have been their fault.
  const aside: string[] = [];
  const bad = new Set(missingModelFiles(MODEL_DIR));
  for (const [name, smallest] of REQUIRED_FILES) {
    const file = path.join(folder, name);
    // Small files are cheap to fetch again. The large ones step aside only when they
    // are visibly cut short, or when nothing is short and the model still fails.
    if (!existsSync(file) || !(bad.has(name) || smallest < 1_000_000 || bad.size === 0)) continue;
    renameSync(file, `${file}.old`);
    aside.push(file);
  }
  try {
    const model = await loadSpeechModel(MODEL_DIR, { threads, allowRemote: true, onDownload: reporter() });
    await model.dispose();
    for (const file of aside) rmSync(`${file}.old`, { force: true });
  } catch (error) {
    for (const file of aside) if (!existsSync(file)) renameSync(`${file}.old`, file);
    throw error;
  }
}

try {
  try {
    await check();
    console.log(`Speech model ready: ${folder}`);
  } catch (problem) {
    console.log(`Speech model is not usable yet (${(problem as Error).message.split('\n')[0]})`);
    console.log(`Downloading ${MODEL_ID} (about 140 MB)...`);
    await download();
    await check();
    console.log(`Speech model downloaded and checked: ${folder}`);
  }
} catch (error) {
  const cause = (error as Error & { cause?: Error }).cause?.message;
  console.error(`\nCould not set up the speech model: ${(error as Error).message}${cause ? ` (${cause})` : ''}`);
  console.error('Captions need it. Check the internet connection and free disk space, then run setup again.');
  // not process.exit(): ONNX Runtime must be allowed to shut down
  process.exitCode = 1;
}
