// The switches in front of the tracks, for the command search.
import { Eye, Headphones, Lock, VolumeX, type LucideIcon } from 'lucide-react';
import type { TrackMeta } from '@shared/types';
import { setTrack, trackRows, type TrackRow } from '../../edit/ops';
import { commit, getProject } from '../../state/store';
import { rowName } from '../../timeline/layout';
import type { Entry } from './entry';

interface Flag { name: keyof Pick<TrackMeta, 'muted' | 'solo' | 'hidden' | 'locked'>; on: string; off: string; also: string; icon: LucideIcon; fits(r: TrackRow): boolean }
const FLAGS: Flag[] = [
  { name: 'solo', on: 'Hear only', off: 'Stop hearing only', also: 'solo listen sound alone track', icon: Headphones, fits: (r) => r.lane !== 'v' },
  { name: 'muted', on: 'Mute', off: 'Unmute', also: 'silence sound track', icon: VolumeX, fits: () => true },
  { name: 'hidden', on: 'Hide', off: 'Show', also: 'picture eye visible track', icon: Eye, fits: (r) => r.lane !== 'a' },
  { name: 'locked', on: 'Lock', off: 'Unlock', also: 'protect track', icon: Lock, fits: () => true },
];

export function tracks(): Entry[] {
  const p = getProject();
  return !p ? [] : FLAGS.flatMap((f) => trackRows(p).filter(f.fits).map((r): Entry => {
    const on = !!r.meta[f.name], what = on ? f.off : f.on;
    return { id: `track-${f.name}-${r.key}`, label: `${what} track ${rowName(r)}`, group: 'Track', also: f.also, icon: f.icon, checked: on, run: () => { commit(`${what} track`, (q) => setTrack(q, r.key, { [f.name]: !on })); } };
  }));
}
