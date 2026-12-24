// Tools that listen to the sound of items: beats, equal loudness.
import type { AnyItem, Clip } from '@shared/types';
import type { Beats } from '@shared/audio';
import { NAMES } from '../app/words';
import { addMarkers, beatTimes, normaliseVolume, setProps, type Placed } from '../edit/ops';
import { api, messageOf, urls } from '../state/api';
import { quiet } from '../state/elsewhere';
import { commit, getMedia, getProject, notify, useEditor } from '../state/store';
import { mediaOf, soundOf } from './facts';

export const withSound = (items: Placed[]): Placed[] => items.filter((x) => soundOf(x.item, mediaOf(x.item)) === 'on');
const idsOf = (items: Placed[]) => items.map((x) => x.id);

export function normalise(items: Placed[]): void {
  const usable = withSound(items), unknown = usable.filter((x) => mediaOf(x.item)?.loudness == null);
  if (unknown.length === usable.length) { notify({ kind: 'info', key: 'normalise', text: 'The sound is still being measured. Try again in a moment.' }); return; }
  const done = commit(NAMES.loudness, (p) => normaliseVolume(p, idsOf(usable), getMedia));
  if (!done) notify({ kind: 'info', key: 'normalise', text: 'The volume already fits.' });
}
export function toggleMuted(items: Placed[]): void {
  const some = items.filter((x) => soundOf(x.item, mediaOf(x.item)) !== 'none'), mute = some.some((x) => !(x.item as Clip).muted);
  commit(mute ? 'Mute' : 'Unmute', (p) => setProps(p, idsOf(some), { muted: mute || undefined }));
}

// ---------------------------------------------------------------- beats

/** Longer recordings are analysed from their waveform: the whole sound would be hundreds of megabytes. */
const FULL_ANALYSIS = 12 * 60;

async function findBeats(mediaId: string, duration: number): Promise<Beats> {
  let data: Int16Array | Uint8Array;
  if (duration <= FULL_ANALYSIS) {
    const res = await fetch(urls.audio(mediaId));
    if (!res.ok) throw new Error('The sound of this file is not ready yet.');
    const bytes = await res.arrayBuffer();
    data = new Int16Array(bytes, 0, bytes.byteLength >> 1);
  } else data = await api.peaks(mediaId);
  const worker = new Worker(new URL('./beats.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Beats>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Beats>) => resolve(e.data);
      worker.onerror = () => reject(new Error('The sound could not be analysed.'));
      worker.postMessage(data, [data.buffer]);
    });
  } finally { worker.terminate(); }
}

/** Finds the beat of a song and keeps it with every item made from the same file. */
export async function detectBeatsOf(x: Placed): Promise<void> {
  const media = mediaOf(x.item), project = getProject()?.id;
  if (!media || !project) return;
  notify({ kind: 'info', key: 'beats', text: `Listening for the beat of ${media.name}` });
  try {
    const { beats, bpm } = await findBeats(media.id, media.duration ?? 0);
    await quiet();
    const now = getProject();
    if (now?.id !== project) return;
    if (!beats.length) { notify({ kind: 'info', key: 'beats', text: `${media.name} has no steady beat.` }); return; }
    const same = (list: { id: string; mediaId?: string }[]) => list.filter((i) => i.mediaId === media.id).map((i) => i.id);
    const ids = [...same(now.audio), ...same(now.clips), ...same(now.overlays ?? [])];
    // Tenths of a millisecond are more than enough and keep the project small.
    commit(NAMES.beats, (p) => setProps(p, ids, { beats: beats.map((b) => Math.round(b * 1e4) / 1e4) }));
    if (!useEditor.getState().ui.snapping) notify({ kind: 'info', key: 'beats', text: `${Math.round(bpm)} beats per minute. Turn on snapping to cut on the beat.` });
    else notify({ kind: 'info', key: 'beats', text: `${Math.round(bpm)} beats per minute. Edges and the blade now stick to the beat.` });
  } catch (e) { notify({ kind: 'error', key: 'beats', text: messageOf(e) }); }
}
export const hasBeats = (item: AnyItem): boolean => !!(item as Clip).beats?.length;
export const forgetBeats = (items: Placed[]): void => { commit('Remove beats', (p) => setProps(p, idsOf(items), { beats: undefined })); };
export const markBeats = (x: Placed): void => { commit('Add markers on the beat', (p) => addMarkers(p, beatTimes(x.item))); };
