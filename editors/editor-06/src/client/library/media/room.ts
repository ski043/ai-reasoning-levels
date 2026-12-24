// Tells when previews are not getting on because the disk of the server is full. The server goes on by itself as soon
// as there is room again; until then the tiles say what they are waiting for.
import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@shared/types';
import { api } from '../../state/api';

const EVERY = 10_000;
/** Bytes. Making previews needs some room at a time, and the server never uses the last bit. */
const LITTLE = 400e6;

export const isPreparing = (m: MediaItem): boolean => m.derived.audio === 'pending' || m.derived.video === 'pending';

/** True when none of the files got any further since the last look. */
export const standsStill = (before: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): boolean => now.size > 0 && [...now].every(([id, progress]) => before.get(id) === progress);

export function useLacksRoom(files: readonly MediaItem[]): boolean {
  const [lacks, setLacks] = useState(false), latest = useRef(files), any = files.some(isPreparing);
  latest.current = files;
  useEffect(() => {
    if (!any) return;
    let before = new Map<string, number>(), gone = false;
    const look = async () => {
      const now = new Map(latest.current.filter(isPreparing).map((m) => [m.id, m.derived.progress])), still = standsStill(before, now);
      before = now;
      const free = still ? await api.storage().then((s) => s.free, () => Infinity) : Infinity;
      if (!gone) setLacks(free < LITTLE);
    };
    const timer = setInterval(() => void look(), EVERY);
    void look();
    return () => { gone = true; clearInterval(timer); setLacks(false); };
  }, [any]);
  return lacks;
}
