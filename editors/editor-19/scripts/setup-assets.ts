// Copies fonts and downloads the speech model. Run by setup.sh.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FONTS } from '../shared/fonts.ts';
import { MODELS, ROOT } from '../server/config.ts';

const out = join(ROOT, 'public/fonts');
mkdirSync(out, { recursive: true });
for (const f of FONTS) copyFileSync(join(ROOT, 'node_modules', f.pkg), join(out, f.file));
console.log('Fonts ready');

if (!process.argv.includes('--no-model')) {
  try {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.cacheDir = MODELS;
    const { MODEL, MODEL_DTYPE } = await import('../server/transcribe-model.ts');
    await pipeline('automatic-speech-recognition', MODEL, { dtype: MODEL_DTYPE });
    console.log('Speech model ready (used for automatic captions)');
  } catch (e: any) {
    console.warn('Could not download the speech model; automatic captions will be unavailable:', e.message);
  }
}
