/** Download the speech model into ./models once, during setup. */
import fs from 'node:fs';
import path from 'node:path';
import { MODEL_DIR } from '../server/config.ts';
import { loadPipeline, speechAvailable } from '../server/speech-model.ts';

if (speechAvailable()) console.log('Speech model already present.');
else {
  console.log('Downloading the speech model for automatic captions...');
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const pipe = await loadPipeline(true);
  await pipe.dispose?.();
  fs.writeFileSync(path.join(MODEL_DIR, 'ready'), new Date().toISOString());
  console.log('Speech model ready.');
}
