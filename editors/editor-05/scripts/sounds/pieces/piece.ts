import type { Hit, Step } from '../score.ts';
import { hits } from '../score.ts';
import type { Finish, Song, SongOptions } from '../song.ts';

/** What every piece of music says about itself. */
export interface Piece {
  id: string;
  name: string;
  group: 'Calm' | 'Lo-fi' | 'Upbeat' | 'Electronic' | 'Cinematic' | 'Fun' | 'Hip-hop' | 'Rock';
  bpm: number;
  bars: number;
  /** Beats in a bar. */
  bar?: number;
  /** Bars at which a part begins. From the end of any part the music can go on with any other. */
  joints: number[];
  song?: Omit<SongOptions, 'bpm' | 'beats'>;
  finish?: Finish;
  write: (s: Song) => void;
}

/** A pattern of one or more bars, repeated between two bars. */
export const drums = (pattern: string, from: number, to: number, bar = 4): Hit[] => {
  const length = pattern.replace(/[\s|]/g, '').length / 4;
  return hits(pattern, { at: from * bar, times: Math.ceil(((to - from) * bar) / length) }).filter(([t]) => t < to * bar - 1e-6);
};

/** The chords between two bars, and a function that picks the same part of their voicings. */
export const between = (steps: readonly Step[], from: number, to: number, bar = 4): [Step[], (all: number[][]) => number[][]] => {
  const inside = steps.map((s) => s.t >= from * bar - 1e-6 && s.t < to * bar - 1e-6);
  return [steps.filter((_, i) => inside[i]), (all) => all.filter((_, i) => inside[i])];
};
