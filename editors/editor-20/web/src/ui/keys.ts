/** Keyboard shortcuts. */
import { addMarker, commit, copySelection, deleteSelection, duplicateSelection, duration, edit, pasteClipboard, pasteEffects, redo, saver, seek, select, setPref, splitAtPlayhead, store, toggleDialog, transport, undo, notify } from '../store/editor.ts';
import * as ops from '../store/ops.ts';
import { player } from '../engine/player.ts';
import { addTitlePreset, TITLE_PRESETS } from './presets.ts';
import { clamp, endOf } from '../../../shared/timeline.ts';

export const mac = /Mac|iP(hone|ad)/.test(navigator.platform);
const mod = mac ? '⌘' : 'Ctrl+';

export const SHORTCUTS: Array<{ group: string; keys: Array<[string, string]> }> = [
  { group: 'Playback', keys: [['Space or K', 'Play / pause'], ['L', 'Play'], ['J', 'Jump back 2 seconds'], ['← / →', 'One frame back / forward'], ['⇧← / ⇧→', 'One second back / forward'], ['↑ / ↓', 'Previous / next cut'], ['Home / End', 'Start / end']] },
  { group: 'Editing', keys: [['S or ' + mod + 'B', 'Split at playhead'], ['⌫', 'Delete'], ['⇧⌫', 'Delete the other way (keep or close the gap)'], ['Q / W', 'Trim start / end to the playhead'], [mod + 'Z', 'Undo'], ['⇧' + mod + 'Z', 'Redo'], [mod + 'C / ' + mod + 'V', 'Copy / paste'], ['⌥' + mod + 'V', 'Paste only the effects'], [mod + 'D', 'Duplicate'], [mod + 'A', 'Select everything'], ['Esc', 'Deselect'], [', / .', 'Nudge selection by one frame']] },
  { group: 'Tools and view', keys: [['A', 'Select tool'], ['B', 'Blade tool'], ['N', 'Snapping on/off'], ['T', 'Add a title'], ['M', 'Marker / chapter'], ['I / O', 'Set range start / end'], ['X', 'Clear range'], ['+ / −', 'Zoom the timeline'], ['⇧Z', 'Show the whole video'], [mod + 'E', 'Export'], ['?', 'This list']] },
];

/** Times where something starts or ends. */
function edges(): number[] {
  const p = store.state.project;
  if (!p) return [];
  const out = new Set<number>([0, duration()]);
  for (const c of p.clips) { out.add(c.start); out.add(endOf(c)); }
  if (!p.clips.length) for (const kind of ops.KINDS) for (const i of ops.listOf(p, kind)) { out.add(i.start); out.add(ops.stopOf(i)); }
  for (const m of p.markers ?? []) out.add(m.t);
  return [...out].sort((a, b) => a - b);
}

/** Cut the start or end of what is under the playhead. */
function trimToPlayhead(edge: 'start' | 'end'): void {
  const { project: p, selection, magnetic, media } = store.state;
  if (!p) return;
  const t = transport.time;
  const under = (r: ops.Ref) => {
    const i = ops.find(p, r);
    return !!i && i.start < t - 1e-4 && ops.stopOf(i) > t + 1e-4;
  };
  const clip = p.clips.find((c) => c.start < t - 1e-4 && endOf(c) > t + 1e-4);
  const ref = selection.find(under) ?? (clip ? { kind: 'clip' as const, id: clip.id } : null);
  if (!ref) return;
  const item = ops.find(p, ref)!;
  const m = 'mediaId' in item ? media[item.mediaId] : undefined;
  edit((d) => ops.trim(d, ref, edge, t, { maxOut: m?.duration ?? Infinity, isImage: m?.type === 'image' }, magnetic));
  commit();
  // With a magnetic track, what is left of the clip moves to where it began.
  if (edge === 'start' && magnetic && ref.kind === 'clip') seek(item.start);
}

