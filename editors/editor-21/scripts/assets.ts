// Build step: copy the bundled fonts and synthesise the sound library (all original, no samples).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONTS, SUBSETS, fontFile } from '../shared/fonts.ts';
import { music, sounds } from './synth.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontDir = path.join(root, 'assets', 'fonts');
const libDir = path.join(root, 'assets', 'library');
fs.mkdirSync(fontDir, { recursive: true });
fs.mkdirSync(libDir, { recursive: true });

const fonts: string[] = [];
for (const family of FONTS) {
  for (const weight of family.weights) {
    for (const italic of family.italic ? [false, true] : [false]) {
      for (const subset of SUBSETS) {
        const name = fontFile(family.id, subset, weight, italic);
        const from = path.join(root, 'node_modules', '@fontsource', family.id, 'files', name);
        if (!fs.existsSync(from)) continue;
        fs.copyFileSync(from, path.join(fontDir, name));
        fonts.push(name);
      }
    }
  }
}
fs.writeFileSync(path.join(fontDir, 'index.json'), JSON.stringify(fonts));
console.log(`fonts: ${fonts.length} files`);

const RATE = 48000;
function wav(left: Float32Array, right: Float32Array): Buffer {
  let peak = 1e-9;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
  const gain = 0.89 / peak;
  const data = Buffer.alloc(44 + left.length * 4);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + left.length * 4, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(left.length * 4, 40);
  for (let i = 0; i < left.length; i++) {
    data.writeInt16LE(Math.round(left[i]! * gain * 32767), 44 + i * 4);
    data.writeInt16LE(Math.round(right[i]! * gain * 32767), 46 + i * 4);
  }
  return data;
}

const index: { id: string; name: string; kind: 'sfx' | 'music'; file: string; duration: number; mood: string }[] = [];
for (const [kind, list] of [['sfx', sounds], ['music', music]] as const) {
  for (const sound of list) {
    const [l, r] = sound.render();
    fs.writeFileSync(path.join(libDir, `${sound.id}.wav`), wav(l, r));
    index.push({ id: sound.id, name: sound.name, kind, file: `${sound.id}.wav`, duration: l.length / RATE, mood: sound.mood });
  }
}
fs.writeFileSync(path.join(libDir, 'index.json'), JSON.stringify(index));
console.log(`sound library: ${index.length} sounds`);
