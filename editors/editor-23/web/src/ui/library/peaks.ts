// Waveform data of a file, fetched once.
import { api } from '../../api.ts';

const cache = new Map<string, Promise<Uint8Array>>();

export function loadPeaks(id: string): Promise<Uint8Array> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(api.mediaUrl(id, 'peaks')).then(async (r) => {
      if (!r.ok) throw new Error('no peaks');
      return new Uint8Array(await r.arrayBuffer());
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
