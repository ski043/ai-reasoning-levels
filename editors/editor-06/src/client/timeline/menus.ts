// The context menus of items, empty places, tracks, transitions, markers and the ruler.
import { ArrowDown, ArrowUp, Blend, FolderSearch, Lock, Pencil, Plus, Rows3, Snowflake, Spline, Trash2, Type, type LucideIcon } from 'lucide-react';
import { TRANSITIONS } from '@shared/render';
import type { Clip, Marker } from '@shared/types';
import { frameToTime, snapTime } from '@shared/timing';
import { NAMES } from '../app/words';
import * as act from '../edit/actions';
import { commandTitle, getCommand, runCommand } from '../edit/commands';
import {
  addMarker, addTrack, clipAt, closeGapAt, cutClipIds, itemsOn, moveTrack, removeMarkers, removeTrack, setSpeed, setTrack, setTransition, shapeOf, SPEED_SHAPES, trackRows, updateMarker, type Placed,
} from '../edit/ops';
import { applyShape } from '../edit/speed-actions';
import { shell } from '../app/Shell';
import { clearSelection, commit, getProject, getSelectedItems, select, selectMarker, selectTransition, setRange, setUi, useEditor } from '../state/store';
import { confirm, openMenu, type MenuEntry } from '../ui';
import { tokenHex } from './colors';
import { cutsOf } from './cuts';
import { openDialog } from './dialogs';
import { isCurved, isFromFile, isStill, mediaOf, nameOf, soundOf, speedLabel, speedNow } from './facts';
import { editText, hitAt, tileAt } from './press';
import { currentLayout, rowAt, rowName, type RowBox } from './layout';
import { renameMarker } from './MarkerFlags';
import { rangeAlone } from './range';
import { forgetBeats, hasBeats, markBeats } from './sound-tools';
import { view } from './view';

/** An entry for a command: its present title, icon, shortcut, and whether it can be used. */
export function entry(id: string, o: { label?: string; icon?: LucideIcon; danger?: boolean } = {}): MenuEntry {
  const c = getCommand(id);
  if (!c) return null;
  const label = o.label ?? commandTitle(c), keys = c.keys.length ? c.keys : undefined, run = () => { runCommand(id); };
  if (c.checked) return { kind: 'check', label, checked: c.checked(), shortcut: keys, disabled: !c.enabled(), onSelect: run };
  return { label, icon: o.icon ?? c.icon, shortcut: keys, disabled: !c.enabled(), danger: o.danger, onSelect: run };
}
/** Only when it can be used. */
const maybe = (id: string, o?: Parameters<typeof entry>[1]): MenuEntry => (getCommand(id)?.enabled() ? entry(id, o) : null);

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4, 8];
export function speedMenu(items: Placed[]): MenuEntry[] {
  const moving = items.filter((x) => !isStill(x.item)), speeds = new Set(moving.map((x) => (isCurved(x.item) ? null : speedNow(x.item))));
  const shapes = new Set(moving.map((x) => shapeOf((x.item as Clip).speedCurve)?.id ?? null));
  return [
    {
      kind: 'radio', label: 'Speed', value: speeds.size === 1 ? String([...speeds][0]) : null,
      options: SPEEDS.map((s) => ({ value: String(s), label: s === 1 ? 'Normal' : speedLabel(s) })),
      onChange: (v) => commit(`Set speed to ${speedLabel(Number(v))}`, (p, ctx) => setSpeed(p, ctx, moving.map((x) => x.id), Number(v))),
    },
    'separator',
    {
      kind: 'sub', label: 'Speed curve', icon: Spline, items: [{
        kind: 'radio', label: 'Speed curve', value: shapes.size === 1 ? [...shapes][0] : null, options: SPEED_SHAPES.map((s) => ({ value: s.id, label: s.name })),
        onChange: (id) => { applyShape(moving.map((x) => x.id), SPEED_SHAPES.find((s) => s.id === id)!); },
      }],
    },
    entry('smooth-slow'),
    entry('clip-speed', { label: 'Other speed…' }),
    entry('reverse', { label: 'Play in reverse' }),
  ];
}

// ---------------------------------------------------------------- items

