// Waveforms of media files, as the server prepared them.
import { useEffect, useState } from 'react';
import type { MediaItem } from '@shared/types';
import { api } from '../../state/api';
import { barsOf } from './bars';

const loading = new Map<string, Promise<Uint8Array>>();
const KEPT = 12;
/** Peak and average, 100 pairs per second. The ones used last stay in memory. */
export function peaksOf(mediaId: string): Promise<Uint8Array> {
  const known = loading.get(mediaId), run = known ?? api.peaks(mediaId);
  loading.delete(mediaId);
  loading.set(mediaId, run);
  if (!known) run.catch(() => loading.delete(mediaId));
  if (loading.size > KEPT) loading.delete(loading.keys().next().value!);
  return run;
}

const BARS = 120;
const bars = new Map<string, Uint8Array>();
/** The whole file in a few bars, for its tile. null until it is there. */
export function useBars(m: MediaItem): Uint8Array | null {
  const [shown, setShown] = useState(() => bars.get(m.id) ?? null), ready = m.hasAudio && m.derived.audio === 'ready';
  useEffect(() => {
    if (bars.has(m.id)) { setShown(bars.get(m.id)!); return; }
    if (!ready) { setShown(null); return; }
    let gone = false;
    peaksOf(m.id).then((peaks) => {
      const b = barsOf(peaks.length >> 1, BARS, (i) => peaks[2 * i]);
      bars.set(m.id, b);
      if (!gone) setShown(b);
    }, () => { /* the tile keeps its icon */ });
    return () => { gone = true; };
  }, [m.id, ready]);
  return shown;
}
