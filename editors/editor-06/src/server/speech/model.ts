// Finds the speech models on the disk. scripts/get-speech-model.mjs puts them there, from the same list.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { appRoot } from '../static';
import list from './models.json';

/** The folders of the model that writes and of the one that finds voices. */
export interface Model { name: string; whisper: string; voice: string }

const sizeOf = (path: string) => statSync(path, { throwIfNoEntry: false })?.size;

/** Not every computer has a build of the library that runs the models. */
const canRun = () => sizeOf(join(appRoot, 'node_modules/onnxruntime-node/bin/napi-v6', process.platform, process.arch, 'onnxruntime_binding.node')) !== undefined;

/** The best model that is completely there. SPEECH_MODELS names another folder to look in. */
export function findModel(): Model | null {
  const root = process.env.SPEECH_MODELS || join(appRoot, 'assets/speech');
  const isThere = (m: (typeof list)['voice']) => m.files.every((f) => sizeOf(join(root, m.folder, f.path)) === f.size);
  const best = [list.small, list.base].find(isThere);
  if (!best || !isThere(list.voice) || !canRun()) return null;
  return { name: best.name, whisper: join(root, best.folder), voice: join(root, list.voice.folder) };
}
