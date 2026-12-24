import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, CloudOff, FolderOpen, History as HistoryIcon, Keyboard, LoaderCircle, Redo2, Share, TriangleAlert, Undo2, X } from 'lucide-react';
import { itemEnd, allItems, find, locked, q } from '../ops.ts';
import * as A from '../actions.ts';
import { stepKey } from '../props.ts';
import { dropToast, edit, flush, fpsOf, get, mediaOf, player, redo, select, set, setUi, toast, undo, useStore } from '../store.ts';
import { Btn, cx, MenuHost } from './controls.tsx';
import { Dialogs } from './Dialogs.tsx';
import { Inspector } from './Inspector.tsx';
import { Library } from './Library.tsx';
import { Timeline, toggleHidden } from './Timeline.tsx';
import { sourceMark, sourcePlayer, sourcePut, SourceView, Viewer } from './Viewer.tsx';

const tl = (detail: string) => dispatchEvent(new CustomEvent('offcut:timeline', { detail }));

function TopBar() {
  const p = useStore((s) => s.project)!, save = useStore((s) => s.save), err = useStore((s) => s.saveError), past = useStore((s) => s.past), future = useStore((s) => s.future), exps = useStore((s) => s.exports), running = exps.find((e) => e.status === 'running' || e.status === 'queued');
  const state = { saved: ['Saved', <Check size={13} />], dirty: ['Saving', <LoaderCircle size={13} className="turn" />], saving: ['Saving', <LoaderCircle size={13} className="turn" />], offline: ['Offline, kept in this browser', <CloudOff size={13} />], error: ['Not saved', <TriangleAlert size={13} />], conflict: ['Changed elsewhere', <TriangleAlert size={13} />] }[save] as [string, ReactNode];
  return <header className="top"><button className="brand" title="All projects" onClick={() => setUi({ dialog: 'projects' })}><svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#f2c230" /><path d="M6 21 19 8h7L13 21z" fill="#181713" /><path d="M6 25h20" stroke="#181713" strokeWidth="2.5" /></svg><b>Offcut</b></button>
    <Btn kind="quiet" title="Projects" onClick={() => setUi({ dialog: 'projects' })}><FolderOpen size={15} /></Btn>
    <input className="pname" aria-label="Project name" value={p.name} spellCheck={false} onChange={(e) => edit('Rename project', (d) => { d.name = e.target.value; }, 'name')} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} onBlur={() => { if (!p.name.trim()) edit('Rename project', (d) => { d.name = 'Untitled video'; }); }} />
    <span className={cx('save', save)} title={err ?? 'Every change is saved by itself'} role="status">{state[1]}<span>{state[0]}</span></span><span className="space" />
    <Btn kind="quiet" title={past.length ? `Undo: ${past.at(-1)!.label || 'last change'} (⌘Z)` : 'Nothing to undo'} disabled={!past.length} onClick={undo}><Undo2 size={16} /></Btn><Btn kind="quiet" title={future.length ? `Redo: ${future.at(-1)!.label || 'change'} (⇧⌘Z)` : 'Nothing to redo'} disabled={!future.length} onClick={redo}><Redo2 size={16} /></Btn><Btn kind="quiet" title="Older versions" onClick={() => setUi({ dialog: 'history' })}><HistoryIcon size={15} /></Btn><Btn kind="quiet" title="Shortcuts (?)" onClick={() => setUi({ dialog: 'help' })}><Keyboard size={16} /></Btn>
    <button className={cx('btn main export', running && 'run')} title="Export (⌘E)" onClick={() => setUi({ dialog: 'export' })}>{running && <i style={{ width: `${running.progress * 100}%` }} />}<Share size={14} /><span>{running ? `Exporting ${Math.floor(running.progress * 100)}%` : 'Export'}</span></button></header>;
}

