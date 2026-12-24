import { useMemo, useState } from 'react';
import { Ban, BookmarkPlus, Plus } from 'lucide-react';
import type { Clip } from '../../../shared/model/types.ts';
import { LOOKS, parseCubeFile } from '../../../shared/render/looks.ts';
import { entryOf, mapItems } from '../edit/model.ts';
import { hasLook } from '../edit/saved.ts';
import { newId } from '../lib/id.ts';
import { applyLook, targets } from '../state/actions.ts';
import { edit, toast, useEditorShallow } from '../state/editor.ts';
import { chooseFiles } from '../state/library.ts';
import { live } from '../state/live.ts';
import { saveLook, useLook } from '../state/saved.ts';
import { openMenu } from '../ui/float.tsx';
import { Button, Param, SearchField } from '../ui/kit.tsx';
import { dragOnto } from './drag.tsx';
import { LookCard, useSaved } from './saved.tsx';
import { Group, sceneClip, SceneCard, sceneProject, useNow } from './scene.tsx';

const GROUPS = ['Natural', 'Cinema', 'Film', 'Vintage', 'Mood', 'Mono'] as const;

/** Adds .cube files to the project, so they are also there on another computer. */
export async function importLuts(): Promise<string[]> {
  const files = await chooseFiles('.cube');
  const made: string[] = [];
  for (const file of files) {
    try {
      const lut = { id: newId('l'), name: file.name.replace(/\.cube$/i, ''), ...parseCubeFile(await file.text()) };
      edit('Import look', (p) => ({ ...p, luts: [...(p.luts ?? []), lut] }));
      made.push(lut.id);
    } catch (error) { toast(`${file.name}: ${(error as Error).message}`, 'bad'); }
  }
  return made;
}

export function LooksPanel() {
  const [find, setFind] = useState('');
  const now = useNow();
  const s = useEditorShallow((x) => {
    const item = x.selection.size > 0 ? (entryOf(x.doc, [...x.selection][0])?.item as Clip | undefined) : undefined;
    return { item, look: item?.look?.id, amount: item?.look?.amount ?? 1, luts: x.doc.luts };
  });
  const saved = useSaved('look', find);
  const own = saved.find((l) => hasLook(s.item, l));
  const list = useMemo(() => { const f = find.trim().toLowerCase(); return LOOKS.filter((l) => !f || `${l.label} ${l.group}`.toLowerCase().includes(f)); }, [find]);
  const card = (id: string, label: string) => (
    <SceneCard key={id} name={`look:${id}:${now}`} label={label} on={s.look === id} plus={false} at={0.1} make={() => sceneProject({ clips: [sceneClip('@now', { look: { id, amount: 1 } })], luts: s.luts })} onUse={() => applyLook(s.look === id ? null : id)}
      onDrag={(e) => dragOnto(e, { label, fits: (x) => ['clips', 'overlays', 'adjustments'].includes(x.list), drop: (x) => applyLook(id, [x]), click: () => applyLook(s.look === id ? null : id) })} />
  );
  const remove = (id: string) => edit('Delete look', (p) => {
    const clean = (list: Clip[] | undefined) => list?.map((c) => (c.look?.id === id ? { ...c, look: undefined } : c));
    return { ...p, luts: p.luts?.filter((l) => l.id !== id), clips: clean(p.clips)!, ...(p.overlays ? { overlays: clean(p.overlays) } : {}), ...(p.adjustments ? { adjustments: p.adjustments.map((a) => (a.look?.id === id ? { ...a, look: undefined } : a)) } : {}) };
  });
  return (
    <>
      <div className="head"><h2>Looks</h2>
        {(s.look || own) && <Button small kind="plain" onClick={() => (own ? useLook(null) : applyLook(null))}><Ban size={13} />None</Button>}
        {(s.item?.look || s.item?.color || s.item?.effects?.length) && !own && <Button small kind="plain" data-tip="Keep the colours, look and effects of this clip for all of your projects" onClick={saveLook}><BookmarkPlus size={13} />Save</Button>}
        <Button small data-tip="Add your own .cube files" onClick={() => void importLuts().then((ids) => { if (ids.length === 1 && targets().length > 0) applyLook(ids[0]); })}><Plus size={14} />LUT</Button>
      </div>
      <div className="tools">
        <SearchField value={find} onChange={setFind} placeholder="Search looks" />
        {s.look && <Param label="Strength" value={s.amount} base={1} scale={100} unit="%" onChange={(amount) => live('Look strength', 'look', (p) => mapItems(p, new Set(targets().map((t) => t.id)), (e) => ((e.item as Clip).look ? { ...e.item, look: { ...(e.item as Clip).look!, amount } } as Clip : e.item)))} />}
      </div>
      <div className="scroll">
        {(saved.length > 0 || (!!s.luts?.length && !find)) && (
          <Group title="Your looks"><div className="cards wide">{saved.map((l) => <LookCard key={l.id} saved={l} now={now} on={l === own} />)}{!find && s.luts?.map((l) => <div key={l.id} onContextMenu={(e) => { e.preventDefault(); openMenu(e, [{ label: 'Delete from the project', bad: true, run: () => remove(l.id) }]); }}>{card(l.id, l.name)}</div>)}</div></Group>
        )}
        {GROUPS.map((g) => {
          const mine = list.filter((l) => l.group === g);
          return mine.length > 0 && <Group key={g} title={g}><div className="cards wide">{mine.map((l) => card(l.id, l.label))}</div></Group>;
        })}
        {list.length === 0 && saved.length === 0 && <div className="empty">No look matches.</div>}
      </div>
    </>
  );
}
