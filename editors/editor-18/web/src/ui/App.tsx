import { useEffect, useRef, useState } from 'preact/hooks';
import { itemEnd } from '../../../shared/timeline.ts';
import { canRedo, canUndo, edit, findItem, flushHistory, importFiles, redo, resolveConflict, set, state, toast, undo, useStore } from '../store.ts';
import * as ops from '../ops.ts';
import { player } from '../engine/player.ts';
import { TITLE_PRESETS } from '../presets.ts';
import { Icon, IconButton, track } from './common.tsx';
import { Library } from './Library.tsx';
import { Preview } from './Preview.tsx';
import { Inspector } from './Inspector.tsx';
import { Timeline } from './Timeline.tsx';
import { ExportDialog, ProjectsDialog, ShortcutsDialog } from './dialogs.tsx';

const typing = (el: EventTarget | null) => {
  const e = el as HTMLInputElement;
  if (!e?.tagName) return false;
  if (e.isContentEditable || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT') return true;
  return e.tagName === 'INPUT' && !['range', 'checkbox', 'button', 'color'].includes(e.type);
};

function shortcuts(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const run = (fn: () => void) => { e.preventDefault(); fn(); };
  if (!state.project) return;
  if (mod && k === 's') return run(() => toast('Everything is saved automatically.'));
  if (mod && k === 'e') return run(() => set({ modal: 'export' }));
  if (mod && k === 'i') return run(() => dispatchEvent(new Event('cr:import')));
  if (typing(e.target)) return;
  if (state.modal) { if (k === 'Escape') set({ modal: null }); return; }
  if (mod) {
    if (k === 'z') return run(e.shiftKey ? redo : undo);
    if (k === 'y') return run(redo);
    if (k === 'c') return run(ops.copy);
    if (k === 'x') return run(ops.cut);
    if (k === 'v') return run(() => ops.paste());
    if (k === 'd') return run(ops.duplicate);
    if (k === 'b') return run(() => ops.splitAt(player.time, state.selection));
    if (k === 'a') return run(() => {
      const p = state.project!;
      ops.select([...p.clips.map((c) => ({ kind: 'clip' as const, id: c.id })), ...(p.overlays ?? []).map((c) => ({ kind: 'overlay' as const, id: c.id })), ...p.audio.map((c) => ({ kind: 'audio' as const, id: c.id })),
        ...p.titles.map((c) => ({ kind: 'title' as const, id: c.id })), ...(p.captions ?? []).map((c) => ({ kind: 'caption' as const, id: c.id })), ...(p.effects ?? []).map((c) => ({ kind: 'effect' as const, id: c.id }))]);
    });
    return;
  }
  // a focused button should not swallow Space, and sliders keep their arrows
  const slider = (e.target as HTMLInputElement)?.type === 'range';
  if (slider && k.startsWith('Arrow')) return;
  const fps = state.project.fps;
  switch (k) {
    case ' ': return run(() => player.toggle());
    case 'k': return run(() => player.pause());
    case 'l': return run(() => player.play(player.playing && player.rate > 0 ? Math.min(8, player.rate * 2) : 1));
    case 'j': return run(() => player.play(player.playing && player.rate < 0 ? Math.max(-8, player.rate * 2) : -1));
    case 'ArrowLeft': return run(() => player.step(e.shiftKey ? -Math.round(fps) : -1));
    case 'ArrowRight': return run(() => player.step(e.shiftKey ? Math.round(fps) : 1));
    case 'ArrowUp': return run(() => { player.pause(); player.seek([...ops.boundaries()].reverse().find((b) => b < player.time - 0.01) ?? 0); player.ensureVisible(); });
    case 'ArrowDown': return run(() => { player.pause(); player.seek(ops.boundaries().find((b) => b > player.time + 0.01) ?? player.duration()); player.ensureVisible(); });
    case 'Home': return run(() => { player.pause(); player.seek(0); player.ensureVisible(); });
    case 'End': return run(() => { player.pause(); player.seek(player.duration()); player.ensureVisible(); });
    case 's': return run(() => ops.splitAt(player.time, state.selection.filter((r) => { const it = findItem(state.project!, r); return it && player.time > it.start && player.time < ops.endOf(r.kind, it); })));
    case 'q': return run(() => ops.trimToPlayhead('start'));
    case 'w': return run(() => ops.trimToPlayhead('end'));
    case 'Backspace':
    case 'Delete': return run(() => ops.remove(state.selection, e.shiftKey ? !state.magnetic : state.magnetic));
    case 'Escape': return run(() => { ops.select([]); set({ tool: 'select' }); });
    case 'a': return run(() => set({ tool: 'select' }));
    case 'b': return run(() => set({ tool: 'blade' }));
    case 'n': return run(() => { set({ snapping: !state.snapping }); toast(state.snapping ? 'Snapping on' : 'Snapping off'); });
    case 'm': return run(() => ops.addMarker());
    case 't': return run(() => { ops.addTitle(TITLE_PRESETS[0].preset); setTimeout(() => dispatchEvent(new Event('cr:edittext')), 30); });
    case 'h': return run(ops.freezeFrame);
    case 'd': return run(() => ops.setTransition(null, 'dissolve'));
    case 'f': return run(() => dispatchEvent(new Event('cr:fullscreen')));
    case 'Enter': if (state.selection.length === 1 && state.selection[0].kind === 'title') run(() => dispatchEvent(new Event('cr:edittext'))); return;
    case '+':
    case '=': return run(() => set({ zoom: Math.min(400, state.zoom * 1.35) }));
    case '-': return run(() => set({ zoom: Math.max(1, state.zoom / 1.35) }));
    case 'Z': case 'z': if (e.shiftKey) run(() => dispatchEvent(new Event('cr:fit'))); return;
    case '?': return run(() => set({ modal: 'shortcuts' }));
    case ',':
    case '.': return run(() => {
      const d = (k === ',' ? -1 : 1) / fps * (e.shiftKey ? 10 : 1);
      edit((p) => {
        for (const r of state.selection) {
          const it = findItem(p, r);
          if (!it) continue;
          const len = it.end !== undefined ? it.end - it.start : 0;
          it.start = Math.max(0, it.start + d);
          if (it.end !== undefined) it.end = it.start + len;
        }
      }, 'nudge');
    });
  }
}

async function saveStill() {
  const c = player.canvas;
  const p = state.project!;
  if (!c) return;
  const big = document.createElement('canvas');
  big.width = p.width; big.height = p.height;
  const { renderFrame } = await import('../../../shared/render.ts');
  renderFrame(player.env, big.getContext('2d'), p.width, p.height, p, Math.floor(player.time * p.fps + 0.01) / p.fps + 0.0005);
  big.toBlob((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b!);
    a.download = `${p.name} ${player.time.toFixed(2)}s.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

export function App() {
  const s = useStore();
  const file = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [height, setHeight] = useState(() => Number(localStorage.getItem('cr:tlh')) || Math.round(innerHeight * 0.38));

  useEffect(() => {
    const pick = () => file.current!.click();
    const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.querySelector('.preview')!.requestFullscreen(); };
    const still = () => void saveStill();
    let depth = 0;
    const enter = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files') && --depth <= 0) { depth = 0; setOver(false); } };
    const done = () => { depth = 0; setOver(false); };
    const allow = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      done();
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      set({ panel: 'media' });
      void importFiles([...e.dataTransfer.files]);
    };
    const leaving = () => flushHistory();
    addEventListener('keydown', shortcuts);
    addEventListener('cr:import', pick);
    addEventListener('cr:fullscreen', fullscreen);
    addEventListener('cr:still', still);
    addEventListener('cr:dropdone', done);
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', allow);
    addEventListener('drop', drop);
    addEventListener('pagehide', leaving);
    return () => {};
  }, []);

  const p = s.project;
  if (!p) return <div class="loading">Opening your video…</div>;
  const saveText = { saved: 'Saved', saving: 'Saving…', offline: 'Offline · kept in this browser', conflict: 'Not saved' }[s.saveState];

  return (
    <div class="app" style={{ gridTemplateRows: `48px minmax(200px, 1fr) 5px ${height}px` }}>
      <header class="top">
        <div class="brand"><span class="logo" />Cutroom</div>
        <button onClick={() => set({ modal: 'projects' })}><Icon n="folder" /> Videos</button>
        <input class="title" aria-label="Video name" value={p.name} maxLength={200} onInput={(e) => { const v = e.currentTarget.value; edit((d) => { d.name = v; }, 'name'); }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={() => (document.title = `${state.project!.name} · Cutroom`)} />
        <span class={`save ${s.saveState}`} role="status">{saveText}</span>
        <div class="spacer" />
        <IconButton n="undo" title="Undo (⌘Z)" disabled={!canUndo()} onClick={undo} />
        <IconButton n="redo" title="Redo (⇧⌘Z)" disabled={!canRedo()} onClick={redo} />
        <IconButton n="keyboard" title="Keyboard shortcuts (?)" onClick={() => set({ modal: 'shortcuts' })} />
        <button class="primary" onClick={() => set({ modal: 'export' })}><Icon n="export" /> Export</button>
      </header>
      <main>
        <Library />
        <Preview />
        <Inspector />
      </main>
      <div class="splitter" role="separator" aria-label="Resize timeline" onPointerDown={(e) => {
        const h0 = height;
        track(e, (_ev, _dx, dy) => { const h = Math.max(160, Math.min(innerHeight - 280, h0 - dy)); setHeight(h); localStorage.setItem('cr:tlh', String(h)); });
      }} />
      <Timeline key={p.id} />
      <input ref={file} type="file" multiple hidden accept="video/*,audio/*,image/*,.mkv,.mov,.heic,.m4a,.flac,.opus" onChange={(e) => {
        const files = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = '';
        set({ panel: 'media' });
        void importFiles(files);
      }} />
      {over && <div class="dropall">Drop to import<span>or drop onto the timeline to place it right away</span></div>}
      {s.modal === 'projects' && <ProjectsDialog />}
      {s.modal === 'export' && <ExportDialog />}
      {s.modal === 'shortcuts' && <ShortcutsDialog />}
      {s.saveState === 'conflict' && (
        <div class="conflict" role="alert">
          <span>This video was also changed somewhere else (another window?).</span>
          <button onClick={() => void resolveConflict(false)}>Load the other version</button>
          <button class="primary" onClick={() => void resolveConflict(true)}>Keep mine</button>
        </div>
      )}
      <div class="toasts" aria-live="polite">{s.toasts.map((t) => <div key={t.id} class={t.bad ? 'bad' : ''}>{t.text}</div>)}</div>
    </div>
  );
}
export { itemEnd };
