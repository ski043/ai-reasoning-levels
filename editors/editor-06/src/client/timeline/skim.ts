// Looking through the video by moving the mouse over the tracks, without a click. Off unless someone turns it on; the
// blade always shows the picture it would cut at.
import { player } from '../engine/player';
import { getProject } from '../state/store';
import { stored } from '../ui';
import { endPeek, isPeeking, peekAt, startPeek } from './peek';
import { isDragging } from './session';

export const skimming = stored('timeline.skim', false);
let active = false;

export function skimTo(time: number, always = false): void {
  // Something else has taken the playhead in the meantime, for example playback.
  if (!isPeeking()) active = false;
  if (!(always || skimming.get()) || player.state.playing || isDragging() || !getProject() || (isPeeking() && !active)) return;
  if (!active) { startPeek(); active = true; }
  peekAt(Math.max(0, time));
}
/** The viewer goes back to the playhead. */
export function hideSkim(): void {
  if (!active) return;
  active = false;
  if (!isPeeking()) return;
  endPeek();
}
