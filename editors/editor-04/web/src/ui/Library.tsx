import { AudioLines, Blend, Captions as CaptionsIcon, Circle, Film, Flag, Image as ImageIcon, Mic, MoreHorizontal, Music, Play, Plus, Search, Shapes, Sparkles, SquarePlay, Trash2, Type, Upload, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ANIMS_LOOP } from '../../../shared/anim.ts'
import { colorCube, LOOKS } from '../../../shared/color.ts'
import { FX } from '../../../shared/fx.ts'
import { SHAPES } from '../../../shared/shapes.ts'
import { clamp, endOf, projectDuration, timecode } from '../../../shared/time.ts'
import { TRANSITIONS } from '../../../shared/transitions.ts'
import type { Caption, Clip, MediaItem, Project, Title } from '../../../shared/types.ts'
import { usedMedia } from '../../../shared/validate.ts'
import { api, follow, uploadLut } from '../api.ts'
import { audition, BEDS, bedSfx, hush, renderSfx, SFX, type Sfx } from '../engine/sfx.ts'
import { chapterText, parseSubtitles, retext, toCaptions, toSrt, toVtt } from '../model/captions.ts'
import * as ops from '../model/ops.ts'
import { CAPTIONS, splitEmoji, TEXTS, type TextPreset } from '../model/presets.ts'
import * as act from '../state/actions.ts'
import { addMedia, ensureSaved, importFiles } from '../state/session.ts'
import { blank, edit, get, live, select, set, setPref, toast, useStore, type Panel } from '../state/store.ts'
import { Btn, Drop, Section, Seg, Select, showMenu, Slider } from './controls.tsx'
import { dragProps } from './dnd.ts'
import { TextStyleFields } from './Inspector.tsx'
import { posterOf } from './strips.tsx'
import { useTime } from './Viewer.tsx'

const TABS: { id: Panel; label: string; icon: ReactNode }[] = [
  { id: 'media', label: 'Media', icon: <Film size={18} /> }, { id: 'text', label: 'Text', icon: <Type size={18} /> }, { id: 'captions', label: 'Captions', icon: <CaptionsIcon size={18} /> },
  { id: 'elements', label: 'Elements', icon: <Shapes size={18} /> }, { id: 'transitions', label: 'Transitions', icon: <Blend size={18} /> }, { id: 'looks', label: 'Looks', icon: <Sparkles size={18} /> },
  { id: 'sound', label: 'Sound', icon: <Music size={18} /> }, { id: 'markers', label: 'Markers', icon: <Flag size={18} /> },
]
export function Library() {
  const panel = useStore((s) => s.panel)
  return (
    <div className="lib">
      <nav className="rail" aria-label="Library">{TABS.map((t) => <button type="button" key={t.id} className={panel === t.id ? 'on' : ''} onClick={() => set({ panel: t.id })} aria-pressed={panel === t.id}>{t.icon}<span>{t.label}</span></button>)}</nav>
      <div className="panel" key={panel}>{panel === 'media' ? <Media /> : panel === 'text' ? <Texts /> : panel === 'captions' ? <Caps /> : panel === 'elements' ? <Elements /> : panel === 'transitions' ? <Transitions /> : panel === 'looks' ? <Looks /> : panel === 'sound' ? <SoundTools /> : <Markers />}</div>
    </div>
  )
}

export function pickFiles(accept = 'video/*,audio/*,image/*,.mkv,.mov,.mts,.m2ts,.avi,.flac,.heic,.heif,.webm'): Promise<File[]> {
  return new Promise((ok) => { const i = document.getElementById('files') as HTMLInputElement; i.accept = accept; i.value = ''; i.onchange = () => ok([...(i.files ?? [])]); i.click() })
}
export async function importDialog() { const f = await pickFiles(); if (f.length) importFiles(f) }

// ---------------------------------------------------------------- media

const short = (s: number | null) => { if (s === null) return ''; const n = Math.round(s), m = Math.floor(n / 60), h = Math.floor(m / 60), p = (x: number) => String(x).padStart(2, '0'); return h ? `${h}:${p(m % 60)}:${p(n % 60)}` : s < 10 ? `${s.toFixed(1)}s` : `${m}:${p(n % 60)}` }
const size = (n = 0) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

