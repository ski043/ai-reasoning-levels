// Where the playhead is and whether it is moving. Kept apart from the project so that
// sixty updates a second do not re-render the whole editor.

import { create } from 'zustand';
import { clamp, frameCount } from '../../../shared/model.ts';
import { useEditor } from './editor.ts';

interface Transport {
  time: number;
  playing: boolean;
  /** 1 is normal; negative plays backwards. */
  rate: number;
  /** Set while the user drags the playhead. */
  scrubbing: boolean;
  seek: (t: number) => void;
  play: (rate?: number) => void;
  pause: () => void;
  toggle: () => void;
  /** J and L: each press goes faster in that direction. */
  shuttle: (direction: 1 | -1) => void;
  step: (frames: number) => void;
  setScrubbing: (v: boolean) => void;
}

/** The start of the last frame: the furthest the playhead can go. */
export function lastFrameTime(): number {
  const p = useEditor.getState().project;
  return p ? Math.max(0, frameCount(p) - 1) / p.fps : 0;
}

function onFrame(t: number): number {
  const p = useEditor.getState().project;
  if (!p) return 0;
  return Math.max(0, Math.round(t * p.fps) / p.fps);
}

export const useTransport = create<Transport>((set, get) => ({
  time: 0,
  playing: false,
  rate: 1,
  scrubbing: false,

  seek(t) {
    const p = useEditor.getState().project;
    if (!p) return;
    // One frame past the end is allowed, so clips can be appended and ranges marked there.
    set({ time: clamp(onFrame(t), 0, frameCount(p) / p.fps) });
  },

  play(rate = 1) {
    const p = useEditor.getState().project;
    if (!p || !frameCount(p)) return;
    let time = get().time;
    if (rate > 0 && time >= lastFrameTime() - 1e-3) time = 0;
    if (rate < 0 && time <= 0) time = lastFrameTime();
    set({ playing: true, rate, time });
  },

  pause() {
    if (get().playing) set({ playing: false, rate: 1, time: onFrame(get().time) });
  },

  toggle() {
    if (get().playing) get().pause();
    else get().play();
  },

  shuttle(direction) {
    const { playing, rate } = get();
    if (!playing || Math.sign(rate) !== direction) get().play(direction);
    else set({ rate: clamp(rate * 2, -8, 8) });
  },

  step(frames) {
    const p = useEditor.getState().project;
    if (!p) return;
    get().pause();
    get().seek((Math.round(get().time * p.fps) + frames) / p.fps);
  },

  setScrubbing(v) {
    set({ scrubbing: v });
  },
}));
