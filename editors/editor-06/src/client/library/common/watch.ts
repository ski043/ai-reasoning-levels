import { timeToFrame } from '@shared/timing';
import { player } from '../../engine/player';
import { getProject } from '../../state/store';
import { stored } from '../../ui';

/** Whether a transition is shown right after it was added. */
export const playAfterAdding = stored('library.play-after-adding', true);

let stop: (() => void) | null = null;
/** The playhead is only away to show something and comes back by itself. */
export const isWatching = (): boolean => stop !== null;
/** Plays the seconds around a moment once and goes back to where the playhead was, unless somebody takes over. */
export function playAround(from: number, to: number): void {
  const p = getProject();
  if (!p || player.state.playing) return;
  stop?.();
  const back = player.state.frame, start = Math.max(0, timeToFrame(from, p.fps)), end = timeToFrame(to, p.fps);
  if (end - start < 2) return;
  player.setRange({ start, end });
  player.seek(start);
  player.play();
  const off = player.subscribe((s) => {
    if (s.playing) return;
    stop?.();
    if (s.frame >= end - 2) player.seek(back);
  });
  stop = () => { off(); player.setRange(null); stop = null; };
}
