// Sound effects are made in the browser and uploaded the first time one is used. After that the file is used again.
import { SFX, type SfxInfo } from '@shared/audio';
import type { MediaItem } from '@shared/types';
import { api } from '../../state/api';
import { addMediaItem, mediaList } from '../../state/store';
import type { MadeSound } from '../audio/sfx.worker';

export const findSfx = (id: string): SfxInfo | undefined => SFX.find((s) => s.id === id);

export interface SfxSound { wav: Blob; url: string; /** For the waveform, 0..255. */ bars: Uint8Array }
const waiting = new Map<string, { resolve(s: SfxSound): void; reject(e: Error): void }>();
const sounds = new Map<string, Promise<SfxSound>>();
let worker: Worker | null = null;

function maker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../audio/sfx.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<MadeSound>) => {
    const { id, wav: samples, bars } = e.data, wav = new Blob([samples], { type: 'audio/wav' });
    waiting.get(id)?.resolve({ wav, url: URL.createObjectURL(wav), bars });
    waiting.delete(id);
  };
  worker.onerror = () => {
    for (const [id, w] of waiting) { sounds.delete(id); w.reject(new Error('The sound could not be made.')); }
    waiting.clear();
    worker = null;
  };
  return worker;
}
/** Makes a sound, once per page. */
export function sfxSound(id: string): Promise<SfxSound> {
  let sound = sounds.get(id);
  if (!sound) {
    sound = new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); maker().postMessage(id); });
    sounds.set(id, sound);
  }
  return sound;
}

const fileName = (s: SfxInfo) => `${s.name}.wav`;
/** 44 bytes of header and 4 bytes per sample. */
const fileSize = (s: SfxInfo) => 44 + 4 * Math.round(s.seconds * 48000);

/** The file made from this sound earlier, in this project or another one. The name alone could be somebody's own file. */
export function uploadedSfx(s: SfxInfo): MediaItem | undefined {
  return mediaList().find((m) => m.type === 'audio' && m.name === fileName(s) && Math.abs(m.size - fileSize(s)) <= 8);
}

const uploading = new Map<string, Promise<MediaItem>>();
/** The sound as a media file. Rejects with an ApiError when it cannot be uploaded. */
export function sfxMedia(id: string): Promise<MediaItem> {
  const s = findSfx(id);
  if (!s) return Promise.reject(new Error('This sound does not exist any more.'));
  const known = uploadedSfx(s);
  if (known) return Promise.resolve(known);
  let run = uploading.get(id);
  if (!run) {
    run = sfxSound(id).then(({ wav }) => api.upload(wav, { name: fileName(s) }))
      .then((item) => { addMediaItem(item); return item; })
      .finally(() => uploading.delete(id));
    uploading.set(id, run);
  }
  return run;
}
