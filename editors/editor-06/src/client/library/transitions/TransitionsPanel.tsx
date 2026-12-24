import { CopyCheck, EllipsisVertical, Keyboard, Trash2, WandSparkles } from 'lucide-react';
import { useMemo } from 'react';
import { TRANSITIONS } from '@shared/render';
import type { Clip } from '@shared/types';
import * as ops from '../../edit/ops';
import { usePlayer } from '../../state/hooks';
import { commit, getProject, useEditor } from '../../state/store';
import { Button, formatDuration, IconButton, Menu, Panel, Popover, Select, type MenuEntry } from '../../ui';
import { addTransition, addTransitions, cutFor, defaultTransition, transitionLengthFor, transitionSeconds } from '../add';
import { CatalogueTile } from '../common/CatalogueTile';
import { useFavourites, useRecent } from '../common/favourites';
import { useSettledProject } from '../common/hooks';
import { PanelSearch } from '../common/PanelSearch';
import { useRemembered } from '../common/remember';
import { sectionsOf, type Entry } from '../common/sections';
import { Shelves } from '../common/Shelves';
import { TargetLine } from '../common/TargetLine';
import { playAfterAdding, playAround } from '../common/watch';
import { wordsFor } from '../catalogue/words';
import { transitionScene } from '../live/scenes';
import { useCutShots } from '../live/stage';
import { AutoTransitions } from './AutoTransitions';

const ENTRIES: Entry[] = TRANSITIONS.map((t) => ({ id: t.id, name: t.name, category: t.category, words: wordsFor.transition(t.id) }));
const infoOf = (id: string) => TRANSITIONS.find((t) => t.id === id)!;
const LENGTHS = [0.2, 0.3, 0.5, 0.8, 1, 1.5, 2, 3];
const seconds = (s: number) => `${Number(s.toFixed(1))} s`;

/** The cut a click goes to. */
function useCut() {
  const p = useSettledProject();
  useEditor((s) => s.selection.transition);
  const id = usePlayer(() => { const now = getProject(); return now ? cutFor(now) : null; });
  const placed = p && id ? ops.findItem(p, id) : undefined;
  return placed ? { id: placed.id, time: placed.start, transition: (placed.item as Clip).transition } : null;
}

export function applyTransition(id: string): void {
  if (!addTransition(id) || !playAfterAdding.get()) return;
  const p = getProject(), clip = p && ops.findItem(p, useEditor.getState().selection.transition ?? ''), length = (clip?.item as Clip | undefined)?.transition?.duration;
  if (clip && length) playAround(clip.start - length / 2 - 0.6, clip.start + length / 2 + 0.6);
}

const applyEverywhere = (id: string) => {
  const info = infoOf(id);
  addTransitions(`Add ${info.name} at all cuts`, () => ({ type: id, duration: transitionLengthFor(info) }));
};

export function TransitionsPanel() {
  const [query, setQuery] = useRemembered('transitions.query', '');
  const starred = useFavourites('transition'), recent = useRecent('transition'), standard = defaultTransition.use();
  const cut = useCut(), [from, to] = useCutShots(), current = cut?.transition;
  const cuts = useEditor((s) => (s.project ? ops.cutClipIds(s.project).length : 0));
  const scenes = useMemo(() => new Map(TRANSITIONS.map((t) => [t.id, transitionScene(t, from, to)])), [from, to]);
  const menu = (id: string): MenuEntry[] => [
    { label: cuts > 1 ? `Add at all ${cuts} cuts` : 'Add at all cuts', icon: CopyCheck, disabled: !cuts, onSelect: () => applyEverywhere(id) },
    { kind: 'check', label: 'Use for Shift+T', checked: standard === id, onSelect: () => defaultTransition.set(id) },
  ];
  const tile = (e: Entry) => (
    <CatalogueTile
      key={e.id} shelf="transition" id={e.id} name={e.name} scene={scenes.get(e.id)!} drag={{ type: 'transition', id: e.id }}
      verb="Add at this cut" onUse={applyTransition} selected={current ? current.type === e.id : undefined} menu={menu}
    />
  );
  return (
    <Panel
      title="Transitions"
      scroll={false}
      actions={<>
        <Popover title="Transitions for me" heading align="end" width={264} trigger={<Button size="s" variant="quiet" icon={WandSparkles} disabled={!cuts}>Auto</Button>}>
          {(close) => <AutoTransitions close={close} />}
        </Popover>
        <Menu align="end" trigger={<IconButton icon={EllipsisVertical} label="More for transitions" />} items={() => [
          { kind: 'check', label: 'Play after adding', checked: playAfterAdding.get(), onSelect: () => playAfterAdding.set((on) => !on) },
          { kind: 'sub', label: 'Shift+T adds', icon: Keyboard, items: [{ kind: 'radio', label: 'Shift+T adds', value: standard, options: shortcutChoices(standard, starred), onChange: (id) => defaultTransition.set(id) }] },
          'separator',
          { label: 'Remove all transitions', icon: Trash2, danger: true, disabled: !cuts, onSelect: () => { commit('Remove all transitions', (p) => ops.setTransition(p, 'all', null)); } },
        ]} />
      </>}
      bar={<>
        <PanelSearch value={query} onChange={setQuery} placeholder="Search transitions" />
        <TargetLine
          title={cut ? `Cut at ${formatDuration(cut.time, true)}` : 'No cut yet'}
          detail={!cut ? 'It takes two clips in a row' : current ? `${infoOf(current.type)?.name ?? current.type}, ${seconds(current.duration)}` : 'Hard cut'}
        >
          {cut && current && <>
            <IconButton icon={CopyCheck} size="s" label="Use this transition at all cuts" disabled={cuts < 2} onClick={() => { addTransitions('Same transition at all cuts', () => current); }} />
            <IconButton icon={Trash2} size="s" label="Remove transition" onClick={() => { commit('Remove transition', (p) => ops.setTransition(p, [cut.id], null)); }} />
          </>}
          <LengthSelect />
        </TargetLine>
      </>}
    >
      <Shelves id="transitions" query={query} noun="transition" onClearQuery={() => setQuery('')} sections={sectionsOf({ entries: ENTRIES, query, starred, recent, tile })} />
    </Panel>
  );
}

const shortcutChoices = (now: string, starred: readonly string[]) => [...new Set([now, 'dissolve', ...starred])].map((id) => ({ value: id, label: infoOf(id)?.name ?? id }));

function LengthSelect() {
  const length = transitionSeconds.use();
  return (
    <Select
      label="Length of new transitions" variant="quiet" value={length ?? 0} onChange={(v) => transitionSeconds.set(v || null)}
      options={[{ value: 0, label: 'Usual length' }, ...LENGTHS.map((s) => ({ value: s, label: seconds(s) }))]}
    />
  );
}
