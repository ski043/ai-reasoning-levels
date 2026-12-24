import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CircleHelp, Clock3, Cloud, CloudAlert, CloudUpload, FolderOpen, ListVideo, Redo2, Undo2 } from 'lucide-react';
import { faces } from '../../shared/fonts.ts';
import * as A from './actions.ts';
import * as ops from './ops.ts';
import { player } from './engine/player.ts';
import { allKeys, edit, get, hasNewDraft, oops, open, picked, pref, redo, save, select, set, setPref, undo, use, watchMedia } from './store.ts';
import { Btn, Menu, mod } from './ui/bits.tsx';
import { Dialogs } from './ui/Dialogs.tsx';
import { Inspector } from './ui/Inspector.tsx';
import { importFiles, Library } from './ui/Library.tsx';
import { dnd, hide, revealed, Timeline, zoomApi } from './ui/Timeline.tsx';
import { Viewer } from './ui/Viewer.tsx';
import './styles.css';

async function loadFonts() {
  const ui = [400, 500, 600, 700].map((w) => ({ family: 'OC Hanken Grotesk', weight: w, file: `hanken-grotesk-latin-${w}-normal.woff2`, pkg: 'hanken-grotesk' }));
  const one = async (f: { family: string; weight: number; file: string; pkg: string }) => { const x = new FontFace(f.family, `url(/fonts/${f.pkg}/${f.file})`, { weight: String(f.weight) }); document.fonts.add(await x.load()); };
  await Promise.all(ui.map(one)); await Promise.all(faces().map((f) => one(f).catch((e) => console.warn(e))));
}

function TopBar() {
  const p = use((s) => s.project), st = use((s) => s.save), past = use((s) => s.past), future = use((s) => s.future), run = use((s) => s.exports.find((e) => e.status === 'running' || e.status === 'queued')), [name, setName] = useState<string | null>(null);
  const S = { saved: [Cloud, p.id ? 'Saved' : 'New'], dirty: [CloudUpload, 'Saving'], saving: [CloudUpload, 'Saving'], offline: [CloudAlert, 'Not saved, trying again'], conflict: [CloudAlert, 'Changed elsewhere'] }[st] as [any, string], I = S[0];
  return <header className="top"><span className="brand"><svg width="22" height="16" viewBox="0 0 22 16"><path d="M0 0h9l5 16H0z" fill="#ff6a3d" /><path d="M12 0h10v16h-5z" fill="#ece8df" /></svg>Offcut</span><Btn icon={<FolderOpen size={15} />} onClick={() => set({ dialog: 'projects' })} id="projects">Projects</Btn>
    <input className="pname" aria-label="Project name" value={name ?? p.name} onFocus={(e) => { setName(p.name); e.target.select(); }} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} onBlur={() => { if (name != null && name !== p.name) edit('Rename project', (q) => ({ ...q, name: name.trim() || 'Untitled video' })); setName(null); }} />
    <span className={`saved ${st}`} data-testid="save-state" role="status"><I size={14} />{S[1]}</span><span className="grow" />
    <Btn icon={<Undo2 size={16} />} tip={past.length ? `Undo ${past[past.length - 1].label.toLowerCase()} (${mod}Z)` : 'Undo'} off={!past.length} onClick={undo} /><Btn icon={<Redo2 size={16} />} tip={future.length ? `Redo ${future[future.length - 1].label.toLowerCase()} (⇧${mod}Z)` : 'Redo'} off={!future.length} onClick={redo} /><Btn icon={<ListVideo size={16} />} tip="Markers and chapters (⇧M)" onClick={() => set({ dialog: 'markers' })} /><Btn icon={<Clock3 size={15} />} tip="Earlier versions" onClick={() => set({ dialog: 'history' })} /><Btn icon={<CircleHelp size={16} />} tip="Keyboard shortcuts (?)" onClick={() => set({ dialog: 'keys' })} />
    <button type="button" id="export" className="btn primary exportbtn" onClick={() => set({ dialog: 'export' })}>{run && <i style={{ width: `${run.progress * 100}%` }} />}<span>{run ? `Exporting ${Math.floor(run.progress * 100)}%` : 'Export'}</span></button></header>;
}

