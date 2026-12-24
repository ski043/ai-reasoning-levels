// Every command with its keys. The keyboard handler, the help sheet, the command palette and
// the menus all read this list, so they can never disagree.

import * as ops from '../../shared/ops.ts';
import { endOf, frameCount } from '../../shared/model.ts';
import { addTitle, freezeFrame, importFiles, pickFiles, targetClips } from './actions.ts';
import { editOptions, useEditor } from './state/editor.ts';
import { flush } from './state/persist.ts';
import { toast } from './state/toasts.ts';
import { lastFrameTime, useTransport } from './state/transport.ts';
import { useUi } from './state/ui.ts';

export interface Command {
  id: string;
  group: 'Playback' | 'Editing' | 'Timeline' | 'Project';
  label: string;
  /** "mod" is ⌘ on a Mac and Ctrl elsewhere. */
  keys: string[];
  run: () => void;
  /** Allowed while the key is held down. */
  repeat?: boolean;
}

const editor = () => useEditor.getState();
const transport = () => useTransport.getState();
let clipboard: ops.Clipboard = { items: [] };

const selection = () => editor().selection;

function selectedOrUnder(): ops.Ref[] {
  const s = selection();
  return s.length ? s : targetClips();
}

function remove(magnetic: boolean): void {
  const refs = selection();
  if (!refs.length) return;
  editor().edit('Delete', (draft) => ops.deleteItems(draft, refs, { magnetic }));
  editor().select([]);
}

function jump(direction: 1 | -1): void {
  const p = editor().project;
  if (!p) return;
  const t = transport().time;
  const points = ops.editPoints(p);
  const next = direction > 0 ? points.find((x) => x > t + 0.5 / p.fps) : [...points].reverse().find((x) => x < t - 0.5 / p.fps);
  if (next !== undefined) transport().seek(Math.min(next, frameCount(p) / p.fps));
}

function split(): void {
  const t = transport().time;
  const refs = selection();
  const made = editor().edit('Split', (draft) => ops.splitAt(draft, t, refs));
  if (made?.length) editor().select(made);
}

function trim(side: 'start' | 'end'): void {
  const t = transport().time;
  const chosen = selection().length === 1 ? selection()[0] : undefined;
  const at = editor().edit(side === 'start' ? 'Trim start' : 'Trim end', (draft) => ops.trimToPlayhead(draft, side, t, editor().mediaMap, editOptions(), chosen));
  if (at !== null && at !== undefined) transport().seek(at);
}

export function copy(): void {
  const p = editor().project;
  if (p && selection().length) clipboard = ops.copyItems(p, selection());
}

export function paste(): void {
  if (!clipboard.items.length) return;
  const made = editor().edit('Paste', (draft) => ops.pasteItems(draft, clipboard, transport().time, editOptions()));
  if (made) editor().select(made);
}

export function cut(): void {
  copy();
  remove(editor().view.magnetic);
}

export function duplicate(): void {
  const refs = selectedOrUnder();
  const made = editor().edit('Duplicate', (draft) => ops.duplicateItems(draft, refs, editOptions()));
  if (made) editor().select(made);
}

function nudge(frames: number): void {
  const p = editor().project;
  const refs = selection();
  if (!p || !refs.length) return;
  editor().edit(
    'Nudge',
    (draft) => {
      const clips = refs.filter((r) => r.kind === 'clip');
      if (clips.length) {
        for (const r of clips) {
          const c = draft.clips.find((x) => x.id === r.id)!;
          const to = c.start + frames / draft.fps;
          if (to >= 0 && !draft.clips.some((o) => o.id !== c.id && to < endOf(o) - 1e-4 && o.start < to + (c.out - c.in) / (c.speed ?? 1) - 1e-4)) c.start = ops.tidy(to);
        }
      }
      ops.moveItems(draft, refs, frames / draft.fps);
    },
    'nudge',
  );
}

export function zoomBy(factor: number): void {
  editor().setView({ zoom: Math.min(600, Math.max(2, editor().view.zoom * factor)) });
}

