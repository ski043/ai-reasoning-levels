// "Transitions for me": a fitting transition at every cut where the scene changes.
import { TRANSITIONS } from '@shared/render';
import type { Clip, Project } from '@shared/types';
import * as ops from '../../edit/ops';
import { transitionLengthFor } from '../add';

export type Mood = 'calm' | 'lively' | 'favourites';
export interface AutoOptions { mood: Mood; favourites: readonly string[]; /** Cuts within one recording, such as removed pauses, stay hard. */ keepJumpCuts: boolean; /** Also where there is a transition already. */ replace: boolean }

const MOODS: Record<Exclude<Mood, 'favourites'>, { main: string; accents: string[]; every: number }> = {
  // One transition carries the video; now and then another one marks a new part.
  calm: { main: 'dissolve', accents: ['luma', 'dip-black', 'blur'], every: 5 },
  lively: { main: 'whip', accents: ['zoom-in', 'slide', 'flash', 'push', 'zoom-out', 'spin'], every: 2 },
};

/** The next picture goes on where the last one was cut: the same file, close by, in the same direction. */
export function isJumpCut(before: Clip, after: Clip): boolean {
  const gap = after.in - before.out;
  return before.mediaId === after.mediaId && gap > -0.05 && gap < 20 && !!before.reverse === !!after.reverse;
}

/** What each cut gets: the id of the clip after it, and a transition. */
export function planTransitions(p: Project, o: AutoOptions): Map<string, { type: string; duration: number }> {
  const main = ops.itemsOn(p, 'main'), cuts = new Set(ops.cutClipIds(p)), plan = new Map<string, { type: string; duration: number }>();
  let turn = 0;
  main.forEach((x, i) => {
    const clip = x.item as Clip, before = main[i - 1]?.item as Clip | undefined;
    if (!before || !cuts.has(x.id) || (clip.transition && !o.replace) || (o.keepJumpCuts && isJumpCut(before, clip))) return;
    const id = choice(o, turn++), info = TRANSITIONS.find((t) => t.id === id);
    if (!info) return;
    // Short clips have to stay visible between two transitions.
    const room = Math.min(x.end - x.start, main[i - 1].end - main[i - 1].start) * 0.4;
    plan.set(x.id, { type: info.id, duration: Math.min(transitionLengthFor(info), Math.max(0.1, room)) });
  });
  return plan;
}
function choice(o: AutoOptions, turn: number): string {
  if (o.mood === 'favourites') return o.favourites[turn % o.favourites.length];
  const { main, accents, every } = MOODS[o.mood];
  return turn % every === every - 1 ? accents[Math.floor(turn / every) % accents.length] : main;
}
