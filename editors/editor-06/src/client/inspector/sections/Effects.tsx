// The effect stack: add from a list, change, reorder, switch off, remove, and keep a stack for later.
import { ChevronRight, Copy, GripVertical, MoreHorizontal, Save, Sparkles, Trash2, X } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { EFFECTS, type ParamDef } from '@shared/render';
import type { Clip, Effect } from '@shared/types';
import { newId } from '../../edit/ops';
import { begin, cancel, commit, notify, update, useEditor } from '../../state/store';
import { Button, Combobox, cx, Dialog, EmptyState, Field, IconButton, Menu, startDrag, Switch, TextField, type ComboOption, type MenuEntry } from '../../ui';
import { useOnlyItem } from '../model/only';
import { gesture, MIXED, steady, useScope, useShared } from '../model/shared';
import { changeAt, editStack, effectsOf, fresh, kindsOf, moveTo, removeAt, savedStacks, saveStack } from '../model/stack';
import { ParamRows } from '../parts/ParamRows';
import { Actions, Note } from '../parts/rows';
import css from './Effects.module.css';

const infoOf = (type: string) => EFFECTS.find((e) => e.id === type);
const nameOf = (type: string) => infoOf(type)?.name ?? 'Unknown effect';
const SAVED = 'saved:';
const OPTIONS: ComboOption[] = EFFECTS.map((e) => ({ value: e.id, label: e.name, group: e.category }));

export function EffectsPart() {
  const { ids } = useScope(), kinds = useShared(kindsOf), only = useOnlyItem(), stack = useShared((it) => (it as Clip).effects ?? null);
  const first = useEditor((s) => { const p = steady(s), id = ids.at(-1); return p && id ? [...p.clips, ...(p.overlays ?? [])].find((x) => x.id === id)?.effects : undefined; }) ?? [];
  const [naming, setNaming] = useState(false);
  const alike = kinds !== MIXED;
  const list = alike ? first : [];
  const saved = savedStacks.use();

  const add = (value: string) => {
    const own = value.startsWith(SAVED) ? saved.find((s) => SAVED + s.id === value) : null;
    if (own) commit(`Apply effects ${own.name}`, (p) => editStack(p, ids, () => fresh(own.effects)));
    else commit(`Add effect ${nameOf(value)}`, (p) => editStack(p, ids, (l) => [...l, { id: newId(), type: value }]));
  };
  /** The picture shows the effect under the pointer right away. */
  const preview = (value: string | null) => {
    if (useEditor.getState().gesture) cancel();
    if (!value) return;
    const own = saved.find((s) => SAVED + s.id === value);
    begin('Preview effect', { temporary: true });
    update((p) => editStack(p, ids, (l) => (own ? fresh(own.effects) : [...l, { id: 'preview', type: value }])));
  };
  const menu = (): MenuEntry[] => [
    { label: 'Save as own preset', icon: Save, disabled: !list.length, onSelect: () => setNaming(true) },
    saved.length > 0 && { kind: 'sub', label: 'Delete own preset', icon: Trash2, items: saved.map((s) => ({ label: s.name, onSelect: () => savedStacks.set((l) => l.filter((x) => x.id !== s.id)) })) },
    only && { label: 'Copy to all clips', icon: Copy, onSelect: () => { commit('Copy effects to all clips', (p) => editStack(p, p.clips.map((c) => c.id).filter((id) => id !== only.id), () => fresh(effectsOf(only.item)))); notify({ kind: 'info', key: 'effects', text: 'All clips now have the same effects.' }); } },
    'separator',
    { label: 'Remove all effects', icon: X, danger: true, disabled: alike && !list.length, onSelect: () => { commit('Remove effects', (p) => editStack(p, ids, () => [])); } },
  ];

  return (
    <section aria-label="Effects" className={css.part}>
      <div className={css.bar}>
        <Combobox
          label="Add effect" placeholder="Add effect" searchPlaceholder="Search effects" empty="No effect with that name" value={null} listWidth={264} className={css.add}
          options={[...saved.map((s) => ({ value: SAVED + s.id, label: s.name, group: 'Own presets', detail: `${s.effects.length}` })), ...OPTIONS]} onChange={add} onPreview={preview}
        />
        <Menu align="end" items={menu} trigger={<IconButton icon={MoreHorizontal} label="More for effects" />} />
      </div>
      {alike && list.length === 0 && <EmptyState icon={Sparkles} title="No effects yet" detail="Choose one above. The picture shows it while you go through the list." />}
      {!alike && <><Note>The selected items have different effects. A new one is added to each of them.</Note><Actions><Button size="s" icon={X} onClick={() => { commit('Remove effects', (p) => editStack(p, ids, () => [])); }}>Remove all effects</Button></Actions></>}
      {list.length > 0 && <Stack list={list} mixed={stack === MIXED && ids.length > 1} />}
      {naming && <NameDialog effects={list} onClose={() => setNaming(false)} />}
    </section>
  );
}

