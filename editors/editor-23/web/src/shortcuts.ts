// Keyboard control of the editor: transport, editing and view keys, in one place.
// Keys are never taken from text fields, and nothing runs while a dialog is open.
import { useEffect, useRef } from 'react';
import { player, useEditor } from './state/store.ts';
import * as cmd from './timeline/commands.ts';
import { copySettings, openPasteSettings, togglePunch } from './ui/inspector/actions.ts';
import { importAt } from './timeline/dnd.ts';

export interface ShortcutActions {
  openExport(): void;
  openShortcuts(): void;
  openPalette(): void;
  toggleFullscreen(): void;
}

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = mac ? '⌘' : 'Ctrl+';
const SHIFT = mac ? '⇧' : 'Shift+';
const ALT = mac ? '⌥' : 'Alt+';
const DEL = mac ? '⌫' : 'Del';

/** shortcut text for a menu or tooltip, e.g. keyLabel('mod', 'D') */
export function keyLabel(...parts: string[]): string {
  return parts.map((p) => (p === 'mod' ? MOD : p === 'shift' ? SHIFT : p === 'alt' ? ALT : p === 'del' ? DEL : p)).join('');
}

export const SHORTCUTS: { keys: string; label: string; group: string }[] = [
  { group: 'Playback', keys: 'Space / K', label: 'Play or pause' },
  { group: 'Playback', keys: 'L', label: 'Play forward; press again for 2× and 4×' },
  { group: 'Playback', keys: 'J', label: 'Play backwards; press again for 2× and 4×' },
  { group: 'Playback', keys: 'K + J / L', label: 'Step one frame back or forward' },
  { group: 'Playback', keys: `${SHIFT}Space`, label: 'Play from the start of the range' },
  { group: 'Playback', keys: `${SHIFT}L`, label: 'Loop playback on or off' },

  { group: 'Move around', keys: '← →', label: 'One frame back or forward' },
  { group: 'Move around', keys: `${SHIFT}← →`, label: 'One second back or forward' },
  { group: 'Move around', keys: '↑ ↓', label: 'Previous or next cut' },
  { group: 'Move around', keys: `${SHIFT}↑ ↓`, label: 'Previous or next edge on any track' },
  { group: 'Move around', keys: 'Home / End', label: 'Go to the start or the end' },
  { group: 'Move around', keys: '[ / ]', label: 'Go to the start or end of the selection' },

  { group: 'Range', keys: 'I / O', label: 'Set the in or out point' },
  { group: 'Range', keys: 'X', label: 'Mark the selected clip as the range' },
  { group: 'Range', keys: `${ALT}I / ${ALT}O`, label: 'Clear the in or out point' },
  { group: 'Range', keys: `${ALT}X`, label: 'Clear the range' },
  { group: 'Range', keys: DEL, label: 'With nothing selected: delete the range' },

  { group: 'Editing', keys: `S or ${MOD}B`, label: 'Split at the playhead' },
  { group: 'Editing', keys: `${SHIFT}S`, label: 'Split all tracks at the playhead' },
  { group: 'Editing', keys: 'Q / W', label: 'Trim the start or end to the playhead' },
  { group: 'Editing', keys: DEL, label: 'Delete and close the gap' },
  { group: 'Editing', keys: `${SHIFT}${DEL}`, label: 'Delete and leave the gap' },
  { group: 'Editing', keys: `${MOD}Z`, label: 'Undo' },
  { group: 'Editing', keys: mac ? `${SHIFT}${MOD}Z` : `${MOD}Y`, label: 'Redo' },
  { group: 'Editing', keys: `${MOD}C / ${MOD}X / ${MOD}V`, label: 'Copy, cut, paste at the playhead' },
  { group: 'Editing', keys: `${MOD}D`, label: 'Duplicate' },
  { group: 'Editing', keys: `${MOD}A`, label: 'Select all' },
  { group: 'Editing', keys: 'Esc', label: 'Deselect, or leave the blade tool' },
  { group: 'Editing', keys: ', / .', label: 'Nudge the selection by one frame' },
  { group: 'Editing', keys: `${SHIFT}, / ${SHIFT}.`, label: 'Nudge the selection by ten frames' },

  { group: 'Clips', keys: 'T', label: 'Add a title at the playhead' },
  { group: 'Clips', keys: `${SHIFT}T`, label: 'Add a transition at the nearest cut' },
  { group: 'Clips', keys: `${SHIFT}F`, label: 'Freeze frame at the playhead' },
  { group: 'Clips', keys: `${SHIFT}D`, label: 'Mute or unmute' },
  { group: 'Clips', keys: `${SHIFT}A`, label: 'Detach the audio' },
  { group: 'Clips', keys: 'M', label: 'Add or remove a marker' },
  { group: 'Clips', keys: 'U', label: 'Punch in or out' },
  { group: 'Clips', keys: `${ALT}${MOD}C / ${ALT}${MOD}V`, label: 'Copy settings, paste settings' },

  { group: 'Tools and view', keys: 'V', label: 'Selection tool' },
  { group: 'Tools and view', keys: 'B', label: 'Blade tool' },
  { group: 'Tools and view', keys: 'N', label: 'Snapping on or off' },
  { group: 'Tools and view', keys: 'P', label: 'Magnetic main track on or off' },
  { group: 'Tools and view', keys: '+ / −', label: 'Zoom the timeline' },
  { group: 'Tools and view', keys: `${SHIFT}Z`, label: 'Fit the whole video in the timeline' },
  { group: 'Tools and view', keys: 'F', label: 'Fullscreen preview' },

  { group: 'Project', keys: `${MOD}S`, label: 'Save now' },
  { group: 'Project', keys: `${MOD}E`, label: 'Export' },
  { group: 'Project', keys: `${MOD}K`, label: 'Command palette' },
  { group: 'Project', keys: '?', label: 'Show all shortcuts' },

  { group: 'Timeline mouse', keys: `${MOD}+wheel or pinch`, label: 'Zoom around the pointer' },
  { group: 'Timeline mouse', keys: `${SHIFT}click / ${MOD}click`, label: 'Add to or remove from the selection' },
  { group: 'Timeline mouse', keys: 'Drag empty space', label: 'Select with a box' },
  { group: 'Timeline mouse', keys: `${ALT}drag a clip`, label: 'Slip: change the footage, keep the place' },
  { group: 'Timeline mouse', keys: `${ALT}drag a cut`, label: 'Roll: move the cut between two clips' },
  { group: 'Timeline mouse', keys: `${ALT}click the volume line`, label: 'Add a volume keyframe' },
  { group: 'Timeline mouse', keys: `${MOD}while dragging`, label: 'Turn snapping off (or on) for a moment' },
  { group: 'Timeline mouse', keys: `${SHIFT}click with blade`, label: 'Split every track' },
  { group: 'Timeline mouse', keys: `${ALT}drop from the library`, label: 'Replace the clip under the pointer' },
  { group: 'Timeline mouse', keys: 'Double click', label: 'Edit a title or caption, rename a marker' },
  { group: 'Timeline mouse', keys: 'Right click', label: 'All actions for what is under the pointer' },
];

