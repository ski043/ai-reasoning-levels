// Setup step: download the speech model once, so captions work offline afterwards.

import { env, pipeline } from '@huggingface/transformers';
import { CAPTION_DTYPE, CAPTION_MODEL, captionsAvailable } from '../server/captions-model.ts';
import { MODEL_DIR } from '../server/config.ts';

if (captionsAvailable()) {
  console.log('speech model: already present');
  process.exit(0);
}
env.cacheDir = MODEL_DIR;
console.log(`speech model: downloading ${CAPTION_MODEL} (about 200 MB) ...`);
await pipeline('automatic-speech-recognition', CAPTION_MODEL, { dtype: CAPTION_DTYPE });
if (!captionsAvailable()) throw new Error('The download did not produce the expected files.');
console.log('speech model: ready');
process.exit(0);