function Stack({ list, mixed }: { list: Effect[]; mixed: boolean }) {
  const { ids } = useScope(), box = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const move = (from: number, to: number) => { if (to !== from && to >= 0 && to < list.length) commit('Reorder effects', (p) => editStack(p, ids, moveTo(from, to))); };

  const grab = (from: number) => (e: PointerEvent) => {
    if (e.button !== 0 || !box.current) return;
    e.preventDefault();
    const middles = [...box.current.children].map((el) => { const r = el.getBoundingClientRect(); return r.top + Math.min(r.height, 28) / 2; });
    let to = from;
    startDrag(e, {
      cursor: 'grabbing', threshold: 3,
      onMove(ev) {
        const before = middles.filter((y, i) => i !== from && y < ev.clientY).length;
        if (before !== to || !drag) { to = before; setDrag({ from, to }); }
      },
      onEnd() { setDrag(null); move(from, to); },
      onCancel() { setDrag(null); },
    });
  };
  const keys = (from: number) => (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault(); e.stopPropagation();
    const to = from + (e.key === 'ArrowUp' ? -1 : 1);
    move(from, to);
    requestAnimationFrame(() => box.current?.querySelectorAll<HTMLElement>('[data-grip]')[to]?.focus());
  };

  return (
    <>
      {mixed && <Note>Same effects with different settings. The settings shown belong to one item; changes go to all.</Note>}
      <ol ref={box} className={css.stack} aria-label="Effects in order">
        {list.map((e, i) => {
          const info = infoOf(e.type), on = e.enabled !== false, open = !closed.has(e.id) && on;
          const line = drag && drag.to !== drag.from && i === drag.to ? (drag.to > drag.from ? css.after : css.before) : undefined;
          return (
            <li key={e.id} className={cx(css.effect, !on && css.off, drag?.from === i && css.dragged, line)}>
              <div className={css.head}>
                <button type="button" className={css.grip} data-grip aria-label={`Move ${nameOf(e.type)}, position ${i + 1} of ${list.length}`} title="Drag to reorder, or use the arrow keys" disabled={list.length < 2} onPointerDown={grab(i)} onKeyDown={keys(i)}>
                  <GripVertical size={14} aria-hidden />
                </button>
                <button type="button" className={css.name} aria-expanded={open} disabled={!info?.params.length || !on} onClick={() => setClosed((s) => { const n = new Set(s); if (!n.delete(e.id)) n.add(e.id); return n; })}>
                  <span>{nameOf(e.type)}</span>
                  {!!info?.params.length && on && <ChevronRight size={12} className={cx(css.arrow, open && css.open)} aria-hidden />}
                </button>
                <Switch label={nameOf(e.type)} checked={on} onChange={(v) => { commit(v ? `Turn on ${nameOf(e.type)}` : `Turn off ${nameOf(e.type)}`, (p) => editStack(p, ids, changeAt(i, ({ enabled: _, ...x }) => (v ? x : { ...x, enabled: false })))); }} />
                <IconButton icon={X} size="s" label={`Remove ${nameOf(e.type)}`} onClick={() => { commit(`Remove effect ${nameOf(e.type)}`, (p) => editStack(p, ids, removeAt(i))); }} />
              </div>
              {open && info && info.params.length > 0 && (
                <div className={css.params}>
                  <ParamRows defs={info.params} params={e.params} bind={(d: ParamDef) => gesture(`Change ${info.name.toLowerCase()}`, (p, v) => editStack(p, ids, changeAt(i, (x) => ({ ...x, params: { ...x.params, [d.key]: v } }))))} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function NameDialog({ effects, onClose }: { effects: Effect[]; onClose(): void }) {
  const [name, setName] = useState(() => effects.map((e) => nameOf(e.type)).slice(0, 2).join(' and '));
  const save = () => {
    if (!name.trim()) return;
    saveStack(name.trim(), effects);
    notify({ kind: 'info', key: 'effects', text: `Saved as "${name.trim()}". You find it at the top of the effects list.` });
    onClose();
  };
  return (
    <Dialog open size="s" title="Save these effects" onOpenChange={(open) => { if (!open) onClose(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={save}>Save</Button></>}>
      <Field label="Name" help="Kept in this browser. Saving under the same name replaces the old one.">
        <TextField size="m" value={name} onChange={setName} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
      </Field>
    </Dialog>
  );
}
