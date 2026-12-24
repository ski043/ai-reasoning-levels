// Making some of the sounds takes most of a second, so it happens off the page.
import { sfxToWav } from '@shared/audio';
import { barsOf } from '../common/bars';

export interface MadeSound { id: string; wav: ArrayBuffer; bars: Uint8Array }

const HEADER = 44, BARS = 96;
self.onmessage = (e: MessageEvent<string>) => {
  const wav = sfxToWav(e.data).buffer, samples = new Int16Array(wav, HEADER), n = Math.floor(samples.length / 2);
  const bars = barsOf(n, BARS, (i) => Math.max(Math.abs(samples[2 * i]), Math.abs(samples[2 * i + 1])) / 128);
  (self as unknown as Worker).postMessage({ id: e.data, wav, bars } satisfies MadeSound, [wav]);
};
