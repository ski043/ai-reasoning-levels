import { useMemo } from 'react';
import { Button, Segmented, stored, SwitchRow } from '../../ui';
import { addTransitions } from '../add';
import { useFavourites } from '../common/favourites';
import { useSettledProject } from '../common/hooks';
import { planTransitions, type Mood } from './auto';
import css from './AutoTransitions.module.css';

const choices = stored<{ mood: Mood; keepJumpCuts: boolean; replace: boolean }>('library.auto-transitions', { mood: 'calm', keepJumpCuts: true, replace: false });
const DETAIL: Record<Mood, string> = {
  calm: 'Mostly cross dissolves, and something stronger at every fifth cut.',
  lively: 'Whip pans, zooms and flashes, for fast videos.',
  favourites: 'The transitions with a star, one after the other.',
};

/** Chooses a transition for every cut. */
export function AutoTransitions({ close }: { close(): void }) {
  const p = useSettledProject(), favourites = useFavourites('transition'), now = choices.use();
  const mood: Mood = now.mood === 'favourites' && !favourites.length ? 'calm' : now.mood;
  const plan = useMemo(() => (p ? planTransitions(p, { ...now, mood, favourites }) : new Map()), [p, now, mood, favourites]);
  const set = (patch: Partial<typeof now>) => choices.set((before) => ({ ...before, ...patch }));
  const add = () => { addTransitions('Add transitions automatically', (_, id) => plan.get(id) ?? null); close(); };
  return (
    <div className={css.box}>
      <Segmented wide label="Kind of transitions" value={mood} onChange={(m) => set({ mood: m })} options={[
        { value: 'calm', label: 'Calm' }, { value: 'lively', label: 'Lively' }, { value: 'favourites', label: 'Favourites', disabled: !favourites.length },
      ]} />
      <p className={css.note}>{DETAIL[mood]}</p>
      <div className={css.rows}>
        <SwitchRow label="Skip jump cuts" hint="Leaves cuts alone where the same recording goes on, for example after pauses were removed." checked={now.keepJumpCuts} onChange={(keepJumpCuts) => set({ keepJumpCuts })} />
        <SwitchRow label="Replace existing" checked={now.replace} onChange={(replace) => set({ replace })} />
      </div>
      <Button variant="primary" wide disabled={!plan.size} onClick={add}>{plan.size ? `Add at ${plan.size} ${plan.size === 1 ? 'cut' : 'cuts'}` : 'No cut left for this'}</Button>
    </div>
  );
}
