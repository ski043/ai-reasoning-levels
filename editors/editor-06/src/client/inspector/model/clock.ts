// The playhead for values on screen: every move while paused, but only ten times a second while playing, so that
// numbers that follow keyframes do not cost the playback anything.
import { useSyncExternalStore } from 'react';
import { frameToTime } from '@shared/timing';
import type { Project } from '@shared/types';
import { player } from '../../engine/player';
import { useEditor } from '../../state/store';

const PLAYING = 100, SCRUBBING = 30;
const listeners = new Set<() => void>();
let shown = player.state.frame, last = 0, timer = 0;

function show(): void {
  timer = 0;
  last = performance.now();
  if (player.state.frame === shown) return;
  shown = player.state.frame;
  listeners.forEach((f) => f());
}
player.subscribe((s) => {
  if (timer || s.frame === shown) return;
  const wait = last + (s.playing ? PLAYING : SCRUBBING) - performance.now();
  if (wait <= 0) show(); else timer = window.setTimeout(show, wait);
});

const onClock = (fn: () => void): (() => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const subscribe = (fn: () => void) => {
  const off = [onClock(fn), useEditor.subscribe(fn)];
  return () => off.forEach((f) => f());
};

/** Something worked out from the project at the playhead. `pick` must return a plain value. */
export const useAtPlayhead = <T extends string | number | boolean | null>(pick: (p: Project, time: number) => T, none: T): T =>
  useSyncExternalStore(subscribe, () => { const s = useEditor.getState(), p = s.gesture?.temporary ? s.gesture.start : s.project; return p ? pick(p, frameToTime(shown, p.fps)) : none; });