/** fields that need their keys for typing */
function isTextField(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.closest('[role="textbox"]')) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') return !['range', 'checkbox', 'radio', 'button', 'color', 'file', 'submit', 'reset', 'image'].includes((el as HTMLInputElement).type);
  return false;
}

/** a dialog or menu has the keyboard */
export function overlayOpen(): boolean {
  return !!document.querySelector('[aria-modal="true"], dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]');
}

export function useShortcuts(actions: ShortcutActions): void {
  const ref = useRef(actions);
  ref.current = actions;

  useEffect(() => {
    let kHeld = false;
    // K starts playing when it is let go, unless it was used to step frames with J or L
    let kPlays = false;
    let pasteTimer: ReturnType<typeof setTimeout> | undefined;

    // Save, export and the command palette work from anywhere, text fields included, and
    // the browser's own dialogs for these keys never open. Hence the capture phase: fields
    // keep their keys from bubbling. (On a Mac, Ctrl+E and Ctrl+K stay with the text.)
    const onGlobalKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || (key !== 's' && key !== 'e' && key !== 'k')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || (key !== 's' && overlayOpen())) return;
      // a field hands over what was typed when it is left
      const field = document.activeElement instanceof HTMLElement && isTextField(document.activeElement) ? document.activeElement : null;
      if (field && !field.closest('.title-editor')) field.blur();
      if (key === 'e') return ref.current.openExport();
      if (key === 'k') return ref.current.openPalette();
      if (field?.isConnected && document.activeElement !== field) field.focus();
      void useEditor.getState().flush().then(() => {
        const { saveStatus, toast } = useEditor.getState();
        if (saveStatus === 'saved') toast('Project saved', 'success');
        else if (saveStatus === 'offline') toast('The server is not reachable. Your changes are kept in this browser.', 'error');
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const target = e.target as Element | null;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (isTextField(target) || overlayOpen()) return;

      // a slider or checkbox reached with the keyboard keeps its own keys
      const control = target instanceof HTMLElement && target.matches('input, button, [role="slider"], [role="tab"]');
      if (control && (target as HTMLElement).matches(':focus-visible')) {
        if (e.key === ' ' || e.key === 'Enter') return;
        const slider = (target as HTMLInputElement).type === 'range' || target!.getAttribute('role') === 'slider';
        if (slider && /^(Arrow|Home|End|Page)/.test(e.key)) return;
      } else if (control && (e.key === ' ' || /^Arrow/.test(e.key))) (target as HTMLElement).blur();

      const run = (action: () => unknown, repeatable = false) => {
        e.preventDefault();
        if (!e.repeat || repeatable) action();
      };

      if (mod) {
        // Alt changes e.key on a Mac, so these are read from the physical key
        if (e.altKey) {
          if (e.code === 'KeyC') return run(() => copySettings());
          if (e.code === 'KeyV') return run(() => openPasteSettings());
          return;
        }
        switch (key) {
          case 'z': return run(() => (e.shiftKey ? useEditor.getState().redo() : useEditor.getState().undo()), true);
          case 'y': return run(() => useEditor.getState().redo(), true);
          case 'b': return run(() => cmd.splitAtPlayhead(e.shiftKey));
          case 'a': return run(() => (e.shiftKey ? cmd.deselect() : cmd.selectAll()));
          case 'd': return run(cmd.duplicateSelection);
          case 'c': {
            // copying marked page text stays the browser's job
            if (window.getSelection()?.toString()) return;
            return run(() => cmd.copySelection());
          }
          case 'x': return run(cmd.cutSelection);
          case 'v': {
            // the browser's paste event follows: it brings files from the system clipboard
            clearTimeout(pasteTimer);
            pasteTimer = setTimeout(() => cmd.paste(), 60);
            return;
          }
          case '=': case '+': return run(() => cmd.zoomBy(1.4), true);
          case '-': return run(() => cmd.zoomBy(1 / 1.4), true);
          default: return;
        }
      }

      // Alt changes e.key on some keyboards, so read the physical key
      if (e.altKey) {
        if (e.code === 'KeyI') return run(() => cmd.clearRange('in'));
        if (e.code === 'KeyO') return run(() => cmd.clearRange('out'));
        if (e.code === 'KeyX') return run(() => cmd.clearRange('both'));
        if (e.key !== '[' && e.key !== ']') return;
      }

      if (e.code === 'Comma') return run(() => cmd.nudge(e.shiftKey ? -10 : -1), true);
      if (e.code === 'Period') return run(() => cmd.nudge(e.shiftKey ? 10 : 1), true);

      switch (key) {
        case ' ': return run(() => (e.shiftKey ? cmd.playFromStart() : cmd.togglePlay()));
        case 'k':
          return run(() => {
            kHeld = true;
            kPlays = !player.getState().playing;
            if (!kPlays) cmd.stop();
          });
        case 'l':
          if (e.shiftKey) return run(cmd.toggleLoop);
          if (kHeld) return run(() => { kPlays = false; cmd.stepFrames(1); }, true);
          return run(() => cmd.shuttle(1));
        case 'j':
          if (kHeld) return run(() => { kPlays = false; cmd.stepFrames(-1); }, true);
          return run(() => cmd.shuttle(-1));
        case 'ArrowLeft': return run(() => (e.shiftKey ? cmd.stepSeconds(-1) : cmd.stepFrames(-1)), true);
        case 'ArrowRight': return run(() => (e.shiftKey ? cmd.stepSeconds(1) : cmd.stepFrames(1)), true);
        case 'ArrowUp': return run(() => cmd.jumpCut(-1, e.shiftKey), true);
        case 'ArrowDown': return run(() => cmd.jumpCut(1, e.shiftKey), true);
        case 'Home': return run(cmd.goToStart);
        case 'End': return run(cmd.goToEnd);
        case '[': case ']': return run(() => {
          const { project, selection, seek } = useEditor.getState();
          if (!project) return;
          if (!selection.length) return cmd.jumpCut(key === '[' ? -1 : 1);
          const times = cmd.selected(project).map((f) => (key === '[' ? f.item.start : 'end' in f.item ? f.item.end : f.item.start + (f.item.out - f.item.in) / (f.item.speed ?? 1)));
          if (times.length) seek(key === '[' ? Math.min(...times) : Math.max(...times));
        });
        case 'i': return run(() => cmd.setInPoint(player.getState().time));
        case 'o': return run(() => cmd.setOutPoint(player.getState().time));
        case 'x': return run(cmd.markSelection);
        case 's': return run(() => cmd.splitAtPlayhead(e.shiftKey));
        case 'q': return run(() => cmd.trimToPlayhead('start'));
        case 'w': return run(() => cmd.trimToPlayhead('end'));
        case 'Delete': case 'Backspace': return run(() => cmd.deleteSelection(!e.shiftKey));
        case 'Escape': {
          const { tool, selection, selectedTransition } = useEditor.getState();
          if (tool === 'blade') return run(() => cmd.toggleTool('select'));
          if (selection.length || selectedTransition) return run(cmd.deselect);
          return;
        }
        case 't': return run(() => (e.shiftKey ? cmd.addTransition() : cmd.addTitleAtPlayhead()));
        case 'm': return run(() => cmd.toggleMarker());
        case 'u': return run(() => togglePunch());
        case 'v': return run(() => cmd.toggleTool('select'));
        case 'b': case 'c': return run(() => cmd.toggleTool('blade'));
        case 'n': return run(cmd.toggleSnapping);
        case 'p': return run(cmd.toggleMagnetic);
        case 'z': if (e.shiftKey) return run(cmd.zoomToFit); return;
        case '+': case '=': return run(() => cmd.zoomBy(1.4), true);
        case '-': case '_': return run(() => cmd.zoomBy(1 / 1.4), true);
        case 'f': return run(() => (e.shiftKey ? void cmd.freezeFrame() : ref.current.toggleFullscreen()));
        case 'd': if (e.shiftKey) return run(() => cmd.toggleMute()); return;
        case 'a': if (e.shiftKey) return run(() => cmd.detachSelectedAudio()); return;
        case '?': return run(() => ref.current.openShortcuts());
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'k' || e.key === 'K') {
        if (kHeld && kPlays && !overlayOpen()) cmd.togglePlay();
        kHeld = kPlays = false;
      }
      // a focused button would otherwise "click" when Space is released
      if (e.key === ' ' && e.target instanceof HTMLElement && e.target.tagName === 'BUTTON' && !e.target.matches(':focus-visible') && !overlayOpen()) e.preventDefault();
    };
    const onBlur = () => {
      kHeld = kPlays = false;
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isTextField(e.target as Element) || overlayOpen()) return;
      const files = [...(e.clipboardData?.files ?? [])];
      const ours = pasteTimer !== undefined;
      clearTimeout(pasteTimer);
      pasteTimer = undefined;
      if (files.length) {
        e.preventDefault();
        void cmdImport(files);
      } else if (ours || useEditor.getState().clipboard.length) {
        e.preventDefault();
        cmd.paste();
      }
    };

    addEventListener('keydown', onGlobalKey, true);
    addEventListener('keydown', onKeyDown);
    addEventListener('keyup', onKeyUp);
    addEventListener('blur', onBlur);
    addEventListener('paste', onPaste);
    return () => {
      clearTimeout(pasteTimer);
      removeEventListener('keydown', onGlobalKey, true);
      removeEventListener('keydown', onKeyDown);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('blur', onBlur);
      removeEventListener('paste', onPaste);
    };
  }, []);
}

/** files pasted from the system clipboard land on the timeline at the playhead */
async function cmdImport(files: File[]) {
  await importAt(files, { time: useEditor.getState().playhead, row: null });
}