function Media() {
  const media = useStore((s) => s.media), bin = useStore((s) => s.project.bin), uploads = useStore((s) => s.uploads), project = useStore((s) => s.project), all = useStore((s) => s.prefs.allMedia), source = useStore((s) => s.source?.id)
  const [q, setQ] = useState(''), [type, setType] = useState<'all' | 'video' | 'image' | 'audio'>('all'), [picked, setPicked] = useState<string[]>([]), [sort, setSort] = useState<'new' | 'name' | 'long'>('new')
  const used = useMemo(() => usedMedia(project), [project])
  const list = useMemo(() => {
    const mine = new Set([...(bin ?? []), ...used]), l = Object.values(media).filter((m) => (all || mine.has(m.id)) && (type === 'all' || m.type === type) && (!q || m.name.toLowerCase().includes(q.toLowerCase())))
    return sort === 'name' ? l.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : sort === 'long' ? l.sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0)) : l.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  }, [media, bin, used, all, type, q, sort])
  const take = (m: MediaItem) => { const ids = picked.includes(m.id) ? picked : [m.id]; return ids.map((id) => ({ m: get().media[id] })).filter((x) => x.m) }
  const click = (e: React.MouseEvent, m: MediaItem) => {
    if (e.metaKey || e.ctrlKey) { setPicked(picked.includes(m.id) ? picked.filter((x) => x !== m.id) : [...picked, m.id]); return }
    if (e.shiftKey && picked.length) { const a = list.findIndex((x) => x.id === picked[picked.length - 1]), b = list.indexOf(m); setPicked(list.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id)); return }
    setPicked([m.id]); act.openSource(m.id)
  }
  const menu = (e: React.MouseEvent, m: MediaItem) => {
    const l = take(m), sel = get().sel.length === 1 ? ops.find(get().project, get().sel[0]) : null
    showMenu(e, [
      { label: l.length > 1 ? `Add ${l.length} files to the end` : 'Add to the end', keys: 'E', run: () => act.addToTimeline(l, { how: 'append' }) }, { label: 'Insert at the playhead', keys: 'W', run: () => act.insertAtPlayhead(l) },
      m.type !== 'audio' && { label: 'Put on a layer above', keys: 'Q', run: () => act.addToTimeline(l, { how: 'overlay' }) },
      m.type === 'video' && m.hasAudio && { label: 'Add only its sound', run: () => act.addToTimeline(l, { how: 'at', t: live.player.time, lane: 'a0' }) },
      !!sel && ops.isTimed(sel.kind) && { label: 'Replace the selected clip', run: () => act.replaceMedia(sel.item.id, m) }, '-',
      { label: 'Rename', run: () => setNaming(m.id) }, { label: 'Download', run: () => { const a = document.createElement('a'); a.href = `/api/media/${m.id}/file`; a.download = m.name; a.click() } }, '-',
      !all && { label: 'Remove from this project', off: l.some((x) => used.has(x.m.id)), run: () => { const ids = new Set(l.map((x) => x.m.id)); set({ project: { ...get().project, bin: get().project.bin?.filter((x) => !ids.has(x)) } }) } },
      { label: l.length > 1 ? `Delete ${l.length} files` : 'Delete file', danger: true, run: () => act.deleteFile(l.map((x) => x.m.id)) },
    ])
  }
  const [naming, setNaming] = useState<string | null>(null)
  const rename = async (id: string, name: string) => { setNaming(null); const old = media[id]; if (!name.trim() || name === old.name) return; set({ media: { ...get().media, [id]: { ...old, name } } }); await api.renameMedia(id, name).catch((e) => { toast(e.message, 'error'); set({ media: { ...get().media, [id]: old } }) }) }
  return (
    <>
      <div className="p-head"><Btn kind="main" onClick={importDialog} id="import"><Upload size={15} />Import</Btn>
        <Drop kind="line" title="Record" items={() => [{ label: 'Voice', run: () => set({ dialog: 'record' }) }, { label: 'Camera', run: () => { location.hash = 'camera'; set({ dialog: 'record' }) } }, { label: 'Screen', run: () => { location.hash = 'screen'; set({ dialog: 'record' }) } }]}><Circle size={12} fill="var(--accent)" strokeWidth={0} />Record</Drop>
        <Drop kind="line" title="Add a background" items={() => BACKS.map((b) => ({ label: b.name, run: () => makeBackground(b) }))}><ImageIcon size={15} /></Drop></div>
      <div className="p-tools"><label className="search"><Search size={13} /><input placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />{q && <button type="button" onClick={() => setQ('')} aria-label="Clear"><X size={12} /></button>}</label>
        <Drop title="Show" items={() => [{ label: 'Files of this project', checked: !all, run: () => setPref('allMedia', false) }, { label: 'All files', checked: all, run: () => setPref('allMedia', true) }, '-', ...(['all', 'video', 'image', 'audio'] as const).map((t) => ({ label: { all: 'Every kind', video: 'Videos', image: 'Images', audio: 'Sounds' }[t], checked: type === t, run: () => setType(t) })), '-', ...(['new', 'name', 'long'] as const).map((t) => ({ label: { new: 'Newest first', name: 'By name', long: 'Longest first' }[t], checked: sort === t, run: () => setSort(t) }))]}><MoreHorizontal size={16} /></Drop></div>
      <div className="p-body" onPointerDown={(e) => { if (e.target === e.currentTarget) setPicked([]) }}>
        {uploads.map((u) => <div key={u.id} className={`upl ${u.error ? 'bad' : ''}`}><span>{u.name}</span><em>{u.error ?? (u.progress >= 1 ? 'Checking…' : `${Math.round(u.progress * 100)} % of ${size(u.size)}`)}</em>{u.stop && <button type="button" onClick={u.stop} aria-label="Stop"><X size={12} /></button>}{!u.error && <i style={{ width: `${u.progress * 100}%` }} />}</div>)}
        {!list.length && !uploads.length && (q || type !== 'all' ? <p className="hint">Nothing found.</p> : <button type="button" className="dropbox" onClick={importDialog}><Upload size={20} /><b>Drop videos, sounds and images here</b><span>or click to choose files</span></button>)}
        <div className="cards">{list.map((m) => <Card key={m.id} m={m} used={used.has(m.id)} on={picked.includes(m.id) || source === m.id} naming={naming === m.id} click={click} menu={menu} take={take} rename={rename} />)}</div>
        {!all && Object.keys(media).length > list.length && !q && type === 'all' && <button type="button" className="linkish" onClick={() => setPref('allMedia', true)}>Show all {Object.keys(media).length} files on the server</button>}
      </div>
    </>
  )
}
const Card = memo(function Card({ m, used, on, naming, click, menu, take, rename }: { m: MediaItem; used: boolean; on: boolean; naming: boolean; click: (e: React.MouseEvent, m: MediaItem) => void; menu: (e: React.MouseEvent, m: MediaItem) => void; take: (m: MediaItem) => { m: MediaItem }[]; rename: (id: string, n: string) => void }) {
  const [at, setAt] = useState<number | null>(null)
  const n = Math.floor((m.duration ?? 0) / (m.thumbStep ?? 1)), src = m.type === 'video' && at !== null ? `/api/media/${m.id}/thumb/${Math.round(at * n)}` : posterOf(m.id), prep = m.prep ? Math.min(m.prep.preview, m.prep.audio ? 1 : 0.95) : 1
  return (
    <div className={`card ${on ? 'on' : ''}`} {...dragProps(() => ({ kind: 'media', items: take(m) }))} onClick={(e) => click(e, m)} onDoubleClick={() => { act.openSource(null); act.addToTimeline([{ m }], { how: 'append' }) }} onContextMenu={(e) => menu(e, m)} title={`${m.name}\n${m.width ? `${m.width} × ${m.height}` : 'Sound'}${m.fps && m.type === 'video' ? `, ${Math.round(m.fps * 100) / 100} fps` : ''}${m.hdr ? ', HDR' : ''}, ${size(m.size)}`}>
      <div className="card-p" onPointerMove={(e) => { if (m.type === 'video') { const r = e.currentTarget.getBoundingClientRect(); setAt(clamp((e.clientX - r.left) / r.width, 0, 1)) } }} onPointerLeave={() => setAt(null)}>
        {m.type === 'audio' ? <span className="card-a"><AudioLines size={26} /></span> : <img src={src} alt="" draggable={false} loading="lazy" />}
        {at !== null && <i className="card-s" style={{ left: `${at * 100}%` }} />}
        {m.duration !== null && <em>{short(m.duration)}</em>}
        {used && <b title="Used in this video" />}
        <button type="button" className="card-add" aria-label="Add to the end" data-tip="Add to the end" onClick={(e) => { e.stopPropagation(); act.openSource(null); act.addToTimeline([{ m }], { how: 'append' }) }}><Plus size={14} /></button>
        {prep < 1 && <span className="prep" title="Getting ready for smooth playback. You can use it already."><i style={{ width: `${prep * 100}%` }} /></span>}
      </div>
      {naming ? <input autoFocus defaultValue={m.name} onFocus={(e) => e.target.select()} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = m.name; e.currentTarget.blur() } }} onBlur={(e) => rename(m.id, e.target.value)} /> : <span className="card-n">{m.name}</span>}
    </div>
  )
})