export const COMMANDS: Command[] = [
  { id: 'play', group: 'Playback', label: 'Play / pause', keys: ['space'], run: () => transport().toggle() },
  { id: 'pause', group: 'Playback', label: 'Stop', keys: ['k'], run: () => transport().pause() },
  { id: 'forward', group: 'Playback', label: 'Play forward, again for faster', keys: ['l'], run: () => transport().shuttle(1) },
  { id: 'backward', group: 'Playback', label: 'Play backward, again for faster', keys: ['j'], run: () => transport().shuttle(-1) },
  { id: 'prevFrame', group: 'Playback', label: 'One frame back', keys: ['left', ','], run: () => transport().step(-1), repeat: true },
  { id: 'nextFrame', group: 'Playback', label: 'One frame forward', keys: ['right', '.'], run: () => transport().step(1), repeat: true },
  { id: 'back1s', group: 'Playback', label: 'One second back', keys: ['shift+left'], run: () => transport().seek(transport().time - 1), repeat: true },
  { id: 'fwd1s', group: 'Playback', label: 'One second forward', keys: ['shift+right'], run: () => transport().seek(transport().time + 1), repeat: true },
  { id: 'prevEdit', group: 'Playback', label: 'Previous cut or edge', keys: ['up'], run: () => jump(-1), repeat: true },
  { id: 'nextEdit', group: 'Playback', label: 'Next cut or edge', keys: ['down'], run: () => jump(1), repeat: true },
  { id: 'start', group: 'Playback', label: 'Go to start', keys: ['home'], run: () => transport().seek(0) },
  { id: 'end', group: 'Playback', label: 'Go to end', keys: ['end'], run: () => transport().seek(lastFrameTime()) },
  { id: 'loop', group: 'Playback', label: 'Loop (the selection, or everything)', keys: ['shift+l'], run: () => editor().setView({ loop: !editor().view.loop }) },
  { id: 'fullscreen', group: 'Playback', label: 'Full screen preview', keys: ['f'], run: () => useUi.getState().toggleFullscreen() },

  { id: 'split', group: 'Editing', label: 'Split at playhead', keys: ['s', 'mod+b'], run: split },
  { id: 'trimStart', group: 'Editing', label: 'Trim start to playhead', keys: ['q'], run: () => trim('start') },
  { id: 'trimEnd', group: 'Editing', label: 'Trim end to playhead', keys: ['w'], run: () => trim('end') },
  { id: 'delete', group: 'Editing', label: 'Delete (closes the gap when the magnet is on)', keys: ['backspace', 'delete'], run: () => remove(editor().view.magnetic) },
  { id: 'lift', group: 'Editing', label: 'Delete and leave a gap', keys: ['shift+backspace', 'shift+delete'], run: () => remove(false) },
  { id: 'undo', group: 'Editing', label: 'Undo', keys: ['mod+z'], run: () => editor().undo(), repeat: true },
  { id: 'redo', group: 'Editing', label: 'Redo', keys: ['mod+shift+z', 'mod+y'], run: () => editor().redo(), repeat: true },
  { id: 'copy', group: 'Editing', label: 'Copy', keys: ['mod+c'], run: copy },
  { id: 'cut', group: 'Editing', label: 'Cut', keys: ['mod+x'], run: cut },
  { id: 'paste', group: 'Editing', label: 'Paste at playhead', keys: ['mod+v'], run: paste },
  { id: 'duplicate', group: 'Editing', label: 'Duplicate', keys: ['mod+d'], run: duplicate },
  { id: 'selectAll', group: 'Editing', label: 'Select everything', keys: ['mod+a'], run: () => editor().project && editor().select(ops.allRefs(editor().project!)) },
  { id: 'deselect', group: 'Editing', label: 'Clear selection', keys: ['escape'], run: () => editor().select([]) },
  { id: 'selectUnder', group: 'Editing', label: 'Select the clip under the playhead', keys: ['x'], run: () => editor().select(targetClips()) },
  { id: 'nudgeLeft', group: 'Editing', label: 'Nudge selection one frame earlier', keys: ['alt+left'], run: () => nudge(-1), repeat: true },
  { id: 'nudgeRight', group: 'Editing', label: 'Nudge selection one frame later', keys: ['alt+right'], run: () => nudge(1), repeat: true },
  { id: 'title', group: 'Editing', label: 'Add a title', keys: ['t'], run: () => addTitle() },
  { id: 'freeze', group: 'Editing', label: 'Freeze frame', keys: ['shift+f'], run: () => void freezeFrame() },
  {
    id: 'detach',
    group: 'Editing',
    label: 'Detach sound from video',
    keys: ['shift+d'],
    run: () => {
      for (const ref of targetClips()) editor().edit('Detach sound', (draft) => void ops.detachAudio(draft, ref));
    },
  },
  {
    id: 'mute',
    group: 'Editing',
    label: 'Mute / unmute selection',
    keys: ['shift+m'],
    run: () => {
      const refs = selectedOrUnder().filter((r) => !ops.isTimed(r.kind));
      editor().edit('Mute', (draft) => {
        const items = refs.map((r) => ops.findItem(draft, r) as { muted?: boolean }).filter(Boolean);
        const all = items.every((i) => i.muted);
        for (const i of items) i.muted = !all;
      });
    },
  },

  {
    id: 'marker',
    group: 'Timeline',
    label: 'Add marker',
    keys: ['m'],
    run: () => editor().edit('Add marker', (draft) => void ops.addMarker(draft, transport().time)),
  },
  { id: 'magnet', group: 'Timeline', label: 'Magnetic main track on/off', keys: ['g'], run: () => editor().setView({ magnetic: !editor().view.magnetic }) },
  { id: 'snap', group: 'Timeline', label: 'Snapping on/off', keys: ['n'], run: () => editor().setView({ snapping: !editor().view.snapping }) },
  { id: 'zoomIn', group: 'Timeline', label: 'Zoom in', keys: ['=', '+', 'mod+='], run: () => zoomBy(1.35), repeat: true },
  { id: 'zoomOut', group: 'Timeline', label: 'Zoom out', keys: ['-', 'mod+-'], run: () => zoomBy(1 / 1.35), repeat: true },
  { id: 'zoomFit', group: 'Timeline', label: 'Zoom to fit everything', keys: ['shift+z'], run: () => useUi.getState().fitTimeline() },
  { id: 'safeArea', group: 'Timeline', label: 'Guides over the preview', keys: ['shift+g'], run: () => editor().setView({ safeArea: !editor().view.safeArea }) },

  { id: 'import', group: 'Project', label: 'Import files', keys: ['mod+i'], run: () => pickFiles((f) => importFiles(f)) },
  { id: 'export', group: 'Project', label: 'Export video', keys: ['mod+e'], run: () => useUi.getState().open('export') },
  { id: 'projects', group: 'Project', label: 'Projects', keys: ['mod+o'], run: () => useUi.getState().open('projects') },
  {
    id: 'save',
    group: 'Project',
    label: 'Save now (it also saves by itself)',
    keys: ['mod+s'],
    run: () => void flush().then((ok) => toast(ok ? 'Saved.' : 'Not saved yet: the server cannot be reached.', ok ? 'success' : 'error', 2000)),
  },
  { id: 'palette', group: 'Project', label: 'Command search', keys: ['mod+k'], run: () => useUi.getState().open('palette') },
  { id: 'help', group: 'Project', label: 'Keyboard shortcuts', keys: ['?', 'shift+?'], run: () => useUi.getState().open('help') },
];

