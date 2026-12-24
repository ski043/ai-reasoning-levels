import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  CloudCheck,
  Keyboard,
  Undo2,
  Redo2,
  Settings2,
  ArrowUpFromLine,
  Plus,
  Copy,
  Trash2,
  LoaderCircle,
  Download,
  Clapperboard,
  Film,
  Play,
  X,
  Scissors,
  AudioLines,
  Pencil,
  Layers,
  Settings,
  CloudUpload,
} from 'lucide-react'
import {
  useStore,
  S,
  init,
  set,
  clock,
  api,
  modal,
  addTitle,
  addMarker,
  patch,
  locate,
  undo,
  remove,
  duplicate,
  split,
  select,
  toast,
  edit,
  flush,
  blank,
  openProject,
  updateMedia,
  importFiles,
  pretty,
  refreshJobs,
  startExport,
  detach,
} from './store'
import { length, end, all } from '../shared/model'
import { Player, step } from './Player'
import { Library, Source } from './Library'
import { Inspector } from './Inspector'
import { Timeline } from './Timeline'
import { Btn, Dialog, Options, listenDrag } from './common'
import './ui.css'
function Header() {
  const { project: p, save, jobs, history, future } = useStore()
  const job = jobs.find((j) => ['running', 'queued'].includes(j.status))
  return (
    <header>
      <button className="logo" aria-label="Projects" title="Projects" onClick={() => modal('projects')}>
        <img src="/cutline.svg" />
        Cutline
      </button>
      <i />
      <button
        className="name"
        aria-label="Open projects"
        title="Open projects"
        onClick={() => modal('projects')}
      >
        <span>{p.name}</span>
        <ChevronDown size={15} />
      </button>
      <button
        className={'saved ' + (save === 'Retry save' ? 'error' : '')}
        onClick={() => flush().catch(() => {})}
        title="Save (⌘S)"
      >
        {save === 'Saving' ? <CloudUpload size={16} /> : <CloudCheck size={16} />}
        {save}
      </button>
      <div className="stretch" />
      <Btn icon={Undo2} label="Undo (⌘Z)" disabled={!history.length} onClick={() => undo()} />
      <Btn icon={Redo2} label="Redo (⌘⇧Z)" disabled={!future.length} onClick={() => undo(true)} />
      <i />
      <Btn icon={Keyboard} label="Keyboard shortcuts (?)" onClick={() => modal('keys')} />
      <Btn icon={Settings} label="Project settings" onClick={() => modal('settings')} />
      <Btn
        label="Export"
        icon={job ? LoaderCircle : ArrowUpFromLine}
        className={'primary ' + (job ? 'busy' : '')}
        onClick={() => modal('export')}
      >
        {job ? Math.floor(job.progress * 100) + '%' : 'Export'}
      </Btn>
    </header>
  )
}
const presets = [
  [1920, 1080, 'Widescreen · 1080p'],
  [3840, 2160, 'Widescreen · 4K'],
  [1280, 720, 'Widescreen · 720p'],
  [1080, 1920, 'Vertical · 9:16'],
  [1080, 1080, 'Square · 1:1'],
  [1080, 1350, 'Portrait · 4:5'],
  [1440, 1080, 'Standard · 4:3'],
]
function SettingsDialog({ create = false }) {
  const [p, update] = useState(create ? blank() : S.project)
  const preset = presets.findIndex((a) => a[0] === p.width && a[1] === p.height)
  const [custom, customize] = useState(preset < 0)
  async function save(e) {
    e.preventDefault()
    if (!p.name.trim()) return toast('Enter a project name.')
    try {
      if (create) {
        await flush()
        openProject(await api('projects', 'POST', p))
      } else {
        edit((v) =>
          Object.assign(v, { name: p.name.trim(), width: p.width, height: p.height, fps: p.fps }),
        )
        modal(null)
      }
    } catch (e) {
      toast(e.message)
    }
  }
  return (
    <Dialog name={create ? 'New project' : 'Project settings'}>
      <form onSubmit={save}>
        <label>
          Project name
          <input
            autoFocus
            maxLength={200}
            required
            value={p.name}
            onChange={(e) => update({ ...p, name: e.target.value })}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <label>
          Format
          <Options
            label="Format"
            value={custom ? -1 : preset}
            onChange={(v) => {
              customize(+v === -1)
              if (+v !== -1) update({ ...p, width: presets[v][0], height: presets[v][1] })
            }}
          >
            {presets.map(([w, h, name], i) => (
              <option key={i} value={i}>
                {name} ({w} × {h})
              </option>
            ))}
            <option value="-1">Custom</option>
          </Options>
        </label>
        <div className="formrow">
          {['width', 'height', 'fps'].map((k) => (
            <label key={k}>
              {k === 'fps' ? 'Frame rate' : k === 'width' ? 'Width' : 'Height'}
              <input
                type="number"
                min="1"
                step={k === 'fps' ? 0.001 : 1}
                max={k === 'fps' ? 240 : 8192}
                required
                value={p[k] || ''}
                onChange={(e) => {
                  if (k !== 'fps') customize(true)
                  update({ ...p, [k]: +e.target.value })
                }}
              />
            </label>
          ))}
        </div>
        <div className="dialogActions">
          <Btn type="button" label="Cancel" onClick={() => modal(null)}>
            Cancel
          </Btn>
          <Btn className="primary" type="submit" label={create ? 'Create project' : 'Save changes'}>
            {create ? 'Create project' : 'Save changes'}
          </Btn>
        </div>
      </form>
    </Dialog>
  )
}
function Projects() {
  const [items, list] = useState([])
  useEffect(() => {
    flush()
      .then(() => api('projects'))
      .then((r) => list(r.projects.reverse()))
      .catch((e) => toast(e.message))
  }, [])
  async function open(p, action) {
    try {
      await flush()
      if (action === 'delete') {
        if (
          !confirm(
            'Delete “' + p.name + '”? The original media and exported videos will stay in your library.',
          )
        )
          return
        await api('projects/' + p.id, 'DELETE')
        const next = items.filter((v) => v.id !== p.id)
        list(next)
        if (p.id === S.project.id) openProject(next[0] || (await api('projects', 'POST', blank())))
      } else {
        updateMedia((await api('media')).media)
        openProject(
          action === 'copy'
            ? await api('projects', 'POST', { ...p, name: p.name + ' copy' })
            : await api('projects/' + p.id),
        )
      }
    } catch (e) {
      toast(e.message)
    }
  }
  return (
    <Dialog name="Projects" wide>
      <div className="projects">
        {items.map((p) => (
          <div className={'projectRow ' + (p.id === S.project.id ? 'current' : '')} key={p.id}>
            <button onClick={() => open(p)}>
              {p.clips[0] ? (
                <img src={'/api/media/' + p.clips[0].mediaId + '/poster.jpg'} />
              ) : (
                <Film size={20} />
              )}
              <div>
                <strong>{p.name}</strong>
                <small>
                  {p.width} × {p.height} · {p.fps} fps · {pretty(length(p))}
                </small>
              </div>
            </button>
            <Btn label="Duplicate project" icon={Copy} onClick={() => open(p, 'copy')} />
            <Btn label="Delete project" icon={Trash2} onClick={() => open(p, 'delete')} />
          </div>
        ))}
      </div>
      <div className="dialogActions">
        <Btn label="Edit project settings" icon={Settings2} onClick={() => modal('settings')}>
          Project settings
        </Btn>
        <div className="stretch" />
        <Btn className="primary" label="New project" icon={Plus} onClick={() => modal('new')}>
          New project
        </Btn>
      </div>
    </Dialog>
  )
}
function ExportDialog() {
  const { project: p, jobs } = useStore()
  const [busy, wait] = useState(false)
  useEffect(() => {
    refreshJobs()
  }, [])
  const active = jobs.find((j) => j.projectId === p.id && ['queued', 'running'].includes(j.status))
  return (
    <Dialog name="Export video">
      <div className="exportSummary">
        <div className="movie">
          <Clapperboard size={23} />
        </div>
        <div>
          <strong>{p.name}</strong>
          <small>
            {p.width} × {p.height} · {p.fps} fps · {pretty(length(p))}
          </small>
        </div>
      </div>
      <div className="formatInfo">
        <span>MP4</span> H.264 video <span>·</span> AAC stereo <div className="stretch" />
        <Btn label="Export settings" icon={Settings2} onClick={() => modal('settings')} />
      </div>
      <Btn
        label="Export MP4"
        className="primary full"
        icon={ArrowUpFromLine}
        disabled={busy || !length(p) || !!active}
        onClick={async () => {
          wait(true)
          await startExport()
          wait(false)
        }}
      >
        {active ? 'Exporting…' : busy ? 'Preparing…' : 'Export MP4'}
      </Btn>
      {!length(p) && <p className="note">Add something to the timeline to export.</p>}
      {!!jobs.length && <h4>Export history</h4>}
      <div className="joblist">
        {jobs.map((j) => {
          const running = ['running', 'queued'].includes(j.status)
          return (
            <div className="job" key={j.id}>
              <div>
                <strong>{j.name}</strong>
                <small>
                  {j.error || j.status}
                  {running ? ' · ' + Math.floor(j.progress * 100) + '%' : ''}
                </small>
                {running && <progress value={j.progress} max="1" />}
              </div>
              {running && (
                <Btn
                  label="Cancel export"
                  onClick={async () => {
                    try {
                      await api('exports/' + j.id, 'DELETE')
                    } catch (e) {
                      toast(e.message)
                    }
                    refreshJobs()
                  }}
                >
                  Cancel
                </Btn>
              )}
              {j.status === 'done' && (
                <a
                  className="btn box"
                  href={'/api/exports/' + j.id + '/file'}
                  download={j.name + '.mp4'}
                >
                  <Download size={15} />
                  Download
                </a>
              )}
            </div>
          )
        })}
      </div>
    </Dialog>
  )
}
const shortcuts = [
  ['Play or pause', 'Space'],
  ['Step a frame', '←  →'],
  ['Step a second', 'Shift ←  →'],
  ['Previous or next cut', '↑  ↓'],
  ['Start or end', 'Home   End'],
  ['Select / blade', 'V   B'],
  ['Split at playhead', 'S'],
  ['Add text', 'T'],
  ['Toggle marker', 'M'],
  ['Toggle snapping', 'N'],
  ['Duplicate', '⌘ D'],
  ['Copy / paste', '⌘ C   ⌘ V'],
  ['Delete', 'Backspace'],
  ['Ripple delete', 'Shift Backspace'],
  ['Undo / redo', '⌘ Z   ⌘ ⇧ Z'],
  ['Zoom in / out', '+   −'],
  ['Fit timeline', 'Shift Z'],
  ['Save', '⌘ S'],
  ['New project', '⌘ ⇧ N'],
  ['Export', '⌘ E'],
  ['Shortcuts', '?'],
]
function Shortcuts() {
  return (
    <Dialog name="Keyboard shortcuts" wide>
      <div className="keylist">
        {shortcuts.map(([label, key]) => (
          <div key={key}>
            {label}
            <kbd>{key}</kbd>
          </div>
        ))}
      </div>
      <small>Use Ctrl in place of ⌘ on Windows and Linux.</small>
    </Dialog>
  )
}
function TextEditor() {
  const { c } = locate()
  return (
    <Dialog name="Edit text">
      <textarea
        rows={5}
        value={c.text}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => patch({ text: e.target.value }, 'text')}
        aria-label="Edit title"
      />
      <div className="dialogActions">
        <Btn className="primary" label="Done" onClick={() => modal(null)}>
          Done
        </Btn>
      </div>
    </Dialog>
  )
}
let clipboard
function keys(e) {
  const key = e.key.toLowerCase(),
    cmd = e.metaKey || e.ctrlKey
  if (key === 'escape') {
    modal(null)
    set({ context: null, tool: 'select' })
    return
  }
  if (
    S.modal ||
    !S.project ||
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && e.target.type !== 'range')
  )
    return
  const go = (fn) => {
    e.preventDefault()
    fn()
  }
  if (cmd) {
    if (key === 'z') go(() => undo(e.shiftKey))
    if (key === 'y') go(() => undo(true))
    if (key === 'd') go(() => duplicate())
    if (key === 'c')
      go(() => {
        clipboard = locate()
      })
    if (key === 'v') go(() => duplicate(clipboard || {}, clock.time))
    if (key === 's') go(() => flush().catch(() => {}))
    if (key === 'e') go(() => modal('export'))
    if (key === 'n' && e.shiftKey) go(() => modal('new'))
    return
  }
  switch (key) {
    case ' ':
      go(() => clock.play())
      break
    case 'arrowright':
    case 'arrowleft':
      go(() => step((key === 'arrowright' ? 1 : -1) * (e.shiftKey ? S.project.fps : 1)))
      break
    case 'home':
    case 'end':
      go(() => {
        clock.pause()
        clock.seek(key === 'home' ? 0 : length(S.project))
      })
      break
    case 'arrowup':
    case 'arrowdown':
      go(() => {
        const cuts = all(S.project).flatMap((c) => [c.start, end(c)])
        clock.pause()
        clock.seek(
          key === 'arrowup'
            ? Math.max(0, ...cuts.filter((t) => t < clock.time - 0.0001))
            : Math.min(length(S.project), ...cuts.filter((t) => t > clock.time + 0.0001)),
        )
      })
      break
    case 'backspace':
    case 'delete':
      go(() => remove(e.shiftKey || S.ripple))
      break
    case 's':
      go(() => split())
      break
    case 'n':
      go(() => set({ snap: !S.snap }))
      break
    case 'm':
      go(addMarker)
      break
    case 't':
      go(() => addTitle())
      break
    case 'v':
    case 'b':
      go(() => set({ tool: key === 'b' ? 'blade' : 'select' }))
      break
    case 'z':
      if (e.shiftKey) go(() => set({ zoom: 0 }))
      break
    case '+':
    case '=':
    case '-':
      go(() => set({ zoom: Math.min(1000, Math.max(0.1, S.pps * (key === '-' ? 0.75 : 1.33))) }))
      break
    case '?':
      go(() => modal('keys'))
  }
}
function Context() {
  const { c, k, m } = locate()
  const { context } = S
  const close = () => set({ context: null })
  return (
    <>
      <div
        className="dismiss"
        onClick={close}
        onContextMenu={(e) => {
          e.preventDefault()
          close()
        }}
      />
      <div
        className="popover"
        style={{
          top: Math.min(window.innerHeight - 235, context.y),
          left: Math.min(window.innerWidth - 210, context.x),
        }}
        onClick={close}
      >
        <button onClick={() => split()}>
          <Scissors />
          Split at playhead
        </button>
        <button onClick={() => duplicate()}>
          <Copy />
          Duplicate
        </button>
        {k === 'titles' && (
          <button onClick={() => modal('text')}>
            <Pencil />
            Edit text
          </button>
        )}
        {m?.hasAudio && k !== 'audio' && (
          <button onClick={detach}>
            <AudioLines />
            Detach audio
          </button>
        )}
        {k === 'clips' && (
          <button
            onClick={() => {
              if (!locate().locked)
                edit((p) => {
                  p.clips = p.clips.filter((v) => v.id !== c.id)
                  ;(p.overlays ??= []).push(c)
                })
            }}
          >
            <Layers />
            Move to overlay
          </button>
        )}
        <button onClick={() => remove(true)}>
          <Trash2 />
          Ripple delete
        </button>
        <button onClick={() => remove(false)}>
          <Trash2 />
          Delete
        </button>
      </div>
    </>
  )
}
function App() {
  const { project: p, modal: which, notice, context, error } = useStore()
  const [drag, setDrag] = useState(false)
  const main = useRef()
  useEffect(() => {
    init()
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])
  useEffect(() => {
    document.title = p ? p.name + ' — Cutline' : 'Cutline'
  }, [p?.name])
  if (!p)
    return (
      <div className="welcome">
        <img src="/cutline.svg" />
        {error ? (
          <>
            <p>{error}</p>
            <button onClick={() => location.reload()}>Retry</button>
          </>
        ) : (
          <LoaderCircle size={18} className="spin" />
        )}
      </div>
    )
  return (
    <main
      ref={main}
      className={drag ? 'fileDrag' : ''}
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDropCapture={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files)
      }}
    >
      <Header />
      <div className="workspace">
        <Library />
        <Player />
        <Inspector />
      </div>
      <div
        className="resize"
        onPointerDown={(e) => {
          const h = main.current.querySelector('.timeline').offsetHeight
          listenDrag(e, (ev) =>
            main.current.style.setProperty(
              '--timeline',
              Math.max(200, Math.min(innerHeight - 355, h + e.clientY - ev.clientY)) + 'px',
            ),
          )
        }}
      />
      <Timeline />
      {context && <Context />}
      {which === 'export' && <ExportDialog />}
      {which === 'text' && <TextEditor />}
      {which === 'keys' && <Shortcuts />}
      {which === 'projects' && <Projects />}
      {which === 'new' && <SettingsDialog create />}
      {which === 'settings' && <SettingsDialog />}
      {which?.source && <Source id={which.source} audio={which.audio} />}
      {notice && (
        <div role="status" className="toast">
          {notice}
          <button onClick={() => set({ notice: '' })}>
            <X size={15} />
          </button>
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')).render(<App />)
