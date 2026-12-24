// While an edge is dragged the viewer shows the frame it is dragged to. The playhead line stays where it was, and
// afterwards the viewer goes back there.
import { frameToTime, timeToFrame } from '@shared/timing';
import { player } from '../engine/player';
import { getProject } from '../state/store';

let home: number | null = null;
/** Called when the line's place has changed without the player. */
const listeners = new Set<() => void>();

/** Frame the playhead line belongs to: usually the player's. */
export const heldFrame = (): number => home ?? player.state.frame;
export const heldTime = (): number => { const p = getProject(); return p ? frameToTime(heldFrame(), p.fps) : 0; };
export const isPeeking = (): boolean => home !== null;

export function startPeek(): void {
  if (player.state.playing) player.pause();
  home ??= player.state.frame;
}
/** The playhead goes back to this moment instead, because what was under it has moved there. */
export function moveHome(time: number): void {
  const p = getProject();
  if (home === null || !p) return;
  home = Math.max(0, timeToFrame(time, p.fps));
  listeners.forEach((f) => f());
}
/** Shows the picture at this moment of the timeline. */
export function peekAt(time: number): void {
  const p = getProject();
  if (home === null || !p) return;
  const frame = Math.max(0, timeToFrame(time, p.fps));
  if (frame !== player.state.frame) player.seek(frame, { scrub: true });
}
export function endPeek(): void {
  if (home === null) return;
  const back = home;
  if (player.state.frame !== back) player.seek(back);
  home = null;
  listeners.forEach((f) => f());
}
/** The player stays where it is, and the line goes there. */
export function keepPeek(): void {
  if (home === null) return;
  home = null;
  listeners.forEach((f) => f());
}
export const onHeld = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
