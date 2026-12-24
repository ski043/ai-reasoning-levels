// Listening to a sound in the library: one at a time, and never together with the timeline.
import { create } from 'zustand';
import type { MediaItem } from '@shared/types';
import { player } from '../../engine/player';
import { messageOf, urls } from '../../state/api';
import { notify } from '../../state/store';
import { PreparedSound } from './prepared-sound';

/** `id` of the sound that plays now. */
const useStore = create<{ id: string | null }>()(() => ({ id: null }));
export const useListening = (id: string): boolean => useStore((s) => s.id === id);

let element: HTMLAudioElement | null = null, prepared: PreparedSound | null = null;
let turn = 0;

export function stopListening(): void {
  turn++;
  element?.pause();
  prepared?.close();
  prepared = null;
  if (useStore.getState().id) useStore.setState({ id: null });
}
player.subscribe((s) => { if (s.playing && useStore.getState().id) stopListening(); });

/** How much of the sound has been played, 0..1. */
export function listenedPart(): number {
  const time = prepared?.time ?? element?.currentTime ?? 0, length = prepared?.duration ?? element?.duration ?? 0;
  return length > 0 && Number.isFinite(length) ? Math.min(1, time / length) : 0;
}

async function start(id: string, from: number, open: () => Promise<string | MediaItem>): Promise<void> {
  stopListening();
  const mine = turn;
  player.pause();
  useStore.setState({ id });
  const over = () => { if (turn === mine) stopListening(); };
  try {
    const source = await open();
    if (turn !== mine) return;
    const url = typeof source === 'string' ? source : urls.mediaFile(source.id);
    element ??= new Audio();
    element.volume = player.state.volume;
    element.onended = over;
    element.src = url;
    if (from) element.currentTime = from;
    try { await element.play(); } catch (e) {
      // The browser does not know this kind of file: the prepared samples do.
      if (turn !== mine || typeof source === 'string') { if (turn === mine) throw e; return; }
      prepared = new PreparedSound(source, { onEnd: over, volume: player.state.volume });
      prepared.seek(from);
      await prepared.play();
    }
  } catch (e) {
    if (turn !== mine) return;
    over();
    notify({ kind: 'error', key: 'library', text: `This sound cannot be played. ${messageOf(e)}` });
  }
}

/** Plays a sound, or stops it when it plays already. */
export function toggleListening(id: string, open: () => Promise<string | MediaItem>, from = 0): void {
  if (useStore.getState().id === id) stopListening(); else void start(id, from, open);
}
export const toggleFile = (m: MediaItem, from = 0): void => toggleListening(m.id, () => Promise.resolve(m), from);