function keys(e: KeyboardEvent) {
  const t = e.target as HTMLElement, st = get(); if (st.dialog || t.closest('textarea,select,[contenteditable]') || (t.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'button'].includes((t as HTMLInputElement).type))) return;
  const m = e.metaKey || e.ctrlKey, s = e.shiftKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, src = st.source; const go = (f: () => void) => { e.preventDefault(); f(); };
  const chosen = () => st.mediaSel.map((id) => ({ m: st.media.get(id)! })).filter((x) => x.m);
  if (m) {
    if (k === 'z') return go(s ? redo : undo); if (k === 'y') return go(redo); if (k === 's') return go(() => void save()); if (k === 'c' && !getSelection()?.toString()) return go(A.copy); if (k === 'x') return go(A.cut); if (k === 'v') return go(s ? A.pasteLook : A.paste); if (k === 'd') return go(A.duplicate); if (k === 'a') return go(() => select(s ? [] : allKeys())); if (k === 'e') return go(() => set({ dialog: 'export' })); if (k === '=' || k === '+') return go(() => zoomApi.to(st.zoom * 1.5)); if (k === '-') return go(() => zoomApi.to(st.zoom / 1.5)); if (k === 'b') return go(() => A.splitHere()); return;
  }
  if (e.altKey) return; const f = 1 / st.project.fps;
  switch (k) {
    case ' ': return go(() => { if (t.tagName === 'BUTTON') t.blur(); player.toggle(); }); case 'k': return go(() => player.pause()); case 'l': return go(() => player.shuttle(1)); case 'j': return go(() => player.shuttle(-1));
    case 'ArrowLeft': return go(() => { A.stepFrames(s ? -Math.round(st.project.fps) : -1); revealed?.(); }); case 'ArrowRight': return go(() => { A.stepFrames(s ? Math.round(st.project.fps) : 1); revealed?.(); }); case 'ArrowUp': return go(() => { if (src) player.seek(0); else A.jump(-1); revealed?.(); }); case 'ArrowDown': return go(() => { if (src) player.seek(player.end); else A.jump(1); revealed?.(); }); case 'Home': return go(() => { player.seek(0); revealed?.(); }); case 'End': return go(() => { player.seek(player.end); revealed?.(); });
    case 'i': return go(() => { if (src) set({ source: { ...src, from: Math.min(player.time, src.to - 0.05) } }); else A.mark('from'); }); case 'o': return go(() => { if (src) set({ source: { ...src, to: Math.max(player.time, src.from + 0.05) } }); else A.mark('to'); });
    case 'Escape': if (src) return go(() => set({ source: null })); if (st.tool === 'blade') return go(() => set({ tool: 'select' })); return go(() => select([])); case '?': return go(() => set({ dialog: 'keys' })); case 'f': return go(() => { if (s) document.getElementById('fullscreen')?.click(); else { const r = picked().find((x) => x.kind === 'clip' || x.kind === 'overlay') ?? ops.under(st.project, player.time).find((x) => x.kind === 'clip'); if (r) void A.freezeHere(r.key); } });
    case 'e': case 'd': case 'c': { const w = k === 'e' ? 'end' : k === 'd' ? 'insert' : 'overlay'; if (src) return go(() => { const x = st.media.get(src.id)!; set({ source: null }); requestAnimationFrame(() => A.addToTimeline([{ m: x, from: src.from, to: src.to }], w)); }); if (chosen().length) return go(() => A.addToTimeline(chosen(), w)); return; }
  }
  if (src) return;
  switch (k) {
    case 's': return go(s ? A.splitAll : () => A.splitHere()); case 'q': return go(() => A.trimHere('start')); case 'w': return go(() => A.trimHere('end')); case 'a': return go(() => set({ tool: 'select' })); case 'b': return go(() => set({ tool: st.tool === 'blade' ? 'select' : 'blade' }));
    case 'Backspace': case 'Delete': return go(() => A.del(s ? false : undefined)); case 'g': return go(() => A.toggle('magnet')); case 'n': return go(() => A.toggle('snap')); case 'm': return go(() => (s ? set({ dialog: 'markers' }) : A.addMarker())); case 't': return go(() => (s ? A.setTransition('crossfade') : A.addTitle([{ text: 'Your title' }]))); case 'x': return go(() => (s ? A.cutRange() : set({ range: null }))); case 'z': if (s) return go(zoomApi.fit); return; case 'v': return go(hide);
    case '[': case ']': return go(() => { const side = k === '[' ? 'fadeIn' : 'fadeOut'; edit('Fade', (p) => picked().reduce((q, r) => { const end = r.it.end ?? r.it.start + (r.it.out - r.it.in) / (r.it.speed ?? 1), v = side === 'fadeIn' ? player.time - r.it.start : end - player.time; return r.kind !== 'caption' && v >= 0 && player.time >= r.it.start && player.time <= end ? ops.patch(q, r.key, (x) => ({ ...x, [side]: Math.round(v * 1000) / 1000 })) : q; }, p)); });
    case ',': case '.': return go(() => { const d = (k === '.' ? 1 : -1) * f * (s ? 10 : 1); const free = picked().filter((r) => !(r.kind === 'clip' && st.magnet)); if (free.length) edit('Nudge', (p) => { const r = free[0]; return ops.move(p, free.map((x) => x.key), r.key, { start: r.it.start + d, lane: A.laneOf(r), ripple: st.magnet, pointer: 0, media: st.media }).p; }, { group: 'nudge' }); });
  }
}

