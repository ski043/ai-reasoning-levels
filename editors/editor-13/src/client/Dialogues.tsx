import {
  ArchiveRestore,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Clapperboard,
  Cloud,
  CloudCheck,
  CloudOff,
  Copy,
  Download,
  FileArchive,
  FilePlus2,
  Film,
  FolderOpen,
  HardDrive,
  History,
  Keyboard,
  LoaderCircle,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  blank,
  clamp,
  duration,
  endOf,
  findItem,
  frame,
  frameCeil,
  isTitle,
  round,
  secondsLabel,
  timecode,
  type Asset,
  type HistoryJob,
  type Project,
  type SavedVersion,
} from '../shared/model'
import { addAsset, canReplace, importFiles, replaceClip } from './actions'
import { LoudnessDialog, ScenesDialog } from './AnalysisDialogs'
import { api, playbackUrl, url } from './api'
import { DuckingDialog, SilenceDialog } from './AudioTools'
import { RestoreProject, openBackup, saveBackup } from './Backups'
import { BinDialog } from './Bins'
import { CaptureDialog } from './Capture'
import { ChaptersDialog } from './Chapters'
import { shortcuts } from './keyboard'
import { openImport } from './Library'
import {
  clock,
  closeDialog,
  confirmAction,
  edit,
  exportVideo,
  flush,
  message,
  notify,
  pause,
  play,
  problem,
  refreshJobs,
  retryPreview,
  restore,
  set,
  state,
  switchProject,
  useEditor,
  useTransport,
  type Dialog,
} from './store'
import { TranscribeDialog } from './Transcribe'
import {
  ColorField,
  Field,
  IconButton,
  Modal,
  NumberField,
  Range,
  Select,
  TimeInput,
  Toggle,
  menuFor,
} from './ui'
import { Waveform } from './Waveform'

