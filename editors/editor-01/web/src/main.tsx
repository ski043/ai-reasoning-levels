import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { api } from './api.ts';
import * as act from './actions.ts';
import { allKeys, edit, fail, flush, get, load, newProject, openProject, redo, refreshLibrary, restoreNewDraft, set, setPref, undo, useStore } from './store.ts';
import { loadFonts, player } from './player.ts';
import { Panels } from './Panels.tsx';
import { Viewer, toggleFull } from './Viewer.tsx';
import { Inspector } from './Inspector.tsx';
import { Timeline } from './Timeline.tsx';
import { Dialogs, ExportBadge } from './Dialogs.tsx';
import { Btn, drag, MenuHost, MOD, showMenu } from './ui.tsx';

const SAVE: Record<string, string> = { saved: 'Saved', saving: 'Saving…', dirty: 'Saving…', offline: 'Not saved yet, trying again', conflict: 'Changed elsewhere', new: 'New project' };
function Top() {
  const p = useStore((s) => s.project), save = useStore((s) => s.save), cu = useStore((s) => s.canUndo), cr = useStore((s) => s.canRedo), ul = useStore((s) => s.undoLabel);
  return <header className="top"><button type="button" className="logo" onClick={() => set({ dialog: { kind: 'projects' } })} title="Projects"><svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 5h24v7L4 27z" fill="#f3c432" /><path d="M28 17v10H12z" fill="#f3c432" opacity=".55" /></svg><b>Offcut</b></button><Btn icon="folder" text label="Projects" hint={MOD + 'O'} onClick={() => set({ dialog: { kind: 'projects' } })} />
    <Btn icon="undo" label={ul ? `Undo: ${ul}` : 'Undo'} hint={MOD + 'Z'} disabled={!cu} onClick={undo} /><Btn icon="redo" label="Redo" hint={'⇧' + MOD + 'Z'} disabled={!cr} onClick={redo} />
    <div className="title"><input aria-label="Project name" value={p.name} maxLength={200} onChange={(e) => edit('Rename', (q) => ({ ...q, name: e.target.value }), { merge: 'name' })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} /><span className={`save ${save}`} role="status">{SAVE[save]}</span></div>
    <Btn icon="history" label="Earlier versions" onClick={() => set({ dialog: { kind: 'history' } })} disabled={!p.id} /><Btn icon="keyboard" label="Keyboard shortcuts" hint="?" onClick={() => set({ dialog: { kind: 'keys' } })} /><Btn kind="primary" icon="upload" text label="Export" hint={MOD + 'E'} onClick={() => set({ dialog: { kind: 'export' } })}><ExportBadge /></Btn></header>;
}
function keys(e: KeyboardEvent) {
  const el = e.target as HTMLElement, typing = el.closest?.('textarea, select, input:not([type=range]):not([type=checkbox])'), mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), sh = e.shiftKey; if (get().dialog) return; const run = (f: () => unknown) => { e.preventDefault(); f(); };
  if (mod && !typing) { if (k === 'z') return run(sh ? redo : undo); if (k === 'y') return run(redo); if (k === 'c' && !getSelection()?.toString()) return run(act.copy); if (k === 'x') return run(act.cut); if (k === 'v') return run(() => act.paste()); if (k === 'd') return run(act.duplicate); if (k === 'a') return run(() => set({ sel: allKeys(get().project) })); if (k === 'b') return run(() => act.split(sh)); if (k === '=' || k === '+') return run(() => zoom(1.4)); if (k === '-') return run(() => zoom(1 / 1.4)); }
  if (mod) { if (k === 's') return run(() => void flush()); if (k === 'e') return run(() => set({ dialog: { kind: 'export' } })); if (k === 'o') return run(() => set({ dialog: { kind: 'projects' } })); if (k === 'i') return run(() => void act.pickFiles()); return; }
  if (typing) return; const btn = el.closest?.('button, [role=tab], input'); if (btn && (e.key === 'Enter' || (e.key === ' ' && document.activeElement?.matches(':focus-visible')))) return; if (el.matches?.('input[type=range]') && e.key.startsWith('Arrow')) return;
  switch (e.key) { case ' ': return run(() => !e.repeat && player.toggle()); case 'ArrowLeft': return run(() => act.step(sh ? -Math.round(get().project.fps) : -1)); case 'ArrowRight': return run(() => act.step(sh ? Math.round(get().project.fps) : 1)); case 'ArrowUp': return run(() => act.jump(-1)); case 'ArrowDown': return run(() => act.jump(1)); case 'Home': return run(() => player.seek(0)); case 'End': return run(() => player.seek(1e9)); case 'Backspace': case 'Delete': return run(() => act.remove(sh ? false : undefined)); case 'Escape': return run(() => set({ sel: [], editingTitle: null })); case '?': return run(() => set({ dialog: { kind: 'keys' } })); case ',': return run(() => act.nudge(-1)); case '.': return run(() => act.nudge(1)); case '+': case '=': return run(() => zoom(1.4)); case '-': case '−': return run(() => zoom(1 / 1.4)); }
  switch (k) { case 'j': return run(() => player.shuttle(-1)); case 'k': return run(() => player.pause()); case 'l': return run(() => player.shuttle(1)); case 's': return run(() => act.split(sh)); case 'q': return run(() => act.trimToPlayhead('l')); case 'w': return run(() => act.trimToPlayhead('r')); case 't': return run(() => act.addTitle()); case 'm': return run(act.addMarker); case 'n': return run(() => { const v = !get().snap; set({ snap: v }); setPref('snap', v); }); case 'p': return run(() => { const v = !get().magnet; set({ magnet: v }); setPref('magnet', v); }); case 'f': return run(() => (sh ? void act.freeze() : toggleFull())); case 'z': if (sh) return run(() => zoom('fit')); }
}
const zoom = (d: number | 'fit') => dispatchEvent(new CustomEvent('offcut-zoom', { detail: d }));

