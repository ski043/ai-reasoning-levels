// Downloads the speech recognition model used for auto captions into ./models.
// Runs during setup.sh. The app itself never needs the network.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modelsDir = path.join(root, 'models');
export const ASR_MODEL = 'onnx-community/whisper-base_timestamped';
export const ASR_DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q4' };

const FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model.onnx',
  'onnx/decoder_model_merged_q4.onnx',
];

async function download(url, dest) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      for await (const chunk of res.body) {
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      }
      await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
      fs.renameSync(tmp, dest);
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

const base = path.join(modelsDir, ASR_MODEL);
let fetched = 0;
for (const file of FILES) {
  const dest = path.join(base, file);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) continue;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  process.stdout.write(`  downloading ${file} ... `);
  await download(`https://huggingface.co/${ASR_MODEL}/resolve/main/${file}`, dest);
  console.log(`${(fs.statSync(dest).size / 1e6).toFixed(1)} MB`);
  fetched++;
}
console.log(fetched ? 'Speech model ready.' : 'Speech model already present.');
