// The built-in sounds. Adding one uploads it like any other file, so the project and the export
// treat it no differently.

import { addMedia } from './actions.ts';
import { useEditor } from './state/editor.ts';
import { uploadFiles } from './state/media.ts';

export interface Sound {
  id: string;
  name: string;
  kind: 'sfx' | 'music';
  file: string;
  duration: number;
  mood: string;
}

let list: Promise<Sound[]> | null = null;
export const sounds = () => (list ??= fetch('/library/index.json').then((r) => r.json() as Promise<Sound[]>));

const adding = new Map<string, Promise<string | null>>();

async function mediaFor(sound: Sound): Promise<string | null> {
  const name = `${sound.name}.wav`;
  const have = useEditor.getState().media.find((m) => m.name === name && m.type === 'audio');
  if (have) return have.id;
  let p = adding.get(sound.id);
  if (!p) {
    p = (async () => {
      const blob = await (await fetch(`/library/${sound.file}`)).blob();
      const [job] = uploadFiles([{ blob, name }]);
      return (await job!.done)?.id ?? null;
    })().finally(() => adding.delete(sound.id));
    adding.set(sound.id, p);
  }
  return p;
}

export async function addLibrarySound(id: string, at: { time?: number; track?: number } = {}): Promise<void> {
  const sound = (await sounds()).find((s) => s.id === id);
  if (!sound) return;
  const media = await mediaFor(sound);
  if (!media) return;
  const music = sound.kind === 'music';
  addMedia(media, {
    time: at.time,
    where: { kind: 'audio', track: at.track ?? (music ? 2 : 1) },
    // Music comes in quieter and steps back by itself while someone speaks.
    extra: music ? { role: 'music', volume: 0.5, duck: 0.6, fadeIn: 0.5, fadeOut: 1.5 } : { role: 'sfx' },
  });
}
