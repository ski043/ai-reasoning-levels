import { useEffect, useState } from 'react';
import { Copy, Download, Play, Plus, Trash2, X } from 'lucide-react';
import type { MediaInfo, Project } from '../../../shared/model.ts';
import { projectDuration } from '../../../shared/model.ts';

import * as A from '../actions.ts';
import { api, type ExportItem, type ProjectCard } from '../api.ts';
import { blank, edit, ensureSaved, fail, fpsOf, get, mediaOf, openProject, player, projectId, resolveConflict, set, setUi, toast, useStore } from '../store.ts';
import { FORMATS, sizeFor } from './Inspector.tsx';
import { Btn, bytes, cx, Dialog, Pick, Row, Seg, short, Slide, Switch, timecode } from './controls.tsx';

const close = () => setUi({ dialog: null });
export function Dialogs() { const d = useStore((s) => s.ui.dialog), save = useStore((s) => s.save); if (save === 'conflict') return <Conflict />; return d === 'export' ? <ExportDialog /> : d === 'projects' ? <Projects /> : d === 'silence' ? <Silence /> : d === 'help' ? <Help /> : d === 'history' ? <History /> : null; }

const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };

function ExportDialog() {
  const p = useStore((s) => s.project)!, list = useStore((s) => s.exports), range = useStore((s) => s.range), [q, setQ] = useState<'high' | 'balanced' | 'small'>('high'), side = Math.min(p.width, p.height), [h, setH] = useState(''), [part, setPart] = useState(!!range), [busy, setBusy] = useState(false), [watch, setWatch] = useState<string | null>(null), dur = projectDuration(p), len = part && range ? range[1] - range[0] : dur;
  const k = h ? +h / side : 1, W = Math.round((p.width * k) / 2) * 2, H = Math.round((p.height * k) / 2) * 2, waiting = [...p.clips, ...(p.overlays ?? []), ...p.audio].some((c) => !mediaOf(c.mediaId));
  const start = async () => { setBusy(true); try { const id = await ensureSaved(); const e = await api.startExport(id, { quality: q, ...(h ? { height: H } : {}), ...(part && range ? { from: range[0], to: range[1] } : {}) }); if (!get().exports.some((x) => x.id === e.id)) set({ exports: [e, ...get().exports] }); } catch (e) { fail(e); } setBusy(false); };
  return <Dialog title="Export" wide onClose={close} foot={<><span className="sum">{W} × {H}, {p.fps} fps, {timecode(len, fpsOf(), false)}, MP4</span><Btn kind="main" disabled={busy || !dur || waiting} onClick={() => void start()}>{busy ? 'Starting…' : 'Export video'}</Btn></>}>
    {!dur ? <p>The timeline is empty. Add a clip first.</p> : <><Row label="Quality"><Seg label="Quality" value={q} options={[['high', 'Best'], ['balanced', 'Balanced'], ['small', 'Small file']]} onChange={setQ} /></Row>
      <Row label="Size"><Pick label="Export size" value={h} options={[['', `Like the project, ${side}p`], ...[2160, 1440, 1080, 720, 480].filter((x) => x < side).map((x) => [String(x), `${x}p`] as const)]} onChange={setH} /></Row>{range && <Row label="Only the marked range"><Switch label="Only the marked range" on={part} onChange={setPart} /><span className="sum">{short(range[1] - range[0])}</span></Row>}
      {!!p.markers?.length && <Row label="Chapters"><Btn onClick={() => { void navigator.clipboard.writeText(A.chapters(p)).then(() => toast('Chapters copied. Paste them into your video description.', 'good'), () => A.download(A.chapters(p), `${p.name} chapters.txt`)); }}><Copy size={13} /> Copy for the description</Btn></Row>}</>}
    {list.length > 0 && <div className="exports"><h3>Exports of this project</h3>{list.map((e) => <ExportRow key={e.id} e={e} open={watch === e.id} onWatch={() => { player.pause(); setWatch(watch === e.id ? null : e.id); }} />)}</div>}</Dialog>;
}
function ExportRow({ e, open, onWatch }: { e: ExportItem; open: boolean; onWatch: () => void }) {
  const live = e.status === 'running' || e.status === 'queued', pc = Math.floor(e.progress * 100);
  return <div className={cx('exp', e.status)}><div className="line"><div><b>{e.name}</b><span>{e.width} × {e.height}, {short(e.duration)}{e.size ? `, ${bytes(e.size)}` : ''}, {ago(e.createdAt)}</span></div>
    {e.status === 'queued' && <em>Waiting</em>}{e.status === 'running' && <em>{pc}%</em>}{e.status === 'cancelled' && <em>Cancelled</em>}{e.status === 'failed' && <em title={e.error ?? ''}>Failed</em>}
    {live && <Btn title="Cancel this export" onClick={() => void api.cancelExport(e.id).then((x) => set({ exports: get().exports.map((y) => (y.id === x.id ? x : y)) })).catch(fail)}><X size={14} /></Btn>}{e.status === 'done' && <><Btn title="Watch it here" on={open} onClick={onWatch}><Play size={13} fill="currentColor" /></Btn><a className="btn main" href={`/api/exports/${e.id}/file?download`} download={`${e.name}.mp4`}><Download size={14} /> Download</a></>}</div>
    {live && <div className="prog" role="progressbar" aria-valuenow={pc} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${e.progress * 100}%` }} /></div>}{e.status === 'failed' && <p className="bad">{e.error}</p>}{open && <video src={`/api/exports/${e.id}/file`} controls autoPlay onKeyDown={(k) => k.stopPropagation()} />}</div>;
}

function Projects() {
  const [list, setList] = useState<ProjectCard[] | null>(null), [sure, setSure] = useState<string | null>(null), cur = projectId(), load = () => void api.projects().then((l) => setList(l.sort((a, b) => b.updatedAt - a.updatedAt))).catch(fail); useEffect(load, []);
  const make = (a: number, b: number) => { const [width, height] = sizeFor(a, b, 1080); close(); void openProject(null, blank({ width, height, autoFormat: false })); }, open = (id: string) => { close(); if (id !== cur) void openProject(id); };
  const copy = async (id: string) => { try { const { id: _i, version: _v, ...d } = await api.project(id); await api.create({ ...d, name: `${d.name} (copy)` } as Project); load(); } catch (e) { fail(e); } }, del = async (id: string) => { try { await api.deleteProject(id); setSure(null); if (id === cur) { close(); void openProject(null, blank()); } else load(); } catch (e) { fail(e); } };
  return <Dialog title="Projects" wide onClose={close}><div className="newrow"><button onClick={() => { close(); void openProject(null, blank()); }}><i><Plus size={18} /></i><b>New</b><span>Takes the shape of your first clip</span></button>{FORMATS.slice(0, 4).map(([n, l, a, b]) => <button key={n} onClick={() => make(a, b)}><i style={{ aspectRatio: `${a}/${b}`, [a > b ? 'width' : 'height']: 34 } as any} className="shape" /><b>{n}</b><span>{l}</span></button>)}</div>
    {!list ? <p>Loading…</p> : <div className="projs">{list.map((p) => <div key={p.id} className={cx('proj', p.id === cur && 'on')}><button className="open" onClick={() => open(p.id)}><div className="pic">{p.poster ? <img src={`/api/media/${p.poster}/poster`} alt="" loading="lazy" /> : <span>Empty</span>}<time>{short(p.duration)}</time></div><b>{p.name}</b><span>{p.width} × {p.height}, {ago(p.updatedAt)}</span></button>{sure === p.id ? <div className="sure"><span>Delete it?</span><Btn kind="danger" onClick={() => void del(p.id)}>Delete</Btn><Btn onClick={() => setSure(null)}>Keep</Btn></div> : <div className="acts"><button title="Duplicate" onClick={() => void copy(p.id)}><Copy size={13} /></button><button title="Delete" onClick={() => setSure(p.id)}><Trash2 size={13} /></button></div>}</div>)}</div>}</Dialog>;
}

function Silence() {
  const [lv, setLv] = useState(-38), [min, setMin] = useState(0.45), [pad, setPad] = useState(0.08), [res, setRes] = useState<{ n: number; s: number } | null>(null); useStore((s) => s.selection); const fs = A.selected().filter((f) => (f.kind === 'clip' || f.kind === 'audio') && mediaOf(f.item.mediaId)?.hasAudio), key = fs.map((f) => f.item.id).join();
  useEffect(() => { let on = true; void Promise.all(fs.map((f) => A.silences(mediaOf(f.item.mediaId) as MediaInfo, lv, min, pad, f.item.in, f.item.out))).then((r) => on && setRes({ n: r.flat().length, s: r.flat().reduce((x, [a, b]) => x + b - a, 0) })).catch((e) => on && fail(e)); return () => { on = false; }; }, [lv, min, pad, key]);
  return <Dialog title="Remove silences" onClose={close} foot={<><span className="sum">{fs.length ? (res ? (res.n ? `${res.n} ${res.n === 1 ? 'pause' : 'pauses'}, ${res.s.toFixed(1)} seconds` : 'No pauses found') : 'Listening…') : 'Select a clip with sound first'}</span><Btn kind="main" disabled={!res?.n} onClick={() => { close(); void A.removeSilence(lv, min, pad); }}>Cut them out</Btn></>}>
    <p>Cuts the pauses out of the selected clips and closes the gaps.</p><Slide label="Quieter than" value={lv} min={-60} max={-15} neutral={-38} unit=" dB" onChange={setLv} /><Slide label="Longer than" value={min} min={0.15} max={3} step={0.05} neutral={0.45} unit=" s" onChange={setMin} /><Slide label="Keep around words" value={pad} min={0} max={0.5} step={0.01} neutral={0.08} unit=" s" onChange={setPad} /></Dialog>;
}

function History() {
  const [l, setL] = useState<{ id: number; version: number; savedAt: number }[] | null>(null), id = projectId(); useEffect(() => { if (id) void api.history(id).then(setL).catch(fail); else setL([]); }, []);
  const back = async (v: number) => { try { const d = await api.historyDoc(id!, v); edit('Restore an older version', (p) => { for (const k of Object.keys(p)) if (!['id', 'version', 'bin'].includes(k)) delete (p as any)[k]; for (const [k, x] of Object.entries(d)) if (!['id', 'version', 'bin'].includes(k)) (p as any)[k] = x; }); close(); toast('The older version is back. Undo returns to the newer one.', 'good'); } catch (e) { fail(e); } };
  return <Dialog title="Older versions" onClose={close}>{!l ? <p>Loading…</p> : !l.length ? <p>There are no older versions yet. Offcut keeps some while you work.</p> : <div className="listy">{l.map((v) => <button key={v.id} onClick={() => void back(v.id)}><b>{new Date(v.savedAt).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</b><span>{ago(v.savedAt)}</span></button>)}</div>}</Dialog>;
}

function Conflict() {
  const [busy, setBusy] = useState(false), go = (h: 'mine' | 'theirs' | 'copy') => { setBusy(true); void resolveConflict(h).catch(fail).finally(() => setBusy(false)); };
  return <Dialog title="This project was changed somewhere else" foot={<><Btn disabled={busy} onClick={() => go('theirs')}>Load the other version</Btn><Btn disabled={busy} onClick={() => go('mine')}>Keep mine</Btn><Btn kind="main" disabled={busy} onClick={() => go('copy')}>Save mine as a copy</Btn></>}><p>Another window or person saved it while you were working. Nothing is lost: your version is still here. Which one do you want to go on with?</p></Dialog>;
}

const KEYS: [string, [string, string][]][] = [
  ['Play', [['Space', 'Play or pause'], ['J K L', 'Backwards, stop, forwards. Press again for faster'], ['← →', 'One frame'], ['⇧← ⇧→', 'One second'], ['↑ ↓', 'Previous or next cut'], ['Home End', 'Start or end'], ['⇧L', 'Loop'], ['⇧⌘F', 'Full screen']]],
  ['Cut', [['S', 'Split at the playhead'], ['⇧⌘S', 'Split all tracks'], ['Q W', 'Trim the start or end to the playhead'], ['⌫', 'Delete and close the gap'], ['⇧⌫', 'Delete and leave a gap'], ['⇧T', 'Add a transition'], [', .', 'Move by one frame'], ['⇧F', 'Freeze frame'], ['V', 'Show or hide']]],
  ['Tools', [['A B T', 'Select, blade, trim'], ['N', 'Snapping'], ['P', 'Magnetic storyline'], ['⇧S', 'Skimming'], ['M', 'Add a marker'], ['I O X', 'Range start, end, clear'], ['⇧I ⇧O', 'Previous or next keyframe'], ['E', 'Add the opened file at the end'], ['⌘+ ⌘−', 'Zoom'], ['⇧Z', 'Show everything']]],
  ['Project', [['⌘Z ⇧⌘Z', 'Undo, redo'], ['⌘C ⌘X ⌘V', 'Copy, cut, paste'], ['⇧⌘V', 'Paste only the look and sound'], ['⌘D', 'Duplicate'], ['⌘A', 'Select all'], ['⌘I', 'Import'], ['⌘E', 'Export'], ['⌘S', 'Save now (it also saves by itself)'], ['?', 'This list']]],
];
function Help() { const mac = /Mac/.test(navigator.platform), k = (s: string) => (mac ? s : s.replace(/⌘/g, 'Ctrl ').replace(/⇧/g, 'Shift ').replace(/⌫/g, 'Del')); return <Dialog title="Shortcuts" wide onClose={close}><div className="keys">{KEYS.map(([t, l]) => <section key={t}><h3>{t}</h3>{l.map(([a, b]) => <div key={a}><kbd>{k(a)}</kbd><span>{b}</span></div>)}</section>)}</div><p className="note">On the timeline: hold ⌥ while dragging to copy a clip, or while dragging an edge to move the cut between two clips. Press ⌘ during a drag to switch snapping off. ⌘ with the scroll wheel zooms.</p></Dialog>; }