function itemMenu(x: Placed): MenuEntry[] {
  const items = getSelectedItems(), media = mediaOf(x.item), sound = soundOf(x.item, media), single = items.length === 1;
  const linked = items.some((i) => !!i.item.group), cut = x.kind === 'clip' && cutsOf(getProject()!).find((c) => c.id === x.id && c.from);
  return [
    entry('cut'), entry('copy'), maybe('paste'), maybe('paste-attributes'), entry('duplicate'),
    'separator',
    entry('split', { label: 'Split at playhead' }), maybe('trim-start'), maybe('trim-end'),
    media && x.kind !== 'audio' && maybe('freeze', { icon: Snowflake }),
    items.some((i) => !isStill(i.item)) && { kind: 'sub', label: 'Speed', icon: getCommand('clip-speed')?.icon, items: speedMenu(items) },
    cut && !cut.transition && { label: 'Add transition before it', icon: Blend, onSelect: () => { commit('Add transition', (p) => setTransition(p, [x.id], { type: 'dissolve', duration: 0.8 })); selectTransition(x.id); } },
    'separator',
    sound !== 'none' && {
      kind: 'sub', label: 'Sound', icon: getCommand('normalise-volume')?.icon, items: [
        entry('mute-items'), maybe('detach-audio'), linked && maybe('reattach-audio'), maybe('line-up'), maybe('line-up-link'), 'separator',
        entry('normalise-volume'), entry('remove-silences', { label: `${NAMES.pauses}…` }), entry('detect-beats'),
        hasBeats(x.item) && { label: 'Add markers on the beat', onSelect: () => markBeats(x) },
        hasBeats(x.item) && { label: 'Forget the beat', onSelect: () => forgetBeats(items) },
      ],
    },
    x.kind === 'title' && single && { label: 'Edit text', icon: Type, onSelect: () => editText(x) },
    (x.kind === 'overlay' || x.kind === 'title') && {
      kind: 'sub', label: 'Order', icon: ArrowUp, items: [entry('bring-front'), entry('bring-forward'), entry('send-backward'), entry('send-back')],
    },
    maybe('link'), maybe('unlink'), maybe('pin'),
    entry('toggle'),
    'separator',
    single && { label: 'Rename', icon: Pencil, shortcut: getCommand('rename-item')?.keys, onSelect: () => openDialog({ kind: 'rename', id: x.id }) },
    single && isFromFile(x.item) && entry('replace-media', { label: 'Replace file…' }),
    media && { label: 'Show in library', icon: FolderSearch, onSelect: () => reveal(media.id) },
    entry('range-selection'), entry('zoom-selection'), entry('save-template'),
    'separator',
    entry('delete', { danger: true }), x.kind === 'clip' && entry('delete-other', { danger: true }),
  ];
}
function reveal(id: string): void {
  shell.setLibraryOpen(true);
  setUi({ panel: 'media' });
  // The panel may only now be opening.
  setTimeout(() => window.dispatchEvent(new CustomEvent('rushes:reveal-media', { detail: { id } })), 60);
}

// ---------------------------------------------------------------- everything else

/** For the part between the in and out points, when nothing else is selected. */
const rangeEntries = (): MenuEntry[] => (rangeAlone() ? [entry('cut'), entry('copy'), entry('delete'), entry('delete-other'), entry('range-keep'), 'separator'] : []);

const isGap = (t: number) => { const p = getProject()!, main = itemsOn(p, 'main'); return !clipAt(p, t) && main.some((c) => c.start > t); };

function emptyMenu(t: number, row: RowBox | null): MenuEntry[] {
  const p = getProject()!;
  return [
    ...rangeEntries(),
    row?.lane === 'main' && isGap(t) && { label: 'Close this gap', icon: getCommand('close-gaps')?.icon, onSelect: () => { commit('Close gap', (q, ctx) => closeGapAt(q, ctx, t)); } },
    maybe('close-gaps'),
    { ...(entry('paste') as object), label: 'Paste here', onSelect: () => { act.seekTo(t); act.paste(); } } as MenuEntry,
    'separator',
    { label: 'Add title here', icon: Type, onSelect: () => { act.seekTo(t); act.addTitleHere(); } },
    { label: 'Add marker here', icon: getCommand('add-marker')?.icon, onSelect: () => { act.seekTo(t); act.addMarkerHere(); } },
    entry('import', { label: 'Import files…' }),
    'separator',
    row && itemsOn(p, row.key).length > 0 && { label: 'Select everything on this track', onSelect: () => select(itemsOn(p, row.key).map((x) => x.id), { linked: false }) },
    entry('select-forward'), entry('select-all'),
    'separator',
    { label: 'Add track for pictures and titles', icon: Plus, onSelect: () => addRow('v') },
    { label: 'Add track for sound', icon: Plus, onSelect: () => addRow('a') },
    'separator',
    entry('zoom-fit'),
  ];
}

export function addRow(lane: 'v' | 'a'): void { commit('Add track', (p) => addTrack(p, lane)); }