function cuts() { const s = new Set<number>([0]); for (const f of allItems(get().project!)) if (f.kind !== 'caption') { s.add(f.item.start); s.add(itemEnd(f)); } return [...s].sort((a, b) => a - b); }
function mark(k: 'in' | 'out') { const { range, project } = get(), t = q(project!, player.time), end = player.duration; if (!end) return; let r: [number, number] = k === 'in' ? [t, range && range[1] > t ? range[1] : end] : [range && range[0] < t ? range[0] : 0, t]; if (r[1] - r[0] < 0.02) return; set({ range: r }); player.range = r; }
function nudge(d: number) { const p = get().project!, ids = get().selection, f = 1 / fpsOf(), fs = ids.map((i) => find(p, i)).filter((x) => x && !locked(p, x) && !(x.kind === 'clip' && get().ui.magnetic)); if (!fs.length) return get().selection.length ? toast('Clips on the main track stick together. Switch the magnet off to move them freely.') : undefined; const dd = Math.max(d * f, -Math.min(...fs.map((x) => x!.item.start))); edit('Nudge', (x) => { for (const y of fs) { const it = find(x, y!.item.id)!.item; it.start += dd; if ('end' in it) it.end += dd; } }, 'nudge'); }
let speed = 0;
function shuttle(dir: 1 | -1) { const on = player.playing; if (!on) speed = 0; speed = Math.sign(speed) === dir ? Math.max(-8, Math.min(8, speed * 2)) : dir; player.play(speed); }

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement, s = get(); if (!s.project || t.closest?.('input:not([type=range]):not([type=color]),textarea,select,[contenteditable]') || document.querySelector('.dialog,.menu')) return;
  const m = e.metaKey || e.ctrlKey, sh = e.shiftKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, src = s.source && sourcePlayer, pl = src || player, fr = 1 / fpsOf(), go = (f: () => void) => { e.preventDefault(); f(); };
  if (m) {
    if (e.altKey) return; const cmd: Record<string, () => void> = { z: sh ? redo : undo, y: redo, c: () => A.copy(), x: A.cut, d: A.duplicate, a: A.selectAll, e: () => setUi({ dialog: 'export' }), i: () => A.chooseFiles(), s: sh ? () => A.splitAtPlayhead(true) : () => void flush(), b: () => A.splitAtPlayhead(sh), '=': () => tl('in'), '+': () => tl('in'), '-': () => tl('out'), f: () => { if (sh) { if (document.fullscreenElement) void document.exitFullscreen(); else void document.querySelector('.viewer')?.requestFullscreen(); } } };
    if (k === 'c' && getSelection()?.toString()) return; if (k === 'v') { if (sh) go(A.pasteAttributes); return; } if (k === 'f' && !sh) return; if (cmd[k]) go(cmd[k]); return;
  }
  if (e.altKey) return;
  switch (k) {
    case ' ': return t.closest?.('button') && t.matches(':focus-visible') ? undefined : go(() => { if (!e.repeat) pl.toggle(); });
    case 'k': return go(() => pl.pause()); case 'l': return go(() => (sh ? setUi({ loop: !s.ui.loop }) : src ? src.play() : shuttle(1))); case 'j': return go(() => shuttle(-1));
    case 'ArrowLeft': case 'ArrowRight': return go(() => { if (pl.playing) pl.pause(); pl.seek(pl.time + (k === 'ArrowLeft' ? -1 : 1) * (sh ? 1 : fr) + 1e-4); tl('show'); });
    case 'ArrowUp': return go(() => { player.pause(); player.seek(cuts().filter((x) => x < player.time - fr / 2).at(-1) ?? 0); tl('show'); }); case 'ArrowDown': return go(() => { player.pause(); player.seek(cuts().find((x) => x > player.time + fr / 2) ?? player.duration); tl('show'); });
    case 'Home': return go(() => { pl.seek(0); tl('show'); }); case 'End': return go(() => { pl.seek(pl.duration); tl('show'); });
    case 's': return go(() => (sh ? setUi({ skim: !s.ui.skim }) : A.splitAtPlayhead())); case 'q': return go(() => A.trimToPlayhead('l')); case 'w': return go(() => A.trimToPlayhead('r'));
    case 'a': return go(() => setUi({ tool: 'select' })); case 'b': return go(() => setUi({ tool: 'blade' })); case 't': return go(() => (sh ? A.toggleTransition() : setUi({ tool: 'trim' })));
    case 'e': return src ? go(() => sourcePut(mediaOf(s.source!.id)?.type === 'audio' ? { where: 'audio', t: player.time } : { where: 'end', t: 0 })) : undefined;
    case 'n': return go(() => setUi({ snap: !s.ui.snap })); case 'p': return go(() => setUi({ magnetic: !s.ui.magnetic })); case 'm': return go(() => A.addMarker()); case 'v': return go(toggleHidden); case 'f': return sh ? go(() => void A.freezeFrame()) : undefined; case 'z': return sh ? go(() => tl('fit')) : undefined;
    case 'i': return go(() => { if (sh) stepKey(-1); else if (src) sourceMark('in'); else mark('in'); }); case 'o': return go(() => { if (sh) stepKey(1); else if (src) sourceMark('out'); else mark('out'); }); case 'x': return go(() => { set({ range: null }); player.range = null; });
    case ',': case '<': return go(() => nudge(sh ? -10 : -1)); case '.': case '>': return go(() => nudge(sh ? 10 : 1));
    case 'Backspace': case 'Delete': return go(() => A.remove(sh)); case '?': return go(() => setUi({ dialog: 'help' }));
    case 'Enter': { const f = A.selected()[0]; if (f?.kind === 'title') go(() => { player.pause(); set({ editing: f.item.id }); }); return; }
    case 'Escape': return go(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); if (s.cropping) set({ cropping: null }); else if (s.source) set({ source: null }); else if (s.ui.tool !== 'select') setUi({ tool: 'select' }); else { select([]); set({ transition: null }); } });
  }
}

