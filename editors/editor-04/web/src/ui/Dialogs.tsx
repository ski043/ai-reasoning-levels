import { Download, FolderOpen, Mic, Monitor, MoreHorizontal, Play, Square, Trash2, Video, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { clamp, endOf, projectDuration, timecode } from '../../../shared/time.ts'
import type { ExportInfo, ExportOptions, MediaItem, Project } from '../../../shared/types.ts'
import { usable } from '../../../shared/validate.ts'
import { api, type VersionInfo } from '../api.ts'
import * as ops from '../model/ops.ts'
import { FORMATS } from '../model/presets.ts'
import * as act from '../state/actions.ts'
import { download, startExport, useExports, watchExports } from '../state/exports.ts'
import { importFiles, openProject, resolveClash } from '../state/session.ts'
import { blank, dismiss, edit, get, live, set, toast, useStore } from '../state/store.ts'
import { Btn, Drop, Modal, Seg, Select } from './controls.tsx'
import { ago, coverOf, lengthText } from './Empty.tsx'

const close = () => set({ dialog: null })
export function Dialogs() {
  const d = useStore((s) => s.dialog), clash = useStore((s) => s.save === 'conflict'), busy = useStore((s) => s.busy)
  return (
    <>
      {d === 'export' && <ExportDialog />}{d === 'projects' && <Projects />}{d === 'keys' && <Keys />}{d === 'history' && <History />}{d === 'record' && <Record />}
      {clash && <Clash />}
      {busy && <div className="busy" role="status"><span>{busy.text}</span><i className={busy.progress === null ? 'run' : ''}><b style={{ width: busy.progress === null ? undefined : `${busy.progress * 100}%` }} /></i>{busy.stop && <Btn small kind="line" onClick={busy.stop}>Stop</Btn>}</div>}
      <Toasts />
    </>
  )
}
function Toasts() {
  const list = useStore((s) => s.toasts)
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`}><span>{t.text}</span>{t.action && <button type="button" className="linkish" onClick={() => { t.action?.run(); dismiss(t.id) }}>{t.action.label}</button>}<button type="button" className="x" aria-label="Close" onClick={() => dismiss(t.id)}><X size={13} /></button></div>)}</div>
}

// ---------------------------------------------------------------- export

const SIZES = [2160, 1440, 1080, 720, 480]
/** Things people often notice only after the export. */
function hints(p: Project, media: Record<string, MediaItem>): string[] {
  const out: string[] = []
  let end = 0, gaps = 0
  for (const c of p.clips) { if (c.start - end > 1.5 / p.fps) gaps++; end = Math.max(end, endOf(c)) }
  const total = projectDuration(p)
  if (gaps) out.push(gaps > 1 ? `There are ${gaps} empty places between your clips.` : 'There is an empty place between your clips.')
  if (p.clips.length && total - end > 0.5) out.push(`After the last clip the picture stays empty for ${(total - end).toFixed(1)} seconds.`)
  const lost = [...p.clips, ...(p.overlays ?? []), ...p.audio].filter((c) => !media[c.mediaId]).length
  if (lost) out.push(`${lost} clips use a file that is missing.`)
  const off = Object.entries(p.tracks ?? {}).filter(([k, t]) => (t.hidden || t.muted) && (k === 'main' || ops.laneItems(p, k[0] === 'a' ? 'a' : 'v').some((x) => `${k[0]}${x.lane}` === k)))
  if (off.length) out.push('Some tracks are hidden or muted. They are left out.')
  return out
}
let kept: { quality: 'draft' | 'good' | 'best'; height: number } = { quality: 'good', height: 0 }
function ExportDialog() {
  const p = useStore((s) => s.project), media = useStore((s) => s.media), range = useStore((s) => s.range), { list } = useExports()
  const [o, setO] = useState(kept), marked = range.from !== null && range.to !== null && range.to > range.from, [part, setPart] = useState<'all' | 'range'>('all'), [busy, setBusy] = useState(false), [seen, setSeen] = useState<string | null>(null)
  useEffect(() => { watchExports() }, [])
  const short = Math.min(p.width, p.height), dur = part === 'range' && marked ? (range.to as number) - (range.from as number) : projectDuration(p), warn = useMemo(() => hints(p, media), [p, media])
  const height = (s: number) => (s ? Math.round((s * p.height) / short / 2) * 2 : p.height), width = (h: number) => Math.round((h * p.width) / p.height / 2) * 2, h = height(o.height), w = width(h)
  const change = (x: Partial<typeof o>) => { kept = { ...o, ...x }; setO(kept) }
  const go = async () => {
    setBusy(true)
    const opt: ExportOptions = { quality: o.quality, ...(o.height ? { height: h } : {}), ...(part === 'range' && marked ? { from: range.from as number, to: range.to as number } : {}) }
    try { await startExport(opt) } catch (e) { toast((e as Error).message, 'error') }
    setBusy(false)
  }
  const none = projectDuration(p) <= 0
  return (
    <Modal title="Export" close={close} wide foot={<><span className="dim">{none ? 'The video is still empty.' : `${w} × ${h}, ${p.fps} fps, ${lengthText(dur)} long, MP4`}</span><Btn kind="main" disabled={none || busy} onClick={go} id="export-go">{busy ? 'Starting…' : 'Export video'}</Btn></>}>
      <div className="exp">
        <div className="exp-o">
          <Seg label="Quality" value={o.quality} onChange={(quality) => change({ quality })} items={[{ v: 'draft', label: 'Draft' }, { v: 'good', label: 'Good' }, { v: 'best', label: 'Best' }]} />
          <p className="hint">{{ draft: 'Small and quick, to check something.', good: 'For YouTube and everything else.', best: 'Largest file, for archiving or editing it again.' }[o.quality]}</p>
          <Select label="Size" value={o.height} onChange={(v) => change({ height: v })} items={[{ v: 0, label: `Same as project (${p.width} × ${p.height})` }, ...SIZES.filter((s) => s !== short).map((s) => ({ v: s, label: `${width(height(s))} × ${height(s)}${s > short ? ', enlarged' : ''}` }))]} />
          {marked && <Seg label="Part" value={part} onChange={setPart} items={[{ v: 'all', label: 'Whole video' }, { v: 'range', label: `Marked part, ${lengthText((range.to as number) - (range.from as number))}` }]} />}
          {warn.length > 0 && <ul className="warn">{warn.map((x) => <li key={x}>{x}</li>)}</ul>}
          <p className="hint">The server makes the video. You can go on editing or close this page. Later changes do not get into a running export.</p>
        </div>
        <div className="exp-l"><h3>Exports of this project</h3>{!list.length && <p className="hint">None yet.</p>}{list.map((e) => <ExportRow key={e.id} e={e} open={seen === e.id} toggle={() => setSeen(seen === e.id ? null : e.id)} />)}</div>
      </div>
    </Modal>
  )
}
const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(n > 2e7 ? 0 : 1)} MB`)
function ExportRow({ e, open, toggle }: { e: ExportInfo; open: boolean; toggle: () => void }) {
  const run = e.status === 'queued' || e.status === 'running', again = async () => { await api.removeExport(e.id).catch((x) => toast(x.message, 'error')); watchExports() }
  return (
    <div className={`xrow ${e.status}`} data-export={e.id}>
      <div className="xrow-h"><b>{e.name ?? 'Video'}</b><span>{run ? (e.status === 'queued' ? 'Waiting' : `${Math.floor(e.progress * 100)} %${e.eta ? `, ${e.eta < 60 ? `${Math.max(1, Math.round(e.eta))} s` : `${Math.round(e.eta / 60)} min`} left` : ''}`) : e.status === 'done' ? `${e.width} × ${e.height}, ${lengthText(e.duration ?? 0)}${e.size ? `, ${mb(e.size)}` : ''}, ${ago(e.finishedAt ?? e.createdAt)}` : e.status === 'cancelled' ? 'Cancelled' : e.error ?? 'Failed'}</span></div>
      {run && <div className="bar"><i style={{ width: `${e.progress * 100}%` }} /></div>}
      <div className="xrow-b">{run && <Btn small kind="line" onClick={async () => { await api.cancelExport(e.id).catch((x) => toast(x.message, 'error')); watchExports() }}>Cancel</Btn>}{e.status === 'done' && <><Btn small kind="main" onClick={() => download(e)}><Download size={13} />Download</Btn><Btn small kind="line" onClick={toggle}><Play size={12} />{open ? 'Close' : 'Watch'}</Btn></>}{!run && <Btn small kind="icon" title="Remove from the list and delete the file" onClick={again}><Trash2 size={13} /></Btn>}</div>
      {open && e.status === 'done' && <video src={`/api/exports/${e.id}/file`} controls autoPlay />}
    </div>
  )
}

// ---------------------------------------------------------------- projects

function Projects() {
  const [list, setList] = useState<Project[] | null>(null), [q, setQ] = useState(''), [naming, setNaming] = useState<string | null>(null), [ask, setAsk] = useState<string | null>(null), cur = useStore((s) => s.project.id)
  const load = () => api.projects().then((l) => setList(l.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))), (e) => toast(e.message, 'error'))
  useEffect(() => { load() }, [])
  const make = async (f: (typeof FORMATS)[number]) => { const { id: _i, version: _v, ...p } = blank({ width: f.w, height: f.h, editorRev: 'fixed' }); void _i; void _v; try { const n = await api.createProject(p); await openProject(n.id) } catch (e) { toast((e as Error).message, 'error') } }
  const copy = async (p: Project) => { const full = await api.project(p.id), { id: _i, version: _v, createdAt: _c, updatedAt: _u, ...r } = full; void _i; void _v; void _c; void _u; await api.createProject({ ...r, name: `${r.name} copy` }); load() }
  const rename = async (p: Project, name: string) => { setNaming(null); if (!name.trim() || name === p.name) return; if (p.id === cur) { edit('Rename', (x) => ({ ...x, name: name.trim() })); setTimeout(load, 900); return } try { await api.saveProject({ ...(await api.project(p.id)), name: name.trim() }) } catch (e) { toast((e as Error).message, 'error') } load() }
  const remove = async (p: Project) => { setAsk(null); try { await api.removeProject(p.id); if (p.id === cur) { set({ project: { ...get().project, id: '' }, ready: false }); localStorage.removeItem(`kerf:draft:${p.id}`); location.href = '/' } else load() } catch (e) { toast((e as Error).message, 'error') } }
  const show = (list ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <Modal title="Projects" close={close} wide>
      <div className="proj-new"><h3>New video</h3><div className="formats">{FORMATS.map((f) => <button type="button" key={f.id} onClick={() => make(f)} data-tip={`${f.w} × ${f.h}`}><i style={{ aspectRatio: `${f.w} / ${f.h}`, ...(f.w >= f.h ? { width: 26 } : { height: 26 }) }} /><b>{f.name}</b><span>{f.hint}</span></button>)}</div></div>
      {(list?.length ?? 0) > 6 && <input className="wide-in" placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />}
      {list && !list.length && <p className="hint">No projects yet. The first one is saved by itself as soon as you add something.</p>}
      <div className="proj">{show.map((p) => (
        <div key={p.id} className={`pcard ${p.id === cur ? 'on' : ''}`}>
          <button type="button" className="cover" onClick={() => (p.id === cur ? close() : openProject(p.id))} aria-label={`Open ${p.name}`}>{coverOf(p) ? <img src={coverOf(p) as string} alt="" loading="lazy" /> : <FolderOpen size={22} />}<em>{lengthText(projectDuration(p))}</em></button>
          <div className="pcard-b">{naming === p.id ? <input autoFocus defaultValue={p.name} onFocus={(e) => e.target.select()} onBlur={(e) => rename(p, e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(null) }} /> : <b title={p.name}>{p.name}</b>}<span>{p.id === cur ? 'Open now' : ago(p.updatedAt)}, {p.width} × {p.height}</span>
            {ask === p.id ? <div className="btns"><Btn small kind="danger" onClick={() => remove(p)}>Delete for good</Btn><Btn small kind="line" onClick={() => setAsk(null)}>Keep</Btn></div> : null}</div>
          <Drop title="More" items={() => [{ label: 'Open', run: () => openProject(p.id) }, { label: 'Open in a new window', run: () => window.open(`/?project=${p.id}`, '_blank') }, { label: 'Rename', run: () => setNaming(p.id) }, { label: 'Make a copy', run: () => copy(p) }, '-', { label: 'Delete…', danger: true, run: () => setAsk(p.id) }]}><MoreHorizontal size={16} /></Drop>
        </div>))}</div>
    </Modal>
  )
}