function trackMenu(row: RowBox): MenuEntry[] {
  const p = getProject()!, { key, lane, meta } = row, items = itemsOn(p, key);
  const flag = (name: 'hidden' | 'muted' | 'solo' | 'locked', label: string, undo: string): MenuEntry => ({
    kind: 'check', label, checked: !!meta[name], onSelect: () => commit(meta[name] ? undo : label, (q) => setTrack(q, key, { [name]: !meta[name] })),
  });
  // It changes places with the row next to it. Track numbers can have holes, so they do not tell which one that is.
  const { rows } = currentLayout()!, at = rows.findIndex((r) => r.key === key);
  const move = (label: string, icon: LucideIcon, other: RowBox | undefined): MenuEntry => ({
    label, icon, disabled: other?.lane !== lane, onSelect: () => { commit('Move track', (q) => moveTrack(q, key, Number(other!.key.slice(1)))); },
  });
  return [
    { label: 'Rename track', icon: Pencil, onSelect: () => openDialog({ kind: 'renameTrack', id: key }) },
    'separator',
    lane !== 'a' && flag('hidden', 'Hide track', 'Show track'), (!row.silent || meta.muted) && flag('muted', 'Mute track', 'Unmute track'), (!row.silent || meta.solo) && flag('solo', 'Hear only this track', 'Hear all tracks'), flag('locked', 'Lock track', 'Unlock track'),
    'separator',
    items.length > 0 && { label: 'Select everything on this track', onSelect: () => select(items.map((x) => x.id), { linked: false }) },
    { label: 'Add track for pictures and titles', icon: Plus, onSelect: () => addRow('v') },
    { label: 'Add track for sound', icon: Plus, onSelect: () => addRow('a') },
    meta.height !== undefined && { label: 'Normal height', icon: Rows3, onSelect: () => commit('Change track height', (q) => setTrack(q, key, { height: undefined })) },
    lane !== 'main' && 'separator',
    lane !== 'main' && move('Move track up', ArrowUp, rows[at - 1]),
    lane !== 'main' && move('Move track down', ArrowDown, rows[at + 1]),
    'separator',
    lane !== 'main' && { label: 'Delete track', icon: Trash2, danger: true, disabled: !!meta.locked, onSelect: () => void deleteTrack(row) },
  ];
}
async function deleteTrack(row: RowBox): Promise<void> {
  const count = itemsOn(getProject()!, row.key).length;
  // Undo brings it back, so only a full track needs a question.
  if (count > 3 && !(await confirm({ title: `Delete “${rowName(row)}” with ${count} items?`, detail: 'You can undo this.', action: 'Delete track', tone: 'danger' }))) return;
  commit('Delete track', (p) => removeTrack(p, row.key));
}

function transitionMenu(id: string): MenuEntry[] {
  const p = getProject()!, now = p.clips.find((c) => c.id === id)?.transition;
  if (!now) return [];
  const set = (label: string, patch: Partial<typeof now>) => { commit(label, (q) => setTransition(q, [id], { ...now, ...patch })); };
  const groups = [...new Set(TRANSITIONS.map((t) => t.category))];
  return [
    { kind: 'sub', label: 'Change to', icon: Blend, items: groups.flatMap((g): MenuEntry[] => [{
      kind: 'sub', label: g, items: [{ kind: 'radio', label: g, value: now.type, options: TRANSITIONS.filter((t) => t.category === g).map((t) => ({ value: t.id, label: t.name })), onChange: (type) => set('Change transition', { type, params: undefined }) }],
    }]) },
    { kind: 'sub', label: 'Length', items: [{ kind: 'radio', label: 'Length', value: String(now.duration), options: [0.2, 0.4, 0.6, 0.8, 1, 1.5, 2].map((s) => ({ value: String(s), label: `${s} s` })), onChange: (v) => set('Change transition length', { duration: Number(v) }) }] },
    cutClipIds(p).length > 1 && { label: 'Use at every cut', onSelect: () => { commit('Add transitions', (q) => setTransition(q, 'all', { ...now })); } },
    'separator',
    { label: 'Remove transition', icon: Trash2, danger: true, shortcut: 'Backspace', onSelect: () => { commit('Remove transition', (q) => setTransition(q, [id], null)); } },
  ];
}