const BACKS: { name: string; c: string[]; kind?: 'radial' | 'grid' | 'dots' }[] = [
  { name: 'Black', c: ['#000000'] }, { name: 'White', c: ['#ffffff'] }, { name: 'Vermilion', c: ['#ff5a36'] }, { name: 'Dusk', c: ['#2b1d4f', '#b8506b', '#f2a65a'] }, { name: 'Lagoon', c: ['#0b3a4a', '#1fa39a'] }, { name: 'Meadow', c: ['#27502f', '#c7d36f'] }, { name: 'Spotlight', c: ['#5a5a5a', '#111111'], kind: 'radial' }, { name: 'Paper dots', c: ['#f1ede4', '#c9c0ae'], kind: 'dots' }, { name: 'Blueprint grid', c: ['#15324f', '#2c567d'], kind: 'grid' },
]
async function makeBackground(b: (typeof BACKS)[number]) {
  const p = get().project, c = document.createElement('canvas'), W = c.width = Math.min(3840, p.width), H = c.height = Math.min(3840, p.height), g = c.getContext('2d') as CanvasRenderingContext2D
  if (b.c.length > 1 && !b.kind) { const l = g.createLinearGradient(0, 0, W * 0.6, H); b.c.forEach((x, i) => l.addColorStop(i / (b.c.length - 1), x)); g.fillStyle = l } else if (b.kind === 'radial') { const l = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.hypot(W, H) * 0.55); b.c.forEach((x, i) => l.addColorStop(i / (b.c.length - 1), x)); g.fillStyle = l } else g.fillStyle = b.c[0]
  g.fillRect(0, 0, W, H)
  const s = Math.round(Math.min(W, H) / 18)
  if (b.kind === 'dots') { g.fillStyle = b.c[1]; for (let y = s / 2; y < H; y += s) for (let x = s / 2; x < W; x += s) { g.beginPath(); g.arc(x, y, s * 0.07, 0, 7); g.fill() } }
  if (b.kind === 'grid') { g.fillStyle = b.c[1]; for (let x = 0; x < W; x += s) g.fillRect(x, 0, x % (s * 4) ? 1 : 3, H); for (let y = 0; y < H; y += s) g.fillRect(0, y, W, y % (s * 4) ? 1 : 3) }
  const blob = await new Promise<Blob>((ok) => c.toBlob((x) => ok(x as Blob), 'image/png'))
  const [m] = await importFiles([new File([blob], `${b.name}.png`, { type: 'image/png' })])
  if (m) act.addToTimeline([{ m }], { how: 'append' })
}

// ---------------------------------------------------------------- small live previews

/** A tiny project drawn by the real renderer. Moves while the mouse is on it. */
export function Mini({ make, t = 1.2, len = 3, w = 136, ratio = 16 / 9, live: on }: { make: () => Partial<Project>; t?: number; len?: number; w?: number; ratio?: number; live?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), [hot, setHot] = useState(false), p = useRef<Project | null>(null), [v, again] = useState(0)
  useEffect(() => live.player.onState(() => again((x) => x + 1)), [])
  useEffect(() => { p.current = null }, [make])
  useEffect(() => {
    const c = ref.current as HTMLCanvasElement, g = c.getContext('2d', { alpha: false }) as CanvasRenderingContext2D, { mini } = live.player
    if (!mini) return
    p.current ??= blank({ width: 1920, height: Math.round(1920 / ratio), ...make() })
    const draw = (x: number) => mini.render(g, c.width, c.height, p.current as Project, x)
    if (!(hot || on)) { draw(t); return }
    let raf = 0
    const s = performance.now(), tick = () => { draw(((performance.now() - s) / 1000) % len); raf = requestAnimationFrame(tick) }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [hot, on, t, len, v, make, ratio])
  return <canvas ref={ref} width={w * 2} height={Math.round((w * 2) / ratio)} onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)} />
}

// ---------------------------------------------------------------- text

