import { useEffect, useState } from 'preact/hooks';
import * as actions from '../actions.ts';
import { canRedo, canUndo, edit, emit, importFiles, redo, saveNow, select, state, undo, useStore } from '../store.ts';
import { pause, play, player, seek, shuttle, step, toggle } from '../engine/player.ts';
import { projectDuration } from '../../../shared/timeline.ts';
import { Library, openPicker } from './Library.tsx';
import { Preview, toggleFullscreen } from './Preview.tsx';
import { Inspector } from './Inspector.tsx';
import { Timeline, zoomBy, zoomFit } from './Timeline.tsx';
import { Dialogs } from './Dialogs.tsx';
import { Button } from './widgets.tsx';
import { drag } from './drag.ts';

function open(dialog: typeof state.dialog) {
  state.dialog = dialog;
  emit();
}

function TopBar() {
  const s = useStore();
  const p = s.project;
  const [name, setName] = useState<string | null>(null);
  const saving = { saved: 'Saved', saving: 'Saving…', unsaved: 'Saving…', error: 'Not saved yet — retrying', conflict: 'Changed elsewhere' }[s.saving];
  return (
    <header class="topbar">
      <div class="brand"><span class="logo" />Cutline</div>
      <Button icon="folder" label="Projects" title="All projects" testid="projects" onClick={() => open('projects')} />
      <input class="project-name" aria-label="Project name" data-testid="project-name" value={name ?? p?.name ?? ''} spellcheck={false}
        onInput={(e) => { const v = e.currentTarget.value; setName(v); edit('Rename project', (p) => (p.name = v), 'name'); }}
        onBlur={() => setName(null)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <span class={`saving ${s.saving}`} data-testid="save-status" role="status">{p ? saving : 'Loading…'}</span>
      <span class="grow" />
      <Button icon="undo" title="Undo (⌘Z)" testid="undo" disabled={!canUndo()} onClick={undo} />
      <Button icon="redo" title="Redo (⇧⌘Z)" testid="redo" disabled={!canRedo()} onClick={redo} />
      <Button icon="keyboard" title="Keyboard shortcuts (?)" onClick={() => open('shortcuts')} />
      <Button icon="download" label="Export" kind="primary" title="Export video (⌘E)" testid="export" onClick={() => open('export')} />
    </header>
  );
}

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement;
  const p = state.project;
  if (!p) return;
  const typing = target.isContentEditable || target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'button'].includes((target as HTMLInputElement).type)) || target.tagName === 'SELECT';
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
  };
  if (mod && key === 's') return run(() => void saveNow());
  if (typing) return;
  if (state.dialog) return;
  if (mod) {
    if (key === 'z') return run(e.shiftKey ? redo : undo);
    if (key === 'y') return run(redo);
    if (key === 'c') return run(actions.copy);
    if (key === 'x') return run(actions.cut);
    if (key === 'v') return run(actions.paste);
    if (key === 'd') return run(actions.duplicate);
    if (key === 'a') return run(actions.selectAll);
    if (key === 'b') return run(actions.split);
    if (key === 'e') return run(() => open('export'));
    if (key === 'i') return run(() => openPicker((f) => void actions.importAndAdd(f)));
    return;
  }
  if (e.altKey) return;
  // Space on a focused button should still play, not press the button.
  if (key === ' ') return run(toggle);
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (target.tagName === 'INPUT') return;
    const dir = key === 'ArrowLeft' ? -1 : 1;
    return run(() => step(dir * (e.shiftKey ? Math.round(p.fps) : 1)));
  }
  if (key === 'ArrowUp') return run(() => actions.jumpCut(-1));
  if (key === 'ArrowDown') return run(() => actions.jumpCut(1));
  if (key === 'Home') return run(() => seek(0));
  if (key === 'End') return run(() => seek(projectDuration(p)));
  if (key === 'Backspace' || key === 'Delete') return run(() => actions.deleteSelection(e.shiftKey ? !state.magnet : state.magnet));
  if (key === 'Escape') return run(() => select([]));
  if (key === 'j') return run(() => shuttle(-1));
  if (key === 'k') return run(pause);
  if (key === 'l') return run(() => (player.playing ? shuttle(1) : void play()));
  if (key === 's') return run(actions.split);
  if (key === 'q') return run(() => actions.trimToPlayhead('start'));
  if (key === 'w') return run(() => actions.trimToPlayhead('end'));
  if (key === 't') return run(() => actions.addTitle());
  if (key === 'm') return run(actions.addMarker);
  if (key === 'p') return run(() => actions.setToggle('magnet'));
  if (key === 'n') return run(() => actions.setToggle('snapping'));
  if (key === 'f') return run(toggleFullscreen);
  if (key === ',') return run(() => actions.nudge(-1));
  if (key === '.') return run(() => actions.nudge(1));
  if (key === '+' || key === '=') return run(() => zoomBy(1.4));
  if (key === '-') return run(() => zoomBy(1 / 1.4));
  if (e.shiftKey && key === 'z') return run(zoomFit);
  if (key === '?') return run(() => open('shortcuts'));
}

export function App() {
  const s = useStore();
  const [dropping, setDropping] = useState(false);
  const [timelineHeight, setHeight] = useState(Number(localStorage.getItem('cutline.timeline')) || 320);

  useEffect(() => {
    window.addEventListener('keydown', onKey);
    // Files dropped anywhere are imported; the timeline handles its own drops.
    let depth = 0;
    const isFiles = (e: DragEvent) => !drag.payload && !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (isFiles(e)) { depth++; setDropping(true); } };
    const leave = (e: DragEvent) => { if (isFiles(e) && --depth <= 0) { depth = 0; setDropping(false); } };
    const over = (e: DragEvent) => isFiles(e) && e.preventDefault();
    const reset = () => { depth = 0; setDropping(false); };
    const drop = (e: DragEvent) => {
      reset();
      if (!e.dataTransfer?.files.length || e.defaultPrevented) return;
      e.preventDefault();
      // Dropped on the picture or into an empty project: add to the video too.
      const add = !!(e.target as HTMLElement).closest?.('.viewer') || !state.project?.clips.length;
      if (add) void actions.importAndAdd(e.dataTransfer.files);
      else void importFiles(e.dataTransfer.files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('drop', reset, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('drop', reset, true);
    };
  }, []);

  const resize = (e: PointerEvent) => {
    const y0 = e.clientY, h0 = timelineHeight;
    let h = h0;
    const move = (ev: PointerEvent) => {
      h = Math.min(window.innerHeight - 260, Math.max(200, h0 + y0 - ev.clientY));
      setHeight(h);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      localStorage.setItem('cutline.timeline', String(h));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div class="app" style={{ gridTemplateRows: `48px 1fr 5px ${Math.min(timelineHeight, window.innerHeight - 260)}px` }}>
      <TopBar />
      <div class="middle">
        <Library />
        <Preview />
        <Inspector />
      </div>
      <div class="splitter" onPointerDown={resize} title="Drag to resize the timeline" />
      <Timeline />
      <Dialogs />
      {dropping && <div class="drop-veil"><div>Drop to import<small>Drop onto a track to place it there</small></div></div>}
      <div class="toasts" aria-live="polite">{s.toasts.map((t) => <div class={`toast ${t.kind}`} key={t.id}>{t.text}</div>)}</div>
    </div>
  );
}