const MARKER_COLORS = [['Grey', null], ['Red', '--danger'], ['Yellow', '--title'], ['Green', '--sound'], ['Blue', '--clip'], ['Violet', '--adjust']] as const;
function markerMenu(m: Marker): MenuEntry[] {
  const change = (label: string, patch: Partial<Marker>) => { commit(label, (p) => updateMarker(p, m.id, patch)); };
  return [
    { label: 'Rename', icon: Pencil, onSelect: () => setTimeout(() => renameMarker(m.id), 80) },
    { kind: 'check', label: 'YouTube chapter', checked: !!m.chapter, onSelect: () => change(m.chapter ? 'Make plain marker' : 'Make chapter', { chapter: m.chapter ? undefined : true }) },
    { kind: 'sub', label: 'Colour', items: [{
      kind: 'radio', label: 'Colour', value: MARKER_COLORS.find(([, t]) => (t ? tokenHex(t) : undefined) === m.color)?.[0] ?? null, options: MARKER_COLORS.map(([name]) => ({ value: name, label: name })),
      onChange: (name) => { const token = MARKER_COLORS.find(([n]) => n === name)![1]; change('Colour marker', { color: token ? tokenHex(token) : undefined }); },
    }] },
    'separator',
    { label: 'Delete marker', icon: Trash2, danger: true, onSelect: () => { commit('Delete marker', (p) => removeMarkers(p, [m.id])); } },
    { label: 'Delete all markers', icon: Trash2, danger: true, onSelect: () => { commit('Delete all markers', (p) => removeMarkers(p, (p.markers ?? []).map((x) => x.id))); } },
  ];
}

function rulerMenu(t: number): MenuEntry[] {
  const p = getProject()!, { range } = useEditor.getState(), end = Math.max(...trackRows(p).flatMap((r) => r.items.map((x) => x.end)), 0), one = frameToTime(1, p.fps);
  const add = (chapter: boolean) => () => {
    let id = '';
    commit(chapter ? 'Add chapter' : 'Add marker', (q) => { const r = addMarker(q, t, chapter ? { chapter } : {}); id = r.id; return r.project; });
    selectMarker(id);
    setTimeout(() => renameMarker(id), 80);
  };
  const at = snapTime(t, p.fps);
  return [
    { label: 'Add marker here', icon: getCommand('add-marker')?.icon, onSelect: add(false) },
    { label: 'Add chapter here', icon: getCommand('add-chapter')?.icon, onSelect: add(true) },
    'separator',
    { label: 'Set in point here', icon: getCommand('range-in')?.icon, onSelect: () => setRange({ start: at, end: range && range.end > at ? range.end : Math.max(end, at + one) }) },
    { label: 'Set out point here', icon: getCommand('range-out')?.icon, onSelect: () => setRange({ start: range && range.start < at ? range.start : 0, end: at }) },
    entry('range-selection'), maybe('range-play'), maybe('range-clear'),
    'separator',
    ...(rangeAlone() ? rangeEntries() : [maybe('range-delete'), maybe('range-keep'), 'separator' as const]),
    entry('zoom-fit'),
  ];
}

/** One handler for a right-click anywhere on the timeline. */
export function onContextMenu(e: MouseEvent): void {
  const p = getProject(), target = e.target as Element;
  if (!p || target.closest('input')) return;
  view.measure();
  // The menu key has no place of its own; the focused element says what is meant.
  const box = target.getBoundingClientRect(), byKey = e.clientX === 0 && e.clientY === 0;
  const at = byKey ? { clientX: box.left + Math.min(24, box.width / 2), clientY: box.top + box.height / 2 } : { clientX: e.clientX, clientY: e.clientY };
  const t = Math.max(0, view.timeAt(at.clientX)), show = (items: MenuEntry[], label: string) => openMenu({ ...at, preventDefault: () => e.preventDefault() }, items, label);

  const head = target.closest<HTMLElement>('[data-head]'), layout = currentLayout()!;
  const headRow = head && layout.rows.find((r) => r.key === head.dataset.head);
  if (headRow) { show(trackMenu(headRow), rowName(headRow)); return; }
  const marker = p.markers?.find((m) => m.id === target.closest<HTMLElement>('[data-marker]')?.dataset.marker);
  if (marker) { selectMarker(marker.id); show(markerMenu(marker), 'Marker'); return; }
  if (target.closest('[data-ruler]')) { show(rulerMenu(t), 'Ruler'); return; }
  // With the key the focused tile is meant, with the mouse only its own part of the track.
  const transition = byKey ? target.closest<HTMLElement>('[data-transition]')?.dataset.transition : tileAt({ target, ...at })?.cut.id;
  if (transition) { selectTransition(transition); show(transitionMenu(transition), 'Transition'); return; }
  const hit = hitAt({ target, ...at }), row = rowAt(layout, view.yAt(at.clientY)), box0 = typeof row === 'string' ? null : row;
  if (hit) {
    if (p.tracks?.[hit.x.track]?.locked) { show([{ label: `Unlock ${box0 ? rowName(box0) : 'track'}`, icon: Lock, onSelect: () => commit('Unlock track', (q) => setTrack(q, hit.x.track, { locked: undefined })) }], 'Locked track'); return; }
    if (!useEditor.getState().selection.ids.includes(hit.x.id)) select([hit.x.id]);
    show(itemMenu(hit.x), nameOf(hit.x.item));
    return;
  }
  if (!target.closest('[data-headers]')) clearSelection();
  show(emptyMenu(t, box0), 'Timeline');
}