export const command = (id: string) => COMMANDS.find((c) => c.id === id)!;

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export function keyLabel(key: string): string {
  if (key === '+') return '+';
  return key
    .split('+')
    .map((k) => {
      if (k === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (k === 'shift') return '⇧';
      if (k === 'alt') return isMac ? '⌥' : 'Alt';
      return ({ left: '←', right: '→', up: '↑', down: '↓', space: 'Space', backspace: '⌫', delete: 'Del', escape: 'Esc', home: 'Home', end: 'End' } as Record<string, string>)[k] ?? k.toUpperCase();
    })
    .join(isMac ? '' : '+');
}

export const hint = (id: string) => {
  const c = command(id);
  return `${c.label} (${keyLabel(c.keys[0]!)})`;
};

function keyName(e: KeyboardEvent): string {
  const map: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'space', Backspace: 'backspace', Delete: 'delete', Escape: 'escape', Home: 'home', End: 'end' };
  // With Alt the produced character differs; use the physical key for letters.
  const base = map[e.key] ?? (e.altKey && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase());
  const mods = [e.metaKey || e.ctrlKey ? 'mod' : '', e.altKey ? 'alt' : '', e.shiftKey && base.length > 1 ? 'shift' : e.shiftKey && /^[a-z]$/.test(base) ? 'shift' : ''].filter(Boolean);
  return [...mods, base].join('+');
}

export function handleKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || useUi.getState().dialog) return;
  const target = e.target as HTMLElement;
  const typing = target.closest('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select, [contenteditable=true]');
  if (typing) return;
  const name = keyName(e);
  const found = COMMANDS.find((c) => c.keys.includes(name)) ?? (name.startsWith('shift+') ? COMMANDS.find((c) => c.keys.includes(name.slice(6)) && name.slice(6).length === 1 && !/[a-z]/.test(name.slice(6))) : undefined);
  if (!found) return;
  e.preventDefault();
  if (e.repeat && !found.repeat) return;
  found.run();
}
