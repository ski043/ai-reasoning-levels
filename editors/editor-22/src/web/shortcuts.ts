// Keyboard shortcuts.
import {
  addMarker, addTitle, copySelection, deleteSelection, detachSelectionAudio, doRedo, doUndo, duplicate, freezeFrame, jumpToCut,
  nudge, paste, selectAll, splitAtPlayhead, toggleMagnetic, toggleSnapping, trimToPlayhead,
} from './actions.ts';
import { get, select, set, setModal, toast } from './store.ts';
import { saveNow } from './sync.ts';
import { transport } from './engine/transport.ts';

export const zoom = (kind: 'in' | 'out' | 'fit') => window.dispatchEvent(new CustomEvent('cutwright:zoom', { detail: kind }));
export const toggleFullscreen = () => window.dispatchEvent(new CustomEvent('cutwright:fullscreen'));

const MAC = navigator.platform.startsWith('Mac');
export const MOD = MAC ? '⌘' : 'Ctrl+';

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: 'Playback',
    items: [
      ['Play or pause', 'Space'],
      ['Play backwards, stop, forwards', 'J  K  L'],
      ['One frame back / forward', '←  →'],
      ['One second back / forward', '⇧←  ⇧→'],
      ['Previous / next cut', '↑  ↓'],
      ['Start / end', 'Home  End'],
      ['Set in / out point', 'I  O'],
      ['Clear in and out', '⌥X'],
      ['Loop', `${MOD}L`],
      ['Full screen', 'F'],
    ],
  },
  {
    group: 'Editing',
    items: [
      ['Split at playhead', `S  or  ${MOD}B`],
      ['Trim start / end to playhead', 'Q  W'],
      ['Delete', '⌫'],
      ['Delete and leave a gap', '⇧⌫'],
      ['Nudge by a frame / ten', ',  .  (⇧ ten)'],
      ['Duplicate', `${MOD}D`],
      ['Cut / copy / paste', `${MOD}X  ${MOD}C  ${MOD}V`],
      ['Select all / none', `${MOD}A  Esc`],
      ['Freeze frame', '⇧F'],
      ['Detach sound', `${MOD}⇧D`],
      ['Add title', 'T'],
      ['Add or remove marker', 'M'],
      ['Undo / redo', `${MOD}Z  ${MOD}⇧Z`],
    ],
  },
  {
    group: 'Timeline',
    items: [
      ['Zoom in / out', '+  −'],
      ['Fit whole video', '⇧Z'],
      ['Zoom at pointer', `${MOD}scroll`],
      ['Magnetic timeline', 'N'],
      ['Snapping', '⇧N'],
      ['Duplicate by dragging', '⌥ drag'],
      ['Move the cut between two clips', '⌥ drag edge'],
    ],
  },
  {
    group: 'Project',
    items: [
      ['Export', `${MOD}E`],
      ['Save now (it also saves by itself)', `${MOD}S`],
      ['This list', '?'],
    ],
  },
];

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target.tagName === 'INPUT' && !['range', 'checkbox', 'button', 'color'].includes((target as HTMLInputElement).type);
}

export function installShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const s = get();
    if (e.defaultPrevented || s.modal) return;
    if (typing(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    const range = e.target instanceof HTMLInputElement && e.target.type === 'range';
    if (range && e.key.startsWith('Arrow')) return;
    const fps = s.data?.fps ?? 30;
    const code = e.code;
    const run = (fn: () => void) => {
      e.preventDefault();
      fn();
    };

    if (mod) {
      if (code === 'KeyZ') return run(e.shiftKey ? doRedo : doUndo);
      if (code === 'KeyY') return run(doRedo);
      if (code === 'KeyC') return run(() => copySelection());
      if (code === 'KeyX') return run(() => copySelection(true));
      if (code === 'KeyV') return run(paste);
      if (code === 'KeyD') return run(e.shiftKey ? detachSelectionAudio : duplicate);
      if (code === 'KeyB') return run(splitAtPlayhead);
      if (code === 'KeyA') return run(selectAll);
      if (code === 'KeyE') return run(() => setModal({ type: 'export' }));
      if (code === 'KeyL') return run(() => {
        transport.loop = !transport.loop;
        set({});
        toast(transport.loop ? 'Loop on' : 'Loop off');
      });
      if (code === 'KeyS') return run(() => void saveNow().then(() => get().saveState === 'saved' && toast('Saved', 'ok')));
      return;
    }
    if (e.altKey) {
      if (code === 'KeyX') return run(() => {
        transport.markIn = transport.markOut = null;
        set({});
      });
      return;
    }
    if (code === 'Space') return run(() => !e.repeat && transport.toggle());
    if (code === 'KeyK') return run(() => transport.pause());
    if (code === 'KeyJ') return run(() => transport.shuttle(-1));
    if (code === 'KeyL') return run(() => transport.shuttle(1));
    if (code === 'ArrowLeft') return run(() => transport.step(e.shiftKey ? -Math.round(fps) : -1));
    if (code === 'ArrowRight') return run(() => transport.step(e.shiftKey ? Math.round(fps) : 1));
    if (code === 'ArrowUp') return run(() => jumpToCut(-1));
    if (code === 'ArrowDown') return run(() => jumpToCut(1));
    if (code === 'Home') return run(() => transport.seek(0));
    if (code === 'End') return run(() => transport.seek(transport.duration()));
    if (code === 'KeyS') return run(splitAtPlayhead);
    if (code === 'KeyQ') return run(() => trimToPlayhead('start'));
    if (code === 'KeyW') return run(() => trimToPlayhead('end'));
    if (code === 'Delete' || code === 'Backspace') return run(() => deleteSelection(e.shiftKey ? false : undefined));
    if (code === 'Escape') return run(() => {
      select([]);
      transport.pause();
    });
    if (code === 'Comma') return run(() => nudge(e.shiftKey ? -10 : -1));
    if (code === 'Period') return run(() => nudge(e.shiftKey ? 10 : 1));
    if (code === 'KeyM') return run(addMarker);
    if (code === 'KeyT') return run(() => addTitle());
    if (code === 'KeyI') return run(() => {
      transport.markIn = transport.now();
      set({});
    });
    if (code === 'KeyO') return run(() => {
      transport.markOut = transport.now();
      set({});
    });
    if (code === 'KeyN') return run(e.shiftKey ? toggleSnapping : toggleMagnetic);
    if (code === 'KeyF') return run(e.shiftKey ? () => void freezeFrame() : toggleFullscreen);
    if (code === 'KeyZ' && e.shiftKey) return run(() => zoom('fit'));
    if (e.key === '+' || e.key === '=') return run(() => zoom('in'));
    if (e.key === '-' || e.key === '_') return run(() => zoom('out'));
    if (e.key === '?') return run(() => setModal({ type: 'shortcuts' }));
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