export function addPreset(p: TextPreset, at?: { t: number }) {
  if (!p.extra) { const id = act.addTitle(p.title, p.dur ?? 3, at); live.player.seek(clamp(live.player.time, 0, Infinity), true); return id }
  const group = ops.uid(), t = Math.max(0, ops.quant(get().project, at?.t ?? live.player.time)), end = t + (p.dur ?? 4), ids: string[] = []
  edit(`Add ${p.name}`, (q0) => {
    let q = q0
    const cover = ops.laneItems(q, 'v').filter((x) => x.start < end && x.end > t), lane = cover.length ? Math.max(...cover.map((x) => x.lane)) + 1 : 1
    const parts = [...(p.extra ?? [])].sort((a) => (a.kind === 'shape' ? -1 : 1)).concat({ kind: 'title', item: p.title })
    parts.forEach((x, i) => { const id = ops.uid(); ids.push(id); q = ops.append(q, x.kind, { ...(x.kind === 'title' ? { text: '', x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' } : { x: 0.5, y: 0.5, w: 0.3, h: 0.1 }), ...structuredClone(x.item), id, start: t, end, track: lane + i, group }) })
    return q
  }, { select: ids })
  return ids[ids.length - 1]
}
function Texts() {
  const groups = [...new Set(TEXTS.map((t) => t.group))]
  return (
    <>
      <div className="p-head"><Btn kind="main" onClick={() => { const id = act.addTitle(); set({ editing: id }) }}><Type size={15} />Add text</Btn><Btn kind="line" onClick={() => set({ panel: 'captions' })}><CaptionsIcon size={14} />Captions</Btn></div>
      <div className="p-body">{groups.map((g) => <Section key={g} title={g}><div className="tiles">{TEXTS.filter((t) => t.group === g).map((t) => <TextTile key={t.id} t={t} />)}</div></Section>)}</div>
    </>
  )
}
const TextTile = memo(function TextTile({ t }: { t: TextPreset }) {
  const make = useCallback((): Partial<Project> => {
    // Larger than in the video, so that the small picture can be read.
    const k = t.extra ? 1 : 1.55, longest = Math.max(...(t.title.text ?? '').split('\n').map((l) => l.length)), wide = Math.min(k, t.extra ? 1 : 26 / longest / ((t.title.size ?? 0.1) / 0.1))
    const title = (x: Partial<Title>, i: number, z: number): Title => ({ x: 0.5, y: 0.5, color: '#ffffff', size: 0.1, text: '', ...x, ...(t.extra ? {} : { y: 0.5, scale: Math.max(1, wide) }), id: `t${i}`, start: 0, end: 3, track: z })
    return { background: '#3a3a3a', titles: [title(t.title, 0, 9), ...(t.extra ?? []).filter((x) => x.kind === 'title').map((x, i) => title(x.item as Partial<Title>, i + 1, 6 + i))], shapes: (t.extra ?? []).filter((x) => x.kind === 'shape').map((x, i) => ({ ...x.item, id: `s${i}`, start: 0, end: 3, track: 1 + i }) as any) }
  }, [t])
  return <button type="button" className="tile" {...dragProps(() => ({ kind: 'title', title: t.title, dur: t.dur }))} onClick={() => addPreset(t)}><Mini make={make} t={1.9} /><span>{t.name}</span></button>
})

// ---------------------------------------------------------------- captions

const LANGS = [['en', 'English'], ['de', 'German'], ['es', 'Spanish'], ['fr', 'French'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['sv', 'Swedish'], ['da', 'Danish'], ['no', 'Norwegian'], ['fi', 'Finnish'], ['cs', 'Czech'], ['tr', 'Turkish'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['id', 'Indonesian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']] as const
const LENGTHS = { short: { words: 3, chars: 18, gap: 0.5 }, normal: { words: 7, chars: 34, gap: 0.8 }, long: { words: 14, chars: 68, gap: 1 } }
const save = (text: string, name: string, type = 'text/plain') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }
function Caps() {
  const caps = useStore((s) => s.project.captions), can = useStore((s) => s.transcribe), lang = useStore((s) => s.prefs.language), sel = useStore((s) => s.sel), [len, setLen] = useState<keyof typeof LENGTHS>('normal')
  const items = caps?.items ?? [], style = caps?.style ?? {}, t = useTime(), now = items.find((c) => t >= c.start && t < c.end)?.id, list = useRef<HTMLDivElement>(null), playing = useStore((s) => s.playing)
  useEffect(() => { if (now && playing) list.current?.querySelector(`[data-c="${now}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [now, playing])
  const auto = async () => {
    if (!projectDuration(get().project)) { toast('Add a video with speech first.'); return }
    const words = await act.working('Listening to the speech…', async (sig, rep) => follow(await api.transcribe(await ensureSaved(), lang), rep, sig))
    if (!words) return
    const made = toCaptions(words, LENGTHS[len])
    if (!made.length) { toast('No speech was found.'); return }
    edit('Captions from speech', (p) => ({ ...p, captions: { style: p.captions?.style && Object.keys(p.captions.style).length ? p.captions.style : { ...CAPTIONS[0].style, preset: CAPTIONS[0].id }, items: made.map((c) => ({ ...c, start: ops.quant(p, c.start), end: Math.max(Math.min(ops.quant(p, c.end), projectDuration(p)), ops.quant(p, c.start) + ops.frameLen(p)) })) } }))
    toast(`${made.length} captions written. Read them once: names are often spelled wrong.`, 'good')
  }
  const load = async () => {
    const [f] = await pickFiles('.srt,.vtt,text/vtt,application/x-subrip')
    if (!f) return
    const made = parseSubtitles(await f.text())
    if (!made.length) { toast('No captions were found in this file.', 'error'); return }
    edit('Import captions', (p) => ({ ...p, captions: { style: p.captions?.style ?? { ...CAPTIONS[0].style, preset: CAPTIONS[0].id }, items: made } }))
  }
  const add = () => { const p = get().project, s = act.now(), next = items.find((c) => c.start > s), here = items.find((c) => s >= c.start && s < c.end); const from = here ? here.end : s, to = Math.min(from + 2, items.find((c) => c.start >= from)?.start ?? next?.start ?? Infinity); if (to - from < 0.1) { toast('There is no room for a caption here.'); return } const id = ops.uid(); edit('Add caption', (q) => ops.append(q, 'caption', { id, start: from, end: ops.quant(p, to), text: 'New caption' }), { select: [id] }) }
  const styled = (x: object, key?: string) => edit('Caption style', (p) => ({ ...p, captions: { ...p.captions, items: p.captions?.items ?? [], style: { ...p.captions?.style, ...x } } }), { key })
  const change = (id: string, f: (c: Caption) => Caption, key?: string) => edit('Edit caption', (p) => ops.patch(p, [id], f), { key: key && `${key}:${id}` })
  return (
    <>
      <div className="p-head wrap">{can ? <Btn kind="main" onClick={auto}><Mic size={15} />From speech</Btn> : <p className="hint">Captions from speech need the speech model. Run ./setup.sh once while online.</p>}<Btn kind="line" onClick={add}><Plus size={14} />Add</Btn>
        <Drop title="More" items={() => [{ label: 'Import SRT or VTT…', run: load }, { label: 'Save as SRT', off: !items.length, run: () => save(toSrt(items), `${get().project.name}.srt`) }, { label: 'Save as VTT', off: !items.length, run: () => save(toVtt(items), `${get().project.name}.vtt`) }, { label: 'Copy as plain text', off: !items.length, run: () => { navigator.clipboard.writeText(items.map((c) => c.text).join(' ')); toast('Copied.') } }, '-', { label: caps?.hidden ? 'Show captions' : 'Hide captions', off: !items.length, run: () => edit('Captions', (p) => ({ ...p, captions: p.captions && { ...p.captions, hidden: !p.captions.hidden || undefined } })) }, { label: 'Delete all captions', danger: true, off: !items.length, run: () => edit('Delete captions', (p) => ({ ...p, captions: p.captions && { ...p.captions, items: [] } })) }]}><MoreHorizontal size={16} /></Drop></div>
      <div className="p-body">
        {can && <div className="two"><Select value={lang} onChange={(v) => setPref('language', v)} items={LANGS.map(([v, label]) => ({ v: v as string, label }))} label="Language" /><Select value={len} onChange={setLen} items={[{ v: 'short', label: 'Few words' }, { v: 'normal', label: 'One line' }, { v: 'long', label: 'Two lines' }]} label="Length" /></div>}
        <Section title="Style"><div className="tiles three">{CAPTIONS.map((c) => <CapTile key={c.id} c={c} on={style.preset === c.id} pick={() => styled({ ...Object.fromEntries(Object.keys(style).map((k) => [k, undefined])), ...c.style, preset: c.id })} />)}</div></Section>
        <Section title="Adjust style" start={false}><TextStyleFields v={style as any} change={(x, k) => styled(x, k)} caption /><Slider label="Height" value={1 - (style.y ?? 0.86)} min={0.02} max={0.98} step={0.005} scale={100} unit="%" onChange={(v, g) => styled({ y: Math.round((1 - v) * 1000) / 1000 }, `cy${g}`)} /></Section>
        <Section title={`Text${items.length ? ` (${items.length})` : ''}`}>
          <div className="caps" ref={list}>{items.map((c, i) => (
            <div key={c.id} data-c={c.id} className={`cap ${c.id === now ? 'now' : ''} ${sel.includes(c.id) ? 'on' : ''}`} onContextMenu={(e) => showMenu(e, [{ label: 'Join with the next one', off: !items[i + 1], run: () => { const n = items[i + 1]; edit('Join captions', (p) => ops.drop(ops.patch(p, [c.id], (x) => ({ ...x, end: n.end, text: `${c.text} ${n.text}`, ...(c.words && n.words ? { words: [...c.words, ...n.words.map((w) => ({ ...w, t: w.t + n.start - c.start }))] } : { words: undefined }) })), [n.id])) } }, { label: 'Split at the playhead', run: () => act.splitItem(c.id, live.player.time) }, '-', { label: 'Delete', danger: true, run: () => edit('Delete caption', (p) => ops.drop(p, [c.id])) }])}>
              <button type="button" className="mono" onClick={() => { live.player.seek(c.start); select([c.id]) }}>{timecode(c.start, get().project.fps).slice(3)}</button>
              <CapText c={c} change={(text) => change(c.id, (x) => retext(x, text), 'text')} next={() => { const n = items[i + 1]; if (n) (list.current?.querySelector(`[data-c="${n.id}"] textarea`) as HTMLElement | null)?.focus() }} />
              <button type="button" className="x" aria-label="Delete caption" onClick={() => edit('Delete caption', (p) => ops.drop(p, [c.id]))}><Trash2 size={12} /></button>
            </div>))}</div>
          {!items.length && <p className="hint">No captions yet. Let the speech be written down, import a file, or type them.</p>}
        </Section>
      </div>
    </>
  )
}
function CapText({ c, change, next }: { c: Caption; change: (t: string) => void; next: () => void }) {
  const [text, setText] = useState<string | null>(null)
  return <textarea rows={1} value={text ?? c.text} onFocus={() => { setText(c.text); live.player.seek(c.start + 0.001, true); select([c.id]) }} onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) change(e.target.value) }} onBlur={() => setText(null)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); next() } if (e.key === 'Escape') e.currentTarget.blur() }} />
}
const CapTile = memo(function CapTile({ c, on, pick }: { c: (typeof CAPTIONS)[number]; on: boolean; pick: () => void }) {
  const make = useCallback((): Partial<Project> => ({ background: '#454545', captions: { items: [{ id: 'c', start: 0, end: 2, text: c.style.mode === 'word' ? 'Your words' : 'Your words here' }], style: { ...c.style, size: c.style.mode === 'word' ? 0.26 : c.style.upper ? 0.13 : 0.16, y: 0.5, width: 1.1 } } }), [c])
  return <button type="button" className={`tile ${on ? 'on' : ''}`} onClick={pick}><Mini make={make} t={0.9} len={2} w={92} /><span>{c.name}</span></button>
}, (a, b) => a.on === b.on && a.c === b.c)

// ---------------------------------------------------------------- elements

function Elements() {
  const emoji = useMemo(splitEmoji, [])
  return (
    <div className="p-body">
      <Section title="Shapes"><div className="tiles four">{SHAPES.map((s) => <ShapeTile key={s.id} id={s.id} name={s.name} w={s.w} h={s.h} stroke={s.stroke} />)}</div></Section>
      <Section title="Emoji"><div className="emoji">{emoji.map((e) => <button type="button" key={e} {...dragProps(() => ({ kind: 'title', title: { text: e, size: 0.22 } }))} onClick={() => act.addTitle({ text: e, size: 0.22, name: `Emoji ${e}`, animIn: { type: 'pop', duration: 0.35 }, ...(ANIMS_LOOP.length ? { animLoop: { type: 'float', duration: 2 } } : {}) })}>{e}</button>)}</div></Section>
      <Section title="Useful"><div className="col">
        <Btn kind="line" onClick={() => act.addShape('progress')}><SquarePlay size={14} />Progress bar over the whole video</Btn>
        <Btn kind="line" onClick={() => addPreset(TEXTS.find((t) => t.id === 'count') as TextPreset)}><Type size={14} />Number that counts up</Btn>
        <Btn kind="line" onClick={() => act.addEffect({ name: 'Wide bars', fx: [{ type: 'bars', amount: 0.5 }] })}><Film size={14} />Cinema bars</Btn>
      </div></Section>
    </div>
  )
}
const ShapeTile = memo(function ShapeTile({ id, name, w, h, stroke }: { id: string; name: string; w: number; h: number; stroke?: boolean }) {
  const make = useCallback((): Partial<Project> => { const k = Math.min(0.72 / Math.min(w, 1.2), 0.72 / h, 3); return { background: '#2c2c2c', shapes: [{ id: 'a', kind: id, start: 0, end: 3, track: 1, x: 0.5, y: 0.5, w: Math.min(w, 1.2) * k, h: h * k, fill: '#f2efe9', stroke: '#f2efe9', strokeWidth: stroke ? 0.05 : 0 }] } }, [id, w, h, stroke])
  return <button type="button" className="tile" title={name} aria-label={name} {...dragProps(() => ({ kind: 'shape', shape: id }))} onClick={() => act.addShape(id)}><Mini make={make} t={1.5} w={64} ratio={1} /></button>
})

// ---------------------------------------------------------------- transitions

function Transitions() {
  const cut = useStore((s) => s.cut), clip = useStore((s) => (s.cut ? s.project.clips.find((c) => c.id === s.cut) : undefined)), time = useStore((s) => s.prefs.transitionTime), n = useStore((s) => s.project.clips.length)
  const cur = clip?.transition
  return (
    <>
      <div className="p-info">{cut && cur ? <><Slider label="Length" value={cur.duration} min={0.1} max={3} step={0.05} digits={2} unit="s" onChange={(v, g) => { setPref('transitionTime', v); edit('Transition length', (p) => ops.patch(p, [cut], (c) => ({ ...c, transition: { ...c.transition, duration: v } })), { key: `tl${g}` }) }} /><div className="btns"><Btn small kind="line" onClick={() => act.transitionEverywhere(cur.type, cur.duration)}>Use on every cut</Btn><Btn small kind="line" onClick={() => act.setTransition([cut], null)}>Remove</Btn></div></> : <><Slider label="Length" value={time} min={0.1} max={3} step={0.05} digits={2} unit="s" onChange={(v) => setPref('transitionTime', v)} /><p className="hint">{n > 1 ? 'Click one to use it on the selected clip or the cut nearest to the playhead. Or drag it onto a cut.' : 'Transitions go between two clips on the main track.'}</p></>}</div>
      <div className="p-body">{[...new Set(TRANSITIONS.map((t) => t.group))].map((g) => <Section key={g} title={g}><div className="tiles three">{TRANSITIONS.filter((t) => t.group === g).map((t) => <TransTile key={t.id} id={t.id} name={t.name} on={cur?.type === t.id} />)}</div></Section>)}</div>
    </>
  )
}
const TransTile = memo(function TransTile({ id, name, on }: { id: string; name: string; on: boolean }) {
  const make = useCallback((): Partial<Project> => { const c = (i: string, start: number): Clip => ({ id: i, mediaId: '-', start, in: 0, out: 0.9, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'fill' }); return { clips: [c('a', 0), { ...c('b', 0.9), transition: { type: id, duration: 0.9 } }] } }, [id])
  return <button type="button" className={`tile ${on ? 'on' : ''}`} {...dragProps(() => ({ kind: 'transition', type: id }))} onClick={() => act.applyTransition(id)}><Mini make={make} t={id.startsWith('dip') || id === 'flash' ? 0.7 : 0.9} len={1.8} w={92} /><span>{name}</span></button>
})

// ---------------------------------------------------------------- looks and effects

/** Clips that a look or an effect from the panel would change. */
function useTargets() { const sel = useStore((s) => s.sel), project = useStore((s) => s.project); return useMemo(() => sel.map((id) => ops.find(project, id)).filter((f): f is ops.Found => !!f && (ops.hasPicture(f.kind) || f.kind === 'effect')), [sel, project]) }
function applyLook(id: string) {
  const s = get(), ids = s.sel.filter((x) => { const f = ops.find(s.project, x); return f && (ops.hasPicture(f.kind) || f.kind === 'effect') })
  if (ids.length) { edit('Look', (p) => ops.patch(p, ids, (i) => { if (i.look?.id === id) { const { look, ...r } = i; void look; return r } return { ...i, look: { id, amount: i.look?.amount ?? 1 } } })); return }
  const t = live.player.time, c = s.project.clips.find((x) => t >= x.start && t < endOf(x))
  if (c) { select([c.id]); edit('Look', (p) => ops.patch(p, [c.id], (i) => ({ ...i, look: { id, amount: 1 } }))) } else act.addEffect({ look: { id, amount: 1 }, name: LOOKS.find((l) => l.id === id)?.name })
}
function applyFxTo(type: string, amount: number) {
  const s = get(), ids = s.sel.filter((x) => { const f = ops.find(s.project, x); return f && (ops.hasPicture(f.kind) || f.kind === 'effect') })
  const flip = (i: any) => { const fx = i.fx ?? [], has = fx.some((x: any) => x.type === type), n = has ? fx.filter((x: any) => x.type !== type) : [...fx, { type, amount }]; const r = { ...i, fx: n }; if (!n.length) delete r.fx; return r }
  if (ids.length) { edit('Effect', (p) => ops.patch(p, ids, flip)); return }
  const t = live.player.time, c = s.project.clips.find((x) => t >= x.start && t < endOf(x))
  if (c) edit('Effect', (p) => ops.patch(p, [c.id], flip), { select: [c.id] }); else act.addEffect({ fx: [{ type, amount }], name: FX.find((f) => f.id === type)?.name })
}
function Looks() {
  const targets = useTargets(), [tab, setTab] = useState<'looks' | 'fx'>('looks'), [luts, setLuts] = useState<{ id: string; name: string }[]>([]), [base, setBase] = useState<HTMLCanvasElement | null>(null)
  const project = useStore((s) => s.project), t = useTime(), look = (targets[0]?.item as Clip | undefined)?.look?.id, fx = new Set(((targets[0]?.item as Clip | undefined)?.fx ?? []).map((x) => x.type))
  useEffect(() => { api.luts().then(setLuts, () => {}) }, [])
  // The picture under the previews follows the playhead, a moment later.
  useEffect(() => { const h = setTimeout(() => { if (!live.player.playing) setBase(live.player.small(168)) }, 260); return () => clearTimeout(h) }, [t, project])
  const add = async () => { const [f] = await pickFiles('.cube'); if (!f) return; try { const l = await uploadLut(f); setLuts([...luts.filter((x) => x.id !== l.id), l]); applyLook(`lut:${l.id}`) } catch (e) { toast((e as Error).message, 'error') } }
  return (
    <>
      <div className="p-head"><Seg value={tab} onChange={setTab} items={[{ v: 'looks', label: 'Looks' }, { v: 'fx', label: 'Effects' }]} /><Btn kind="line" title="An effect layer changes everything below it" onClick={() => act.addEffect({ grade: {}, name: 'Effect layer' })}><Plus size={14} />Layer</Btn></div>
      <div className="p-body">
        <p className="hint">{targets.length ? `Goes to ${targets.length > 1 ? `${targets.length} selected items` : 'the selected item'}. Click again to take it off.` : 'Goes to the clip at the playhead. Drag it to an empty place to change everything below.'}</p>
        {tab === 'looks' ? <>
          <Section title="Your LUTs" extra={<Btn small kind="line" onClick={add}><Upload size={12} />.cube</Btn>}>{luts.length ? <div className="tiles three">{luts.map((l) => <LookTile key={l.id} id={`lut:${l.id}`} name={l.name} base={base} on={look === `lut:${l.id}`} />)}</div> : <p className="hint">Import .cube files from your camera or your favourite creator.</p>}</Section>
          {[...new Set(LOOKS.map((l) => l.group))].map((g) => <Section key={g} title={g}><div className="tiles three">{LOOKS.filter((l) => l.group === g).map((l) => <LookTile key={l.id} id={l.id} name={l.name} base={base} on={look === l.id} />)}</div></Section>)}
        </> : [...new Set(FX.map((f) => f.group))].map((g) => <Section key={g} title={g}><div className="tiles three">{FX.filter((f) => f.group === g).map((f) => <FxTile key={f.id} id={f.id} name={f.name} start={f.start} on={fx.has(f.id)} />)}</div></Section>)}
      </div>
    </>
  )
}
const LookTile = memo(function LookTile({ id, name, base, on }: { id: string; name: string; base: HTMLCanvasElement | null; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), [n, wake] = useState(0)
  useEffect(() => {
    const c = ref.current as HTMLCanvasElement, src = base ?? (live.player as any).stand({ id: 'a' }).img as HTMLCanvasElement
    c.width = src.width; c.height = src.height
    const g = c.getContext('2d') as CanvasRenderingContext2D, cube = colorCube(undefined, { id, amount: 1 }, (x) => live.player.loadLut(x))
    if (!cube && id.startsWith('lut:') && n < 20) { const h = setTimeout(() => wake(n + 1), 200); g.drawImage(src, 0, 0); return () => clearTimeout(h) }
    g.drawImage(cube ? live.player.apply(src, src.width, src.height, { cube }) : src, 0, 0)
    return undefined
  }, [base, id, n])
  return <button type="button" className={`tile ${on ? 'on' : ''}`} {...dragProps(() => ({ kind: 'effect', effect: { look: { id, amount: 1 }, name } }))} onClick={() => applyLook(id)}><canvas ref={ref} className="crop" /><span>{name}</span></button>
})
const FxTile = memo(function FxTile({ id, name, start, on }: { id: string; name: string; start: number; on: boolean }) {
  const make = useCallback((): Partial<Project> => ({ clips: [{ id: 'a', mediaId: '-', start: 0, in: 0, out: 3, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'fill', fx: [{ type: id, amount: start }] }] }), [id, start])
  return <button type="button" className={`tile ${on ? 'on' : ''}`} {...dragProps(() => ({ kind: 'effect', effect: { fx: [{ type: id, amount: start }], name } }))} onClick={() => applyFxTo(id, start)}><Mini make={make} t={0.7} w={92} /><span>{name}</span></button>
})

// ---------------------------------------------------------------- sound

const made = new Map<string, string>()
/** Makes the file on first use and puts it on the timeline. */
async function addSfx(s: Sfx, role: 'sfx' | 'music') {
  let m: MediaItem | undefined = get().media[made.get(s.id) ?? ''] ?? Object.values(get().media).find((x) => x.type === 'audio' && x.name === `${s.name}.wav`)
  if (!m) { const f = await act.working('Making the sound…', () => renderSfx(s)); if (!f) return; m = (await importFiles([f]))[0] }
  if (!m) return
  made.set(s.id, m.id)
  if (!get().project.bin?.includes(m.id)) addMedia(m)
  const item = m, p = get().project, total = projectDuration(p), t = role === 'music' ? 0 : act.now()
  const ids: string[] = []
  edit(`Add ${s.name}`, (q0) => {
    let q = q0, at = t
    const many = role === 'music' ? Math.min(60, Math.max(1, Math.ceil(total / s.dur - 0.02))) : 1
    const lane = ops.freeLane(q, 'a', t, role === 'music' ? Math.max(total, s.dur) : t + s.dur, 0)
    for (let i = 0; i < many; i++) {
      const id = ops.uid(), left = role === 'music' && total > 0 ? total - at : Infinity, out = Math.min(item.duration as number, Math.max(0.1, left)), last = i === many - 1
      ids.push(id)
      q = ops.append(q, 'audio', { id, mediaId: item.id, start: at, in: 0, out, volume: role === 'music' ? 0.35 : 1, fadeIn: 0, fadeOut: role === 'music' && last ? Math.min(2, out / 2) : 0, role, track: lane, ...(role === 'music' ? { duck: 0.6 } : {}) })
      at += item.duration as number
    }
    return q
  }, { select: ids })
}
function SoundTools() {
  const sel = useStore((s) => s.sel), project = useStore((s) => s.project), media = useStore((s) => s.media), [level, setLevel] = useState(9), [shortest, setShortest] = useState(0.5), [keep, setKeep] = useState(0.12), [found, setFound] = useState<number | null>(null)
  const targets = sel.map((id) => ops.find(project, id)).filter((f) => f && ops.isTimed(f.kind) && media[(f.item as Clip).mediaId]?.hasAudio)
  useEffect(() => { let on = true; setFound(null); const h = setTimeout(() => { if (targets.length) act.removeSilence({ level, shortest, keep }, true).then((n) => { if (on) setFound(n) }) }, 200); return () => { on = false; clearTimeout(h) } }, [sel, project, level, shortest, keep])
  return (
    <>
      <div className="p-head"><Btn kind="main" onClick={() => set({ dialog: 'record' })}><Mic size={15} />Record your voice</Btn></div>
      <div className="p-body">
        <Section title="Remove pauses">
          <p className="hint">{targets.length ? 'Cuts out the parts where nobody speaks.' : 'Select the clips with speech first.'}</p>
          <Slider label="Quieter than" value={level} min={2} max={40} step={0.5} digits={1} unit="%" onChange={(v) => setLevel(v)} />
          <Slider label="Longer than" value={shortest} min={0.15} max={3} step={0.05} digits={2} unit="s" onChange={(v) => setShortest(v)} />
          <Slider label="Leave on both sides" value={keep} min={0} max={0.5} step={0.01} digits={2} unit="s" onChange={(v) => setKeep(v)} />
          <Btn kind="line" disabled={!targets.length || !found} onClick={async () => { const n = await act.removeSilence({ level, shortest, keep }); toast(n ? `${n} pauses removed.` : 'No pauses found.', 'good') }}>{found ? `Remove ${found} ${found === 1 ? 'pause' : 'pauses'}` : targets.length ? 'No pauses found' : 'Remove pauses'}</Btn>
        </Section>
        <Section title="Selected sound"><div className="col"><Btn kind="line" disabled={!targets.length} onClick={() => act.matchLoudness()}>Match loudness</Btn><Btn kind="line" disabled={!targets.length} onClick={act.markBeats}>Mark the beats of the music</Btn>
          <Btn kind="line" disabled={!targets.length} onClick={() => { act.setAll('Clear voice', (i) => ({ ...i, enhance: 0.7, denoise: 0.5 })); toast('Voice made clearer. Change it on the right under Sound.') }}>Make a voice clearer</Btn></div></Section>
        <Section title="Sound effects"><div className="sfx">{SFX.map((s) => <SfxRow key={s.id} s={s} role="sfx" />)}</div></Section>
        <Section title="Music beds"><p className="hint">Simple background music, made on your computer and free to use. It fills the whole video and dips under speech.</p><div className="sfx one">{BEDS.map((b) => <SfxRow key={b.id} s={bedSfx(b)} role="music" note={`${b.bpm} bpm`} />)}</div></Section>
      </div>
    </>
  )
}
function SfxRow({ s, role, note }: { s: Sfx; role: 'sfx' | 'music'; note?: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => () => hush(), [])
  return <div className="sfx-r"><button type="button" className="sfx-p" aria-label={`Listen to ${s.name}`} onClick={() => { if (on) { hush(); setOn(false) } else { audition(live.player.audioContext, s); setOn(true); setTimeout(() => setOn(false), s.dur * 1000) } }}>{on ? <Circle size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}</button><span>{s.name}{note && <em>{note}</em>}</span><button type="button" className="sfx-a" aria-label={`Add ${s.name}`} onClick={() => addSfx(s, role)}><Plus size={14} /></button></div>
}

// ---------------------------------------------------------------- markers

function Markers() {
  const markers = useStore((s) => s.project.markers) ?? [], fps = useStore((s) => s.project.fps), list = markers.filter((m) => m.label !== 'Beat'), beats = markers.length - list.length, chapters = list.filter((m) => m.chapter)
  const change = (id: string, x: object, key?: string) => edit('Marker', (p) => ({ ...p, markers: p.markers?.map((m) => (m.id === id ? { ...m, ...x } : m)) }), { key: key && `${key}${id}` })
  const copy = () => { const l = chapters[0]?.time > 0.5 ? [{ time: 0, label: 'Intro' }, ...chapters] : chapters; navigator.clipboard.writeText(chapterText(l)); toast('Chapters copied. Paste them into the description of your video.', 'good') }
  return (
    <>
      <div className="p-head"><Btn kind="main" onClick={() => act.addMarker()}><Flag size={15} />Add marker</Btn><Btn kind="line" onClick={() => act.addMarker(act.now(), { label: 'Chapter', chapter: true })}><Plus size={14} />Chapter</Btn></div>
      <div className="p-body">
        {!list.length && <p className="hint">Markers help you to find places again. Chapters become the chapter list in your YouTube description.</p>}
        {list.map((m) => <div key={m.id} className="mk"><button type="button" className="mono" onClick={() => live.player.seek(m.time)}>{timecode(m.time, fps).slice(3)}</button><input value={m.label} placeholder={m.chapter ? 'Chapter name' : 'Note'} onChange={(e) => change(m.id, { label: e.target.value }, 'mk')} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} /><button type="button" className={`chip ${m.chapter ? 'on' : ''}`} onClick={() => change(m.id, { chapter: !m.chapter || undefined })}>Chapter</button><button type="button" className="x" aria-label="Delete" onClick={() => edit('Remove marker', (p) => ({ ...p, markers: p.markers?.filter((x) => x.id !== m.id) }))}><Trash2 size={12} /></button></div>)}
        {chapters.length > 0 && <Btn kind="line" onClick={copy}>Copy chapters for YouTube</Btn>}
        {beats > 0 && <Btn kind="line" onClick={() => edit('Remove beats', (p) => ({ ...p, markers: p.markers?.filter((x) => x.label !== 'Beat') }))}>Delete {beats} beat marks</Btn>}
      </div>
    </>
  )
}
