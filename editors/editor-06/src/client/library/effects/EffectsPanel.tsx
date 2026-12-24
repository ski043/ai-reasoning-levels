import { FileUp, Trash2 } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { EFFECTS, LOOKS } from '@shared/render';
import type { Clip, Overlay, Project } from '@shared/types';
import * as ops from '../../edit/ops';
import { usePlayer } from '../../state/hooks';
import { getMedia, useEditor } from '../../state/store';
import { IconButton, Panel, Segmented, type MenuEntry } from '../../ui';
import { addEffect, applyLook, pictureTargets } from '../add';
import { CatalogueTile } from '../common/CatalogueTile';
import { useFavourites, useRecent } from '../common/favourites';
import { useSettledProject } from '../common/hooks';
import { PanelSearch } from '../common/PanelSearch';
import { useRemembered } from '../common/remember';
import { sectionsOf, type Entry } from '../common/sections';
import { Shelves, type ShelfSection } from '../common/Shelves';
import { TargetLine } from '../common/TargetLine';
import { importCubes, importedLooks, LUT, NO_LOOK, removeImportedLook } from '../catalogue/looks';
import { wordsFor } from '../catalogue/words';
import { effectScene, lookScene } from '../live/scenes';
import { useCurrentShot } from '../live/stage';
import { AppliedEffects, AppliedLook } from './Applied';
import css from './EffectsPanel.module.css';

type View = 'looks' | 'effects';
const VIEWS = [{ value: 'looks', label: 'Colour looks' }, { value: 'effects', label: 'Effects' }] as const;
const EFFECT_ENTRIES: Entry[] = EFFECTS.map((e) => ({ id: e.id, name: e.name, category: e.category, words: wordsFor.effect(e.id) }));
const EFFECT_SCENES = new Map(EFFECTS.map((e) => [e.id, effectScene(e)]));
const LOOK_ENTRIES: Entry[] = LOOKS.map((l) => ({ id: l.id, name: l.name, category: l.category, words: `colour grade filter ${wordsFor.look(l.id)}` }));

/** The pictures a click would change. */
function useTargets(): string[] {
  useSettledProject();
  useEditor((s) => s.selection.ids);
  const ids = usePlayer(() => pictureTargets().join());
  return useMemo(() => (ids ? ids.split(',') : []), [ids]);
}
function targetName(ids: string[], p: Project | null): string {
  if (ids.length > 1) return `${ids.length} selected items`;
  const x = p && ids[0] ? ops.findItem(p, ids[0]) : undefined;
  return x ? ops.itemName(x.item, getMedia) : '';
}

export function EffectsPanel() {
  const [view, setView] = useRemembered<View>('effects.view', 'looks'), [query, setQuery] = useRemembered('effects.query', '');
  const p = useSettledProject(), ids = useTargets(), item = p && ids[0] ? (ops.findItem(p, ids[0])?.item as Clip | Overlay | undefined) : undefined;
  const applied = view === 'looks' ? !!(item?.look ?? item?.lut) : !!item?.effects?.length;
  return (
    <Panel
      title="Effects"
      scroll={false}
      actions={view === 'looks' && <ImportCube />}
      bar={<>
        <Segmented wide label="What to show" value={view} onChange={setView} options={VIEWS} />
        <PanelSearch value={query} onChange={setQuery} placeholder={view === 'looks' ? 'Search looks' : 'Search effects'} />
        <TargetLine title={ids.length ? targetName(ids, p) : 'No clip here'} detail={ids.length ? (ids.length > 1 ? 'A click changes all of them' : 'A click changes this one') : 'Select a clip or move the playhead over one'} />
      </>}
    >
      <div className={css.body}>
        <div className={css.shelves}>{view === 'looks' ? <Looks query={query} onQuery={setQuery} current={item} /> : <Effects query={query} onQuery={setQuery} current={item} />}</div>
        {/* Below the tiles, so that they stay where they are when a click adds the first one. */}
        {applied && <div className={css.applied}>{view === 'looks' ? <AppliedLook ids={ids} /> : <AppliedEffects ids={ids} />}</div>}
      </div>
    </Panel>
  );
}

interface ViewProps { query: string; onQuery(q: string): void; current: Clip | Overlay | undefined }

function Looks({ query, onQuery, current }: ViewProps) {
  const shot = useCurrentShot(), starred = useFavourites('look'), recent = useRecent('look'), project = useSettledProject(), luts = project?.luts;
  const own = useMemo(() => importedLooks({ luts }), [luts]);
  const entries = useMemo(() => [...own, ...LOOK_ENTRIES], [own]);
  const inUse = current?.look?.id ?? (current?.lut ? `${LUT}${current.lut.id}` : NO_LOOK);
  const menu = (id: string): MenuEntry[] => (id.startsWith(LUT) ? [{ label: 'Remove from project', icon: Trash2, danger: true, onSelect: () => removeImportedLook(id) }] : []);
  const tile = (e: Entry) => (
    <CatalogueTile
      key={e.id} shelf="look" id={e.id} name={e.name} scene={lookScene(e.id, shot, luts)} drag={{ type: 'look', id: e.id }}
      verb="Apply to clip" onUse={(id) => applyLook(id)} selected={current ? e.id === inUse : undefined} menu={menu}
    />
  );
  const none: ShelfSection[] = query ? [] : [{ title: 'This clip', content: [tile({ id: NO_LOOK, name: 'No look', category: '' }), ...(inUse === NO_LOOK ? [] : entries.filter((e) => e.id === inUse).map(tile))] }];
  return <Shelves id="looks" query={query} noun="look" onClearQuery={() => onQuery('')} sections={[...none, ...sectionsOf({ entries, query, starred, recent, tile })]} />;
}

function Effects({ query, onQuery, current }: ViewProps) {
  const starred = useFavourites('effect'), recent = useRecent('effect');
  const used = new Set(current?.effects?.map((e) => e.type));
  const tile = (e: Entry) => (
    <CatalogueTile
      key={e.id} shelf="effect" id={e.id} name={e.name} scene={EFFECT_SCENES.get(e.id)!} drag={{ type: 'effect', id: e.id }}
      verb="Add to clip" onUse={(id) => addEffect(id)} selected={current ? used.has(e.id) : undefined}
    />
  );
  return <Shelves id="effects" query={query} noun="effect" onClearQuery={() => onQuery('')} sections={sectionsOf({ entries: EFFECT_ENTRIES, query, starred, recent, tile })} />;
}

function ImportCube() {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton icon={FileUp} label="Import a .cube look" onClick={() => input.current?.click()} />
      <input ref={input} type="file" accept=".cube" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void takeCubes(files); }} />
    </>
  );
}

/** Imports looks and puts a single one onto the clip right away. */
export async function takeCubes(files: File[]): Promise<void> {
  const [first, ...more] = await importCubes(files);
  if (first && !more.length && pictureTargets().length) applyLook(first);
}