export function handleKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;
  const typing = target.closest('textarea, select, input:not([type=range]):not([type=checkbox]):not([type=color]), [contenteditable=true]');
  const cmd = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();
  if (cmd && key === 's') { e.preventDefault(); void saver.flush().then(() => notify('Everything is saved')); return; }
  if (typing || store.state.dialog || store.state.sourceMedia) return;
  const p = store.state.project;
  if (!p) return;
  const fps = p.fps;
  const run = (fn: () => void) => { e.preventDefault(); fn(); };
  const jump = (t: number) => { player.pause(); seek(t); };

  if (cmd) {
    // With Alt the letter differs per keyboard layout, so look at the key itself.
    if (e.altKey && e.code === 'KeyV') return run(pasteEffects);
    if (key === 'z') return run(e.shiftKey ? redo : undo);
    if (key === 'y') return run(redo);
    if (key === 'c') return run(copySelection);
    if (key === 'v') return run(pasteClipboard);
    if (key === 'x') return run(() => { copySelection(); deleteSelection(); });
    if (key === 'd') return run(duplicateSelection);
    if (key === 'b' || key === 'k') return run(splitAtPlayhead);
    if (key === 'e') return run(() => toggleDialog('export'));
    if (key === 'a') return run(() => select(ops.KINDS.flatMap((kind) => ops.listOf(p, kind).map((i) => ({ kind, id: i.id })))));
    return;
  }
  if (e.altKey) return;
  // Space on a focused button should play, not press the button again.
  if (key === ' ' || key === 'k') return run(() => { (document.activeElement as HTMLElement | null)?.blur?.(); player.toggle(); });
  // Arrow keys belong to a focused slider.
  if (target.closest('input[type=range]') && key.startsWith('arrow')) return;
  switch (key) {
    case 'l': return run(() => { if (!store.state.playing) player.toggle(); });
    case 'j': return run(() => { seek(transport.time - 2); });
    case 'arrowleft': return run(() => jump(transport.time - (e.shiftKey ? 1 : 1 / fps)));
    case 'arrowright': return run(() => jump(transport.time + (e.shiftKey ? 1 : 1 / fps)));
    case 'arrowup': return run(() => jump([...edges()].reverse().find((t) => t < transport.time - 0.5 / fps) ?? 0));
    case 'arrowdown': return run(() => jump(edges().find((t) => t > transport.time + 0.5 / fps) ?? duration()));
    case 'home': return run(() => jump(0));
    case 'end': return run(() => jump(duration()));
    case 's': return run(splitAtPlayhead);
    case 'q': return run(() => trimToPlayhead('start'));
    case 'w': return run(() => trimToPlayhead('end'));
    case 'delete':
    case 'backspace': return run(() => deleteSelection(e.shiftKey ? !store.state.magnetic : store.state.magnetic));
    case 'escape': return run(() => { select([]); store.set({ tool: 'select' }); });
    case 'a': return run(() => store.set({ tool: 'select' }));
    case 'b': return run(() => store.set({ tool: 'blade' }));
    case 'n': return run(() => setPref({ snapping: !store.state.snapping }));
    case 'm': return run(addMarker);
    case 't': return run(() => addTitlePreset(TITLE_PRESETS[0]!));
    case 'i': return run(() => { const o = store.state.rangeOut; store.set({ rangeIn: transport.time, rangeOut: o !== null && o > transport.time ? o : duration() }); });
    case 'o': return run(() => { const i = store.state.rangeIn; store.set({ rangeOut: transport.time, rangeIn: i !== null && i < transport.time ? i : 0 }); });
    case 'x': return run(() => store.set({ rangeIn: null, rangeOut: null }));
    case ',':
    case '.': return run(() => {
      const refs = store.state.selection;
      if (refs.length) edit((d) => ops.moveItems(d, refs, (key === '.' ? 1 : -1) / fps), `nudge:${refs.map((r) => r.id).join()}`);
    });
    case '+':
    case '=': return run(() => setPref({ pps: clamp(store.state.pps * 1.4, 2, 600) }));
    case '-': return run(() => setPref({ pps: clamp(store.state.pps / 1.4, 2, 600) }));
    case 'z': if (e.shiftKey) return run(() => (document.querySelector<HTMLButtonElement>('[data-testid=fit]'))?.click()); return;
    case '?': return run(() => toggleDialog('shortcuts'));
  }
}