// ---------------------------------------------------------------- history

export function jumpTo(n: number) {
  const s = get()
  for (let i = s.past.length; i > n; i--) { const x = get(), last = x.past[x.past.length - 1]; if (!last) break; set({ project: { ...last.project, id: x.project.id, version: x.project.version, bin: x.project.bin }, past: x.past.slice(0, -1), future: [...x.future, { project: x.project, sel: x.sel, label: last.label, at: 0 }] }) }
  set({ sel: [], cut: null, gap: null })
}
function History() {
  const past = useStore((s) => s.past), id = useStore((s) => s.project.id), [list, setList] = useState<VersionInfo[] | null>(null)
  useEffect(() => { if (id) api.versions(id).then(setList, () => setList([])); else setList([]) }, [id])
  const back = async (v: VersionInfo) => {
    try {
      const p = usable(await api.version(get().project.id, v.seq))
      if (edit('Go back to an earlier version', (now) => ops.normalize({ ...blank(), ...p, id: now.id, version: now.version, bin: [...new Set([...(now.bin ?? []), ...(p.bin ?? [])])] }), { select: [] })) { toast('This is the earlier version. Undo brings the newer one back.', 'good'); close() }
    } catch (e) { toast((e as Error).message, 'error') }
  }
  return (
    <Modal title="History" close={close} wide>
      <div className="exp">
        <div><h3>Steps since you opened it</h3>{!past.length && <p className="hint">No changes yet.</p>}<ol className="steps">{past.map((x, i) => ({ x, i })).reverse().slice(0, 200).map(({ x, i }) => <li key={i}><button type="button" onClick={() => jumpTo(i)} title="Go back to before this step"><span>{x.label}</span><em>undo to here</em></button></li>)}</ol></div>
        <div><h3>Saved versions</h3>{list && !list.length && <p className="hint">Earlier versions appear here after a while.</p>}<ol className="steps">{list?.map((v) => <li key={v.seq}><button type="button" onClick={() => back(v)}><span>{new Date(v.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span><em>{v.clips} {v.clips === 1 ? 'item' : 'items'}, bring back</em></button></li>)}</ol></div>
      </div>
    </Modal>
  )
}
function Clash() {
  const [busy, setBusy] = useState(false), go = async (h: 'mine' | 'theirs' | 'copy') => { setBusy(true); try { await resolveClash(h) } catch (e) { toast((e as Error).message, 'error') } setBusy(false) }
  return <Modal title="This project was changed in another window" close={() => {}} foot={<><Btn kind="line" disabled={busy} onClick={() => go('theirs')}>Use the other version</Btn><Btn kind="line" disabled={busy} onClick={() => go('copy')}>Keep both</Btn><Btn kind="main" disabled={busy} onClick={() => go('mine')}>Keep this version</Btn></>}><p>Somebody saved another version of “{get().project.name}” while you were working. Nothing is lost: the version that you do not keep stays in the history. “Keep both” saves yours as a new project.</p></Modal>
}

// ---------------------------------------------------------------- shortcuts

const KEYS: [string, [string, string][]][] = [
  ['Play', [['Space', 'Play and pause'], ['J  K  L', 'Back, stop, forward. Press again to go faster'], ['←  →', 'One frame. With ⇧ ten frames'], ['↑  ↓', 'Previous and next cut. With ⇧ markers'], ['Home  End', 'Start and end'], ['I  O', 'Mark the start and end of a part'], ['X', 'Mark the selected clip'], ['⌥X', 'Remove the marks'], ['⇧R', 'Play again and again'], ['F', 'Full screen']]],
  ['Edit', [['S  or  ⌘B', 'Split at the playhead'], ['⇧⌘B', 'Split everything'], ['Q  W', 'Cut away what is before or after the playhead'], ['⌫', 'Delete'], ['⇧⌫', 'Delete the other way: with or without a gap'], ['⌥←  ⌥→', 'Move the selection by a frame, or swap clips'], ['⌘Z  ⇧⌘Z', 'Undo and redo'], ['⌘C  ⌘X  ⌘V', 'Copy, cut, paste'], ['⌥⌘V', 'Paste look and sound only'], ['⌘D', 'Duplicate'], ['⌘A  Esc', 'Select all, select nothing'], ['⌘G', 'Group'], ['V', 'Turn a clip off or on']]],
  ['Tools', [['A  B  T', 'Select, blade, trim'], ['G', 'Main track closes gaps'], ['⇧L', 'Text and sound move with clips'], ['N', 'Snapping'], ['⇧S', 'Show the picture under the mouse'], ['+  −  ⇧Z', 'Zoom in, out, all'], ['C', 'Crop'], ['⇧F', 'Freeze frame'], ['⇧D', 'Detach sound'], ['⇧T', 'Add text'], ['M  ⇧M', 'Marker, chapter'], ['R', 'Record your voice']]],
  ['Library file open', [['Q', 'Put it on a layer above'], ['W', 'Insert at the playhead'], ['E', 'Add to the end'], ['Esc', 'Back to the video']]], ['Project', [['⌘E', 'Export'], ['⌘S', 'Save now'], ['?', 'This list']]],
]
const mac = /Mac|iPhone|iPad/.test(navigator.platform)
function Keys() { return <Modal title="Keyboard shortcuts" close={close} wide><div className="keys">{KEYS.map(([t, l]) => <section key={t}><h3>{t}</h3><dl>{l.map(([k, x]) => <div key={k}><dt>{(mac ? k : k.replaceAll('⌘', 'Ctrl ').replaceAll('⌥', 'Alt ').replaceAll('⇧', 'Shift ')).split(/\s{2,}/).map((x2) => x2 === 'or' ? <span key={x2}>or</span> : <kbd key={x2}>{x2}</kbd>)}</dt><dd>{x}</dd></div>)}</dl></section>)}</div></Modal> }

// ---------------------------------------------------------------- recording

type Mode = 'voice' | 'camera' | 'screen'
function Record() {
  const [mode, setMode] = useState<Mode>(() => { const h = location.hash.slice(1); if (h) history.replaceState(null, '', location.pathname + location.search); return h === 'camera' || h === 'screen' ? h : 'voice' })
  const [state, setState] = useState<'idle' | 'count' | 'on' | 'done'>('idle'), [err, setErr] = useState<string | null>(null), [left, setLeft] = useState(3), [secs, setSecs] = useState(0), [take, setTake] = useState<{ url: string; file: File } | null>(null), [along, setAlong] = useState(true)
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]), [mic, setMic] = useState('')
  const stream = useRef<MediaStream | null>(null), rec = useRef<MediaRecorder | null>(null), video = useRef<HTMLVideoElement>(null), level = useRef<HTMLElement>(null), from = useRef(0), stops = useRef<(() => void)[]>([]), alive = useRef(true)
  const free = () => { for (const f of stops.current.splice(0)) f(); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (rec.current?.state === 'recording') rec.current.stop(); free(); live.player.pause() } }, [])
  const arm = async () => {
    setErr(null); free()
    try {
      const voice = { deviceId: mic ? { exact: mic } : undefined, echoCancellation: mode === 'voice' && along, noiseSuppression: false, autoGainControl: false }
      let s: MediaStream
      if (mode === 'screen') {
        s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true })
        const m = await navigator.mediaDevices.getUserMedia({ audio: voice }).catch(() => null)
        if (m) {                                    // sound of the screen and the microphone together
          const ac = new AudioContext(), out = ac.createMediaStreamDestination()
          for (const x of [s, m]) if (x.getAudioTracks().length) ac.createMediaStreamSource(new MediaStream(x.getAudioTracks())).connect(out)
          stops.current.push(() => { m.getTracks().forEach((t) => t.stop()); ac.close() })
          s = new MediaStream([...s.getVideoTracks(), ...out.stream.getAudioTracks()])
        }
      } else s = await navigator.mediaDevices.getUserMedia({ audio: voice, video: mode === 'camera' ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } : false })
      if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return null }
      stream.current = s
      navigator.mediaDevices.enumerateDevices().then((l) => setMics(l.filter((d) => d.kind === 'audioinput' && d.deviceId)))
      if (video.current && mode !== 'voice') { video.current.srcObject = s; video.current.play().catch(() => {}) }
      if (s.getAudioTracks().length) {
        const ac = new AudioContext(), an = ac.createAnalyser(), d = new Float32Array(1024); an.fftSize = 1024
        ac.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(an)
        let raf = 0
        const tick = () => { an.getFloatTimeDomainData(d); let p = 0; for (const x of d) p = Math.max(p, Math.abs(x)); if (level.current) level.current.style.width = `${clamp((20 * Math.log10(p + 1e-5) + 54) / 54, 0, 1) * 100}%`; raf = requestAnimationFrame(tick) }
        tick(); stops.current.push(() => { cancelAnimationFrame(raf); ac.close() })
      }
      s.getVideoTracks()[0]?.addEventListener('ended', () => rec.current?.state === 'recording' && rec.current.stop())
      return s
    } catch (e) {
      const n = (e as Error).name
      setErr(n === 'NotAllowedError' ? 'The browser may not use the microphone, camera or screen. Allow it in the address bar and try again.' : n === 'NotFoundError' ? 'No microphone or camera was found.' : window.isSecureContext ? (e as Error).message : 'Browsers only allow recording on https pages or on localhost.')
      return null
    }
  }
  const start = async () => {
    live.player.pause(); setTake(null)
    const s = await arm()
    if (!s) return
    setState('count')
    for (let n = 3; n > 0; n--) { setLeft(n); await new Promise((r) => setTimeout(r, 700)); if (!alive.current) return }
    const kind = mode === 'voice' ? ['audio/webm;codecs=opus', 'audio/mp4'] : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4'], type = kind.find((t) => MediaRecorder.isTypeSupported(t)), parts: Blob[] = []
    const r = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 })
    rec.current = r
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    r.onstart = () => { from.current = live.player.time; if (mode === 'voice' && along && projectDuration(get().project) > live.player.time + 0.1) live.player.play(1); setState('on'); const t0 = performance.now(), h = setInterval(() => setSecs((performance.now() - t0) / 1000), 200); stops.current.push(() => clearInterval(h)) }
    r.onstop = () => {
      live.player.pause(); free()
      if (!alive.current) return
      const f = new File(parts, `${{ voice: 'Voice', camera: 'Camera', screen: 'Screen' }[mode]} ${new Date().toLocaleString('sv').replaceAll(':', '-')}.${(type ?? '').includes('mp4') ? (mode === 'voice' ? 'm4a' : 'mp4') : 'webm'}`, { type: r.mimeType.split(';')[0] })
      setTake({ url: URL.createObjectURL(f), file: f }); setState('done')
    }
    r.start(1000)
  }
  const use = async () => {
    if (!take) return
    const at = from.current
    close()
    const [m] = await importFiles([take.file])
    if (!m) return
    if (mode === 'voice') act.addToTimeline([{ m }], { how: 'at', t: at, lane: 'a0' }); else act.addToTimeline([{ m }], { how: 'append' })
    toast('The recording is in your timeline.', 'good')
  }
  const live2 = state === 'count' || state === 'on'
  return (
    <Modal title="Record" close={close} foot={state === 'done' ? <><Btn kind="line" onClick={() => { setState('idle'); setTake(null) }}>Again</Btn><Btn kind="main" onClick={use}>Use it</Btn></> : state === 'on' ? <Btn kind="main" onClick={() => rec.current?.stop()}><Square size={13} fill="currentColor" />Stop</Btn> : <Btn kind="main" disabled={state === 'count'} onClick={start}>{state === 'count' ? `Starts in ${left}` : 'Start recording'}</Btn>}>
      {!live2 && state !== 'done' && <Seg value={mode} onChange={(m) => { free(); setErr(null); setMode(m) }} items={[{ v: 'voice', label: <><Mic size={14} />Voice</> }, { v: 'camera', label: <><Video size={14} />Camera</> }, { v: 'screen', label: <><Monitor size={14} />Screen</> }]} />}
      {err && <p className="bad">{err}</p>}
      {state === 'done' && take ? (mode === 'voice' ? <audio src={take.url} controls /> : <video className="cam" src={take.url} controls />) : <>
        {mode !== 'voice' && <video className="cam" ref={video} muted playsInline />}
        {state === 'on' && <p className="recon"><i />{timecode(secs, 30).slice(3, 8)}</p>}
        {(live2) && <div className="lvl"><i ref={level as any} /></div>}
        {state === 'idle' && <p className="hint">{mode === 'voice' ? `Speak over your video. The recording starts at the playhead (${timecode(live.player.time, get().project.fps)}). Use headphones, so that the video is not recorded too.` : mode === 'camera' ? 'Record yourself. The clip goes to the end of your timeline.' : 'Record a window or your whole screen, together with your microphone.'}</p>}
        {state === 'idle' && mode === 'voice' && <button type="button" className="toggle" role="switch" aria-checked={along} onClick={() => setAlong(!along)}><span>Play the video while recording</span><i className={along ? 'on' : ''} /></button>}
        {state === 'idle' && mics.length > 1 && <Select label="Microphone" value={mic} onChange={setMic} items={[{ v: '', label: 'Standard' }, ...mics.filter((d) => d.deviceId !== 'default').map((d) => ({ v: d.deviceId, label: d.label || 'Microphone' }))]} />}
      </>}
    </Modal>
  )
}