/** A line between two panels that can be dragged. */
function Grip({ k, dir, min, max }: { k: 'leftW' | 'rightW' | 'bottomH'; dir: 1 | -1; min: number; max: () => number }) { const y = k === 'bottomH'; return <div className={cx('grip', y && 'y')} role="separator" aria-orientation={y ? 'horizontal' : 'vertical'} onPointerDown={(e) => { e.preventDefault(); const s = y ? e.clientY : e.clientX, v = get().ui[k], mv = (m: PointerEvent) => setUi({ [k]: Math.max(min, Math.min(max(), v + dir * ((y ? m.clientY : m.clientX) - s))) }), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); }} />; }

class Guard extends Component<{ children: ReactNode; name: string }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } componentDidCatch(e: unknown) { console.error(e); } render() { return this.state.bad ? <div className="void"><b>{this.props.name} had a problem</b><p>Your work is safe.</p><Btn onClick={() => this.setState({ bad: false })}>Show it again</Btn></div> : this.props.children; } }

function Toasts() { const l = useStore((s) => s.toasts); return <div className="toasts" aria-live="polite">{l.map((t) => <div key={t.id} className={cx('toast', t.tone)}><span>{t.text}</span>{t.action && <button onClick={() => { t.action!.run(); dropToast(t.id); }}>{t.action.label}</button>}<button aria-label="Dismiss" onClick={() => dropToast(t.id)}><X size={13} /></button></div>)}</div>; }

export function App() {
  const has = useStore((s) => !!s.project), loading = useStore((s) => s.loading), ui = useStore((s) => s.ui), src = useStore((s) => s.source), [drop, setDrop] = useState(false), depth = useRef(0), name = useStore((s) => s.project?.name);
  useEffect(() => { if (name) document.title = `${name} · Offcut`; }, [name]);
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files'), en = (e: DragEvent) => { if (files(e)) { depth.current++; setDrop(true); } }, le = (e: DragEvent) => { if (files(e) && --depth.current <= 0) { depth.current = 0; setDrop(false); } }, ov = (e: DragEvent) => { if (files(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } }, end = () => { depth.current = 0; setDrop(false); };
    const dr = (e: DragEvent) => { end(); if (!files(e)) return; e.preventDefault(); const p = get().project; if (!p || (e as any).offcutDone) return; const inView = (e.target as HTMLElement).closest?.('.viewer'); void A.importFiles(e.dataTransfer!.files, inView ? { where: 'end', t: 0 } : undefined); setUi({ panel: 'media' }); };
    const pa = (e: ClipboardEvent) => { if ((e.target as HTMLElement).closest?.('input,textarea') || document.querySelector('.dialog')) return; e.preventDefault(); const f = e.clipboardData?.files; if (f?.length) void A.importFiles(f, { where: get().project!.clips.length ? 'overlay' : 'end', t: player.time }); else A.paste(); };
    addEventListener('keydown', onKey); addEventListener('dragenter', en); addEventListener('dragleave', le); addEventListener('dragover', ov); addEventListener('drop', dr); addEventListener('drop', end, true); addEventListener('paste', pa);
    return () => { removeEventListener('keydown', onKey); removeEventListener('dragenter', en); removeEventListener('dragleave', le); removeEventListener('dragover', ov); removeEventListener('drop', dr); removeEventListener('drop', end, true); removeEventListener('paste', pa); };
  }, []);
  if (!has) return <div className="boot"><LoaderCircle className="turn" size={22} /><span>{loading ?? 'Opening'}</span></div>;
  return <div className="app" style={{ gridTemplateColumns: `${ui.leftW}px minmax(280px, 1fr) ${ui.rightW}px`, gridTemplateRows: `46px minmax(200px, 1fr) ${ui.bottomH}px` }}>
    <TopBar /><Guard name="The library"><Library /></Guard><Guard name="The viewer">{src ? <SourceView key={src.id} /> : <Viewer />}</Guard><Guard name="The inspector"><Inspector /></Guard><Guard name="The timeline"><Timeline /></Guard>
    <div className="grips"><div style={{ left: ui.leftW, top: 46, bottom: ui.bottomH }}><Grip k="leftW" dir={1} min={250} max={() => innerWidth - get().ui.rightW - 320} /></div><div style={{ right: ui.rightW, top: 46, bottom: ui.bottomH }}><Grip k="rightW" dir={-1} min={270} max={() => innerWidth - get().ui.leftW - 320} /></div><div style={{ left: 0, right: 0, bottom: ui.bottomH }}><Grip k="bottomH" dir={-1} min={180} max={() => innerHeight - 280} /></div></div>
    {drop && <div className="dropzone"><b>Drop to import</b><span>On the timeline: it lands where you drop it. Anywhere else: it goes into the library.</span></div>}{loading && <div className="boot over"><LoaderCircle className="turn" size={22} /><span>{loading}</span></div>}
    <Dialogs /><Toasts /><MenuHost /></div>;
}