function Shell() {
  const ready = use((s) => s.ready), fatal = use((s) => s.fatal), toasts = use((s) => s.toasts), name = use((s) => s.project.name), [drop, setDrop] = useState(false), [size, setSize] = useState(() => ({ lib: pref('lib', 336), ins: pref('ins', 300), tl: pref('tl', 320) }));
  useEffect(() => { document.title = `${name} · Offcut`; }, [name]);
  useEffect(() => { addEventListener('keydown', keys); const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files') && !dnd.items; const over = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setDrop(true); } }, leave = (e: DragEvent) => { if (!e.relatedTarget) setDrop(false); }, dropped = (e: DragEvent) => { setDrop(false); if (files(e) && !e.defaultPrevented) { e.preventDefault(); importFiles([...e.dataTransfer!.files]); } }; addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', dropped); return () => { removeEventListener('keydown', keys); removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', dropped); }; }, []);
  const grip = (k: 'lib' | 'ins' | 'tl', dir: 1 | -1, lo: number, hi: () => number) => ({ onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); const p0 = k === 'tl' ? e.clientY : e.clientX, v0 = size[k]; let v = v0; const m = (q: PointerEvent) => { v = Math.max(lo, Math.min(hi(), v0 + dir * ((k === 'tl' ? q.clientY : q.clientX) - p0))); setSize((s) => ({ ...s, [k]: v })); }, u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); setPref(k, v); }; addEventListener('pointermove', m); addEventListener('pointerup', u); } });
  if (fatal) return <div className="fatal"><h1>The editor could not start</h1><p>{fatal}</p><Btn kind="primary" onClick={() => location.reload()}>Try again</Btn></div>;
  if (!ready) return <div className="fatal"><p>Opening…</p></div>;
  return <div className="app" style={{ '--lib': size.lib + 'px', '--ins': size.ins + 'px', '--tl': `min(${size.tl}px, 62vh)` } as any}><TopBar /><Library /><div className="grip v a" {...grip('lib', 1, 260, () => 560)} /><Viewer /><div className="grip v b" {...grip('ins', -1, 250, () => 460)} /><Inspector /><div className="grip h" {...grip('tl', -1, 170, () => innerHeight * 0.62)} /><Timeline />
    {drop && <div className="dropzone"><span>Drop to import</span></div>}<Menu /><Dialogs /><div className="toasts" role="status">{toasts.map((t) => <div key={t.id} className={t.bad ? 'bad' : ''}>{t.text}{t.action && <Btn kind="tiny" onClick={() => { t.action!.run(); set({ toasts: [] }); }}>{t.action.label}</Btn>}</div>)}</div></div>;
}

createRoot(document.getElementById('root')!).render(<Shell />);
const fonts = loadFonts().catch(oops).then(() => player.invalidate());
const wanted = new URLSearchParams(location.search).get('project');
(async () => { let id = wanted; if (!id && !hasNewDraft()) { id = pref('last', null); if (id && !(await fetch('/api/projects/' + id)).ok) id = null; } await fonts; await open(id); void watchMedia(); })().catch((e) => set({ fatal: (e as Error).message }));
if (location.hash === '#debug') Object.assign(window, { offcut: { player, get, set, edit, A, ops, open } });