function App() {
  const toasts = useStore((s) => s.toasts), id = useStore((s) => s.opened), name = useStore((s) => s.project.name), app = useRef<HTMLDivElement>(null), tref = useRef<HTMLDivElement>(null), [over, setOver] = useState(false); useEffect(() => { document.title = name + ' – Offcut'; }, [name]);
  // Shown again each time, so messages stay above open dialogs.
  useEffect(() => { const t = tref.current; if (!t) return; if (t.matches(':popover-open')) t.hidePopover(); if (toasts.length) t.showPopover(); }, [toasts]);
  useEffect(() => { const t = setTimeout(() => zoom('fit'), 60); return () => clearTimeout(t); }, [id]);
  useEffect(() => { addEventListener('keydown', keys); const f = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(e.type === 'dragover'); if (e.type === 'drop' && e.dataTransfer.files.length) void act.importFiles([...e.dataTransfer.files].map((f) => ({ blob: f, name: f.name })), (e.target as HTMLElement).closest('.stage') ? {} : undefined); } }, leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); }, end = () => setOver(false);
    addEventListener('dragover', f); addEventListener('drop', f); addEventListener('drop', end, true); addEventListener('dragleave', leave); const bu = (e: BeforeUnloadEvent) => { if (get().uploads.some((u) => !u.error)) e.preventDefault(); }; addEventListener('beforeunload', bu); return () => { removeEventListener('keydown', keys); removeEventListener('dragover', f); removeEventListener('drop', f); removeEventListener('drop', end, true); removeEventListener('dragleave', leave); removeEventListener('beforeunload', bu); }; }, []);
  const size = (v: string, sign: number, min: number, max: number) => (e: React.PointerEvent) => { const r = app.current!, s0 = parseFloat(getComputedStyle(r).getPropertyValue(v)), hor = v !== '--tl'; drag(e, (dx, dy) => { const n = Math.max(min, Math.min(max, s0 + (hor ? dx : dy) * sign)); r.style.setProperty(v, n + 'px'); setPref(v, n); }); };
  return <div className={`app ${over ? 'over' : ''}`} ref={(r) => { if (r && !app.current) { app.current = r; for (const v of ['--tl', '--pn', '--in']) try { const n = JSON.parse(localStorage.getItem('offcut.' + v) || 'null'); if (typeof n === 'number') r.style.setProperty(v, n + 'px'); } catch { /* ignore */ } } }} onContextMenu={(e) => { if (!(e.target as HTMLElement).closest('input, textarea, a')) e.preventDefault(); }}>
    <Top /><div className="mid"><Panels /><div className="split v" onPointerDown={size('--pn', 1, 220, 560)} /><Viewer /><div className="split v" onPointerDown={size('--in', -1, 240, 480)} /><Inspector /></div><div className="split h" onPointerDown={size('--tl', -1, 170, 640)} /><Timeline /><Dialogs /><MenuHost />{over && <div className="overlay">Drop to add to your files</div>}
    <div className="toasts" aria-live="polite" popover="manual" ref={tref}>{toasts.map((t) => <div key={t.id} className={t.kind}><span>{t.text}</span>{t.action && <button type="button" onClick={() => { t.action!.run(); set({ toasts: get().toasts.filter((x) => x.id !== t.id) }); }}>{t.action.label}</button>}</div>)}</div></div>;
}
async function boot() {
  void loadFonts(); await refreshLibrary(); const q = new URLSearchParams(location.search), want = q.get('project');
  try { if (want) await openProject(want); else if (!q.has('new')) { const last = JSON.parse(localStorage.getItem('offcut.last') || 'null'); if (last) { try { await openProject(last); history.replaceState(null, '', '/?project=' + last); return; } catch { /* it was deleted */ } } restoreNewDraft(); } else restoreNewDraft(); }
  catch (e: any) { fail(e.status === 404 ? new Error('This project does not exist. You can start a new one.') : e); newProject({}, false); }
}
addEventListener('popstate', () => { const id = new URLSearchParams(location.search).get('project'); void flush().then(() => (id ? openProject(id) : newProject({}, false))).catch(fail); });
void boot(); createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
void api; void load; void showMenu; Object.assign(window, { __offcut: { get, player, edit } });