export function openDialog(dialog: Dialog) {
  pause()
  set({ dialog, context: undefined, editing: undefined })
  if (dialog === 'exports') void refreshJobs()
  if (dialog === 'projects')
    void api
      .projects()
      .then(projects => set({ projects }))
      .catch(problem)
}
function running(j: HistoryJob) {
  return j.status === 'queued' || j.status === 'running'
}
function projectMenu() {
  const { p } = state()
  return [
    { label: 'New project', icon: FilePlus2, run: () => openDialog('new') },
    { label: 'Open projects', icon: FolderOpen, run: () => openDialog('projects') },
    {
      label: 'Duplicate project',
      icon: Copy,
      run: () => void switchProject(undefined, { ...p, name: p.name + ' copy', starter: p.starter }),
    },
    { label: 'Project settings', icon: Settings2, run: () => openDialog('settings') },
    null,
    { label: 'Import media', icon: Upload, hint: '⌘ I', run: openImport },
    {
      label: 'Save now',
      icon: Save,
      hint: '⌘ S',
      run: () =>
        void flush()
          .then(() => notify('Project saved'))
          .catch(problem),
    },
    { label: 'Back up project', icon: FileArchive, run: () => void saveBackup() },
    { label: 'Restore project', icon: ArchiveRestore, run: () => openBackup() },
    { label: 'Edit history', icon: History, run: () => openDialog('history') },
    { label: 'Export video', icon: Download, hint: '⌘ E', run: () => openDialog('export') },
  ]
}
export function Header() {
  const p = useEditor(s => s.p),
    status = useEditor(s => s.status),
    error = useEditor(s => s.saveError)
  const jobs = useEditor(s => s.jobs)
  const runningJobs = jobs.filter(running)
  const Status = status === 'Saved' ? CloudCheck : status === 'Saving' ? Cloud : CloudOff
  const latest = runningJobs[0]
  const [rename, setRename] = useState(false)
  return (
    <header className="app-header">
      <button
        className="brand"
        data-tip="Open projects"
        aria-label="Cutroom projects"
        onClick={() => openDialog('projects')}
      >
        <img src="/cutroom.svg" alt="" />
        Cutroom
      </button>
      <div className="header-divider" />
      <div className="project-area">
        <IconButton
          icon={FolderOpen}
          tip="Projects"
          className="project-folder"
          size={17}
          onClick={() => openDialog('projects')}
        />
        {rename ? (
          <input
            aria-label="Project name"
            className="rename"
            autoFocus
            defaultValue={p.name}
            onFocus={e => e.target.select()}
            maxLength={150}
            onBlur={e => {
              if (e.currentTarget.value.trim())
                edit('Rename project', d => {
                  d.name = e.currentTarget.value.trim()
                })
              setRename(false)
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.currentTarget.value = p.name
                e.currentTarget.blur()
              }
            }}
          />
        ) : (
          <button className="project-name" data-tip="Rename project" onClick={() => setRename(true)}>
            {p.name}
          </button>
        )}
        <IconButton
          icon={ChevronDown}
          tip="Project menu"
          size={14}
          onClick={e => menuFor(e.currentTarget, projectMenu())}
        />
      </div>
      <IconButton
        icon={Plus}
        tip="New project"
        size={15}
        className="new-project-btn"
        onClick={() => openDialog('new')}
      />
      <button
        className={'save-status ' + status.toLowerCase()}
        data-tip={error || 'Autosave is on · Save now'}
        onClick={() =>
          void flush()
            .then(() => notify('Project saved'))
            .catch(problem)
        }
      >
        <Status size={16} />
        {status}
      </button>
      <div className="header-right">
        <IconButton icon={History} tip="Edit history" size={18} onClick={() => openDialog('history')} />
        <IconButton
          icon={Keyboard}
          tip="Keyboard shortcuts|?"
          size={19}
          onClick={() => openDialog('shortcuts')}
        />
        <IconButton
          icon={Settings2}
          tip="Project settings"
          onClick={() => openDialog('settings')}
          size={18}
        />
        <div className="header-divider" />
        {latest ? (
          <button className="job-pill" onClick={() => openDialog('exports')}>
            <LoaderCircle size={14} className="spin" />
            {Math.round(latest.progress * 100)}%
          </button>
        ) : (
          <IconButton
            icon={HardDrive}
            tip="Export history"
            onClick={() => openDialog('exports')}
            size={18}
          />
        )}
        <button className="primary export-btn" onClick={() => openDialog('export')}>
          <Download size={16} />
          Export
        </button>
      </div>
    </header>
  )
}
const formats = [
  { name: 'Landscape', ratio: '16:9', w: 1920, h: 1080 },
  { name: 'Portrait', ratio: '9:16', w: 1080, h: 1920 },
  { name: 'Square', ratio: '1:1', w: 1080, h: 1080 },
  { name: 'Social', ratio: '4:5', w: 1080, h: 1350 },
  { name: 'Cinema', ratio: '2.39:1', w: 1920, h: 804 },
]
export function Dimensions({
  project: p,
  update,
}: {
  project: Project
  update: (values: Partial<Project>) => void
}) {
  const match = formats.find(f => Math.abs(f.w / f.h - p.width / p.height) < 0.002)
  const fps = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]
  return (
    <>
      <div className="formats">
        {formats.map(f => (
          <button
            key={f.name}
            className={f === match ? 'chosen' : ''}
            onClick={() => update({ width: f.w, height: f.h })}
          >
            <div>
              <span
                style={{ width: Math.min(29, (24 * f.w) / f.h), height: Math.min(24, (29 * f.h) / f.w) }}
              />
            </div>
            <strong>{f.ratio}</strong>
            {f.name}
          </button>
        ))}
      </div>
      <Field label="Frame size">
        <NumberField
          label="Width"
          suffix="px"
          min={2}
          max={8192}
          value={p.width}
          step={2}
          digits={0}
          onChange={v => update({ width: Math.round(v) })}
        />
        <X size={12} />
        <NumberField
          label="Height"
          suffix="px"
          min={2}
          max={8192}
          value={p.height}
          step={2}
          digits={0}
          onChange={v => update({ height: Math.round(v) })}
        />
      </Field>
      <Field label="Frame rate">
        <Select
          aria-label="Frame rate preset"
          value={p.fps}
          onChange={e => update({ fps: Number(e.target.value) })}
        >
          {!fps.includes(p.fps) && <option value={p.fps}>Custom</option>}
          {fps.map(v => (
            <option key={v} value={v}>
              {v} fps
            </option>
          ))}
        </Select>
        <NumberField
          label="Custom frame rate"
          suffix="fps"
          step={1}
          min={1}
          max={240}
          digits={3}
          value={p.fps}
          onChange={v => update({ fps: v })}
        />
      </Field>
    </>
  )
}
function ProjectDialog({ create }: { create: boolean }) {
  const [input, setInput] = useState(() => (create ? blank() : state().p))
  const update = (v: Partial<Project>) => setInput(old => ({ ...old, ...v }))
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!input.name.trim() || busy) return
    const { width, height, fps, background } = input
    if (width * height > 35389440) {
      notify('Choose a frame size up to 8K.', true)
      return
    }
    const name = input.name.trim()
    if (create) {
      setBusy(true)
      await switchProject(undefined, { ...input, name })
      setBusy(false)
    } else {
      edit('Project settings', p => {
        Object.assign(p, { name, width, height, fps, background })
      })
      closeDialog()
    }
  }
  return (
    <Modal
      title={create ? 'New project' : 'Project settings'}
      width={470}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !input.name.trim()} onClick={submit}>
            {create ? 'Create project' : 'Apply changes'}
          </button>
        </>
      }
    >
      <div className="modal-form">
        <label className="form-label">
          Project name
          <input
            aria-label="Project name"
            autoFocus
            onFocus={e => e.target.select()}
            maxLength={160}
            value={input.name}
            onKeyDown={e => {
              if (e.key === 'Enter') void submit()
            }}
            onChange={e => update({ name: e.target.value })}
          />
        </label>
        <Dimensions project={input} update={update} />
        <Field label="Background">
          <ColorField
            label="Canvas background"
            value={input.background || '#000000'}
            onChange={background => update({ background })}
          />
        </Field>
      </div>
    </Modal>
  )
}
function ProjectList() {
  const projects = useEditor(s => s.projects),
    active = useEditor(s => s.p)
  const [query, setQuery] = useState('')
  const remove = (p: Project) =>
    confirmAction({
      title: 'Delete ' + p.name + '?',
      description:
        'The project and timeline will be permanently deleted. Media files and exports stay in the library.',
      button: 'Delete project',
      danger: true,
      action: () => {
        void (async () => {
          await flush()
          await api.delete(p.id)
          const all = await api.projects()
          if (active.id === p.id) await switchProject(all.at(-1)?.id)
          else {
            set({ projects: all })
            openDialog('projects')
          }
        })().catch(problem)
      },
    })
  return (
    <Modal
      title="Projects"
      width={550}
      subtitle="Saved on this server"
      footer={
        <>
          <button className="ghost" onClick={() => void switchProject(undefined, undefined, true)}>
            <Clapperboard size={15} />
            Open fresh example
          </button>
          <button className="secondary" onClick={() => openBackup()}>
            <ArchiveRestore size={15} />
            Restore
          </button>
          <button className="primary" onClick={() => openDialog('new')}>
            <Plus size={15} />
            New project
          </button>
        </>
      }
    >
      {projects.length > 4 && (
        <input
          className="project-search"
          placeholder="Find a project"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      )}
      {[...projects]
        .reverse()
        .filter(p => p.name.toLowerCase().includes(query.toLowerCase()))
        .map(p => {
          const thumb = p.clips[0] || p.overlays?.[0]
          return (
            <div key={p.id} className={'project-row' + (active.id === p.id ? ' current' : '')}>
              <button className="project-row-open" onClick={() => void switchProject(p.id)}>
                <div className="project-thumb" style={{ backgroundColor: p.background }}>
                  {thumb ? <img src={url(thumb.mediaId, 'poster')} alt="" /> : <Film size={18} />}
                </div>
                <div>
                  <strong>
                    {p.name}
                    {active.id === p.id && <Check size={13} />}
                  </strong>
                  <small>
                    {p.width} × {p.height} · {p.fps} fps · {secondsLabel(duration(p))}
                  </small>
                </div>
              </button>
              <IconButton
                icon={Copy}
                tip="Duplicate project"
                size={15}
                onClick={() => void switchProject(undefined, { ...p, name: p.name + ' copy' })}
              />
              <IconButton icon={Trash2} tip="Delete project" size={15} onClick={() => remove(p)} />
            </div>
          )
        })}
    </Modal>
  )
}
function ExportDialog() {
  const p = useEditor(s => s.p)
  const [data, setData] = useState(p)
  const [busy, setBusy] = useState(false)
  const total = duration(p)
  const marks = useTransport(s => s.range)
  const items = useEditor(s => s.selection)
    .map(id => findItem(p, id)?.item)
    .filter(i => !!i)
  const [scope, setScope] = useState('all')
  const [custom, setCustom] = useState<[number, number]>(marks || [0, total])
  const span: [number, number] | undefined =
    scope === 'marked'
      ? marks
      : scope === 'selection' && items.length
        ? [Math.min(...items.map(i => i.start)), Math.min(total, Math.max(...items.map(i => endOf(i))))]
        : scope === 'custom'
          ? custom
          : undefined
  const length = span ? (frameCeil(span[1], data.fps) - frameCeil(span[0], data.fps)) / data.fps : total
  const presets = [720, 1080, 1440, 2160]
  const size = Math.min(data.width, data.height)
  const changeResolution = (v: number) => {
    const scale = v / Math.min(p.width, p.height)
    if (v === Math.min(p.width, p.height)) setData({ ...data, width: p.width, height: p.height })
    else
      setData({
        ...data,
        width: Math.round((p.width * scale) / 2) * 2,
        height: Math.round((p.height * scale) / 2) * 2,
      })
  }
  const submit = async () => {
    if (busy) return
    setBusy(true)
    const { width, height, fps, quality } = data
    if (width !== p.width || height !== p.height || fps !== p.fps || quality !== p.quality)
      edit('Export settings', p => {
        Object.assign(p, { width, height, fps, quality })
      })
    await exportVideo(span)
    setBusy(false)
  }
  return (
    <Modal
      title="Export video"
      width={470}
      footer={
        <>
          <button className="ghost" onClick={() => openDialog('exports')}>
            Export history
          </button>
          <button className="primary" disabled={length <= 0 || busy} onClick={submit}>
            {busy ? <LoaderCircle size={16} className="spin" /> : <Download size={16} />}Export MP4
          </button>
        </>
      }
    >
      <div className="export-summary">
        {p.clips.length ? <img src={url(p.clips[0].mediaId, 'poster')} alt="" /> : <Film size={28} />}
        <div>
          <strong>{p.name}.mp4</strong>
          <small>
            {timecode(length, data.fps)} · H.264 / AAC{' '}
            {p.markers?.some(m => m.chapter && m.time < total) ? ' · Chapters' : ''}
          </small>
        </div>
      </div>
      <div className="modal-form">
        <Field label="Range">
          <Select aria-label="Export range" value={scope} onChange={e => setScope(e.target.value)}>
            <option value="all">Entire timeline</option>
            {marks && (
              <option value="marked">In to out · {timecode(marks[1] - marks[0], p.fps, true)}</option>
            )}
            {!!items.length && (
              <option value="selection">
                {items.length === 1 ? 'Selected clip' : 'Selected span'} · All tracks
              </option>
            )}
            <option value="custom">Custom range</option>
          </Select>
        </Field>
        {span && (
          <Field label="In / Out">
            <div className="export-times">
              <TimeInput
                label="Export start"
                fps={data.fps}
                value={span[0]}
                onChange={v => {
                  setScope('custom')
                  setCustom([clamp(frame(v, data.fps), 0, total), span[1]])
                }}
              />
              <ArrowRight size={14} />
              <TimeInput
                label="Export end"
                fps={data.fps}
                value={span[1]}
                onChange={v => {
                  setScope('custom')
                  setCustom([span[0], clamp(frame(v, data.fps), 0, total)])
                }}
              />
            </div>
          </Field>
        )}
        <Field label="Resolution">
          <Select
            aria-label="Export resolution"
            value={size}
            onChange={e => changeResolution(Number(e.target.value))}
          >
            {[...new Set([Math.min(p.width, p.height), ...presets])]
              .sort((a, b) => a - b)
              .filter(
                v =>
                  (Math.max(p.width, p.height) * v) / Math.min(p.width, p.height) <= 8192 &&
                  (v * v * Math.max(p.width, p.height)) / Math.min(p.width, p.height) <= 35389440,
              )
              .map(v => (
                <option key={v} value={v}>
                  {v === Math.min(p.width, p.height)
                    ? 'Project · ' + p.width + ' × ' + p.height
                    : v + 'p' + (v === 2160 ? ' · 4K' : '')}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Frame rate">
          <Select
            aria-label="Export frame rate"
            value={data.fps}
            onChange={e => setData({ ...data, fps: Number(e.target.value) })}
          >
            {[...new Set([p.fps, 23.976, 24, 25, 29.97, 30, 50, 59.94, 60])]
              .sort((a, b) => a - b)
              .map(v => (
                <option key={v} value={v}>
                  {v} fps{v === p.fps ? ' · Project' : ''}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Quality">
          <Select
            aria-label="Export quality"
            value={data.quality || 'high'}
            onChange={e => setData({ ...data, quality: e.target.value as Project['quality'] })}
          >
            <option value="compact">Compact · Smaller file</option>
            <option value="high">High · Recommended</option>
            <option value="master">Maximum · Larger file</option>
          </Select>
        </Field>
        <p className="hint">
          {!total
            ? 'Add media or text to your timeline to export.'
            : length <= 0
              ? 'Set the end at least one frame after the start.'
              : size !== Math.min(p.width, p.height) || data.fps !== p.fps
                ? 'Your project will use the selected resolution and frame rate. You can undo these settings after export.'
                : 'Rendering continues on the server while you edit. Later edits won’t change this export.'}
        </p>
      </div>
    </Modal>
  )
}
export function fileSize(bytes: number) {
  return bytes > 1e9
    ? round(bytes / 1e9, 2) + ' GB'
    : bytes > 1e6
      ? round(bytes / 1e6, 1) + ' MB'
      : Math.ceil(bytes / 1000) + ' KB'
}
function Exports() {
  const jobs = useEditor(s => s.jobs)
  const [playing, setPlaying] = useState('')
  return (
    <Modal
      title="Exports"
      width={550}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Back to editor
          </button>
          <button className="primary" onClick={() => openDialog('export')}>
            <Plus size={14} />
            New export
          </button>
        </>
      }
    >
      {!jobs.length && (
        <div className="empty-state">
          <Download size={25} />
          <strong>No exports yet</strong>
          <p>Finished videos will appear here for playback and download.</p>
        </div>
      )}
      {jobs.map(j => (
        <div className="job-row" key={j.id}>
          <div className="job-top">
            <div className={'job-icon ' + j.status}>
              {running(j) ? (
                <LoaderCircle size={19} className="spin" />
              ) : j.status === 'done' ? (
                <CircleCheck size={20} />
              ) : j.status === 'failed' ? (
                <CircleAlert size={19} />
              ) : (
                <X size={18} />
              )}
            </div>
            <div className="job-text">
              <strong>{j.name}.mp4</strong>
              <small>
                {j.width} × {j.height} · {secondsLabel(j.duration)}{' '}
                {j.bytes ? ' · ' + fileSize(j.bytes) : ''} ·{' '}
                {new Date(j.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </small>
            </div>
            {running(j) ? (
              <>
                <strong>{Math.floor(j.progress * 100)}%</strong>
                <IconButton
                  tip="Cancel export"
                  icon={X}
                  size={16}
                  onClick={() => void api.stop(j.id).then(refreshJobs).catch(problem)}
                />
              </>
            ) : j.status === 'done' ? (
              <>
                <IconButton
                  tip="Play export"
                  icon={playing === j.id ? Pause : Play}
                  onClick={() => setPlaying(playing === j.id ? '' : j.id)}
                />
                <a className="primary small" href={'/api/exports/' + j.id + '/file'} download>
                  <Download size={14} />
                  Download
                </a>
              </>
            ) : (
              <small>{j.status}</small>
            )}
          </div>
          {running(j) && (
            <div className="job-progress">
              <progress value={j.progress} max={1} />
              <span>{j.status === 'queued' ? 'Waiting to render' : 'Rendering on server'}</span>
            </div>
          )}
          {j.error && <p className="job-error">{j.error}</p>}
          {playing === j.id && (
            <video
              className="job-video"
              controls
              autoPlay
              src={'/api/exports/' + j.id + '/file?inline=1'}
            />
          )}
        </div>
      ))}
    </Modal>
  )
}
function SourceDialog({ m }: { m: Asset }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [from, setFrom] = useState(0),
    [to, setTo] = useState(m.duration ?? 5),
    [position, setPosition] = useState(0)
  const [playing, setPlaying] = useState(false)
  const fps = useEditor(s => s.p.fps)
  const jump = (v: number) => {
    const t = clamp(v, 0, m.duration ?? 5)
    setPosition(t)
    if (ref.current) ref.current.currentTime = t
  }
  const start = () => {
    if (!ref.current) return
    if (!ref.current.paused) {
      ref.current.pause()
      return
    }
    if (position < from || position >= to - 0.01) jump(from)
    void ref.current.play().catch(problem)
  }
  const add = (overlay = false) => {
    addAsset(m, { sourceIn: from, sourceOut: to, group: overlay ? 'overlays' : undefined })
    closeDialog()
  }
  return (
    <Modal
      title={m.name}
      width={650}
      subtitle={[
        m.width ? m.width + ' × ' + m.height : undefined,
        m.fps ? round(m.fps, 2) + ' fps' : undefined,
        m.codec?.toUpperCase(),
        fileSize(m.bytes),
      ]
        .filter(Boolean)
        .join(' · ')}
      footer={
        <>
          <span className="source-length">{round(to - from, 3)} s selected</span>
          {canReplace(m) && state().selection.length === 1 && (
            <button
              className="secondary"
              onClick={() => {
                replaceClip(m, undefined, from, m.type === 'image' ? undefined : to)
                closeDialog()
              }}
            >
              Replace selected
            </button>
          )}
          {m.type !== 'audio' && (
            <button className="secondary" onClick={() => add(true)}>
              Add as overlay
            </button>
          )}
          <button className="primary" onClick={() => add()}>
            <Plus size={15} />
            Add to timeline
          </button>
        </>
      }
    >
      {m.preview !== 'ready' ? (
        <div className="empty-state">
          {m.preview === 'failed' ? (
            <>
              <span>The preview could not be prepared.</span>
              <button className="secondary" onClick={() => void retryPreview(m.id)}>
                Retry media processing
              </button>
            </>
          ) : (
            'Preparing a browser preview…'
          )}
        </div>
      ) : m.type === 'image' ? (
        <img className="source-image" alt={m.name} src={playbackUrl(m)} />
      ) : (
        <>
          <video
            className={'source-video ' + m.type}
            ref={ref}
            preload="auto"
            src={playbackUrl(m)}
            onClick={start}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={e => {
              if (!ref.current) return
              setPosition(e.currentTarget.currentTime)
              if (!e.currentTarget.paused && e.currentTarget.currentTime >= to) {
                e.currentTarget.pause()
                jump(from)
              }
            }}
          />
          {m.type === 'audio' && (
            <div className="source-audio">
              <Waveform m={m} />
            </div>
          )}
          <div className="source-play">
            <IconButton
              icon={playing ? Pause : Play}
              tip={playing ? 'Pause source' : 'Play source'}
              onClick={start}
            />
            <Range
              label="Source playhead"
              value={position}
              min={0}
              max={m.duration!}
              step={0.001}
              onChange={jump}
            />
            <span>{timecode(position, fps)}</span>
          </div>
          <div className="source-marks">
            <button
              className="secondary small"
              onClick={() => setFrom(clamp(position, 0, Math.max(0, to - 0.01)))}
            >
              Mark in
            </button>
            <TimeInput
              value={from}
              label="Source in point"
              fps={fps}
              onChange={v => {
                v = clamp(v, 0, to - 0.01)
                setFrom(v)
                jump(v)
              }}
            />
            <ArrowRight size={14} />
            <TimeInput
              value={to}
              label="Source out point"
              fps={fps}
              onChange={v => {
                v = clamp(v, from + 0.01, m.duration!)
                setTo(v)
                jump(v)
              }}
            />
            <button
              className="secondary small"
              onClick={() => setTo(clamp(position, from + 0.01, m.duration!))}
            >
              Mark out
            </button>
          </div>
        </>
      )}
      {m.type === 'image' && (
        <Field label="Duration">
          <NumberField
            label="Image duration"
            min={1 / fps}
            max={604800}
            value={to}
            onChange={setTo}
            suffix="s"
          />
        </Field>
      )}
    </Modal>
  )
}
function Voiceover() {
  const [status, setStatus] = useState<'idle' | 'asking' | 'recording' | 'saving'>('idle')
  const [error, setError] = useState(''),
    [seconds, setSeconds] = useState(0)
  const [monitor, setMonitor] = useState(true)
  const at = useRef(clock().time)
  const recorder = useRef<MediaRecorder | null>(null)
  const audio = useRef<MediaStream | null>(null)
  const active = useRef(true)
  const timer = useRef(0)
  const release = useCallback(() => {
    window.clearInterval(timer.current)
    audio.current?.getTracks().forEach(t => t.stop())
    pause()
  }, [])
  useEffect(
    () => () => {
      active.current = false
      release()
    },
    [release],
  )
  const record = async () => {
    setStatus('asking')
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
        throw Error('Voice recording needs a browser with microphone access on localhost or HTTPS.')
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      })
      if (!active.current) {
        stream.getTracks().forEach(t => t.stop())
        return
      }
      audio.current = stream
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(
        MediaRecorder.isTypeSupported,
      )
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorder.current = rec
      const chunks: Blob[] = []
      rec.ondataavailable = e => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onstop = async () => {
        release()
        if (!active.current) return
        const type = rec.mimeType || chunks[0]?.type
        const ext = type?.includes('mp4') ? 'm4a' : type?.includes('ogg') ? 'ogg' : 'webm'
        const file = new File(
          chunks,
          ['Voiceover ', new Date().toLocaleTimeString().replaceAll(':', '-'), '.', ext].join(''),
          { type },
        )
        setStatus('saving')
        const result = await importFiles([file], { at: at.current, group: 'audio' })
        if (result?.length) closeDialog()
        else {
          setError('The recording could not be imported. Try again.')
          setStatus('idle')
        }
      }
      rec.start(500)
      if (monitor && at.current < duration(state().p)) play()
      const epoch = performance.now()
      timer.current = window.setInterval(() => setSeconds((performance.now() - epoch) / 1000), 100)
      setStatus('recording')
    } catch (e) {
      setStatus('idle')
      release()
      setError(
        (e as Error).name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow it in your browser to record.'
          : (e as Error).message,
      )
    }
  }
  return (
    <Modal title="Record voiceover" width={400}>
      <div className="voiceover">
        <div className={'record-indicator ' + status}>
          <Mic size={31} />
        </div>
        <strong>{timecode(seconds, state().p.fps)}</strong>
        <p className="hint">Start at {timecode(at.current, state().p.fps)}</p>
        {error && <p className="job-error">{error}</p>}
        {status === 'idle' && (
          <label>
            <input type="checkbox" checked={monitor} onChange={e => setMonitor(e.target.checked)} /> Play
            timeline while recording
          </label>
        )}
        {status === 'recording' ? (
          <button className="primary" onClick={() => recorder.current?.stop()}>
            <Square size={13} fill="currentColor" />
            Stop and add to timeline
          </button>
        ) : (
          <button className="primary" disabled={status !== 'idle'} onClick={record}>
            {status === 'asking'
              ? 'Waiting for microphone…'
              : status === 'saving'
                ? 'Adding recording…'
                : 'Start recording'}
          </button>
        )}
      </div>
    </Modal>
  )
}
function MarkerDialog() {
  const m = useEditor(s => s.p.markers?.find(m => m.id === s.marker))!
  const [chapter, setChapter] = useState(!!m.chapter)
  const [name, setName] = useState(m.name),
    [time, setTime] = useState(m.time),
    [color, setColor] = useState(m.color || '#ffb74b')
  const submit = () => {
    edit('Edit marker', p => {
      const target = p.markers?.find(a => a.id === m.id)
      if (target) Object.assign(target, { name: name.trim() || m.name, time, color, chapter })
    })
    closeDialog()
  }
  return (
    <Modal
      title="Edit marker"
      width={370}
      footer={
        <>
          <button
            className="ghost danger"
            onClick={() => {
              closeDialog()
              edit('Delete marker', p => {
                p.markers = p.markers?.filter(a => a.id !== m.id)
              })
            }}
          >
            Delete
          </button>
          <button className="primary" onClick={submit}>
            Save marker
          </button>
        </>
      }
    >
      <div className="modal-form">
        <input
          aria-label="Marker name"
          autoFocus
          onFocus={e => e.target.select()}
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') submit()
          }}
        />
        <Field label="Time">
          <TimeInput label="Marker time" value={time} fps={state().p.fps} onChange={setTime} />
        </Field>
        <Field label="Color">
          <ColorField label="Marker color" value={color} onChange={setColor} />
        </Field>
        <Field label="Chapter">
          <Toggle label="Include as chapter" value={chapter} onChange={setChapter} />
        </Field>
        <button
          className="secondary"
          onClick={() => {
            submit()
            set({ dialog: 'chapters' })
          }}
        >
          Manage chapters
        </button>
      </div>
    </Modal>
  )
}
function Versions() {
  const [rows, setRows] = useState<SavedVersion[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useEditor(s => s.p.id)
  const current = useEditor(s => s.p.version)
  useEffect(() => {
    let active = true
    void flush()
      .then(() => api.versions(id))
      .then(rows => {
        if (active) setRows(rows)
      })
      .catch(e => {
        if (active) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [id])
  const open = async (n: number) => {
    setBusy(true)
    try {
      const p = await api.version(id, n)
      if (state().dialog === 'history' && state().p.id === id)
        await switchProject(undefined, { ...p, name: p.name.slice(0, 460) + ' (v' + n + ')' })
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p className="hint">
        Open a saved version as a separate project. The server keeps the latest 30 saves and up to 24
        earlier hourly versions.
      </p>
      {error && <p className="job-error">{error}</p>}
      {!rows && !error && (
        <div className="empty-state">
          <LoaderCircle className="spin" size={20} />
        </div>
      )}
      {rows?.map(v => (
        <div className="version-row" key={v.version}>
          <span className="version-id">v{v.version}</span>
          <div>
            <strong>{v.name}</strong>
            <small>
              {new Date(v.created).toLocaleString()} · {v.items} {v.items === 1 ? 'item' : 'items'} ·{' '}
              {secondsLabel(v.duration)}
            </small>
          </div>
          {v.missing ? (
            <span className="missing-sources">Missing media</span>
          ) : v.version === current ? (
            <span className="version-current">Current</span>
          ) : (
            <button
              className="text-btn"
              disabled={busy}
              aria-label={'Open version ' + v.version + ' as copy'}
              onClick={() => open(v.version)}
            >
              <Copy size={13} />
              Open copy
            </button>
          )}
        </div>
      ))}
    </>
  )
}
function HistoryDialog() {
  const past = useEditor(s => s.past),
    future = useEditor(s => s.future)
  const [saved, setSaved] = useState(false)
  return (
    <Modal title="Edit history" width={485}>
      <div className="history-tabs">
        <button aria-pressed={!saved} onClick={() => setSaved(false)}>
          Undo history
        </button>
        <button aria-pressed={saved} onClick={() => setSaved(true)}>
          Saved versions
        </button>
      </div>
      {saved ? (
        <Versions />
      ) : (
        <>
          {!past.length && !future.length && (
            <div className="empty-state">
              <History size={25} />
              <p>Your next edit will appear here.</p>
            </div>
          )}
          {future.map((v, n) => (
            <button
              key={n}
              className="history-row future"
              onClick={() => {
                restore(true, future.length - n)
                closeDialog()
              }}
            >
              <RotateCcw size={15} />
              {v.label}
            </button>
          ))}
          {[...past].reverse().map((v, n) => (
            <button
              key={n}
              className="history-row"
              aria-label={'Undo ' + v.label}
              onClick={() => {
                restore(false, n + 1)
                closeDialog()
              }}
            >
              <Undo2 size={15} />
              {v.label}
              {!n && <small>Latest</small>}
            </button>
          ))}
        </>
      )}
    </Modal>
  )
}
export function Dialogues() {
  const dialog = useEditor(s => s.dialog)
  const confirm = useEditor(s => s.confirm)
  const m = useEditor(s => (s.source ? s.assets[s.source] : undefined))
  switch (dialog) {
    case 'bin':
      return <BinDialog />
    case 'backup':
      return <RestoreProject />
    case 'transcribe':
      return <TranscribeDialog />
    case 'scenes':
    case 'loudness':
    case 'silence':
    case 'ducking': {
      const i = findItem(state().p, state().selection.at(-1))?.item
      if (!i || isTitle(i)) return null
      if (dialog === 'scenes') return <ScenesDialog c={i} />
      if (dialog === 'loudness') return <LoudnessDialog c={i} />
      return dialog === 'silence' ? <SilenceDialog c={i} /> : <DuckingDialog c={i} />
    }
    case 'new':
    case 'settings':
      return <ProjectDialog key={dialog} create={dialog === 'new'} />
    case 'projects':
      return <ProjectList />
    case 'export':
      return <ExportDialog />
    case 'exports':
      return <Exports />
    case 'capture':
      return <CaptureDialog />
    case 'record':
      return <Voiceover />
    case 'source':
      return m ? <SourceDialog m={m} /> : null
    case 'chapters':
      return <ChaptersDialog />
    case 'marker':
      return <MarkerDialog />
    case 'history':
      return <HistoryDialog />
    case 'confirm':
      return confirm ? (
        <Modal
          title={confirm.title}
          width={420}
          footer={
            <>
              <button className="ghost" onClick={closeDialog}>
                Cancel
              </button>
              <button
                className={confirm.danger ? 'destructive' : 'primary'}
                onClick={() => {
                  closeDialog()
                  confirm.action()
                }}
              >
                {confirm.button}
              </button>
            </>
          }
        >
          <p className="confirm-text">{confirm.description}</p>
        </Modal>
      ) : null
    case 'shortcuts':
      return (
        <Modal title="Keyboard shortcuts" width={648}>
          <div className="shortcut-list">
            {Object.entries(shortcuts).map(([group, keys]) => (
              <div key={group}>
                <h3>{group}</h3>
                {keys.map(([name, key]) => (
                  <div key={name}>
                    <span>{name}</span>
                    <kbd>{key}</kbd>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Modal>
      )
    default:
      return null
  }
}
